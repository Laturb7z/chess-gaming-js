// Code Made By Laturb7z | Vitor Almeida

import {
  getChessCoordinates,
  isOccupiedSquare,
  isOccupiedByWhite,
  isOccupiedByBlack,
  isEnemyPiece,
  isEnemyPawn,
  isPieceMoved
} from "../utils/additional.js";

import { isKingDestinationSafe } from "../core/gameRules.js";

// Gerencia os destaques de movimentos válidos
export function createMoveHighlights({
  getSelectedPiece,
  getEnPassantTarget,
  handleSquareClick,
  isMoveKingSafe,
  isShortCastleValid,
  isLongCastleValid,
  getChessVariant = () => 'classic'
}) {
  
  // Verifica se a casa é válida
  function isValidSquare(row, col) {
    return row >= 0 && row < 8 && col >= 0 && col < 8;
  }
  
  // Verifica se o peão já se moveu
  function hasPawnMoved(row, color) {
    return (color === 'white' && row !== 6) ||
      (color === 'black' && row !== 1);
  }
  
  // DESTAQUES NAS CASAS Destaca visualmente uma casa do tabuleiro pelas suas coordenadas
  function highlightSquare(coordinates) {
    const square = document.querySelector(
      `[data-chess-coordinates="${coordinates}"]`
    );
    
    const selectedPiece = getSelectedPiece();
    
    if (!square || !selectedPiece) return;
    
    const newRow = Number(square.dataset.row);
    const newCol = Number(square.dataset.col);
    
    if (!isMoveKingSafe(selectedPiece, newRow, newCol)) {
      return;
    }
    
    square.classList.add('highlighted-square');
    square.addEventListener('click', handleSquareClick);
  }
  
  // DESTAQUES NAS CASAS DE CAPTURA Destaca visualmente uma casa disponível para captura
  function highlightSquareCapture(coordinates) {
    const square = document.querySelector(
      `[data-chess-coordinates="${coordinates}"]`
    );
    
    const selectedPiece = getSelectedPiece();
    
    if (!square || !selectedPiece) return;
    
    const newRow = Number(square.dataset.row);
    const newCol = Number(square.dataset.col);
    
    if (!isMoveKingSafe(selectedPiece, newRow, newCol)) {
      return;
    }
    
    square.classList.add('highlighted-square-capture');
    square.addEventListener('click', handleSquareClick);
  }
  
  // Remove os destaques de captura
  function clearHighlightedSquaresCapture() {
    const highlightedSquares = document.querySelectorAll(
      '.highlighted-square-capture'
    );
    
    highlightedSquares.forEach(square => {
      square.classList.remove('highlighted-square-capture');
      square.removeEventListener('click', handleSquareClick);
    });
  }
  
  // Remove os destaques e eventos de movimento do tabuleiro
  function clearHighlightedSquares() {
    const highlightedSquares = document.querySelectorAll(
      '.highlighted-square, ' +
      '.highlighted-square-capture, ' +
      '.chess960-castle-rook, ' +
      '.chess960-castle-destination'
    );
    
    highlightedSquares.forEach(square => {
      square.classList.remove(
        'highlighted-square',
        'highlighted-square-capture',
        'chess960-castle-rook',
        'chess960-castle-destination'
      );
      
      square.removeEventListener('click', handleSquareClick);
    });
  }
  
  // Calcula os movimentos possíveis do peão conforme sua cor e posição
  function calculatePawnMoves(color, row, col) {
    const forwardDirection = color === 'white' ? -1 : 1;
    const newRow = row + forwardDirection;
    const nextRow = row + 2 * forwardDirection;
    
    const nextCoordinates = getChessCoordinates(nextRow, col);
    const leftDiagonalSquare = getChessCoordinates(newRow, col - 1);
    const rightDiagonalSquare = getChessCoordinates(newRow, col + 1);
    
    if (
      isValidSquare(newRow, col) &&
      !isOccupiedSquare(newRow, col)
    ) {
      highlightSquare(getChessCoordinates(newRow, col));
      
      if (!hasPawnMoved(row, color)) {
        if (
          isValidSquare(nextRow, col) &&
          !isOccupiedSquare(nextRow, col)
        ) {
          highlightSquare(nextCoordinates);
        }
      }
    }
    
    if (
      isValidSquare(newRow, col - 1) &&
      isEnemyPiece(newRow, col - 1, color)
    ) {
      highlightSquareCapture(leftDiagonalSquare);
    }
    
    if (
      isValidSquare(newRow, col + 1) &&
      isEnemyPiece(newRow, col + 1, color)
    ) {
      highlightSquareCapture(rightDiagonalSquare);
    }
    
    const enPassantTarget = getEnPassantTarget();
    
    if (
      enPassantTarget &&
      enPassantTarget.row === newRow &&
      enPassantTarget.col === col - 1 &&
      !isOccupiedSquare(newRow, col - 1) &&
      isEnemyPawn(row, col - 1, color)
    ) {
      highlightSquare(leftDiagonalSquare);
    }
    
    if (
      enPassantTarget &&
      enPassantTarget.row === newRow &&
      enPassantTarget.col === col + 1 &&
      !isOccupiedSquare(newRow, col + 1) &&
      isEnemyPawn(row, col + 1, color)
    ) {
      highlightSquare(rightDiagonalSquare);
    }
  }
  
  // Percorre uma direção até encontrar uma peça ou a borda
  function calculateSlidingMoves(color, row, col, dr, dc) {
    const isEnemy = color === 'white' ? isOccupiedByBlack : isOccupiedByWhite;
    for (let r = row + dr, c = col + dc; isValidSquare(r, c); r += dr, c += dc) {
      const coordinates = getChessCoordinates(r, c);
      if (!isOccupiedSquare(r, c)) {
        highlightSquare(coordinates);
      } else {
        if (isEnemy(r, c)) highlightSquareCapture(coordinates);
        break;
      }
    }
  }
  
  function calculateBishopMoves(color, row, col) {
    for (const [dr, dc] of [
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1]
      ]) {
      calculateSlidingMoves(color, row, col, dr, dc);
    }
  }
  
  function calculateRookMoves(color, row, col) {
    for (const [dr, dc] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0]
      ]) {
      calculateSlidingMoves(color, row, col, dr, dc);
    }
  }
  
  function calculateQueenMoves(color, row, col) {
    calculateRookMoves(color, row, col);
    calculateBishopMoves(color, row, col);
  }
  
  const knightMoves = [
    { row: -2, col: -1 }, { row: -2, col: 1 },
    { row: -1, col: -2 }, { row: -1, col: 2 },
    { row: 1, col: -2 }, { row: 1, col: 2 },
    { row: 2, col: -1 }, { row: 2, col: 1 }
  ];
  
  // Destaca os destinos do cavalo conforme a cor
  function calculateKnightMoves(color, row, col) {
    const isEnemy = color === 'white' ? isOccupiedByBlack : isOccupiedByWhite;
    const isOwn = color === 'white' ? isOccupiedByWhite : isOccupiedByBlack;
    for (const move of knightMoves) {
      const newRow = row + move.row;
      const newCol = col + move.col;
      if (!isValidSquare(newRow, newCol)) continue;
      const coordinates = getChessCoordinates(newRow, newCol);
      if (isEnemy(newRow, newCol)) {
        highlightSquareCapture(coordinates);
      } else if (!isOwn(newRow, newCol)) {
        highlightSquare(coordinates);
      }
    }
  }
  
  const kingMoves = [
    { row: -1, col: -1 }, { row: -1, col: 0 },
    { row: -1, col: 1 }, { row: 0, col: -1 },
    { row: 0, col: 1 }, { row: 1, col: -1 },
    { row: 1, col: 0 }, { row: 1, col: 1 }
  ];
  
  // Calcula os movimentos possíveis dos rei branco
  function calculateWhiteKingMoves(row, col) {
    const is960 = getChessVariant() === 'chess960';
    const hasShortCastle = !is960 && isShortCastleValid(
      'white',
      isPieceMoved('white', 'King-W'),
      isPieceMoved('white', 'Rook-K-W')
    );
    
    const hasLongCastle = !is960 && isLongCastleValid(
      'white',
      isPieceMoved('white', 'King-W'),
      isPieceMoved('white', 'Rook-Q-W')
    );
    
    for (const move of kingMoves) {
      const newRow = row + move.row;
      const newCol = col + move.col;
      
      if (!isValidSquare(newRow, newCol)) continue;
      
      if (
        !isKingDestinationSafe(
          row, col, newRow, newCol, 'white'
        )
      ) {
        continue;
      }
      
      const coordinates = getChessCoordinates(newRow, newCol);
      
      if (isOccupiedByBlack(newRow, newCol)) {
        highlightSquareCapture(coordinates);
      } else if (!isOccupiedSquare(newRow, newCol)) {
        highlightSquare(coordinates);
      }
    }
    
    if (
      row === 7 &&
      col === 4 &&
      hasShortCastle &&
      !isOccupiedSquare(7, 5) &&
      !isOccupiedSquare(7, 6)
    ) {
      highlightSquare(getChessCoordinates(7, 6));
    }
    
    if (
      row === 7 &&
      col === 4 &&
      hasLongCastle &&
      !isOccupiedSquare(7, 3) &&
      !isOccupiedSquare(7, 2) &&
      !isOccupiedSquare(7, 1)
    ) {
      highlightSquare(getChessCoordinates(7, 2));
    }
  }
  
  // Calcula os movimentos possíveis do rei preto
  function calculateBlackKingMoves(row, col) {
    const is960 = getChessVariant() === 'chess960';
    const hasShortCastle = !is960 && isShortCastleValid(
      'black',
      isPieceMoved('black', 'King-B'),
      isPieceMoved('black', 'Rook-K-B')
    );
    
    const hasLongCastle = !is960 && isLongCastleValid(
      'black',
      isPieceMoved('black', 'King-B'),
      isPieceMoved('black', 'Rook-Q-B')
    );
    
    for (const move of kingMoves) {
      const newRow = row + move.row;
      const newCol = col + move.col;
      
      if (!isValidSquare(newRow, newCol)) continue;
      
      if (
        !isKingDestinationSafe(
          row, col, newRow, newCol, 'black'
        )
      ) {
        continue;
      }
      
      const coordinates = getChessCoordinates(newRow, newCol);
      
      if (isOccupiedByWhite(newRow, newCol)) {
        highlightSquareCapture(coordinates);
      } else if (!isOccupiedSquare(newRow, newCol)) {
        highlightSquare(coordinates);
      }
    }
    
    if (
      row === 0 &&
      col === 4 &&
      hasShortCastle &&
      !isOccupiedSquare(0, 5) &&
      !isOccupiedSquare(0, 6)
    ) {
      highlightSquare(getChessCoordinates(0, 6));
    }
    
    if (
      row === 0 &&
      col === 4 &&
      hasLongCastle &&
      !isOccupiedSquare(0, 3) &&
      !isOccupiedSquare(0, 2) &&
      !isOccupiedSquare(0, 1)
    ) {
      highlightSquare(getChessCoordinates(0, 2));
    }
  }
  
  // Calcula os movimentos válidos conforme o tipo e a posição da peça
  function calculateValidMoves(pieceType, color, row, col) {
    clearHighlightedSquares();
    
    switch (pieceType) {
      case 'Pawn':
        calculatePawnMoves(color, row, col);
        break;
        
      case 'Rook-Q-W':
      case 'Rook-K-W':
        calculateRookMoves('white', row, col);
        break;
        
      case 'Rook-Q-B':
      case 'Rook-K-B':
        calculateRookMoves('black', row, col);
        break;
        
      case 'King-W':
        calculateWhiteKingMoves(row, col);
        break;
        
      case 'King-B':
        calculateBlackKingMoves(row, col);
        break;
        
      case 'Bishop-W':
        calculateBishopMoves('white', row, col);
        break;
        
      case 'Bishop-B':
        calculateBishopMoves('black', row, col);
        break;
        
      case 'Queen-W':
        calculateQueenMoves('white', row, col);
        break;
        
      case 'Queen-B':
        calculateQueenMoves('black', row, col);
        break;
        
      case 'Knight-W':
        calculateKnightMoves('white', row, col);
        break;
        
      case 'Knight-B':
        calculateKnightMoves('black', row, col);
        break;
    }
  }
  
  return {
    calculateValidMoves,
    clearHighlightedSquares,
    clearHighlightedSquaresCapture
  };
}

