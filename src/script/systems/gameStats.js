// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

const STATS_STORAGE_KEY = 'chess-game-statistics';
const REGISTERED_GAMES_KEY = 'chess-game-registered-results';

const defaultStats = {
  computer: {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0
  },
  pvp: {
    played: 0,
    whiteWins: 0,
    blackWins: 0,
    draws: 0
  }
};

// Obtém as estatísticas das partidas armazenadas localmente
export function getGameStats() {
  try {
    const saved = localStorage.getItem(STATS_STORAGE_KEY);
    if (!saved) return structuredClone(defaultStats);

    const parsed = JSON.parse(saved);

    return {
      computer: {
        ...defaultStats.computer,
        ...parsed.computer
      },
      pvp: {
        ...defaultStats.pvp,
        ...parsed.pvp
      }
    };
  } catch (error) {
    console.error('Erro ao carregar estatísticas:', error);
    return structuredClone(defaultStats);
  }
}

// Salva as estatísticas das partidas no armazenamento local
export function saveGameStats(stats) {
  try {
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify(stats)
    );
    return true;
  } catch (error) {
    console.error('Erro ao salvar estatísticas:', error);
    return false;
  }
}

// Verifica se o resultado de uma partida já foi contabilizado
export function isGameResultRegistered(gameId) {
  if (!gameId) return false;

  try {
    const ids = JSON.parse(
      localStorage.getItem(REGISTERED_GAMES_KEY) || '[]'
    );
    return Array.isArray(ids) && ids.includes(gameId);
  } catch (error) {
    console.error('Erro ao verificar resultado:', error);
    return false;
  }
}

// Registra o resultado de uma partida, evitando contabilizações duplicadas
export function registerGameResult(mode, result, gameId) {
  const validResults = {
    computer: ['wins', 'losses', 'draws'],
    pvp: ['whiteWins', 'blackWins', 'draws']
  };

  if (!validResults[mode]?.includes(result)) return false;

  if (typeof gameId !== 'string' || !gameId) return false;

  try {
    const ids = JSON.parse(
      localStorage.getItem(REGISTERED_GAMES_KEY) || '[]'
    );

    if (!Array.isArray(ids)) return false;
    if (ids.includes(gameId)) return false;

    const stats = getGameStats();
    stats[mode].played++;
    stats[mode][result]++;

    const previousStats = localStorage.getItem(STATS_STORAGE_KEY);

    if (!saveGameStats(stats)) return false;

    try {
      localStorage.setItem(
        REGISTERED_GAMES_KEY,
        JSON.stringify([...ids, gameId])
      );
    } catch (error) {
      if (previousStats === null) {
        localStorage.removeItem(STATS_STORAGE_KEY);
      } else {
        localStorage.setItem(STATS_STORAGE_KEY, previousStats);
      }
      throw error;
    }

    return true;
  } catch (error) {
    console.error('Erro ao registrar resultado:', error);
    return false;
  }
}

// Limpa as estatísticas e os registros de resultados das partidas
export function clearGameStats() {
  try {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(REGISTERED_GAMES_KEY);
    return true;
  } catch (error) {
    console.error('Erro ao limpar estatísticas:', error);
    return false;
  }
}

// Mantém a compatibilidade com partidas arquivadas em versões anteriores
const LEGACY_KEY = 'chess-gaming-js:finished-games:v1';
const INDEX_KEY = 'chess-gaming-js:finished-games:index:v2';
const DB_NAME = 'chess-gaming-js:finished-games';
const STORE = 'games';

// Recupera partidas armazenadas no formato antigo
function legacyGames() {
  try {
    const list = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
    return Array.isArray(list) ? list.filter(g => g?.id && g?.finalState && Array.isArray(g.states)) : [];
  } catch (error) { console.warn('Arquivo antigo indisponível:', error); return []; }
}

// Recupera somente os registros válidos do índice de partidas
function indexGames() {
  try {
    const list = JSON.parse(localStorage.getItem(INDEX_KEY) || '[]');

    if (!Array.isArray(list)) return [];

    return list.filter(game =>
      game &&
      typeof game.id === 'string' &&
      game.id.length > 0 &&
      typeof game.endedAt === 'string'
    );
  } catch (error) {
    console.warn('Não foi possível recuperar o índice de partidas:', error);
    return [];
  }
}

// Extrai os metadados necessários para listar uma partida arquivada
function metadata(game) {
  return {
    id: game.id, endedAt: game.endedAt, mode: game.mode,
    variant: game.variant, chess960Position: game.chess960Position,
    humanColor: game.humanColor, result: game.result,
    white: game.white, black: game.black, importFormat: game.importFormat,
    moveCount: game.finalState?.moveHistory?.length ?? game.moveCount ?? 0,
    storage: 'indexeddb'
  };
}

// Abre o banco de dados IndexedDB utilizado para armazenar partidas
function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponível'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Executa uma operação no IndexedDB e encerra a conexão após a transação
async function transaction(mode, operation) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = operation(tx.objectStore(STORE));
      let value;
      req.onsuccess = () => { value = req.result; };
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Lista as partidas finalizadas, incluindo registros de versões anteriores
export function getFinishedGames() {
  const legacy = legacyGames();
  const seen = new Set(legacy.map(g => g.id));
  return [...indexGames().filter(g => !seen.has(g.id)), ...legacy]
    .sort((a, b) => (b.endedAt || '').localeCompare(a.endedAt || ''));
}

// Carrega uma partida arquivada pelo seu identificador
export async function loadFinishedGame(id) {
  const old = legacyGames().find(g => g.id === id);
  if (old) return old;
  try { return await transaction('readonly', store => store.get(id)); }
  catch (error) { console.error('Não foi possível carregar replay:', error); return null; }
}

// Arquiva uma partida finalizada para consulta e replay posteriores
export async function archiveFinishedGame(game) {
  if (!game?.id || !game?.finalState || !Array.isArray(game.states)) return false;
  if (getFinishedGames().some(item => item.id === game.id)) return true;
  try {
    await transaction('readwrite', store => store.put(structuredClone(game)));
    const next = [metadata(game), ...indexGames().filter(item => item.id !== game.id)];
    localStorage.setItem(INDEX_KEY, JSON.stringify(next));
    document.dispatchEvent(new Event('chess:finished-games-updated'));
    return true;
  } catch (error) {
    console.error('Falha ao arquivar partida:', error);
    return false;
  }
}

// Exclui uma partida arquivada e remove seus registros dos índices locais
export async function deleteFinishedGame(id) {
  try {
    await transaction('readwrite', store => store.delete(id));
    const nextLegacy = legacyGames().filter(g => g.id !== id);
    localStorage.setItem(LEGACY_KEY, JSON.stringify(nextLegacy));
    localStorage.setItem(INDEX_KEY, JSON.stringify(indexGames().filter(g => g.id !== id)));
    return true;
  } catch (error) { console.error('Falha ao excluir partida:', error); return false; }
}

// Remove todas as partidas finalizadas armazenadas localmente
export async function clearFinishedGames() {
  try {
    await transaction('readwrite', store => store.clear());
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(INDEX_KEY);
    return true;
  } catch (error) { console.error('Falha ao limpar partidas:', error); return false; }
}
