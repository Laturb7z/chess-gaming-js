// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { runPublicationTransaction, samePublishedState, canRebaseInitialClock } from './onlinePublication.js';
import { appendCompactOnlineTimeline, expandOnlineTimeline } from './onlineTimeline.js';
import { firebaseConfig } from './firebaseConfig.js';
import { decideReconciliation } from './onlineReconciliation.js';

// Identifica módulos de builds diferentes; não autentica clientes.
export const BUILD_FINGERPRINT = 'c8cc70c2e9b3be681a07033e2abf1b5a7728fa76a2085c71ebccd11c719b8785';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';

let servicesPromise = null;
let serverTimeOffset = 0;
let offsetUpdatedAt = null;
let activePublicationCount = 0;
const PUBLICATION_TIME_MARGIN = 1500;
const PUBLICATION_RETRY_MARGINS = [2250, 2750];
export const serverNow = () => Date.now() + serverTimeOffset;

// Geração estável é necessária, mas não prova leitura atual.
let lastKnownConnected = null;
let connectionGeneration = 0;
function noteConnectionState(connected) {
  if (connected === lastKnownConnected) return;
  lastKnownConnected = connected;
  connectionGeneration++;
}
const isConnectedNow = () => lastKnownConnected;
const getConnectionGeneration = () => connectionGeneration;

// Diagnósticos de publicação.
const PUBLICATION_INSTRUMENTATION = true;
let publicationInstrumentationSeq = 0;

// Identifica peças nos logs; não é chave de repetição.
function instrumentPositionFingerprint(state) {
  if (!state || !Array.isArray(state.pieces)) return null;
  const summary = state.pieces
    .map(p => `${p.row ?? p.r},${p.col ?? p.c},${p.type ?? p.piece ?? ''},${p.color ?? ''}`)
    .sort()
    .join('|');
  let hash = 0;
  for (let i = 0; i < summary.length; i++) {
    hash = (hash * 31 + summary.charCodeAt(i)) | 0;
  }
  return `${state.pieces.length}:${hash}`;
}

// Logs completos em ambiente local; avisos relevantes em produção.
const verbosePublicationLogs = typeof location === 'undefined' || ['127.0.0.1', 'localhost'].includes(location.hostname);

export function instrumentLog(event, data) {
  if (!PUBLICATION_INSTRUMENTATION || (!verbosePublicationLogs && !/error|blocked|invalidate|retry/.test(event))) return;
  try {
    const entry = JSON.stringify({ event, timestamp: Date.now(), ...data });
    console.debug(`[PvP][INSTRUMENT] ${entry}`);
  } catch {
    // Instrumentação não deve interromper a partida.
  }
}

// Identifica resultados terminais sem confiar no cache do SDK.
export function terminalRoomKey(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const outcome = data.outcome;
  const state = data.match?.state;
  if (!outcome && state?.gameOver !== true) return null;
  const round = data.round ?? 0;
  const ply = data.match?.ply ?? null;
  if (!Number.isSafeInteger(round) || round < 0 ||
      (data.match && (!Number.isSafeInteger(ply) || ply < 0 || (data.match.round ?? 0) !== round))) return null;
  const white = data.players?.white;
  const black = data.players?.black;
  const isIdentity = value => typeof value === 'string' && value.length > 0;
  if (!isIdentity(white?.uid) || !isIdentity(black?.uid) || white.uid === black.uid ||
      !isIdentity(white?.sessionId) || !isIdentity(black?.sessionId)) return null;
  if (outcome) {
    if (typeof outcome !== 'object' || Array.isArray(outcome)) return null;
    const keys = Object.keys(outcome);
    if (outcome.type === 'draw' ? keys.length !== 1 :
        !['resign', 'timeout', 'abort', 'abandon'].includes(outcome.type) || keys.length !== 2 ||
        !['white', 'black'].includes(outcome.loser)) return null;
    if (!data.match && ['timeout', 'abandon'].includes(outcome.type)) return null;
  }
  if (state?.gameOver === true && !['1-0', '0-1', '1/2-1/2'].includes(state.gameResult)) return null;
  return JSON.stringify([data.createdAt ?? null, round, ply, white.uid, white.sessionId, black.uid, black.sessionId,
    outcome?.type ?? null, outcome?.loser ?? null, state?.gameOver === true, state?.gameResult ?? null,
    data.status ?? null, data.departureKind ?? null, data.interruptedBy ?? null]);
}

const hasTerminalRoom = data => Boolean(data?.outcome || data?.match?.state?.gameOver === true);

// Mesma rodada e os mesmos dois jogadores do eco local; rejeita leitura nula, malformada ou de outro contexto.
function sameRoomIdentity(data, expected) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || (data.round ?? 0) !== (expected.round ?? 0)) return false;
  const white = data.players?.white, black = data.players?.black;
  const ew = expected.players?.white, eb = expected.players?.black;
  return Boolean(white && black && ew && eb && white.uid === ew.uid && white.sessionId === ew.sessionId &&
    black.uid === eb.uid && black.sessionId === eb.sessionId);
}

// Usa a configuração efetiva do SDK, inclusive no Emulator.
export function terminalReadURL(databaseURL, roomCode) {
  if (typeof roomCode !== 'string' || !/^[A-Z0-9]{6}$/.test(roomCode)) throw new Error('Sala inválida.');
  const url = new URL(databaseURL);
  const local = url.origin === 'http://127.0.0.1:9000' && url.searchParams.get('ns') === 'demo-chess-audit';
  const production = url.protocol === 'https:' && url.origin === new URL(firebaseConfig.databaseURL).origin && !url.search;
  if ((!local && !production) || url.username || url.password || url.hash || url.pathname !== '/' ||
      (local && (url.searchParams.getAll('ns').length !== 1 || [...url.searchParams.keys()].some(k => k !== 'ns')))) {
    throw new Error('Destino de confirmação inválido.');
  }
  url.pathname = `/rooms/${roomCode}.json`;
  return url;
}

