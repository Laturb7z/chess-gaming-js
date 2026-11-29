// Code Made By Laturb7z | Vitor Almeida

// Gerencia a comunicação com a Engine para o funcionamento do Stockfish 
export function createChessAI({
  workerUrl,
  readyTimeout = 60000
} = {}) {
  if (!workerUrl) {
    throw new Error("Informe o caminho do Stockfish.");
  }
  
  let worker = null;
  let initialized = false;
  let initialization = null;
  let pending = null;
  let timer = null;
  let moveTimer = null;
  let cancelInitialization = null;
  let skillLevel = 0;
  let chess960Enabled = false;
  let hashSize = 32;
  let limitElo = false;
  let targetElo = 1600;
  
  function send(command) {
    if (!worker) {
      throw new Error("Worker não iniciado.");
    }
    
    console.log("[UCI ENVIADO]", command);
    worker.postMessage(command);
  }
  
  function settlePending(error, move = null) {
    clearTimeout(moveTimer);
    if (!pending) return;
    
    const request = pending;
    pending = null;
    
    if (error) request.reject(error);
    else request.resolve(move);
  }
  
  function destroy() {
    clearTimeout(timer);
    
    const cancel = cancelInitialization;
    cancelInitialization = null;
    cancel?.();
    
    settlePending(
      new Error("Análise cancelada.")
    );
    
    if (worker) {
      worker.terminate();
      worker = null;
    }
    
    initialized = false;
    initialization = null;
  }
  
  function initialize() {
    if (initialized) {
      return Promise.resolve();
    }
    
    if (initialization) {
      return initialization;
    }
    
    const attempt = new Promise((resolve, reject) => {
      let finished = false;
      let uciReceived = false;
      
      function fail(error) {
        if (finished) {
          destroy();
          return;
        }
        
        finished = true;
        cancelInitialization = null;
        
        console.error("[STOCKFISH FALHOU]", error);
        
        destroy();
        reject(error);
      }
      
      cancelInitialization = () => {
        finished = true;
        reject(new Error("Análise cancelada."));
      };
      
      function success() {
        if (finished) return;
        finished = true;
        
        clearTimeout(timer);
        cancelInitialization = null;
        initialized = true;
        // Configura a força após o handshake UCI
        applyStrengthOptions();
        send(`setoption name Hash value ${hashSize}`);
        send(`setoption name UCI_Chess960 value ${chess960Enabled}`);
        
        console.log("[STOCKFISH PRONTO]");
        resolve();
      }
      
      try {
        console.log("[STOCKFISH URL]", workerUrl);
        
        worker = new Worker(workerUrl);
        const activeWorker = worker;
        worker.onerror = (event) => {
          if (worker !== activeWorker) return;
          console.error("[ERRO NO WORKER]", event);
          
          fail(new Error(
            event.message || "Erro interno do Worker."
          ));
        };
        
        worker.onmessageerror = (event) => {
          if (worker !== activeWorker) return;
          console.error("[ERRO DE MENSAGEM]", event);
          
          fail(new Error(
            "Falha na comunicação com o Worker."
          ));
        };
        
        worker.onmessage = (event) => {
          if (worker !== activeWorker) return;
          const lines = String(event.data).split(/\r?\n/);
          
          for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            
            console.log("[STOCKFISH]", line);
            
            if (line === "uciok") {
              uciReceived = true;
              send("isready");
            }
            
            else if (line === "readyok" && uciReceived) {
              success();
            }
            
            else if (line.startsWith("bestmove ")) {
              const match = /^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?|\(none\))/.exec(line);
              
              if (match) {
                settlePending(
                  null,
                  match[1] === "(none)" ? null : match[1]
                );
              }
            }
          }
        };
        
        timer = setTimeout(() => {
          fail(new Error(
            uciReceived ?
            "Stockfish não respondeu ao isready." :
            "Stockfish não respondeu ao uci."
          ));
        }, readyTimeout);
        
        send("uci");
        
      } catch (error) {
        fail(error);
      }
    });
    
    initialization = attempt;
    
    void attempt.catch(() => {
      if (initialization === attempt) initialization = null;
    });
    
    return attempt;
  }
  
  // Aplica as opções de força da Engine
  function applyStrengthOptions() {
    if (!initialized && !worker) return;
    send(`setoption name UCI_LimitStrength value ${limitElo}`);
    if (limitElo) send(`setoption name UCI_Elo value ${targetElo}`);
    else send(`setoption name Skill Level value ${skillLevel}`);
  }
  
  // Define as opções avançadas da Engine
  function setAdvancedOptions({ hash = 32, limitStrength = false, elo = 1600 } = {}) {
    if (![16, 32, 64].includes(hash)) throw new RangeError('Hash inválido.');
    if (typeof limitStrength !== 'boolean') throw new TypeError('Limite de força inválido.');
    if (!Number.isInteger(elo) || elo < 1320 || elo > 3190) throw new RangeError('Elo inválido.');
    if (pending) throw new Error('Não altere as opções durante a análise.');
    hashSize = hash;
    limitElo = limitStrength;
    targetElo = elo;
    if (initialized) {
      send(`setoption name Hash value ${hashSize}`);
      applyStrengthOptions();
    }
  }
  
  // Define o nível de habilidade do Stockfish
  function setSkillLevel(level) {
    if (!Number.isInteger(level) || level < 0 || level > 20) {
      throw new Error('Skill Level deve estar entre 0 e 20.');
    }
    skillLevel = level;
    if (initialized) {
      applyStrengthOptions();
    }
  }
  
  // Configura a Engine para o Chess960
  function setChess960(enabled) {
    console.log('[Stockfish] Variante:', enabled ? 'Chess960' : 'Clássico');
    if (typeof enabled !== "boolean") throw new TypeError("Chess960 deve ser booleano.");
    if (pending) throw new Error("Não altere a variante durante a análise.");
    chess960Enabled = enabled;
    if (initialized) send(`setoption name UCI_Chess960 value ${enabled}`);
  }
  
  // Obtém o melhor lance calculado pela Engine do Stockfish 
  async function getBestMove({
    fen,
    moveTime = 500
  } = {}) {
    if (typeof fen !== "string" || !fen.trim()) {
      throw new Error("FEN inválida.");
    }
    
    if (!Number.isInteger(moveTime) || moveTime < 1) {
      throw new Error("moveTime inválido.");
    }
    
    await initialize();
    
    if (pending) {
      throw new Error("Stockfish já está analisando.");
    }
    
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      
      moveTimer = setTimeout(() => {
        settlePending(
          new Error("Stockfish excedeu o tempo limite.")
        );
        
        destroy();
      }, moveTime + 15000);
      
      try {
        send(`position fen ${fen}`);
        send(`go movetime ${moveTime}`);
      } catch (error) {
        settlePending(error);
        destroy();
      }
    });
  }
  
  function stop() {
    if (pending || (initialization && !initialized)) {
      destroy();
    }
  }
  
  return {
    initialize,
    getBestMove,
    setSkillLevel,
    setAdvancedOptions,
    setChess960,
    stop,
    destroy,
    isReady: () => initialized
  };
}

