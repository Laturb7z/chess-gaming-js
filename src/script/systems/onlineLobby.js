// Code Made By Laturb7z | Vitor Almeida

import { firebaseConfig } from './firebaseConfig.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';

let servicesPromise = null;

const sessionId = crypto.randomUUID();
const WAITING_ROOM_TIMEOUT = 5 * 60 * 1000;
const WAITING_SESSION_KEY = 'chess-gaming-js:waiting-session:';

// Inicializa a autenticação e o banco de dados do Firebase
async function services() {
  if (servicesPromise) return servicesPromise;
  
  if (
    !firebaseConfig.apiKey ||
    !firebaseConfig.databaseURL ||
    !firebaseConfig.projectId ||
    !firebaseConfig.appId
  ) {
    throw new Error('Configuração do Firebase incompleta.');
  }
  
  servicesPromise = (async () => {
    const [app, auth, db] = await Promise.all([
      import(`${SDK}firebase-app.js`),
      import(`${SDK}firebase-auth.js`),
      import(`${SDK}firebase-database.js`)
    ]);
    
    const firebaseApp = app.getApps().length ?
      app.getApp() :
      app.initializeApp(firebaseConfig);
    
    const authentication = auth.initializeAuth(firebaseApp, {
      persistence: auth.browserLocalPersistence
    });
    
    await authentication.authStateReady();
    
    if (!authentication.currentUser) {
      await auth.signInAnonymously(authentication);
    }
    
    return {
      auth,
      db,
      authentication,
      database: db.getDatabase(firebaseApp)
    };
  })().catch(error => {
    servicesPromise = null;
    throw error;
  });
  
  return servicesPromise;
}

// Gera um código aleatório de seis caracteres para identificar uma sala
const generateCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  
  return Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    n => chars[n % chars.length]
  ).join('');
};

// Verifica se o participante pertence à sessão atual
function isOwnPlayer(player, uid) {
  if (!player) return false;
  
  if (typeof player === 'string') {
    return false;
  }
  
  return player.uid === uid &&
    player.sessionId === sessionId;
}

// Verifica se o participante está conectado à sala
function isPlayerConnected(data, side) {
  const player = data.players?.[side];
  
  return Boolean(
    player &&
    player.connected !== false &&
    data.presence?.[player.sessionId] === true
  );
}

// Verifica se a sala em espera ultrapassou o prazo de retorno
function isWaitingRoomExpired(data) {
  if (data.status !== 'waiting') return false;
  
  const creator = data.players?.[data.creatorSide];
  
  if (!creator) return false;
  
  const disconnectedAt =
    data.disconnectedAt?.[creator.sessionId];
  
  return (
    data.presence?.[creator.sessionId] === false &&
    Number.isFinite(disconnectedAt) &&
    Date.now() - disconnectedAt >= WAITING_ROOM_TIMEOUT
  );
}

// Preserva a referência da sessão anterior durante recarregamentos
function saveWaitingSession(code) {
  try {
    sessionStorage.setItem(
      WAITING_SESSION_KEY + code,
      sessionId
    );
  } catch {}
}

// Recupera a referência da sessão anterior da sala
function getWaitingSession(code) {
  try {
    return sessionStorage.getItem(
      WAITING_SESSION_KEY + code
    );
  } catch {
    return null;
  }
}

// Remove a referência da sessão ao sair voluntariamente
function clearWaitingSession(code) {
  try {
    sessionStorage.removeItem(
      WAITING_SESSION_KEY + code
    );
  } catch {}
}

// Identifica a vaga reservada para o jogador
function findWaitingSide(data, uid, code) {
  const previousSession = getWaitingSession(code);
  
  const sides = ['white', 'black'].filter(side =>
    data.players?.[side]?.uid === uid
  );
  
  // Prioriza a sessão atual ou a sessão anterior da página
  const reserved = sides.find(side =>
    data.players[side].sessionId === sessionId ||
    data.players[side].sessionId === previousSession
  );
  
  if (reserved) return reserved;
  
  // Recupera uma vaga desconectada quando não há ambiguidade
  const disconnected = sides.filter(side =>
    data.presence?.[data.players[side].sessionId] === false
  );
  
  if (disconnected.length === 1) {
    return disconnected[0];
  }
  
  return null;
}

// Cria o registro de um participante com UID e identificador de sessão
function makePlayer(uid, name) {
  return {
    uid,
    sessionId,
    ...(name ? { name } : {})
  };
}

