// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Validador de lances sem DOM, usado no PvP online para que cada cliente confira os estados do adversário
import { getChess960Position } from '../chess960/chess960.js';

const KIND = { Pawn: 'P', Knight: 'N', Bishop: 'B', Rook: 'R', Queen: 'Q', King: 'K' };
const KIND_NAME = { P: 'Pawn', N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King' };
const PROMOTIONS = ['Q', 'R', 'B', 'N'];
const KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTHOGONALS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export const otherColor = color => color === 'white' ? 'black' : 'white';
const homeRow = color => color === 'white' ? 7 : 0;
const inside = (row, col) => row >= 0 && row < 8 && col >= 0 && col < 8;
const at = (board, row, col) => inside(row, col) ? board[row][col] : null;

// Converte o tipo usado pelo jogo (ex.: "Rook-K-W", "Pawn") para a letra da peça
export function kindFromType(type) {
  return typeof type === 'string' ? KIND[type.split('-')[0]] ?? null : null;
}

// Cria a posição inicial da variante, 518 é o xadrez clássico
export function createStartPosition(variant = 'classic', index = 518) {
  const setup = getChess960Position(variant === 'chess960' ? index : 518);
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const rookFile = { K: 7, Q: 0 };
  let kingFile = 4;
  setup.forEach((name, col) => {
    const kind = KIND[name.split('-')[0]];
    board[0][col] = { k: kind, c: 'black' };
    board[7][col] = { k: kind, c: 'white' };
    board[1][col] = { k: 'P', c: 'black' };
    board[6][col] = { k: 'P', c: 'white' };
    if (name === 'Rook-K') rookFile.K = col;
    if (name === 'Rook-Q') rookFile.Q = col;
    if (name === 'King') kingFile = col;
  });
  const start = {
    board,
    turn: 'white',
    ep: null,
    moved: {
      white: { king: false, K: false, Q: false },
      black: { king: false, K: false, Q: false }
    },
    rookFile,
    kingFile,
    halfmove: 0,
    ply: 0,
    history: [],
    variant: variant === 'chess960' ? 'chess960' : 'classic'
  };
  start.history = [positionKey(start)];
  return start;
}

function findKing(board, color) {
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.k === 'K' && piece.c === color) return [row, col];
    }
  }
  return null;
}

// Informa se a casa é atacada por peças da cor atacante
export function isAttacked(board, row, col, by) {
  const pawnRow = by === 'white' ? row + 1 : row - 1;
  for (const dc of [-1, 1]) {
    const piece = at(board, pawnRow, col + dc);
    if (piece && piece.c === by && piece.k === 'P') return true;
  }
  for (const [dr, dc] of KNIGHT_STEPS) {
    const piece = at(board, row + dr, col + dc);
    if (piece && piece.c === by && piece.k === 'N') return true;
  }
  for (const [dr, dc] of KING_STEPS) {
    const piece = at(board, row + dr, col + dc);
    if (piece && piece.c === by && piece.k === 'K') return true;
  }
  const slide = (steps, kinds) => {
    for (const [dr, dc] of steps) {
      let r = row + dr, c = col + dc;
      while (inside(r, c)) {
        const piece = board[r][c];
        if (piece) {
          if (piece.c === by && kinds.includes(piece.k)) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }
    return false;
  };
  return slide(DIAGONALS, 'BQ') || slide(ORTHOGONALS, 'RQ');
}

export function isInCheck(pos, color = pos.turn) {
  const king = findKing(pos.board, color);
  return king ? isAttacked(pos.board, king[0], king[1], otherColor(color)) : false;
}

function pseudoMoves(pos) {
  const { board, turn } = pos;
  const enemy = otherColor(turn);
  const moves = [];
  const add = (from, to, extra = {}) => moves.push({ from, to, ...extra });

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (!piece || piece.c !== turn) continue;
      const from = [row, col];

      if (piece.k === 'P') {
        const dir = turn === 'white' ? -1 : 1;
        const start = turn === 'white' ? 6 : 1;
        const last = turn === 'white' ? 0 : 7;
        const push = (to, extra = {}) => {
          if (to[0] === last) PROMOTIONS.forEach(promo => add(from, to, { ...extra, promo }));
          else add(from, to, extra);
        };
        if (inside(row + dir, col) && !board[row + dir][col]) {
          push([row + dir, col]);
          if (row === start && !board[row + 2 * dir][col]) add(from, [row + 2 * dir, col], { double: true });
        }
        for (const dc of [-1, 1]) {
          const target = at(board, row + dir, col + dc);
          if (target && target.c === enemy) push([row + dir, col + dc]);
          else if (!target && pos.ep && pos.ep.row === row + dir && pos.ep.col === col + dc &&
            at(board, row, col + dc)?.k === 'P' && at(board, row, col + dc)?.c === enemy) {
            add(from, [row + dir, col + dc], { ep: true });
          }
        }
      } else if (piece.k === 'N' || piece.k === 'K') {
        for (const [dr, dc] of piece.k === 'N' ? KNIGHT_STEPS : KING_STEPS) {
          const r = row + dr, c = col + dc;
          if (!inside(r, c)) continue;
          const target = board[r][c];
          if (!target || target.c === enemy) add(from, [r, c]);
        }
      } else {
        const steps = piece.k === 'B' ? DIAGONALS : piece.k === 'R' ? ORTHOGONALS : [...DIAGONALS, ...ORTHOGONALS];
        for (const [dr, dc] of steps) {
          let r = row + dr, c = col + dc;
          while (inside(r, c)) {
            const target = board[r][c];
            if (!target) add(from, [r, c]);
            else {
              if (target.c === enemy) add(from, [r, c]);
              break;
            }
            r += dr;
            c += dc;
          }
        }
      }
    }
  }
  return moves.concat(castlingMoves(pos));
}

