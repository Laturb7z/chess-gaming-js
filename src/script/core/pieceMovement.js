// Code Made By Laturb7z | Vitor Almeida

import {
  isPathClear,
  isOccupiedSquare,
  isEnemyPiece,
  isEnemyPawn,
  isPieceMoved
} from "../utils/additional.js";

import { isKingDestinationSafe } from "./gameRules.js";

// MOVIMENTAÇÃO DO CAVALO: Verifica se o movimento segue o padrão em L do cavalo
export function isValidKnightMove(startRow, startCol, endRow, endCol) {
  const rowDiff = Math.abs(endRow - startRow);
  const colDiff = Math.abs(endCol - startCol);
  
  return (rowDiff === 2 && colDiff === 1) ||
    (rowDiff === 1 && colDiff === 2);
}

// MOVIMENTAÇÃO DO BISPO: Verifica se o movimento do bispo ocorre na diagonal
export function isValidBishopMove(currentRow, currentCol, newRow, newCol, board = document) {
  const rowDiff = Math.abs(newRow - currentRow);
  const colDiff = Math.abs(newCol - currentCol);
  
  return rowDiff === colDiff &&
    colDiff > 0 &&
    isPathClear(currentRow, currentCol, newRow, newCol, board);
}

// MOVIMENTAÇÃO DA TORRE: Verifica se o movimento do torre ocorre na horizontal e vertical
export function isValidRookMove(currentRow, currentCol, newRow, newCol, board = document) {
  return (
    currentRow === newRow ||
    currentCol === newCol
  ) && isPathClear(currentRow, currentCol, newRow, newCol, board);
}

// MOVIMENTAÇÃO DA DAMA: Verifica se o movimento da dama ocorre na horizontal, vertical e diagonal
export function isValidQueenMove(currentRow, currentCol, newRow, newCol, board = document) {
  const rowDiff = Math.abs(newRow - currentRow);
  const colDiff = Math.abs(newCol - currentCol);
  
  return (
    currentRow === newRow ||
    currentCol === newCol ||
    (rowDiff === colDiff && colDiff > 0)
  ) && isPathClear(currentRow, currentCol, newRow, newCol, board);
}

// MOVIMENTAÇÃO DO PEÃO: Verifica se o movimento do peão respeita suas regras de movimentação
export function isValidPawnMove(
  piece,
  currentRow,
  currentCol,
  newRow,
  newCol,
  enPassantTarget,
  board = document
) {
  const forwardDirection = piece.classList.contains('white') ? -1 : 1;
  const rowDiff = newRow - currentRow;
  const colDiff = Math.abs(newCol - currentCol);
  
  if (
    rowDiff === forwardDirection &&
    colDiff === 0 &&
    !isOccupiedSquare(newRow, newCol, board)
  ) {
    return true;
  }
  
  if (
    rowDiff === forwardDirection * 2 &&
    colDiff === 0 &&
    currentRow === (piece.classList.contains('white') ? 6 : 1) &&
    !isOccupiedSquare(newRow, newCol)
  ) {
    const intermediateRow = currentRow + forwardDirection;
    
    return !isOccupiedSquare(intermediateRow, currentCol, board) &&
      !isOccupiedSquare(newRow, newCol);
  }
  
  if (
    rowDiff === forwardDirection &&
    colDiff === 1 &&
    isEnemyPiece(newRow, newCol, piece.classList, board)
  ) {
    return true;
  }
  
  // En Passant
  if (
    enPassantTarget &&
    newRow === enPassantTarget.row &&
    newCol === enPassantTarget.col &&
    Math.abs(newCol - currentCol) === 1 &&
    newRow === currentRow + forwardDirection &&
    !isOccupiedSquare(newRow, newCol) &&
    isEnemyPawn(
      currentRow,
      newCol,
      piece.classList.contains('white') ? 'white' : 'black',
      board
    )
  ) {
    return true;
  }
  
  return false;
}

