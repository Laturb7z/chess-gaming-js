// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { planChess960Castle, applyChess960Castle } from './chess960.js';
import { createChess960AttackEvaluator } from './chess960Attack.js';

// Integra o roque Chess960 ao DOM, execute() recebe lances validados
export function createChess960CastlingAdapter({ squareAt, rights }) {
  if (typeof squareAt !== 'function' || typeof rights !== 'function') {
    throw new TypeError('Os callbacks squareAt e rights são obrigatórios.');
  }
  const at = (row, col) => squareAt(row, col)?.querySelector(':scope > .chess-piece') ?? null;
  const attacked = createChess960AttackEvaluator(at);

  function plan(color, side) {
    if (!['white', 'black'].includes(color) || !['king', 'queen'].includes(side)) return null;
    const row = color === 'white' ? 7 : 0;
    const suffix = color === 'white' ? 'W' : 'B';
    let kingCol = -1;
    let rookCol = -1;
    for (let col = 0; col < 8; col++) {
      const piece = at(row, col);
      if (piece?.dataset.type === `King-${suffix}`) kingCol = col;
      if (piece?.dataset.type === `Rook-${side === 'king' ? 'K' : 'Q'}-${suffix}` &&
        !piece.classList.contains('promoted')) rookCol = col;
    }
    const flags = rights(color, side);
    if (!flags || kingCol < 0 || rookCol < 0) return null;
    return planChess960Castle({
      color, side, kingCol, rookCol, at, attacked,
      kingHasMoved: Boolean(flags.kingMoved), rookHasMoved: Boolean(flags.rookMoved)
    });
  }

  function execute(validatedPlan) {
    return applyChess960Castle(validatedPlan, squareAt);
  }
  return { plan, execute };
}

// Seleciona um plano de roque do Chess960 sem alterar o tabuleiro
export function selectChess960CastlePlan({ piece, row, col, variant, castling }) {
  if (variant !== 'chess960' || !piece?.dataset?.type?.startsWith('King-')) return null;

  const color = piece.classList.contains('white') ? 'white' : 'black';
  if (row !== (color === 'white' ? 7 : 0)) return null;

  const side = col === 6 ? 'king' : col === 2 ? 'queen' : null;
  if (!side) return null;

  const plan = castling.plan(color, side);
  return plan && plan.king === piece ? plan : null;
}

// Revoga o roque ao capturar torre original do Chess960, ignora torres promovidas
export function capturedOriginalRookRight(piece, row, variant = 'classic') {
  if (!piece || piece.classList?.contains('promoted')) return null;
  const match = /^Rook-([KQ])-([WB])$/.exec(piece.dataset?.type ?? '');
  if (!match) return null;
  const color = match[2] === 'W' ? 'white' : 'black';
  const homeRow = color === 'white' ? 7 : 0;
  if (row !== homeRow) return null;
  if (variant === 'classic') {
    const originalFile = match[1] === 'K' ? 7 : 0;
    if (Number(piece.dataset.col) !== originalFile) return null;
  }
  return `${match[2]}${match[1]}rookMoved`;
}

// No UCI do Chess960, o roque é representado pela origem do rei e pela origem da torre
export function normalizeChess960UciMove(move, at) {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error('Lance UCI inválido');
  if (typeof at !== 'function') throw new TypeError('Leitor de tabuleiro obrigatório');
  const from = move.slice(0, 2), to = move.slice(2, 4);
  const king = at(from), rook = at(to);
  if (!king || !rook || !/^King-/.test(king.dataset?.type || '') || !/^Rook-[KQ]-/.test(rook.dataset?.type || '')) {
    return { move, castle: null };
  }
  const kingColor = king.classList.contains('white') ? 'white' : 'black';
  if (!rook.classList.contains(kingColor) || from[1] !== to[1]) return { move, castle: null };
  const side = to.charCodeAt(0) > from.charCodeAt(0) ? 'king' : 'queen';
  if (rook.dataset.type !== `Rook-${side === 'king' ? 'K' : 'Q'}-${kingColor === 'white' ? 'W' : 'B'}`) return { move, castle: null };
  return { move, castle: { side, kingFrom: from, rookFrom: to, kingTo: `${side === 'king' ? 'g' : 'c'}${from[1]}` } };
}