// Roque clássico e Chess960: rei termina em g/c e a torre em f/d
function castlingMoves(pos) {
  const { board, turn, moved, rookFile, kingFile } = pos;
  const row = homeRow(turn);
  const enemy = otherColor(turn);
  const result = [];
  if (moved[turn].king) return result;
  const king = at(board, row, kingFile);
  if (!king || king.k !== 'K' || king.c !== turn) return result;
  if (isAttacked(board, row, kingFile, enemy)) return result;

  for (const side of ['K', 'Q']) {
    if (moved[turn][side]) continue;
    const rookCol = rookFile[side];
    const rook = at(board, row, rookCol);
    if (!rook || rook.k !== 'R' || rook.c !== turn) continue;
    if (side === 'K' ? rookCol <= kingFile : rookCol >= kingFile) continue;
    const kingTo = side === 'K' ? 6 : 2;
    const rookTo = side === 'K' ? 5 : 3;
    const free = (a, b) => {
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) {
        if (c !== kingFile && c !== rookCol && board[row][c]) return false;
      }
      return true;
    };
    if (!free(kingFile, kingTo) || !free(rookCol, rookTo)) continue;
    let safe = true;
    const step = Math.sign(kingTo - kingFile);
    for (let c = kingFile; c !== kingTo + step && step !== 0; c += step) {
      if (isAttacked(board, row, c, enemy)) { safe = false; break; }
    }
    if (!safe) continue;
    result.push({ from: [row, kingFile], to: [row, kingTo], castle: side, rookFrom: [row, rookCol], rookTo: [row, rookTo] });
  }
  return result;
}

