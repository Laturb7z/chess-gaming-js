import { expandOnlineTimeline } from './systems/onlineTimeline.js';
// Code Made By Laturb7z | Vitor Almeida

// Rev17 — ver src/script/systems/onlineLobby.js para a explicação completa do mecanismo de
// fingerprint de build (scripts/build-fingerprint.mjs). chess-game.js orquestra a aplicação de
// estado/outcome/bloqueio de sincronização em torno da publicação online, por isso participa do
// mesmo conjunto de módulos críticos identificados.
export const BUILD_FINGERPRINT = '1aa4be5b682453eaf48e7d1c960c611c0c8a7aac1a641c932db442d0f64c3609';

import { createPublicationGate, confirmsPublishedState, BUILD_FINGERPRINT as PUBLICATION_BUILD_FINGERPRINT } from "./systems/onlinePublication.js";
import { BUILD_FINGERPRINT as TIMELINE_BUILD_FINGERPRINT } from './systems/onlineTimeline.js';
import { createPremove } from './systems/premove.js';
import { createLiveHistoryPreview } from './ui/liveHistoryPreview.js';
import { createGameHistory, findReplayStateIndex, getReplayStartTarget, getReplayEndTarget, prepareReplayNavigation, getHistoryNavigationAvailability } from './systems/gameHistory.js';
import { createChessClock, getReplayClockState } from './systems/clock.js';
import { canPlayOnlineTurn, getComputerColor, completeTurn, oppositeColor } from './systems/turnFlow.js';
import { enableHoldToRepeat } from './ui/holdToRepeat.js';
import { createGameExport } from './systems/gameExport.js';
import { createSANFormatter } from './systems/sanNotation.js';
import {
  setupOnlineLobby,
  appendOnlineReplaySnapshot,
  rebuildOnlineReplayHistory,
  buildOnlineReplayStates,
  completeOnlineReplayCaptures,
  serverNow, instrumentLog, exportPublicationDiagnostics, copyPublicationDiagnostics, publicationDiagnosticsEnabled,
  BUILD_FINGERPRINT as LOBBY_BUILD_FINGERPRINT
} from './systems/onlineLobby.js';
import { capturedOriginalRookRight, normalizeChess960UciMove, createChess960CastlingAdapter, selectChess960CastlePlan } from "./chess960/chess960Integration.js";
import { updateCapturedPiecesPanelsUI, renderMoveHistoryUI, scrollMoveHistoryToEnd, getNearestHistoryMove } from "./ui/capturedPiecesUI.js";
import { captureGameState, restoreBoardPieces } from "./systems/gameState.js";
import { createGameStorage } from "./systems/gameStorage.js";
import { createChessAI, applyStockfishMove } from "./ai/chessAI.js";
import { createEngineAssistance } from "./ai/engineAssistance.js";
import { createArchiveMoveAnalysis } from "./ai/archiveMoveAnalysis.js";
import { calculatePlayerAccuracy, getMoveFeedbackLabels } from './ai/moveFeedback.js';
import { createBoardManager } from "./core/board.js";
import { createStartPosition, validateSuccessor, matchesStartPosition, derivedGameFlags, boardOutcome } from "./core/moveValidator.js";
import { normalizeChessSession, getChess960Position } from "./chess960/chess960.js";
import { createGameMenu, updateFinishedOnlineActionsUI } from "./ui/gameMenu.js";
import { createMoveHighlights, createBoardEffects, getBoardDisplacements } from "./ui/moveHighlights.js";
import { createDrawRules, BUILD_FINGERPRINT as DRAW_RULES_BUILD_FINGERPRINT } from "./core/drawRules.js";
import { createPromotion } from "./core/promotion.js";
import { createGameEnd } from "./core/gameEnd.js";
import { createDragAndDrop } from "./ui/dragAndDrop.js";
import {
  registerGameResult,
  isGameResultRegistered,
  archiveFinishedGame,
  loadFinishedGame
} from './systems/gameStats.js';
import { isValidMove as validatePieceMove } from "./core/pieceMovement.js";
import {
  isCheck,
  isCheckmate as checkmateRule,
  isStalemate as stalemateRule,
  hasLegalMoves as legalMovesRule,
  isMoveKingSafe as moveKingSafeRule,
  createClassicCastlingController,
  createGameMoveValidator
} from "./core/gameRules.js";
import {
  playMoveSound,
  playCaptureSound,
  playCheckSound,
  playDrawSound,
  playVictorySound,
  playGameOverSound,
  playAbortSound,
  playClickSound,
  playCastlingSound,
  playilegalSound,
  playPromotionSound,
  playCheckmateSound,
  createReplaySoundPlayer,
  getReplaySoundType,
} from "./systems/sounds.js";
import {
  isOccupiedSquare,
  getChessCoordinates,
  isPromotionRow
} from "./utils/additional.js";

// Rev17 — identificação de módulos críticos pertencentes a builds diferentes (Proposta 1, ver
// revisão arquitetural). Cada um dos cinco módulos diretamente envolvidos na publicação,
// compactação, validação e restauração carrega seu PRÓPRIO BUILD_FINGERPRINT, embutido por
// scripts/build-fingerprint.mjs no empacotamento. Comparar os cinco aqui — em vez de confiar em
// um único arquivo importado por todos — é o que permite detectar um carregamento MISTO (ex.:
// onlineLobby.js atualizado em cache do navegador enquanto chess-game.js ainda está na versão
// anterior): nesse cenário os fingerprints embutidos literalmente divergem entre os módulos
// efetivamente carregados, o que um identificador compartilhado nunca revelaria por si só.
// Isto é só diagnóstico — nunca um mecanismo de autenticação ou proteção contra clientes
// modificados — e não altera nenhum comportamento de jogo.
const BUILD_FINGERPRINTS_BY_MODULE = {
  'chess-game.js': BUILD_FINGERPRINT,
  'onlineLobby.js': LOBBY_BUILD_FINGERPRINT,
  'onlinePublication.js': PUBLICATION_BUILD_FINGERPRINT,
  'onlineTimeline.js': TIMELINE_BUILD_FINGERPRINT,
  'drawRules.js': DRAW_RULES_BUILD_FINGERPRINT
};
{
  const distinctValues = new Set(Object.values(BUILD_FINGERPRINTS_BY_MODULE));
  if (distinctValues.size > 1) {
    instrumentLog('build-fingerprint-mismatch', { fingerprints: BUILD_FINGERPRINTS_BY_MODULE });
    console.warn('[PvP] Módulos críticos de publicação pertencem a builds diferentes:', BUILD_FINGERPRINTS_BY_MODULE);
  }
}