// Identifica deslocamentos entre posições consecutivas, inclusive roque e promoção
export function getBoardDisplacements(before, after) {
  const same = (a, b) => a.row === b.row && a.col === b.col &&
    a.color === b.color && a.type === b.type;
  const removed = before.filter(a => !after.some(b => same(a, b)));
  const added = after.filter(b => !before.some(a => same(a, b)));
  const moves = [];
  for (const to of added) {
    let index = removed.findIndex(from => from.color === to.color && from.type === to.type);
    if (index < 0) index = removed.findIndex(from => from.color === to.color &&
      (from.type === 'Pawn' || to.type === 'Pawn') && Math.abs(from.row - to.row) === 1);
    if (index >= 0) moves.push({ from: removed.splice(index, 1)[0], to });
  }
  return moves;
}

// Mantém os efeitos visuais independentes do estado oficial e do relógio
export function createBoardEffects(board) {
  const animations = new Set();
  const square = ({ row, col }) => board.querySelector(`:scope > [data-row="${row}"][data-col="${col}"]`);
  
  function snapshot() {
    return [...board.querySelectorAll(':scope > [data-row][data-col] > .chess-piece')].map(piece => ({
      row: Number(piece.dataset.row),
      col: Number(piece.dataset.col),
      color: piece.classList.contains('white') ? 'white' : 'black',
      type: piece.dataset.type
    }));
  }
  
  function cancel() {
    for (const animation of animations) animation.cancel();
    animations.clear();
  }
  
  function highlight(moves = []) {
    board.querySelectorAll('.last-move-square').forEach(el => el.classList.remove('last-move-square'));
    for (const { from, to } of moves) {
      square(from)?.classList.add('last-move-square');
      square(to)?.classList.add('last-move-square');
    }
  }
  
  function check(colors = []) {
    board.querySelectorAll('.king-in-check').forEach(el => el.classList.remove('king-in-check'));
    for (const color of colors) board.querySelector(`.chess-piece.king.${color}`)?.parentElement.classList.add('king-in-check');
  }
  
  function animate(moves, skip = null) {
    cancel();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const { from, to } of moves) {
      if (skip && from.row === skip.row && from.col === skip.col) continue;
      const origin = square(from),
        destination = square(to);
      const image = destination?.querySelector(':scope > .chess-piece > img');
      if (!origin || !image?.animate) continue;
      const direction = board.classList.contains('black-perspective') ? -1 : 1;
      const x = (origin.offsetLeft - destination.offsetLeft) * direction;
      const y = (origin.offsetTop - destination.offsetTop) * direction;
      const animation = image.animate([{ transform: `translate(${x}px, ${y}px)` },
        { transform: 'translate(0, 0)' }
      ], { duration: 150, easing: 'ease-out' });
      destination.classList.add('piece-animating');
      
      animations.add(animation);
      animation.onfinish = animation.oncancel = () => {
        destination.classList.remove('piece-animating');
        animations.delete(animation);
      };
    }
  }
  // Pisca a casa do rei ao tentar um movimento ilegal
  function flashInvalidKingMove(piece, getCheckedColors) {
    if (!piece) return;
    
    const color = piece.classList.contains('white') ? 'white' : 'black';
    
    const square = board.querySelector(
      `:scope > .king-in-check:has(> .chess-piece.king.${color})`
    );
    
    if (!square) return;
    
    square.classList.remove('king-invalid-move');
    
    void square.offsetWidth;
    
    square.classList.add('king-invalid-move');
    
    square.onanimationend = event => {
      if (event.animationName !== 'king-invalid-flash') return;
      
      square.classList.remove('king-invalid-move');
      
      check(getCheckedColors());
      
      square.onanimationend = null;
    };
  }
  
  // Pisca a casa de destino de um movimento inválido
  function flashInvalidSquare(square) {
    if (!square || board.querySelector(':scope > .king-in-check')) return;
    
    square.classList.remove('invalid-move-square');
    
    void square.offsetWidth;
    
    square.classList.add('invalid-move-square');
    
    square.addEventListener('animationend', event => {
      if (event.animationName !== 'invalid-square-flash') return;
      
      square.classList.remove('invalid-move-square');
    }, { once: true });
  }
  
  return { snapshot, cancel, highlight, check, animate, flashInvalidKingMove, flashInvalidSquare };
}