// Gerencia o lobby, as salas e os eventos das partidas PvP online
export function setupOnlineLobby(callbacks = {}) {
  const {
    onReady = () => {}, onState = () => {}, onLeave = () => {}, onOpponentLeft = () => {}, onVoluntaryExit = () => {}, onOffer = () => {}, onOutcome = () => {}, onRematch = () => {}, onRound = () => {}, onReconnectPrompt = () => {}, onReconnectWaiting = () => {}, onReconnectFailed = () => {}, onReconnectDeclined = () => {}
  } = callbacks;
  const close = document.getElementById('close-online-lobby');
  const create = document.getElementById('create-online-room');
  const join = document.getElementById('join-online-room');
  const leave = document.getElementById('leave-online-room');
  const input = document.getElementById('online-room-code');
  const nameInput = document.getElementById('online-player-name');
  const colorInputs = [...document.querySelectorAll('input[name="online-color"]')];
  const nameKey = 'chess-gaming-js:online-name';
  // Normaliza nomes recebidos e impede caracteres de controle
  const cleanName = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 24) : '';
  try { nameInput.value = cleanName(sessionStorage.getItem(nameKey) ?? localStorage.getItem(nameKey)); } catch {}
  const selectedName = () => {
    const name = cleanName(nameInput.value);
    try {
      sessionStorage.setItem(nameKey, name);
      localStorage.setItem(nameKey, name);
    } catch {}
    return name;
  };
  nameInput.addEventListener('input', selectedName);
  const status = document.getElementById('online-room-status');
  const current = document.getElementById('online-current-room');
  const timeInputs = [...document.querySelectorAll('input[name="game-time"]')];
  const variantInputs = [...document.querySelectorAll('input[name="chess-variant"]')];
  const positionInput = document.getElementById('chess960-position');
  
  // Obtém a variante selecionada para a criação da sala
  const selectedVariant = () => readOnlineVariant(positionInput);
  
  // Bloqueia ou libera as opções de variante e posição Chess960
  const updateVariantLock = locked => {
    variantInputs.forEach(input => { input.disabled = locked; });
    positionInput.disabled = locked;
    document.getElementById('chess960-randomize').disabled = locked;
  };
  
  const selectedTimeControl = readOnlineTimeControl;
  
  // Bloqueia ou libera a alteração do controle de tempo
  const updateTimeLock = locked => {
    timeInputs.forEach(input => { input.disabled = locked; });
    colorInputs.forEach(input => { input.disabled = locked; });
  };
  
  let presenceUnsubscribe = null;
  let disconnectRegistration = null;
  let presenceGeneration = 0;
  
  // Interrompe o monitoramento de presença e cancela o registro de desconexão
  async function stopPresence() {
    ++presenceGeneration;
    if (presenceUnsubscribe) {
      presenceUnsubscribe();
      presenceUnsubscribe = null;
    }
    const previous = disconnectRegistration;
    disconnectRegistration = null;
    if (previous) {
      try { await previous.cancel(); }
      catch (error) { console.warn('[PvP] Cancelar presença:', error); }
    }
  }
  
  /// Inicia o monitoramento de presença do jogador na sala
  function startPresence(svc, code) {
    const generation = ++presenceGeneration;
    
    if (presenceUnsubscribe) presenceUnsubscribe();
    
    const connection = svc.db.ref(
      svc.database,
      '.info/connected'
    );
    
    const path = svc.db.ref(
      svc.database,
      `rooms/${code}`
    );
    
    presenceUnsubscribe = svc.db.onValue(
      connection,
      async snapshot => {
          if (
            !snapshot.val() ||
            generation !== presenceGeneration ||
            room !== code
          ) return;
          
          const registration = svc.db.onDisconnect(path);
          
          try {
            await registration.update({
              [`presence/${sessionId}`]: false,
              [`disconnectedAt/${sessionId}`]: svc.db.serverTimestamp()
            });
            
            if (
              generation !== presenceGeneration ||
              room !== code
            ) {
              await registration.cancel();
              return;
            }
            
            disconnectRegistration = registration;
            
            const initial = (await svc.db.get(path)).val();
            
            if (!initial) return;
            
            const uid = svc.authentication.currentUser.uid;
            
            const result = await svc.db.runTransaction(path, data => {
              if (data === null) data = initial;
              
              if (
                !data ||
                generation !== presenceGeneration ||
                room !== code
              ) return;
              
              const side = ['white', 'black'].find(color =>
                isOwnPlayer(data.players?.[color], uid)
              );
              
              if (!side || isWaitingRoomExpired(data)) return;
              
              const presence = {
                ...data.presence,
                [sessionId]: true
              };
              
              const disconnectedAt = {
                ...data.disconnectedAt
              };
              
              delete disconnectedAt[sessionId];
              
              const updated = {
                ...data,
                presence,
                disconnectedAt
              };
              
              if (data.status === 'waiting') {
                updated.players = {
                  ...data.players,
                  [side]: {
                    ...data.players[side],
                    connected: true
                  }
                };
                
                if (
                  isPlayerConnected(updated, 'white') &&
                  isPlayerConnected(updated, 'black')
                ) {
                  updated.status = 'ready';
                }
              }
              
              return updated;
            }, { applyLocally: false });
            
            if (
              generation !== presenceGeneration ||
              room !== code
            ) return;
            
            if (!result.committed) {
              message('Não foi possível confirmar sua conexão.');
            }
            
          } catch (error) {
            if (
              generation !== presenceGeneration ||
              room !== code
            ) return;
            
            console.error('[PvP] Presença:', error);
            message(`Erro ao registrar presença: ${error.message}`);
          }
        },
        error => console.error('[PvP] Conexão Firebase:', error)
    );
  }
  
  // Registra a interrupção da sala, evitando resultados duplicados por transação
  async function markInterrupted(svc, code, disconnectedSide) {
    const path = svc.db.ref(svc.database, `rooms/${code}`);
    try {
      await svc.db.runTransaction(path, data => {
        const player = data?.players?.[disconnectedSide];
        
        if (!player || (player.connected !== false &&
            data.presence?.[player.sessionId] !== false)) return;
        
        const players = {
          ...data.players,
          [disconnectedSide]: { ...player, connected: false }
        };
        if (data.status === 'waiting') return;
        if (!['ready', 'reconnecting'].includes(data.status)) return;
        
        if (data.status === 'reconnecting' && data.rejoinable === true) {
          return {
            ...data,
            players,
            status: 'interrupted',
            reconnect: null,
            interruptedBy: disconnectedSide,
            departureKind: 'disconnected',
            interruptedAt: Date.now()
          };
        }
        
        return {
          ...data,
          players,
          outcome: departureResult(data, disconnectedSide),
          status: 'interrupted',
          reconnect: null,
          rejoinable: false,
          terminal: true,
          interruptedBy: disconnectedSide,
          departureKind: 'disconnected',
          interruptedAt: Date.now(),
          drawOffer: null,
          rematchOffer: null
        };
      }, { applyLocally: false });
    } catch (error) {
      console.error('[PvP] Interrupção automática:', error);
    }
  }
  
  let unsubscribe = null;
  let watchGeneration = 0;
  let room = null;
  let busy = false;
  let ownSide = null;
  let lastMatchPly = -1;
  let readyNotified = false;
  let observedRound = null;
  let activeServices = null;
  let lastReconnectKey = null;
  let terminalNotice = null;
  let voluntaryExitNotified = false;
  let reconnectTimer = null;
  let reconnectDeadline = null;
  
  // Cancela o temporizador e limpa o prazo de reconexão
  const clearReconnectTimer = () => {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    reconnectDeadline = null;
  };
  
  // Define o prazo para encerrar uma tentativa de reconexão não concluída
  const startReconnectTimer = (svc, roomCode, expiresAt) => {
    clearReconnectTimer();
    
    const generation = watchGeneration;
    
    reconnectDeadline = expiresAt;
    
    reconnectTimer = setTimeout(async () => {
      // Ignora temporizadores pertencentes a conexões anteriores
      if (
        generation !== watchGeneration ||
        room !== roomCode ||
        reconnectDeadline !== expiresAt
      ) return;
      
      const path = svc.db.ref(
        svc.database,
        `rooms/${roomCode}`
      );
      
      try {
        await svc.db.runTransaction(path, data => {
          if (
            generation !== watchGeneration ||
            room !== roomCode ||
            !data ||
            data.status !== 'reconnecting' ||
            data.reconnect?.expiresAt !== expiresAt
          ) return;
          
          return {
            ...data,
            status: 'reconnect-failed',
            reconnect: null
          };
        }, { applyLocally: false });
      } catch (error) {
        console.error('[PvP] Prazo de reconexão:', error);
      }
    }, Math.max(0, expiresAt - Date.now()));
  };
  
  // Registra ações da partida por transação e aguarda a confirmação do Firebase
  async function action(type) {
    if (!room || !ownSide || !activeServices) return false;
    const svc = activeServices;
    const path = svc.db.ref(svc.database, `rooms/${room}`);
    const initial = (await svc.db.get(path)).val();
    if (!initial) return false;
    const uid = svc.authentication.currentUser.uid;
    const result = await svc.db.runTransaction(path, current => {
      if (current === null) current = initial;
      if (!isOwnPlayer(current.players?.[ownSide], uid)) return;
      if (type.startsWith('reconnect-')) {
        const reconnect = current.reconnect;
        if (current.status !== 'reconnecting' || !reconnect ||
          reconnect.expiresAt <= Date.now()) return;
        if (type === 'reconnect-decline' || type === 'reconnect-cancel') {
          return {
            ...current,
            status: type === 'reconnect-decline' ? 'reconnect-declined' : 'reconnect-failed',
            reconnect: null,
            declinedBy: ownSide
          };
        }
        if (type === 'reconnect-accept') {
          const accepted = { ...(reconnect.accepted || {}), [ownSide]: true };
          if (accepted.white && accepted.black) {
            const players = current.players;
            
            if (!players?.white || !players?.black || ['white', 'black'].some(side =>
                players[side].connected === false ||
                current.presence?.[players[side].sessionId] === false)) return;
            
            const swap = ['white', 'black'].includes(reconnect.preferredSide) &&
              reconnect.preferredSide !== reconnect.from;
            
            return {
              ...current,
              players: swap ? { white: players.black, black: players.white } : players,
              status: 'ready',
              reconnect: null,
              match: null,
              outcome: null,
              rejoinable: false,
              terminal: false,
              drawOffer: null,
              rematchOffer: null,
              round: (current.round || 0) + 1
            };
          }
          return { ...current, reconnect: { ...reconnect, accepted } };
        }
        return;
      }
      if (current.status !== 'ready') return;
      
      if (current.outcome && !type.startsWith('rematch')) return;
      const offer = current.drawOffer;
      const finished = !!current.outcome || current.match?.state?.gameOver === true;
      if (type === 'rematch') {
        if (!finished || current.rematchOffer) return;
        return { ...current, rematchOffer: { from: ownSide } };
      }
      if (type === 'rematch-decline') {
        if (!finished || !current.rematchOffer || current.rematchOffer.from === ownSide) return;
        return { ...current, rematchOffer: null };
      }
      if (type === 'rematch-accept') {
        if (!finished || !current.rematchOffer || current.rematchOffer.from === ownSide) return;
        return {
          ...current,
          outcome: null,
          rejoinable: false,
          terminal: false,
          drawOffer: null,
          rematchOffer: null,
          match: null,
          round: (current.round || 0) + 1
        };
      }
      if (type === 'resign') {
        return { ...current, outcome: { type: 'resign', loser: ownSide }, drawOffer: null };
      }
      if (type === 'offer') {
        if (offer) return;
        return { ...current, drawOffer: { from: ownSide, id: crypto.randomUUID() } };
      }
      if (!offer || offer.from === ownSide) return;
      if (type === 'accept') {
        return { ...current, outcome: { type: 'draw' }, drawOffer: null };
      }
      if (type === 'decline') {
        return { ...current, drawOffer: null };
      }
    }, { applyLocally: false });
    
    if (!result.committed && type.startsWith('reconnect-')) {
      console.warn('[PvP] Transação de reconexão não concluída:', {
        type,
        ownSide,
        status: result.snapshot.val()?.status,
        reconnect: result.snapshot.val()?.reconnect
      });
    }
    
    return result.committed;
  }
  
  async function publishState(state) {
    if (!room || !ownSide || !activeServices) return false;
    const svc = activeServices;
    const code = room;
    const side = ownSide;
    const uid = svc.authentication.currentUser.uid;
    const path = svc.db.ref(svc.database, `rooms/${code}`);
    const initial = (await svc.db.get(path)).val();
    
    if (!initial || initial.outcome || initial.status !== 'ready' ||
      !isOwnPlayer(initial.players?.[side], uid)) return false;
    
    const publishingRound = initial.round || 0;
    const nextPly = state.moveHistory?.length ?? 0;
    
    const result = await svc.db.runTransaction(path, current => {
      // Revalida a sala na mesma transação que publica o lance
      if (current === null) current = initial;
      
      if (room !== code || ownSide !== side || current.status !== 'ready' ||
        current.outcome || (current.round || 0) !== publishingRound ||
        !isOwnPlayer(current.players?.[side], uid)) return;
      
      const previous = current.match;
      
      if (previous && (
          previous.state?.gameOver ||
          previous.round !== publishingRound ||
          nextPly !== previous.ply + 1 ||
          previous.turn !== side
        )) return;
      
      if (!previous && (side !== 'white' || nextPly > 1)) return;
      
      if (state.currentPlayer !== (nextPly % 2 === 0 ? 'white' : 'black')) return;
      
      const timeline = Array.isArray(previous?.timeline) ?
        previous.timeline.slice() : [];
      
      if (previous?.state && !timeline.some(item => item.ply === previous.ply)) {
        timeline.push({
          ply: previous.ply,
          state: previous.state
        });
      }
      
      timeline.push({
        ply: nextPly,
        state
      });
      
      return {
        ...current,
        match: {
          round: publishingRound,
          ply: nextPly,
          turn: state.currentPlayer,
          state,
          timeline,
          updatedAt: Math.max(Date.now(), previous?.updatedAt || 0)
        }
      };
    }, { applyLocally: false });
    
    if (result.committed && room === code && ownSide === side &&
      observedRound === publishingRound) {
      lastMatchPly = Math.max(lastMatchPly, nextPly);
    }
    
    return result.committed;
  }
  
  // Atualiza a mensagem exibida no lobby
  const message = text => {
    status.textContent = text;
  };
  
  // Bloqueia ou libera os botões durante operações da sala
  const setBusy = value => {
    busy = value;
    create.disabled = value;
    join.disabled = value;
    leave.disabled = value;
    nameInput.disabled = value;
    colorInputs.forEach(input => { input.disabled = value || Boolean(room); });
  };
  
  // Encerra o monitoramento e invalida callbacks anteriores
  function stopWatching() {
    ++watchGeneration;
    
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  }
  
  // Acompanha o estado da sala e comunica as alterações aos controladores do jogo
  function watch(svc, roomCode) {
    stopWatching();
    
    const generation = watchGeneration;
    
    const path = svc.db.ref(
      svc.database,
      `rooms/${roomCode}`
    );
    
    unsubscribe = svc.db.onValue(
      path,
      snapshot => {
        if (generation !== watchGeneration || room !== roomCode) return;
        
        const data = snapshot.val();
        
        if (!data) {
          stopWatching();
          void stopPresence();
          room = null;
          updateTimeLock(false);
          updateVariantLock(false);
          ownSide = null;
          activeServices = null;
          readyNotified = false;
          onLeave();
          current.textContent = '';
          message('Sala indisponível ou encerrada.');
          return;
        }
        
        const players = data.players || {};
        
        // Atualiza a cor atribuída ao jogador após a reconexão
        const assigned = ['white', 'black'].find(side =>
          isOwnPlayer(players[side], svc.authentication.currentUser.uid)
        );
        
        if (assigned && assigned !== ownSide) {
          ownSide = assigned;
          readyNotified = false;
        }
        
        // Processa desconexões por transação para preservar alterações simultâneas
        for (const side of ['white', 'black']) {
          if (
            players[side] &&
            (players[side].connected === false ||
              data.presence?.[players[side].sessionId] === false) && ['ready', 'reconnecting'].includes(data.status)
          ) {
            void markInterrupted(svc, roomCode, side);
            break;
          }
        }
        if (ownSide && !isOwnPlayer(players[ownSide], svc.authentication.currentUser.uid)) {
          stopWatching();
          void stopPresence();
          room = null;
          updateTimeLock(false);
          updateVariantLock(false);
          ownSide = null;
          readyNotified = false;
          onLeave();
          message('Você não está mais nesta sala.');
          return;
        }
        
        if (ownSide && data.status === 'interrupted') {
          if (data.departureKind === 'left' && data.interruptedBy !== ownSide) {
            if (!voluntaryExitNotified) {
              voluntaryExitNotified = true;
              onVoluntaryExit();
            }
            return;
          }
          if (data.outcome && ['abort', 'abandon'].includes(data.outcome.type) &&
            data.interruptedBy !== ownSide) {
            onOutcome(data.outcome, data.departureKind);
            message(data.outcome.type === 'abort' ? 'Partida abortada.' : 'Vitória por abandono.');
            return;
          }
          if (readyNotified) {
            readyNotified = false;
            
            if (!data.rejoinable) onOpponentLeft();
          }
          message(data.rejoinable ?
            'Sala preservada. O adversário pode retornar pelo código para propor uma nova partida.' :
            'Partida encerrada. Esta sala não aceita reconexão.');
          return;
        }
        if (ownSide && data.status === 'reconnecting') {
          const request = data.reconnect;
          if (!request) return;
          if (readyNotified) {
            readyNotified = false;
            onOpponentLeft();
          }
          const key = `${request.id}:${Boolean(request.accepted?.[ownSide])}`;
          if (key !== lastReconnectKey) {
            lastReconnectKey = key;
            const context = { side: ownSide, onlineAction: action };
            if (request.accepted?.[ownSide]) onReconnectWaiting(context);
            else onReconnectPrompt(context);
          }
          if (!reconnectTimer || request.expiresAt !== reconnectDeadline) {
            startReconnectTimer(svc, roomCode, request.expiresAt);
          }
          return;
        }
        if (ownSide && ['reconnect-failed', 'reconnect-declined'].includes(data.status)) {
          clearReconnectTimer();
          if (terminalNotice !== data.status) {
            terminalNotice = data.status;
            if (data.status === 'reconnect-declined' && data.declinedBy !== ownSide) {
              onReconnectDeclined();
            } else if (data.status === 'reconnect-failed') onReconnectFailed();
          }
          return;
        }
        if (ownSide && data.status === 'ready') {
          voluntaryExitNotified = false;
          clearReconnectTimer();
          lastReconnectKey = null;
          terminalNotice = null;
        }
        
        if (ownSide && data.status === 'ready' && !readyNotified) {
          readyNotified = true;
          
          lastMatchPly = -1;
          observedRound = data.round || 0;
          onReady({
            roomCode,
            side: ownSide,
            playerNames: { white: cleanName(players.white?.name) || 'Brancas', black: cleanName(players.black?.name) || 'Pretas' },
            publishState,
            onlineAction: action,
            timeControl: data.timeControl || { initialTime: 600000, incrementTime: 0 },
            variant: data.variant === 'chess960' ? 'chess960' : 'classic',
            chess960Position: Number.isInteger(data.chess960Position) &&
              data.chess960Position >= 0 && data.chess960Position <= 959 ?
              data.chess960Position : 518
          });
        }
        if (ownSide && readyNotified) {
          const round = data.round || 0;
          if (observedRound === null) observedRound = round;
          else if (round !== observedRound) {
            observedRound = round;
            lastMatchPly = -1;
            onRound(round);
          }
          onRematch(data.rematchOffer || null);
          onOffer(data.drawOffer || null);
        }
        const match = data.match;
        if (ownSide && readyNotified && match?.state &&
          (match.round ?? 0) === (data.round || 0) && match.ply > lastMatchPly) {
          lastMatchPly = match.ply;
          onState(match.state, match.ply, match.timeline || []);
        }
        
        if (ownSide && readyNotified && data.outcome) onOutcome(data.outcome, data.departureKind);
        const members = ['white', 'black']
          .filter(side => Boolean(players[side])).length;
        
        current.textContent =
          `Sala: ${roomCode} · ${members}/2 jogadores`;
        
        if (data.status === 'waiting') {
          const timeoutMinutes = WAITING_ROOM_TIMEOUT / 60000;
          const creatorConnected = isPlayerConnected(
            data,
            data.creatorSide
          );
          
          if (members === 2) {
            message(
              creatorConnected ?
              'Aguardando a conexão do convidado.' :
              `Aguardando o retorno do criador. ` +
              `A sala expira após ${timeoutMinutes} minutos de desconexão.`
            );
          } else {
            message(
              'Compartilhe o código da sala, ' +
              `caso se desconecte, você terá ${timeoutMinutes} minutos para retornar, ` +
              'após esse prazo, o código da sala expirará.'
            );
          }
        } else if (members === 2) {
          message('Dois jogadores conectados! Iniciando partida.');
        }
      },
      error => {
        message(
          `Erro ao acompanhar sala: ${error.message}`
        );
      }
    );
  }
  
  close.addEventListener('click', () => {
    document.querySelector('input[name="game-mode"][value="pvp"]')?.click();
  });
  
  create.addEventListener('click', async () => {
    if (busy || room) return;
    const name = selectedName();
    const preference = colorInputs.find(input => input.checked)?.value;
    const creatorSide = preference === 'white' || preference === 'black' ? preference :
      (crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'white' : 'black');
    const selection = selectedVariant();
    if (!selection) return;
    const timeControl = selectedTimeControl();
    
    setBusy(true);
    
    try {
      const svc = await services();
      const uid = svc.authentication.currentUser.uid;
      
      let result;
      let id;
      
      for (let attempt = 0; attempt < 5; attempt++) {
        id = generateCode();
        
        const path = svc.db.ref(
          svc.database,
          `rooms/${id}`
        );
        
        result = await svc.db.runTransaction(
          path,
          existing => {
            if (existing !== null) return;
            
            return {
              createdAt: Date.now(),
              creatorSide,
              status: 'waiting',
              round: 0,
              variant: selection.variant,
              chess960Position: selection.chess960Position,
              timeControl,
              players: {
                [creatorSide]: makePlayer(uid, name)
              }
            };
          }, { applyLocally: false }
        );
        
        if (result.committed) break;
      }
      
      if (!result?.committed) {
        throw new Error(
          'Não foi possível gerar uma sala disponível.'
        );
      }
      
      room = id;
      updateTimeLock(true);
      updateVariantLock(true);
      ownSide = creatorSide;
      activeServices = svc;
      lastMatchPly = -1;
      readyNotified = false;
      observedRound = null;
      lastReconnectKey = null;
      terminalNotice = null;
      input.value = id;
      
      watch(svc, id);
      startPresence(svc, id);
      
    } catch (error) {
      console.error('[PvP] Criar sala:', error);
      message(`Não foi possível criar: ${error.message}`);
    } finally {
      setBusy(false);
    }
  });
  
  // Cria erros de entrada esperados para exibir mensagens sem registrar falhas no console
  function lobbyEntryError(code, text) {
    const error = new Error(text);
    error.lobbyCode = code;
    return error;
  }
  
  // Define a mensagem exibida quando uma sala não permite a entrada
  function entryUnavailableText(data) {
    if (!data) return 'Sala não encontrada. Confira o código informado.';
    if (data.status === 'waiting' && data.players?.white && data.players?.black) {
      return 'Esta sala já possui dois jogadores. Confira o código ou peça uma nova sala.';
    }
    return 'A sessão anterior ainda pode estar ativa ou a vaga está reservada. Aguarde alguns segundos e tente novamente.';
  }
  
  join.addEventListener('click', async () => {
    if (busy || room) return;
    
    const name = selectedName();
    const id = input.value.trim().toUpperCase();
    
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(id)) {
      message('Informe um código válido de 6 caracteres.');
      return;
    }
    
    setBusy(true);
    
    try {
      const svc = await services();
      const uid = svc.authentication.currentUser.uid;
      
      const path = svc.db.ref(
        svc.database,
        `rooms/${id}`
      );
      
      const initial = await svc.db.get(path);
      
      if (!initial.exists()) {
        throw lobbyEntryError('not-found', 'Sala não encontrada. Confira o código informado.');
      }
      
      const data = initial.val();
      
      const returningSide = ['white', 'black'].find(side =>
        isOwnPlayer(data.players?.[side], uid) &&
        data.rejoinable === true &&
        data.terminal !== true && [
          'interrupted',
          'reconnecting',
          'reconnect-failed',
          'reconnect-declined'
        ].includes(data.status)
      );
      if (isWaitingRoomExpired(data)) {
        throw lobbyEntryError(
          'expired',
          'O prazo de retorno do criador expirou. Crie uma nova sala.'
        );
      }
      
      const waitingSide = findWaitingSide(data, uid, id);
      
      const freshJoin = data.status === 'waiting' && (
        Boolean(waitingSide) ||
        Boolean(data.players?.white) !== Boolean(data.players?.black)
      );
      if (!returningSide && !freshJoin) {
        throw lobbyEntryError('unavailable', entryUnavailableText(data));
      }
      
      // Define a preferência de cor para a próxima partida
      const preference = colorInputs.find(input => input.checked)?.value;
      
      const preferredSide = ['white', 'black'].includes(preference) ?
        preference :
        (crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'white' : 'black');
      
      const reconnectId = crypto.randomUUID();
      const reconnectExpiresAt = Date.now() + 60000;
      
      const result = await svc.db.runTransaction(path, existing => {
        if (existing === null) existing = data;
        if (!existing) return;
        if (isWaitingRoomExpired(existing)) return;
        
        const players = { ...(existing.players || {}) };
        
        // Recupera a vaga original antes do início da partida
        if (existing.status === 'waiting') {
          const reservedSide = findWaitingSide(existing, uid, id);
          
          if (reservedSide) {
            const previous = players[reservedSide];
            
            const presence = {
              ...existing.presence
            };
            
            const disconnectedAt = {
              ...existing.disconnectedAt
            };
            
            if (previous.sessionId !== sessionId) {
              delete presence[previous.sessionId];
              delete disconnectedAt[previous.sessionId];
            }
            
            players[reservedSide] = {
              ...previous,
              sessionId,
              connected: true
            };
            
            return {
              ...existing,
              players,
              presence,
              disconnectedAt
            };
          }
        }
        
        const returning = ['white', 'black'].find(side =>
          isOwnPlayer(players[side], uid) &&
          existing.rejoinable === true &&
          existing.terminal !== true && [
            'interrupted',
            'reconnecting',
            'reconnect-failed',
            'reconnect-declined'
          ].includes(existing.status)
        );
        
        if (returning && existing.status === 'reconnecting') {
          players[returning] = {
            ...players[returning],
            connected: true
          };
          
          return {
            ...existing,
            players,
            presence: { ...existing.presence, [sessionId]: true }
          };
        }
        
        if (
          returning && ['ready', 'interrupted', 'reconnect-failed', 'reconnect-declined']
          .includes(existing.status)
        ) {
          players[returning] = {
            ...players[returning],
            connected: true
          };
          
          return {
            ...existing,
            players,
            presence: { ...existing.presence, [sessionId]: true },
            status: 'reconnecting',
            reconnect: {
              id: reconnectId,
              from: returning,
              preferredSide,
              accepted: {
                [returning]: true
              },
              expiresAt: reconnectExpiresAt
            }
          };
        }
        
        if (
          existing.status !== 'waiting' ||
          Boolean(players.white) === Boolean(players.black) || ['white', 'black'].some(side => isOwnPlayer(players[side], uid))
        ) {
          return;
        }
        
        const vacantSide = players.white ? 'black' : 'white';
        players[vacantSide] = {
          ...makePlayer(uid, name),
          connected: true
        };
        
        return {
          ...existing,
          players,
          status: 'waiting'
        };
      }, { applyLocally: false });
      
      if (!result.committed) {
        const latest = (await svc.db.get(path)).val();
        
        throw lobbyEntryError('unavailable', entryUnavailableText(latest));
      }
      
      const finalData = result.snapshot.val();
      
      const assignedSide = ['white', 'black'].find(side =>
        isOwnPlayer(finalData?.players?.[side], uid) &&
        finalData.players[side]?.connected !== false
      );
      if (!assignedSide) throw lobbyEntryError('unavailable', 'Não foi possível recuperar sua vaga. Aguarde alguns segundos e tente novamente.');
      
      room = id;
      updateTimeLock(true);
      updateVariantLock(true);
      ownSide = assignedSide;
      activeServices = svc;
      lastMatchPly = -1;
      readyNotified = false;
      observedRound = null;
      lastReconnectKey = null;
      terminalNotice = null;
      input.value = id;
      saveWaitingSession(id);
      watch(svc, id);
      startPresence(svc, id);
      
      
    } catch (error) {
      if (error?.lobbyCode) {
        message(`Não foi possível entrar na sala. ${error.message}`);
      } else {
        console.error('[PvP] Entrar na sala:', error);
        message('Falha ao conectar à sala. Verifique sua internet e tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  });
  
  leave.addEventListener('click', async () => {
    if (!room || busy) return;
    
    setBusy(true);
    
    try {
      const svc = await services();
      const uid = svc.authentication.currentUser.uid;
      const id = room;
      
      const path = svc.db.ref(
        svc.database,
        `rooms/${id}`
      );
      
      await svc.db.runTransaction(path, data => {
        if (!data) return;
        const players = { ...(data.players || {}) };
        const side = ['white', 'black'].find(color => isOwnPlayer(players[color], uid));
        if (!side) return;
        
        if (data.status === 'waiting') {
          if (side === data.creatorSide) return null;
          
          return {
            ...data,
            players: {
              ...players,
              [side]: {
                ...players[side],
                connected: false
              }
            },
            presence: {
              ...data.presence,
              [sessionId]: false
            },
            disconnectedAt: {
              ...data.disconnectedAt,
              [sessionId]: svc.db.serverTimestamp()
            }
          };
        }
        
        const rejoinable = isNormalFinish(data) && !['abort', 'abandon'].includes(data.outcome?.type);
        players[side] = { ...players[side], connected: false };
        return {
          ...data,
          players,
          outcome: rejoinable ? (data.outcome || null) : departureResult(data, side),
          rejoinable,
          terminal: !rejoinable,
          status: ['reconnect-declined', 'reconnect-failed'].includes(data.status) ?
            data.status : 'interrupted',
          reconnect: null,
          interruptedBy: side,
          departureKind: 'left',
          interruptedAt: Date.now(),
          drawOffer: null,
          rematchOffer: null
        };
      }, { applyLocally: false });
      
      clearWaitingSession(id);
      await stopPresence();
      clearReconnectTimer();
      stopWatching();
      
      room = null;
      updateTimeLock(false);
      updateVariantLock(false);
      ownSide = null;
      activeServices = null;
      readyNotified = false;
      observedRound = null;
      lastReconnectKey = null;
      terminalNotice = null;
      lastMatchPly = -1;
      onLeave();
      current.textContent = '';
      
      message('Você saiu da sala.');
      
    } catch (error) {
      console.error('[PvP] Sair da sala:', error);
      message(`Erro ao sair: ${error.message}`);
      document.dispatchEvent(new Event('chess:online-leave-failed'));
    } finally {
      setBusy(false);
    }
  });
}

// Identifica partidas online encerradas normalmente
export function isNormalFinish(data) {
  return data.outcome?.type === 'draw' || data.outcome?.type === 'resign' ||
    data.match?.state?.gameOver === true;
}

// Define o resultado de uma saída conforme a existência de lances na partida
export function departureResult(data, side) {
  if (data.outcome || data.match?.state?.gameOver) return data.outcome || null;
  const ply = Number(data.match?.ply || 0);
  return ply > 0 ? { type: 'abandon', loser: side } : { type: 'abort', loser: side };
}

// Lê e valida a variante selecionada para uma partida online
export function readOnlineVariant(positionInput) {
  const variant = document.querySelector('input[name="chess-variant"]:checked')?.value;
  const chess960Position = Number(positionInput.value);
  
  if (variant === 'chess960' &&
    (!Number.isInteger(chess960Position) || chess960Position < 0 ||
      chess960Position > 959 || positionInput.value.trim() === '')) {
    positionInput.setCustomValidity('Escolha uma posição Chess960 entre 0 e 959.');
    positionInput.reportValidity();
    return null;
  }
  
  positionInput.setCustomValidity('');
  return {
    variant: variant === 'chess960' ? 'chess960' : 'classic',
    chess960Position: variant === 'chess960' ? chess960Position : 518
  };
}

// Obtém o tempo inicial e o incremento selecionados para a partida
export function readOnlineTimeControl() {
  const chosen = document.querySelector('input[name="game-time"]:checked');
  return {
    initialTime: Number(chosen?.value ?? 600000),
    incrementTime: Number(chosen?.dataset.increment ?? 0)
  };
}

// Adiciona um estado ao replay online quando o número de lances ainda não foi registrado
export function appendOnlineReplaySnapshot(snapshots, state, ply) {
  if (!snapshots.some(snapshot => snapshot.moveHistory.length === ply)) {
    snapshots.push(structuredClone(state));
  }
  return snapshots;
}

// Reconstrói o replay compartilhado, preservando a posição inicial local
export function rebuildOnlineReplayHistory(snapshots, timeline) {
  if (!Array.isArray(timeline) || !timeline.length) return snapshots;
  
  const localInitial = snapshots.find(snapshot => snapshot.moveHistory.length === 0);
  const rebuilt = timeline
    .filter(item => item && Number.isInteger(item.ply) &&
      item.state && Array.isArray(item.state.moveHistory))
    .sort((a, b) => a.ply - b.ply)
    .filter((item, index, items) => index === 0 || item.ply !== items[index - 1].ply)
    .map(item => structuredClone(item.state));
  
  if (localInitial && !rebuilt.some(snapshot => snapshot.moveHistory.length === 0)) {
    rebuilt.unshift(localInitial);
  }
  return rebuilt;
}

// Organiza os estados do replay por meio-lance, incluindo o estado final
export function buildOnlineReplayStates(snapshots, finalState) {
  const byPly = new Map();
  for (const snapshot of snapshots ?? []) {
    const ply = snapshot?.moveHistory?.length;
    if (Number.isInteger(ply) && ply >= 0) byPly.set(ply, structuredClone(snapshot));
  }
  const finalPly = finalState?.moveHistory?.length;
  if (Number.isInteger(finalPly)) byPly.set(finalPly, structuredClone(finalState));
  return [...byPly.entries()].sort((a, b) => a[0] - b[0]).map(([, state]) => state);
}

// Reconstrói capturas ausentes nos estados do replay sem modificar os dados originais
export function completeOnlineReplayCaptures(states) {
  const result = structuredClone(states);
  const accumulated = { white: [], black: [] };
  for (let i = 0; i < result.length; i++) {
    const state = result[i];
    const recorded = state.capturedPieces;
    const previous = result[i - 1];
    const mover = state.moveHistory?.at(-1)?.color;
    const validMover = mover === 'white' || mover === 'black';
    if (recorded) {
      for (const color of ['white', 'black']) {
        if (Array.isArray(recorded[color]) && recorded[color].length > accumulated[color].length) {
          accumulated[color] = structuredClone(recorded[color]);
        }
      }
    }
    if (validMover && previous && Array.isArray(previous.pieces) && Array.isArray(state.pieces)) {
      const enemy = mover === 'white' ? 'black' : 'white';
      const count = pieces => pieces.filter(piece => piece.color === enemy).length;
      if (count(previous.pieces) - count(state.pieces) === 1) {
        const priorCaptures = previous.capturedPieces?.[mover]?.length ?? 0;
        const currentCaptures = recorded?.[mover]?.length ?? 0;
        if (currentCaptures <= priorCaptures) {
          const before = previous.pieces.filter(piece => piece.color === enemy);
          const after = state.pieces.filter(piece => piece.color === enemy);
          const remaining = [...after];
          const removed = [];
          for (const piece of before) {
            const index = remaining.findIndex(other => other.type === piece.type &&
              other.row === piece.row && other.col === piece.col);
            if (index >= 0) remaining.splice(index, 1);
            else removed.push(piece);
          }
          if (removed.length === 1) {
            const piece = removed[0];
            accumulated[mover].push({
              type: piece.type,
              image: `assets/svg/${piece.color}_${piece.type.toLowerCase()}.svg`
            });
          }
        }
      }
    }
    state.capturedPieces = structuredClone(accumulated);
  }
  return result;
}