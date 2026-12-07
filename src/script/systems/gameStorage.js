// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

const SAVE_KEY = 'chess-gaming-js:save:v1';
const DB_NAME = 'chess-gaming-js:active-save';
const STORE = 'active';
const RECORD_ID = 'current';

// Valida os dados de uma partida salva antes de permitir sua recuperação
function valid(saved) {
  const state = saved?.state;

  if (
    saved?.version !== 1 ||
    !Array.isArray(state?.pieces) ||
    !state.clockState ||
    !['pvp', 'computer'].includes(saved.mode) ||
    !['white', 'black'].includes(saved.humanColor) ||
    !['white', 'black'].includes(state.currentPlayer)
  ) return false;

  const variant = saved.chessVariant ?? state.chessVariant ?? 'classic';
  const position = saved.chess960Position ?? state.chess960Position ?? 518;

  if (
    !['classic', 'chess960'].includes(variant) ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 959
  ) return false;

  const occupied = new Set();
  const kings = { white: 0, black: 0 };

  // Verifica as peças e impede posições sobrepostas
  for (const piece of state.pieces) {
    if (
      !piece ||
      typeof piece.type !== 'string' ||
      !['white', 'black'].includes(piece.color) ||
      !Number.isInteger(piece.row) ||
      !Number.isInteger(piece.col) ||
      piece.row < 0 ||
      piece.row > 7 ||
      piece.col < 0 ||
      piece.col > 7
    ) return false;

    const square = piece.row * 8 + piece.col;

    if (occupied.has(square)) return false;

    occupied.add(square);

    if (piece.type === 'King-W' && piece.color === 'white') {
      kings.white++;
    }

    if (piece.type === 'King-B' && piece.color === 'black') {
      kings.black++;
    }
  }

  // Exige exatamente um rei de cada cor
  if (kings.white !== 1 || kings.black !== 1) {
    return false;
  }

  // Verifica o histórico e os tempos armazenados
  const remaining = state.clockState.remainingTime;

  return Array.isArray(state.moveHistory) &&
    Array.isArray(state.positionHistory) &&
    Number.isFinite(remaining?.white) &&
    Number.isFinite(remaining?.black) &&
    remaining.white >= 0 &&
    remaining.black >= 0;
}

// Remove o salvamento antigo sem comprometer o IndexedDB
function removeLegacySave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (error) {
    console.warn('Não foi possível remover o salvamento antigo:', error);
  }
}

// Abre o banco de dados IndexedDB utilizado para salvar a partida
function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponível'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
  const db = req.result;
  
  // Libera a conexão caso outra aba solicite uma atualização
  db.onversionchange = () => db.close();
  
  resolve(db);
};

req.onerror = () => reject(req.error);

req.onblocked = () => {
  reject(new Error('A abertura do IndexedDB foi bloqueada.'));
};
  });
}

// Executa operações no IndexedDB e encerra a conexão após a transação
async function databaseOperation(mode, callback) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = callback(tx.objectStore(STORE));
      let result;
      if (request) request.onsuccess = () => { result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Gerencia o salvamento automático e a recuperação de partidas em andamento
export function createGameStorage({ canPersist, isGameOver, getPayload, isPromotionPending }) {
  let pending = Promise.resolve();
let generation = 0;
let lastError = '';
let autoSaveStarted = false;

  // Organiza as operações de armazenamento em uma fila de execução
  function enqueue(operation) {
    const task = pending.catch(() => { }).then(operation);
    pending = task.catch(error => {
      const message = `${error?.name || 'Erro'}: ${error?.message || error}`;
      if (message !== lastError) console.warn('Falha no armazenamento da partida:', error);
      lastError = message;
    });
    return task;
  }

  // Recupera uma partida salva no formato antigo do localStorage
  function legacySavedGame() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return valid(saved) ? saved : null;
    } catch (error) {
      console.warn('Não foi possível ler o salvamento antigo:', error);
      return null;
    }
  }

  // Recupera uma partida salva, utilizando o formato antigo como alternativa
  async function readSavedGame() {
    await pending;
    try {
      const saved = await databaseOperation('readonly', store => store.get(RECORD_ID));
      if (valid(saved)) return saved;
    } catch (error) {
      console.warn('Não foi possível consultar o salvamento IndexedDB:', error);
    }
    return legacySavedGame();
  }

  // Atualiza a disponibilidade do botão de continuar partida
  async function updateContinueButton() {
    const button = document.getElementById('continue-game-btn');
    if (!button) return;
    const currentGeneration = generation;
    const saved = await readSavedGame();
    if (currentGeneration === generation) button.hidden = !saved;
  }

  // Remove o salvamento da partida em andamento
  function clearSavedGame() {
    generation++;

    removeLegacySave();
    return enqueue(async () => {
      await databaseOperation('readwrite', store => store.delete(RECORD_ID));
      lastError = '';
    });
  }

  // Salva o estado atual da partida quando o armazenamento está permitido
  function persistGame() {
    if (!canPersist() || isPromotionPending()) return;
    if (isGameOver()) {
      void clearSavedGame().then(updateContinueButton).catch(() => { });
      return;
    }
    let payload;
    try {
      payload = getPayload();
    } catch (error) {
      console.warn('Não foi possível preparar o salvamento:', error);
      return;
    }
    const capturedGeneration = generation;
    return enqueue(async () => {
      if (capturedGeneration !== generation) return;
      await databaseOperation('readwrite', store => store.put(payload, RECORD_ID));

      removeLegacySave();
      lastError = '';
    });
  }

function startAutoSave() {
  if (autoSaveStarted) return;
  
  autoSaveStarted = true;
  
  setInterval(persistGame, 1500);
  
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void persistGame();
  });
  
  window.addEventListener('pagehide', () => {
    void persistGame();
  });
}

return {
  readSavedGame,
  updateContinueButton,
  persistGame,
  clearSavedGame,
  startAutoSave
};
}
