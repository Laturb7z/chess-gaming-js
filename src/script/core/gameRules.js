// Code Made By Laturb7z | Vitor Almeida

import {
  isPathClear,
  isOccupiedSquare
} from "../utils/additional.js";

import { playCheckSound } from "../systems/sounds.js";

// Verifica se uma casa está sendo atacada, por alguma peça da cor informada
export function isSquareAttacked(row, col, attackerColor, board = document) {
  const pieces = board.querySelectorAll(
    `.chess-piece.${attackerColor}`
  );
  
  for (const piece of pieces) {
    const pieceRow = Number(piece.dataset.row);
    const pieceCol = Number(piece.dataset.col);
    const pieceType = piece.dataset.type;
    
    const rowDiff = row - pieceRow;
    const colDiff = col - pieceCol;
    
    const absRowDiff = Math.abs(rowDiff);
    const absColDiff = Math.abs(colDiff);
    
    if (pieceType === "Pawn") {
      const direction = attackerColor === "white" ? -1 : 1;
      
      if (rowDiff === direction && absColDiff === 1) {
        return true;
      }
    }
    
    if (pieceType.startsWith("Knight")) {
      if (
        (absRowDiff === 2 && absColDiff === 1) ||
        (absRowDiff === 1 && absColDiff === 2)
      ) {
        return true;
      }
    }
    
    if (pieceType.startsWith("Bishop")) {
      if (
        absRowDiff === absColDiff &&
        absRowDiff > 0 &&
        isPathClear(pieceRow, pieceCol, row, col, board)
      ) {
        return true;
      }
    }
    
    if (pieceType.startsWith("Rook")) {
      if (
        (rowDiff === 0 || colDiff === 0) &&
        (rowDiff !== 0 || colDiff !== 0) &&
        isPathClear(pieceRow, pieceCol, row, col, board)
      ) {
        return true;
      }
    }
    
    if (pieceType.startsWith("Queen")) {
      if (
        (
          rowDiff === 0 ||
          colDiff === 0 ||
          absRowDiff === absColDiff
        ) &&
        (rowDiff !== 0 || colDiff !== 0) &&
        isPathClear(pieceRow, pieceCol, row, col, board)
      ) {
        return true;
      }
    }
    
    if (pieceType.startsWith("King")) {
      if (Math.max(absRowDiff, absColDiff) === 1) {
        return true;
      }
    }
  }
  
  return false;
}

// Verifica se o rei da cor informada está em xeque
export function isCheck(color, board = document) {
  const king = board.querySelector(
    board === document ?
    `#chessboard .chess-piece.${color}.king` :
    `.chess-piece.${color}.king`
  );
  
  if (!king) return false;
  
  const kingRow = Number(king.dataset.row);
  const kingCol = Number(king.dataset.col);
  
  const opponentColor =
    color === 'white' ? 'black' : 'white';
  
  return isSquareAttacked(
    kingRow,
    kingCol,
    opponentColor,
    board
  );
}

// Verifica o xeque-mate
export function isCheckmate(color, hasLegalMoves) {
  return isCheck(color) && !hasLegalMoves(color);
}

// Detecta afogamento: sem xeque e sem lances legais
export function isStalemate(color, hasLegalMoves) {
  return !isCheck(color) && !hasLegalMoves(color);
}

// Verifica se existe material insuficiente para realizar um xeque-mate
export function isInsufficientMaterial() {
  const pieces = [
    ...document.querySelectorAll('#chessboard .chess-piece')
  ];
  
  const remainingPieces = pieces.filter(
    piece => !piece.dataset.type.includes('King')
  );
  
  if (remainingPieces.length === 0) {
    return true;
  }
  
  if (remainingPieces.length === 1) {
    const type = remainingPieces[0].dataset.type;
    
    return type.includes('Bishop') ||
      type.includes('Knight');
  }
  
  if (
    remainingPieces.length >= 2 &&
    remainingPieces.every(
      piece => piece.dataset.type.includes('Bishop')
    )
  ) {
    const bishopColors = remainingPieces.map(piece => {
      const row = Number(piece.dataset.row);
      const col = Number(piece.dataset.col);
      
      return (row + col) % 2;
    });
    
    return bishopColors.every(color => color === bishopColors[0]);
  }
  
  return false;
}