// Aplica o lance sem registrar histórico, usado na geração de lances legais e no perft
export function applyMoveRaw(pos, move) {
  const board = pos.board.map(row => row.slice());
  const moved = {
    white: { ...pos.moved.white },
    black: { ...pos.moved.black }
  };
  const mover = pos.turn;
  const enemy = otherColor(mover);
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const piece = board[fr][fc];
  const captured = move.ep ? board[fr][tc] : board[tr][tc];

  if (move.castle) {
    const [rr, rc] = move.rookFrom;
    const [, rtc] = move.rookTo;
    const rook = board[rr][rc];
    board[fr][fc] = null;
    board[rr][rc] = null;
    board[tr][tc] = piece;
    board[rr][rtc] = rook;
  } else {
    if (move.ep) board[fr][tc] = null;
    board[fr][fc] = null;
    board[tr][tc] = move.promo ? { k: move.promo, c: mover, promoted: true } : piece;
  }

  if (piece.k === 'K') moved[mover].king = true;
  if (move.castle) moved[mover][move.castle] = true;
  if (piece.k === 'R' && fr === homeRow(mover)) {
    if (fc === pos.rookFile.K) moved[mover].K = true;
    if (fc === pos.rookFile.Q) moved[mover].Q = true;
  }
  if (captured && captured.k === 'R' && tr === homeRow(enemy)) {
    if (tc === pos.rookFile.K) moved[enemy].K = true;
    if (tc === pos.rookFile.Q) moved[enemy].Q = true;
  }

  return {
    ...pos,
    board,
    turn: enemy,
    moved,
    ep: move.double ? { row: (fr + tr) / 2, col: fc, pawnRow: tr, pawnCol: tc } : null,
    halfmove: piece.k === 'P' || captured ? 0 : pos.halfmove + 1
  };
}

// Gera os lances legais da posição
export function legalMoves(pos) {
  const mover = pos.turn;
  const enemy = otherColor(mover);
  return pseudoMoves(pos).filter(move => {
    const next = applyMoveRaw(pos, move);
    const king = findKing(next.board, mover);
    return king && !isAttacked(next.board, king[0], king[1], enemy);
  });
}

// Direitos de roque no mesmo formato da chave de posição do jogo (coluna da torre ou false)
function castlingRights(pos) {
  return ['white', 'black'].flatMap(color => ['K', 'Q'].map(side => {
    if (pos.moved[color].king || pos.moved[color][side]) return false;
    const row = homeRow(color);
    const king = at(pos.board, row, pos.kingFile);
    const rook = at(pos.board, row, pos.rookFile[side]);
    return king?.k === 'K' && king.c === color && rook?.k === 'R' && rook.c === color ?
      pos.rookFile[side] : false;
  }));
}

export function positionKey(pos) {
  const pieces = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = pos.board[row][col];
      if (piece) pieces.push(`${row}${col}${piece.c[0]}${piece.k}`);
    }
  }
  const enPassant = pos.ep && legalMoves(pos).some(move => move.ep) ? `${pos.ep.row},${pos.ep.col}` : '-';
  return `${pieces.join('.')}|${pos.turn}|${castlingRights(pos).join(',')}|${enPassant}`;
}

// Lance legal aplicado de fato: atualiza ply e histórico de posições
export function advance(pos, move) {
  const base = pos.history.length ? pos.history : [positionKey(pos)];
  const next = applyMoveRaw(pos, move);
  next.ply = pos.ply + 1;
  next.history = [...base, positionKey(next)];
  return next;
}

export function repetitionCount(pos) {
  const key = positionKey(pos);
  const history = pos.history.length ? pos.history : [key];
  return history.filter(item => item === key).length;
}

// Mesma regra do jogo: sem peças além dos reis, um único cavalo/bispo ou apenas bispos de mesma cor de casa
function insufficientMaterial(board) {
  const rest = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.k !== 'K') rest.push({ ...piece, row, col });
    }
  }
  if (rest.length === 0) return true;
  if (rest.length === 1) return rest[0].k === 'B' || rest[0].k === 'N';
  if (rest.every(piece => piece.k === 'B')) {
    const shade = (rest[0].row + rest[0].col) % 2;
    return rest.every(piece => (piece.row + piece.col) % 2 === shade);
  }
  return false;
}

// Resultado que o próprio tabuleiro impõe, na mesma ordem de avaliação do jogo
export function boardOutcome(pos) {
  const hasMoves = legalMoves(pos).length > 0;
  const check = isInCheck(pos);
  if (!hasMoves && check) return { over: true, result: pos.turn === 'white' ? '0-1' : '1-0', reason: 'checkmate' };
  if (!hasMoves) return { over: true, result: '1/2-1/2', reason: 'stalemate' };
  if (insufficientMaterial(pos.board)) return { over: true, result: '1/2-1/2', reason: 'insufficient' };
  if (pos.halfmove >= 150) return { over: true, result: '1/2-1/2', reason: 'seventyfive' };
  if (repetitionCount(pos) >= 5) return { over: true, result: '1/2-1/2', reason: 'fivefold' };
  return { over: false, result: '*', reason: null };
}