// MOVIMENTAÇÃO DO REI BRANCO: Verifica se o movimento do rei branco respeita suas regras de movimentação
export function isValidWhiteKingMove(startRow, startCol, endRow, endCol, board = document) {
  const rowDiff = Math.abs(endRow - startRow);
  const colDiff = Math.abs(endCol - startCol);
  
  if (Math.max(rowDiff, colDiff) === 1) {
    return isKingDestinationSafe(
      startRow, startCol, endRow, endCol, 'white', board
    );
  }
  
  // Roque curto
  if (rowDiff === 0 && colDiff === 2 && endCol === 6) {
    const rookCol = 7;
    
    if (
      isOccupiedSquare(startRow, rookCol, board) &&
      !isPieceMoved('white', 'Rook-K-W', board)
    ) {
      return !isOccupiedSquare(startRow, 5, board) &&
        !isOccupiedSquare(startRow, 6, board);
    }
  }
  
  // Roque longo
  if (rowDiff === 0 && colDiff === 2 && endCol === 2) {
    const rookCol = 0;
    
    if (
      isOccupiedSquare(startRow, rookCol, board) &&
      !isPieceMoved('white', 'Rook-Q-W', board)
    ) {
      return !isOccupiedSquare(startRow, 1, board) &&
        !isOccupiedSquare(startRow, 2, board) &&
        !isOccupiedSquare(startRow, 3, board);
    }
  }
  
  return false;
}

// MOVIMENTAÇÃO DO REI PRETO: Verifica se o movimento do rei preto respeita suas regras de movimentação
export function isValidBlackKingMove(startRow, startCol, endRow, endCol, board = document) {
  const rowDiff = Math.abs(endRow - startRow);
  const colDiff = Math.abs(endCol - startCol);
  
  if (Math.max(rowDiff, colDiff) === 1) {
    return isKingDestinationSafe(
      startRow, startCol, endRow, endCol, 'black', board
    );
  }
  
  // Roque curto
  if (rowDiff === 0 && colDiff === 2 && endCol === 6) {
    const rookCol = 7;
    
    if (
      isOccupiedSquare(startRow, rookCol, board) &&
      !isPieceMoved('black', 'Rook-K-B', board)
    ) {
      return !isOccupiedSquare(startRow, 5, board) &&
        !isOccupiedSquare(startRow, 6, board);
    }
  }
  
  // Roque longo
  if (rowDiff === 0 && colDiff === 2 && endCol === 2) {
    const rookCol = 0;
    
    if (
      isOccupiedSquare(startRow, rookCol, board) &&
      !isPieceMoved('black', 'Rook-Q-B', board)
    ) {
      return !isOccupiedSquare(startRow, 1, board) &&
        !isOccupiedSquare(startRow, 2, board) &&
        !isOccupiedSquare(startRow, 3, board);
    }
  }
  
  return false;
}

// Verifica a validade do movimento usando as regras específicas de cada peça
export function isValidMove(
  piece,
  newRow,
  newCol,
  enPassantTarget,
  board = document
) {
  const currentRow = parseInt(piece.dataset.row);
  const currentCol = parseInt(piece.dataset.col);
  const pieceType = piece.dataset.type;
  
  switch (pieceType) {
    case 'Pawn':
      return isValidPawnMove(
        piece,
        currentRow,
        currentCol,
        newRow,
        newCol,
        enPassantTarget,
        board
      );
      
    case 'Knight-B':
    case 'Knight-W':
      return isValidKnightMove(currentRow, currentCol, newRow, newCol);
      
    case 'Bishop-W':
    case 'Bishop-B':
      return isValidBishopMove(currentRow, currentCol, newRow, newCol, board);
      
    case 'Rook-Q-B':
    case 'Rook-K-B':
    case 'Rook-Q-W':
    case 'Rook-K-W':
      return isValidRookMove(currentRow, currentCol, newRow, newCol, board);
      
    case 'Queen-W':
    case 'Queen-B':
      return isValidQueenMove(currentRow, currentCol, newRow, newCol, board);
      
    case 'King-W':
      return isValidWhiteKingMove(currentRow, currentCol, newRow, newCol, board);
      
    case 'King-B':
      return isValidBlackKingMove(currentRow, currentCol, newRow, newCol, board);
      
    default:
      return false;
  }
}