// Verifica potencial de mate para decidir o resultado por tempo
export function hasPotentialMatingMaterial(color) {
  const pieces = [
    ...document.querySelectorAll(
      `#chessboard .chess-piece.${color}`
    )
  ].filter(piece => !piece.dataset.type.includes('King'));
  
  if (pieces.length === 0) return false;
  
  if (pieces.some(piece =>
      piece.dataset.type === 'Pawn' ||
      piece.dataset.type.includes('Rook') ||
      piece.dataset.type.includes('Queen')
    )) {
    return true;
  }
  
  const bishops = pieces.filter(piece =>
    piece.dataset.type.includes('Bishop')
  );
  
  const knights = pieces.filter(piece =>
    piece.dataset.type.includes('Knight')
  );
  
  if (knights.length >= 2) return true;
  
  if (bishops.length > 0 && knights.length > 0) return true;
  
  const bishopSquareColors = new Set(
    bishops.map(piece =>
      (Number(piece.dataset.row) + Number(piece.dataset.col)) % 2
    )
  );
  
  if (bishopSquareColors.size >= 2) return true;
  
  const opponent = color === 'white' ? 'black' : 'white';
  
  const opponentPieces = [
    ...document.querySelectorAll(`#chessboard .chess-piece.${opponent}`)
  ].filter(piece => !piece.dataset.type.includes('King'));
  
  // Bispos da mesma cor de casa não conseguem formar uma posição de mate entre si
  if (bishops.length) {
    return opponentPieces.some(piece =>
      !piece.dataset.type.includes('Bishop') ||
      !bishopSquareColors.has((Number(piece.dataset.row) + Number(piece.dataset.col)) % 2)
    );
  }
  // Dama adversária isolada não permite mate com apenas um cavalo
  return opponentPieces.some(piece => !piece.dataset.type.includes('Queen'));
}

// Verifica lances legais usando canMovePiece do controlador
export function hasLegalMoves(color, canMovePiece) {
  const pieces = document.querySelectorAll(
    `.chess-piece.${color}`
  );
  
  for (const piece of pieces) {
    const currentRow = Number(piece.dataset.row);
    const currentCol = Number(piece.dataset.col);
    
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        
        if (row === currentRow && col === currentCol) {
          continue;
        }
        // Roque não pode ser utilizado para escapar de xeque, a validação do roque será tratada separadamente
        if (
          piece.dataset.type.startsWith('King') &&
          Math.abs(col - currentCol) === 2
        ) {
          continue;
        }
        
        if (canMovePiece(piece, row, col)) {
          return true;
        }
      }
    }
  }
  
  return false;
}

// Simula o destino do rei, verifica ataques e restaura o tabuleiro
export function isKingDestinationSafe(
  startRow,
  startCol,
  endRow,
  endCol,
  color,
  board = document
) {
  const startSquare = board.querySelector(
    `[data-row="${startRow}"][data-col="${startCol}"]`
  );
  
  const endSquare = board.querySelector(
    `[data-row="${endRow}"][data-col="${endCol}"]`
  );
  
  if (!startSquare || !endSquare) return false;
  
  const king = startSquare.firstChild;
  const capturedPiece = endSquare.firstChild;
  
  if (!king) return false;
  
  if (capturedPiece && capturedPiece.classList.contains(color)) {
    return false;
  }
  
  if (capturedPiece) {
    endSquare.removeChild(capturedPiece);
  }
  
  endSquare.appendChild(king);
  
  king.dataset.row = endRow;
  king.dataset.col = endCol;
  
  const opponentColor =
    color === 'white' ? 'black' : 'white';
  
  const safe = !isSquareAttacked(
    endRow,
    endCol,
    opponentColor,
    board
  );
  
  startSquare.appendChild(king);
  
  king.dataset.row = startRow;
  king.dataset.col = startCol;
  
  if (capturedPiece) {
    endSquare.appendChild(capturedPiece);
  }
  
  return safe;
}

