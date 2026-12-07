// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Gerencia pré-movimentos consecutivos sem alterar o tabuleiro oficial
export function createPremove({
  board,
  canQueue,
  getColor,
  execute,
  isValidTarget,
  onInvalid,
  onDiagnostic = () => {},
  canCastlePremove = () => false,
  getChess960CastleOrigins = () => null
}) {
  const moves = [];
  let origin = null;
  
  // Gera um identificador a partir das coordenadas de uma casa
  const id = ({ row, col }) => `${row},${col}`;
  
  // Verifica se duas posições possuem as mesmas coordenadas
  const same = (a, b) =>
    !!a && !!b &&
    a.row === b.row &&
    a.col === b.col;
  
  // Verifica se uma posição está dentro dos limites do tabuleiro
  const inside = p =>
    p.row >= 0 && p.row < 8 &&
    p.col >= 0 && p.col < 8;
  
  // Localiza uma casa do tabuleiro pelas coordenadas
  const square = (row, col) =>
    board.querySelector(
      `:scope > [data-row="${row}"][data-col="${col}"]`
    );
  
  // Remove os destaques visuais dos pré-movimentos
  function clearMarks() {
    board.querySelectorAll(
      '.premove-origin, .premove-target, .premove-piece'
    ).forEach(el => {
      el.classList.remove(
        'premove-origin',
        'premove-target',
        'premove-piece'
      );
      el.style.removeProperty('--premove-opacity');
    });
  }
  
  // Remove as projeções visuais e restaura a visibilidade das peças reais
  function clearVisual() {
    board.querySelectorAll('.premove-visual').forEach(el => el.remove());
    board.querySelectorAll('.premove-real-hidden').forEach(el => {
      el.classList.remove('premove-real-hidden');
      el.style.removeProperty('visibility');
    });
  }
  
  // Limpa a fila de pré-movimentos e seus elementos visuais
  function clear() {
    if (moves.length) onDiagnostic('premove-clear', { count: moves.length });
    moves.length = 0;
    origin = null;
    clearVisual();
    clearMarks();
  }
  
  // Mapeia as peças reais e suas posições atuais no tabuleiro
  function physicalPieces() {
    const map = new Map();
    
    board.querySelectorAll(
      ':scope > [data-row][data-col]'
    ).forEach(cell => {
      const element = cell.querySelector(
        ':scope > .chess-piece'
      );
      
      if (!element) return;
      
      const pos = {
        row: Number(cell.dataset.row),
        col: Number(cell.dataset.col)
      };
      
      map.set(id(pos), {
        color: element.classList.contains('white') ?
          'white' : 'black',
        type: (element.dataset.type || '')
          .toLowerCase()
          .split('-')[0],
        element,
        original: pos
      });
    });
    
    return map;
  }
  
  // Identifica o roque previsto na projeção, incluindo as posições do rei e da torre
  function castleInfo(from, to, map) {
    const piece = map.get(id(from));
    if (!piece || piece.type !== 'king' || piece.color !== getColor()) return null;
    const home = piece.color === 'white' ? 7 : 0;
    if (from.row !== home || to.row !== home) return null;
    
    const origins = getChess960CastleOrigins(piece.color);
    if (origins) {
      // Chess960: premove de roque aceita torre ou destino do rei, mesmo com caminho ocupado
      if (from.col !== origins.kingCol) return null;
      const kingSideRook = { row: home, col: origins.rookKingCol };
      const queenSideRook = { row: home, col: origins.rookQueenCol };
      
      const side = to.col === origins.rookKingCol ? 'short' :
        to.col === origins.rookQueenCol ? 'long' :
        to.col === 6 ? 'short' :
        to.col === 2 ? 'long' : null;
      if (!side || !canCastlePremove(piece.color, side)) return null;
      const rookFrom = side === 'short' ? kingSideRook : queenSideRook;
      const rook = map.get(id(rookFrom));
      const expected = `Rook-${side === 'short' ? 'K' : 'Q'}-${piece.color === 'white' ? 'W' : 'B'}`;
      if (!rook || rook.color !== piece.color ||
        rook.element.dataset.type !== expected ||
        rook.element.classList.contains('promoted')) return null;
      return {
        side,
        kingTo: { row: home, col: side === 'short' ? 6 : 2 },
        rookFrom,
        rookTo: { row: home, col: side === 'short' ? 5 : 3 }
      };
    }
    
    if (from.col !== 4 || (to.col !== 6 && to.col !== 2)) return null;
    const side = to.col === 6 ? 'short' : 'long';
    const rookFrom = { row: home, col: side === 'short' ? 7 : 0 };
    const rookTo = { row: home, col: side === 'short' ? 5 : 3 };
    const rook = map.get(id(rookFrom));
    if (!rook || rook.color !== piece.color || rook.type !== 'rook') return null;
    if (!canCastlePremove(piece.color, side)) return null;
    return { side, kingTo: { ...to }, rookFrom, rookTo };
  }
  
  // Projeta os pré-movimentos sobre as peças sem modificar o tabuleiro oficial
  function projected() {
    const map = physicalPieces();
    for (const move of moves) {
      const piece = map.get(id(move.from));
      if (!piece) continue;
      const castle = move.castle || castleInfo(move.from, move.to, map);
      if (castle) {
        const rook = map.get(id(castle.rookFrom));
        
        // Remove rei e torre antes de reposicioná-los para suportar o roque Chess960
        map.delete(id(move.from));
        map.delete(id(castle.rookFrom));
        map.set(id(castle.kingTo), piece);
        map.set(id(castle.rookTo), rook);
      } else {
        map.delete(id(move.from));
        map.set(id(move.to), piece);
      }
    }
    return map;
  }
  
  // Permite selecionar peças próprias nas posições projetadas
  function selectPosition(pos) {
    const map = projected();
    
    if (map.get(id(pos))?.color === getColor()) {
      return { ...pos };
    }
    
    return null;
  }
  
  // Verifica a movimentação de uma peça considerando a posição projetada
  function legalProjected(from, to, map) {
    if (!inside(from) || !inside(to)) return false;
    if (same(from, to)) return Boolean(castleInfo(from, to, map));
    
    const piece = map.get(id(from));
    
    if (!piece || piece.color !== getColor()) {
      return false;
    }
    
    const target = map.get(id(to));
    
    // Permite selecionar a torre aliada como destino do roque Chess960
    if (castleInfo(from, to, map)) return true;
    if (target?.color === piece.color) {
      return false;
    }
    
    const dr = to.row - from.row;
    const dc = to.col - from.col;
    const ad = Math.abs(dr);
    const ac = Math.abs(dc);
    const type = piece.type;
    
    if (type === 'knight') {
      return ad * ac === 2;
    }
    
    if (type === 'king') {
      return Boolean(castleInfo(from, to, map)) || Math.max(ad, ac) === 1;
    }
    
    if (type === 'pawn') {
      const forward = piece.color === 'white' ? -1 : 1;
      
      if (dc === 0 && !target) {
        if (dr === forward) return true;
        
        if (
          dr === 2 * forward &&
          from.row === (forward === -1 ? 6 : 1)
        ) {
          return !map.has(id({
            row: from.row + forward,
            col: from.col
          }));
        }
      }
      
      return ac === 1 && dr === forward;
    }
    
    const diagonal = ad === ac && ad > 0;
    const straight = (dr === 0) !== (dc === 0);
    
    if (type === 'bishop' && !diagonal) return false;
    
    if (type.startsWith('rook') && !straight) {
      return false;
    }
    
    if (
      type === 'queen' &&
      !diagonal &&
      !straight
    ) return false;
    
    if (
      type !== 'bishop' &&
      !type.startsWith('rook') &&
      type !== 'queen'
    ) return false;
    
    const sr = Math.sign(dr);
    const sc = Math.sign(dc);
    
    for (
      let row = from.row + sr, col = from.col + sc; row !== to.row || col !== to.col; row += sr, col += sc
    ) {
      if (map.has(id({ row, col }))) {
        return false;
      }
    }
    
    return true;
  }
  
  // Prepara recaptura se o adversário capturar a peça aliada
  function conditionalRecapture(from, to, map) {
    const piece = map.get(id(from));
    const occupant = map.get(id(to));
    if (!piece || piece.color !== getColor() ||
      !occupant || occupant.color !== piece.color) return false;
    
    const hypothetical = new Map(map);
    hypothetical.delete(id(to));
    return legalProjected(from, to, hypothetical);
  }
  
  // Identifica uma captura condicional de peão em uma casa vazia
  function conditionalPawnCapture(from, to, map) {
    const pawn = map.get(id(from));
    if (!pawn || pawn.type !== 'pawn' || pawn.color !== getColor() ||
      map.has(id(to))) return false;
    return to.row - from.row === (pawn.color === 'white' ? -1 : 1) &&
      Math.abs(to.col - from.col) === 1;
  }
  
  // Permite preparar captura deslizante com caminho ainda bloqueado
  function conditionalBlockedCapture(from, to, map) {
    const piece = map.get(id(from));
    const target = map.get(id(to));
    
    if (!piece || piece.color !== getColor()) return false;
    if (!target || target.color === piece.color) return false;
    
    const dr = to.row - from.row;
    const dc = to.col - from.col;
    
    const diagonal = Math.abs(dr) === Math.abs(dc) && dr !== 0;
    const straight = (dr === 0) !== (dc === 0);
    
    if (
      !(piece.type === 'queen' && (diagonal || straight)) &&
      !(piece.type === 'bishop' && diagonal) &&
      !(piece.type === 'rook' && straight)
    ) return false;
    
    const hypothetical = new Map(map);
    const sr = Math.sign(dr);
    const sc = Math.sign(dc);
    
    for (
      let row = from.row + sr, col = from.col + sc; row !== to.row || col !== to.col; row += sr, col += sc
    ) {
      hypothetical.delete(id({ row, col }));
    }
    
    return legalProjected(from, to, hypothetical);
  }
  
  // Valida um pré-movimento considerando a fila e as capturas condicionais
  function valid(from, to) {
    const map = projected();
    if (
      conditionalRecapture(from, to, map) ||
      conditionalBlockedCapture(from, to, map)
    ) return true;
    if (!moves.length) {
      return Boolean(castleInfo(from, to, map)) ||
        conditionalPawnCapture(from, to, map) ||
        isValidTarget(from, to);
    }
    return legalProjected(from, to, map);
  }
  
  // Atualiza as peças projetadas sem duplicar suas representações visuais
  function renderVisual() {
    clearVisual();
    if (!moves.length) return;
    const real = physicalPieces();
    const future = projected();
    const futureByElement = new Map();
    for (const [key, piece] of future) futureByElement.set(piece.element, key);
    
    for (const [key, piece] of real) {
      if (futureByElement.get(piece.element) !== key) {
        piece.element.classList.add('premove-real-hidden');
        piece.element.style.setProperty('visibility', 'hidden', 'important');
      }
    }
    
    for (const [key, piece] of future) {
      if (real.get(key)?.element === piece.element) continue;
      const [row, col] = key.split(',').map(Number);
      const cell = square(row, col);
      if (!cell) continue;
      const wrapper = document.createElement('div');
      wrapper.className = 'premove-visual';
      const visual = document.createElement('div');
      visual.className = 'premove-visual-piece';
      visual.dataset.row = String(row);
      visual.dataset.col = String(col);
      visual.dataset.color = piece.color;
      const image = piece.element.querySelector('img');
      if (image) {
        const picture = document.createElement('img');
        picture.src = image.src;
        picture.alt = image.alt || '';
        picture.draggable = false;
        visual.append(picture);
      }
      wrapper.append(visual);
      cell.append(wrapper);
    }
  }
  
  // Atualiza os destaques e a intensidade visual dos pré-movimentos
  function mark() {
    clearMarks();
    renderVisual();
    
    const intensity = new Map();
    
    for (const move of moves) {
      for (const pos of [move.from, move.to]) {
        const key = id(pos);
        intensity.set(key, (intensity.get(key) || 0) + 1);
      }
    }
    
    for (const [key, count] of intensity) {
      const [row, col] = key.split(',').map(Number);
      const cell = square(row, col);
      
      if (!cell) continue;
      
      cell.classList.add('premove-target');
      
      const opacity = Math.min(0.15 + (count - 1) * 0.10, 0.80);
      
      cell.style.setProperty('--premove-opacity', opacity);
    }
  }
  
  // Adiciona um pré-movimento válido à fila de execução
  function queue(from, to) {
    if (!valid(from, to)) {
      const hadPremoves = moves.length > 0;
      
      if (hadPremoves) clear();
      
      onInvalid?.();
      return false;
    }
    
    const map = projected();
    moves.push({
      from: { ...from },
      to: { ...to },
      castle: castleInfo(from, to, map),
      conditionalRecapture: conditionalRecapture(from, to, map),
      conditionalBlockedCapture: conditionalBlockedCapture(from, to, map)
    });
    
    origin = null;
    mark();
    
    return true;
  }
  
  // Processa a seleção de origem e destino dos pré-movimentos
  function handlePosition(pos) {
    const selected = selectPosition(pos);
    
    if (!origin) {
      if (selected) {
        origin = selected;
        mark();
      }
      
      return;
    }
    
    if (
      same(origin, pos) ||
      (selected && same(origin, selected))
    ) {
      origin = null;
      mark();
      return;
    }
    
    if (valid(origin, pos)) {
      queue(origin, pos);
      return;
    }
    
    if (selected) {
      origin = selected;
      mark();
      return;
    }
    
    if (moves.length > 0) {
      clear();
    }
    
    onInvalid?.();
  }
  
  let visualDrag = null;
  let suppressVisualClick = false;
  
  board.addEventListener('pointerdown', event => {
  suppressVisualClick = false;

  if (!canQueue() || event.button !== 0) return;
    const visual = event.target.closest('.premove-visual-piece');
    if (!visual || !board.contains(visual)) return;
    
    visualDrag = {
      pointerId: event.pointerId,
      from: { row: Number(visual.dataset.row), col: Number(visual.dataset.col) },
      startX: event.clientX,
      startY: event.clientY,
      moved: false
    };
    
    event.stopImmediatePropagation();
  }, true);
  
  document.addEventListener('pointermove', event => {
    if (!visualDrag || event.pointerId !== visualDrag.pointerId) return;
    if (Math.hypot(event.clientX - visualDrag.startX,
        event.clientY - visualDrag.startY) >= 6) {
      visualDrag.moved = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true, passive: false });
  
  document.addEventListener('pointerup', event => {
    if (!visualDrag || event.pointerId !== visualDrag.pointerId) return;
    const drag = visualDrag;
    visualDrag = null;
    if (!drag.moved) return;
    
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const cell = target?.closest('#chessboard > [data-row][data-col]') ||
      target?.closest('#chessboard [data-row][data-col]')
      ?.closest('#chessboard > [data-row][data-col]');
    if (cell && board.contains(cell)) {
      queueDrag(drag.from, {
        row: Number(cell.dataset.row),
        col: Number(cell.dataset.col)
      });
    } else {
      clear();
      onInvalid?.();
    }
    
    suppressVisualClick = true;
    event.stopImmediatePropagation();
  }, true);
  
  document.addEventListener('pointercancel', event => {
    if (visualDrag?.pointerId === event.pointerId) visualDrag = null;
  }, true);
  
  board.addEventListener('click', event => {
    if (!suppressVisualClick) return;
    suppressVisualClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  
  board.addEventListener('click', event => {
    if (!canQueue()) return;
    
    let cell = event.target;
    
    while (cell && cell.parentElement !== board) {
      cell = cell.parentElement;
    }
    
    if (
      !cell ||
      cell.parentElement !== board ||
      !cell.hasAttribute('data-row')
    ) return;
    
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    
    handlePosition({
      row: Number(cell.dataset.row),
      col: Number(cell.dataset.col)
    });
  }, true);
  
  // Registra um pré-movimento realizado por arraste
  function queueDrag(from, to) {
    if (!canQueue()) return false;
    
    const selected = selectPosition(from);
    
    if (!selected) {
      return false;
    }
    
    const map = projected();
    const king = map.get(id(selected));
    const target = map.get(id(to));
    let destination = to;
    if (!getChess960CastleOrigins() &&
      king?.type === 'king' && king.color === getColor() &&
      target?.type === 'rook' && target.color === king.color &&
      !target.element.classList.contains('promoted')) {
      const home = king.color === 'white' ? 7 : 0;
      const side = to.col === 7 ? 'short' : to.col === 0 ? 'long' : null;
      const expected = `Rook-${side === 'short' ? 'K' : 'Q'}-${king.color === 'white' ? 'W' : 'B'}`;
      if (side && selected.row === home && selected.col === 4 &&
        to.row === home && target.element.dataset.type === expected &&
        canCastlePremove(king.color, side)) {
        destination = { row: home, col: side === 'short' ? 6 : 2 };
      }
    }
    
    if (same(selected, destination) && !castleInfo(selected, destination, map)) {
      origin = null;
      mark();
      return true;
    }
    
    queue(selected, destination);
    return true;
  }
  
  // Executa apenas o primeiro pré-movimento da fila
  function flush() {
    if (!moves.length) return;
    
    const next = moves.shift();
    onDiagnostic('premove-flush', { from: next.from, to: next.to, remaining: moves.length });
    origin = null;
    
    clearVisual();
    let success = false;
    
    try {
      success = execute(
        next.from,
        next.to,
        next.castle,
        next.conditionalBlockedCapture
      );
    } catch (error) {
      console.error('Erro ao executar premove:', error);
    }
    
    if (success === false || success == null) {
      onDiagnostic('premove-cancelled', { from: next.from, to: next.to, remaining: moves.length });
      clear();
      return;
    }
    
    mark();
  }
  
  // Remove as projeções antes da atualização das peças pelo Firebase
  function suspendVisual() {
    clearVisual();
  }
  
  // Atualiza as projeções e os destaques dos pré-movimentos
  function refreshVisual() {
    mark();
  }
  
  return {
    clear,
    flush,
    queueDrag,
    canQueue,
    suspendVisual,
    refreshVisual
  };
}
