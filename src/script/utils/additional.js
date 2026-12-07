// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// OCUPAÇÃO DAS CASAS Verifica se uma casa está ocupada por alguma peça
function isOccupiedSquare(row, col, board = document) {
  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  return !!square?.querySelector('.chess-piece');
}

// Verifica se uma casa está ocupada por uma peça preta
function isOccupiedByBlack(row, col, board = document) {
  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  const piece = square?.querySelector('.chess-piece');

  return !!piece?.classList.contains('black');
}

// Verifica se uma casa está ocupada por uma peça branca
function isOccupiedByWhite(row, col, board = document) {
  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  const piece = square?.querySelector('.chess-piece');

  return !!piece?.classList.contains('white');
}

// Verifica se a casa contém uma peça adversária do tipo informado
function isOccupiedByOpponent(
  opponentColor,
  row,
  col,
  pieceType,
  board = document
) {
  if (!isWithinBoard(row, col)) return false;

  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  const piece = square?.querySelector('.chess-piece');

  return !!piece &&
    piece.classList.contains(opponentColor) &&
    piece.dataset.type === pieceType;
}

// VALIDAÇÃO DE COORDENADAS Verifica se as coordenadas pertencem ao tabuleiro
function isWithinBoard(row, col) {
  return Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 && row < 8 &&
    col >= 0 && col < 8;
}

// CAMINHO DAS PEÇAS Verifica se não existem peças bloqueando o caminho entre duas casas
function isPathClear(
  startRow,
  startCol,
  endRow,
  endCol,
  board = document
) {
  if (!isWithinBoard(startRow, startCol) ||
    !isWithinBoard(endRow, endCol)) {
    return false;
  }

  const rowDiff = endRow - startRow;
  const colDiff = endCol - startCol;

  if (rowDiff === 0 && colDiff === 0) return false;

  const isStraight = rowDiff === 0 || colDiff === 0;
  const isDiagonal = Math.abs(rowDiff) === Math.abs(colDiff);

  if (!isStraight && !isDiagonal) return false;

  const rowIncrement = Math.sign(rowDiff);
  const colIncrement = Math.sign(colDiff);

  let currentRow = startRow + rowIncrement;
  let currentCol = startCol + colIncrement;

  while (currentRow !== endRow || currentCol !== endCol) {
    if (isOccupiedSquare(currentRow, currentCol, board)) {
      return false;
    }

    currentRow += rowIncrement;
    currentCol += colIncrement;
  }

  return true;
}

// COORDENADAS DO TABULEIRO Converte as posições do tabuleiro para coordenadas de xadrez
function getChessCoordinates(row, col) {
  const chessColumns = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const chessRow = 8 - row;
  const chessCol = chessColumns[col];
  return chessCol + chessRow;
}

// PEÇAS ADVERSÁRIAS Verifica se uma casa contém uma peça adversária
function isEnemyPiece(row, col, currentColor, board = document) {
  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  const piece = square?.querySelector('.chess-piece');

  if (!piece) return false;

  const pieceColor = piece.classList.contains('black')
    ? 'black'
    : 'white';

  const color = currentColor?.contains
    ? (currentColor.contains('white') ? 'white' : 'black')
    : currentColor;

  return color !== pieceColor;
}

// Verifica se uma casa contém um peão adversário
function isEnemyPawn(row, col, currentColor, board = document) {
  const square = board.querySelector(
    `[data-row="${row}"][data-col="${col}"]`
  );

  const piece = square?.querySelector('.chess-piece');

  if (!piece || piece.dataset.type !== 'Pawn') {
    return false;
  }

  const pieceColor = piece.classList.contains('black')
    ? 'black'
    : 'white';

  return currentColor !== pieceColor;
}

// PROMOÇÃO Verifica se o peão alcançou a última fileira para promoção
function isPromotionRow(row, pieceColor) {
  const isWhite = pieceColor?.contains
    ? pieceColor.contains('white')
    : pieceColor === 'white';

  const isBlack = pieceColor?.contains
    ? pieceColor.contains('black')
    : pieceColor === 'black';

  return (isWhite && row === 0) ||
    (isBlack && row === 7);
}

// VERIFICAÇÃO DE PEÇAS Verifica se não existem peças do tipo e cor informados no tabuleiro
function isPieceMoved(color, type, board = document) {
  const pieces = board.querySelectorAll(
    `.chess-piece.${color}[data-type="${type}"]`
  );

  return pieces.length === 0;
}

export {
  isEnemyPawn,
  isPieceMoved,
  isEnemyPiece,
  isPromotionRow,
  getChessCoordinates,
  isPathClear,
  isOccupiedByOpponent,
  isOccupiedSquare,
  isOccupiedByBlack,
  isOccupiedByWhite
};