// Simula o lance, verifica a segurança do rei e restaura o tabuleiro
export function isMoveKingSafe(
  piece,
  newRow,
  newCol,
  enPassantTarget,
  board = document
) {
  const color = piece.classList.contains('white') ? 'white' : 'black';
  const opponentColor = color === 'white' ? 'black' : 'white';
  
  const currentRow = Number(piece.dataset.row);
  const currentCol = Number(piece.dataset.col);
  
  const currentSquare = board.querySelector(
    `[data-row="${currentRow}"][data-col="${currentCol}"]`
  );
  
  const newSquare = board.querySelector(
    `[data-row="${newRow}"][data-col="${newCol}"]`
  );
  
  if (!currentSquare || !newSquare) return false;
  if (currentSquare === newSquare) return false;
  
  const capturedPiece = newSquare.querySelector(':scope > .chess-piece');
  
  if (capturedPiece) {
    if (capturedPiece.classList.contains(color)) return false;
    if (capturedPiece.dataset.type.includes('King')) return false;
  }
  
  // Verificar captura por En Passant
  const isEnPassant =
    piece.dataset.type === 'Pawn' &&
    enPassantTarget !== null &&
    newRow === enPassantTarget.row &&
    newCol === enPassantTarget.col &&
    Math.abs(newCol - currentCol) === 1 &&
    !capturedPiece;
  
  let enPassantPawn = null;
  let enPassantSquare = null;
  
  if (isEnPassant) {
    enPassantSquare = board.querySelector(
      `[data-row="${enPassantTarget.pawnRow}"][data-col="${enPassantTarget.pawnCol}"]`
    );
    
    enPassantPawn = enPassantSquare?.querySelector(':scope > .chess-piece');
    
    if (!enPassantPawn) return false;
  }
  
  if (capturedPiece) capturedPiece.remove();
  if (enPassantPawn) enPassantPawn.remove();
  
  newSquare.appendChild(piece);
  piece.dataset.row = newRow;
  piece.dataset.col = newCol;
  
  const king = Array.from(
    board.querySelectorAll(`.chess-piece.${color}`)
  ).find(p => p.dataset.type.includes('King'));
  
  let safe = false;
  
  if (king) {
    const kingRow = Number(king.dataset.row);
    const kingCol = Number(king.dataset.col);
    
    safe = !isSquareAttacked(kingRow, kingCol, opponentColor, board);
  }
  
  currentSquare.appendChild(piece);
  piece.dataset.row = currentRow;
  piece.dataset.col = currentCol;
  
  if (capturedPiece) {
    newSquare.appendChild(capturedPiece);
  }
  
  if (enPassantPawn && enPassantSquare) {
    enPassantSquare.appendChild(enPassantPawn);
  }
  
  return safe;
}

// ROQUE CURTO: Verifica se o roque curto é permitido
export function isShortCastleValid(
  color,
  kingMoved,
  rookShortMoved,
  kingAlreadyMoved,
  rookAlreadyMoved
) {
  const row = color === 'white' ? 7 : 0;
  
  const opponentColor = color === 'white' ?
    'black' :
    'white';
  
  const kingType = color === 'white' ?
    'King-W' :
    'King-B';
  
  const rookType = color === 'white' ?
    'Rook-K-W' :
    'Rook-K-B';
  
  const kingSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="4"]`
  );
  
  const rookSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="7"]`
  );
  
  const kingPiece = kingSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const rookPiece = rookSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  if (
    !kingPiece ||
    !rookPiece ||
    kingPiece.dataset.type !== kingType ||
    rookPiece.dataset.type !== rookType ||
    !kingPiece.classList.contains(color) ||
    !rookPiece.classList.contains(color) ||
    rookPiece.classList.contains('promoted')
  ) {
    return false;
  }
  
  // Verificar os direitos de roque
  if (
    kingMoved ||
    rookShortMoved ||
    kingAlreadyMoved ||
    rookAlreadyMoved
  ) {
    return false;
  }
  // As casas F e G precisam estar vazias, nenhuma peça pode ocupar o caminho do roque curto
  for (const col of [5, 6]) {
    if (isOccupiedSquare(row, col)) {
      return false;
    }
  }
  // O rei não pode estar em xeque, atravessar ou terminar em casa atacada
  for (const col of [4, 5, 6]) {
    if (isSquareAttacked(row, col, opponentColor)) {
      return false;
    }
  }
  
  return true;
}

// Identifica se o movimento corresponde a um roque curto válido
export function isShortCastleMove(
  piece,
  newRow,
  newCol,
  currentPlayer,
  isShortCastleValid
) {
  const row = Number(piece.dataset.row);
  const col = Number(piece.dataset.col);
  
  if (!piece.dataset.type.startsWith('King-')) return false;
  
  const home = currentPlayer === 'white' ? 7 : 0;
  
  return row === home &&
    col === 4 &&
    newRow === home &&
    newCol === 6 &&
    isShortCastleValid(currentPlayer, false, false);
}