// Confirma o resultado específico por leitura única, sem fallback para cache.
export async function confirmTerminalRoom({ databaseURL, roomCode, user, expected, isCurrent,
  fetchImpl = globalThis.fetch, attempts = 3, timeoutMs = 4000, delays = [400, 1200] }) {
  const key = terminalRoomKey(expected);
  const current = () => { try { return isCurrent() === true; } catch { return false; } };
  if (!key || !user || !['white', 'black'].some(side => expected.players[side]?.uid === user.uid) || !current() ||
      typeof fetchImpl !== 'function' || !Number.isInteger(attempts) || attempts < 1 || attempts > 5 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000 ||
      !Array.isArray(delays) || delays.some(ms => !Number.isInteger(ms) || ms < 0 || ms > 5000)) return null;
  let hasValidRead = false, lastValidRead = null; // última leitura HTTP válida (200+JSON), mesmo que não bata com o eco local
  for (let attempt = 0; attempt < attempts && current(); attempt++) {
    const controller = new AbortController();
    let timer;
    let httpOk = false;
    const started = performance.now();
    try {
      const operation = async () => {
        const url = terminalReadURL(databaseURL, roomCode);
        const token = await user.getIdToken();
        if (typeof token !== 'string' || !token || controller.signal.aborted || !current()) return null;
        url.searchParams.set('auth', token);
        const response = await fetchImpl(url.href, { method: 'GET', cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal }).catch(() => ({ ok: false, status: 0 }));
        if (!response.ok || response.status !== 200) return null;
        httpOk = true;
        return await response.json();
      };
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
      });
      const data = await Promise.race([operation(), deadline]);
      if (!current()) return null;
      if (!controller.signal.aborted && performance.now() - started < timeoutMs && httpOk) {
        const remoteKey = terminalRoomKey(data);
        if (remoteKey === key) return data;
        if (sameRoomIdentity(data, expected)) {
          // Uma leitura incompatível da mesma partida só sinaliza divergência após as tentativas.
          hasValidRead = true;
          lastValidRead = data;
        }
        // Leitura nula, malformada ou de outra rodada/identidade: não prova nem desmente o candidato, só tenta de novo.
      }
    } catch {
      // Não propaga URL autenticada, credencial ou exceção de transporte.
    } finally { clearTimeout(timer); }
    if (attempt + 1 < attempts && current()) await new Promise(resolve => setTimeout(resolve, delays[attempt] ?? 0));
  }
  if (!current()) return null;
  // Classifica a divergência observada, sem confundi-la com indisponibilidade.
  return hasValidRead ? { diverged: true, data: lastValidRead } : null;
}

