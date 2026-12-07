// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Avalia posições em um Worker independente, sem interromper os lances do próprio Stockfish
export function createEngineAssistance({ workerUrl, getPosition, playMove }) {
  const panel = document.getElementById('engine-analysis-panel');
  const evaluation = document.getElementById('engine-evaluation');
  const assistance = document.getElementById('engine-assistance');
  const scoreElement = document.getElementById('engine-eval-score');
  const bar = document.getElementById('engine-eval-white');
  const movesElement = document.getElementById('engine-best-moves');
  const movesTitle = document.getElementById('engine-best-moves-title');
  let showEvaluation = false;
  let showAssistance = false;
  let showArrows = false;
  let worker = null;
  let ready = false;
  let busy = false;
  let lastPosition = '';
  let lastEnding = '';
  let suggestions = [];
  let scores = new Map();
  let generation = 0;
  let readyTimer = null;
  let searchTimer = null;
  let pollTimer = null;
  let chess960 = false;
  let noLegalMoves = false;
  let terminalScore = null;
  let cancelSearch = null;
  let retryCount = 0;
  let retryAfter = 0;
  const board = document.getElementById('chessboard');
  const svgNS = 'http://www.w3.org/2000/svg';
  const arrowLayer = document.createElementNS(svgNS, 'svg');
  arrowLayer.classList.add('engine-arrows-overlay');
  arrowLayer.setAttribute('aria-hidden', 'true');
  board.append(arrowLayer);
  
  // Calcula posições no espaço do tabuleiro, inclusive quando ele está girado
  function drawArrows() {
    if (arrowLayer.parentElement !== board) board.append(arrowLayer);
    arrowLayer.replaceChildren();
    
    if (!showArrows || !suggestions.length || getPosition()?.fen !== lastPosition) return;
    const width = board.offsetWidth;
    const height = board.offsetHeight;
    if (!width || !height) return;
    arrowLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const colors = ['#22b8aa', '#e4b34b', '#5e9bdf'];
    for (const [index, suggestion] of suggestions.slice(0, 3).entries()) {
      const uci = suggestion.move;
      if (!/^[a-h][1-8][a-h][1-8]/.test(uci)) continue;
      const center = square => {
        const col = square.charCodeAt(0) - 97;
        const row = 8 - Number(square[1]);
        const element = board.querySelector(`:scope > [data-row="${row}"][data-col="${col}"]`);
        return element ? { x: element.offsetLeft + element.offsetWidth / 2, y: element.offsetTop + element.offsetHeight / 2 } : null;
      };
      const from = center(uci.slice(0, 2));
      const to = center(uci.slice(2, 4));
      if (!from || !to) continue;
      
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1) continue;
      
      const size = Math.min(
        board.querySelector(':scope > [data-row][data-col]')?.offsetWidth || 48,
        60
      );
      
      const color = colors[index];
      
      const fenBoard = lastPosition.split(' ')[0];
      const ranks = fenBoard.split('/');
      
      const fromCol = uci.charCodeAt(0) - 97;
      const fromRow = 8 - Number(uci[1]);
      
      const expandedRank = ranks[fromRow]?.replace(
        /[1-8]/g,
        number => '.'.repeat(Number(number))
      );
      
      const isKnight = expandedRank?.[fromCol]?.toLowerCase() === 'n';
      
      const knightMove = isKnight &&
        (
          (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > size * 1.5) ||
          (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > size * 1.5)
        );
      
      let unitX = dx / distance;
      let unitY = dy / distance;
      let bend = null;
      
      if (knightMove) {
        if (Math.abs(dx) > Math.abs(dy)) {
          bend = { x: to.x, y: from.y };
          unitX = 0;
          unitY = Math.sign(dy);
        } else {
          bend = { x: from.x, y: to.y };
          unitX = Math.sign(dx);
          unitY = 0;
        }
      }
      
      const endX = to.x - unitX * size * 0.23;
      const endY = to.y - unitY * size * 0.23;
      
      const arrowGroup = document.createElementNS(svgNS, 'g');
      arrowGroup.setAttribute('opacity', index === 0 ? '0.65' : '0.65');
      
      const line = document.createElementNS(svgNS, 'path');
      
      const path = bend ?
        `M ${from.x} ${from.y} L ${bend.x} ${bend.y} L ${endX} ${endY}` :
        `M ${from.x} ${from.y} L ${endX} ${endY}`;
      
      line.setAttribute('d', path);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', Math.max(5, size * 0.15));
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      arrowGroup.append(line);
      
      const head = document.createElementNS(svgNS, 'polygon');
      const tipX = to.x + unitX * size * 0.12;
      const tipY = to.y + unitY * size * 0.12;
      const baseX = endX - unitX * size * 0.17;
      const baseY = endY - unitY * size * 0.17;
      const wing = size * 0.21;
      head.setAttribute('points', `${tipX},${tipY} ${baseX - unitY * wing},${baseY + unitX * wing} ${baseX + unitY * wing},${baseY - unitX * wing}`);
      head.setAttribute('fill', color);
      arrowGroup.append(head);
      arrowLayer.append(arrowGroup);
    }
  }
  const hint = document.getElementById('engine-suggestion-hint');
  const pieceSymbols = {
    white: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘' },
    black: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞' }
  };
  
  function displayMove(uci, position) {
    if (!position?.fen || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return uci;
    const [board, side] = position.fen.split(' ');
    const ranks = board.split('/');
    const expanded = ranks.map(rank => rank.replace(/[1-8]/g, n => '.'.repeat(Number(n))));
    const at = square => expanded[8 - Number(square[1])]?.[square.charCodeAt(0) - 97];
    const from = uci.slice(0, 2),
      to = uci.slice(2, 4);
    const piece = at(from)?.toLowerCase();
    if (!piece || piece === '.') return uci;
    const color = side === 'w' ? 'white' : 'black';
    if (piece === 'k' && (Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2 || at(to)?.toLowerCase() === 'r')) {
      return to.charCodeAt(0) > from.charCodeAt(0) ? 'O-O' : 'O-O-O';
    }
    const capture = at(to) !== '.' || (piece === 'p' && from[0] !== to[0]);
    const symbol = pieceSymbols[color][piece] ?? '';
    const prefix = piece === 'p' && capture ? from[0] : symbol;
    const promotion = uci[4] ? '=' + (pieceSymbols[color][uci[4]] ?? uci[4].toUpperCase()) : '';
    return `${prefix}${capture ? 'x' : ''}${to}${promotion}`;
  }
  
  const displayScore = score => {
    if (!score) return '—';
    if (score.type === 'mate') return `Mate ${score.value > 0 ? '+' : ''}${score.value}`;
    return `${score.value >= 0 ? '+' : ''}${(score.value / 100).toFixed(2)}`;
  };
  const updateDisplay = () => {
    const position = getPosition();
    const ending = position?.officialEnding;
    drawArrows();
    const main = suggestions[0]?.score ??
      (noLegalMoves ? terminalScore : null);
    
    const isCheckmate =
      noLegalMoves && main?.type === 'mate';
    
    const isStalemate =
      noLegalMoves && main?.type === 'cp' && main.value === 0;
    
    scoreElement.textContent = isCheckmate ?
      'Xeque-mate' :
      isStalemate ?
      'Empate por afogamento' :
      noLegalMoves ?
      'Partida encerrada' :
      main ?
      `Brancas ${displayScore(main)}` :
      'Analisando…';
    
    const cp = main ?
      (main.type === 'mate' ? Math.sign(main.value) * 1200 : main.value) :
      0;
    
    bar.style.width = isCheckmate ?
      (main.value > 0 ? '100%' : '0%') :
      `${Math.max(5, Math.min(95, 50 + 45 * Math.tanh(cp / 400)))}%`;
    if (ending) {
      scoreElement.textContent = ending.termination || 'Partida encerrada';
      bar.style.width = ending.result === '1-0' ? '100%' : ending.result === '0-1' ? '0%' : '50%';
    }
    movesElement.replaceChildren();
    movesTitle.hidden = noLegalMoves;
    movesElement.style.display = noLegalMoves ? 'none' : '';
    if (hint) {
      const position = getPosition();
      
      hint.textContent = noLegalMoves ?
        'Não há lances legais nesta posição.' :
        position?.canPlay && position?.fen && !position?.finished && position?.turn ?
        position?.readonly ?
        'Escolha uma das sugestões, a continuação é experimental e não altera o resultado oficial.' :
        'Escolha uma das sugestões da Engine para realizar seu próximo lance.' :
        'Sugestões disponíveis quando houver lances legais.';
    }
    if (!showAssistance) return;
    if (!suggestions.length && !noLegalMoves) {
      const loading = document.createElement('div');
      loading.className = 'engine-loading';
      loading.textContent = 'Analisando…';
      movesElement.append(loading);
    }
    for (const suggestion of suggestions) {
      const suggestionFen = lastPosition;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'engine-suggested-move';
      chip.textContent = `${displayMove(suggestion.move, getPosition())} (${displayScore(suggestion.score)})`;
      chip.disabled = !showAssistance || !getPosition()?.canPlay;
      if (getPosition()?.readonly) chip.classList.add('engine-suggestion-readonly');
      chip.addEventListener('click', () => {
        const position = getPosition();
        if (
          !showAssistance ||
          !position?.canPlay ||
          position.fen !== suggestionFen ||
          position.fen !== lastPosition ||
          busy
        ) return;
        for (const button of movesElement.querySelectorAll('button')) button.disabled = true;
        playMove(suggestion.move);
        tick();
      });
      movesElement.append(chip);
    }
    
  };
  const destroyWorker = () => {
    cancelSearch?.();
    cancelSearch = null;
    clearTimeout(readyTimer);
    clearTimeout(searchTimer);
    worker?.terminate();
    worker = null;
    ready = false;
    busy = false;
  };
  const reset = () => {
    generation++;
    destroyWorker();
    lastPosition = '';
    lastEnding = '';
    retryCount = 0;
    retryAfter = 0;
    suggestions = [];
    scores = new Map();
    noLegalMoves = false;
    terminalScore = null;
    updateDisplay();
  };
  const initialize = () => new Promise((resolve, reject) => {
    if (ready && worker) { resolve(); return; }
    destroyWorker();
    busy = true;
    const currentGeneration = generation;
    let settled = false;
    const fail = error => {
      if (settled) return;
      settled = true;
      cancelSearch = null;
      destroyWorker();
      reject(error);
    };
    cancelSearch = () => fail(new Error('Análise cancelada.'));
    worker = new Worker(workerUrl);
    worker.onerror = event => fail(new Error(event.message || 'Erro no Worker de análise.'));
    readyTimer = setTimeout(() => fail(new Error('Tempo esgotado ao iniciar a análise.')), 30000);
    worker.onmessage = event => {
      if (currentGeneration !== generation) return;
      for (const line of String(event.data).split(/\r?\n/)) {
        if (line === 'uciok') worker.postMessage('isready');
        else if (line === 'readyok' && !settled) {
          settled = true;
          cancelSearch = null;
          clearTimeout(readyTimer);
          ready = true;
          worker.postMessage('setoption name Hash value 16');
          worker.postMessage('setoption name MultiPV value 3');
          worker.postMessage('setoption name UCI_Chess960 value ' + chess960);
          worker.postMessage('setoption name UCI_LimitStrength value false');
          resolve();
        }
      }
    };
    worker.postMessage('uci');
  });
  
  async function analyze(position) {
    const token = generation;
    busy = true;
    try {
      await initialize();
      if (token !== generation || !worker) return;
      scores = new Map();
      noLegalMoves = false;
      terminalScore = null;
      await new Promise((resolve, reject) => {
        cancelSearch = () => reject(new Error('Análise cancelada.'));
        worker.onerror = event => reject(new Error(event.message || 'Erro no Worker de análise.'));
        searchTimer = setTimeout(() => reject(new Error('Análise excedeu o tempo limite.')), 12000);
        worker.onmessage = event => {
          if (token !== generation) return;
          for (const raw of String(event.data).split(/\r?\n/)) {
            const line = raw.trim();
            if (line.startsWith('info ') && !line.includes(' pv ')) {
              const score = /\bscore\s+(cp|mate)\s+(-?\d+)/.exec(line);
              
              if (score) {
                const value = Number(score[2]);
                
                if (score[1] === 'mate' && value === 0) {
                  terminalScore = {
                    type: 'mate',
                    value: position.turn === 'white' ? -1 : 1
                  };
                } else if (score[1] === 'cp' && value === 0) {
                  terminalScore = {
                    type: 'cp',
                    value: 0
                  };
                }
              }
            }
            
            if (line.startsWith('info ') && line.includes(' pv ')) {
              const pv = /\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line);
              const score = /\bscore\s+(cp|mate)\s+(-?\d+)/.exec(line);
              const rank = /\bmultipv\s+(\d+)/.exec(line);
              if (pv && score) {
                const multipv = Number(rank?.[1] || 1);
                const sign = position.turn === 'white' ? 1 : -1;
                scores.set(multipv, { move: pv[1], score: { type: score[1], value: Number(score[2]) * sign } });
              }
            } else if (line.startsWith('bestmove ')) {
              cancelSearch = null;
              clearTimeout(searchTimer);
              resolve();
              return;
            }
          }
        };
        worker.postMessage(`position fen ${position.fen}`);
        worker.postMessage('go movetime 900');
      });
      if (token !== generation || getPosition()?.fen !== position.fen) return;
      if (!scores.size && !terminalScore) throw new Error('Pesquisa sem avaliação válida.');
      noLegalMoves = scores.size === 0;
      suggestions = [...scores.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value);
      retryCount = 0;
      updateDisplay();
    } catch (error) {
      if (token === generation) {
        console.warn('[Assistência Stockfish]', error);
        destroyWorker();
        retryCount++;
        retryAfter = Date.now() + 1500;
        movesElement.replaceChildren();
        const message = document.createElement('div');
        message.className = 'engine-loading';
        message.textContent = 'Não foi possível analisar esta posição.';
        movesElement.append(message);
        if (!getPosition()?.officialEnding) scoreElement.textContent = 'Indisponível';
      }
    } finally {
      if (token === generation) busy = false;
    }
  }
  
  function tick() {
    if (!showEvaluation && !showAssistance && !showArrows) return;
    const position = getPosition();
    if (!position?.fen || position.finished) {
      if (lastPosition || lastEnding) reset();
      return;
    }
    const endingKey = position.officialEnding ? JSON.stringify(position.officialEnding) : '';
    if (position.fen !== lastPosition || endingKey !== lastEnding) {
      reset();
      lastPosition = position.fen;
      lastEnding = endingKey;
      updateDisplay();
      void analyze(position);
    } else if (!busy && retryCount > 0 && retryCount < 3 && Date.now() >= retryAfter) {
      updateDisplay();
      void analyze(position);
    } else {
      if (showArrows && suggestions.length) drawArrows();
      for (const button of movesElement.querySelectorAll('button')) button.disabled = busy || !position.canPlay;
    }
  }
  
  pollTimer = setInterval(tick, 650);
  return {
    configure({ evaluation: evalEnabled, assistance: assistEnabled, arrows: arrowsEnabled = false, variant = 'classic' }) {
      reset();
      showEvaluation = Boolean(evalEnabled);
      showAssistance = Boolean(assistEnabled);
      showArrows = Boolean(arrowsEnabled);
      chess960 = variant === 'chess960';
      panel.hidden = !showEvaluation && !showAssistance;
      evaluation.hidden = !showEvaluation;
      assistance.hidden = !showAssistance;
      tick();
    },
    reset,
    destroy() {
      clearInterval(pollTimer);
      reset();
      arrowLayer.remove();
    }
  };
}