document.addEventListener('DOMContentLoaded', function() {

  const chessboard = document.getElementById('chessboard');
  const boardEffects = createBoardEffects(chessboard);
  const liveHistoryPreview = createLiveHistoryPreview(chessboard);
  let liveHistoryCursor = null;
  
  // Retorna à posição real da partida
  function closeLiveHistoryPreview() {
    liveHistoryPreview.clear();
    liveHistoryCursor = null;
  }
  
  // Recupera uma posição oficial sem restaurar o estado da partida
  function getLiveHistoryState(moveCount) {
    const currentState = saveGameState();
    
    let states;
    
    if (gameMode === 'online') {
      states = [
        onlineInitialReplayState,
        ...onlineReplaySnapshots,
        currentState
      ].filter(Boolean);
    } else {
      states = [
        ...gameHistory.getUndoStates(),
        currentState
      ];
    }
    
    return states.find(state =>
      state.moveHistory?.length === moveCount
    ) ?? null;
  }
  
  // Navega pelo histórico da partida ativa
  function jumpToLiveHistoryMove(moveIndex) {
    if (analysisMode || gameOver || isPromotionPending()) return;
    
    const latestCount = gameHistory.getMoveHistory().length;
    const targetCount = moveIndex + 1;
    
    if (targetCount < 0 || targetCount > latestCount) return;
    
    if (targetCount === latestCount) {
      const wasPreviewing = liveHistoryCursor !== null;
      
      closeLiveHistoryPreview();
      renderMoveHistory();
      
      if (wasPreviewing && moveIndex >= 0) {
        playHistoryMoveSound(
          gameHistory.getMoveHistory()[moveIndex]
        );
      }
      
      return;
    }
    
    const state = getLiveHistoryState(targetCount);
    
    if (!state) {
      console.warn(
        'Posição indisponível no histórico:',
        targetCount
      );
      return;
    }
    
    cancelDrag();
    
    if (selectedPiece) {
      selectedPiece.classList.remove('selected');
      selectedPiece = null;
    }
    
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    
    if (!liveHistoryPreview.show(state, createPiece)) return;
    
    liveHistoryCursor = targetCount;
    renderMoveHistory();
    
    if (moveIndex >= 0) {
      playHistoryMoveSound(
        gameHistory.getMoveHistory()[moveIndex]
      );
    }
  }
  
  const gameHistory = createGameHistory();
  let analysisMode = false;
  let reviewingArchivedGame = false;
  let importedArchive = null;
  let onlinePlayerNames = null;
  let officialFinalState = null;
  let analysisUndo = [];
  let analysisRedo = [];
  let replayStates = [];
  let onlineReplayCursor = -1;
  let replayNavigating = false;
  let analysisVariantActive = false;
  let analysisVariantStart = -1;
  let analysisVariantStates = [];
  let analysisVariantCursor = -1;
  
  const gameControls = document.querySelector('.game-controls');
  const undoMoveBtn = document.getElementById('undo-move-btn');
  const replayStartBtn = document.getElementById('replay-start-btn');
  const replayEndBtn = document.getElementById('replay-end-btn');
  const redoMoveBtn = document.getElementById('redo-move-btn');
  const drawAgreementOverlay = document.getElementById('draw-agreement-overlay');
  const resignGameBtn = document.getElementById('resign-game-btn');
  const resignOverlay = document.getElementById('resign-overlay');
  const confirmResignBtn = document.getElementById('confirm-resign-btn');
  const cancelResignBtn = document.getElementById('cancel-resign-btn');
  const acceptDrawBtn = document.getElementById('accept-draw-btn');
  const declineDrawBtn = document.getElementById('decline-draw-btn');
  const rematchOverlay = document.getElementById('rematch-overlay');
  const acceptRematchBtn = document.getElementById('accept-rematch-btn');
  const declineRematchBtn = document.getElementById('decline-rematch-btn');
  let selectedPiece = null;
  let gameMode = 'pvp';
  let onlineSide = null;
  let onlinePublish = null;
  let onlineAction = null;
  let onlineOffer = null;
  let onlineOutcomeApplied = false;
  let onlineRematchOffer = null;
  let onlineLeaving = false;
  let onlineReplaySnapshots = [];
  let onlineInitialReplayState = null;
  let onlineActionBusy = false;
  let onlineApplying = false;
  let onlinePly = -1;
  let onlineTimeControl = { initialTime: 600000, incrementTime: 0 };
  let onlineVariant = 'classic';
  let onlineChess960Position = 518;
  // Posição reconstruída apenas com lances validados, o estado remoto nunca é confiado diretamente
  let onlineShadow = null;
  let onlineShadowBroken = false;
  // Instrumentação temporária (investigação da rejeição de lance próprio sob premove rápido):
  // registra se o lance que está prestes a ser publicado veio de um pré-movimento executado
  // automaticamente (flush) ou de um clique/arraste manual. Lido e resetado em publishOnlineTurn().
  let lastMoveOrigin = 'manual';
  // Fica true quando o cliente detecta qualquer inconsistência de sincronização (estado do adversário
  // inválido, próprio lance definitivamente rejeitado, ou conexão com o Firebase não confirmável).
  // A partir daí, nenhum lance, premove, timeout, outcome, contabilização ou arquivamento é processado
  // neste cliente até a sala/rodada ser reiniciada. Nenhuma escrita é feita no Firebase por causa disso.
  let onlineMatchInvalidated = false;
  // Rev17 — distinto de onlineMatchInvalidated (ver separação de responsabilidades acordada na
  // revisão arquitetural da Rev17): bloqueia NOVOS lances/premoves/publicações enquanto o destino
  // de uma publicação anterior permanece desconhecido ou enquanto uma recuperação está em
  // andamento, SEM presumir inconsistência e SEM impedir o processamento de um outcome legítimo
  // que chegue nesse meio-tempo (applyOnlineOutcome só é bloqueada por onlineMatchInvalidated,
  // nunca por isto). Nunca define gameOver, nunca para o relógio artificialmente, nunca escreve no
  // Firebase. Ver blockOnlineSync()/clearOnlineSyncBlock() logo abaixo.
  let onlineSyncBlocked = false;
  let onlineSyncBlockedKind = null;
  // Leitura pontual (sem escrita) do estado atual da sala, usada apenas para reconciliar uma publicação
  // própria cujo resultado ficou incerto (ex.: falha de conexão). Atribuída em onReady.
  let onlinePeekRoom = null;
  // Rev17 — reconciliação pós-esgotamento das tentativas automáticas. Atribuída em onReady.
  let onlineReconcile = null;
  // Rev17 (revisão corretiva, R17-05) — retentativas limitadas com espera progressiva quando a
  // reconciliação volta 'blocked' (ver reconcileUnconfirmedOwnMove). Cada entrada é um atraso em
  // milissegundos antes de uma nova reconciliação integral (nova leitura + nova decisão) — nunca
  // um temporizador que libera algo sozinho; decideReconciliation() continua sendo a única árbitra
  // de cada tentativa, com as mesmas garantias estruturais de sempre.
  const RECONCILIATION_BACKOFF_DELAYS_MS = [1500, 3000];
  // Incrementado a cada nova sala/rodada (e também ao sair/perder o adversário/reconectar) para que uma
  // reconciliação assíncrona pendente de uma rodada anterior nunca seja aplicada a uma sala/rodada nova.
  let onlineMatchGeneration = 0;
  const onlinePublication = createPublicationGate();
  let onlinePendingResult = null;
  
  function beginOnlinePublication() {
    // Rev17 — ponto único de bloqueio de NOVAS publicações durante onlineSyncBlocked. Todos os
    // caminhos que iniciam um lance (clique manual, premove.execute() — que chama handleSquareClick
    // internamente —, e a publicação do estado inicial em publishOnlineTurnInitial) passam por aqui.
    if (onlineSyncBlocked) return null;
    return onlinePublication.begin(onlineMatchGeneration, onlineRawRound);
  }
  
  function ownsOnlinePublication(context) {
    return !onlineMatchInvalidated && onlinePublication.owns(context, onlineMatchGeneration);
  }
  
  function finishOnlinePublication(context) {
    if (!onlinePublication.finish(context, onlineMatchGeneration) || onlineMatchInvalidated) return;
    if (context.incoming) applyIncomingOnlineState(...context.incoming);
    if (pendingOnlineClockContact) requestOnlineClockStart();
    if (onlineMatchInvalidated || context.generation !== onlineMatchGeneration) return;
    if (onlinePublication.current()) return;
    resolvePendingOnlineOutcomeIfReady();
    if (gameOver && resultRegistered) void archivePendingFinishedGame();
    // Em modo online, o fim por tempo nunca é decidido localmente: apenas reivindica a ação junto ao
    // Firebase (submitOnlineAction('timeout')), que só é aceita se o servidor confirmar a expiração.
    // O resultado de fato só é exibido quando esse outcome retornar via applyOnlineOutcome.
    if (!gameOver && context.timeout && getClockState().remainingTime[context.timeout] <= 0) void submitOnlineAction('timeout');
  }
  // Mesma lógica de retenção acima, mas para um outcome recebido do Firebase (empate combinado,
  // abandono, desistência) que chegou enquanto uma publicação própria ainda estava em andamento.
  let onlinePendingOutcome = null;
  // Número bruto da rodada da sala no Firebase (mesma numeração de match.round/peekRoomMatch().round).
  // Mantido separado de gameRound (de uso geral, reutilizado por outros modos e por saveGameState/
  // restoreGameState) justamente para nunca depender de um valor que pode ter outra origem.
  let onlineRawRound = 0;
  let confirmedOnlineClock = null;
  let pendingOnlineClockContact = false;
  const ONLINE_CLOCK_SLACK = 2500;
  const ONLINE_TIME_TOLERANCE = 3000;
  // Calcula o relógio a partir dos orçamentos confirmados pelo Firebase
  function getAuthoritativeOnlineClock(match) {
    if (!match ||
      match.round !== onlineRawRound ||
      !['white', 'black'].includes(match.turn) ||
      !Number.isFinite(match.turnStartedAt) ||
      !Number.isFinite(match.budgetWhite) ||
      !Number.isFinite(match.budgetBlack)
    ) return null;
    
    const remainingTime = {
      white: match.budgetWhite,
      black: match.budgetBlack
    };
    
    const elapsed = Math.max(
      0,
      match.turnStartedAt > 0 ? serverNow() - match.turnStartedAt : 0
    );
    
    remainingTime[match.turn] = Math.max(
      0,
      remainingTime[match.turn] - elapsed
    );
    
    return {
      remainingTime,
      activePlayer: match.turn,
      incrementTime: onlineTimeControl.incrementTime,
      clockRunning: match.turnStartedAt > 0 && !gameOver && !onlineOutcomeApplied
    };
  }
  
  // Sincroniza os relógios da partida online confirmada
  function syncAuthoritativeOnlineClock(match) {
    if (
      gameMode !== 'online' ||
      gameOver ||
      onlineMatchInvalidated ||
      onlineOutcomeApplied ||
      match?.ply !== onlinePly
    ) return;
    
    const clock = getAuthoritativeOnlineClock(match);
    if (!clock) return;
    
    // Uma leitura atrasada do ply inicial não pode desfazer o início confirmado.
    if (confirmedOnlineClock?.round === match.round &&
        confirmedOnlineClock.ply === match.ply &&
        confirmedOnlineClock.turnStartedAt > match.turnStartedAt) return;
    confirmedOnlineClock = { ...match };
    chessClock.restoreAuthoritativeClock(clock, () => {
      const remaining = { white: match.budgetWhite, black: match.budgetBlack };
      remaining[match.turn] = Math.max(0, remaining[match.turn] - Math.max(0, serverNow() - match.turnStartedAt));
      return remaining;
    });
    if (match.turnStartedAt > 0) pendingOnlineClockContact = false;
    if (pendingOnlineClockContact && match.ply === 0 && match.turnStartedAt === 0) requestOnlineClockStart();
    
    if (clock.clockRunning && clock.remainingTime[clock.activePlayer] <= 0) {
      const context = onlinePublication.current();
      if (context) context.timeout = clock.activePlayer;
      else void submitOnlineAction('timeout');
    }
  }
  
  // Reinicia a posição validada e o estado de invalidação para a variante/rodada da sala
  function resetOnlineShadow() {
    confirmedOnlineClock = null;
    pendingOnlineClockContact = false;
    onlineShadowBroken = false;
    onlineMatchInvalidated = false;
    onlineSyncBlocked = false;
    onlineSyncBlockedKind = null;
    onlineMatchGeneration++;
    onlinePublication.reset();
    onlinePendingResult = null;
    onlinePendingOutcome = null;
    try {
      onlineShadow = createStartPosition(onlineVariant, onlineChess960Position);
    } catch (error) {
      onlineShadow = null;
      onlineShadowBroken = true;
      console.error('[PvP] Validador indisponível:', error);
      // Fail-closed: sem o validador, nenhum estado remoto pode ser conferido com segurança nesta
      // sala/rodada. Em vez de aceitar tudo sem checagem (fail-open), bloqueia de imediato.
      invalidateOnlineMatch('validador-indisponivel', String(error?.message || error));
    }
  }
  
  // Lados cujo tempo realmente se esgotou no relógio LOCAL (nunca no do adversário, que não é confiável).
  // Usado tanto para conferir o estado do adversário quanto para validar/reconciliar o próprio lance:
  // antes, alguns desses pontos passavam ['white', 'black'] incondicionalmente para validateSuccessor,
  // o que tratava os dois lados como sempre expirados e enfraquecia essa parte da checagem.
  function computeExpiredSides() {
    const local = getClockState();
    return ['white', 'black'].filter(side =>
      Number.isFinite(local.remainingTime[side]) && local.remainingTime[side] <= ONLINE_TIME_TOLERANCE);
  }
  
  // Confere o estado recebido do adversário contra a posição validada e devolve uma cópia saneada.
  // Fail-closed: se o validador estiver indisponível (onlineShadowBroken) ou sem posição de referência
  // (onlineShadow ausente), NÃO há como conferir nada com segurança — a partida é bloqueada, em vez de
  // aceitar o estado recebido sem checagem (fail-open, como esta função fazia antes).
  function verifyIncomingOnlineState(state, ply, timeline) {
    if (onlineShadowBroken || !onlineShadow) return { ok: false, reason: 'validador-indisponivel' };
    
    const expiredSides = computeExpiredSides();
    let shadow = onlineShadow;
    const gap = [];
    
    if (ply === 0) {
      if (shadow.ply !== 0 || !matchesStartPosition(shadow, state)) {
        return { ok: false, reason: 'posicao-inicial-invalida' };
      }
    } else {
      const byPly = new Map();
      for (const entry of Object.values(timeline || {})) {
        if (entry && Number.isInteger(entry.ply) && entry.state) byPly.set(entry.ply, entry.state);
      }
      byPly.set(ply, state);
      
      for (let step = shadow.ply + 1; step <= ply; step++) {
        const snapshot = byPly.get(step);
        if (!snapshot) return { ok: false, reason: 'historico-incompleto' };
        const result = validateSuccessor(shadow, snapshot, {
          expiredSides: step === ply ? expiredSides : []
        });
        if (!result.ok) return { ok: false, reason: result.reason };
        shadow = result.next;
        if (step < ply) gap.push({ ply: step, state: snapshot });
      }
      if (!Array.isArray(state.moveHistory) || state.moveHistory.length !== ply) {
        return { ok: false, reason: 'historico-inconsistente' };
      }
    }
    
    // Relógio: o tempo próprio vem do relógio local e o do adversário não pode exceder o que ele tinha somado ao incremento
    const local = getClockState();
    const mover = oppositeColor(shadow.turn);
    const increment = onlineTimeControl.incrementTime;
    const remaining = { ...(state.clockState?.remainingTime || {}) };
    if (Number.isFinite(local.remainingTime[onlineSide])) remaining[onlineSide] = local.remainingTime[onlineSide];
    if (Number.isFinite(local.remainingTime[mover])) {
      const allowed = local.remainingTime[mover] + increment + ONLINE_CLOCK_SLACK;
      remaining[mover] = Number.isFinite(remaining[mover]) ?
        Math.min(remaining[mover], allowed) : local.remainingTime[mover] + increment;
    }
    
    const clean = {
      ...state,
      ...derivedGameFlags(shadow),
      chessVariant: onlineVariant,
      chess960Position: onlineChess960Position,
      initialTimeSetting: onlineTimeControl.initialTime,
      incrementTimeSetting: onlineTimeControl.incrementTime,
      clockState: {
        ...state.clockState,
        remainingTime: remaining,
        activePlayer: shadow.turn,
        incrementTime: increment,
        clockRunning: false
      }
    };
    return { ok: true, state: clean, timeline: gap, shadow };
  }
  
  // Trava a partida apenas neste cliente após detectar uma inconsistência de sincronização.
  // Não faz nenhuma escrita no Firebase: apenas congela relógios, bloqueia lances/premoves e
  // impede qualquer contabilização (setGameResult/registerGameResult) ou arquivamento a partir daqui.
  function invalidateOnlineMatch(kind, detail = '') {
    if (onlineMatchInvalidated) return;
    instrumentLog('invalidate-match', { kind, detail, side: onlineSide, ply: onlinePly,
      pendingOutcome: onlinePendingOutcome?.outcome ?? null });
    onlineMatchInvalidated = true;
    onlinePublication.reset();
    console.warn('[PvP] Partida online invalidada:', kind, detail);
    // Descarta qualquer resultado detectado localmente que ainda não tenha sido confirmado pelo
    // Firebase: nada é consolidado em estatísticas/arquivo a partir de um estado agora inválido. Da
    // mesma forma, descarta qualquer outcome oficial que estivesse retido aguardando essa publicação —
    // uma partida invalidada não processa mais nenhum evento de encerramento da sala.
    onlinePendingResult = null;
    onlinePendingOutcome = null;
    gameOver = true;
    stopClock();
    onlinePublish = null;
    cancelDrag();
    selectedPiece = null;
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    premove.clear();
    if (liveHistoryCursor !== null) closeLiveHistoryPreview();
    const status = document.getElementById('online-room-status');
    if (status) {
      status.textContent = kind === 'conexao-incerta' ?
        'Não foi possível confirmar sua conexão com o servidor. Saia da sala para encerrar.' :
        'A partida foi invalidada por uma inconsistência de sincronização. Saia da sala para encerrar.';
    }
    showInvalidMatchDialog(kind);
    updateDrawButton();
    updateUndoButton();
  }
  
  // Rev17 — bloqueio de sincronização: separado de invalidateOnlineMatch() por desenho (ver
  // revisão arquitetural da Rev17, "Separação entre invalidação e bloqueio de sincronização").
  // Nunca escreve no Firebase, nunca define gameOver, nunca chama stopClock() (o relógio continua
  // decorrendo pela lógica autoritativa existente, syncAuthoritativeOnlineClock, enquanto houver
  // dado confirmado disponível — ela já não faz nada quando gameOver/onlineMatchInvalidated estão
  // ativos, mas nenhum dos dois é tocado aqui). Bloqueia apenas NOVOS lances/premoves/publicações
  // (via beginOnlinePublication()/canQueue(), ver mais abaixo) e NÃO impede applyOnlineOutcome() —
  // que continua gated só por onlineMatchInvalidated — de processar um resultado legítimo que
  // chegue depois, nem impede o recebimento normal de estados do adversário pelo listener.
  function blockOnlineSync(kind, detail = '') {
    instrumentLog('reconciliation-blocked-ui', { kind, detail, side: onlineSide, ply: onlinePly });
    onlineSyncBlocked = true;
    onlineSyncBlockedKind = kind;
    // O lance otimista pode ter parado o relógio ao alternar o turno local.
    if (confirmedOnlineClock) syncAuthoritativeOnlineClock(confirmedOnlineClock);
    cancelDrag();
    selectedPiece = null;
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    // Qualquer premove já enfileirado partia de um tabuleiro cuja continuidade agora está em
    // dúvida; limpa a fila inteira (não só o lance que falhou) e impede novas entradas (canQueue()
    // já checa onlineSyncBlocked). premove.clear() também cancela o processamento assíncrono
    // pendente do módulo de premove — nenhum callback antigo deve executar um movimento depois.
    premove.clear();
    const status = document.getElementById('online-room-status');
    if (status) {
      status.textContent = kind === 'reconciliando' ?
        'Sincronizando partida...' :
        'Não foi possível confirmar a sincronização desta partida.';
    }
  }

  // Encerra o bloqueio de sincronização — seja porque a reconciliação recuperou o lance (nova
  // tentativa manual liberada) seja porque um outcome legítimo chegou e resolveu a partida por
  // outro caminho (nesse caso quem desfaz os efeitos visuais é o próprio applyOnlineOutcome).
  function clearOnlineSyncBlock() {
    if (!onlineSyncBlocked) return;
    onlineSyncBlocked = false;
    onlineSyncBlockedKind = null;
    const status = document.getElementById('online-room-status');
    if (status && gameMode === 'online' && !onlineMatchInvalidated && !gameOver) {
      status.textContent = '';
    }
  }

  // Restaura localmente a última posição confirmada pelo Firebase, sem nenhuma escrita remota.
  // Retorna true se encontrou e restaurou um snapshot; false se não havia nenhuma referência confirmada
  // disponível (nesse caso o chamador deve manter a partida bloqueada, nunca presumir uma posição).
  // O fallback para a posição inicial (ply 0) só se aplica quando onlinePly também já está em 0 (ou
  // seja, ESTAMOS de fato na inicialização, nenhum lance confirmado ainda): numa partida avançada sem
  // nenhum snapshot confirmado no ply esperado, voltar silenciosamente para o início seria presumir uma
  // posição completamente diferente da real, então o restante relata falha em vez disso.
  function restoreLastConfirmedOnlineState() {
    const targetPly = Math.max(onlinePly, 0);
    let confirmed = onlineReplaySnapshots.find(item => item.moveHistory?.length === targetPly);
    if (!confirmed && targetPly === 0) {
      confirmed = onlineReplaySnapshots.find(item => item.moveHistory?.length === 0);
    }
    if (confirmed) {
      restoreGameState(structuredClone(confirmed));
      return true;
    }
    console.error('[PvP] Não há nenhum snapshot confirmado para restaurar (onlinePly =', onlinePly, ').');
    return false;
  }
  
  // Informa a rejeição de um estado recebido do adversário sem aplicá-lo ao tabuleiro
  function rejectInvalidOnlineState(reason) {
    invalidateOnlineMatch('estado-adversario-invalido', reason);
  }
  
  // Responde à proposta de revanche recebida do adversário
  const respondToRematch = async accepted => {
    if (!onlineRematchOffer || onlineRematchOffer.from === onlineSide) return;
    acceptRematchBtn.disabled = true;
    declineRematchBtn.disabled = true;
    try {
      await submitOnlineAction(accepted ? 'rematch-accept' : 'rematch-decline');
    } finally {
      rematchOverlay.hidden = true;
      acceptRematchBtn.disabled = false;
      declineRematchBtn.disabled = false;
    }
  };
  
  // Envia uma ação ao Firebase e trata falhas de confirmação
  async function submitOnlineAction(type) {
    if (gameMode !== 'online' || onlineLeaving || !onlineAction || onlineActionBusy || onlinePublication.current() || onlineMatchInvalidated) return;
    if (!type.startsWith('rematch') && gameOver) return;
    onlineActionBusy = true;
    try {
      const ok = await onlineAction(type);
      if (!ok) console.warn('[PvP] Ação não confirmada:', type);
    } catch (error) {
      console.error('[PvP] Falha na ação:', type, error);
      alert('Não foi possível confirmar a ação online. Tente novamente.');
    } finally { onlineActionBusy = false; }
  }
  
  // Configura a variante recebida da sala online
  function applyOnlineVariant() {
    chessVariant = onlineVariant;
    chess960Position = onlineChess960Position;
    chessboard.innerHTML = '';
    createBoard({ variant: chessVariant, chess960Position });
    positionHistory = [getPositionKey()];
    chessAI.setChess960(chessVariant === 'chess960');
  }
  
  // Aplica o controle de tempo definido pelo criador da sala
  function applyOnlineTimeControl() {
    initialTimeSetting = onlineTimeControl.initialTime;
    incrementTimeSetting = onlineTimeControl.incrementTime;
    setInitialTime(initialTimeSetting);
    setIncrementTime(incrementTimeSetting);
  }
  
  // Verifica se o jogador pode realizar o lance neste turno
  const isOnlineTurn = () => canPlayOnlineTurn(gameMode, onlineSide, currentPlayer);
  // Rev17 — true enquanto o bloqueio de sincronização estiver ativo neste modo. Usado nos mesmos
  // pontos que já checavam onlineMatchInvalidated (indiretamente, via gameOver) para impedir
  // seleção/arraste/clique/premove de iniciarem um novo lance, sem depender de gameOver (que o
  // bloqueio de sincronização nunca define — ver blockOnlineSync()).
  const isOnlineSyncBlocked = () => gameMode === 'online' && onlineSyncBlocked;
  
  // Publica somente o lance pertencente ao contexto criado antes da movimentação.
  async function publishOnlineTurn() {
    if (gameMode !== 'online') return;
    const context = onlinePublication.current();
    if (!ownsOnlinePublication(context)) return;
    const { generation, round } = context;
    try {
      if (!onlinePublish || onlineApplying || isPromotionPending() || !onlineShadow || onlineShadowBroken) {
        invalidateOnlineMatch('validador-indisponivel');
        return;
      }
      const publishFn = onlinePublish;
      // Instrumentação temporária: captura e já reseta a origem, para não vazar para a próxima
      // publicação caso esta termine cedo (early return) em algum dos guards abaixo.
      const moveOrigin = lastMoveOrigin;
      lastMoveOrigin = 'manual';
      const state = structuredClone(saveGameState());
      const ply = state.moveHistory.length;
      if (ply <= onlinePly || context.timeoutBeforeSwitch) {
        restoreLastConfirmedOnlineState();
        invalidateOnlineMatch('lance-proprio-rejeitado');
        return;
      }
      const ownStep = validateSuccessor(onlineShadow, state, { expiredSides: computeExpiredSides() });
      if (!ownStep.ok) {
        restoreLastConfirmedOnlineState();
        invalidateOnlineMatch('validador-indisponivel', ownStep.reason);
        return;
      }
      let ok;
      // Rev17 — `detail` é preenchido por publishState() com a causa da classificação final
      // (ver onlineLobby.js), necessária para reconcileUnconfirmedOwnMove() decidir se a
      // rejeição é candidata à recuperação não destrutiva (só permission-denied é) ou se deve
      // seguir o caminho conservador já existente (qualquer outra causa).
      const detail = {};
      try {
        ok = await publishFn(state, round, () => ownsOnlinePublication(context), moveOrigin, detail);
      } catch (error) {
        console.error('[PvP] Falha ao enviar lance:', error);
        await reconcileUnconfirmedOwnMove({ state, ply, round, ownStep, generation, uncertain: true, detail });
        return;
      }
      if (!ownsOnlinePublication(context)) return;
      if (ok === 'obsolete') return;
      if (ok !== 'committed') {
        await reconcileUnconfirmedOwnMove({ state, ply, round, ownStep, generation, uncertain: ok !== 'rejected', detail });
        return;
      }
      onlineShadow = ownStep.next;
      onlinePly = ply;
      
      // Recupera os orçamentos confirmados após a publicação
      const confirmedRoom = onlinePeekRoom ?
        await onlinePeekRoom() : null;
      
      if (!ownsOnlinePublication(context)) return;
      
      if (confirmedRoom?.round === round &&
        confirmedRoom.match?.ply === ply &&
        !confirmedRoom.outcome) {
        syncAuthoritativeOnlineClock(confirmedRoom.match);
      }
      
      appendOnlineReplaySnapshot(onlineReplaySnapshots, state, ply);
      syncOnlineLiveCaptures();
      resolvePendingOnlineResult();
    } catch (error) {
      if (ownsOnlinePublication(context)) invalidateOnlineMatch('conexao-incerta', String(error));
    } finally {
      finishOnlinePublication(context);
    }
  }
  
  // Consolida de fato um resultado de fim de jogo (estatísticas + arquivamento), seja de imediato
  // (modo local/computador, ou online já confirmado) seja depois de uma publicação online confirmar.
  function consolidateGameResult(result) {
    let statsResult;
    if (gameMode === 'computer') {
      if (result === '1/2-1/2') {
        statsResult = 'draws';
      } else {
        const winner = result === '1-0' ? 'white' : 'black';
        statsResult = winner === humanColor ? 'wins' : 'losses';
      }
    } else {
      statsResult = result === '1-0' ? 'whiteWins' : result === '0-1' ? 'blackWins' : 'draws';
    }
    if (registerGameResult(gameMode === 'online' ? 'pvp' : gameMode, statsResult, currentGameId)) {
      resultRegistered = true;
      pendingFinishedGameId = currentGameId;
      queueMicrotask(() => { void archivePendingFinishedGame(); });
    }
  }
  
  // Consolida um resultado que ficou retido em setGameResult() porque uma publicação online confirmou
  function resolvePendingOnlineResult() {
    if (onlineMatchInvalidated || !onlinePendingResult) return;
    const pending = onlinePendingResult;
    onlinePendingResult = null;
    consolidateGameResult(pending.result);
  }
  
  // Se, enquanto uma publicação própria ainda estava pendente, um outcome oficial da sala (desistência,
  // abandono, empate combinado) chegou do Firebase, ele fica retido em onlinePendingOutcome em vez de
  // ser processado na hora — ver o guard dentro de onOutcome, no setupOnlineLobby abaixo. Isso evita
  // misturar, na mesma janela, um resultado que este cliente ainda está tentando confirmar com um
  // evento de encerramento que chegou do servidor para a sala inteira. Assim que o contexto da publicação é finalizado, este outcome retido é
  // processado normalmente.
  function resolvePendingOnlineOutcomeIfReady() {
    if (onlinePublication.current() || !onlinePendingOutcome) return;
    const pending = onlinePendingOutcome;
    onlinePendingOutcome = null;
    applyOnlineOutcome(pending.outcome, pending.departureKind, pending.ply);
  }
  
  // Aplica de fato um outcome oficial recebido da sala (empate combinado, abandono, desistência,
  // aborto). Extraído do callback onOutcome do setupOnlineLobby para poder ser chamado tanto na hora
  // (quando não há publicação própria pendente) quanto depois, por resolvePendingOnlineOutcomeIfReady.
  function applyOnlineOutcome(outcome, departureKind = 'disconnected', confirmedPly = null) {
    if (gameMode !== 'online' || onlineLeaving || onlineOutcomeApplied || onlineMatchInvalidated || !outcome) return;
    const valid = ['draw', 'abort'].includes(outcome.type) ||
      (['timeout', 'abandon', 'resign'].includes(outcome.type) && ['white', 'black'].includes(outcome.loser));
    if (!valid) return false;
    if (onlineSyncBlocked) {
      // Não arquiva uma posição otimista nem um histórico remoto ainda não validado.
      if (!Number.isInteger(confirmedPly) || confirmedPly !== onlinePly || !restoreLastConfirmedOnlineState()) {
        onlinePendingOutcome = { outcome, departureKind, ply: confirmedPly };
        return false;
      }
      onlinePendingResult = null;
    }
    if (gameOver && resultRegistered) {
      onlineOutcomeApplied = true;
      clearOnlineSyncBlock();
      return true;
    }
    if (gameOver && outcome.type === 'timeout') return false;
    onlineOutcomeApplied = true;
    if (outcome.type === 'timeout' && ['white', 'black'].includes(outcome.loser)) {
      // Reaproveita integralmente a lógica já existente de resultado/som/painel/estatísticas do fim
      // por tempo (handleTimeOut), agora disparada por um outcome já confirmado pelo servidor — nunca
      // pela simples estimativa local do próprio relógio deste cliente.
      onlineOffer = null;
      drawAgreementOverlay.hidden = true;
      resignOverlay.hidden = true;
      rematchOverlay.hidden = true;
      handleTimeOut(outcome.loser);
      updateDrawButton();
      updateUndoButton();
      clearOnlineSyncBlock();
      return true;
    }
    onlineOffer = null;
    gameOver = true;
    stopClock();
    drawAgreementOverlay.hidden = true;
    resignOverlay.hidden = true;
    rematchOverlay.hidden = true;
    if (outcome.type === 'draw') {
      playDrawSound();
      showDrawPanel('Empate por acordo entre os jogadores!');
    } else if (outcome.type === 'abort') {
      playAbortSound();
      opponentLeftOverlay.querySelector('#opponent-left-title').textContent = 'PARTIDA ABORTADA';
      opponentLeftOverlay.querySelector('p').textContent =
        'Seu adversário saiu antes do primeiro lance. Nenhum resultado foi contabilizado.';
      (departureKind === 'left' ? opponentExitedOverlay : opponentLeftOverlay).hidden = false;
    } else if (outcome.type === 'abandon' && ['white', 'black'].includes(outcome.loser)) {
      const winner = outcome.loser === 'white' ? 'black' : 'white';
      setGameResult(winner === 'white' ? '1-0' : '0-1',
        `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por abandono`);
      (winner === onlineSide ? playVictorySound : playGameOverSound)();
      opponentLeftOverlay.querySelector('#opponent-left-title').textContent = 'VITÓRIA POR ABANDONO!';
      opponentLeftOverlay.querySelector('p').textContent =
        'Seu adversário abandonou a partida. Vitória registrada!';
      (departureKind === 'left' ? opponentExitedOverlay : opponentLeftOverlay).hidden = false;
    } else if (outcome.type === 'resign' && ['white', 'black'].includes(outcome.loser)) {
      const winner = outcome.loser === 'white' ? 'black' : 'white';
      setGameResult(winner === 'white' ? '1-0' : '0-1',
        `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por desistência`);
      (winner === onlineSide ? playVictorySound : playGameOverSound)();
      showResignationPanel(winner);
    } else return;
    updateDrawButton();
    updateUndoButton();
    clearOnlineSyncBlock();
    return true;
  }
  
  // Rev17 — aplica os efeitos de sucesso de um lance confirmado por reconciliação (verdict
  // 'confirmed'/'confirmed-advanced'). Replica exatamente os efeitos do caminho normal de
  // publicação bem-sucedida.
  //
  // Rev17 (revisão corretiva, R17-04) — defesa em profundidade. A arquitetura pré-existente da
  // Rev16 já impede, por si só, que onlinePly/onlineShadow avancem concorrentemente enquanto esta
  // reconciliação está em andamento: enquanto o contexto de publicação própria (onlinePublication)
  // permanece ativo — e ele permanece ativo durante TODA a execução de reconcileUnconfirmedOwnMove,
  // só sendo finalizado em finishOnlinePublication(), no finally de publishOnlineTurn, depois que
  // esta função já retornou — qualquer estado recebido do adversário é apenas enfileirado em
  // context.incoming (ver onState em setupOnlineLobby) em vez de aplicado na hora, e só é
  // efetivamente processado por applyIncomingOnlineState depois que finishOnlinePublication roda.
  // O mesmo vale para outcomes remotos (ver onOutcome/onlinePendingOutcome). Ou seja: onlinePly e
  // onlineShadow não podem ter avançado entre o início desta reconciliação e este ponto. Ainda
  // assim, nunca regredimos o estado local caso essa premissa um dia deixe de valer — só aplicamos
  // os efeitos de confirmação quando o ply confirmado é de fato mais avançado do que o já temos.
  function applyRetroactivelyConfirmedOwnMove({ state, ply, ownStep, match, hasOutcome }) {
    if (ply <= onlinePly) {
      instrumentLog('reconciliation-confirmed-superseded', { side: onlineSide, ply, onlinePly });
      return false;
    }
    onlineShadow = ownStep.next;
    onlinePly = ply;
    if (!hasOutcome) syncAuthoritativeOnlineClock(match);
    appendOnlineReplaySnapshot(onlineReplaySnapshots, state, ply);
    syncOnlineLiveCaptures();
    resolvePendingOnlineResult();
    return true;
  }

  // Decide com segurança o que fazer quando o próprio lance não é confirmado de imediato pelo
  // Firebase (publishState() já esgotou a publicação original e as recuperações temporais
  // automáticas). Nunca escreve nada remotamente.
  //
  // Rev17 — reconciliação pós-esgotamento (ver revisão arquitetural da Rev17, "Recuperação não
  // destrutiva — Fluxo aprovado"). `detail.cause` (preenchido por publishState()) é o que decide
  // se uma rejeição é candidata à recuperação: SÓ 'permission-denied' (rejeição definitiva do
  // servidor) é. Qualquer causa estrutural, e TODO o caminho de uncertain (falha de comunicação,
  // resultado genuinamente desconhecido), nunca libera uma nova jogada — essa distinção é
  // garantida pela própria decideReconciliation() (onlineReconciliation.js), não por um
  // tratamento especial aqui: os desfechos 'recovered'/'timeout' só existem quando
  // cause === 'permission-denied', então uncertain nunca pode produzi-los. A infraestrutura de
  // leitura/decisão é a MESMA para os dois casos — só o resultado possível é que difere.
  async function reconcileUnconfirmedOwnMove({ state, ply, round, ownStep, generation, uncertain, detail }) {
    if (generation !== onlineMatchGeneration || onlineMatchInvalidated) return;

    if (!onlineReconcile) {
      // Compatibilidade defensiva: sem a função de reconciliação (nunca deveria faltar, mas é
      // injetada de fora), mantém o comportamento conservador anterior — nunca presumir sucesso.
      instrumentLog('reconciliation-restore-start', { side: onlineSide, ply: onlinePly, reason: 'sem-reconciliacao' });
      const restoredFallback = restoreLastConfirmedOnlineState();
      instrumentLog('reconciliation-restore-end', { side: onlineSide, ply: onlinePly, restored: restoredFallback });
      invalidateOnlineMatch(uncertain ? 'conexao-incerta' : 'lance-proprio-rejeitado');
      return;
    }

    // "Sincronizando partida..." enquanto a leitura de reconciliação está em andamento. Atualizado
    // para a mensagem terminal apropriada (ou limpo) assim que o veredito chegar, nos ramos abaixo.
    blockOnlineSync('reconciliando', uncertain ? 'uncertain' : (detail?.cause ?? 'rejected'));
    const reconciliationDetail = { ...detail, uncertain, ...(uncertain ? { cause: null } : {}) };
    let verdict = await onlineReconcile(reconciliationDetail);
    // A sala/rodada já mudou (saiu, revanche, reconexão), ou a partida já foi invalidada por outro
    // motivo enquanto reconciliávamos: descarta, sem reaplicar nada a uma sala/rodada que não é
    // mais esta — proteção contra operação assíncrona obsoleta (ver revisão arquitetural, ponto 7).
    if (generation !== onlineMatchGeneration || onlineMatchInvalidated) return;

    // Rev17 (revisão corretiva, R17-05) — retentativas limitadas com espera progressiva quando o
    // veredito fica 'blocked' (estado genuinamente desconhecido: nem confirmação nem rejeição
    // comprovada). Cada tentativa é uma reconciliação INTEGRAL nova (nova leitura, nova decisão por
    // decideReconciliation()) — nunca um temporizador que libera algo sozinho. Uma publicação
    // uncertain continua estruturalmente incapaz de produzir 'recovered'/'timeout' em qualquer
    // tentativa (ver decideReconciliation), então o backoff nunca a torna mais permissiva — ele só
    // dá à leitura mais algumas chances de deixar de ser inconclusiva antes de desistir e manter o
    // bloqueio, exatamente como antes.
    for (let attempt = 0; verdict.outcome === 'blocked' && attempt < RECONCILIATION_BACKOFF_DELAYS_MS.length; attempt++) {
      await new Promise(resolve => setTimeout(resolve, RECONCILIATION_BACKOFF_DELAYS_MS[attempt]));
      if (generation !== onlineMatchGeneration || onlineMatchInvalidated) return;
      instrumentLog('reconciliation-backoff-retry', { attempt: attempt + 1, previousReason: verdict.reason });
      verdict = await onlineReconcile(reconciliationDetail);
      if (generation !== onlineMatchGeneration || onlineMatchInvalidated) return;
    }

    const hasOutcome = Boolean(verdict.fresh?.outcome);

    switch (verdict.outcome) {
      case 'foreign-outcome': {
        // O contexto ainda está ativo: primeiro valida/aplica o estado recebido, depois o outcome.
        onlinePendingResult = null;
        const context = onlinePublication.current();
        const match = verdict.fresh.match;
        if (context && match?.state && verdict.connected && match.ply > onlinePly &&
            (!context.incoming || context.incoming[1] < match.ply)) {
          // A timeline será validada pelo fluxo normal; não confirma a proposta por inferência.
          context.incoming = [match.state, match.ply, expandOnlineTimeline(match.timeline, match.state), match];
        }
        if (!onlinePendingOutcome && verdict.fresh.outcome) {
          onlinePendingOutcome = { outcome: verdict.fresh.outcome, departureKind: verdict.fresh.departureKind, ply: match?.ply };
        }
        return;
      }
      case 'confirmed':
      case 'confirmed-advanced': {
        if (!ownStep) { blockOnlineSync('inconclusivo', 'confirmacao-sem-validador'); return; }
        const applied = applyRetroactivelyConfirmedOwnMove({ state, ply, ownStep, match: verdict.fresh.match, hasOutcome });
        clearOnlineSyncBlock();
        if (applied) console.warn('[PvP] Lance confirmado após reconciliação, apesar da falta de confirmação imediata.');
        // 'confirmed-advanced': a partida já avançou além do nosso lance (o adversário já
        // respondeu) — os plies adicionais chegam normalmente pelo listener/applyIncomingOnlineState,
        // nenhuma ação extra é necessária aqui.
        return;
      }
      case 'recovered': {
        if (uncertain) { blockOnlineSync('sincronizacao-impossivel', 'publicacao-incerta'); return; }
        // Única porta de entrada para liberar uma nova tentativa manual: rejeição definitiva do
        // servidor, com todas as invariantes de segurança confirmadas intactas por
        // decideReconciliation(). Restaura e libera — sem republicar automaticamente o lance.
        onlinePendingResult = null;
        instrumentLog('reconciliation-restore-start', { side: onlineSide, ply: onlinePly, reason: 'recovered' });
        const restoredRecovered = restoreLastConfirmedOnlineState();
        instrumentLog('reconciliation-restore-end', { side: onlineSide, ply: onlinePly, restored: restoredRecovered });
        // Rev17 (revisão corretiva, R17-01) — a condição arquitetural é explícita: a interação SÓ
        // pode ser liberada depois da restauração integral do estado local. Sem um snapshot
        // confirmado para restaurar, nunca liberamos a interação nem exibimos a mensagem de
        // recuperação bem-sucedida — permanecemos bloqueados, com um motivo específico e
        // diagnosticável, em vez de presumir que a restauração funcionou.
        if (!restoredRecovered) {
          blockOnlineSync('sincronizacao-impossivel', 'falha-na-restauracao');
          return;
        }
        if (verdict.fresh?.match) syncAuthoritativeOnlineClock(verdict.fresh.match);
        clearOnlineSyncBlock();
        instrumentLog('reconciliation-recovered-ui', { side: onlineSide, ply: onlinePly });
        const status = document.getElementById('online-room-status');
        if (status) status.textContent = 'Movimento não sincronizado. Não foi possível publicar seu movimento. Tente novamente.';
        return;
      }
      case 'timeout': {
        if (uncertain) { blockOnlineSync('sincronizacao-impossivel', 'publicacao-incerta'); return; }
        onlinePendingResult = null;
        if (!restoreLastConfirmedOnlineState()) {
          blockOnlineSync('sincronizacao-impossivel', 'falha-na-restauracao');
          return;
        }
        // Nunca declara o resultado a partir da estimativa local: só mantém a partida bloqueada
        // até o mecanismo existente de timeout (via outcome confirmado pelo servidor) resolver.
        if (verdict.fresh?.match) syncAuthoritativeOnlineClock(verdict.fresh.match);
        blockOnlineSync('sincronizacao-impossivel', 'orcamento-esgotado');
        return;
      }
      case 'obsolete': {
        // A operação já não pertence à rodada/sessão atual: não altera nada da sessão corrente,
        // só desfaz a indicação visual de "sincronizando" iniciada acima.
        clearOnlineSyncBlock();
        return;
      }
      case 'invalidate': {
        // Inconsistência estrutural comprovada (identidade divergente, histórico incompatível com
        // o que confirmamos ter proposto): preserva integralmente a invalidação de segurança
        // existente — a recuperação não destrutiva nunca contorna isso.
        instrumentLog('reconciliation-restore-start', { side: onlineSide, ply: onlinePly, reason: 'invalidate' });
        const restoredInvalidate = restoreLastConfirmedOnlineState();
        instrumentLog('reconciliation-restore-end', { side: onlineSide, ply: onlinePly, restored: restoredInvalidate });
        invalidateOnlineMatch('lance-proprio-rejeitado', verdict.reason);
        return;
      }
      case 'blocked':
      default: {
        // Estado desconhecido mesmo após as retentativas com backoff acima: nem confirmação nem
        // rejeição comprovada. Mantém a interação bloqueada sem presumir nada e SEM impedir que um
        // resultado legítimo chegue depois (ver blockOnlineSync/applyOnlineOutcome).
        onlinePendingResult = null;
        if (restoreLastConfirmedOnlineState() && confirmedOnlineClock) syncAuthoritativeOnlineClock(confirmedOnlineClock);
        blockOnlineSync('sincronizacao-impossivel', verdict.reason);
        return;
      }
    }
  }
  
  // Atualiza o painel de capturas com os estados sincronizados da partida online
  function syncOnlineLiveCaptures() {
    if (gameMode !== 'online' || analysisMode || !onlineReplaySnapshots.length) return;
    const states = completeOnlineReplayCaptures(onlineReplaySnapshots, true);
    const latest = states.at(-1);
    if (!latest?.capturedPieces) return;
    const current = gameHistory.getCapturedPieces();
    const captures = latest.capturedPieces;
    if (captures.white.length > current.white.length ||
      captures.black.length > current.black.length) {
      gameHistory.setRecords(gameHistory.getMoveHistory(), captures);
    }
    renderCapturedPieces();
    updatePanelsVisibility();
  }
  
  let chessVariant = 'classic';
  let chess960Position = 518;
  let humanColor = 'white';
  const computerColor = () => getComputerColor(humanColor);
  let aiBusy = false;
  let gameGeneration = 0;
  let computerTurnTimer = null;
  const chessAI = createChessAI({
    workerUrl: new URL('../../assets/stockfish/stockfish-19-lite-single.js', import.meta.url).href
  });
  
  const { buildFEN, exportFEN, exportPGN } = createGameExport({
    chessboard,
    getGameHistory: () => gameHistory,
    getState: () => ({
      WkingMoved,
      WKrookMoved,
      WQrookMoved,
      BkingMoved,
      BKrookMoved,
      BQrookMoved,
      enPassantTarget,
      currentPlayer,
      halfmoveClock,
      analysisMode,
      officialFinalState,
      importedArchive,
      confirmedPGN: gameMode === 'online' && !analysisMode &&
        (onlinePublication.current() || onlineSyncBlocked || onlineMatchInvalidated) ?
        (onlineReplaySnapshots.find(snapshot => snapshot.moveHistory?.length === Math.max(onlinePly, 0)) ?? { moveHistory: [] }) : null,
      playerNames: gameMode === 'online' ? onlinePlayerNames : null,
      gameResult,
      chessVariant,
      gameMode,
      gameRound,
      gameTermination,
      initialTimeSetting,
      incrementTimeSetting
    })
  });
  
  const archiveAnalysis = createArchiveMoveAnalysis(new URL('../../assets/stockfish/stockfish-19-lite-single.js', import.meta.url).href);
  const archiveAnalysisControls = document.querySelector('.archive-feedback-controls');
  const archiveAnalyzeBtn = document.getElementById('archive-analyze-moves');
  const archiveReanalyzeBtn = document.getElementById('archive-reanalyze-moves');
  const archiveCancelBtn = document.getElementById('archive-cancel-analysis');
  const archiveAnalysisStatus = document.getElementById('archive-analysis-status');
  const archiveAnalysisResults = document.getElementById('archive-analysis-results');
  const archiveSummaryPanel = document.getElementById('archive-summary-panel');
  let archiveFeedback = new Map();
  let archiveAnalysisToken = 0;
  const variantAnalysis = createArchiveMoveAnalysis(new URL('../../assets/stockfish/stockfish-19-lite-single.js', import.meta.url).href);
  let variantFeedbackEnabled = false;
  let variantFeedback = new Map();
  let variantJobs = [];
  let variantBusy = false;
  let variantActiveJob = null;
  let variantEpoch = 0;
  
  function clearVariantFeedback() {
    variantEpoch++;
    variantJobs = [];
    variantFeedback.clear();
    variantAnalysis.cancel();
  }
  
  function getHistoryFeedback(index) {
    if (analysisVariantActive && index >= analysisVariantStart) {
      return variantFeedback.get(analysisVariantStates[index - analysisVariantStart + 1]);
    }
    return archiveFeedback.get(index);
  }
  
  // Avalia somente o lance novo, sem substituir avaliações anteriores
  function queueVariantFeedback(cursor) {
    if (!variantFeedbackEnabled || !analysisMode || cursor < 1) return;
    
    const states = analysisVariantStates.slice(cursor - 1, cursor + 1);
    
    if (states.length !== 2 ||
      variantFeedback.has(states[1]) ||
      variantActiveJob?.states[1] === states[1] ||
      variantJobs.some(job => job.states[1] === states[1])) return;
    
    variantJobs.push({
      states,
      epoch: variantEpoch
    });
    
    void processVariantFeedback();
  }
  
  async function processVariantFeedback() {
    if (variantBusy) return;
    
    variantBusy = true;
    
    try {
      while (variantJobs.length) {
        variantActiveJob = variantJobs.pop();
        
        const { states, epoch } = variantActiveJob;
        
        const valid = () =>
          epoch === variantEpoch &&
          variantFeedbackEnabled &&
          analysisVariantActive &&
          states.every(state => analysisVariantStates.includes(state));
        
        if (!valid()) continue;
        
        try {
          const results = await variantAnalysis.run(states, undefined, {
            experimental: true
          });
          
          if (!valid()) continue;
          
          for (const result of results) {
            variantFeedback.set(states[result.index + 1], result);
          }
          
          paintArchiveFeedback();
          paintBoardMoveFeedback();
        } catch (error) {
          if (valid()) {
            console.warn('Não foi possível avaliar o lance experimental.', error);
          }
        }
      }
    } finally {
      variantActiveJob = null;
      variantBusy = false;
    }
  }
  
  function finishVariantMove() {
    analysisVariantStates.push(structuredClone(saveGameState()));
    analysisVariantCursor = analysisVariantStates.length - 1;
    queueVariantFeedback(analysisVariantCursor);
    renderMoveHistory();
    scrollMoveHistoryToEnd(moveHistoryList);
  }
  
  // Exibe a reanálise somente quando a partida possui avaliações em cache
  async function updateArchiveReanalyzeVisibility() {
    archiveReanalyzeBtn.hidden = true;
    
    if (!analysisMode || replayStates.length < 2 ||
      archiveAnalysisControls.hidden ||
      archiveAnalyzeBtn.disabled) return;
    
    const token = archiveAnalysisToken;
    const states = replayStates;
    
    try {
      const cached = await archiveAnalysis.hasCachedAnalysis(states);
      
      // Ignora consultas pertencentes a uma partida anterior
      if (
        token !== archiveAnalysisToken ||
        states !== replayStates ||
        !analysisMode ||
        archiveAnalyzeBtn.disabled ||
        archiveAnalysisControls.hidden
      ) return;
      
      archiveReanalyzeBtn.hidden = !cached;
    } catch (error) {
      console.warn('Não foi possível consultar o cache da partida.', error);
    }
  }
  
  function cancelArchiveAnalysis(clear = false) {
    const detailsPanel = document.getElementById('archive-move-details');
    
    if (detailsPanel) {
      detailsPanel.hidden = true;
      detailsPanel.replaceChildren();
      delete detailsPanel.dataset.moveIndex;
    }
    archiveAnalysisToken++;
    variantFeedbackEnabled = false;
    clearVariantFeedback();
    archiveAnalysis.cancel();
    archiveAnalyzeBtn.disabled = false;
    archiveReanalyzeBtn.disabled = false;
    archiveCancelBtn.hidden = true;
    if (clear) {
      archiveReanalyzeBtn.hidden = true;
      archiveFeedback = new Map();
      chessboard.style.removeProperty('--archive-move-highlight');
      moveHistoryList.querySelectorAll('.archive-feedback-badge').forEach(badge => badge.remove());
      archiveAnalysisResults.replaceChildren();
      archiveAnalysisResults.hidden = true;
      archiveSummaryPanel.hidden = true;
      archiveSummaryPanel.open = true;
      chessboard.querySelectorAll('.archive-board-feedback').forEach(badge => badge.remove());
      archiveAnalysisStatus.textContent = '';
    }
  }
  
  // Mostra a qualidade do lance atual na casa de destino durante o replay
  function paintBoardMoveFeedback() {
    chessboard.style.removeProperty('--archive-move-highlight');
    chessboard.querySelectorAll('.archive-board-feedback').forEach(badge => badge.remove());
    if (!analysisMode) return;
    const index = gameHistory.getMoveHistory().length - 1;
    const result = getHistoryFeedback(index);
    if (!result?.feedback || !result.playedMove) return;
    const destination = result.playedMove.slice(2, 4);
    // Em Chess960, o UCI de roque aponta para a torre; o rei termina em c/g
    const notation = String(result.notation ?? '');
    let file = destination[0];
    let rank = destination[1];
    if (/^O-O(-O)?[+#]?$/.test(notation)) {
      file = notation.startsWith('O-O-O') ? 'c' : 'g';
      rank = result.color === 'white' ? '1' : '8';
    }
    const col = file.charCodeAt(0) - 97;
    const row = 8 - Number(rank);
    if (row < 0 || row > 7 || col < 0 || col > 7) return;
    const square = chessboard.querySelector(`:scope > [data-row="${row}"][data-col="${col}"]`);
    if (!square) return;
    chessboard.style.setProperty('--archive-move-highlight', `${result.feedback.color}80`);
    const badge = document.createElement('span');
    badge.className = 'archive-board-feedback';
    badge.textContent = result.feedback.symbol;
    badge.style.backgroundColor = result.feedback.color;
    badge.title = result.feedback.label;
    square.append(badge);
  }
  
  // Atualiza os detalhes do lance selecionado quando o painel está aberto
  function syncMoveDetails(moveIndex) {
    const panel = document.getElementById('archive-move-details');
    
    if (!panel || panel.hidden) return;
    
    const move = document.querySelector(
      `.history-move[data-move-index="${moveIndex}"]`
    );
    
    const badge = move?.querySelector('.archive-feedback-badge');
    
    if (!badge) {
      panel.replaceChildren();
      panel.textContent = 'Lance ainda não avaliado.';
      delete panel.dataset.moveIndex;
      return;
    }
    
    const signature = badge.dataset.feedbackSignature;
    
    if (
      panel.dataset.moveIndex === String(moveIndex) &&
      panel.dataset.feedbackSignature === signature
    ) return;
    
    badge.dispatchEvent(new Event('feedback-update'));
  }
  
  function paintArchiveFeedback() {
    if (!analysisMode) return;
    
    for (const move of moveHistoryList.querySelectorAll('.history-move[data-move-index]')) {
      const result = getHistoryFeedback(Number(move.dataset.moveIndex));
      const existingBadge = move.querySelector('.archive-feedback-badge');
      
      if (!result?.feedback) {
        existingBadge?.remove();
        continue;
      }
      
      const feedbackSignature = JSON.stringify([
        result.feedback,
        result.beforeScore,
        result.afterScore,
        result.bestMove,
        result.alternative,
        result.bestPV,
        result.playedPV
      ]);
      
      if (
        existingBadge?.dataset.feedbackSignature === feedbackSignature
      ) continue;
      
      existingBadge?.remove();
      
      const badge = document.createElement('span');
      badge.dataset.feedbackSignature = feedbackSignature;
      badge.className = 'archive-feedback-badge';
      badge.textContent = result.feedback.symbol;
      badge.style.color = result.feedback.color;
      
      const formatScore = score => {
        if (!score) return 'Indisponível';
        
        if (score.type === 'mate') {
          return `Mate ${score.value > 0 ? '+' : ''}${score.value}`;
        }
        
        if (score.type === 'cp') {
          return `${(score.value / 100).toFixed(2)} peões (${score.value} cp)`;
        }
        
        return 'Indisponível';
      };
      
      const details = [
        `Lance ${Number(move.dataset.moveIndex) + 1}`,
        `Classificação: ${result.feedback.label}`,
        `Avaliação anterior: ${formatScore(result.beforeScore)}`,
        `Avaliação posterior: ${formatScore(result.afterScore)}`,
        `Perda estimada: ${result.feedback.winChanceLoss}%`,
        `Melhor movimento UCI: ${result.bestMove ?? 'Indisponível'}`
      ].join('\n');
      
      badge.title = details;
      
      // Exibe os detalhes ao tocar no indicador, inclusive no celular
      const showDetails = event => {
        event.stopPropagation();
        
        const result = getHistoryFeedback(
          Number(move.dataset.moveIndex)
        );
        
        if (!result?.feedback) return;
        
        const automaticUpdate = event.type === 'feedback-update';
        
        const panel = document.getElementById('archive-move-details');
        const index = move.dataset.moveIndex;
        
        if (!automaticUpdate && !panel.hidden && panel.dataset.moveIndex === index) {
          panel.hidden = true;
          panel.replaceChildren();
          return;
        }
        
        panel.dataset.moveIndex = index;
        panel.dataset.feedbackSignature = badge.dataset.feedbackSignature;
        panel.replaceChildren();
        
        const heading = document.createElement('div');
        heading.className = 'archive-details-heading';
        
        const symbol = document.createElement('span');
        symbol.className = 'archive-summary-badge';
        symbol.textContent = result.feedback.symbol;
        symbol.style.backgroundColor = result.feedback.color;
        
        const title = document.createElement('strong');
        title.textContent = result.feedback.label;
        
        const number = document.createElement('span');
        number.className = 'archive-details-number';
        number.textContent = `Lance ${Number(index) + 1}`;
        
        heading.append(symbol, title, number);
        panel.append(heading);
        
        const information = [
          ['Avaliação anterior', formatScore(result.beforeScore)],
          ['Avaliação posterior', formatScore(result.afterScore)],
          ['Perda estimada', `${result.feedback.winChanceLoss}%`],
          ['Melhor movimento UCI', result.bestMove ?? 'Indisponível'],
          ['Segunda alternativa', result.alternative ?
            `${result.alternative.move} (${formatScore(result.alternative.score)})` :
            'Não pesquisada'
          ],
          ['Variante principal', result.bestPV?.slice(0, 6).join(' ') || 'Indisponível'],
          ['Variante jogada', result.playedPV?.slice(0, 6).join(' ') || 'Indisponível']
        ];
        
        for (const [label, value] of information) {
          const row = document.createElement('div');
          row.className = 'archive-details-row';
          
          const name = document.createElement('span');
          name.textContent = label;
          
          const text = document.createElement('strong');
          text.textContent = value;
          
          row.append(name, text);
          panel.append(row);
        }
        
        panel.hidden = false;
      };
      
      badge.addEventListener('click', showDetails);
      badge.addEventListener('feedback-update', showDetails);
      
      move.append(badge);
      
    }
  }
  const runArchiveAnalysis = async (forceRefresh = false) => {
    if (!analysisMode || !Array.isArray(replayStates) || replayStates.length < 2) return;
    cancelArchiveAnalysis(true);
    variantFeedbackEnabled = true;
    if (analysisVariantActive)
      for (let i = 1; i < analysisVariantStates.length; i++) queueVariantFeedback(i);
    const token = archiveAnalysisToken;
    const states = structuredClone(replayStates);
    archiveAnalyzeBtn.disabled = true;
    archiveReanalyzeBtn.disabled = true;
    archiveReanalyzeBtn.hidden = true;
    archiveCancelBtn.hidden = false;
    archiveAnalysisStatus.textContent = 'Preparando o Stockfish…';
    try {
      
      let lastPaint = 0;
      
      const results = await archiveAnalysis.run(
        states,
        (done, total) => {
          if (token !== archiveAnalysisToken) return;
          
          const now = performance.now();
          
          if (now - lastPaint >= 100) {
            lastPaint = now;
            
            archiveAnalysisStatus.textContent =
              `Analisando lance ${done} de ${total}…`;
          }
        }, { forceRefresh }
      );
      
      if (token !== archiveAnalysisToken) return;
      archiveFeedback = new Map(results.map(result => [result.index, result]));
      archiveAnalysisStatus.textContent = `Análise concluída: ${results.length} lances avaliados.`;
      const labels = Object.values(getMoveFeedbackLabels());
      const counts = new Map(labels.map(({ label }) => [label, { white: 0, black: 0 }]));
      counts.set('Sem avaliação', { white: 0, black: 0 });
      for (const item of results) {
        const count = counts.get(item.feedback?.label) ?? counts.get('Sem avaliação');
        if (item.color === 'white' || item.color === 'black') count[item.color]++;
      }
      
      archiveAnalysisResults.replaceChildren();
      const appendCell = (text, className, color) => {
        const cell = document.createElement('span');
        cell.className = className;
        cell.textContent = text;
        if (color) cell.style.color = color;
        archiveAnalysisResults.append(cell);
        return cell;
      };
      
      appendCell('Classificação', 'archive-summary-heading');
      appendCell('Brancas', 'archive-summary-heading archive-summary-count');
      appendCell('Pretas', 'archive-summary-heading archive-summary-count');
      
      const whiteAccuracy = calculatePlayerAccuracy(
        results,
        'white'
      );
      
      const blackAccuracy = calculatePlayerAccuracy(
        results,
        'black'
      );
      
      const formatAccuracy = value =>
        value === null ?
        '—' :
        `${value.toFixed(1)}%`;
      
      appendCell('Precisão', 'archive-summary-accuracy');
      
      appendCell(
        formatAccuracy(whiteAccuracy),
        'archive-summary-accuracy archive-summary-count'
      );
      
      appendCell(
        formatAccuracy(blackAccuracy),
        'archive-summary-accuracy archive-summary-count'
      );
      
      for (const [label, count] of counts) {
        if (label === 'Sem avaliação' && !count.white && !count.black) continue;
        const feedback = labels.find(item => item.label === label);
        const entry = appendCell('', 'archive-summary-entry');
        if (feedback) {
          const badge = document.createElement('button');
          badge.type = 'button';
          badge.className = 'archive-summary-badge archive-summary-navigation';
          badge.textContent = feedback.symbol;
          badge.style.backgroundColor = feedback.color;
          const matches = results.filter(item => item.feedback?.label === label)
            .map(item => item.index).sort((a, b) => a - b);
          const shortLabel = label.replace(/^Lance (?:de )?/i, '').replace(/ lance$/i, '');
          badge.setAttribute('aria-label', `Ir para ${shortLabel}`);
          badge.disabled = !matches.length;
          let next = 0;
          badge.addEventListener('click', () => {
            if (!analysisMode || isPromotionPending() || !matches.length) return;
            historyScrollGesture = false;
            if (historyScrollFrame !== null) cancelAnimationFrame(historyScrollFrame);
            historyScrollFrame = null;
            jumpToHistoryMove(matches[next]);
            next = (next + 1) % matches.length;
          });
          entry.append(badge);
        }
        const shortLabel = label.replace(/^Lance (?:de )?/i, '').replace(/ lance$/i, '');
        entry.append(shortLabel.charAt(0).toUpperCase() + shortLabel.slice(1));
        appendCell(String(count.white), 'archive-summary-count', feedback?.color);
        appendCell(String(count.black), 'archive-summary-count', feedback?.color);
      }
      
      archiveAnalysisResults.hidden = false;
      archiveSummaryPanel.hidden = false;
      paintArchiveFeedback();
      paintBoardMoveFeedback();
    } catch (error) {
      if (token === archiveAnalysisToken) {
        archiveAnalysisStatus.textContent = `Não foi possível concluir a análise: ${error.message}`;
      }
    } finally {
      if (token === archiveAnalysisToken) {
        archiveAnalyzeBtn.disabled = false;
        archiveReanalyzeBtn.disabled = false;
        archiveCancelBtn.hidden = true;
        
        void updateArchiveReanalyzeVisibility();
      }
    }
  };
  
  archiveAnalyzeBtn.addEventListener('click', () => {
    void runArchiveAnalysis(false);
  });
  
  archiveReanalyzeBtn.addEventListener('click', () => {
    void runArchiveAnalysis(true);
  });
  
  archiveCancelBtn.addEventListener('click', () => {
    cancelArchiveAnalysis();
    archiveAnalysisStatus.textContent = 'Análise interrompida.';
    
    void updateArchiveReanalyzeVisibility();
  });
  
  const archiveEvaluationInput = document.getElementById('archive-show-evaluation');
  const archiveAssistanceInput = document.getElementById('archive-show-assistance');
  const archiveArrowsInput = document.getElementById('archive-show-arrows');
  
  const archivePreferences = [
    [archiveEvaluationInput, 'chess-gaming-js:archive-evaluation:v1'],
    [archiveAssistanceInput, 'chess-gaming-js:archive-assistance:v1'],
    [archiveArrowsInput, 'chess-gaming-js:archive-arrows:v1']
  ];
  
  function configureArchivedAnalysis() {
    engineAssistance.configure({
      evaluation: reviewingArchivedGame && archiveEvaluationInput.checked,
      assistance: reviewingArchivedGame && archiveAssistanceInput.checked,
      arrows: reviewingArchivedGame && archiveArrowsInput.checked,
      variant: chessVariant
    });
  }
  
  archivePreferences.forEach(([input, key]) => {
    try {
      input.checked = localStorage.getItem(key) === 'true';
    } catch {}
    
    input.addEventListener('change', () => {
      try {
        localStorage.setItem(key, String(input.checked));
      } catch {}
      
      if (reviewingArchivedGame) configureArchivedAnalysis();
    });
  });
  
  const engineAssistance = createEngineAssistance({
    workerUrl: new URL('../../assets/stockfish/stockfish-19-lite-single.js', import.meta.url).href,
    getPosition: () => ({
      fen: !document.getElementById('game-layout').hidden && !isPromotionPending() && (reviewingArchivedGame || (gameMode === 'computer' && (analysisMode || !gameOver))) ? buildFEN() : null,
      turn: currentPlayer,
      officialEnding: analysisMode &&
        !analysisVariantActive &&
        officialFinalState &&
        gameHistory.getMoveHistory().length === officialFinalState.moveHistory.length ?
        {
          result: officialFinalState.gameResult,
          termination: officialFinalState.gameTermination
        } : null,
      finished: !reviewingArchivedGame && gameOver && !analysisMode,
      readonly: analysisMode,
      canPlay: ((reviewingArchivedGame || gameMode === 'computer') && analysisMode && !isPromotionPending()) ||
        (gameMode === 'computer' && sessionActive && !gameOver && !analysisMode && !isPromotionPending() && currentPlayer === humanColor && !aiBusy)
    }),
    playMove: move => {
      if (isPromotionPending()) return;
      const archivedSuggestion = analysisMode && (reviewingArchivedGame || gameMode === 'computer');
      if (!archivedSuggestion && (gameMode !== 'computer' || currentPlayer !== humanColor || gameOver || analysisMode || aiBusy)) return;
      const normalized = chessVariant === 'chess960' ? normalizeChess960UciMove(move, square => {
        const col = square.charCodeAt(0) - 97;
        const row = 8 - Number(square[1]);
        return chessboard.querySelector(`[data-row="${row}"][data-col="${col}"] > .chess-piece`);
      }) : { move, castle: null };
      try {
        premove.suspendVisual();
        applyStockfishMove(normalized.castle ? normalized.castle.kingFrom + normalized.castle.kingTo : normalized.move, {
          chessboard,
          canMovePiece,
          selectPiece: piece => { selectedPiece = piece; },
          handleSquareClick,
          isPromotionPending,
          explicitCastle: Boolean(normalized.castle)
        });
      } catch (error) {
        console.warn('Não foi possível executar a sugestão:', error);
      }
    }
  });
  
  // Registra os eventos de revanche e exportação da partida
  function setupInitialGameEvents() {
    acceptRematchBtn.addEventListener('click', () => void respondToRematch(true));
    declineRematchBtn.addEventListener('click', () => void respondToRematch(false));
    document.getElementById('export-pgn-btn').addEventListener('click', exportPGN);
    document.getElementById('export-finished-pgn-btn').addEventListener('click', exportPGN);
    document.getElementById('export-fen-btn').addEventListener('click', exportFEN);
  }
  
  setupInitialGameEvents();
  
  // Solicita e executa a jogada do Stockfish
  async function playComputerTurn() {
    if (
      analysisMode ||
      gameMode !== 'computer' ||
      currentPlayer !== computerColor() ||
      gameOver ||
      isPromotionPending() ||
      aiBusy
    ) return;
    
    aiBusy = true;
    const generation = gameGeneration;
    
    try {
      await chessAI.initialize();
      
      if (
        generation !== gameGeneration ||
        gameMode !== 'computer' ||
        analysisMode ||
        gameOver ||
        currentPlayer !== computerColor()
      ) return;
      
      if (!isClockRunning()) startClock();
      
      chessAI.setChess960(chessVariant === 'chess960');
      
      const move = await chessAI.getBestMove({
        fen: buildFEN(),
        moveTime: aiMoveTimeSetting
      });
      
      if (
        generation !== gameGeneration ||
        gameMode !== 'computer' ||
        analysisMode ||
        currentPlayer !== computerColor() ||
        gameOver ||
        isPromotionPending() ||
        !move
      ) return;
      
      const normalizedMove = chessVariant === 'chess960' ?
        normalizeChess960UciMove(move, square => {
          const col = square.charCodeAt(0) - 97;
          const row = 8 - Number(square[1]);
          
          return chessboard.querySelector(
            `[data-row="${row}"][data-col="${col}"] > .chess-piece`
          );
        }) : { move, castle: null };
      
      premove.suspendVisual();
      
      applyStockfishMove(
        normalizedMove.castle ?
        normalizedMove.castle.kingFrom + normalizedMove.castle.kingTo :
        normalizedMove.move,
        {
          chessboard,
          canMovePiece,
          selectPiece: piece => {
            selectedPiece = piece;
          },
          handleSquareClick,
          isPromotionPending,
          explicitCastle: Boolean(normalizedMove.castle)
        }
      );
      
      if (currentPlayer === humanColor) {
        premove.flush();
      }
      
    } catch (error) {
      if (generation === gameGeneration) {
        premove.refreshVisual();
        console.error('Falha na jogada do Stockfish:', error);
      }
      
    } finally {
      aiBusy = false;
      if (
        generation !== gameGeneration &&
        gameMode === 'computer' &&
        currentPlayer === computerColor() &&
        !analysisMode &&
        !gameOver &&
        !isPromotionPending()
      ) {
        scheduleComputerTurn();
      }
    }
  }
  
  // Agenda o próximo lance do Computador (Engine Stockfish)
  function scheduleComputerTurn() {
    clearTimeout(computerTurnTimer);
    computerTurnTimer = null;
    
    if (
      analysisMode ||
      gameMode !== 'computer' ||
      currentPlayer !== computerColor() ||
      gameOver ||
      isPromotionPending()
    ) return;
    
    const generation = gameGeneration;
    
    computerTurnTimer = setTimeout(() => {
      computerTurnTimer = null;
      
      // Ignora agendamentos pertencentes a estados anteriores
      if (generation !== gameGeneration) return;
      
      playComputerTurn();
    }, 50);
  }
  
  function invalidatePendingComputerTurn() {
    clearTimeout(computerTurnTimer);
    computerTurnTimer = null;
    
    if (gameMode !== 'computer') return;
    
    // Invalida respostas calculadas para posições anteriores
    gameGeneration++;
    
    // Interrompe a pesquisa antiga do Stockfish
    chessAI.stop();
  }
  
  const {
    createBoard,
    createPiece
  } = createBoardManager({
    chessboard,
    
    getSelectedPiece: () => selectedPiece,
    
    isPromotionPending: () => isPromotionPending(),
    
    handlePieceClick,
    handleSquareClick
  });
  
  createBoard();
  
  const { cancelDrag } = createDragAndDrop({
    chessboard,
    
    getCurrentPlayer: () => currentPlayer,
    
    getSelectedPiece: () => selectedPiece,
    
    handlePieceClick,
    handleSquareClick,
    
    isGameOver: () => (gameOver && !analysisMode) || isOnlineSyncBlocked(),
    
    isPromotionPending: () => isPromotionPending(),
    // Arrastar o rei à própria casa c/g pode solicitar roque legal; toque apenas seleciona
    canCastleInPlace: (piece, row, col) =>
      chessVariant === 'chess960' &&
      piece?.dataset.type?.startsWith('King-') &&
      Boolean(chess960CastlePlan(piece, row, col)),
    // Arrastar rei à torre original solicita roque: clássico converte para c/g; Chess960 usa o plano
    resolveCastleDrop: (piece, targetSquare) => {
      if (!piece?.dataset.type?.startsWith('King-') || !targetSquare) return null;
      
      const row = Number(targetSquare.dataset.row);
      const rook = targetSquare.querySelector(':scope > .chess-piece');
      const color = piece.classList.contains('white') ? 'white' : 'black';
      if (!rook || rook === piece || !rook.classList.contains(color)) return null;
      
      const side = rook.dataset.type?.startsWith('Rook-K-') ? 'king' :
        rook.dataset.type?.startsWith('Rook-Q-') ? 'queen' : null;
      if (!side || rook.classList.contains('promoted')) return null;
      
      const col = side === 'king' ? 6 : 2;
      const destination = chessboard.querySelector(
        `:scope > [data-row="${row}"][data-col="${col}"]`
      );
      if (!destination) return null;
      
      if (chessVariant === 'chess960') {
        const plan = chess960CastlePlan(piece, row, col);
        return plan?.rook === rook ? destination : null;
      }
      
      const initialRow = color === 'white' ? 7 : 0;
      const rookCol = side === 'king' ? 7 : 0;
      if (row !== initialRow ||
        Number(piece.dataset.row) !== initialRow ||
        Number(piece.dataset.col) !== 4 ||
        Number(rook.dataset.col) !== rookCol) return null;
      
      return canMovePiece(piece, row, col, false) ? destination : null;
    },
    canPremove: color => premove.canQueue() && color === (gameMode === 'online' ? onlineSide : humanColor),
    queuePremove: (from, to) => premove.queueDrag(from, to),
    
    cancelPremove: () => {
      premove.clear();
      playilegalSound();
    }
  });
  
  const playerColor = () => humanColor;
  // Consulta peças e direitos de roque da variante atual
  const chess960Castling = createChess960CastlingAdapter({
    squareAt: (row, col) => chessboard.querySelector(
      `:scope > [data-row="${row}"][data-col="${col}"]`
    ),
    rights: (color, side) => ({
      kingMoved: color === 'white' ? WkingMoved : BkingMoved,
      rookMoved: color === 'white' ?
        (side === 'king' ? WKrookMoved : WQrookMoved) : (side === 'king' ? BKrookMoved : BQrookMoved)
    })
  });
  
  // Identifica o roque do Chess960 para a casa selecionada
  function chess960CastlePlan(piece, row, col) {
    return selectChess960CastlePlan({ piece, row, col, variant: chessVariant, castling: chess960Castling });
  }
  
  function executeChess960Castle(plan) {
    if (!chess960Castling.execute(plan)) return false;
    if (plan.color === 'white') {
      WkingMoved = true;
      if (plan.side === 'king') WKrookMoved = true;
      else WQrookMoved = true;
    } else {
      BkingMoved = true;
      if (plan.side === 'king') BKrookMoved = true;
      else BQrookMoved = true;
    }
    enPassantTarget = null;
    playCastlingSound();
    return true;
  }
  
  let currentPlayer = 'white';
  let currentPlayer2 = 'black';
  let enPassantTarget = null;
  let gameOver = false;
  let gameResult = '*';
  let gameTermination = 'Partida em andamento';
  let gameRound = 1;
  let resultRegistered = false;
  let currentGameId = crypto.randomUUID();
  let pendingFinishedGameId = null;
  
  let archiveInProgress = null;
  
  // Arquiva uma partida concluída que ainda não foi salva
  async function archivePendingFinishedGame() {
    if (gameMode === 'online' && (onlineMatchInvalidated || onlineSyncBlocked || onlinePublication.current())) return;
    if (reviewingArchivedGame || analysisMode || !gameOver || gameResult === '*' || !resultRegistered) return;
    if (archiveInProgress) return archiveInProgress;
    const id = currentGameId;
    const finalState = structuredClone(saveGameState());
    const record = {
      id,
      endedAt: new Date().toISOString(),
      mode: gameMode,
      variant: chessVariant,
      chess960Position,
      humanColor,
      result: finalState.gameResult,
      ...(gameMode === 'online' && onlinePlayerNames ? onlinePlayerNames : {}),
      finalState,
      states: gameMode === 'online' ?
        completeOnlineReplayCaptures(buildOnlineReplayStates(onlineReplaySnapshots, finalState)) : [...gameHistory.getUndoStates(), finalState]
    };
    archiveInProgress = archiveFinishedGame(record);
    try {
      const ok = await archiveInProgress;
      if (ok && pendingFinishedGameId === id) pendingFinishedGameId = null;
      if (!ok) console.error('Arquivo pendente; tente abrir o histórico novamente:', id);
      return ok;
    } finally { archiveInProgress = null; }
  }
  
  window.addEventListener('pagehide', () => { void archivePendingFinishedGame(); });
  
  // Registra o resultado da partida e atualiza as estatísticas.
  // No modo online, se este resultado foi detectado localmente enquanto o lance que o causou ainda
  // está sendo publicado/reconciliado (onlinePublication.current()) — ou se a partida já foi
  // invalidada —, a consolidação (estatísticas + arquivamento) fica retida até o Firebase confirmar o
  // lance: ver evaluateGameState/publishOnlineTurn/consolidateGameResult/resolvePendingOnlineResult.
  function setGameResult(result, termination = null) {
    if (gameMode === 'online' && (onlineMatchInvalidated || (onlineSyncBlocked && !onlineOutcomeApplied))) return;
    gameResult = result;
    if (termination !== null) gameTermination = termination;
    
    if (result === '*' || resultRegistered || analysisMode) {
      return;
    }
    
    const validResults = ['1-0', '0-1', '1/2-1/2'];
    
    if (!validResults.includes(result)) return;
    
    if (gameMode === 'online' && onlinePublication.current()) {
      onlinePendingResult = { result };
      return;
    }
    
    consolidateGameResult(result);
  }
  
  let drawOfferAvailable = false;
  let pendingPromotionNotation = null;
  let pendingPromotionSAN = null;
  let BkingMoved = false;
  let BKrookMoved = false;
  let BQrookMoved = false;
  let WkingMoved = false;
  let WKrookMoved = false;
  let WQrookMoved = false;
  // Liga as regras de roque clássico ao estado desta partida
  const {
    isShortCastleMove,
    isLongCastleMove,
    isShortCastleValid,
    isLongCastleValid,
    performShortCastle,
    performLongCastle
  } = createClassicCastlingController({
    getCurrentPlayer: () => currentPlayer,
    getCastlingRights: color => ({
      kingMoved: color === 'white' ? WkingMoved : BkingMoved,
      shortRookMoved: color === 'white' ? WKrookMoved : BKrookMoved,
      longRookMoved: color === 'white' ? WQrookMoved : BQrookMoved
    }),
    markRookMoved: (color, side) => {
      if (side === 'short') {
        if (color === 'white') WKrookMoved = true;
        else BKrookMoved = true;
      } else {
        if (color === 'white') WQrookMoved = true;
        else BQrookMoved = true;
      }
    },
    movePiece,
    playCastlingSound
  });
  
  const {
    calculateValidMoves,
    clearHighlightedSquares,
    clearHighlightedSquaresCapture
  } = createMoveHighlights({
    getSelectedPiece: () => selectedPiece,
    getEnPassantTarget: () => enPassantTarget,
    handleSquareClick,
    isMoveKingSafe,
    isShortCastleValid,
    isLongCastleValid,
    getChessVariant: () => chessVariant
  });
  
  const chessClock = createChessClock({
    initialTime: 10 * 60 * 1000,
    
    onTimeout: (loser) => {
      const context = onlinePublication.current();
      if (gameMode === 'online' && context) {
        context.timeout = loser;
        if (!context.turnSwitched) context.timeoutBeforeSwitch = true;
        if (isPromotionPending()) {
          resetPromotion();
          restoreLastConfirmedOnlineState();
          invalidateOnlineMatch('lance-proprio-rejeitado', 'tempo durante promoção');
        }
        return;
      }
      if (gameMode === 'online' && onlineMatchInvalidated) return;
      if (gameMode === 'online') {
        // Nunca decide o fim por tempo sozinho: apenas reivindica a ação junto ao Firebase. O
        // resultado só é exibido quando o outcome confirmado pelo servidor retornar via
        // applyOnlineOutcome (que então chama handleTimeOut com o lado realmente validado).
        void submitOnlineAction('timeout');
        return;
      }
      handleTimeOut(loser);
    }
  });
  
  const {
    startClock,
    stopClock,
    switchClock,
    resetClocks,
    syncClock,
    getClockState,
    restoreClockState,
    isClockRunning,
    isTimeExpired,
    updateClockDisplay,
    setInitialTime,
    setIncrementTime
  } = chessClock;
  
  let halfmoveClock = 0;
  let positionHistory = [];
  
  const claimDrawBtn = document.getElementById(
    'claim-draw-btn'
  );
  
  const {
    getPositionKey,
    updateDrawButton,
    checkFivefoldRepetition
  } = createDrawRules({
    
    isAnalysisMode: () => analysisMode,
    
    getCurrentPlayer: () => currentPlayer,
    
    getEnPassantTarget: () => enPassantTarget,
    
    getCastlingState: () => ({
      WkingMoved,
      BkingMoved,
      WKrookMoved,
      WQrookMoved,
      BKrookMoved,
      BQrookMoved
    }),
    
    getPositionHistory: () => positionHistory,
    
    getHalfmoveClock: () => halfmoveClock,
    
    isGameOver: () => gameOver,
    
    isPromotionPending: () => isPromotionPending(),
    
    isMoveKingSafe,
    
    finishDraw: reason => {
      gameOver = true;
      stopClock();
      playDrawSound();
      showDrawPanel(reason);
      updateUndoButton();
      updateDrawButton();
    }
  });
  
  positionHistory.push(getPositionKey());
  
  const {
    handleTimeOut,
    resignGame,
    evaluateGameState: evaluateGameStateInternal,
    showDrawPanel,
    showResignationPanel
  } = createGameEnd({
    playerColor,
    setGameResult,
    getGameOver: () => gameOver,
    setGameOver: value => {
      gameOver = value;
    },
    
    getHalfmoveClock: () => halfmoveClock,
    getCurrentPlayer: () => currentPlayer,
    isCheckmate,
    isStalemate,
    stopClock,
    updateUndoButton,
    updateDrawButton
  });
  
  function switchOnlineMoveClock(player) {
    switchClock(player, gameMode !== 'online' || analysisMode);
    const context = onlinePublication.current();
    if (context) context.turnSwitched = true;
  }
  
  function evaluateGameState(...args) {
    return evaluateGameStateInternal(...args);
  }
  
  const {
    showPromotionPanel,
    isPromotionPending,
    resetPromotion
    
  } = createPromotion({
    createPiece,
    getSelectedPiece: () => selectedPiece,
    setSelectedPiece: piece => {
      selectedPiece = piece;
    },
    
    clearHighlightedSquares,
    clearHighlightedSquaresCapture,
    syncClock,
    isGameOver: () => gameOver,
    isTimeExpired,
    isCheckmate,
    registerMove,
    getPendingPromotionNotation: () =>
      pendingPromotionNotation,
    setPendingPromotionNotation: notation => {
      pendingPromotionNotation = notation;
    },
    
    getPendingPromotionSAN: () =>
      pendingPromotionSAN,
    setPendingPromotionSAN: san => {
      pendingPromotionSAN = san;
    },
    
    setCurrentPlayer: color => {
      currentPlayer = color;
    },
    
    switchClock: switchOnlineMoveClock,
    registerPosition: () => {
      positionHistory.push(getPositionKey());
      
    },
    
    evaluateGameState,
    checkFivefoldRepetition,
    updateDrawButton,
    isAnalysisMode: () => analysisMode,
    onAnalysisPromotionComplete: () => {
      // A promoção experimental não encerra nem retoma a partida oficial
      gameOver = true;
      stopClock();
      finishVariantMove();
      updateUndoButton();
    },
    onPromotionComplete: () => {
      scheduleComputerTurn();
      void publishOnlineTurn();
    }
  });
  
  const moveHistoryList = document.getElementById('move-history-list');
  const whiteCaptures = document.getElementById('white-captures');
  const blackCaptures = document.getElementById('black-captures');
  
  const restartMatchBtn = document.getElementById('restart-match-btn');
  restartMatchBtn.addEventListener('click', () => {
    restartGame();
  });
  claimDrawBtn.addEventListener('click', () => {
    if (gameMode === 'online') { void submitOnlineAction('offer'); return; }
    if (gameOver || analysisMode || isPromotionPending()) return;
    gameOver = true;
    stopClock();
    playDrawSound();
    showDrawPanel('Empate por acordo entre os jogadores!');
    updateUndoButton();
    updateDrawButton();
  });
  const checkmateOverlay = document.getElementById('checkmate-overlay');
  const checkmateWinner = document.getElementById('checkmate-winner');
  const restartGameBtn = document.getElementById('restart-game-btn');
  const restartGameLabel = document.getElementById('restart-game-label');
  const restartGameIcon = restartGameBtn.querySelector('i');
  const onlineReturnMenuBtn = document.getElementById('online-return-menu-btn');
  
  const opponentLeftOverlay = document.createElement('div');
  
  opponentLeftOverlay.className = 'checkmate-overlay';
  opponentLeftOverlay.hidden = true;
  
  opponentLeftOverlay.innerHTML = `
  <div class="checkmate-panel"
       role="dialog"
       aria-modal="true"
       aria-labelledby="opponent-left-title">

    <div class="checkmate-icon">
      <i class="fa-solid fa-user-slash"></i>
    </div>

    <h2 id="opponent-left-title">
      ADVERSÁRIO DESCONECTADO
    </h2>

    <p>
      Seu adversário saiu da sala.
      A partida foi interrompida.
    </p>

    <button id="opponent-left-return" type="button">
      <i class="fa-solid fa-house"></i>
      Voltar ao menu
    </button>
  </div>
`;
  
  document.body.appendChild(opponentLeftOverlay);
  
  const opponentExitedOverlay = document.createElement('div');
  opponentExitedOverlay.className = 'checkmate-overlay';
  opponentExitedOverlay.hidden = true;
  opponentExitedOverlay.innerHTML = `
    <div class="checkmate-panel" role="dialog" aria-modal="true" aria-labelledby="opponent-exited-title">
      <div class="checkmate-icon"><i class="fa-solid fa-door-open"></i></div>
      <h2 id="opponent-exited-title">O ADVERSÁRIO SAIU DA SALA</h2>
      <p>Seu adversário saiu da sala.</p>
      <div class="opponent-exited-actions">
        <button id="opponent-exited-return" type="button"><i class="fa-solid fa-arrow-left"></i> Voltar para salas online PvP</button>
      </div>
    </div>`;
  document.body.appendChild(opponentExitedOverlay);
  let opponentExitDestination = 'pvp';
  
  // Sai da sala atual e abre o menu escolhido
  function leaveAfterOpponentExit(destination) {
    opponentExitDestination = destination;
    opponentExitedOverlay
      .querySelectorAll('button')
      .forEach(button => {
        button.disabled = true;
      });
    
    document.getElementById('leave-online-room')?.click();
  }
  
  document.getElementById('opponent-exited-return').addEventListener('click', () => leaveAfterOpponentExit('online'));
  
  // Reconexão exige consentimento dos dois participantes
  const reconnectOverlay = document.createElement('div');
  reconnectOverlay.className = 'checkmate-overlay reconnect-overlay';
  reconnectOverlay.hidden = true;
  reconnectOverlay.innerHTML = `
    <div class="checkmate-panel" role="dialog" aria-modal="true" aria-labelledby="reconnect-title">
      <div class="checkmate-icon"><i class="fa-solid fa-rotate"></i></div>
      <h2 id="reconnect-title">ADVERSÁRIO RETORNOU</h2>
      <p id="reconnect-description">O adversário retornou à sala. Deseja iniciar uma nova partida?</p>
      <div id="reconnect-choices">
        <button type="button" id="reconnect-yes"><i class="fa-solid fa-check"></i> Sim</button>
        <button type="button" id="reconnect-no"><i class="fa-solid fa-xmark"></i> Não</button>
      </div>
      <div id="reconnect-wait" hidden>
        <p><i class="fa-solid fa-spinner fa-spin"></i> Preparando nova partida online...</p>
        <button type="button" id="reconnect-cancel">Cancelar repareamento</button>
      </div>
      <div id="reconnect-terminal" hidden>
        <button type="button" id="reconnect-ok"><i class="fa-solid fa-house"></i> Voltar ao menu</button>
      </div>
    </div>`;
  document.body.appendChild(reconnectOverlay);
  
  // Diálogo exibido quando a partida é invalidada por uma inconsistência de sincronização (ver
  // invalidateOnlineMatch). Segue o mesmo padrão visual dos demais avisos do PvP online.
  const invalidMatchOverlay = document.createElement('div');
  invalidMatchOverlay.className = 'checkmate-overlay';
  invalidMatchOverlay.hidden = true;
  invalidMatchOverlay.innerHTML = `
    <div class="checkmate-panel" role="dialog" aria-modal="true" aria-labelledby="invalid-match-title">
      <div class="checkmate-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
      <h2 id="invalid-match-title">PARTIDA INVALIDADA</h2>
      <p id="invalid-match-text">A partida foi bloqueada por uma inconsistência de sincronização.</p>
      <button id="invalid-match-return" type="button"><i class="fa-solid fa-door-open"></i> Sair da sala</button>
    </div>`;
  document.body.appendChild(invalidMatchOverlay);
  if (publicationDiagnosticsEnabled) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Exportar diagnóstico PvP';
    button.addEventListener('click', exportPublicationDiagnostics);
    invalidMatchOverlay.querySelector('.checkmate-panel').appendChild(button);
    const copyButton = button.cloneNode(true);
    copyButton.textContent = 'Copiar diagnóstico PvP';
    copyButton.addEventListener('click', copyPublicationDiagnostics);
    button.after(copyButton);
    window.exportPvPDiagnostics = exportPublicationDiagnostics;
    const roomButton = button.cloneNode(true);
    roomButton.addEventListener('click', exportPublicationDiagnostics);
    document.getElementById('leave-online-room')?.after(roomButton);
    const roomCopy = copyButton.cloneNode(true);
    roomCopy.addEventListener('click', copyPublicationDiagnostics);
    roomButton.after(roomCopy);
  }
  
  document.getElementById('invalid-match-return').addEventListener('click', () => {
    document.getElementById('leave-online-room')?.click();
  });
  
  // Mostra o diálogo de partida invalidada, escondendo qualquer outro overlay online ativo
  function showInvalidMatchDialog(kind) {
    opponentLeftOverlay.hidden = true;
    opponentExitedOverlay.hidden = true;
    reconnectOverlay.hidden = true;
    drawAgreementOverlay.hidden = true;
    resignOverlay.hidden = true;
    rematchOverlay.hidden = true;
    checkmateOverlay.hidden = true;
    const title = kind === 'conexao-incerta' ? 'CONEXÃO NÃO CONFIRMADA' : 'PARTIDA INVALIDADA';
    const text = {
      'estado-adversario-invalido': 'O adversário enviou um estado de jogo inválido. Por segurança, a partida foi encerrada neste dispositivo e nenhum resultado foi registrado.',
      'lance-proprio-rejeitado': 'Seu lance não pôde ser confirmado pelo servidor e a sala ficou em um estado inconsistente. A partida foi encerrada por segurança e nenhum resultado foi registrado.',
      'conexao-incerta': 'Não foi possível confirmar sua conexão com o servidor. Para evitar um resultado incorreto, a partida foi bloqueada. Verifique sua internet e saia da sala.',
      'validador-indisponivel': 'Não foi possível validar o próprio lance com segurança. Por precaução, a partida foi bloqueada antes de aceitar qualquer novo estado do adversário.'
    } [kind] || 'A partida foi bloqueada por uma inconsistência de sincronização. Nenhum resultado foi registrado.';
    document.getElementById('invalid-match-title').textContent = title;
    document.getElementById('invalid-match-text').textContent = text;
    invalidMatchOverlay.hidden = false;
  }
  
  const reconnectChoices = document.getElementById('reconnect-choices');
  const reconnectWait = document.getElementById('reconnect-wait');
  const reconnectTerminal = document.getElementById('reconnect-terminal');
  const reconnectTitle = document.getElementById('reconnect-title');
  const reconnectDescription = document.getElementById('reconnect-description');
  
  // Exibe a interface de reconexão
  function showReconnect(stage) {
    opponentLeftOverlay.hidden = true;
    opponentExitedOverlay.hidden = true;
    reconnectOverlay.hidden = false;
    reconnectChoices.hidden = stage !== 'prompt';
    reconnectWait.hidden = stage !== 'waiting';
    reconnectTerminal.hidden = stage !== 'failed' && stage !== 'declined';
    reconnectTitle.textContent = ({
      prompt: 'ADVERSÁRIO RETORNOU',
      waiting: 'NOVA PARTIDA ONLINE',
      failed: 'NÃO FOI POSSÍVEL REFAZER A PARTIDA',
      declined: 'REAPAREAMENTO RECUSADO'
    })[stage];
    reconnectDescription.textContent = ({
      prompt: 'O adversário retornou à sala. Deseja iniciar uma nova partida?',
      waiting: 'Aguardando confirmação do outro jogador (até 60 segundos).',
      failed: 'Não foi possível refazer a partida. Volte ao menu.',
      declined: 'O adversário recusou uma nova partida nesta sala.'
    })[stage];
    const ok = document.getElementById('reconnect-ok');
    ok.innerHTML = stage === 'declined' ? '<i class="fa-solid fa-check"></i> OK' :
      '<i class="fa-solid fa-house"></i> Voltar ao menu';
  }
  
  // Sai da tela de reconexão
  const leaveReconnect = () => document.getElementById('leave-online-room')?.click();
  
  document.getElementById('reconnect-yes').addEventListener('click', async () => {
    showReconnect('waiting');
    if (!await onlineAction?.('reconnect-accept')) showReconnect('failed');
  });
  
  document.getElementById('reconnect-no').addEventListener('click', async () => {
    await onlineAction?.('reconnect-decline');
    leaveReconnect();
  });
  
  document.getElementById('reconnect-cancel').addEventListener('click', async () => {
    await onlineAction?.('reconnect-cancel');
    leaveReconnect();
  });
  
  document.getElementById('reconnect-ok').addEventListener('click', leaveReconnect);
  
  document
    .getElementById('opponent-left-return')
    .addEventListener('click', () => {
      document.getElementById('leave-online-room').click();
    });
  
  // Identifica o vencedor das partidas online pelo nome
  function updateOnlineWinnerText() {
    if (gameMode !== 'online') return;
    
    const winner = gameResult === '1-0' ? 'white' :
      gameResult === '0-1' ? 'black' : null;
    
    if (!winner) return;
    
    const name = onlinePlayerNames?.[winner]?.trim();
    
    if (!name) return;
    
    const reason = gameTermination.match(
      /venceram por (.+)/i
    )?.[1];
    
    checkmateWinner.textContent = reason ?
      `${name} venceu por ${reason}!` :
      `${name} venceu a partida!`;
  }
  
  // Atualiza os botões disponíveis ao terminar uma partida
  function updateFinishedOnlineActions() {
    updateFinishedOnlineActionsUI({
      gameMode,
      reviewingArchivedGame,
      restartGameLabel,
      restartGameIcon,
      restartGameBtn,
      onlineReturnMenuBtn
    });
  }
  
  function returnToMainMenu() {
    if (importedArchive && reviewingArchivedGame) {
      analysisMode = false;
      gameOver = true;
      restartGame(true);
      document.getElementById('open-stats-btn')?.click();
      return;
    }
    if (!gameOver || analysisMode || onlineLeaving) return;
    
    // Revisão de partida arquivada: não existe sala Firebase para abandonar
    if (reviewingArchivedGame) {
      gameMode = 'pvp';
      restartGame(true);
      return;
    }
    
    if (gameMode === 'online') {
      onlineLeaving = true;
      onlineReturnMenuBtn.disabled = true;
      
      opponentLeftOverlay.hidden = true;
      opponentExitedOverlay.hidden = true;
      reconnectOverlay.hidden = true;
      
      document.getElementById('leave-online-room')?.click();
      return;
    }
    
    restartGame(true);
  }
  
  onlineReturnMenuBtn.addEventListener('click', returnToMainMenu);
  
  document.addEventListener('chess:online-leave-failed', () => {
    onlineLeaving = false;
    onlineReturnMenuBtn.disabled = false;
  });
  
  document.addEventListener('chess:show-finished-result', () => {
    updateOnlineWinnerText();
    updateFinishedOnlineActions();
    showFinishedResultBtn.hidden = true;
  });
  
  const moveHistoryPanel = document.querySelector('.move-history');
  const viewFinishedHistoryBtn = document.getElementById(
    'view-finished-history-btn'
  );
  const showFinishedResultBtn = document.getElementById(
    'show-finished-result-btn'
  );
  const historyReturnMenuBtn = document.getElementById('history-return-menu-btn');
  
  // Entrar na análise: preservar a posição final e as posições anteriores
  function enterAnalysis() {
    if (importedArchive && analysisMode) {
      checkmateOverlay.hidden = true;
      return;
    }
    if (!gameOver || analysisMode) return;
    premove?.clear();
    void archivePendingFinishedGame();
    officialFinalState = structuredClone(saveGameState());
    if (gameMode === 'online') {
      replayStates = completeOnlineReplayCaptures(buildOnlineReplayStates(onlineReplaySnapshots, officialFinalState));
      if (onlineInitialReplayState?.moveHistory?.length === 0 &&
        !replayStates.some(state => state.moveHistory?.length === 0)) {
        replayStates.unshift(structuredClone(onlineInitialReplayState));
      }
      const expected = officialFinalState.moveHistory.length + 1;
      if (replayStates.length !== expected) {
        console.warn('[PvP] Replay incompleto:', replayStates.length, 'de', expected, 'posições.');
      }
      onlineReplayCursor = replayStates.findIndex(s => s.moveHistory?.length === officialFinalState.moveHistory.length);
      if (onlineReplayCursor < 0) onlineReplayCursor = replayStates.length - 1;
      
      document.querySelector('.chess-clocks').hidden = false;
      
      analysisUndo = structuredClone(replayStates.slice(0, -1));
    } else {
      analysisUndo = gameHistory.getUndoStates();
      replayStates = [...structuredClone(analysisUndo), structuredClone(officialFinalState)];
    }
    analysisRedo = [];
    analysisMode = true;
    analysisVariantActive = false;
    cancelArchiveAnalysis(true);
    archiveAnalysisControls.hidden = gameResult === '*' || replayStates.length < 2;
    archiveAnalyzeBtn.hidden = importedArchive?.importFormat === 'FEN';
    archiveAnalysisStatus.textContent = importedArchive?.importFormat === 'FEN' ? 'Posição FEN: explore variantes e sugestões da engine.' : 'Clique em Analisar partida para avaliar os lances.';
    
    void updateArchiveReanalyzeVisibility();
    renderMoveHistory();
    gameGeneration++;
    chessAI.stop();
    aiBusy = false;
    stopClock();
    checkmateOverlay.hidden = true;
    showFinishedResultBtn.hidden = false;
    historyReturnMenuBtn.hidden = false;
    historyReturnMenuBtn.innerHTML = reviewingArchivedGame ?
      '<i class="fa-solid fa-arrow-left"></i> Voltar às estatísticas' :
      '<i class="fa-solid fa-arrow-left"></i> Voltar ao menu';
    moveHistoryPanel.hidden = false;
    updateUndoButton();
    scrollMoveHistoryToEnd(moveHistoryList);
    if (gameMode === 'computer' && !reviewingArchivedGame) {
      engineAssistance.configure({
        evaluation: document.getElementById('ai-show-evaluation').checked,
        assistance: aiShowAssistanceSetting,
        arrows: aiShowArrowsSetting,
        variant: chessVariant
      });
    }
  }
  
  // Sair da análise: descartar TODAS as alterações experimentais
  function exitAnalysis(showResult = true) {
    if (!analysisMode || !officialFinalState) return;
    if (importedArchive) {
      cancelDrag();
      resetPromotion();
      analysisVariantActive = false;
      
      document.querySelector('.chess-clocks').hidden = false;
      
      analysisUndo = structuredClone(replayStates.slice(0, -1));
      analysisRedo = [];
      restoreGameState(officialFinalState);
      checkmateOverlay.hidden = !showResult;
      updateFinishedOnlineActions();
      return;
    }
    cancelDrag();
    resetPromotion();
    analysisMode = false;
    cancelArchiveAnalysis(true);
    archiveAnalysisControls.hidden = true;
    analysisVariantActive = false;
    restoreGameState(officialFinalState);
    stopClock();
    officialFinalState = null;
    replayStates = [];
    onlineReplayCursor = -1;
    replayNavigating = false;
    updateFinishedOnlineActions();
    checkmateOverlay.hidden = !showResult;
    showFinishedResultBtn.hidden = true;
    historyReturnMenuBtn.hidden = true;
    updateUndoButton();
  }
  
  historyReturnMenuBtn.addEventListener('click', () => {
    if (!analysisMode || !gameOver) return;
    
    const fromStatistics = reviewingArchivedGame;
    
    if (importedArchive) {
      returnToMainMenu();
      return;
    }
    
    exitAnalysis(false);
    returnToMainMenu();
    
    if (fromStatistics) {
      document.getElementById('open-stats-btn')?.click();
    }
  });
  
  viewFinishedHistoryBtn.addEventListener('click', enterAnalysis);
  showFinishedResultBtn.addEventListener('click', () => exitAnalysis());
  
  acceptDrawBtn.addEventListener('click', () => {
    if (gameMode === 'online') { void submitOnlineAction('accept'); return; }
    if (gameOver || isPromotionPending() || drawAgreementOverlay.hidden) return;
    
    drawAgreementOverlay.hidden = true;
    gameOver = true;
    stopClock();
    playDrawSound();
    showDrawPanel('Empate por acordo entre os jogadores!');
    updateDrawButton();
  });
  
  declineDrawBtn.addEventListener('click', () => {
    if (gameMode === 'online') { void submitOnlineAction('decline'); return; }
    drawAgreementOverlay.hidden = true;
  });
  
  resignGameBtn.addEventListener('click', () => {
    if (gameOver || isPromotionPending()) return;
    resignOverlay.hidden = false;
  });
  
  cancelResignBtn.addEventListener('click', () => {
    resignOverlay.hidden = true;
  });
  
  confirmResignBtn.addEventListener('click', () => {
    if (
      gameOver ||
      isPromotionPending() ||
      resignOverlay.hidden
    ) return;
    
    resignOverlay.hidden = true;
    
    if (gameMode === 'online') { void submitOnlineAction('resign'); return; }
    resignGame();
    
  });
  
  
  // Salva o estado atual da partida
  function saveGameState() {
    syncClock();
    return captureGameState({
      chessboard,
      chessVariant,
      chess960Position,
      currentPlayer,
      currentPlayer2,
      enPassantTarget,
      WkingMoved,
      BkingMoved,
      WKrookMoved,
      WQrookMoved,
      BKrookMoved,
      BQrookMoved,
      moveHistory: gameHistory.getMoveHistory(),
      capturedPieces: gameHistory.getCapturedPieces(),
      gameOver,
      gameResult,
      gameTermination,
      gameRound,
      initialTimeSetting,
      incrementTimeSetting,
      currentGameId,
      resultRegistered,
      halfmoveClock,
      positionHistory,
      drawOfferAvailable,
      clockState: getClockState(),
      checkmateTitle: document.getElementById('checkmate-title').textContent,
      checkmateWinnerText: checkmateWinner.textContent,
      checkmateOverlayVisible: !checkmateOverlay.hidden
    });
  }
  
  let sessionActive = false;
  let initialTimeSetting = 600000;
  let incrementTimeSetting = 0;
  let aiSkillSetting = 0;
  let aiMoveTimeSetting = 600;
  let aiHashSetting = 32;
  let aiLimitEloSetting = false;
  let aiEloSetting = 1600;
  let aiShowAssistanceSetting = false;
  let aiShowArrowsSetting = false;
  
  const gameStorage = createGameStorage({
    canPersist: () => sessionActive,
    isPromotionPending: () => isPromotionPending(),
    isGameOver: () => gameOver,
    getPayload: () => ({
      version: 1,
      chessVariant,
      chess960Position,
      mode: gameMode,
      humanColor,
      aiSkill: aiSkillSetting,
      aiMoveTime: aiMoveTimeSetting,
      aiHash: aiHashSetting,
      aiLimitElo: aiLimitEloSetting,
      aiElo: aiEloSetting,
      aiShowAssistance: aiShowAssistanceSetting,
      aiShowArrows: aiShowArrowsSetting,
      initialTime: initialTimeSetting,
      incrementTime: incrementTimeSetting,
      state: saveGameState(),
      undoStates: gameHistory.getUndoStates()
    })
  });
  
  const { readSavedGame, updateContinueButton, persistGame } = gameStorage;
  gameStorage.startAutoSave();
  
  async function continueSavedGame() {
    const saved = await readSavedGame();
    if (!saved) return;
    gameGeneration++;
    chessAI.stop();
    aiBusy = false;
    gameHistory.reset();
    gameMode = saved.mode;
    // Salvamentos antigos não incluem metadados de variante
    chessVariant = saved.chessVariant ?? saved.state.chessVariant ?? "classic";
    chess960Position = saved.chess960Position ?? saved.state.chess960Position ?? 518;
    humanColor = saved.humanColor;
    aiSkillSetting = saved.aiSkill ?? 0;
    aiMoveTimeSetting = [saved.aiMoveTime].filter(v => Number.isInteger(v) && v >= 200 && v <= 5000)[0] ?? 600;
    aiHashSetting = [16, 32, 64].includes(saved.aiHash) ? saved.aiHash : 32;
    aiLimitEloSetting = saved.aiLimitElo === true;
    aiEloSetting = Number.isInteger(saved.aiElo) && saved.aiElo >= 1320 && saved.aiElo <= 3190 ? saved.aiElo : 1600;
    aiShowAssistanceSetting = saved.aiShowAssistance === true;
    aiShowArrowsSetting = saved.aiShowArrows === true;
    initialTimeSetting = saved.initialTime ?? 600000;
    
    incrementTimeSetting =
      saved.incrementTime ??
      saved.state.clockState.incrementTime ??
      0;
    
    chessAI.setSkillLevel(aiSkillSetting);
    chessAI.setAdvancedOptions({ hash: aiHashSetting, limitStrength: aiLimitEloSetting, elo: aiEloSetting });
    chessAI.setChess960(chessVariant === 'chess960');
    
    setInitialTime(initialTimeSetting);
    setIncrementTime(incrementTimeSetting);
    gameHistory.restoreUndoStates(saved.undoStates ?? []);
    
    restoreGameState({
      ...saved.state,
      clockState: { ...saved.state.clockState, clockRunning: false }
    }, false, true);
    chessboard.classList.toggle('black-perspective', humanColor === 'black');
    sessionActive = true;
    engineAssistance.configure({ evaluation: gameMode === 'computer' && document.getElementById('ai-show-evaluation').checked, assistance: gameMode === 'computer' && aiShowAssistanceSetting, arrows: gameMode === 'computer' && aiShowArrowsSetting, variant: chessVariant });
    gameMenu.showGame();
    updateUndoButton();
    updateDrawButton();
    
  }
  
  // Atualiza os controles de desfazer e refazer
  function updateUndoButton() {
    if (gameOver && gameResult !== '*' && resultRegistered && !analysisMode) {
      pendingFinishedGameId = currentGameId;
      queueMicrotask(() => { void archivePendingFinishedGame(); });
    }
    
    resignGameBtn.disabled = gameOver;
    claimDrawBtn.disabled =
      analysisMode || gameOver || isPromotionPending();
    
    const { hasUndo, hasRedo } = getHistoryNavigationAvailability({
      analysisMode,
      onlineMatch: gameMode === 'online',
      variantActive: analysisVariantActive,
      variantCursor: analysisVariantCursor,
      variantLength: analysisVariantStates.length,
      variantStart: analysisVariantStart,
      replayStates,
      moveCount: gameHistory.getMoveHistory().length,
      analysisUndoCount: analysisUndo.length,
      analysisRedoCount: analysisRedo.length,
      canUndo: gameHistory.canUndo(),
      canRedo: gameHistory.canRedo()
    });
    
    const onlineMatch = gameMode === 'online';
    const onlinePlaying = onlineMatch && !analysisMode;
    undoMoveBtn.hidden = onlinePlaying;
    redoMoveBtn.hidden = onlinePlaying;
    undoMoveBtn.disabled = onlinePlaying || !hasUndo;
    redoMoveBtn.disabled = onlinePlaying || !hasRedo;
    
    replayStartBtn.hidden = !analysisMode;
    replayEndBtn.hidden = !analysisMode;
    
    restartMatchBtn.hidden = analysisMode || onlineMatch;
    resignGameBtn.hidden = analysisMode;
    claimDrawBtn.hidden = analysisMode;
    resignGameBtn.disabled = gameOver;
    claimDrawBtn.disabled = analysisMode || gameOver || isPromotionPending() || (onlineMatch && !!onlineOffer);
    if (onlineMatch) claimDrawBtn.title = onlineOffer ? 'Proposta de empate pendente' : 'Propor empate ao adversário';
    
    if (analysisMode && officialFinalState) {
      const currentMoveCount =
        gameHistory.getMoveHistory().length;
      
      replayStartBtn.disabled = getReplayStartTarget({
        variantActive: analysisVariantActive,
        currentMoveCount,
        initialAvailable: replayStates.some(state => state.moveHistory?.length === 0) ||
          (gameMode === 'online' && onlineInitialReplayState?.moveHistory?.length === 0)
      }).atStart;
      
      replayEndBtn.disabled = getReplayEndTarget({
        variantActive: analysisVariantActive,
        variantCursor: analysisVariantCursor,
        variantLength: analysisVariantStates.length,
        currentMoveCount,
        officialMoveCount: officialFinalState.moveHistory.length,
        officialEndAvailable: gameMode !== 'online' ||
          replayStates.some(state => state.moveHistory?.length === officialFinalState.moveHistory.length)
      }).atEnd;
    }
    
    gameControls.hidden = !onlineMatch && !analysisMode && !hasUndo && !hasRedo;
  }
  
  // Restaura uma partida a partir de um estado salvo
  function restoreGameState(state, animate = true, fromSavedGame = false) {
    const oldCount = gameHistory.getMoveHistory().length;
    const newCount = state.moveHistory?.length ?? 0;
    const before = boardEffects.snapshot();
    boardEffects.cancel();
    const adjacent = Math.abs(newCount - oldCount) === 1;
    const previous = fromSavedGame ?
      (newCount > 0 ?
        gameHistory.getUndoStates().findLast(
          item => item.moveHistory?.length === newCount - 1
        ) :
        null) :
      newCount === oldCount + 1 ? { pieces: before } :
      (newCount > 0 ? [...analysisVariantStates, ...replayStates, ...onlineReplaySnapshots,
          ...gameHistory.getUndoStates()
        ].findLast(item => item.moveHistory?.length === newCount - 1) :
        null);
    chessVariant = state.chessVariant ?? "classic";
    chess960Position = importedArchive ? importedArchive.chess960Position : state.chess960Position ?? 518;
    cancelDrag();
    selectedPiece = null;
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    
    restoreBoardPieces(chessboard, state.pieces, createPiece);
    boardEffects.highlight(previous ? getBoardDisplacements(previous.pieces, state.pieces) : []);
    if (animate && adjacent) boardEffects.animate(getBoardDisplacements(before, state.pieces));
    boardEffects.check(['white', 'black'].filter(color => isCheck(color)));
    
    currentPlayer = state.currentPlayer;
    currentPlayer2 = state.currentPlayer2;
    
    restoreClockState(
      importedArchive ?
      {
        ...state.clockState,
        remainingTime: {
          white: null,
          black: null
        },
        clockRunning: false
      } :
      analysisMode ?
      getReplayClockState(state.clockState, officialFinalState?.clockState) :
      state.clockState,
      !importedArchive && !analysisMode && !state.gameOver && gameMode !== 'online'
    );
    
    // Restaura o estado de en passant
    enPassantTarget = state.enPassantTarget ? { ...state.enPassantTarget } :
      null;
    
    // Restaura os direitos de roque
    WkingMoved = state.WkingMoved;
    BkingMoved = state.BkingMoved;
    
    WKrookMoved = state.WKrookMoved;
    WQrookMoved = state.WQrookMoved;
    
    BKrookMoved = state.BKrookMoved;
    BQrookMoved = state.BQrookMoved;
    
    gameHistory.setRecords(
      state.moveHistory,
      state.capturedPieces
    );
    
    gameOver = analysisMode ? true : state.gameOver;
    
    gameResult = state.gameResult ?? '*';
    gameTermination = state.gameTermination ?? (gameResult === '*' ? 'Partida em andamento' : 'Motivo não registrado');
    gameRound = state.gameRound ?? gameRound;
    if (Number.isFinite(state.initialTimeSetting)) initialTimeSetting = state.initialTimeSetting;
    if (Number.isFinite(state.incrementTimeSetting)) incrementTimeSetting = state.incrementTimeSetting;
    
    // Recuperar o identificador original da partida. Manter compatibilidade com salvamentos antigos
    currentGameId =
      state.currentGameId ??
      state.gameId ??
      crypto.randomUUID();
    
    resultRegistered =
      isGameResultRegistered(currentGameId);
    if (!analysisMode && gameOver && gameResult !== '*' && resultRegistered) {
      pendingFinishedGameId = currentGameId;
      queueMicrotask(() => { void archivePendingFinishedGame(); });
    }
    
    halfmoveClock = state.halfmoveClock;
    
    positionHistory = Array.isArray(state.positionHistory) ? [...state.positionHistory] : [getPositionKey()];
    drawOfferAvailable = state.drawOfferAvailable ?? false;
    
    resetPromotion();
    pendingPromotionNotation = null;
    pendingPromotionSAN = null;
    drawAgreementOverlay.hidden = true;
    resignOverlay.hidden = true;
    
    document.getElementById('checkmate-title').textContent =
      state.checkmateTitle;
    
    checkmateWinner.textContent =
      state.checkmateWinnerText;
    
    if (state.gameOver) {
      updateOnlineWinnerText();
    }
    
    checkmateOverlay.hidden = analysisMode ? true : !state.checkmateOverlayVisible;
    showFinishedResultBtn.hidden = analysisMode ? false :
      (!state.gameOver || state.checkmateOverlayVisible);
    renderMoveHistory();
    renderCapturedPieces();
    updatePanelsVisibility();
    updateUndoButton();
    updateDrawButton();
  }
  
  // Reproduz o som correspondente ao lance exibido no histórico
  function playHistoryMoveSound(move) {
    if (!move) return;
    
    const isFinalCheckmate =
      analysisMode &&
      officialFinalState &&
      officialFinalState.checkmateTitle === 'XEQUE-MATE!' &&
      gameHistory.getMoveHistory().length === officialFinalState.moveHistory.length &&
      move === officialFinalState.moveHistory.at(-1)?.san;
    
    playReplaySound(getReplaySoundType(move, { isFinalCheckmate }));
  }
  
  // Reproduz o som adequado ao desfazer um lance
  function playUndoMoveSound(move) {
    playReplaySound(getReplaySoundType(move, { undo: true }));
  }
  
  const playReplaySound = createReplaySoundPlayer({
    playCheckmateSound,
    playCheckSound,
    playPromotionSound,
    playCastlingSound,
    playCaptureSound,
    playMoveSound
  });
  
  // Desfaz o último lance ou retrocede na análise
  function undoMove() {
    if (gameMode === 'online' && !analysisMode) return;
    if (analysisMode) {
      if (analysisVariantActive) {
        if (analysisVariantCursor > 1) {
          analysisVariantCursor--;
          restoreGameState(structuredClone(analysisVariantStates[analysisVariantCursor]));
          stopClock();
          playUndoMoveSound(analysisVariantStates[analysisVariantCursor + 1].moveHistory?.at(-1));
          updateUndoButton();
        } else {
          jumpToHistoryMove(analysisVariantStart - 1);
        }
        return;
      }
      
      const currentCount = gameHistory.getMoveHistory().length;
      const previousIndex = findReplayStateIndex(replayStates, currentCount - 1);
      if (previousIndex !== -1) {
        jumpToHistoryMove(currentCount - 2);
        return;
      }
      if (gameMode === 'online') return;
      if (!analysisUndo.length || isPromotionPending()) return;
      
      const currentState = saveGameState();
      const move = currentState.moveHistory?.at(-1);
      
      analysisRedo.push(currentState);
      restoreGameState(analysisUndo.pop());
      stopClock();
      
      playUndoMoveSound(move);
      return;
    }
    
    if (gameOver || !gameHistory.canUndo() || isPromotionPending()) return;
    
    premove.clear();
    invalidatePendingComputerTurn();
    
    syncClock();
    
    const currentState = saveGameState();
    const move = currentState.moveHistory?.at(-1);
    const previousState = gameHistory.undo(currentState);
    
    if (!previousState) return;
    
    restoreGameState(previousState);
    
    stopClock();
    
    persistGame();
    
    playUndoMoveSound(move);
    
    scheduleComputerTurn();
    
  }
  
  // Refaz o lance desfeito ou avança na análise
  function redoMove() {
    if (gameMode === 'online' && !analysisMode) return;
    if (analysisMode) {
      if (analysisVariantActive) {
        if (analysisVariantCursor < analysisVariantStates.length - 1) {
          analysisVariantCursor++;
          restoreGameState(structuredClone(analysisVariantStates[analysisVariantCursor]));
          stopClock();
          playHistoryMoveSound(gameHistory.getMoveHistory().at(-1));
          updateUndoButton();
        }
        return;
      }
      
      const currentCount = gameHistory.getMoveHistory().length;
      const nextIndex = findReplayStateIndex(replayStates, currentCount + 1);
      if (nextIndex !== -1) {
        jumpToHistoryMove(currentCount);
        return;
      }
      if (gameMode === 'online') return;
      if (!analysisRedo.length || isPromotionPending()) return;
      
      analysisUndo.push(saveGameState());
      restoreGameState(analysisRedo.pop());
      stopClock();
      
      const move = gameHistory.getMoveHistory().at(-1);
      playHistoryMoveSound(move);
      return;
    }
    
    if (gameOver || !gameHistory.canRedo() || isPromotionPending()) {
      return;
    }
    
    premove.clear();
    invalidatePendingComputerTurn();
    syncClock();
    
    const currentState = saveGameState();
    const nextState = gameHistory.redo(currentState);
    
    if (!nextState) return;
    
    restoreGameState(nextState);
    
    if (gameOver && gameResult !== '*' && resultRegistered) {
      pendingFinishedGameId = currentGameId;
      archivePendingFinishedGame();
    }
    
    if (currentState.clockState.clockRunning && !gameOver) {
      startClock();
    }
    
    persistGame();
    
    const move = gameHistory.getMoveHistory().at(-1);
    playHistoryMoveSound(move);
    
  }
  
  enableHoldToRepeat(undoMoveBtn, undoMove);
  enableHoldToRepeat(redoMoveBtn, redoMove);
  
  updateUndoButton();
  updateDrawButton();
  
  // Chess960: destaca a torre do roque, não o destino final do rei
  function showChess960CastleDestinations() {
    if (
      chessVariant !== 'chess960' ||
      !selectedPiece?.dataset.type?.startsWith('King-')
    ) return;
    
    const king = selectedPiece;
    const row = Number(king.dataset.row);
    
    for (const col of [2, 6]) {
      const plan = chess960CastlePlan(king, row, col);
      if (!plan?.rook) continue;
      
      // O roque usa um contorno próprio, sem o círculo de movimento normal
      plan.rook.parentElement?.classList.add('chess960-castle-rook');
    }
  }
  // Chess960: executa o roque ao clicar na torre original enquanto o rei correspondente estiver selecionado
  chessboard.addEventListener('click', event => {
    if (
      chessVariant !== 'chess960' ||
      !selectedPiece?.dataset.type?.startsWith('King-') ||
      (gameOver && !analysisMode) ||
      isOnlineSyncBlocked() ||
      isPromotionPending() ||
      (!analysisMode && !isOnlineTurn()) ||
      (!analysisMode &&
        gameMode === 'computer' &&
        currentPlayer === computerColor())
    ) return;
    
    const cell = event.target.closest(
      '#chessboard > [data-row][data-col]'
    );
    
    if (!cell?.classList.contains('chess960-castle-rook')) {
      return;
    }
    
    const rook = cell.querySelector(':scope > .chess-piece');
    if (!rook) return;
    
    const king = selectedPiece;
    const row = Number(king.dataset.row);
    
    const side = rook.dataset.type?.startsWith('Rook-K-') ?
      'king' :
      rook.dataset.type?.startsWith('Rook-Q-') ?
      'queen' :
      null;
    
    if (!side) return;
    
    const targetCol = side === 'king' ? 6 : 2;
    const plan = chess960CastlePlan(king, row, targetCol);
    
    // Somente a torre original do plano legal pode executar o roque
    if (!plan || plan.rook !== rook) return;
    
    const destination = chessboard.querySelector(
      `:scope > [data-row="${row}"][data-col="${targetCol}"]`
    );
    
    if (!destination) return;
    
    event.preventDefault();
    event.stopImmediatePropagation();
    
    handleSquareClick({
      currentTarget: destination,
      explicitCastle: true
    });
  }, true);
  
  // Trata a seleção de uma peça pelo jogador
  // Primeiro contato: solicita início único ao servidor, sem iniciar localmente.
  function requestOnlineClockStart() {
    if (gameMode !== 'online' || analysisMode || onlineSide !== 'white' || gameOver || onlineLeaving || onlineMatchInvalidated || onlinePly > 0 || confirmedOnlineClock?.turnStartedAt > 0) return;
    pendingOnlineClockContact = true;
    if (onlinePly === 0 && confirmedOnlineClock?.turnStartedAt === 0 && !onlinePublication.current() && !onlineActionBusy) void submitOnlineAction('start-clock');
  }
  chessboard.addEventListener('pointerdown', event => {
    if (event.isTrusted && event.button === 0 && event.target.closest('.chess-piece.white')) requestOnlineClockStart();
  }, true);

  function handlePieceClick(event) {
    if ((!analysisMode && gameMode === 'online' && onlinePublication.current()) || (gameOver && !analysisMode) || isOnlineSyncBlocked() || isPromotionPending() || (!analysisMode && !isOnlineTurn()) || (!analysisMode && gameMode === 'computer' && currentPlayer === computerColor())) return;
    const clickedPiece = event.currentTarget;
    
    // Evita propagar clique no rei à casa de roque quando ele já está em c/g
    if (chessVariant === 'chess960' && clickedPiece.dataset.type.startsWith('King-')) {
      event.stopPropagation?.();
    }
    const clickedRow = parseInt(clickedPiece.dataset.row);
    const clickedCol = parseInt(clickedPiece.dataset.col);
    const pieceType = clickedPiece.dataset.type;
    const pieceColor = clickedPiece.classList.contains('black') ? 'black' : 'white';
    
    if (pieceColor !== currentPlayer) {
      return;
    }
    
    if (event.isTrusted) requestOnlineClockStart();
    // Chess960: clicar na torre original com o rei selecionado executa o roque legal
    if (chessVariant === 'chess960' && selectedPiece &&
      selectedPiece.dataset.type.startsWith('King-')) {
      const king = selectedPiece;
      const side = clickedPiece === king ? null :
        (pieceType.startsWith('Rook-K-') ? 'king' :
          pieceType.startsWith('Rook-Q-') ? 'queen' : null);
      if (side) {
        const targetCol = side === 'king' ? 6 : 2;
        const plan = chess960CastlePlan(king, clickedRow, targetCol);
        if (plan && clickedPiece === plan.rook) {
          event.stopPropagation?.();
          const target = chessboard.querySelector(
            `:scope > [data-row="${clickedRow}"][data-col="${targetCol}"]`
          );
          if (target) handleSquareClick({ currentTarget: target, explicitCastle: true });
          return;
        }
      }
    }
    
    if (
      gameMode !== 'online' &&
      !isClockRunning() &&
      gameHistory.getMoveHistory().length === 0 &&
      !gameOver && !analysisMode &&
      !isTimeExpired()
    ) {
      startClock();
    }
    
    if (selectedPiece === clickedPiece) {
      selectedPiece.classList.remove('selected');
      selectedPiece = null;
      clearHighlightedSquares();
      clearHighlightedSquaresCapture()
    } else {
      if (selectedPiece) {
        const selectedPieceColor = selectedPiece.classList.contains('black') ? 'black' : 'white';
        
        if (pieceColor === selectedPieceColor) {
          selectedPiece.classList.remove('selected');
          selectedPiece = clickedPiece;
          clickedPiece.classList.add('selected');
          clearHighlightedSquares();
          clearHighlightedSquaresCapture()
          calculateValidMoves(pieceType, pieceColor, clickedRow, clickedCol);
          showChess960CastleDestinations();
          return;
        }
        
        selectedPiece.classList.remove('selected');
        clearHighlightedSquares();
        clearHighlightedSquaresCapture()
      }
      
      clickedPiece.classList.add('selected');
      selectedPiece = clickedPiece;
      calculateValidMoves(pieceType, pieceColor, clickedRow, clickedCol);
      showChess960CastleDestinations();
    }
  }
  
  const createSANBase = createSANFormatter({
    getChessCoordinates,
    canMovePiece: (...args) => canMovePiece(...args),
    getPieces: () => [...document.querySelectorAll('#chessboard .chess-piece')]
  });
  
  // Trata a seleção de uma casa do tabuleiro
  function handleSquareClick(event) {
    if (!analysisMode && gameMode === 'online' && (!confirmedOnlineClock || confirmedOnlineClock.ply !== onlinePly || confirmedOnlineClock.turnStartedAt <= 0)) return;
    if (!analysisMode && gameMode === 'online' && onlinePublication.current()) return;
    if ((gameOver && !analysisMode) || isOnlineSyncBlocked() || isPromotionPending() || (!analysisMode && !isOnlineTurn()) || (!analysisMode && gameMode === 'computer' && currentPlayer === computerColor() && !aiBusy)) return;
    
    const clickedSquare = event.currentTarget;
    const clickedRow = parseInt(clickedSquare.dataset.row);
    const clickedCol = parseInt(clickedSquare.dataset.col);
    
    if (!selectedPiece) return;
    
    const pieceColor = selectedPiece.classList.contains('black') ?
      'black' :
      'white';
    
    const movingPieceType = selectedPiece.dataset.type;
    const originCol = Number(selectedPiece.dataset.col);
    
    const destinationPiece = document.querySelector(
      `[data-row="${clickedRow}"][data-col="${clickedCol}"] > .chess-piece`
    );
    
    const isEnPassantCapture =
      movingPieceType === 'Pawn' &&
      enPassantTarget !== null &&
      clickedRow === enPassantTarget.row &&
      clickedCol === enPassantTarget.col &&
      Math.abs(clickedCol - originCol) === 1 &&
      !destinationPiece;
    
    if (pieceColor !== currentPlayer) return;
    
    const chess960Plan = event.explicitCastle === true ?
      chess960CastlePlan(selectedPiece, clickedRow, clickedCol) :
      null;
    if (!canMovePiece(selectedPiece, clickedRow, clickedCol, Boolean(chess960Plan))) {
      boardEffects.flashInvalidKingMove(selectedPiece, () => ['white', 'black'].filter(color => isCheck(color)));
      boardEffects.flashInvalidSquare(clickedSquare);
      playilegalSound();
      return;
    }
    
    if (!analysisMode) syncClock();
    
    if (!analysisMode && (gameOver || isTimeExpired())) return;
    
    const previousGameState = saveGameState();
    const visualBefore = boardEffects.snapshot();
    const visualOrigin = { row: Number(selectedPiece.dataset.row), col: originCol };
    
    const sanBase = createSANBase(
      selectedPiece,
      clickedRow,
      clickedCol,
      (!chess960Plan && Boolean(destinationPiece)) || isEnPassantCapture
    );
    
    const publication = !analysisMode && gameMode === 'online' ? beginOnlinePublication() : null;
    if (!analysisMode && gameMode === 'online' && !publication) return;
    let moveSuccessful = true;
    
    if (chess960Plan) {
      moveSuccessful = executeChess960Castle(chess960Plan);
    } else if (chessVariant !== 'chess960' && isShortCastleMove(selectedPiece, clickedRow, clickedCol)) {
      moveSuccessful = performShortCastle(
        selectedPiece,
        pieceColor
      ) === true;
      
    } else if (chessVariant !== 'chess960' && isLongCastleMove(selectedPiece, clickedRow, clickedCol)) {
      moveSuccessful = performLongCastle(
        selectedPiece,
        pieceColor
      ) === true;
      
    } else {
      moveSuccessful = movePiece(
        selectedPiece,
        clickedRow,
        clickedCol
      ) === true;
    }
    
    if (!moveSuccessful) {
      if (publication) finishOnlinePublication(publication);
      boardEffects.flashInvalidKingMove(selectedPiece, () => ['white', 'black'].filter(color => isCheck(color)));
      boardEffects.flashInvalidSquare(clickedSquare);
      playilegalSound();
      return;
    }
    
    const visualMoves = getBoardDisplacements(visualBefore, boardEffects.snapshot());
    boardEffects.highlight(visualMoves);
    boardEffects.animate(visualMoves, event.dragged ? visualOrigin : null);
    boardEffects.check(['white', 'black'].filter(color => isCheck(color)));
    
    if (analysisMode) {
      if (!analysisVariantActive) {
        clearVariantFeedback();
        analysisVariantStart = previousGameState.moveHistory.length;
        analysisVariantStates = [structuredClone(previousGameState)];
        analysisVariantCursor = 0;
      } else {
        
        analysisVariantStates.length = analysisVariantCursor + 1;
        for (const state of variantFeedback.keys())
          if (!analysisVariantStates.includes(state)) variantFeedback.delete(state);
      }
      analysisVariantActive = true;
      
      if (isPromotionPending()) {
        pendingPromotionNotation = sanBase;
        pendingPromotionSAN = sanBase;
        return;
      }
      const opponent = oppositeColor(pieceColor);
      const suffix = isCheckmate(opponent) ? '#' : (isCheck(opponent) ? '+' : '');
      registerMove(pieceColor, sanBase + suffix, sanBase + suffix);
      selectedPiece.classList.remove('selected');
      selectedPiece = null;
      clearHighlightedSquares();
      clearHighlightedSquaresCapture();
      currentPlayer = opponent;
      stopClock();
      finishVariantMove();
      updateUndoButton();
      return;
    }
    
    gameHistory.saveUndoState(previousGameState);
    updateUndoButton();
    
    const isPawnMove = movingPieceType === 'Pawn';
    const isCaptureMove = (!chess960Plan && Boolean(destinationPiece)) || isEnPassantCapture;
    
    if (isPawnMove || isCaptureMove) {
      halfmoveClock = 0;
    } else {
      halfmoveClock++;
    }
    
    updateDrawButton();
    
    const pieceLetters = {
      Pawn: '',
      Knight: 'C',
      Bishop: 'B',
      Rook: 'T',
      Queen: 'D',
      King: 'R'
    };
    
    const pieceName = movingPieceType.split('-')[0];
    const pieceLetter = pieceLetters[pieceName];
    
    const destination = getChessCoordinates(
      clickedRow,
      clickedCol
    );
    
    let notation;
    
    if (
      pieceName === 'King' &&
      (chess960Plan || Math.abs(clickedCol - originCol) === 2)
    ) {
      notation = chess960Plan ? (chess960Plan.side === 'king' ? 'O-O' : 'O-O-O') : (clickedCol > originCol ? 'O-O' : 'O-O-O');
      
    } else if (pieceName === 'Pawn' && isCaptureMove) {
      const originFile = 'abcdefgh' [originCol];
      
      notation = `${originFile}x${destination}`;
      
    } else {
      notation = `${pieceLetter}${isCaptureMove ? 'x' : ''}${destination}`;
    }
    
    if (!isPromotionPending()) {
      const opponentColor = pieceColor === 'white' ?
        'black' :
        'white';
      
      let suffix = '';
      
      if (isCheckmate(opponentColor)) {
        suffix = '#';
      } else if (isCheck(opponentColor)) {
        suffix = '+';
      }
      
      registerMove(
        pieceColor,
        notation + suffix,
        sanBase + suffix
      );
    }
    
    if (isPromotionPending()) {
      pendingPromotionNotation = notation;
      pendingPromotionSAN = sanBase;
      return;
    }
    
    selectedPiece.classList.remove('selected');
    selectedPiece = null;
    
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    
    completeTurn({
      currentPlayer,
      switchClock: switchOnlineMoveClock,
      isGameOver: () => gameOver,
      isTimeExpired,
      setCurrentPlayer: player => { currentPlayer = player; },
      positionHistory,
      getPositionKey,
      evaluateGameState,
      checkFivefoldRepetition,
      updateDrawButton,
      scheduleComputerTurn
    });
    void publishOnlineTurn();
    
  }
  
  // Registra uma peça capturada e atualiza os painéis
  function registerCapturedPiece(piece, capturedBy) {
    gameHistory.registerCapturedPiece(piece, capturedBy);
    
    renderCapturedPieces();
    updatePanelsVisibility();
  }
  
  // Atualiza a exibição das peças capturadas
  function renderCapturedPieces() {
    updateCapturedPiecesPanelsUI({
      capturedPieces: gameHistory.getCapturedPieces(),
      whiteCaptures,
      blackCaptures
    });
  }
  
  // Atualiza a visibilidade dos painéis de histórico e capturas
  function updatePanelsVisibility() {
    updateCapturedPiecesPanelsUI({
      moveHistory: gameHistory.getMoveHistory(),
      capturedPieces: gameHistory.getCapturedPieces(),
      moveHistoryPanel,
      capturedPiecesPanel: null
    });
  }
  
  // Verifica segurança do rei para destaques e validação
  function isMoveKingSafe(piece, row, col) {
    return moveKingSafeRule(piece, row, col, enPassantTarget);
  }
  
  const canMovePiece = createGameMoveValidator({
    getChessVariant: () => chessVariant,
    getChess960CastlePlan: chess960CastlePlan,
    isShortCastleValid,
    isLongCastleValid,
    validatePieceMove,
    isMoveKingSafe,
    getEnPassantTarget: () => enPassantTarget
  });
  
  // Verifica se o jogador possui algum lance legal
  function hasLegalMoves(color) {
    return legalMovesRule(color, canMovePiece);
  }
  
  // Verifica se o jogador está em xeque-mate
  function isCheckmate(color) {
    return checkmateRule(color, hasLegalMoves);
  }
  
  // Verifica se o jogador está em afogamento
  function isStalemate(color) {
    return stalemateRule(color, hasLegalMoves);
  }
  
  // Move a peça e aplica os efeitos do lance
  function movePiece(piece, newRow, newCol, silent = false) {
    const currentRow = parseInt(piece.dataset.row);
    const currentCol = parseInt(piece.dataset.col);
    const color = piece.classList.contains('white') ? 'white' : 'black';
    
    const currentSquare = document.querySelector(
      `[data-row="${currentRow}"][data-col="${currentCol}"]`
    );
    
    const newSquare = document.querySelector(
      `[data-row="${newRow}"][data-col="${newCol}"]`
    );
    
    const isPieceInOriginalPosition = currentSquare.contains(piece);
    let capturedPiece = null;
    
    if (!canMovePiece(piece, newRow, newCol)) {
      return false;
    }
    
    const previousEnPassantTarget = enPassantTarget;
    
    const isEnPassantMove =
      piece.dataset.type === 'Pawn' &&
      previousEnPassantTarget !== null &&
      newRow === previousEnPassantTarget.row &&
      newCol === previousEnPassantTarget.col &&
      Math.abs(newCol - currentCol) === 1 &&
      !isOccupiedSquare(newRow, newCol);
    
    const isPawnDoubleMove =
      piece.dataset.type === 'Pawn' &&
      Math.abs(newRow - currentRow) === 2 &&
      currentCol === newCol;
    
    // A oportunidade anterior de en passant expira após este lance
    enPassantTarget = null;
    
    if (isPieceInOriginalPosition) {
      
      capturedPiece = newSquare.querySelector(':scope > .chess-piece');
      
      // Executa a captura por en passant
      if (isEnPassantMove) {
        const capturedPawnSquare = document.querySelector(
          `[data-row="${previousEnPassantTarget.pawnRow}"][data-col="${previousEnPassantTarget.pawnCol}"]`
        );
        
        capturedPiece = capturedPawnSquare?.querySelector(':scope > .chess-piece') ?? null;
        
      }
      
      
      newSquare.appendChild(piece);
      piece.dataset.row = newRow;
      piece.dataset.col = newCol;
      
      
      // Cria a oportunidade de en passant após um avanço duplo
      if (isPawnDoubleMove) {
        const forwardDirection = piece.classList.contains('white') ?
          -1 :
          1;
        
        enPassantTarget = {
          row: currentRow + forwardDirection,
          col: currentCol,
          pawnRow: newRow,
          pawnCol: newCol
        };
      }
      
    }
    
    // Atualiza os direitos de roque após mover rei ou torre
    if (piece.dataset.type === 'King-W' && piece.classList.contains('white')) {
      WkingMoved = true;
    }
    
    if (piece.dataset.type === 'King-B' && piece.classList.contains('black')) {
      BkingMoved = true;
    }
    
    if (piece.dataset.type === 'Rook-Q-W' && piece.classList.contains('white')) {
      WQrookMoved = true;
    }
    
    if (piece.dataset.type === 'Rook-K-W' && piece.classList.contains('white')) {
      WKrookMoved = true;
    }
    
    if (piece.dataset.type === 'Rook-Q-B' && piece.classList.contains('black')) {
      BQrookMoved = true;
    }
    
    if (piece.dataset.type === 'Rook-K-B' && piece.classList.contains('black')) {
      BKrookMoved = true;
    }
    
    if (capturedPiece) {
      const capturedRow = Number(capturedPiece.dataset.row);
      
      // Revoga roque da torre original capturada, em qualquer coluna do Chess960
      const lostRight = capturedOriginalRookRight(capturedPiece, capturedRow, chessVariant);
      if (lostRight === 'WKrookMoved') WKrookMoved = true;
      if (lostRight === 'WQrookMoved') WQrookMoved = true;
      if (lostRight === 'BKrookMoved') BKrookMoved = true;
      if (lostRight === 'BQrookMoved') BQrookMoved = true;
      
      registerCapturedPiece(capturedPiece, color);
      capturedPiece.remove();
    }
    
    if (
      piece.dataset.type === 'Pawn' &&
      isPromotionRow(newRow, piece.classList)
    ) {
      if (capturedPiece) {
        playCaptureSound();
      } else {
        playMoveSound();
      }
      
      showPromotionPanel(piece, newRow, newCol);
      return true;
    }
    
    const opponentColor = color === 'white' ?
      'black' :
      'white';
    
    if (!silent) {
      if (isCheck(opponentColor)) {
        playCheckSound();
      } else if (capturedPiece) {
        playCaptureSound();
      } else {
        playMoveSound();
      }
    }
    
    return true;
  }
  
  function restartGame(returnToMenu = true) {
    closeLiveHistoryPreview();
    if (returnToMenu && gameMode === 'online') return;
    void archivePendingFinishedGame();
    cancelArchiveAnalysis(true);
    archiveAnalysisControls.hidden = true;
    const wasArchivedReview = reviewingArchivedGame;
    reviewingArchivedGame = false;
    importedArchive = null;
    document.querySelector('.chess-clocks').hidden = false;
    chessVariant = "classic";
    chess960Position = 518;
    analysisMode = false;
    officialFinalState = null;
    analysisUndo = [];
    analysisRedo = [];
    clearTimeout(computerTurnTimer);
    computerTurnTimer = null;
    
    gameGeneration++;
    chessAI.stop();
    engineAssistance.reset();
    if (returnToMenu) engineAssistance.configure({ evaluation: false, assistance: false });
    aiBusy = false;
    cancelDrag();
    selectedPiece = null;
    pendingPromotionNotation = null;
    pendingPromotionSAN = null;
    drawOfferAvailable = false;
    drawAgreementOverlay.hidden = true;
    resignOverlay.hidden = true;
    clearHighlightedSquares();
    clearHighlightedSquaresCapture();
    gameHistory.reset();
    boardEffects.cancel();
    boardEffects.highlight();
    boardEffects.check();
    renderMoveHistory();
    renderCapturedPieces();
    updatePanelsVisibility();
    halfmoveClock = 0;
    updateUndoButton();
    updateDrawButton();
    
    currentPlayer = 'white';
    currentPlayer2 = 'black';
    resetClocks();
    
    // Restaurar o En Passant
    enPassantTarget = null;
    
    // Restaurar os direitos de roque
    WkingMoved = false;
    BkingMoved = false;
    WKrookMoved = false;
    WQrookMoved = false;
    BKrookMoved = false;
    BQrookMoved = false;
    
    gameOver = false;
    gameResult = '*';
    gameTermination = 'Partida em andamento';
    resultRegistered = false;
    currentGameId = crypto.randomUUID();
    
    resetPromotion();
    
    checkmateOverlay.hidden = true;
    showFinishedResultBtn.hidden = true;
    historyReturnMenuBtn.hidden = true;
    
    chessboard.innerHTML = '';
    
    createBoard({ variant: chessVariant, chess960Position });
    positionHistory = [getPositionKey()];
    
    updateUndoButton();
    updateDrawButton();
    
    chessboard.classList.remove('black-perspective');
    
    if (returnToMenu) {
      sessionActive = false;
      if (!wasArchivedReview) gameStorage.clearSavedGame();
      updateContinueButton();
      gameMenu.showMenu();
    }
    
  }
  
  // Registra o lance no histórico e atualiza a interface
  function registerMove(color, notation, san = null) {
    gameHistory.registerMove(color, notation, san);
    boardEffects.check([oppositeColor(color)].filter(color => isCheck(color)));
    
    if (!analysisMode && liveHistoryCursor !== null) closeLiveHistoryPreview();
    
    renderMoveHistory();
    updatePanelsVisibility();
  }
  
  // Navega até o lance selecionado no histórico da partida
  function jumpToHistoryMove(moveIndex, animate = true) {
    if (!analysisMode || !officialFinalState) return;
    if (isPromotionPending()) return;
    
    const targetCount = moveIndex + 1;
    const finalCount = officialFinalState.moveHistory.length;
    
    if (targetCount < 0 || targetCount > finalCount) return;
    
    const targetIndex = findReplayStateIndex(replayStates, targetCount);
    
    if (targetIndex === -1) {
      console.warn('Posição não encontrada no histórico:', targetCount);
      return;
    }
    
    const navigation = prepareReplayNavigation(replayStates, targetIndex);
    const targetState = navigation.targetState;
    if (gameMode === "online") onlineReplayCursor = targetIndex;
    clearVariantFeedback();
    analysisVariantActive = false;
    analysisVariantStart = -1;
    analysisUndo = navigation.undoStates;
    analysisRedo = navigation.redoStates;
    
    replayNavigating = true;
    
    restoreGameState(targetState, animate);
    stopClock();
    
    replayNavigating = false;
    
    const move = officialFinalState.moveHistory[moveIndex];
    if (move) playHistoryMoveSound(move);
    updateUndoButton();
    
    if (!historyScrollGesture) requestAnimationFrame(() => {
      const selectedMove = moveHistoryList.querySelector(
        `.history-move[data-move-index="${moveIndex}"]`
      );
      
      if (!selectedMove) return;
      
      const containerRect = moveHistoryList.getBoundingClientRect();
      const moveRect = selectedMove.getBoundingClientRect();
      
      const targetScroll =
        moveHistoryList.scrollLeft +
        (moveRect.left + moveRect.width / 2) -
        (containerRect.left + containerRect.width / 2);
      
      moveHistoryList.scrollTo({
        left: Math.max(0, targetScroll),
        behavior: 'instant'
      });
    });
    
  }
  
  // Retorna ao início da partida no modo de replay
  function jumpToReplayStart() {
    if (!analysisMode || !officialFinalState) return;
    
    const target = getReplayStartTarget({
      variantActive: analysisVariantActive,
      currentMoveCount: gameHistory.getMoveHistory().length,
      initialAvailable: replayStates.some(state => state.moveHistory?.length === 0) ||
        (gameMode === 'online' && onlineInitialReplayState?.moveHistory?.length === 0)
    });
    if (target.atStart) return;
    
    if (target.available) {
      if (gameMode === 'online' && onlineInitialReplayState?.moveHistory?.length === 0 &&
        findReplayStateIndex(replayStates, 0) === -1) {
        replayStates.unshift(structuredClone(onlineInitialReplayState));
      }
      jumpToHistoryMove(-1, false);
      playMoveSound();
    }
  }
  
  // Avança diretamente até o final do histórico da partida no modo de replay
  function jumpToReplayEnd() {
    if (!analysisMode || !officialFinalState) return;
    
    const target = getReplayEndTarget({
      variantActive: analysisVariantActive,
      variantCursor: analysisVariantCursor,
      variantLength: analysisVariantStates.length,
      currentMoveCount: gameHistory.getMoveHistory().length,
      officialMoveCount: officialFinalState.moveHistory.length,
      officialEndAvailable: true
    });
    if (target.atEnd) {
      scrollMoveHistoryToEnd(moveHistoryList);
      return;
    }
    
    if (analysisVariantActive) {
      const lastIndex = target.index;
      analysisVariantCursor = lastIndex;
      restoreGameState(structuredClone(analysisVariantStates[lastIndex]), false);
      stopClock();
      playHistoryMoveSound(gameHistory.getMoveHistory().at(-1));
      updateUndoButton();
      scrollMoveHistoryToEnd(moveHistoryList);
      return;
    }
    
    const lastMoveIndex = target.index;
    
    jumpToHistoryMove(lastMoveIndex, false);
    scrollMoveHistoryToEnd(moveHistoryList);
  }
  
  replayStartBtn.addEventListener('click', jumpToReplayStart);
  replayEndBtn.addEventListener('click', jumpToReplayEnd);
  
  let historyScrollFrame = null;
  let historyScrollGesture = false;
  let historyScrollEndTimer = null;
  let historyTouchStartX = null;
  
  moveHistoryList.addEventListener('touchstart', event => {
    historyScrollGesture = false;
    historyTouchStartX = event.touches[0]?.clientX ?? null;
    clearTimeout(historyScrollEndTimer);
  }, { passive: true });
  
  moveHistoryList.addEventListener('touchmove', event => {
    if (!analysisMode || historyTouchStartX === null) return;
    const x = event.touches[0]?.clientX;
    if (x !== undefined && Math.abs(x - historyTouchStartX) > 12) {
      historyScrollGesture = true;
    }
  }, { passive: true });
  
  moveHistoryList.addEventListener('touchend', () => {
    historyTouchStartX = null;
    historyScrollEndTimer = setTimeout(() => {
      historyScrollGesture = false;
    }, 250);
  }, { passive: true });
  
  moveHistoryList.addEventListener('touchcancel', () => {
    historyTouchStartX = null;
  }, { passive: true });
  
  let historyMouseStartX = null;
  
  moveHistoryList.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    historyMouseStartX = event.clientX;
  });
  
  moveHistoryList.addEventListener('pointermove', event => {
    if (historyMouseStartX === null || !analysisMode) return;
    if (Math.abs(event.clientX - historyMouseStartX) > 8) {
      historyScrollGesture = true;
    }
  });
  
  window.addEventListener('pointerup', () => {
    historyMouseStartX = null;
  });
  
  function syncReplayWithHistoryScroll() {
    historyScrollFrame = null;
    
    if (
      !analysisMode ||
      replayNavigating ||
      !historyScrollGesture ||
      isPromotionPending()
    ) return;
    
    const { moves, nearestIndex } = getNearestHistoryMove(moveHistoryList);
    
    if (nearestIndex < 0 || !Number.isInteger(nearestIndex)) return;
    syncMoveDetails(nearestIndex);
    for (const move of moves) {
      move.classList.toggle(
        'history-active',
        Number(move.dataset.moveIndex) === nearestIndex
      );
    }
    
    if (gameHistory.getMoveHistory().length - 1 === nearestIndex) return;
    
    if (analysisVariantActive && nearestIndex >= analysisVariantStart) {
      const variantIndex = nearestIndex - analysisVariantStart + 1;
      const targetState = analysisVariantStates[variantIndex];
      
      if (!targetState) return;
      
      analysisVariantCursor = variantIndex;
      
      replayNavigating = true;
      restoreGameState(structuredClone(targetState), false);
      stopClock();
      replayNavigating = false;
      
      playHistoryMoveSound(targetState.moveHistory.at(-1));
      updateUndoButton();
      return;
    }
    
    jumpToHistoryMove(nearestIndex);
    
  }
  
  moveHistoryList.addEventListener('scroll', () => {
    if (!analysisMode || replayNavigating || !historyScrollGesture) return;
    
    clearTimeout(historyScrollEndTimer);
    historyScrollEndTimer = setTimeout(() => {
      historyScrollGesture = false;
    }, 250);
    
    if (historyScrollFrame !== null) {
      cancelAnimationFrame(historyScrollFrame);
    }
    
    historyScrollFrame = requestAnimationFrame(
      syncReplayWithHistoryScroll
    );
  }, { passive: true });
  
  moveHistoryList.addEventListener('scrollend', () => {
    historyScrollGesture = false;
  });
  
  // Atualiza a lista visual dos lances da partida
  function renderMoveHistory() {
    const moveHistory = (analysisMode && officialFinalState && !analysisVariantActive ?
      officialFinalState.moveHistory :
      gameHistory.getMoveHistory()) ?? [];
    
    moveHistoryList.classList.toggle('history-swipe-enabled', analysisMode || gameOver);
    renderMoveHistoryUI({
      moveHistoryList,
      moveHistory,
      currentMoveCount: liveHistoryCursor ?? gameHistory.getMoveHistory().length,
      initialMoveNumber: Number(importedArchive?.initialFEN?.split(/\s+/)[5]) || 1,
      startsBlack: importedArchive?.initialFEN?.split(/\s+/)[1] === 'b',
      analysisMode: analysisMode || liveHistoryCursor !== null,
      analysisVariantActive,
      analysisVariantStart,
      onMoveClick(moveIndex) {
        syncMoveDetails(moveIndex);
        
        
        if (!analysisMode) {
          if (!gameOver) {
            jumpToLiveHistoryMove(moveIndex);
            return;
          }
          
          closeLiveHistoryPreview();
          enterAnalysis();
          
          if (!analysisMode) return;
        }
        
        if (analysisVariantActive && moveIndex >= analysisVariantStart) {
          const variantIndex = moveIndex - analysisVariantStart + 1;
          if (variantIndex < analysisVariantStates.length) {
            analysisVariantCursor = variantIndex;
            restoreGameState(structuredClone(analysisVariantStates[variantIndex]));
            stopClock();
            playHistoryMoveSound(gameHistory.getMoveHistory().at(-1));
            updateUndoButton();
          }
          return;
        }
        
        historyScrollGesture = false;
        
        if (historyScrollFrame !== null) {
          cancelAnimationFrame(historyScrollFrame);
        }
        
        historyScrollFrame = null;
        jumpToHistoryMove(moveIndex);
        
      }
    });
    paintArchiveFeedback();
    paintBoardMoveFeedback();
    
    if (analysisMode) {
      syncMoveDetails(gameHistory.getMoveHistory().length - 1);
    }
    if (analysisVariantActive && !historyScrollGesture) {
      const selected = moveHistoryList.querySelector('.history-active');
      if (selected) {
        const bounds = moveHistoryList.getBoundingClientRect();
        const rect = selected.getBoundingClientRect();
        if (rect.left < bounds.left) moveHistoryList.scrollLeft += rect.left - bounds.left;
        else if (rect.right > bounds.right) moveHistoryList.scrollLeft += rect.right - bounds.right;
      }
    }
  }
  
  
  document.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    
    const target = event.target;
    
    if (!(target instanceof Element)) return;
    
    const control = target.closest(
      'button, select, input, label, [role="button"]'
    );
    
    if (!control) return;
    
    if (control.closest('.engine-suggested-move')) return;
    
    if (control.closest(
        '#undo-move-btn, #redo-move-btn, ' +
        '#replay-start-btn, #replay-end-btn'
      )) {
      return;
    }
    
    if (
      control.matches(':disabled') ||
      control.getAttribute('aria-disabled') === 'true'
    ) {
      return;
    }
    
    playClickSound();
  }, true);
  
  // Revanche offline automática, preservando variante, tempo e cores
  function rematchOffline() {
    if (!['computer', 'pvp'].includes(gameMode) || !gameOver || analysisMode || reviewingArchivedGame) return;
    const previousMode = gameMode;
    const settings = {
      variant: chessVariant,
      position: chess960Position,
      side: humanColor,
      initialTime: initialTimeSetting,
      incrementTime: incrementTimeSetting
    };
    premove.clear();
    restartGame(false);
    gameRound++;
    chessVariant = settings.variant;
    chess960Position = settings.position;
    if (chessVariant === 'chess960') {
      chessboard.innerHTML = '';
      createBoard({ variant: chessVariant, chess960Position });
      positionHistory = [getPositionKey()];
    }
    gameMode = previousMode;
    humanColor = settings.side;
    chessAI.setChess960(chessVariant === 'chess960');
    setInitialTime(settings.initialTime);
    setIncrementTime(settings.incrementTime);
    chessboard.classList.toggle('black-perspective', humanColor === 'black');
    sessionActive = true;
    persistGame();
    if (gameMode === 'computer') scheduleComputerTurn();
  }
  
  restartGameBtn.addEventListener('click', () => {
    if (['computer', 'pvp'].includes(gameMode) && !reviewingArchivedGame) {
      rematchOffline();
      return;
    }
    
    if (gameMode === 'online' && !reviewingArchivedGame) {
      if (!gameOver || onlineRematchOffer) return;
      
      void submitOnlineAction('rematch');
      return;
    }
    
    returnToMainMenu();
  });
  
  setupOnlineLobby({
    onReady: ({ side, playerNames, publishState, peekRoomMatch, reconcilePublication, onlineAction: performAction, timeControl, variant, chess960Position: position, round, hasMatch }) => {
      onlineVariant = variant === 'chess960' ? 'chess960' : 'classic';
      onlineChess960Position = onlineVariant === 'chess960' &&
        Number.isInteger(position) && position >= 0 && position <= 959 ? position : 518;
      const time = Number(timeControl?.initialTime);
      const increment = Number(timeControl?.incrementTime);
      onlineTimeControl = {
        initialTime: [60000, 120000, 180000, 300000, 600000, 900000].includes(time) ? time : 600000,
        incrementTime: (time === 60000 && increment === 1000) ||
          (time === 120000 && increment === 1000) ||
          (time === 180000 && increment === 2000) ||
          (time === 300000 && increment === 5000) ||
          (time === 600000 && increment === 5000) ||
          (time === 900000 && increment === 10000) ? increment : 0
      };
      onlineAction = performAction;
      reconnectOverlay.hidden = true;
      opponentLeftOverlay.hidden = true;
      opponentExitedOverlay.hidden = true;
      invalidMatchOverlay.hidden = true;
      opponentExitDestination = 'pvp';
      opponentExitedOverlay.querySelectorAll('button').forEach(button => { button.disabled = false; });
      rematchOverlay.hidden = true;
      onlineOffer = null;
      onlineRematchOffer = null;
      onlineOutcomeApplied = false;
      onlineLeaving = false;
      onlineReturnMenuBtn.disabled = false;
      onlineReplaySnapshots = [];
      onlineSide = side;
      onlinePublish = publishState;
      onlinePeekRoom = peekRoomMatch ?? null;
      onlineReconcile = reconcilePublication ?? null;
      // Preferencialmente usa a rodada real da sala (encaminhada pelo onlineLobby.js); só cai para 0
      // se, por algum motivo, ela não vier — nunca presume que toda reconexão/entrada é sempre rodada 0.
      onlineRawRound = Number.isInteger(round) ? round : 0;
      onlinePly = -1;
      onlinePublication.reset();
      onlinePendingResult = null;
      onlinePendingOutcome = null;
      restartGame(false);
      onlinePlayerNames = playerNames;
      applyOnlineTimeControl();
      applyOnlineVariant();
      resetOnlineShadow();
      gameMode = 'online';
      engineAssistance.configure({ evaluation: false, assistance: false, variant: chessVariant });
      premove.clear();
      premoveEnabled = document.getElementById('enable-premove')?.checked === true;
      updateUndoButton();
      humanColor = side;
      chessboard.classList.toggle('black-perspective', side === 'black');
      sessionActive = false;
      gameMenu.showGame();
      onlineReplaySnapshots = [structuredClone(saveGameState())];
      onlineInitialReplayState = structuredClone(onlineReplaySnapshots[0]);
      document.getElementById('online-room-status').textContent =
        `Partida online iniciada! Você joga com as ${side === 'white' ? 'brancas' : 'pretas'}.`;
      
      if (side === 'white' && !hasMatch) void publishOnlineTurnInitial();
    },
    onState: (state, ply, timeline = [], match = null) => {
      const context = onlinePublication.current();
      
      if (context) {
        if (!context.incoming || ply >= context.incoming[1]) {
          context.incoming = [state, ply, timeline, match];
        }
        return;
      }
      
      applyIncomingOnlineState(state, ply, timeline, match);
      resolvePendingOnlineOutcomeIfReady();
    },
    onRematch: offer => {
      if (gameMode !== 'online' || onlineLeaving || onlineMatchInvalidated) return;
      const wasOffer = onlineRematchOffer;
      onlineRematchOffer = offer;
      if (!offer || offer.from === onlineSide) rematchOverlay.hidden = true;
      if (offer && gameOver && offer.from !== onlineSide &&
        (!wasOffer || wasOffer.from !== offer.from)) {
        rematchOverlay.hidden = false;
      }
      if (offer && offer.from === onlineSide) {
        restartGameBtn.disabled = true;
        restartGameBtn.title = 'Aguardando resposta do adversário';
      } else {
        restartGameBtn.disabled = false;
        restartGameBtn.title = '';
      }
    },
    onRound: (round) => {
      if (gameMode !== 'online') return;
      gameRound = round + 1;
      onlineRawRound = round;
      onlinePublication.reset();
      onlinePendingResult = null;
      onlinePendingOutcome = null;
      reconnectOverlay.hidden = true;
      opponentLeftOverlay.hidden = true;
      rematchOverlay.hidden = true;
      invalidMatchOverlay.hidden = true;
      onlineRematchOffer = null;
      onlineOffer = null;
      onlineOutcomeApplied = false;
      onlineLeaving = false;
      onlineReturnMenuBtn.disabled = false;
      onlinePly = -1;
      onlineReplaySnapshots = [];
      analysisMode = false;
      officialFinalState = null;
      restartGame(false);
      applyOnlineTimeControl();
      applyOnlineVariant();
      resetOnlineShadow();
      gameMode = 'online';
      engineAssistance.configure({ evaluation: false, assistance: false, variant: chessVariant });
      humanColor = onlineSide;
      chessboard.classList.toggle('black-perspective', onlineSide === 'black');
      updateUndoButton();
      gameMenu.showGame();
      restartGameBtn.disabled = false;
      restartGameBtn.title = '';
      // Mesma semente usada em onReady: sem isso, restoreLastConfirmedOnlineState() não teria
      // nenhuma referência confirmada para esta rodada enquanto nenhum lance fosse publicado ainda.
      onlineReplaySnapshots = [structuredClone(saveGameState())];
      onlineInitialReplayState = structuredClone(onlineReplaySnapshots[0]);
      if (onlineSide === 'white') void publishOnlineTurnInitial();
    },
    onOffer: offer => {
      if (gameMode !== 'online' || onlineOutcomeApplied || onlineMatchInvalidated) return;
      onlineOffer = offer;
      const incoming = !!offer && offer.from !== onlineSide;
      drawAgreementOverlay.hidden = !incoming;
      if (incoming) {
        document.getElementById('draw-agreement-title').textContent = 'PROPOSTA DE EMPATE!';
      }
      updateDrawButton();
      updateUndoButton();
    },
    // Se uma publicação própria ainda está pendente (onlinePublication.current()), este outcome fica
    // retido e só é processado quando o gate liberar (resolvePendingOnlineOutcomeIfReady, chamado do
    // `finally` de publishOnlineTurn) — em vez de aplicado na hora, misturado com uma consolidação de
    // resultado que este cliente ainda está tentando confirmar com o Firebase.
    onOutcome: (outcome, departureKind = 'disconnected', ply = null) => {
      if (gameMode !== 'online' || onlineLeaving || onlineOutcomeApplied || onlineMatchInvalidated || !outcome) return;
      if (onlinePublication.current()) {
        onlinePendingOutcome = { outcome, departureKind, ply };
        return;
      }
      applyOnlineOutcome(outcome, departureKind, ply);
    },
    
    onVoluntaryExit: () => {
      
      gameOver = true;
      stopClock();
      onlinePublish = null;
      onlinePeekRoom = null;
      onlineReconcile = null;
      onlineMatchGeneration++;
      onlinePublication.reset();
      onlinePendingResult = null;
      onlinePendingOutcome = null;
      onlineAction = null;
      checkmateOverlay.hidden = true;
      opponentLeftOverlay.hidden = true;
      invalidMatchOverlay.hidden = true;
      drawAgreementOverlay.hidden = true;
      resignOverlay.hidden = true;
      rematchOverlay.hidden = true;
      reconnectOverlay.hidden = true;
      opponentExitedOverlay.hidden = false;
      updateDrawButton();
      updateUndoButton();
    },
    onOpponentLeft: () => {
      
      gameOver = true;
      stopClock();
      
      onlinePublish = null;
      onlinePeekRoom = null;
      onlineReconcile = null;
      onlineMatchGeneration++;
      onlinePublication.reset();
      onlinePendingResult = null;
      onlinePendingOutcome = null;
      onlineAction = null;
      
      checkmateOverlay.hidden = true;
      invalidMatchOverlay.hidden = true;
      drawAgreementOverlay.hidden = true;
      resignOverlay.hidden = true;
      rematchOverlay.hidden = true;
      
      opponentLeftOverlay.hidden = false;
      opponentExitedOverlay.hidden = true;
      
      updateDrawButton();
      updateUndoButton();
    },
    
    onReconnectPrompt: (context) => {
      if (context) onlineAction = context.onlineAction;
      showReconnect('prompt');
    },
    onReconnectWaiting: (context) => {
      if (context) {
        onlineSide = context.side;
        onlineAction = context.onlineAction;
        onlinePublish = null;
        onlinePeekRoom = null;
        onlineReconcile = null;
        onlineMatchGeneration++;
        onlinePublication.reset();
        onlinePendingResult = null;
        onlinePendingOutcome = null;
        gameMode = 'online';
        gameOver = true;
        gameMenu.showGame();
      }
      showReconnect('waiting');
    },
    onReconnectFailed: () => {
      showReconnect('failed');
    },
    onReconnectDeclined: () => {
      showReconnect('declined');
    },
    onLeave: () => {
      reconnectOverlay.hidden = true;
      opponentLeftOverlay.hidden = true;
      opponentExitedOverlay.hidden = true;
      invalidMatchOverlay.hidden = true;
      onlineAction = null;
      onlineOffer = null;
      onlineRematchOffer = null;
      onlineOutcomeApplied = false;
      onlineLeaving = false;
      onlineReturnMenuBtn.disabled = false;
      restartGameBtn.disabled = false;
      restartGameBtn.title = '';
      drawAgreementOverlay.hidden = true;
      resignOverlay.hidden = true;
      onlineSide = null;
      onlinePublish = null;
      onlinePeekRoom = null;
      onlineReconcile = null;
      onlinePly = -1;
      onlineReplaySnapshots = [];
      // Invalida qualquer reconciliação assíncrona pendente desta sala/rodada e limpa a flag de bloqueio
      onlineMatchGeneration++;
      onlineMatchInvalidated = false;
      onlineSyncBlocked = false;
      onlineSyncBlockedKind = null;
      onlinePublication.reset();
      onlinePendingResult = null;
      onlinePendingOutcome = null;
      if (gameMode === 'online') {
        stopClock();
        checkmateOverlay.hidden = true;
        showFinishedResultBtn.hidden = true;
        rematchOverlay.hidden = true;
        gameMode = 'pvp';
        
        const destination = opponentExitDestination;
        opponentExitDestination = 'pvp';
        document.querySelector(`input[name="game-mode"][value="${destination}"]`)?.click();
        opponentExitedOverlay.querySelectorAll('button').forEach(button => { button.disabled = false; });
        updateUndoButton();
        gameMenu.showMenu();
      }
    }
  });
  
  function applyIncomingOnlineState(
    state,
    ply,
    timeline = [],
    match = null
  ) {
    if (
      gameMode !== 'online' ||
      ply < onlinePly ||
      onlineOutcomeApplied ||
      onlineMatchInvalidated
    ) return;
    
    // O próprio lance já foi validado e confirmado
    if (ply === onlinePly) {
      syncAuthoritativeOnlineClock(match);
      return;
    }
    
    // O Firebase omite arrays vazios na posição inicial
    if (state && ply === 0 && state.moveHistory === undefined) {
      state = { ...state, moveHistory: [] };
    }
    
    // Impede a aplicação de snapshots incompletos
    if (!state || !Array.isArray(state.pieces) || !Array.isArray(state.moveHistory)) {
      console.warn('[PvP] Snapshot incompleto ignorado:', state);
      return;
      
    }
    
    // O estado remoto só é aplicado se for sucessor legal da posição validada
    const verified = verifyIncomingOnlineState(state, ply, timeline);
    if (!verified.ok) {
      rejectInvalidOnlineState(verified.reason);
      return;
    }
    state = verified.state;
    timeline = verified.timeline;
    
    const authoritativeClock = getAuthoritativeOnlineClock(match);
    if (!authoritativeClock && !state.gameOver) {
      invalidateOnlineMatch('conexao-incerta', 'relógio autoritativo ausente');
      return;
    }
    
    if (authoritativeClock) {
      state.clockState = {
        ...authoritativeClock,
        clockRunning: false
      };
    }
    const priorPositions = [...positionHistory];
    
    const receivedFinalResult = !gameOver && state.gameOver && state.gameResult !== '*';
    onlineApplying = true;
    if (liveHistoryCursor !== null) closeLiveHistoryPreview();
    premove.suspendVisual();
    try {
      restoreGameState(state);
      if (verified.shadow) {
        onlineShadow = verified.shadow;
        // O histórico de posições é local: o remoto poderia forjar repetições
        positionHistory = [...priorPositions, getPositionKey()];
      }
      if (receivedFinalResult) {
        if (state.gameResult === '1/2-1/2') playDrawSound();
        else {
          const winner = state.gameResult === '1-0' ? 'white' :
            state.gameResult === '0-1' ? 'black' : null;
          if (winner)(winner === onlineSide ? playVictorySound : playGameOverSound)();
        }
      }
      
      if (state.gameOver && state.checkmateOverlayVisible) {
        updateOnlineWinnerText();
        updateFinishedOnlineActions();
      }
      onlineReplaySnapshots = rebuildOnlineReplayHistory(onlineReplaySnapshots, timeline);
      appendOnlineReplaySnapshot(onlineReplaySnapshots, state, ply);
      onlineReplaySnapshots.sort((a, b) => a.moveHistory.length - b.moveHistory.length);
      syncOnlineLiveCaptures();
      onlinePly = ply;
      chessboard.classList.toggle('black-perspective', onlineSide === 'black');
    } finally { onlineApplying = false; }
    
    syncAuthoritativeOnlineClock(match);

    // Registra o encerramento derivado do tabuleiro remoto somente após validar e aplicar o histórico.
    if (receivedFinalResult && ply > 0 && verified.shadow && !onlineSyncBlocked && !resultRegistered && !onlinePublication.current()) {
      const terminal = boardOutcome(verified.shadow);
      if (terminal.over && terminal.result === gameResult) consolidateGameResult(gameResult);
    }
    
    if (currentPlayer === onlineSide) premove.flush();
    else premove.refreshVisual();
  }
  
  // Publica o estado inicial do turno no modo PvP online
  async function publishOnlineTurnInitial() {
    if (gameMode !== 'online' || !onlinePublish || onlineMatchInvalidated) return;
    const context = beginOnlinePublication();
    if (!context) return;
    const publishFn = onlinePublish;
    const generation = context.generation;
    try {
      const state = structuredClone(saveGameState());
      let status;
      try { status = await publishFn(state, context.round, () => ownsOnlinePublication(context)); }
      catch { status = 'uncertain'; }
      if (!ownsOnlinePublication(context) || status === 'obsolete') return;
      if (status === 'uncertain') {
        const remote = onlinePeekRoom ? await onlinePeekRoom() : null;
        if (!ownsOnlinePublication(context)) return;
        if (confirmsPublishedState(remote, context.round, 0, state)) status = 'committed';
        else { invalidateOnlineMatch('conexao-incerta', 'estado-inicial'); return; }
      }
      if (status === 'committed' && onlinePly <= 0 && gameMode === 'online' && saveGameState().moveHistory.length === 0) {
        onlinePly = Math.max(onlinePly, 0);
        onlineReplaySnapshots = [structuredClone(state)];
        
        // Sincroniza o relógio após a confirmação da posição inicial
        const confirmedRoom = onlinePeekRoom ?
          await onlinePeekRoom() : null;
        
        if (!ownsOnlinePublication(context)) return;
        
        if (confirmedRoom?.round === context.round &&
          confirmedRoom.match?.ply === 0 &&
          !confirmedRoom.outcome) {
          syncAuthoritativeOnlineClock(confirmedRoom.match);
        }
      } else if (status !== 'committed') {
        // Rejeição definitiva do estado inicial: nada foi jogado ainda, então não há posição anterior
        // para restaurar — só bloqueia a sala por segurança em vez de deixar o jogador tentar lances
        // sobre uma sala cujo estado inicial nunca foi confirmado.
        console.warn('[PvP] Estado inicial não confirmado pelo Firebase.');
        invalidateOnlineMatch('lance-proprio-rejeitado', 'estado-inicial');
      }
    } catch (error) {
      console.error('[PvP] Estado inicial:', error);
      if (generation !== onlineMatchGeneration || onlineMatchInvalidated) return;
      // Falha de comunicação no estado inicial: mesma política conservadora do restante do fluxo —
      // não presumir sucesso, bloquear até o jogador sair e tentar novamente.
      invalidateOnlineMatch('conexao-incerta', 'estado-inicial');
    } finally { finishOnlinePublication(context); }
  }
  
  let premoveEnabled = (() => {
    try { return localStorage.getItem('chess-gaming-js:premove:v1') === 'true'; } catch { return false; }
  })();
  const premove = createPremove({
    board: chessboard,
    getColor: () => gameMode === 'online' ? onlineSide : humanColor,
    canQueue: () => (document.getElementById('enable-premove')?.checked ?? premoveEnabled) && !analysisMode && !gameOver && !isOnlineSyncBlocked() && !isPromotionPending() &&
      ((gameMode === 'online' && onlineSide && currentPlayer !== onlineSide && !onlineApplying && !onlineLeaving) ||
        (gameMode === 'computer' && currentPlayer === computerColor())),
    isValidTarget: (from, to) => {
      const piece = chessboard.querySelector(`:scope > [data-row="${from.row}"][data-col="${from.col}"] > .chess-piece`);
      if (!piece || !piece.classList.contains(gameMode === 'online' ? onlineSide : humanColor)) return false;
      return canMovePiece(piece, to.row, to.col);
    },
    onInvalid: playilegalSound,
    onDiagnostic: (event, data) => { if (gameMode === 'online') instrumentLog(event, { ...data, side: onlineSide, ply: onlinePly }); },
    getChess960CastleOrigins: () => {
      if (chessVariant !== 'chess960' || !Number.isInteger(chess960Position)) return null;
      const rank = getChess960Position(chess960Position);
      return {
        kingCol: rank.indexOf('King'),
        rookKingCol: rank.indexOf('Rook-K'),
        rookQueenCol: rank.indexOf('Rook-Q')
      };
    },
    canCastlePremove: (color, side) => {
      if (color === 'white') return !WkingMoved && !(side === 'short' ? WKrookMoved : WQrookMoved);
      return !BkingMoved && !(side === 'short' ? BKrookMoved : BQrookMoved);
    },
    execute: (from, to, castle = null, blockedCapture = false) => {
      if (analysisMode || gameOver || isPromotionPending()) return;
      if (gameMode === 'online' && (!onlineSide || currentPlayer !== onlineSide)) return;
      if (gameMode === 'computer' && currentPlayer !== humanColor) return;
      const piece = chessboard.querySelector(`:scope > [data-row="${from.row}"][data-col="${from.col}"] > .chess-piece`);
      if (!piece || !piece.classList.contains(gameMode === 'online' ? onlineSide : humanColor)) return false;
      // Chess960: intenção aponta à torre, execução valida o roque e usa destino do rei
      const destination = castle && chessVariant === 'chess960' ? castle.kingTo : to;
      
      // A captura condicional exige que o alvo adversário ainda esteja presente quando chegar a vez do jogador
      if (blockedCapture) {
        const targetSquare = chessboard.querySelector(
          `:scope > [data-row="${destination.row}"][data-col="${destination.col}"]`
        );
        
        const targetPiece = targetSquare?.querySelector('.chess-piece');
        
        if (!targetPiece || targetPiece.classList.contains(
            gameMode === 'online' ? onlineSide : humanColor
          )) {
          return false;
        }
      }
      
      const explicitCastle = Boolean(castle && chessVariant === 'chess960');
      
      if (!canMovePiece(piece, destination.row, destination.col, explicitCastle)) return false;
      
      // Promoções e roques usam o mesmo fluxo normal de validação e escolha
      if (selectedPiece) selectedPiece.classList.remove('selected');
      selectedPiece = piece;
      piece.classList.add('selected');
      const playerBefore = currentPlayer;
      // Instrumentação temporária: só marca a origem quando o lance realmente vai ser efetivado
      // (passou por todos os guards acima), para não rotular erroneamente o próximo lance manual.
      if (gameMode === 'online') lastMoveOrigin = 'premove';
      handleSquareClick({
        currentTarget: chessboard.querySelector(
          `:scope > [data-row="${destination.row}"][data-col="${destination.col}"]`
        ),
        explicitCastle
      });
      if (currentPlayer === playerBefore && gameMode === 'online') lastMoveOrigin = 'manual';
      return currentPlayer !== playerBefore;
    }
  });
  
  const gameMenu = createGameMenu({
    clearSavedGame: async () => {
      sessionActive = false;
      await gameStorage.clearSavedGame();
    },
    onStart: (settings) => {
      if (gameMode === 'online') {
        console.warn('[PvP] Saia da sala antes de iniciar outra partida.');
        return;
      }
      premove.clear();
      premoveEnabled = settings.premoveEnabled;
      const session = normalizeChessSession(settings);
      sessionActive = false;
      restartGame(false);
      gameRound = 1;
      chessVariant = session.variant;
      chess960Position = session.chess960Position;
      if (chessVariant === 'chess960') {
        chessboard.innerHTML = '';
        createBoard({ variant: chessVariant, chess960Position });
        positionHistory = [getPositionKey()];
      }
      gameMode = settings.mode;
      humanColor = settings.boardColor;
      engineAssistance.configure({ evaluation: gameMode === 'computer' && settings.aiShowEvaluation, assistance: gameMode === 'computer' && settings.aiShowAssistance, arrows: gameMode === 'computer' && settings.aiShowArrows, variant: chessVariant });
      aiSkillSetting = settings.aiSkill;
      aiMoveTimeSetting = settings.aiMoveTime;
      aiHashSetting = settings.aiHash;
      aiLimitEloSetting = settings.aiLimitElo;
      aiEloSetting = settings.aiElo;
      aiShowAssistanceSetting = settings.aiShowAssistance;
      aiShowArrowsSetting = settings.aiShowArrows;
      initialTimeSetting = settings.initialTime;
      chessAI.setSkillLevel(settings.aiSkill);
      chessAI.setAdvancedOptions({ hash: aiHashSetting, limitStrength: aiLimitEloSetting, elo: aiEloSetting });
      chessAI.setChess960(chessVariant === 'chess960');
      incrementTimeSetting = settings.incrementTime ?? 0;
      if (gameMode === 'computer') chessAI.initialize().catch(console.error);
      
      setInitialTime(settings.initialTime);
      setIncrementTime(incrementTimeSetting);
      
      chessboard.classList.toggle(
        'black-perspective',
        settings.boardColor === 'black'
      );
      
      sessionActive = true;
      persistGame();
      scheduleComputerTurn();
    }
  });
  
  document.addEventListener('chess:open-finished-game', async (event) => {
    const game = await loadFinishedGame(event.detail?.id);
    if (!game || !Array.isArray(game.states) || !game.states.length) return;
    gameGeneration++;
    chessAI.stop();
    aiBusy = false;
    cancelDrag();
    resetPromotion();
    stopClock();
    sessionActive = false;
    cancelArchiveAnalysis(true);
    reviewingArchivedGame = true;
    importedArchive = game.mode === 'imported' ? game : null;
    archiveAnalysisControls.hidden = false;
    engineAssistance.configure({ evaluation: false, assistance: false });
    gameMode = game.mode === 'imported' ? 'pvp' : game.mode;
    onlinePlayerNames = game.mode === 'online' ? { white: game.white, black: game.black } : null;
    humanColor = game.humanColor ?? 'white';
    chessVariant = game.variant ?? 'classic';
    chess960Position = importedArchive ? game.chess960Position : game.chess960Position ?? 518;
    chessboard.classList.toggle('black-perspective', humanColor === 'black');
    officialFinalState = structuredClone(game.finalState);
    replayStates = game.mode === 'online' ?
      completeOnlineReplayCaptures(game.states) :
      structuredClone(game.states);
    
    document.querySelector('.chess-clocks').hidden = false;
    
    analysisUndo = structuredClone(replayStates.slice(0, -1));
    analysisRedo = [];
    analysisMode = true;
    analysisVariantActive = false;
    replayNavigating = false;
    restoreGameState(replayStates.at(-1) ?? officialFinalState);
    stopClock();
    checkmateOverlay.hidden = true;
    showFinishedResultBtn.hidden = false;
    historyReturnMenuBtn.hidden = false;
    historyReturnMenuBtn.innerHTML =
      '<i class="fa-solid fa-arrow-left"></i> Voltar às estatísticas';
    moveHistoryPanel.hidden = false;
    updateUndoButton();
    gameMenu.showGame();
    configureArchivedAnalysis();
    archiveAnalyzeBtn.hidden = importedArchive?.importFormat === 'FEN';
    archiveAnalysisStatus.textContent = importedArchive?.importFormat === 'FEN' ? 'Posição FEN: explore variantes e sugestões da engine.' : 'Clique em Analisar partida para avaliar os lances.';
    
    void updateArchiveReanalyzeVisibility();
  });
  
  document.getElementById('continue-game-btn').addEventListener('click', continueSavedGame);
  updateContinueButton();
  updateClockDisplay();
  
});