// Converte UCI em jogada, o controlador gerencia turnos e execução assíncrona
export function applyStockfishMove(move, {
  chessboard,
  canMovePiece,
  selectPiece,
  handleSquareClick,
  isPromotionPending,
  explicitCastle = false
}) {
  const colFrom = move.charCodeAt(0) - 97,
    rowFrom = 8 - Number(move[1]);
  const colTo = move.charCodeAt(2) - 97,
    rowTo = 8 - Number(move[3]);
  const piece = chessboard.querySelector(`[data-row="${rowFrom}"][data-col="${colFrom}"] > .chess-piece`);
  const square = chessboard.querySelector(`[data-row="${rowTo}"][data-col="${colTo}"]`);
  if (!piece || !square || !canMovePiece(piece, rowTo, colTo, explicitCastle)) {
    throw new Error(`Lance inválido do motor: ${move}`);
  }
  
  selectPiece(piece);
  
  handleSquareClick({
    currentTarget: square,
    explicitCastle
  });
  if (isPromotionPending() && move[4]) {
    const types = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };
    const target = types[move[4]];
    const option = document.querySelector(`#promotion-overlay [data-promotion="${target}"]`);
    if (option) option.click();
    else console.warn('Selecione manualmente a promoção do Stockfish:', target);
  }
}
