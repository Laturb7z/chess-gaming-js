// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Gerencia o histórico de lances, capturas e ações de desfazer/refazer
export function createGameHistory() {
  let moveHistory = [];
  let capturedPieces = {
    white: [],
    black: []
  };

  let undoHistory = [];
  let redoHistory = [];

  // Cria uma cópia independente dos dados para evitar alterações por referência
  function clone(data) {
    return structuredClone(data);
  }

  // Retorna uma cópia do histórico de lances
  function getMoveHistory() {
    return clone(moveHistory);
  }

  // Registra um novo lance no histórico da partida
  function registerMove(color, notation, san = null) {
    moveHistory.push({
      color,
      notation,
      san
    });
  }

  // Retorna uma cópia do histórico de peças capturadas
  function getCapturedPieces() {
    return clone(capturedPieces);
  }

  // Registra o tipo e a imagem de uma peça capturada
  function registerCapturedPiece(piece, capturedBy) {
    if (!piece || !capturedPieces[capturedBy]) return;

    const image = piece.querySelector('img');
    if (!image) return;

    capturedPieces[capturedBy].push({
      type: piece.dataset.type,
      image: image.getAttribute('src')
    });
  }

  // Restaura os históricos de lances e peças capturadas
  function setRecords(moves, captures) {
    moveHistory = Array.isArray(moves) ? clone(moves) : [];

    capturedPieces = captures && Array.isArray(captures.white) && Array.isArray(captures.black)
      ? clone(captures) : { white: [], black: [] };
  }

  // Armazena o estado anterior da partida para permitir desfazer uma jogada
  function saveUndoState(state) {
    undoHistory.push(clone(state));
    redoHistory = [];
  }

  // Recupera o estado anterior e armazena o atual para permitir refazer
  function undo(currentState) {
    if (undoHistory.length === 0) return null;

    redoHistory.push(clone(currentState));

    return undoHistory.pop();
  }

  // Recupera o estado desfeito e preserva o atual para permitir desfazer
  function redo(currentState) {
    if (redoHistory.length === 0) return null;

    undoHistory.push(clone(currentState));

    return redoHistory.pop();
  }

  // Verifica se existem jogadas disponíveis para desfazer
  function canUndo() {
    return undoHistory.length > 0;
  }

  // Verifica se existem jogadas disponíveis para refazer
  function canRedo() {
    return redoHistory.length > 0;
  }

  // Limpa os históricos de lances, capturas e desfazer/refazer
  function reset() {
    moveHistory = [];

    capturedPieces = {
      white: [],
      black: []
    };

    undoHistory = [];
    redoHistory = [];
  }

  // Restaura o histórico de desfazer e limpa os estados de refazer
  function restoreUndoStates(states = []) {
    undoHistory = Array.isArray(states) ? clone(states) : [];
    redoHistory = [];
  }

  return {
    restoreUndoStates,
    getUndoStates: () => clone(undoHistory),
    getMoveHistory,
    registerMove,
    getCapturedPieces,
    registerCapturedPiece,
    setRecords,
    saveUndoState,
    undo,
    redo,
    canUndo,
    canRedo,
    reset
  };
}

// Localiza o estado do replay correspondente à quantidade de lances realizados
export function findReplayStateIndex(states, moveCount) {
  if (!Array.isArray(states) || !Number.isInteger(moveCount) || moveCount < 0) return -1;
  return states.findIndex(state => Array.isArray(state?.moveHistory) &&
    state.moveHistory.length === moveCount);
}

// Determina o destino final do replay, diferenciando variantes e partida oficial
export function getReplayEndTarget({
  variantActive = false,
  variantCursor = -1,
  variantLength = 0,
  currentMoveCount = 0,
  officialMoveCount = 0,
  officialEndAvailable = true
} = {}) {
  if (variantActive) {
    const index = Math.max(0, variantLength - 1);
    return { index, atEnd: variantCursor >= index };
  }
  return {
    index: officialMoveCount - 1,
    atEnd: currentMoveCount === officialMoveCount || !officialEndAvailable
  };
}

// Determina o retorno ao início do replay, considerando variantes de análise
export function getReplayStartTarget({
  variantActive = false,
  currentMoveCount = 0,
  initialAvailable = true
} = {}) {
  return {
    index: -1,
    available: initialAvailable,
    atStart: !initialAvailable || (currentMoveCount === 0 && !variantActive)
  };
}

// Prepara cópias da posição e das pilhas de replay, preservando o histórico oficial
export function prepareReplayNavigation(states, targetIndex) {
  if (!Array.isArray(states) || !Number.isInteger(targetIndex) ||
    targetIndex < 0 || targetIndex >= states.length) return null;

  return {
    targetState: structuredClone(states[targetIndex]),
    undoStates: structuredClone(states.slice(0, targetIndex)),
    redoStates: structuredClone(states.slice(targetIndex + 1).reverse())
  };
}

// Verifica desfazer/refazer, priorizando a variante temporária na análise
export function getHistoryNavigationAvailability({
  analysisMode = false, onlineMatch = false, variantActive = false,
  variantCursor = -1, variantLength = 0, variantStart = -1,
  replayStates = [], moveCount = 0, analysisUndoCount = 0,
  analysisRedoCount = 0, canUndo = false, canRedo = false
} = {}) {
  if (variantActive) {
    return {
      hasUndo: variantCursor > 0 || findReplayStateIndex(replayStates, variantStart) !== -1,
      hasRedo: variantCursor < variantLength - 1
    };
  }

  if (analysisMode) {
    const previous = findReplayStateIndex(replayStates, moveCount - 1) !== -1;
    const next = findReplayStateIndex(replayStates, moveCount + 1) !== -1;
    return {
      hasUndo: previous || (!onlineMatch && analysisUndoCount > 0),
      hasRedo: next || (!onlineMatch && analysisRedoCount > 0)
    };
  }

  return { hasUndo: canUndo, hasRedo: canRedo };
}
