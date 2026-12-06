// Code Made By Laturb7z | Vitor Almeida

// Rev17 — ver src/script/systems/onlineLobby.js para a explicação completa do mecanismo de
// fingerprint de build (scripts/build-fingerprint.mjs). O formato de chave de posição definido
// aqui é usado pela reconciliação/compactação da timeline online.
export const BUILD_FINGERPRINT = '728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c';

// Chave exata, sem hash: tabuleiro, turno, direitos de roque e en passant legal.
export function compactPositionKey(state) {
  const board = Array(64).fill('.');
  const symbols = { Pawn: 'p', Knight: 'n', Bishop: 'b', Rook: 'r', Queen: 'q', King: 'k' };
  for (const piece of state.pieces) {
    const symbol = symbols[piece.type.split('-')[0]];
    const { row, col, color } = piece;
    if (!symbol || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row > 7 || col < 0 || col > 7 ||
        !['white', 'black'].includes(color) || board[row * 8 + col] !== '.') throw new Error('Posição inválida');
    board[row * 8 + col] = color === 'white' ? symbol.toUpperCase() : symbol;
  }
  if (!['white', 'black'].includes(state.currentPlayer) || !Array.isArray(state.castlingRights) || state.castlingRights.length !== 4 ||
      !state.castlingRights.every(right => right === false || right === true || (Number.isInteger(right) && right >= 0 && right <= 7)) ||
      typeof state.enPassant !== 'string' || !/^(-|[0-7],[0-7])$/.test(state.enPassant)) throw new Error('Direitos inválidos');
  const rights = state.castlingRights.map((right, i) => right === true ? [7, 0, 7, 0][i] : right === false ? '-' : right).join('');
  return `v2:${board.join('')}:${state.currentPlayer}:${rights}:${state.enPassant}`;
}

export function normalizePositionKey(key) {
  if (typeof key === 'string' && key.startsWith('v2:')) return key;
  try { return compactPositionKey(JSON.parse(key)); } catch { return key; }
}

// Gerencia todas as regras de empate
export function createDrawRules({
  getBoard = () => document.getElementById('chessboard'),
  getCurrentPlayer,
  getEnPassantTarget,
  getCastlingState,
  getPositionHistory,
  getHalfmoveClock,
  isGameOver,
  isPromotionPending,
  isMoveKingSafe,
  finishDraw,
  isAnalysisMode
}) {

  // Inclui en passant na chave apenas quando a captura é possível
  function getLegalEnPassantKey() {
    const enPassantTarget = getEnPassantTarget();

    if (!enPassantTarget) return '-';

    const { row, col } = enPassantTarget;
    const currentPlayer = getCurrentPlayer();

    const pawnRow = currentPlayer === 'white' ?
      row + 1 :
      row - 1;

    for (const offset of [-1, 1]) {
      const pawnCol = col + offset;

      if (pawnCol < 0 || pawnCol > 7) continue;

      const square = getBoard().querySelector(
        `[data-row="${pawnRow}"][data-col="${pawnCol}"]`
      );

      const pawn = square?.querySelector(
        ':scope > .chess-piece'
      );

      if (
        !pawn ||
        pawn.dataset.type !== 'Pawn' ||
        !pawn.classList.contains(currentPlayer)
      ) {
        continue;
      }

      if (isMoveKingSafe(pawn, row, col)) {
        return `${row},${col}`;
      }
    }

    return '-';
  }

  // IDENTIFICAÇÃO DA POSIÇÃO: Gera uma chave(key) para identificar e comparar posições do jogo
  function getPositionKey() {
    const pieces = [
      ...getBoard().querySelectorAll(
        '.chess-piece'
      )
    ]
      .map(piece => ({
        type: piece.dataset.type,
        color: piece.classList.contains('white') ?
          'white' : 'black',
        row: Number(piece.dataset.row),
        col: Number(piece.dataset.col)
      }))
      .sort((a, b) =>
        a.row - b.row ||
        a.col - b.col ||
        a.type.localeCompare(b.type)
      );

    const rights = getCastlingState();
    const castlingRights = ['W', 'B'].flatMap(suffix => ['K', 'Q'].map(side => {
      if (rights[`${suffix}kingMoved`] || rights[`${suffix}${side}rookMoved`]) return false;
      const row = suffix === 'W' ? 7 : 0;
      const king = pieces.find(p => p.row === row && p.type === `King-${suffix}`);
      const rook = [...getBoard().querySelectorAll('.chess-piece')].find(p =>
        Number(p.dataset.row) === row && p.dataset.type === `Rook-${side}-${suffix}` &&
        !p.classList.contains('promoted') && !p.hasAttribute('promoted') &&
        king && (side === 'K' ? Number(p.dataset.col) > king.col : Number(p.dataset.col) < king.col));
      return rook ? Number(rook.dataset.col) : false;
    }));

    const enPassant = getLegalEnPassantKey();

    return compactPositionKey({
      pieces: pieces.map(p => ({ ...p, type: p.type.split('-')[0] })),
      currentPlayer: getCurrentPlayer(),
      castlingRights,
      enPassant
    });
  }

  // CONTAGEM DE REPETIÇÕES: Conta quantas vezes a posição atual ocorreu durante a partida
  function countPositionRepetitions() {
    const currentPosition = getPositionKey();

    return getPositionHistory().filter(
      position => normalizePositionKey(position) === currentPosition
    ).length;
  }

  // BOTÃO DE EMPATE: Atualiza o botão de empate conforme o estado da partida
  function updateDrawButton() {
    const claimDrawBtn = document.getElementById(
      'claim-draw-btn'
    );

    if (!claimDrawBtn) return;

    const repetitions = countPositionRepetitions();
    const fiftyMoves = getHalfmoveClock() >= 100;
    claimDrawBtn.hidden = isAnalysisMode();
    claimDrawBtn.disabled =
      isGameOver() ||
      isPromotionPending() ||
      isAnalysisMode();
    if (fiftyMoves) {
      claimDrawBtn.title = 'Reivindicar empate por 50 movimentos';
    } else if (repetitions >= 3) {
      claimDrawBtn.title = 'Reivindicar empate por 3 repetições';
    } else {
      claimDrawBtn.title = 'Propor empate por acordo';
    }
  }

  // Encerra automaticamente por cinco repetições da posição
  function checkFivefoldRepetition() {
    if (isGameOver() || isPromotionPending()) {
      return false;
    }

    if (countPositionRepetitions() >= 5) {
      finishDraw(
        'Empate automático por repetição quíntupla!'
      );


      return true;
    }

    return false;
  }

  return {
    getPositionKey,
    countPositionRepetitions,
    updateDrawButton,
    checkFivefoldRepetition
  };

}