// Empates que um jogador pode reivindicar, não terminam a partida sozinhos
export function claimableDraw(pos) {
  return pos.halfmove >= 100 || repetitionCount(pos) >= 3;
}

const sortedPieceKeys = list => list.map(item => `${item.row}${item.col}${item.c[0]}${item.k}`).sort().join('.');

function boardKeys(board) {
  const list = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) list.push({ row, col, c: piece.c, k: piece.k });
    }
  }
  return sortedPieceKeys(list);
}

// Converte as peças do snapshot em chaves comparáveis, devolve null se o snapshot for malformado
function snapshotKeys(pieces) {
  if (!Array.isArray(pieces) || pieces.length > 32) return null;
  const list = [];
  const used = new Set();
  for (const item of pieces) {
    const kind = kindFromType(item?.type);
    const row = Number(item?.row), col = Number(item?.col);
    if (!kind || !Number.isInteger(row) || !Number.isInteger(col) || !inside(row, col)) return null;
    if (item.color !== 'white' && item.color !== 'black') return null;
    if (used.has(`${row},${col}`)) return null;
    used.add(`${row},${col}`);
    list.push({ row, col, c: item.color, k: kind });
  }
  return sortedPieceKeys(list);
}

// Procura o lance legal que leva da posição ao snapshot recebido
export function findMoveToSnapshot(pos, snapshot) {
  const target = snapshotKeys(snapshot?.pieces);
  if (target === null) return { ok: false, reason: 'pecas-invalidas' };
  if (snapshot.currentPlayer !== otherColor(pos.turn)) return { ok: false, reason: 'turno-invalido' };
  for (const move of legalMoves(pos)) {
    const next = applyMoveRaw(pos, move);
    if (boardKeys(next.board) === target) return { ok: true, move };
  }
  return { ok: false, reason: 'lance-ilegal' };
}

// Confere um snapshot que deve ser sucessor legal da posição e valida o resultado declarado
export function validateSuccessor(pos, snapshot, { expiredSides = [] } = {}) {
  const found = findMoveToSnapshot(pos, snapshot);
  if (!found.ok) return found;
  const next = advance(pos, found.move);
  const verdict = checkClaimedResult(next, snapshot, expiredSides);
  if (!verdict.ok) return verdict;
  return { ok: true, next, move: found.move };
}

// O resultado declarado só vale se o tabuleiro, o relógio local ou uma reivindicação real o justificarem
export function checkClaimedResult(pos, snapshot, expiredSides = []) {
  const claimed = snapshot?.gameOver === true;
  if (!claimed) return { ok: true };
  const result = snapshot.gameResult;
  if (!['1-0', '0-1', '1/2-1/2'].includes(result)) return { ok: false, reason: 'resultado-invalido' };
  const outcome = boardOutcome(pos);
  if (outcome.over && outcome.result === result) return { ok: true };
  if (result === '1/2-1/2') {
    if (claimableDraw(pos) || expiredSides.length) return { ok: true };
  } else {
    const loser = result === '1-0' ? 'black' : 'white';
    if (expiredSides.includes(loser)) return { ok: true };
  }
  return { ok: false, reason: 'resultado-nao-justificado' };
}

// Valores de roque e en passant derivados dos lances validados, no formato usado pelo jogo
export function derivedGameFlags(pos) {
  return {
    WkingMoved: pos.moved.white.king,
    BkingMoved: pos.moved.black.king,
    WKrookMoved: pos.moved.white.K,
    WQrookMoved: pos.moved.white.Q,
    BKrookMoved: pos.moved.black.K,
    BQrookMoved: pos.moved.black.Q,
    enPassantTarget: pos.ep ? { ...pos.ep } : null,
    halfmoveClock: pos.halfmove
  };
}

// Confere que o snapshot inicial corresponde à posição inicial da variante
export function matchesStartPosition(pos, snapshot) {
  return snapshotKeys(snapshot?.pieces) === boardKeys(pos.board) && snapshot.currentPlayer === 'white';
}

export { KIND_NAME };
