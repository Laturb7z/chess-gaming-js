// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { getOpeningBookMoves } from './openingBook.js';
import { classifyMove, classifyBrilliantSacrifice, classifyExcellentMove, classifyMissedChance, classifyBookMove, scoreToWinChance } from './moveFeedback.js';

import {
  getPieceKind,
  getPieceValue,
  simulatePrincipalVariation,
  hasImmediateMaterialRecovery
} from './principalVariation.js';

// Recupera o UCI entre estados, incluindo en passant, promoção e roque
function getReplayMoveUCI(before, after, move) {
  const previous = before?.pieces;
  const current = after?.pieces;
  
  if (!Array.isArray(previous) || !Array.isArray(current)) {
    return null;
  }
  
  const color = before.currentPlayer;
  const san = String(move?.san ?? '');
  const square = piece =>
    String.fromCharCode(97 + piece.col) + (8 - piece.row);
  
  const sameSquare = (a, b) =>
    a.row === b.row && a.col === b.col;
  
  // No Chess960, o UCI representa o roque apontando o rei para a casa inicial da torre correspondente
  if (/^O-O(-O)?[+#]?$/.test(san)) {
    const isLong = san.startsWith('O-O-O');
    const king = previous.find(piece =>
      piece.color === color && getPieceKind(piece) === 'King'
    );
    
    if (!king) return null;
    
    if (before.chessVariant === 'chess960') {
      const rookSide = isLong ? 'Q' : 'K';
      const rook = previous.find(piece =>
        piece.color === color &&
        piece.type.startsWith(`Rook-${rookSide}-`)
      );
      
      return rook ? square(king) + square(rook) : null;
    }
    
    const destination = isLong ? 'c' : 'g';
    return square(king) + destination + (8 - king.row);
  }
  
  const origins = previous.filter(piece =>
    piece.color === color &&
    !current.some(other =>
      other.color === color &&
      sameSquare(piece, other) &&
      getPieceKind(piece) === getPieceKind(other)
    )
  );
  
  const destinations = current.filter(piece =>
    piece.color === color &&
    !previous.some(other =>
      other.color === color &&
      sameSquare(piece, other) &&
      getPieceKind(piece) === getPieceKind(other)
    )
  );
  
  if (origins.length !== 1 || destinations.length !== 1) {
    return null;
  }
  
  const origin = origins[0];
  const destination = destinations[0];
  
  let promotion = '';
  
  if (
    getPieceKind(origin) === 'Pawn' &&
    (destination.row === 0 || destination.row === 7)
  ) {
    const codes = {
      Queen: 'q',
      Rook: 'r',
      Bishop: 'b',
      Knight: 'n'
    };
    
    promotion = codes[getPieceKind(destination)] ?? '';
    
    if (!promotion) return null;
  }
  
  return square(origin) + square(destination) + promotion;
}


// Lista capturas geométricas da peça movida, o Stockfish valida via searchmoves. Exclui en passant
function getSacrificeCaptureCandidates(before, after, color) {
  if (!Array.isArray(before?.pieces) || !Array.isArray(after?.pieces)) return [];
  const previous = before.pieces.filter(piece => piece.color === color);
  const destinations = after.pieces.filter(piece => piece.color === color &&
    !previous.some(old => old.row === piece.row && old.col === piece.col && getPieceKind(old) === getPieceKind(piece)));
  if (destinations.length !== 1) return [];
  const target = destinations[0];
  if (getPieceValue(target) < 3) return [];
  
  const occupied = (row, col) => after.pieces.some(piece => piece.row === row && piece.col === col);
  const square = piece => String.fromCharCode(97 + piece.col) + (8 - piece.row);
  const captures = [];
  for (const piece of after.pieces) {
    if (piece.color === color) continue;
    const dr = target.row - piece.row;
    const dc = target.col - piece.col;
    const ar = Math.abs(dr);
    const ac = Math.abs(dc);
    const type = getPieceKind(piece);
    let attacks = false;
    if (type === 'Pawn') attacks = dr === (piece.color === 'white' ? -1 : 1) && ac === 1;
    else if (type === 'Knight') attacks = (ar === 1 && ac === 2) || (ar === 2 && ac === 1);
    else if (type === 'Bishop') attacks = ar === ac && ar > 0;
    else if (type === 'Rook') attacks = (dr === 0 || dc === 0) && ar + ac > 0;
    else if (type === 'Queen') attacks = (ar === ac && ar > 0) || ((dr === 0 || dc === 0) && ar + ac > 0);
    else if (type === 'King') attacks = Math.max(ar, ac) === 1;
    if (!attacks) continue;
    if (['Bishop', 'Rook', 'Queen'].includes(type)) {
      const stepR = Math.sign(dr);
      const stepC = Math.sign(dc);
      for (let r = piece.row + stepR, c = piece.col + stepC; r !== target.row || c !== target.col; r += stepR, c += stepC) {
        if (occupied(r, c)) { attacks = false; break; }
      }
    }
    if (!attacks) continue;
    
    const uci = square(piece) + square(target);
    
    const isPromotion =
      type === 'Pawn' &&
      target.row === (piece.color === 'white' ? 0 : 7);
    
    if (isPromotion) {
      for (const promotion of ['q', 'r', 'b', 'n']) {
        captures.push({
          uci: uci + promotion,
          piece,
          target,
          promotion
        });
      }
    } else {
      captures.push({
        uci,
        piece,
        target
      });
    }
  }
  return captures;
}

// Simula a captura candidata, incluindo possíveis promoções
function stateAfterCapture(state, capture, color) {
  const promotionTypes = {
    q: 'Queen',
    r: 'Rook',
    b: 'Bishop',
    n: 'Knight'
  };
  
  return {
    ...state,
    pieces: state.pieces
      .filter(piece => piece !== capture.target)
      .map(piece => {
        if (piece !== capture.piece) return piece;
        
        const moved = {
          ...piece,
          row: capture.target.row,
          col: capture.target.col
        };
        
        if (capture.promotion) {
          const type = promotionTypes[capture.promotion];
          const suffix = piece.color === 'white' ? 'W' : 'B';
          
          moved.type = `${type}-${suffix}`;
          moved.promoted = true;
        }
        
        return moved;
      }),
    currentPlayer: color,
    enPassantTarget: null
  };
}

// Avalia a recuperação material e a compensação tática do sacrifício
function evaluateSacrificeContinuation(simulation, score, color) {
  const immediateRecovery =
    hasImmediateMaterialRecovery(simulation);
  
  const forcedMate =
    score?.type === 'mate' &&
    (
      color === 'white' ?
      score.value > 0 :
      score.value < 0
    );
  
  return {
    forcedMate,
    possibleFalseBrilliant: immediateRecovery && !forcedMate
  };
}

// Converte instantâneos do replay em FEN sem alterar o tabuleiro visível
export function replayStateToFEN(state) {
  if (!state || !Array.isArray(state.pieces)) return null;
  const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
  const codes = { Pawn: 'p', Knight: 'n', Bishop: 'b', Rook: 'r', Queen: 'q', King: 'k' };
  for (const piece of state.pieces) {
    const code = codes[getPieceKind(piece)];
    if (!code || !Number.isInteger(piece.row) || !Number.isInteger(piece.col) || piece.row < 0 || piece.row > 7 || piece.col < 0 || piece.col > 7) return null;
    grid[piece.row][piece.col] = piece.color === 'white' ? code.toUpperCase() : code;
  }
  const ranks = grid.map(rank => {
    let result = '',
      empty = 0;
    for (const piece of rank) {
      if (!piece) empty++;
      else {
        if (empty) result += empty;
        empty = 0;
        result += piece;
      }
    }
    return result + (empty || '');
  });
  let rights = '';
  const at = (r, c, type, color) => state.pieces.some(p => p.row === r && p.col === c && p.type === type && p.color === color && !p.promoted);
  if (state.chessVariant === 'chess960') {
    for (const [row, color, kingMoved, kingRookMoved, queenRookMoved] of [
        [7, 'white', state.WkingMoved, state.WKrookMoved, state.WQrookMoved],
        [0, 'black', state.BkingMoved, state.BKrookMoved, state.BQrookMoved]
      ]) {
      if (kingMoved) continue;
      const king = state.pieces.find(p => p.row === row && p.color === color && String(p.type).startsWith('King') && !p.promoted);
      if (!king) continue;
      for (const [moved, side] of [
          [kingRookMoved, 'K'],
          [queenRookMoved, 'Q']
        ]) {
        if (moved) continue;
        const rook = state.pieces.find(p => p.row === row && p.color === color && p.type === `Rook-${side}-${color === 'white' ? 'W' : 'B'}` && !p.promoted);
        if (rook) rights += String.fromCharCode((color === 'white' ? 65 : 97) + rook.col);
      }
    }
  } else {
    if (!state.WkingMoved && at(7, 4, 'King-W', 'white')) {
      if (!state.WKrookMoved && at(7, 7, 'Rook-K-W', 'white')) rights += 'K';
      if (!state.WQrookMoved && at(7, 0, 'Rook-Q-W', 'white')) rights += 'Q';
    }
    if (!state.BkingMoved && at(0, 4, 'King-B', 'black')) {
      if (!state.BKrookMoved && at(0, 7, 'Rook-K-B', 'black')) rights += 'k';
      if (!state.BQrookMoved && at(0, 0, 'Rook-Q-B', 'black')) rights += 'q';
    }
  }
  const ep = state.enPassantTarget;
  const epSquare = ep && Number.isInteger(ep.row) && Number.isInteger(ep.col) ? String.fromCharCode(97 + ep.col) + (8 - ep.row) : '-';
  const ply = state.moveHistory?.length ?? 0;
  return `${ranks.join('/')} ${state.currentPlayer === 'black' ? 'b' : 'w'} ${rights || '-'} ${epSquare} ${state.halfmoveClock || 0} ${state.fullmoveNumber ?? Math.floor(ply / 2) + 1}`;
}

// Pesquisa sequencial em um Worker exclusivo, nunca interrompe a Engine
export function createArchiveMoveAnalysis(workerUrl) {
  let cancelActiveRun = null;
  
  const searchCache = new Map();
  const MAX_CACHE_SIZE = 1000;
  const cacheNamespace = 'v33-82dbfa90ce1826aa:' + String(workerUrl);
  let cacheDB = null;
  let cacheLoadPromise = null;
  
  // Recupera o cache persistente uma vez por sessão, falhas não impedem a análise
  const loadPersistentCache = () => {
    if (cacheLoadPromise) return cacheLoadPromise;
    
    cacheLoadPromise = (async () => {
      try {
        cacheDB = await new Promise((resolve, reject) => {
          const request = indexedDB.open('chess-gaming-js:analysis-cache', 1);
          request.onupgradeneeded = () => request.result.createObjectStore('cache');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
          request.onblocked = () => reject(new Error('Cache bloqueado.'));
        });
        const entries = await new Promise((resolve, reject) => {
          const request = cacheDB.transaction('cache').objectStore('cache').get(cacheNamespace);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        if (Array.isArray(entries)) {
          for (const [key, lines] of entries.slice(-MAX_CACHE_SIZE)) {
            if (typeof key === 'string' && Array.isArray(lines) && lines.every(line => typeof line === 'string')) {
              searchCache.set(key, lines);
            }
          }
        }
      } catch (error) {
        console.warn('Não foi possível recuperar o cache de análise.', error);
      }
    })();
    
    return cacheLoadPromise;
  };
  
  // Persiste o cache limitado após a conclusão da análise
  const savePersistentCache = async () => {
    if (!cacheDB) return;
    try {
      await new Promise((resolve, reject) => {
        const transaction = cacheDB.transaction('cache', 'readwrite');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
        const store = transaction.objectStore('cache');
        const request = store.get(cacheNamespace);
        
        // Mescla o cache de outras abas dentro da mesma transação de escrita
        request.onsuccess = () => {
          const merged = new Map();
          
          if (Array.isArray(request.result)) {
            for (const entry of request.result) {
              if (Array.isArray(entry) && typeof entry[0] === 'string' &&
                Array.isArray(entry[1]) && entry[1].every(line => typeof line === 'string')) {
                merged.set(entry[0], entry[1]);
              }
            }
          }
          
          for (const [key, lines] of searchCache) {
            merged.delete(key);
            merged.set(key, lines);
          }
          
          store.put([...merged].slice(-MAX_CACHE_SIZE), cacheNamespace);
        };
      });
    } catch (error) {
      console.warn('Não foi possível salvar o cache de análise.', error);
    }
  };
  
  return {
    cancel() {
      cancelActiveRun?.();
    },
    
    // Verifica se todas as posições da partida possuem avaliação inicial em cache
    async hasCachedAnalysis(states) {
      if (!Array.isArray(states) || states.length < 2) return false;
      
      await loadPersistentCache();
      
      const isChess960 = states[0]?.chessVariant === 'chess960';
      
      return states.every(state => {
        const fen = replayStateToFEN(state);
        
        if (!fen) return false;
        
        const key = JSON.stringify([
          isChess960,
          fen,
          12,
          null,
          1,
          null
        ]);
        
        return searchCache.has(key);
      });
    },
    async run(states, onProgress, {
      experimental = false,
      forceRefresh = false
    } = {}) {
      cancelActiveRun?.();
      
      let worker = null;
      let cancelled = false;
      let pending = null;
      let activeChess960 = false;
      
      const ignoreCache = forceRefresh;
      const refreshedSearches = new Set();
      
      let analysisStartedAt = 0;
      let phaseStartedAt = 0;
      let currentPhase = null;
      let performanceStats = {};
      
      const startPhase = name => {
        finishPhase();
        
        currentPhase = name;
        phaseStartedAt = performance.now();
        
        performanceStats[name] = {
          duration: 0,
          searches: 0,
          cacheHits: 0,
          engineTime: 0,
          depth10: 0,
          depth12: 0,
          depth14: 0,
          depth16: 0,
          multiPV: 0,
          forced: 0
        };
      };
      
      const finishPhase = () => {
        if (!currentPhase) return;
        
        performanceStats[currentPhase].duration =
          performance.now() - phaseStartedAt;
        
        currentPhase = null;
      };
      
      const printPerformanceStats = () => {
        finishPhase();
        
        const rows = Object.entries(performanceStats).map(
          ([phase, stats]) => ({
            'Etapa': phase,
            'Tempo (s)': Number((stats.duration / 1000).toFixed(2)),
            'Stockfish (s)': Number((stats.engineTime / 1000).toFixed(2)),
            'Pesquisas': stats.searches,
            'Cache': stats.cacheHits,
            'Depth 10': stats.depth10,
            'Depth 12': stats.depth12,
            'Depth 14': stats.depth14,
            'Depth 16': stats.depth16,
            'MultiPV': stats.multiPV,
            'Restritas': stats.forced
          })
        );
        
        console.log('[Análise] Diagnóstico de desempenho');
        
        for (const row of rows) {
          console.log(
            `${row.Etapa}: ${row['Tempo (s)']}s | ` +
            `Stockfish: ${row['Stockfish (s)']}s | ` +
            `Pesquisas: ${row.Pesquisas} | ` +
            `Cache: ${row.Cache} | ` +
            `MultiPV: ${row.MultiPV} | ` +
            `Restritas: ${row.Restritas}`
          );
        }
        
        console.log(
          'Tempo total:',
          ((performance.now() - analysisStartedAt) / 1000).toFixed(2) + 's'
        );
        
        console.log(
          'Total de pesquisas:',
          rows.reduce((sum, row) => sum + row.Pesquisas, 0)
        );
        
        console.log(
          'Pesquisas reaproveitadas:',
          rows.reduce((sum, row) => sum + row.Cache, 0)
        );
        
      };
      
      const terminate = () => {
        cancelled = true;
        if (pending) {
          pending.reject(new Error('Análise cancelada.'));
          pending = null;
        }
        worker?.terminate();
        worker = null;
      };
      const command = (text, expected, timeout = 20000) => new Promise((resolve, reject) => {
        if (!worker || cancelled) { reject(new Error('Análise cancelada.')); return; }
        const timer = setTimeout(() => {
          pending = null;
          reject(new Error('Tempo limite do Stockfish.'));
        }, timeout);
        pending = {
          resolve: value => {
            clearTimeout(timer);
            pending = null;
            resolve(value);
          },
          reject: error => {
            clearTimeout(timer);
            pending = null;
            reject(error);
          },
          expected,
          lines: []
        };
        worker.postMessage(text);
      });
      
      const searchPosition = async (
        fen,
        depth,
        forcedMove = null,
        multiPV = 1,
        moveTime = null
      ) => {
        if (cancelled || !worker) {
          throw new Error('Análise cancelada.');
        }
        
        const key = JSON.stringify([
          activeChess960,
          fen,
          depth,
          forcedMove,
          multiPV,
          moveTime
        ]);
        
        const stats = performanceStats[currentPhase];
        if (
          searchCache.has(key) &&
          (!ignoreCache || refreshedSearches.has(key))
        ) {
          if (stats) stats.cacheHits++;
          const cached = searchCache.get(key);
          
          searchCache.delete(key);
          searchCache.set(key, cached);
          
          return cached;
        }
        
        worker.postMessage(`position fen ${fen}`);
        
        const search = forcedMove ?
          ` searchmoves ${forcedMove}` :
          '';
        
        
        if (stats) {
          stats.searches++;
          
          const depthKey = `depth${depth}`;
          
          stats[depthKey] = (stats[depthKey] ?? 0) + 1;
          
          if (multiPV > 1) stats.multiPV++;
          if (forcedMove) stats.forced++;
        }
        
        const searchStartedAt = performance.now();
        
        
        const timeLimit = moveTime > 0 ?
          ` movetime ${moveTime}` :
          '';
        
        const lines = await command(
          `go depth ${depth}${timeLimit}${search}`,
          'bestmove',
          60000
        );
        
        
        if (stats) {
          stats.engineTime += performance.now() - searchStartedAt;
        }
        
        
        if (cancelled) {
          throw new Error('Análise cancelada.');
        }
        
        const completed = Array.from({ length: multiPV },
          (_, index) => index + 1
        ).every(rank => lines.some(line =>
          new RegExp(`\\bdepth ${depth}\\b`).test(line) &&
          (
            multiPV === 1 ||
            new RegExp(`\\bmultipv ${rank}\\b`).test(line)
          ) &&
          /\bscore (cp|mate) -?\d+/.test(line) &&
          !/\b(lowerbound|upperbound)\b/.test(line)
        ));
        
        const noLegalMove = lines.some(line =>
          /^bestmove\s+(?:\(none\)|0000)\s*$/.test(line.trim())
        );
        
        const timeLimited = moveTime > 0 && multiPV === 1 && lines.some(line =>
          line.startsWith('info ') && /\bdepth [1-9]\d*\b/.test(line) &&
          /\bscore (cp|mate) -?\d+/.test(line) &&
          !/\bmultipv [2-9]\d*\b/.test(line) &&
          !/\b(lowerbound|upperbound)\b/.test(line)
        );
        const validBestMove = lines.some(line =>
          /^bestmove [a-h][1-8][a-h][1-8][qrbn]?(?:\s|$)/.test(line) &&
          (!forcedMove || line.split(/\s+/)[1] === forcedMove)
        );
        if (noLegalMove || ((completed || timeLimited) && validBestMove)) {
          searchCache.set(key, lines);
          
          if (ignoreCache) {
            refreshedSearches.add(key);
          }
          if (searchCache.size > MAX_CACHE_SIZE) {
            searchCache.delete(searchCache.keys().next().value);
          }
        }
        
        return lines;
      };
      
      
      const analyzePosition = async (
        fen,
        depth = 12,
        forcedMove = null,
        moveTime = null
      ) => {
        
        const lines = await searchPosition(
          fen,
          depth,
          forcedMove,
          1,
          moveTime
        );
        
        const bestmoveLine = [...lines].reverse().find(line => line.startsWith('bestmove '));
        const bestMove = /\bbestmove ([a-h][1-8][a-h][1-8][qrbn]?)/.exec(bestmoveLine || '')?.[1] ?? null;
        const noLegalMove = /^bestmove\s+(?:\(none\)|0000)\s*$/.test(
          bestmoveLine?.trim() ?? ''
        );
        
        if (forcedMove && bestMove !== forcedMove) {
          console.warn(
            '[Análise] Pesquisa restrita inconclusiva:', { forcedMove, bestMove }
          );
          
          return { score: null, bestMove, noLegalMove };
        }
        
        
        const info = [...lines].reverse().find(line =>
          line.startsWith('info ') &&
          /\bscore (cp|mate) -?\d+/.test(line) &&
          !/\bmultipv [2-9]\d*\b/.test(line) &&
          !/\b(lowerbound|upperbound)\b/.test(line)
        );
        
        if (!info) return { score: null, bestMove, noLegalMove };
        const score = /\bscore (cp|mate) (-?\d+)/.exec(info);
        const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
        
        const pv = /\bpv\s+(.+)$/.exec(info)?.[1]
          ?.trim()
          .split(/\s+/) ?? [];
        
        return {
          score: {
            type: score[1],
            value: Number(score[2]) * sign
          },
          depth: Number(/\bdepth (\d+)/.exec(info)?.[1] ?? 0),
          bestMove,
          pv
        };
        
      };
      
      cancelActiveRun = terminate;
      
      analysisStartedAt = performance.now();
      
      startPhase('Inicialização');
      worker = new Worker(workerUrl);
      worker.onmessage = event => {
        if (cancelled) return;
        const current = pending;
        if (!current) return;
        for (const line of String(event.data).split(/\r?\n/)) {
          current.lines.push(line);
          if (line.startsWith(current.expected)) { current.resolve(current.lines); return; }
        }
      };
      worker.onerror = () => {
        if (cancelled) return;
        
        pending?.reject(new Error('Falha no Worker do Stockfish.'));
      };
      const results = [];
      try {
        await loadPersistentCache();
        if (cancelled) throw new Error('Análise cancelada.');
        await command('uci', 'uciok');
        await command('isready', 'readyok');
        worker.postMessage('setoption name Hash value 64');
        worker.postMessage('setoption name MultiPV value 1');
        activeChess960 = states[0]?.chessVariant === 'chess960';
        
        worker.postMessage(
          'setoption name UCI_Chess960 value ' + activeChess960
        );
        
        const fens = states.map(replayStateToFEN);
        if (fens.some(fen => !fen)) throw new Error('Um estado do replay não contém peças válidas.');
        const bookMoves = await getOpeningBookMoves(fens, states[0]?.chessVariant);
        if (cancelled) throw new Error('Análise cancelada.');
        startPhase('Análise inicial');
        const baseDepth = 12;
        const baseTime = experimental ? 120 : null;
        let before = await analyzePosition(fens[0], baseDepth, null, baseTime);
        for (let i = 1; i < states.length; i++) {
          if (cancelled) throw new Error('Análise cancelada.');
          const after = await analyzePosition(fens[i], baseDepth, null, baseTime);
          const move = states[i]?.moveHistory?.at(-1);
          
          const uci = getReplayMoveUCI(
            states[i - 1],
            states[i],
            move
          );
          const color = states[i - 1].currentPlayer;
          
          const isCheckmate = /#\s*$/.test(String(move?.san ?? move?.notation ?? ''));
          
          const feedback = isCheckmate ?
            {
              category: 'best',
              symbol: '★',
              label: 'Melhor lance',
              color: '#78b96a',
              winChanceLoss: 0,
              isBestMove: true,
              brilliant: false
            } :
            classifyMove({
              bestBefore: before.score,
              playedAfter: after.score,
              color,
              isBestMove: Boolean(uci && before.bestMove === uci)
            });
          
          
          results.push({
            index: i - 1,
            feedback: bookMoves.has(i - 1) ? classifyBookMove(feedback) : feedback,
            bestMove: isCheckmate ? uci : before.bestMove,
            playedMove: uci,
            notation: move?.notation ?? move?.san ?? null,
            color,
            beforeScore: before.score,
            afterScore: after.score,
            bestPV: before.pv,
            playedPV: before.bestMove === uci ? before.pv : null,
            beforeFEN: fens[i - 1],
            afterFEN: fens[i]
          });
          
          before = after;
          
          if (!experimental &&
            !['inaccuracy', 'mistake', 'blunder'].includes(feedback?.category)) {
            onProgress?.(i, states.length - 1, results.at(-1));
          }
        }
        
        startPhase('Confirmação de erros');
        const suspects = results.filter(
          result =>
          result.playedMove &&
          result.feedback &&
          result.feedback.category !== 'book' &&
          !/#\s*$/.test(String(result.notation ?? '')) && ['inaccuracy', 'mistake', 'blunder', 'missed']
          .includes(result.feedback.category)
        );
        
        for (let j = 0; j < suspects.length; j++) {
          if (cancelled) throw new Error('Análise cancelada.');
          
          const result = suspects[j];
          
          const confirmationDepth = experimental ? 12 :
            result.feedback.category === 'inaccuracy' ? 14 : 16;
          
          const confirmationTime = experimental ?
            150 :
            result.feedback.category === 'inaccuracy' ?
            350 :
            750;
          
          const deeperBefore = await analyzePosition(
            result.beforeFEN,
            confirmationDepth,
            null,
            confirmationTime
          );
          
          if (cancelled) throw new Error('Análise cancelada.');
          
          const deeperAfter =
            deeperBefore.bestMove === result.playedMove ?
            deeperBefore :
            deeperBefore.score && deeperBefore.bestMove ?
            await analyzePosition(
              result.beforeFEN,
              confirmationDepth,
              result.playedMove,
              confirmationTime
            ) :
            {
              score: null,
              bestMove: null,
              pv: []
            };
          
          if (cancelled) throw new Error('Análise cancelada.');
          
          const isCheckmate = /#\s*$/.test(
            String(result.notation ?? '')
          );
          
          const newFeedback = isCheckmate ?
            result.feedback :
            classifyMove({
              bestBefore: deeperBefore.score,
              playedAfter: deeperAfter.score,
              color: result.color,
              isBestMove: Boolean(
                result.playedMove &&
                deeperBefore.bestMove === result.playedMove
              )
            });
          
          if (
            result.playedMove &&
            deeperBefore.score &&
            deeperAfter.score &&
            newFeedback
          ) {
            result.feedback = classifyMissedChance({
              feedback: newFeedback,
              bestBefore: deeperBefore.score,
              playedAfter: deeperAfter.score,
              color: result.color
            });
            result.bestMove = deeperBefore.bestMove;
            result.beforeScore = deeperBefore.score;
            result.afterScore = deeperAfter.score;
            result.reanalyzed = true;
            result.bestPV = deeperBefore.pv;
            result.playedPV = deeperAfter.pv;
          } else {
            result.reanalyzed = false;
          }
          
          onProgress?.(
            result.index + 1,
            states.length - 1,
            result
          );
        }
        
        
        // Detecta sacrifícios aceitos pelo adversário
        startPhase('Sacrifícios aceitos');
        for (let i = 0; !experimental && i < results.length - 1; i++) {
          if (cancelled) throw new Error('Análise cancelada.');
          
          const result = results[i];
          const reply = results[i + 1];
          
          const classified = classifyBrilliantSacrifice({
            feedback: result.feedback,
            before: states[i],
            after: states[i + 1],
            reply: states[i + 2],
            beforeScore: result.beforeScore,
            replyScore: reply.afterScore,
            color: result.color
          });
          
          if (!classified?.brilliant || !reply.playedMove) {
            continue;
          }
          
          const forced = await analyzePosition(
            result.afterFEN,
            14,
            reply.playedMove
          );
          
          if (
            !forced.score ||
            !forced.pv?.length ||
            forced.pv[0] !== reply.playedMove
          ) {
            continue;
          }
          
          // Confirma a compensação do sacrifício utilizando a avaliação aprofundada
          const confirmed = classifyBrilliantSacrifice({
            feedback: result.feedback,
            before: states[i],
            after: states[i + 1],
            reply: states[i + 2],
            beforeScore: result.beforeScore,
            replyScore: forced.score,
            color: result.color
          });
          
          if (!confirmed?.brilliant) continue;
          
          const simulation = simulatePrincipalVariation(
            states[i + 1],
            forced.pv,
            result.color
          );
          
          const {
            forcedMate,
            possibleFalseBrilliant
          } = evaluateSacrificeContinuation(
            simulation,
            forced.score,
            result.color
          );
          
          if (
            !simulation?.simulatedMoves ||
            (simulation.simulatedMoves < 2 && !forcedMate)
          ) {
            continue;
          }
          
          
          if (possibleFalseBrilliant) continue;
          
          result.feedback = confirmed;
          onProgress?.(
            i + 1,
            states.length - 1,
            result
          );
        }
        
        // Confirma capturas de sacrifícios recusados via pesquisa restrita
        startPhase('Sacrifícios recusados');
        for (let i = 0; i < results.length - (experimental ? 0 : 1); i++) {
          if (cancelled) throw new Error('Análise cancelada.');
          
          const result = results[i];
          const next = results[i + 1];
          
          if (!['best', 'great', 'excellent'].includes(result.feedback?.category) ||
            result.feedback.winChanceLoss > 1.5 ||
            !result.beforeScore ||
            !(experimental ? result.afterScore : next?.afterScore) ||
            !result.afterScore) continue;
          
          const beforeChance = scoreToWinChance(result.beforeScore);
          const replyChance = scoreToWinChance(
            experimental ? result.afterScore : next.afterScore
          );
          
          if (beforeChance === null || replyChance === null) continue;
          
          const forPlayer = chance =>
            result.color === 'white' ? chance : 1 - chance;
          
          if (forPlayer(beforeChance) >= 0.95 ||
            forPlayer(replyChance) < 0.55) continue;
          
          const candidates = getSacrificeCaptureCandidates(
            states[i],
            states[i + 1],
            result.color
          );
          
          const attackers = new Set(
            candidates.map(candidate => candidate.piece)
          );
          
          if (!candidates.length || attackers.size > 3 ||
            (experimental && candidates.length > 1)) continue;
          
          // Não reclassifica sacrifícios aceitos na partida
          if (candidates.some(candidate =>
              candidate.uci === next?.playedMove
            )) continue;
          
          let validCaptures = 0;
          let brilliant = null;
          let refuted = false;
          
          for (const candidate of candidates) {
            if (cancelled) throw new Error('Análise cancelada.');
            
            
            // Verifica preliminarmente a compensação do sacrifício
            const preliminary = await analyzePosition(
              result.afterFEN,
              10,
              candidate.uci,
              experimental ? 80 : null
            );
            
            if (preliminary.noLegalMove) continue;
            
            if (
              preliminary.bestMove === candidate.uci &&
              preliminary.score
            ) {
              const chance = scoreToWinChance(preliminary.score);
              
              if (chance !== null) {
                const playerChance =
                  result.color === 'white' ? chance : 1 - chance;
                
                // Descarta sacrifícios preliminarmente desfavoráveis
                if (playerChance < 0.40) {
                  refuted = true;
                  break;
                }
              }
            }
            
            const forced = await analyzePosition(
              result.afterFEN,
              experimental ? 12 : 14,
              candidate.uci,
              experimental ? 150 : null
            );
            
            
            if (forced.noLegalMove) continue;
            
            if (
              forced.bestMove !== candidate.uci ||
              !forced.score
            ) {
              refuted = true;
              break;
            }
            
            const simulation = simulatePrincipalVariation(
              states[i + 1],
              forced.pv,
              result.color
            );
            
            const {
              forcedMate,
              possibleFalseBrilliant
            } = evaluateSacrificeContinuation(
              simulation,
              forced.score,
              result.color
            );
            
            if (
              !simulation?.simulatedMoves ||
              (simulation.simulatedMoves < 2 && !forcedMate)
            ) {
              refuted = true;
              break;
            }
            
            if (possibleFalseBrilliant) {
              refuted = true;
              break;
            }
            
            validCaptures++;
            
            const simulatedReply = stateAfterCapture(
              states[i + 1],
              candidate,
              result.color
            );
            
            const classified = classifyBrilliantSacrifice({
              feedback: result.feedback,
              before: states[i],
              after: states[i + 1],
              reply: simulatedReply,
              beforeScore: result.beforeScore,
              replyScore: forced.score,
              color: result.color
            });
            
            if (!classified?.brilliant) {
              refuted = true;
              break;
            }
            
            brilliant = classified;
          }
          
          // Todas as capturas legais avaliadas devem preservar a compensação do sacrifício
          if (validCaptures > 0 && !refuted && brilliant) {
            result.feedback = brilliant;
            onProgress?.(i + 1, states.length - 1, result);
          }
        }
        
        
        startPhase('Excelentes');
        const excellentCandidates = results.filter(result => {
          if (
            result.feedback?.category !== 'best' ||
            !result.playedMove ||
            /#\s*$/.test(String(result.notation ?? ''))
          ) return false;
          
          const chance = scoreToWinChance(result.beforeScore);
          
          if (chance === null) return false;
          
          const playerChance =
            result.color === 'white' ? chance : 1 - chance;
          
          if (playerChance < 0.30 || (playerChance >= 0.95 && !/x/.test(result.notation ?? ''))) {
            return false;
          }
          
          return true;
        });
        
        if (excellentCandidates.length) {
          worker.postMessage('setoption name MultiPV value 2');
          try {
            for (const result of excellentCandidates) {
              if (cancelled) throw new Error('Análise cancelada.');
              
              if (experimental) {
                const lines = await searchPosition(
                  result.beforeFEN, 12, null, 2, 220
                );
                
                const sign = result.color === 'white' ? 1 : -1;
                const ranksByDepth = new Map();
                
                for (const line of lines) {
                  if (!line.startsWith('info ') ||
                    /\b(lowerbound|upperbound)\b/.test(line)) continue;
                  
                  const depth = Number(/\bdepth (\d+)/.exec(line)?.[1]);
                  const rank = Number(/\bmultipv ([12])\b/.exec(line)?.[1]);
                  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
                  const pv = /\bpv (.+)$/.exec(line)?.[1]?.trim().split(/\s+/);
                  
                  if (!depth || !rank || !score || !pv?.length) continue;
                  
                  if (!ranksByDepth.has(depth)) {
                    ranksByDepth.set(depth, []);
                  }
                  
                  ranksByDepth.get(depth)[rank - 1] = {
                    move: pv[0],
                    pv,
                    score: {
                      type: score[1],
                      value: Number(score[2]) * sign
                    }
                  };
                }
                
                const pair = [...ranksByDepth.entries()]
                  .filter(([depth, ranks]) =>
                    depth >= 8 && ranks[0] && ranks[1]
                  )
                  .sort((a, b) => b[0] - a[0])[0]?.[1];
                
                if (pair) {
                  const [first, second] = pair;
                  
                  result.alternative = second;
                  result.feedback = classifyExcellentMove({
                    feedback: result.feedback,
                    best: first,
                    alternative: second,
                    playedMove: result.playedMove,
                    color: result.color,
                    before: states[result.index],
                    notation: result.notation
                  });
                }
                
                continue;
              }
              
              const preliminaryLines = await searchPosition(
                result.beforeFEN,
                12,
                null,
                2
              );
              
              const preliminarySign = result.color === 'white' ? 1 : -1;
              
              const preliminaryScores = [1, 2].map(rank => {
                for (const line of [...preliminaryLines].reverse()) {
                  if (
                    !line.startsWith('info ') ||
                    !/\bdepth 12\b/.test(line) ||
                    !new RegExp(`\\bmultipv ${rank}\\b`).test(line) ||
                    /\b(lowerbound|upperbound)\b/.test(line)
                  ) continue;
                  
                  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
                  
                  if (score) {
                    return {
                      type: score[1],
                      value: Number(score[2]) * preliminarySign
                    };
                  }
                }
                
                return null;
              });
              
              const firstChance = scoreToWinChance(preliminaryScores[0]);
              const secondChance = scoreToWinChance(preliminaryScores[1]);
              
              if (firstChance !== null && secondChance !== null) {
                const preliminaryGap =
                  (firstChance - secondChance) * preliminarySign;
                
                const cpGap = preliminaryScores.every(score => score?.type === 'cp') ?
                  (preliminaryScores[0].value - preliminaryScores[1].value) * preliminarySign : 0;
                if (preliminaryGap < 0.15 && !(/x/.test(result.notation ?? '') && cpGap >= 350)) continue;
              }
              
              const lines = await searchPosition(
                result.beforeFEN,
                16,
                null,
                2
              );
              
              const sign = result.color === 'white' ? 1 : -1;
              const readVariant = rank => {
                for (const line of [...lines].reverse()) {
                  if (!line.startsWith('info ') || !/\bdepth 16\b/.test(line) ||
                    !new RegExp(`\\bmultipv ${rank}\\b`).test(line) ||
                    /\b(lowerbound|upperbound)\b/.test(line)) continue;
                  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
                  const move = /\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/.exec(line);
                  
                  if (score && move) {
                    return {
                      move: move[1],
                      pv: /\bpv\s+(.+)$/.exec(line)?.[1]?.trim().split(/\s+/) ?? [],
                      score: {
                        type: score[1],
                        value: Number(score[2]) * sign
                      }
                    };
                  }
                  
                }
                return null;
              };
              
              
              const first = readVariant(1);
              const second = readVariant(2);
              
              result.alternative = second;
              
              if (first) result.bestPV = first.pv;
              
              const feedback = classifyExcellentMove({
                feedback: result.feedback,
                best: first,
                alternative: second,
                playedMove: result.playedMove,
                color: result.color,
                before: states[result.index],
                notation: result.notation
              });
              
              
              if (feedback !== result.feedback) {
                result.feedback = feedback;
                onProgress?.(result.index + 1, states.length - 1, result);
              }
            }
          } finally {
            worker?.postMessage('setoption name MultiPV value 1');
          }
        }
        
        startPhase('Publicação final');
        for (const result of results) {
          onProgress?.(
            result.index + 1,
            states.length - 1,
            result
          );
        }
        
        if (!experimental) await savePersistentCache();
        
        if (cancelled) {
          throw new Error('Análise cancelada.');
        }
        
        if (!experimental) {
          printPerformanceStats();
        }
        
        return results;
        
      } finally {
        terminate();
        
        if (cancelActiveRun === terminate) {
          cancelActiveRun = null;
        }
      }
    }
  };
}