// Executa o roque curto, retorna true somente se o roque for concluído
export function performShortCastle(
  _king,
  color,
  movePiece,
  playCastlingSound
) {
  const row = color === 'white' ? 7 : 0;
  
  const kingSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="4"]`
  );
  
  const rookDestination = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="5"]`
  );
  
  const kingDestination = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="6"]`
  );
  
  const rookSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="7"]`
  );
  
  const kingPiece = kingSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const rookPiece = rookSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const kingType = color === 'white' ?
    'King-W' :
    'King-B';
  
  const rookType = color === 'white' ?
    'Rook-K-W' :
    'Rook-K-B';
  
  if (!kingDestination ||
    kingDestination.querySelector(':scope > .chess-piece') ||
    !kingPiece ||
    !rookPiece ||
    !rookDestination ||
    kingPiece.dataset.type !== kingType ||
    rookPiece.dataset.type !== rookType ||
    !kingPiece.classList.contains(color) ||
    !rookPiece.classList.contains(color) ||
    rookDestination.querySelector(':scope > .chess-piece')
  ) {
    return false;
  }
  
  const kingMoved = movePiece(kingPiece, row, 6, true);
  
  if (kingMoved !== true) {
    return false;
  }
  
  rookDestination.appendChild(rookPiece);
  
  rookPiece.dataset.row = row;
  rookPiece.dataset.col = 5;
  
  const opponentColor = color === 'white' ? 'black' : 'white';
  const causesCheck = isCheck(opponentColor);
  
  playCastlingSound(() => {
    if (causesCheck) {
      playCheckSound();
    }
  });
  
  console.log(
    `Roque curto executado por: ${color}`
  );
  
  return true;
}

// ROQUE LONGO: Verifica se o roque longo é permitido
export function isLongCastleValid(
  color,
  kingMoved,
  rookLongMoved,
  kingAlreadyMoved,
  rookAlreadyMoved
) {
  const row = color === 'white' ? 7 : 0;
  
  const opponentColor = color === 'white' ?
    'black' :
    'white';
  
  const kingType = color === 'white' ?
    'King-W' :
    'King-B';
  
  const rookType = color === 'white' ?
    'Rook-Q-W' :
    'Rook-Q-B';
  
  const kingSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="4"]`
  );
  
  const rookSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="0"]`
  );
  
  const kingPiece = kingSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const rookPiece = rookSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  if (
    !kingPiece ||
    !rookPiece ||
    kingPiece.dataset.type !== kingType ||
    rookPiece.dataset.type !== rookType ||
    !kingPiece.classList.contains(color) ||
    !rookPiece.classList.contains(color) ||
    rookPiece.classList.contains('promoted')
  ) {
    return false;
  }
  
  // Verificar os direitos de roque
  if (
    kingMoved ||
    rookLongMoved ||
    kingAlreadyMoved ||
    rookAlreadyMoved
  ) {
    return false;
  }
  
  for (const col of [1, 2, 3]) {
    if (isOccupiedSquare(row, col)) {
      return false;
    }
  }
  // O rei não pode estar em xeque, atravessar ou terminar em casa atacada
  for (const col of [4, 3, 2]) {
    if (isSquareAttacked(row, col, opponentColor)) {
      return false;
    }
  }
  
  return true;
}

// Identifica se o movimento corresponde a um roque longo válido
export function isLongCastleMove(
  piece,
  newRow,
  newCol,
  currentPlayer,
  isLongCastleValid
) {
  const row = Number(piece.dataset.row);
  const col = Number(piece.dataset.col);
  
  if (!piece.dataset.type.startsWith('King-')) return false;
  
  const home = currentPlayer === 'white' ? 7 : 0;
  
  return row === home &&
    col === 4 &&
    newRow === home &&
    newCol === 2 &&
    isLongCastleValid(currentPlayer, false, false);
}

