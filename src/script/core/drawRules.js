// Code Made By Laturb7z | Vitor Almeida

// Normaliza chaves antigas do xadrez clássico sem alterar os salvamentos
function normalizePositionKey(key) {
  try {
    const state = JSON.parse(key);
    state.pieces = state.pieces.map(p => ({ ...p, type: p.type.split('-')[0] }));
    state.castlingRights = state.castlingRights.map((right, i) => right === true ? [7, 0, 7, 0][i] : right);
    return JSON.stringify(state);
  } catch { return key; }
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

    return JSON.stringify({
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

      console.log(
        'EMPATE AUTOMÁTICO: 5 REPETIÇÕES!'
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
