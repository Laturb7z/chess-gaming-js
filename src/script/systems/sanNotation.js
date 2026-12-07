// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Monta a notação SAN de um lance, incluindo capturas e desambiguação
export function createSANBase(piece, newRow, newCol, isCapture, { getChessCoordinates, canMovePiece, getPieces }) {
  const type = piece.dataset.type.split('-')[0];
  const color = piece.classList.contains('white') ? 'white' : 'black';

  const originRow = Number(piece.dataset.row);
  const originCol = Number(piece.dataset.col);

  const destination = getChessCoordinates(newRow, newCol);
  const origin = getChessCoordinates(originRow, originCol);

  const letters = {
    Pawn: '',
    Knight: 'N',
    Bishop: 'B',
    Rook: 'R',
    Queen: 'Q',
    King: 'K'
  };

  if (type === 'King' && Math.abs(newCol - originCol) === 2) {
    return newCol > originCol ? 'O-O' : 'O-O-O';
  }

  if (type === 'Pawn') {
    return (isCapture ? `${origin[0]}x` : '') + destination;
  }

  const candidates = getPieces()
    .filter(other => {
      if (other === piece) return false;

      const otherType = other.dataset.type.split('-')[0];
      const otherColor = other.classList.contains('white') ? 'white' : 'black';

      return (
        otherType === type &&
        otherColor === color &&
        canMovePiece(other, newRow, newCol)
      );
    });

  let disambiguation = '';

  if (candidates.length > 0) {
    const sameFile = candidates.some(
      other => Number(other.dataset.col) === originCol
    );

    const sameRank = candidates.some(
      other => Number(other.dataset.row) === originRow
    );

    if (!sameFile) {
      disambiguation = origin[0];
    } else if (!sameRank) {
      disambiguation = origin[1];
    } else {
      disambiguation = origin;
    }
  }

  return (
    letters[type] +
    disambiguation +
    (isCapture ? 'x' : '') +
    destination
  );
}

// Conecta a notação SAN ao estado atual da partida
export function createSANFormatter(dependencies) {
  return (piece, newRow, newCol, isCapture) =>
    createSANBase(piece, newRow, newCol, isCapture, dependencies);
}