// Executa o roque longo, retorna true somente se o roque for concluído
export function performLongCastle(
  _king,
  color,
  movePiece,
  playCastlingSound
) {
  const row = color === 'white' ? 7 : 0;
  
  const kingSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="4"]`
  );
  
  const rookSquare = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="0"]`
  );
  
  const rookDestination = document.querySelector(
    `#chessboard [data-row="${row}"][data-col="3"]`
  );
  
  const kingPiece = kingSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const rookPiece = rookSquare?.querySelector(
    ':scope > .chess-piece'
  );
  
  const kingType = color === 'white' ?
    'King-W' :
    'King-B';
  
  const rookType = color === 'white' ?
    'Rook-Q-W' :
    'Rook-Q-B';
  
  if (
    !kingPiece ||
    !rookPiece ||
    !rookDestination ||
    kingPiece.dataset.type !== kingType ||
    rookPiece.dataset.type !== rookType ||
    !kingPiece.classList.contains(color) ||
    !rookPiece.classList.contains(color) ||
    rookDestination.querySelector(':scope > .chess-piece')
  ) {
    return false;
  }
  
  const kingMoved = movePiece(kingPiece, row, 2, true);
  
  if (kingMoved !== true) {
    return false;
  }
  
  rookDestination.appendChild(rookPiece);
  
  rookPiece.dataset.row = row;
  rookPiece.dataset.col = 3;
  
  const opponentColor = color === 'white' ? 'black' : 'white';
  const causesCheck = isCheck(opponentColor);
  
  playCastlingSound(() => {
    if (causesCheck) {
      playCheckSound();
    }
  });
  
  console.log(
    `Roque longo executado por: ${color}`
  );
  
  return true;
}

// Integra o roque clássico, Chess960 usa o controlador próprio
export function createClassicCastlingController({
  getCurrentPlayer,
  getCastlingRights,
  markRookMoved,
  movePiece,
  playCastlingSound
}) {
  const isShortCastleValidForGame = (color, kingMoved, rookMoved) => {
    const rights = getCastlingRights(color);
    return isShortCastleValid(color, kingMoved, rookMoved, rights.kingMoved, rights.shortRookMoved);
  };
  
  const isLongCastleValidForGame = (color, kingMoved, rookMoved) => {
    const rights = getCastlingRights(color);
    return isLongCastleValid(color, kingMoved, rookMoved, rights.kingMoved, rights.longRookMoved);
  };
  
  const execute = (perform, side, king, color) => {
    const successful = perform(king, color, movePiece, playCastlingSound);
    if (successful !== true) return false;
    markRookMoved(color, side);
    return true;
  };
  
  return {
    isShortCastleValid: isShortCastleValidForGame,
    isLongCastleValid: isLongCastleValidForGame,
    isShortCastleMove: (piece, row, col) =>
      isShortCastleMove(piece, row, col, getCurrentPlayer(), isShortCastleValidForGame),
    isLongCastleMove: (piece, row, col) =>
      isLongCastleMove(piece, row, col, getCurrentPlayer(), isLongCastleValidForGame),
    performShortCastle: (king, color) => execute(performShortCastle, 'short', king, color),
    performLongCastle: (king, color) => execute(performLongCastle, 'long', king, color)
  };
}

// Valida lances e roques da variante ativa usando o estado do controlador
export function createGameMoveValidator({
  getChessVariant,
  getChess960CastlePlan,
  isShortCastleValid,
  isLongCastleValid,
  validatePieceMove,
  isMoveKingSafe,
  getEnPassantTarget
}) {
  return function canMovePiece(piece, newRow, newCol, explicitCastle = false) {
    const currentRow = Number(piece.dataset.row);
    const currentCol = Number(piece.dataset.col);
    
    if (explicitCastle && getChess960CastlePlan(piece, newRow, newCol)) return true;
    
    const pieceType = piece.dataset.type;
    const color = piece.classList.contains('white') ? 'white' : 'black';
    const isKing = pieceType === 'King-W' || pieceType === 'King-B';
    const isCastlingAttempt =
      isKing && currentRow === newRow && Math.abs(newCol - currentCol) === 2;
    // Valida o roque separadamente dos movimentos comuns
    if (isCastlingAttempt && getChessVariant() === 'chess960') return false;
    
    if (isCastlingAttempt) {
      const initialRow = color === 'white' ? 7 : 0;
      
      if (currentRow !== initialRow || currentCol !== 4) return false;
      
      if (newCol === 6) {
        return isShortCastleValid(color, false, false);
      }
      
      if (newCol === 2) {
        return isLongCastleValid(color, false, false);
      }
      
      return false;
    }
    
    if (!validatePieceMove(piece, newRow, newCol, getEnPassantTarget())) {
      return false;
    }
    
    return isMoveKingSafe(piece, newRow, newCol);
  };
}