// Mantém somente a confirmação do contexto mais recente e permite nova tentativa.
export function createTerminalRoomGate({ confirm, apply, pending, diverge = () => {}, isCurrent }) {
  let ticket = null;
  let lastTerminal = null; // sobrevive a observações não-terminais, ao contrário do ticket, para comparar com o próximo terminal da mesma rodada
  let settled = false; // true assim que o terminal da rodada atual já foi confirmado e aplicado; depois disso, nova escrita legítima (ex.: desconexão pós-partida) não é mais tratada como divergência pelo atalho
  let running = false;
  let requested = false;
  const cancel = () => { ticket = null; requested = false; pending('idle'); };
  const retry = async () => {
    if (!ticket || !isCurrent()) return;
    if (running) { requested = true; return; }
    const request = ticket;
    running = true;
    requested = false;
    pending('confirming');
    const valid = () => ticket === request && isCurrent();
    let confirmed = null;
    try { confirmed = await confirm(request.data, valid); } catch {}
    running = false;
    if (!isCurrent()) return;
    if (valid()) {
      const matched = confirmed && !confirmed.diverged &&
        terminalRoomKey(confirmed) === terminalRoomKey(request.data) && terminalRoomKey(confirmed);
      if (matched) {
        settled = true;
        cancel();
        apply(confirmed);
      } else if (confirmed && confirmed.diverged) {
        // Servidor confirmou um estado diferente do eco local: invalida, nunca aplica nenhum dos dois.
        const localData = request.data;
        cancel();
        diverge(localData, confirmed.data);
      } else pending('unconfirmed');
    }
    // Agrupa eventos concorrentes sem criar uma fila ilimitada de leituras.
    if (ticket && (ticket !== request || requested)) void retry();
  };
  const observe = data => {
    if (!isCurrent()) return;
    if (!hasTerminalRoom(data)) {
      // Atualizações não terminais da mesma rodada preservam a confirmação pendente.
      if (!ticket || (ticket.data.round ?? 0) !== (data.round ?? 0)) cancel();
      apply(data);
      return;
    }
    // Usa a última observação terminal, não o ticket (que agora sobrevive a eventos não-terminais da mesma rodada).
    const previous = lastTerminal;
    const sameRound = previous && (previous.round ?? 0) === (data.round ?? 0);
    // Compara somente antes de confirmar o encerramento da rodada.
    const previousKey = sameRound && !settled && terminalRoomKey(previous);
    const nextKey = terminalRoomKey(data);
    // O atalho local sinaliza divergência entre observações terminais ainda não confirmadas.
    if (previousKey && nextKey && previousKey !== nextKey) { cancel(); diverge(previous, data); return; }
    if (!sameRound) settled = false;
    lastTerminal = data;
    ticket = { data };
    void retry();
  };
  return { observe, retry, cancel };
}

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
      persistence: auth.browserSessionPersistence
    });
    
    await authentication.authStateReady();
    
    if (!authentication.currentUser) {
      await auth.signInAnonymously(authentication);
    }
    
    const database = db.getDatabase(firebaseApp);
    const offsetRef = db.ref(database, '.info/serverTimeOffset');
    
    // Aguarda a sincronização inicial e mantém o relógio atualizado
    await new Promise((resolve, reject) => {
      db.onValue(
        offsetRef,
        snapshot => {
          const previousOffset = serverTimeOffset;
          serverTimeOffset = Number(snapshot.val()) || 0;
          offsetUpdatedAt = performance.now();
          instrumentLog('offset-update', { previousOffset, serverTimeOffset });
          resolve();
        },
        reject
      );
    });

    // Registra o fingerprint e as margens efetivamente utilizados.
    instrumentLog('diagnostic-init', {
      buildFingerprint: BUILD_FINGERPRINT,
      publicationTimeMargin: PUBLICATION_TIME_MARGIN,
      publicationRetryMargins: PUBLICATION_RETRY_MARGINS,
      maxPublicationAttempts: 1 + PUBLICATION_RETRY_MARGINS.length
    });

    return {
      auth,
      db,
      authentication,
      database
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

// Uma rodada confirmada não pode regredir.
export function isObsoleteRoomRound(observedRound, incomingRound) {
  return Number.isInteger(observedRound) && (incomingRound ?? 0) < observedRound;
}

export function setupOnlineLobby(callbacks = {}) {
  const {
    onReady = () => {}, onState = () => {}, onLeave = () => {}, onOpponentLeft = () => {}, onVoluntaryExit = () => {}, onOffer = () => {}, onOutcome = () => {}, onRematch = () => {}, onRound = () => {}, onReconnectPrompt = () => {}, onReconnectWaiting = () => {}, onReconnectFailed = () => {}, onReconnectDeclined = () => {}, onInvalidate = () => {}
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
  
  const confirmationStatus = document.getElementById('online-confirmation-status');
  const confirmationRetry = document.getElementById('online-confirmation-retry');
  let terminalGate = null;
  const showConfirmation = phase => {
    if (confirmationStatus) {
      confirmationStatus.hidden = phase !== 'unconfirmed';
      confirmationStatus.textContent = phase === 'unconfirmed' ? 'Resultado ainda não confirmado. Tente novamente ao recuperar a conexão.' : '';
    }
    if (confirmationRetry) confirmationRetry.hidden = phase !== 'unconfirmed';
  };
  confirmationRetry?.addEventListener('click', () => { void terminalGate?.retry(); });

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
  
  // / Inicia o monitoramento de presença do jogador na sala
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
          noteConnectionState(Boolean(snapshot.val()));
          instrumentLog('connection-state', { roomCode: code, connected: Boolean(snapshot.val()), connectionGeneration });
          if (
            !snapshot.val() ||
            generation !== presenceGeneration ||
            room !== code
          ) return;
          
          void terminalGate?.retry();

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
        
        // Solicita timeout antes de abandono ou aborto se houver expiração.
        const outcome = computeExpiredTimeoutOutcome(data) || departureResult(data, disconnectedSide);
        
        return {
          ...data,
          players,
          outcome,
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
  let lastClockAnchor = null;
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
      if (type === 'start-clock') {
        if (ownSide !== 'white' || finished || current.round !== initial.round || current.match?.ply !== 0 || current.match.turnStartedAt !== 0) return;
        return { ...current, match: { ...current.match, turnStartedAt: svc.db.serverTimestamp() } };
      }
      if (type === 'resign') {
        return { ...current, outcome: { type: 'resign', loser: ownSide }, drawOffer: null };
      }
      if (type === 'timeout') {
        // Ambos os lados podem solicitar timeout; o servidor valida a expiração.
        const outcome = computeExpiredTimeoutOutcome(current);
        if (!outcome) return;
        return { ...current, outcome, drawOffer: null, rematchOffer: null };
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
  
  // Registra detalhes sem alterar a classificação.
  async function publishState(state, publishingRound, isCurrent, origin = 'desconhecida', detail = null) {
    if (!room || !ownSide || !activeServices || !Number.isInteger(publishingRound) || !isCurrent()) return 'obsolete';
    const svc = activeServices;
    const code = room;
    const side = ownSide;
    const uid = svc.authentication.currentUser.uid;
    const path = svc.db.ref(svc.database, `rooms/${code}`);
    const currentOperation = () => isCurrent() && room === code && ownSide === side && activeServices === svc;
    const readStarted = performance.now();
    const initial = (await svc.db.get(path)).val();
    const initialReadMs = performance.now() - readStarted;
    if (!currentOperation()) return 'obsolete';

    if ((initial?.round || 0) !== publishingRound || !initial || initial.outcome || initial.status !== 'ready' ||
      !isOwnPlayer(initial.players?.[side], uid)) {
      if (detail) Object.assign(detail, { cause: 'estado-inicial-invalido', initial, nextPly: state.moveHistory?.length ?? 0, proposedState: state });
      return 'rejected';
    }

    const nextPly = state.moveHistory?.length ?? 0;
    const lastMove = state.moveHistory?.at(-1);
    const move = lastMove?.san || lastMove?.notation || null;
    let hadRejection = false;

    // Identificação da publicação para diagnóstico.
    const pubId = PUBLICATION_INSTRUMENTATION ? `pub-${++publicationInstrumentationSeq}` : null;
    const pubStartedAt = PUBLICATION_INSTRUMENTATION ? Date.now() : 0;
    let attemptCount = 0;
    let transactionCount = 0;
    let lastCallbackAt = null;
    activePublicationCount++;
    try {
    instrumentLog('publish-start', {
      pubId, roomCode: code, side, origin, move,
      round: publishingRound, nextPly, localTurn: state.currentPlayer,
      localPositionKey: instrumentPositionFingerprint(state),
      previousPublicationState: initial?.match ? {
        ply: initial.match.ply, turn: initial.match.turn,
        turnStartedAt: initial.match.turnStartedAt,
        budgetWhite: initial.match.budgetWhite, budgetBlack: initial.match.budgetBlack
      } : null,
      startedAt: pubStartedAt, initialReadMs, activePublicationCount
    });
    // --- fim da instrumentação deste trecho ---

    let firstAttempt = true;
    let permissionRejected = false;
    let initialMismatch = false;
    // Distingue guard estrutural, rejeição e âncora inicial.
    let lastGuardReason = null;
    let publicationMargin = PUBLICATION_TIME_MARGIN;
    let lastTiming = null;
    let lastProposalAt = null;
    const publishAttempt = () => {
      transactionCount++;
      let callbackCount = 0;
      return runPublicationTransaction(
      update => svc.db.runTransaction(path, current => {
        attemptCount += 1;
        callbackCount++;
        const callbackAt = performance.now();
        instrumentLog('publish-callback', { pubId, attemptCount, transactionCount, callbackCount,
          cacheNull: current === null, intervalMs: lastCallbackAt === null ? null : callbackAt - lastCallbackAt });
        lastCallbackAt = callbackAt;
        const staleClockStart = canRebaseInitialClock(current, initial, nextPly, firstAttempt);
        if (staleClockStart) instrumentLog('publish-clock-rebase', {
          pubId, attemptCount, cachedAnchor: current.match.turnStartedAt,
          initialAnchor: initial.match.turnStartedAt
        });
        const base = firstAttempt && (current === null || staleClockStart) ? initial : current;
        firstAttempt = false;
        return update(base);
      }, { applyLocally: false }), current => {
        lastGuardReason = null;

        if (room !== code || ownSide !== side || current.status !== 'ready' ||
          current.outcome || (current.round || 0) !== publishingRound ||
          !isOwnPlayer(current.players?.[side], uid)) {
          lastGuardReason = 'sala-jogador-round-outcome';
          instrumentLog('publish-attempt-blocked', { pubId, attemptCount, guard: 'sala/jogador/round/outcome' });
          return;
        }

        const previous = current.match;
        const compareStarted = performance.now();
        const matchesInitial = samePublishedState(previous, initial.match) && samePublishedState(current.timeControl, initial.timeControl);
        const compareMs = performance.now() - compareStarted;
        if (!matchesInitial) {
          initialMismatch = true;
          lastGuardReason = 'estado-inicial';
          instrumentLog('publish-attempt-blocked', { pubId, attemptCount, guard: 'estado-inicial', compareMs, cachedAnchor: previous?.turnStartedAt, initialAnchor: initial.match?.turnStartedAt, differingFields: Object.keys({...previous, ...initial.match}).filter(key => !samePublishedState(previous?.[key], initial.match?.[key])) });
          return;
        }

        if (previous && (
            previous.state?.gameOver ||
            previous.round !== publishingRound ||
            nextPly !== previous.ply + 1 ||
            previous.turn !== side
          )) {
          lastGuardReason = 'sequencia-ply-turno';
          instrumentLog('publish-attempt-blocked', {
            pubId, attemptCount, guard: 'sequencia-ply-turno',
            remoteRound: previous.round, remotePly: previous.ply, remoteTurn: previous.turn,
            expectedNextPly: nextPly
          });
          return;
        }

        if (!previous && (side !== 'white' || nextPly !== 0)) {
          lastGuardReason = 'primeiro-lance-invalido';
          instrumentLog('publish-attempt-blocked', { pubId, attemptCount, guard: 'primeiro-lance-invalido' });
          return;
        }
        if (previous && !(previous.turnStartedAt > 0)) {
          lastGuardReason = 'relogio-nao-iniciado';
          instrumentLog('publish-attempt-blocked', { pubId, attemptCount, guard: 'relogio-nao-iniciado' });
          return;
        }

        if (state.currentPlayer !== (nextPly % 2 === 0 ? 'white' : 'black')) {
          lastGuardReason = 'currentPlayer-paridade-ply';
          instrumentLog('publish-attempt-blocked', { pubId, attemptCount, guard: 'currentPlayer-paridade-ply' });
          return;
        }

        const compactTimeline = appendCompactOnlineTimeline(previous?.timeline, previous?.state, previous?.ply, state, nextPly);
        if (!compactTimeline) {
          lastGuardReason = 'compactacao-falhou';
          return;
        }

        // Recalcula apenas o orçamento de quem moveu.
        let payloadMetrics = null;
        if (PUBLICATION_INSTRUMENTATION) {
          try {
            const measureStarted = performance.now();
            const encoder = new TextEncoder();
            const bytes = value => encoder.encode(JSON.stringify(value)).byteLength;
            payloadMetrics = { timelineEntries: compactTimeline.length, timelineBytes: bytes(compactTimeline),
              historyMetrics: Object.fromEntries(['moveHistory', 'positionHistory'].map(key => [key, {
                currentBytes: bytes(state[key] ?? null),
                storedTimelineBytes: compactTimeline.reduce((sum, item) => sum + bytes(item.historyDeltas?.[key] ?? item.state?.[key] ?? null), 0),
                compactedEntries: compactTimeline.filter(item => item.historyDeltas?.[key]).length
              }])),
              stateBytes: bytes(state), previousRoomBytes: bytes(current),
              proposedRoomBytes: bytes({ ...current, match: { ...previous, state, timeline: compactTimeline } }),
              serializationMs: performance.now() - measureStarted };
          } catch {} // diagnóstico opcional
        }
        const incrementTime = current.timeControl?.incrementTime || 0;
        const initialBudget = current.timeControl?.initialTime;
        const mover = previous ? previous.turn : null;
        let budgetWhite, budgetBlack;
        let instrumentTiming = null;
        if (!previous) {
          budgetWhite = initialBudget;
          budgetBlack = initialBudget;
        } else {
          const nowEstimate = serverNow();
          const elapsed = Math.max(0, nowEstimate + publicationMargin - Number(previous.turnStartedAt));
          const moverPreviousBudget = mover === 'white' ? previous.budgetWhite : previous.budgetBlack;
          const moverBudget = Math.max(0, (Number(moverPreviousBudget) || 0) - elapsed + incrementTime);
          budgetWhite = mover === 'white' ? moverBudget : previous.budgetWhite;
          budgetBlack = mover === 'black' ? moverBudget : previous.budgetBlack;
          instrumentTiming = {
            serverTimeOffset, nowEstimate, offsetAgeMs: offsetUpdatedAt === null ? null : performance.now() - offsetUpdatedAt, turnStartedAt: previous.turnStartedAt,
            publicationTimeMargin: publicationMargin, elapsed, incrementTime,
            remainingBeforeMargin: Number(moverPreviousBudget) - (nowEstimate - Number(previous.turnStartedAt)),
            moverPreviousBudget, moverBudget
          };
        }

        lastTiming = instrumentTiming;
        lastProposalAt = performance.now();
        instrumentLog('publish-attempt-ok', {
          pubId, attemptCount, transactionCount, callbackCount, compareMs, payloadMetrics, mover, remotePly: previous?.ply ?? null, remoteTurn: previous?.turn ?? null,
          remotePositionKey: instrumentPositionFingerprint(previous?.state),
          localPositionKey: instrumentPositionFingerprint(state),
          timing: instrumentTiming, publishedBudgetWhite: budgetWhite, publishedBudgetBlack: budgetBlack
        });

        return {
          ...current,
          match: {
            round: publishingRound,
            ply: nextPly,
            turn: state.currentPlayer,
            state,
            timeline: compactTimeline,
            updatedAt: Math.max(Date.now(), previous?.updatedAt || 0),
            turnStartedAt: previous ? svc.db.serverTimestamp() : 0,
            budgetWhite,
            budgetBlack
          }
        };
      }, currentOperation, (error, classification) => {
        permissionRejected = classification === 'rejected';
        hadRejection ||= permissionRejected;
        instrumentLog('publish-error', {
          pubId, attemptCount, move, nextPly, classification,
          errorCode: error?.code ?? null, errorMessage: error?.message ?? null,
          temporalWindow: lastTiming ? {
            earliestServerNow: lastTiming.nowEstimate + lastTiming.publicationTimeMargin - 3000,
            latestServerNow: lastTiming.nowEstimate + lastTiming.publicationTimeMargin,
            deadline: lastTiming.turnStartedAt + lastTiming.moverPreviousBudget,
            responseEstimate: serverNow(),
            proposalToErrorMs: performance.now() - lastProposalAt
          } : null
        });
      });
    };

    let result = await publishAttempt();
    // Retentativa limitada, respeitando o orçamento permitido.
    for (let retry = 0; retry < 2 && result === 'rejected' && (permissionRejected || initialMismatch) && currentOperation() && initial.match; retry++) {
      try {
        const fresh = (await svc.db.get(path)).val();
        if (!currentOperation()) return 'obsolete';
        const previous = fresh?.match;
        const budget = side === 'white' ? previous?.budgetWhite : previous?.budgetBlack;
        if (fresh?.status === 'ready' && !fresh.outcome && (fresh.round || 0) === publishingRound &&
          isOwnPlayer(fresh.players?.[side], uid) && previous?.turn === side &&
          !previous.state?.gameOver && previous.turnStartedAt > 0 &&
          Number.isFinite(budget) && budget > serverNow() - previous.turnStartedAt &&
          samePublishedState(previous, initial.match) && samePublishedState(fresh.timeControl, initial.timeControl)) {
          // Experimento: desloca a janela somente após rejeição de uma proposta temporal.
          if (permissionRejected && lastTiming) publicationMargin = PUBLICATION_RETRY_MARGINS[retry];
          instrumentLog('publish-retry', { pubId, attemptCount, move, nextPly, publicationMargin, retry: retry + 1, reason: initialMismatch ? 'estado-inicial-reconsulta' : 'permission-denied-estado-intacto' });
          firstAttempt = true;
          permissionRejected = false;
          initialMismatch = false;
          lastTiming = null;
          lastProposalAt = null;
          result = await publishAttempt();
        } else {
          instrumentLog('publish-retry-blocked', { pubId, reason: 'estado-alterado-ou-expirado' });
          break;
        }
      } catch (error) {
        instrumentLog('publish-retry-blocked', { pubId, reason: error?.message ?? 'consulta-falhou' });
        break;
      }
    }

    // Só permission_denied permite recuperação não destrutiva.
    const cause = result !== 'rejected' ? null :
      permissionRejected ? 'permission-denied' :
      initialMismatch ? 'initial-mismatch' :
      lastGuardReason || 'causa-desconhecida';

    instrumentLog('publish-end', {
      pubId, roomCode: code, side, origin, move, round: publishingRound, nextPly,
      attemptCount, transactionCount, durationMs: PUBLICATION_INSTRUMENTATION ? Date.now() - pubStartedAt : null,
      classification: result, cause,
      moveStatus: result === 'committed' ? (hadRejection || transactionCount > 1 ? 'recuperado' : 'confirmado') : result === 'rejected' ? 'rejeitado' : result
    });

    if (detail) Object.assign(detail, { cause, initial, nextPly, proposedState: state });
    return result;
    } finally { activePublicationCount--; }
  }
  
  // Busca por ply; entrada ausente não comprova divergência.
  function extractTimelineStateAtPly(freshMatch, ply) {
    if (!freshMatch || !Number.isInteger(ply) || ply < 0) return { found: false, state: null };
    try {
      const expanded = expandOnlineTimeline(freshMatch.timeline, freshMatch.state);
      const entry = expanded.find(item => item && item.ply === ply);
      return entry ? { found: true, state: entry.state } : { found: false, state: null };
    } catch {
      return { found: false, state: null };
    }
  }

  // Confirma pelo servidor usando a autenticação e o contexto ativos.
  function confirmRoomTerminal(svc, code, expected, valid) {
    const user = svc.authentication.currentUser;
    return confirmTerminalRoom({ databaseURL: svc.authentication.app.options.databaseURL,
      roomCode: code, user, expected,
      isCurrent: () => valid() && svc.authentication.currentUser?.uid === user?.uid });
  }

  // Leitura sem escrita; conexão estável é necessária, não suficiente.
  async function reconcilePublication(detail) {
    const { cause, initial, nextPly, proposedState, uncertain } = detail || {};
    if (!room || !ownSide || !activeServices || !initial) {
      return { outcome: 'blocked', reason: 'reconciliacao-sem-contexto', fresh: null, connected: isConnectedNow(), connectionGeneration: getConnectionGeneration() };
    }
    const svc = activeServices;
    const side = ownSide;
    const code = room;
    const generation = watchGeneration;
    const round = observedRound;
    const uid = svc.authentication.currentUser.uid;
    const validContext = () => room === code && watchGeneration === generation && observedRound === round &&
      activeServices === svc && ownSide === side && svc.authentication.currentUser?.uid === uid;
    const connectedBefore = isConnectedNow();
    const generationBefore = getConnectionGeneration();
    instrumentLog('reconciliation-start', { cause, nextPly, publishingRound: initial.round, connected: connectedBefore, connectionGeneration: generationBefore });
    let fresh = null;
    try {
      const path = svc.db.ref(svc.database, `rooms/${room}`);
      fresh = (await svc.db.get(path)).val();
    } catch (error) {
      instrumentLog('reconciliation-read', { cause, ok: false, error: error?.message ?? String(error) });
      return { outcome: 'blocked', reason: 'leitura-falhou', fresh: null, connected: isConnectedNow(), connectionGeneration: getConnectionGeneration() };
    }
    // Um resultado recuperado pela leitura SDK ainda precisa de confirmação independente.
    if (hasTerminalRoom(fresh)) {
      const confirmed = await confirmRoomTerminal(svc, code, fresh, validContext);
      if (confirmed && confirmed.diverged) {
        // Estado lido pelo SDK não bate com o confirmado por REST: divergência, não indisponibilidade.
        return { outcome: 'invalidate', reason: 'resultado-divergente', fresh: null,
          connected: isConnectedNow(), connectionGeneration: getConnectionGeneration() };
      }
      if (!confirmed) return { outcome: 'blocked', reason: 'resultado-nao-confirmado', fresh: null,
        connected: isConnectedNow(), connectionGeneration: getConnectionGeneration() };
      fresh = confirmed;
    }
    const connectedAfter = isConnectedNow();
    const generationAfter = getConnectionGeneration();
    instrumentLog('reconciliation-read', {
      cause, ok: true, connectedBefore, connectedAfter,
      connectionStableDuringRead: connectedBefore === true && connectedAfter === true && generationBefore === generationAfter,
      freshRound: fresh?.round ?? null, freshPly: fresh?.match?.ply ?? null, freshOutcome: fresh?.outcome?.type ?? null
    });

    // Compara apenas entradas e propostas válidas da timeline.
    const timelineLookup = Boolean(fresh?.match)
      ? extractTimelineStateAtPly(fresh.match, nextPly)
      : { found: false, state: null };
    const timelineEntryFound = timelineLookup.found;
    const usableState = state => state && Array.isArray(state.pieces) && Array.isArray(state.moveHistory) && state.moveHistory.length === nextPly;
    const timelineComparisonAvailable = Boolean(timelineEntryFound && usableState(timelineLookup.state) && usableState(proposedState));
    const timelineEntryMatchesProposal = timelineComparisonAvailable && samePublishedState(timelineLookup.state, proposedState);

    // Exige conexão estável durante toda a leitura.
    const connectivitySufficient = connectedBefore === true && connectedAfter === true &&
      generationBefore === generationAfter;

    let verdict = decideReconciliation({
      cause, fresh, initial, side, uid,
      publishingRound: initial.round || 0, nextPly,
      serverNowEstimate: serverNow(),
      isOwnPlayer, samePublishedState, timelineEntryMatchesProposal, timelineEntryFound,
      connectivitySufficient, timelineComparisonAvailable, uncertain
    });

    // Uma proposta terminal rejeitada ainda pode recuperar o estado anterior não terminal.
    if (proposedState?.gameOver === true && !hasTerminalRoom(fresh) && ['confirmed', 'confirmed-advanced'].includes(verdict.outcome)) {
      verdict = { outcome: 'blocked', reason: 'resultado-nao-confirmado' };
    }

    instrumentLog('reconciliation-' + (
      verdict.outcome === 'recovered' ? 'recovered' :
      verdict.outcome === 'blocked' ? 'blocked' :
      verdict.outcome === 'timeout' ? 'timeout' :
      verdict.outcome === 'obsolete' ? 'obsolete' :
      verdict.outcome === 'invalidate' ? 'invalidated' :
      verdict.outcome === 'foreign-outcome' ? 'outcome' :
      'confirmed'
    ), { cause, outcome: verdict.outcome, reason: verdict.reason, nextPly, freshPly: fresh?.match?.ply ?? null, timelineEntryFound, connectivitySufficient });

    return { ...verdict, fresh, connected: connectedAfter, connectionGeneration: generationAfter };
  }

  // Consulta a sala sem escrita para reconciliar publicações.
  async function peekRoomMatch() {
    if (!room || !ownSide || !activeServices) return null;
    try {
      const path = activeServices.db.ref(activeServices.database, `rooms/${room}`);
      const data = (await activeServices.db.get(path)).val();
      if (!data) return null;
      return {
        round: data.round || 0,
        outcome: data.outcome || null,
        match: data.match || null
      };
    } catch (error) {
      console.error('[PvP] Falha ao reconsultar a sala:', error);
      return null;
    }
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
    terminalGate?.cancel();
    terminalGate = null;
    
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
    
    const isCurrent = () => generation === watchGeneration && room === roomCode;
    // Reutiliza a entrega validada quando a saída ocorre logo após o resultado.
    const receiveMatch = data => {
      const match = data.match;
      if (ownSide && readyNotified && match?.state &&
        (match.round ?? 0) === (data.round || 0) && (match.ply > lastMatchPly || (match.ply === lastMatchPly && match.turnStartedAt !== lastClockAnchor))) {
        lastMatchPly = match.ply;
        lastClockAnchor = match.turnStartedAt;
        // Correlaciona logs dos clientes por sala, rodada e ply.
        instrumentLog('receive-state', {
          roomCode, side: ownSide, round: match.round, ply: match.ply, turn: match.turn,
          turnStartedAt: match.turnStartedAt, budgetWhite: match.budgetWhite, budgetBlack: match.budgetBlack,
          move: match.state.moveHistory?.at(-1)?.san || match.state.moveHistory?.at(-1)?.notation || null,
          remotePositionKey: instrumentPositionFingerprint(match.state)
        });
        onState(match.state, match.ply, expandOnlineTimeline(match.timeline, match.state), {
          round: match.round,
          ply: match.ply,
          turn: match.turn,
          turnStartedAt: match.turnStartedAt,
          budgetWhite: match.budgetWhite,
          budgetBlack: match.budgetBlack
        });
      }
    };
    const applyRoom = data => {
      if (!isCurrent()) return;
      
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
      
      // Ignora rodada antiga antes de aplicar qualquer efeito.
      if (isObsoleteRoomRound(observedRound, data.round)) return;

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
        if (readyNotified && isNormalFinish(data) && (data.round || 0) === observedRound) {
          receiveMatch(data);
          if (data.outcome && data.outcome.type !== 'timeout') {
            onOutcome(data.outcome, data.departureKind, data.match?.ply);
          }
        }
        if (data.outcome?.type === 'timeout' && readyNotified) {
          onOutcome(data.outcome, data.departureKind, data.match?.ply);
          message('Partida encerrada por tempo.');
          return;
        }
        // Entrega o abandono ou aborto confirmado antes do aviso genérico de saída.
        if (readyNotified && confirmedVoluntaryDeparture(data, ownSide, observedRound)) {
          receiveMatch(data);
          onOutcome(data.outcome, data.departureKind, data.match?.ply);
          message(data.outcome.type === 'abort' ? 'Partida abortada.' : 'Vitória por abandono.');
          return;
        }
        if (data.departureKind === 'left' && data.interruptedBy !== ownSide) {
          if (!voluntaryExitNotified) {
            voluntaryExitNotified = true;
            onVoluntaryExit();
          }
          return;
        }
        if (data.outcome && ['abort', 'abandon'].includes(data.outcome.type) &&
          data.interruptedBy !== ownSide) {
          onOutcome(data.outcome, data.departureKind, data.match?.ply);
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
          peekRoomMatch,
          reconcilePublication,
          onlineAction: action,
          timeControl: data.timeControl || { initialTime: 600000, incrementTime: 0 },
          variant: data.variant === 'chess960' ? 'chess960' : 'classic',
          chess960Position: Number.isInteger(data.chess960Position) &&
            data.chess960Position >= 0 && data.chess960Position <= 959 ?
            data.chess960Position : 518,
          // Usa a rodada real da sala, inclusive na reconexão.
          round: data.round || 0,
          hasMatch: Boolean(data.match?.state)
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
      receiveMatch(data);      
      if (ownSide && readyNotified && data.outcome) {
        instrumentLog('receive-outcome', { roomCode, side: ownSide, round: data.round || 0,
          ply: match?.ply, turn: match?.turn, turnStartedAt: match?.turnStartedAt,
          budgetWhite: match?.budgetWhite, budgetBlack: match?.budgetBlack, outcome: data.outcome });
        onOutcome(data.outcome, data.departureKind, data.match?.ply);
      }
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
    };
    terminalGate = createTerminalRoomGate({
      confirm: (expected, valid) => confirmRoomTerminal(svc, roomCode, expected, valid),
      apply: applyRoom,
      pending: showConfirmation,
      diverge: (localData, remoteData) => {
        // Só relata campos estruturais, nunca a URL/credencial envolvida na confirmação.
        instrumentLog('terminal-divergence', {
          roomCode, side: ownSide,
          localRound: localData?.round ?? null, localOutcome: localData?.outcome?.type ?? null,
          remoteRound: remoteData?.round ?? null, remoteOutcome: remoteData?.outcome?.type ?? null
        });
        onInvalidate('resultado-divergente');
      },
      isCurrent
    });
    unsubscribe = svc.db.onValue(path, snapshot => {
      if (!isCurrent()) return;
      const data = snapshot.val();
      if (data && isObsoleteRoomRound(observedRound, data.round)) return;
      terminalGate.observe(data);
    }, error => {
      if (!isCurrent()) return;
      terminalGate?.cancel();
      message(`Erro ao acompanhar sala: ${error.message}`);
    });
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
  
  // Cria erros de entrada sem avisos desnecessários.
  function lobbyEntryError(code, text) {
    const error = new Error(text);
    error.lobbyCode = code;
    return error;
  }
  
  // Define a mensagem exibida quando uma sala não permite a entrada
  function entryUnavailableText(data) {
    if (!data) return 'Sala não encontrada. Confira o código informado.';
    if (data.terminal === true && data.outcome?.type === 'timeout') {
      return 'Partida encerrada por tempo. Esta sala não aceita reconexão.';
    }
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
      
      // Solicita timeout pendente; o servidor confirma a expiração.
      const resolved = await resolveExpiredTimeout(svc, path, initial.val());
      const data = resolved || initial.val();
      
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
          Boolean(players.white) === Boolean(players.black) || ['white', 'black'].some(side => players[side]?.uid === uid)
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
        
        // Timeout tem prioridade sobre saída voluntária após expiração.
        const deferred = buildDeferredTimeout(data, uid);
        if (deferred?.terminal === true && deferred.status === 'interrupted') return deferred;
        const expiredTimeout = !data.outcome ? computeExpiredTimeoutOutcome(data) : null;
        const rejoinable = expiredTimeout ? true :
          isNormalFinish(data) && !['abort', 'abandon'].includes(data.outcome?.type);
        players[side] = { ...players[side], connected: false };
        return {
          ...data,
          players,
          outcome: expiredTimeout || (rejoinable ? (data.outcome || null) : departureResult(data, side)),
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
    data.outcome?.type === 'timeout' || data.match?.state?.gameOver === true;
}

// Classifica somente a saída do adversário já confirmada na rodada atual.
export function confirmedVoluntaryDeparture(data, ownSide, observedRound) {
  if (!data || !['white', 'black'].includes(ownSide) || data.status !== 'interrupted' ||
      data.departureKind !== 'left' || data.terminal !== true || data.rejoinable === true ||
      !Number.isSafeInteger(observedRound) || (data.round ?? 0) !== observedRound || isNormalFinish(data)) return false;
  const opponent = ownSide === 'white' ? 'black' : 'white';
  if (data.interruptedBy !== opponent || data.outcome?.loser !== opponent) return false;
  const ply = data.match?.ply ?? 0;
  if (!Number.isSafeInteger(ply) || ply < 0 || (data.match && (data.match.round ?? 0) !== observedRound)) return false;
  return data.outcome.type === (ply > 0 ? 'abandon' : 'abort');
}

// Define o resultado de uma saída conforme a existência de lances na partida
export function departureResult(data, side) {
  if (data.outcome || data.match?.state?.gameOver) return data.outcome || null;
  const ply = Number(data.match?.ply || 0);
  return ply > 0 ? { type: 'abandon', loser: side } : { type: 'abort', loser: side };
}

// Estima expiração; o servidor decide.
export function computeExpiredTimeoutOutcome(data) {
  const match = data?.match;
  if (!match || match.state?.gameOver) return null;
  const loser = match.turn;
  const budget = loser === 'white' ? match.budgetWhite : match.budgetBlack;
  if (!Number.isFinite(budget) || !Number.isFinite(match.turnStartedAt) || match.turnStartedAt <= 0) return null;
  if (budget - (serverNow() - match.turnStartedAt) > 0) return null;
  return { type: 'timeout', loser };
}

// Encerra somente após a baixa das duas presenças.
export function buildDeferredTimeout(current, uid) {
  if (!current || current.status !== 'ready' || current.outcome) return;
  const sides = ['white', 'black'];
  if (!sides.some(side => current.players?.[side]?.uid === uid)) return;
  const outcome = computeExpiredTimeoutOutcome(current);
  if (!outcome) return;
  const bothAbsent = sides.every(side => {
    const player = current.players?.[side];
    return player && current.presence?.[player.sessionId] === false;
  });
  if (!bothAbsent) return { ...current, outcome, drawOffer: null, rematchOffer: null };
  return {
    ...current,
    outcome,
    status: 'interrupted',
    terminal: true,
    rejoinable: false,
    reconnect: null,
    drawOffer: null,
    rematchOffer: null,
    interruptedBy: null,
    departureKind: null,
    interruptedAt: null
  };
}

// Solicita timeout pendente ao entrar; o servidor valida a expiração.
async function resolveExpiredTimeout(svc, path, initial) {
  let firstAttempt = true;
  try {
    const result = await svc.db.runTransaction(path, current => {
      // O cache pode estar vazio na primeira chamada; retries usam o estado atual.
      if (firstAttempt && current === null) current = initial;
      firstAttempt = false;
      return buildDeferredTimeout(current, svc.authentication.currentUser.uid);
    }, { applyLocally: false });
    return result.committed ? result.snapshot.val() : null;
  } catch (error) {
    console.warn('[PvP] Resolução de timeout pendente:', error);
    return null;
  }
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

// Adiciona ao replay somente um ply ainda não registrado.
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
    .map(item => item.state);
  const cloned = structuredClone(rebuilt);
  
  if (localInitial && !cloned.some(snapshot => snapshot.moveHistory.length === 0)) {
    cloned.unshift(localInitial);
  }
  return cloned;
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

// Reconstrói capturas sem alterar os estados originais.
export function completeOnlineReplayCaptures(states, capturesOnly = false) {
  const result = capturesOnly ? states.map(state => ({pieces: state.pieces, moveHistory: state.moveHistory, capturedPieces: state.capturedPieces})) : structuredClone(states);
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