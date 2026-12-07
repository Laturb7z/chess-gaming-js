// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { createDrawRules } from '../core/drawRules.js';
import { isValidMove } from '../core/pieceMovement.js';

import { captureGameState } from './gameState.js';

import {
  isMoveKingSafe,
  isSquareAttacked
} from '../core/gameRules.js';

import {
  getChess960Position,
  planChess960Castle,
  applyChess960Castle
} from '../chess960/chess960.js';

const VALID_RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];

const SAN_PATTERN =
  /^(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8](?:=[QRBN])?)[+#]?$/;

const INITIAL_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FEN_PIECES = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King'
};

// Extrai os cabeçalhos e os lances de uma partida PGN
export function parsePGN(pgn) {
  if (typeof pgn !== 'string' || !pgn.trim()) {
    throw new Error('O PGN está vazio.');
  }
  
  const headers = Object.create(null);
  const moves = [];
  const clocks = [];
  
  let result = null;
  let variationDepth = 0;
  let insideComment = false;
  
  let text = pgn.replace(/^\uFEFF/, '').trim();
  
  const headerPattern =
    /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\s*\]/;
  
  let match;
  
  while ((match = text.match(headerPattern))) {
    headers[match[1]] = match[2].replace(/\\(["\\])/g, '$1');
    text = text.slice(match[0].length);
  }
  
  
  let mainLine = '';
  let comment = '';
  let insideLineComment = false;
  
  for (const char of text) {
    if (insideLineComment) {
      if (char === '\n' || char === '\r') {
        insideLineComment = false;
        if (variationDepth === 0) mainLine += ' ';
      }
      continue;
    }
    if (insideComment) {
      if (char === '}') {
        insideComment = false;
        const clock = /\[%clk\s+(\d+):(\d{2}):(\d{2}(?:\.\d+)?)\]/.exec(comment);
        if (variationDepth === 0 && clock && Number(clock[2]) < 60 && Number(clock[3]) < 60) {
          const ms = Math.round((Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000);
          if (Number.isSafeInteger(ms)) mainLine += ` @clk${ms} `;
        }
      } else comment += char;
      continue;
    }
    
    // O ponto e vírgula inicia comentário de linha somente fora das chaves
    if (char === ';') {
      insideLineComment = true;
      mainLine += ' ';
      continue;
    }

    if (char === '{') {
      insideComment = true;
      comment = '';
      mainLine += ' ';
      continue;
    }
    
    if (char === '(') {
      variationDepth++;
      mainLine += ' ';
      continue;
    }
    
    if (char === ')') {
      variationDepth--;
      if (variationDepth === 0) mainLine += ' ';
      
      if (variationDepth < 0) {
        throw new Error('Variante PGN inválida.');
      }
      
      continue;
    }
    
    if (variationDepth === 0) {
      mainLine += char;
    }
  }
  
  if (insideComment || variationDepth !== 0) {
    throw new Error('O PGN contém comentários ou variantes incompletas.');
  }
  
  const tokens = mainLine
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(?:\.\.)?/g, ' ')
    .replace(/[!?]+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  
  for (let token of tokens) {
    if (/^@clk\d+$/.test(token)) {
      if (moves.length && result === null) clocks[moves.length - 1] = Number(token.slice(4));
      continue;
    }
    if (result !== null) {
      throw new Error('O PGN contém dados após o resultado da partida.');
    }
    
    if (VALID_RESULTS.includes(token)) {
      result = token;
      continue;
    }
    
    if (token === 'e.p.') continue;
    
    // Padroniza a notação de roque
    token = token.replace(/^0-0(?:-0)?/, value =>
      value.replace(/0/g, 'O')
    );
    
    if (!SAN_PATTERN.test(token)) {
      throw new Error(`Notação PGN inválida: ${token}`);
    }
    
    moves.push(token);
    clocks.push(null);
  }
  
  if (!moves.length) {
    throw new Error('Nenhum lance encontrado no PGN.');
  }
  
  if (headers.Result && !VALID_RESULTS.includes(headers.Result)) {
    throw new Error('Resultado PGN inválido.');
  }
  
  if (result && headers.Result && result !== headers.Result) {
    throw new Error('Os resultados informados no PGN são diferentes.');
  }
  
  result = result ?? headers.Result ?? '*';
  
  // Identifica somente as variantes suportadas pelo jogo
const variantName = (headers.Variant ?? '')
  .trim()
  .toLowerCase();

let variant = 'classic';

if (/^(?:chess\s*960|fischer[\s-]*random(?:\s*chess)?|fischerandom|frc)$/.test(variantName)) {
  variant = 'chess960';
} else if (
  variantName &&
  !['standard', 'classic', 'classical', 'chess', 'normal'].includes(variantName)
) {
  throw new Error(`Variante não suportada: ${headers.Variant}`);
}
  
  return {
    headers,
    moves,
    clocks,
    result: result === '1/2-1/2' ? '½-½' : result,
    variant,
    initialFEN: headers.FEN ?? null,
    white: headers.White ?? 'Brancas',
    black: headers.Black ?? 'Pretas',
    originalPGN: pgn
  };
}

// Cria uma peça virtual compatível com as regras do jogo
function createVirtualPiece(type, color, row, col) {
  const piece = document.createElement('div');
  
  piece.className = `chess-piece ${color}`;
  
  piece.dataset.type = type;
  piece.dataset.row = row;
  piece.dataset.col = col;
  
  if (type.startsWith('King-')) {
    piece.classList.add('king');
  }
  
  return piece;
}

// Cria as 64 casas de um tabuleiro independente
export function createVirtualBoard() {
  const board = document.createElement('div');
  
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const square = document.createElement('div');
      
      square.className =
        (row + col) % 2 === 0 ?
        'light-square' :
        'darker-square';
      
      square.dataset.row = row;
      square.dataset.col = col;
      
      board.appendChild(square);
    }
  }
  
  return board;
}

// Identifica as torres originais e recupera os direitos de roque
function parseCastlingRights(board, castling) {
  const rights = {
    WkingMoved: true,
    BkingMoved: true,
    WKrookMoved: true,
    WQrookMoved: true,
    BKrookMoved: true,
    BQrookMoved: true
  };
  
  if (!/^(?:-|[KQkqA-Ha-h]+)$/.test(castling)) {
    throw new Error('FEN inválido: direitos de roque incorretos.');
  }
  
  if (castling === '-') return rights;
  
  for (const symbol of castling) {
    const color = symbol === symbol.toUpperCase() ?
      'white' :
      'black';
    
    const suffix = color === 'white' ? 'W' : 'B';
    const row = color === 'white' ? 7 : 0;
    
    const king = board.querySelector(
      `.chess-piece.king.${color}`
    );
    
    const kingCol = Number(king.dataset.col);
    
    if (Number(king.dataset.row) !== row) {
      throw new Error('FEN inválido: rei fora da fileira de roque.');
    }
    
    const rooks = [...board.querySelectorAll(
      `.chess-piece.${color}[data-type^="Rook-"][data-row="${row}"]`
    )];
    
    const letter = symbol.toUpperCase();
    
    let rook;
    
    // X-FEN: seleciona a torre mais externa do lado indicado
    if (letter === 'K') {
      rook = rooks
        .filter(piece => Number(piece.dataset.col) > kingCol)
        .sort((a, b) => Number(b.dataset.col) - Number(a.dataset.col))[0];
      
    } else if (letter === 'Q') {
      rook = rooks
        .filter(piece => Number(piece.dataset.col) < kingCol)
        .sort((a, b) => Number(a.dataset.col) - Number(b.dataset.col))[0];
      
    } else {
      // Shredder-FEN: identifica a coluna exata da torre
      const col = 'ABCDEFGH'.indexOf(letter);
      
      rook = rooks.find(
        piece => Number(piece.dataset.col) === col
      );
    }
    
    if (!rook) {
      throw new Error('FEN inválido: torre de roque não encontrada.');
    }
    
    const side = Number(rook.dataset.col) > kingCol ?
      'K' :
      'Q';
    
    const right = `${suffix}${side}rookMoved`;
    
    if (!rights[right]) {
      throw new Error('FEN inválido: direito de roque duplicado.');
    }
    
    rook.dataset.type = `Rook-${side}-${suffix}`;
    rook.dataset.castlingRight = right;
    
    rights[`${suffix}kingMoved`] = false;
    rights[right] = false;
  }
  
  for (const rook of board.querySelectorAll('.chess-piece[data-type^="Rook-"]')) {
    if (rook.dataset.castlingRight) continue;
    const suffix = rook.classList.contains('white') ? 'W' : 'B';
    if (!rights[`${suffix}QrookMoved`]) rook.dataset.type = `Rook-K-${suffix}`;
    if (!rights[`${suffix}KrookMoved`] && !rights[`${suffix}QrookMoved`]) {
      rook.classList.add('promoted');
      rook.setAttribute('promoted', '');
    }
  }
  return rights;
}

// Converte a casa de en passant para o formato interno do jogo
function parseEnPassant(board, enPassant, currentPlayer) {
  if (enPassant === '-') return null;
  
  if (!/^[a-h][36]$/.test(enPassant)) {
    throw new Error('FEN inválido: casa de en passant incorreta.');
  }
  
  const row = 8 - Number(enPassant[1]);
  const col = 'abcdefgh'.indexOf(enPassant[0]);
  
  const expectedRow = currentPlayer === 'white' ? 2 : 5;
  
  if (row !== expectedRow) {
    throw new Error('FEN inválido: en passant incompatível com o turno.');
  }
  
  const pawnRow = row + (currentPlayer === 'white' ? 1 : -1);
  
  const opponent = currentPlayer === 'white' ?
    'black' :
    'white';
  
  const pawn = board.querySelector(
    `.chess-piece.${opponent}[data-type="Pawn"][data-row="${pawnRow}"][data-col="${col}"]`
  );
  
  const target = board.children[row * 8 + col];
  
  if (!pawn || target.querySelector('.chess-piece')) {
    throw new Error('FEN inválido: posição de en passant incorreta.');
  }
  
  return {
    row,
    col,
    pawnRow,
    pawnCol: col
  };
}

// Reconstrói uma posição FEN em um tabuleiro independente
export function createPositionFromFEN(fen = INITIAL_FEN) {
  const fields = fen.trim().split(/\s+/);
  
  if (fields.length !== 6) {
    throw new Error('FEN inválido: são esperados seis campos.');
  }
  
  const [
    placement,
    turn,
    castling,
    enPassant,
    halfmove,
    fullmove
  ] = fields;
  
  const ranks = placement.split('/');
  
  if (ranks.length !== 8) {
    throw new Error('FEN inválido: são esperadas oito fileiras.');
  }
  
  if (!['w', 'b'].includes(turn)) {
    throw new Error('FEN inválido: jogador da vez desconhecido.');
  }
  
  const board = createVirtualBoard();
  
  for (let row = 0; row < 8; row++) {
    let col = 0;
    
    for (const symbol of ranks[row]) {
      if (/^[1-8]$/.test(symbol)) {
        col += Number(symbol);
        continue;
      }
      
      const name = FEN_PIECES[symbol.toLowerCase()];
      
      if (!name || col > 7) {
        throw new Error('FEN inválido: posição de peça incorreta.');
      }
      
      const color = symbol === symbol.toUpperCase() ?
        'white' :
        'black';
      
      const suffix = color === 'white' ? 'W' : 'B';
      
      const type = name === 'Pawn' ?
        'Pawn' :
        name === 'Rook' ?
        `Rook-Q-${suffix}` :
        `${name}-${suffix}`;
      
      const square = board.children[row * 8 + col];
      
      square.appendChild(
        createVirtualPiece(type, color, row, col)
      );
      
      col++;
    }
    
    if (col !== 8) {
      throw new Error('FEN inválido: quantidade incorreta de casas.');
    }
  }
  
  for (const color of ['white', 'black']) {
    const kings = board.querySelectorAll(
      `.chess-piece.king.${color}`
    );
    
    if (kings.length !== 1) {
      throw new Error('FEN inválido: quantidade incorreta de reis.');
    }
  }
  
  const currentPlayer = turn === 'w' ? 'white' : 'black';
  
  const halfmoveClock = Number(halfmove);
  const fullmoveNumber = Number(fullmove);
  
  if (
    !/^\d+$/.test(halfmove) ||
    !Number.isSafeInteger(halfmoveClock) ||
    !/^\d+$/.test(fullmove) ||
    !Number.isSafeInteger(fullmoveNumber) ||
    fullmoveNumber < 1
  ) {
    throw new Error('FEN inválido: contadores de movimentos incorretos.');
  }
  
  const castlingRights = parseCastlingRights(
    board,
    castling
  );
  
  const enPassantTarget = parseEnPassant(
    board,
    enPassant,
    currentPlayer
  );
  
  return {
    board,
    currentPlayer,
    castling,
    castlingRights,
    enPassantTarget,
    halfmoveClock,
    fullmoveNumber
  };
}

// Interpreta a notação SAN e identifica as informações do movimento
export function parseSAN(san) {
  const notation = san
    .trim()
    .replace(/[!?]+$/g, '')
    .replace(/0/g, 'O');
  
  const check = notation.endsWith('+');
  const checkmate = notation.endsWith('#');
  
  const move = notation.replace(/[+#]+$/, '');
  
  // Identifica os movimentos de roque
  if (move === 'O-O' || move === 'O-O-O') {
    return {
      san,
      piece: 'King',
      castling: move === 'O-O' ? 'K' : 'Q',
      check,
      checkmate
    };
  }
  
  const match = move.match(
    /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?$/
  );
  
  if (!match) {
    throw new Error(`Notação SAN inválida: ${san}`);
  }
  
  const [,
    piece,
    originFile,
    originRank,
    capture,
    destination,
    promotion
  ] = match;
  
  const pieceTypes = {
    K: 'King',
    Q: 'Queen',
    R: 'Rook',
    B: 'Bishop',
    N: 'Knight'
  };
  
  if (!piece && (
      originRank ||
      (capture && !originFile) ||
      (!capture && originFile)
    )) {
    throw new Error(`Movimento de peão inválido: ${san}`);
  }
  
  if (promotion && (
      piece ||
      !/[18]$/.test(destination)
    )) {
    throw new Error(`Promoção inválida: ${san}`);
  }
  
  if (!piece && /[18]$/.test(destination) && !promotion) {
    throw new Error(`Promoção ausente: ${san}`);
  }
  
  return {
    san,
    piece: pieceTypes[piece] || 'Pawn',
    originRow: originRank ?
      8 - Number(originRank) :
      null,
    originCol: originFile ?
      'abcdefgh'.indexOf(originFile) :
      null,
    row: 8 - Number(destination[1]),
    col: 'abcdefgh'.indexOf(destination[0]),
    capture: Boolean(capture),
    promotion: promotion ?
      pieceTypes[promotion] :
      null,
    castling: null,
    check,
    checkmate
  };
}

// Identifica a peça responsável pelo movimento SAN
export function resolveSANMove(position, move) {
  const {
    board,
    currentPlayer,
    enPassantTarget
  } = position;
  
  // O roque possui um tratamento específico
  if (move.castling) {
    throw new Error(
      `Roque exige execução específica: ${move.san}`
    );
  }
  
  const destinationSquare = board.querySelector(
    `[data-row="${move.row}"][data-col="${move.col}"]`
  );
  
  if (!destinationSquare) {
    throw new Error(`Destino inválido: ${move.san}`);
  }
  
  const capturedPiece = destinationSquare.querySelector(
    '.chess-piece'
  );
  
  const pieces = Array.from(
    board.querySelectorAll(
      `.chess-piece.${currentPlayer}`
    )
  );
  
  const candidates = pieces.filter(piece => {
    const type = piece.dataset.type;
    const row = Number(piece.dataset.row);
    const col = Number(piece.dataset.col);
    
    if (type.split('-')[0] !== move.piece) {
      return false;
    }
    
    if (move.originRow !== null && row !== move.originRow) {
      return false;
    }
    
    if (move.originCol !== null && col !== move.originCol) {
      return false;
    }
    
    // Impede que um movimento comum do rei seja tratado como roque
    if (move.piece === 'King' && (
        Math.abs(move.row - row) > 1 ||
        Math.abs(move.col - col) > 1
      )) {
      return false;
    }
    
    // Identifica uma possível captura por en passant
    const isEnPassant =
      move.piece === 'Pawn' &&
      enPassantTarget != null &&
      move.row === enPassantTarget.row &&
      move.col === enPassantTarget.col &&
      Math.abs(move.col - col) === 1 &&
      !capturedPiece;
    
    if (move.capture !== Boolean(capturedPiece || isEnPassant)) {
      return false;
    }
    
    if (!isValidMove(
        piece,
        move.row,
        move.col,
        enPassantTarget ?? null,
        board
      )) {
      return false;
    }
    
    return isMoveKingSafe(
      piece,
      move.row,
      move.col,
      enPassantTarget ?? null,
      board
    );
  });
  
  if (!candidates.length) {
    throw new Error(
      `Nenhuma peça válida encontrada para: ${move.san}`
    );
  }
  
  if (candidates.length > 1) {
    throw new Error(
      `Movimento SAN ambíguo: ${move.san}`
    );
  }
  
  const piece = candidates[0];
  
  return {
    piece,
    fromRow: Number(piece.dataset.row),
    fromCol: Number(piece.dataset.col),
    toRow: move.row,
    toCol: move.col
  };
}

// Atualiza os direitos de roque após movimentações e capturas
function updateCastlingRights(position, piece, capturedPiece = null) {
  const rights = position.castlingRights;
  const suffix = piece.classList.contains('white') ? 'W' : 'B';
  
  // O movimento do rei elimina ambos os direitos de roque
  if (piece.dataset.type.startsWith('King-')) {
    rights[`${suffix}kingMoved`] = true;
    rights[`${suffix}KrookMoved`] = true;
    rights[`${suffix}QrookMoved`] = true;
  }
  
  if (piece.dataset.castlingRight) {
    rights[piece.dataset.castlingRight] = true;
  }
  
  if (capturedPiece?.dataset.castlingRight) {
    rights[capturedPiece.dataset.castlingRight] = true;
  }
  
  position.castling = [...position.castling]
    .filter(symbol => {
      if (symbol === '-') return false;
      
      const color = symbol === symbol.toUpperCase() ?
        'W' :
        'B';
      
      if (rights[`${color}kingMoved`]) return false;
      
      const letter = symbol.toUpperCase();
      
      if (letter === 'K' || letter === 'Q') {
        return !rights[`${color}${letter}rookMoved`];
      }
      
      const col = 'ABCDEFGH'.indexOf(letter);
      const row = color === 'W' ? 7 : 0;
      
      const rook = position.board.children[row * 8 + col]
        ?.querySelector('.chess-piece');
      
      return Boolean(
        rook?.dataset.castlingRight &&
        !rights[rook.dataset.castlingRight]
      );
    })
    .join('') || '-';
}

// Executa o roque clássico ou Chess960 no tabuleiro virtual
function executeSANCastling(position, move) {
  const {
    board,
    currentPlayer,
    castlingRights
  } = position;
  
  const row = currentPlayer === 'white' ? 7 : 0;
  const suffix = currentPlayer === 'white' ? 'W' : 'B';
  
  const side = move.castling === 'K' ? 'king' : 'queen';
  const right = `${suffix}${move.castling}rookMoved`;
  
  const opponent = currentPlayer === 'white' ?
    'black' :
    'white';
  
  const squareAt = (r, c) => board.children[r * 8 + c];
  
  const at = (r, c) =>
    squareAt(r, c)?.querySelector('.chess-piece') ?? null;
  
  const king = board.querySelector(
    `.chess-piece.king.${currentPlayer}`
  );
  
  const rook = board.querySelector(
    `.chess-piece[data-castling-right="${right}"]`
  );
  
  if (
    !king ||
    !rook ||
    Number(king.dataset.row) !== row ||
    Number(rook.dataset.row) !== row ||
    rook.hasAttribute('promoted')
  ) {
    throw new Error(`Roque inválido: ${move.san}`);
  }
  
  const kingCol = Number(king.dataset.col);
  const rookCol = Number(rook.dataset.col);
  
  // Avalia os ataques utilizando uma cópia do tabuleiro
  const attacked = (r, c, plan) => {
    const copy = board.cloneNode(true);
    
    const copyAt = (row, col) =>
      copy.children[row * 8 + col];
    
    if (c === plan.kingTo && c !== plan.kingFrom) return false;
    if (c !== plan.kingFrom) {
      const virtualKing = copyAt(r, plan.kingFrom)
        .querySelector('.chess-piece');
      
      virtualKing.remove();
    }
    
    return isSquareAttacked(r, c, opponent, copy);
  };
  
  // Reutiliza o planejamento de roque existente
  const plan = planChess960Castle({
    color: currentPlayer,
    side,
    kingCol,
    rookCol,
    at,
    attacked,
    kingHasMoved: castlingRights[`${suffix}kingMoved`],
    rookHasMoved: castlingRights[right]
  });
  
  if (!plan) {
    throw new Error(`Roque ilegal: ${move.san}`);
  }
  
  const finalBoard = board.cloneNode(true);
  
  const finalSquareAt = (r, c) =>
    finalBoard.children[r * 8 + c];
  
  const finalPlan = {
    ...plan,
    king: finalSquareAt(row, plan.kingFrom)
      .querySelector('.chess-piece'),
    rook: finalSquareAt(row, plan.rookFrom)
      .querySelector('.chess-piece')
  };
  
  if (
    !applyChess960Castle(finalPlan, finalSquareAt) ||
    isSquareAttacked(row, plan.kingTo, opponent, finalBoard)
  ) {
    throw new Error(`Roque deixa o rei em xeque: ${move.san}`);
  }
  
  // Executa o roque após todas as validações
  if (!applyChess960Castle(plan, squareAt)) {
    throw new Error(`Erro ao executar o roque: ${move.san}`);
  }
  
  updateCastlingRights(position, king);
  
  position.enPassantTarget = null;
  position.halfmoveClock++;
  
  if (currentPlayer === 'black') {
    position.fullmoveNumber++;
  }
  
  position.currentPlayer = opponent;
  
  return {
    san: move.san,
    piece: king.dataset.type,
    color: currentPlayer,
    fromRow: row,
    fromCol: plan.kingFrom,
    toRow: row,
    toCol: plan.kingTo,
    captured: null,
    isEnPassant: false,
    promotion: null,
    castling: move.castling,
    rookFromCol: plan.rookFrom,
    rookToCol: plan.rookTo
  };
}

// Executa um movimento comum no tabuleiro virtual
export function executeSANMove(position, move) {
  const { board, currentPlayer } = position;
  
  // Executa o roque por meio do planejamento específico
  if (move.castling) {
    return executeSANCastling(position, move);
  }
  
  const {
    piece,
    fromRow,
    fromCol,
    toRow,
    toCol
  } = resolveSANMove(position, move);
  
  const destinationSquare = board.querySelector(
    `[data-row="${toRow}"][data-col="${toCol}"]`
  );
  
  const isPawn = move.piece === 'Pawn';
  
  const promotionRow = currentPlayer === 'white' ? 0 : 7;
  
  const promotionTypes = {
    Q: 'Queen',
    R: 'Rook',
    B: 'Bishop',
    N: 'Knight',
    Queen: 'Queen',
    Rook: 'Rook',
    Bishop: 'Bishop',
    Knight: 'Knight'
  };
  
  let promotedType = null;
  
  if (move.promotion) {
    const chosenPiece = promotionTypes[move.promotion];
    
    if (!isPawn || toRow !== promotionRow || !chosenPiece) {
      throw new Error(`Promoção inválida: ${move.san}`);
    }
    
    const suffix = currentPlayer === 'white' ? 'W' : 'B';
    
    promotedType = chosenPiece === 'Rook' ?
      `Rook-Q-${suffix}` :
      `${chosenPiece}-${suffix}`;
  }
  
  if (isPawn && toRow === promotionRow && !promotedType) {
    throw new Error(`Promoção obrigatória: ${move.san}`);
  }
  
  let capturedPiece = destinationSquare.querySelector(
    '.chess-piece'
  );
  
  let isEnPassant = false;
  
  // Identifica a captura por en passant
  if (
    isPawn &&
    move.capture &&
    !capturedPiece &&
    position.enPassantTarget?.row === toRow &&
    position.enPassantTarget?.col === toCol
  ) {
    const { pawnRow, pawnCol } = position.enPassantTarget;
    
    const capturedSquare = board.querySelector(
      `[data-row="${pawnRow}"][data-col="${pawnCol}"]`
    );
    
    capturedPiece = capturedSquare?.querySelector(
      '.chess-piece'
    );
    
    isEnPassant = true;
    
    if (capturedPiece?.dataset.type !== 'Pawn') {
      throw new Error(`En passant inválido: ${move.san}`);
    }
  }
  
  if (move.capture && !capturedPiece) {
    throw new Error(`Captura inválida: ${move.san}`);
  }
  
  if (!move.capture && capturedPiece) {
    throw new Error(`Captura não indicada no SAN: ${move.san}`);
  }
  
  if (
    capturedPiece &&
    (
      capturedPiece.classList.contains(currentPlayer) ||
      capturedPiece.dataset.type.startsWith('King')
    )
  ) {
    throw new Error(`Captura ilegal: ${move.san}`);
  }
  
  const captured = capturedPiece ? {
    type: capturedPiece.dataset.type,
    color: capturedPiece.classList.contains('white') ?
      'white' :
      'black',
    row: Number(capturedPiece.dataset.row),
    col: Number(capturedPiece.dataset.col),
    promoted: capturedPiece.classList.contains('promoted')
  } : null;
  
  // Atualiza os direitos de roque antes de mover ou remover peças
  updateCastlingRights(position, piece, capturedPiece);
  
  capturedPiece?.remove();
  
  destinationSquare.appendChild(piece);
  
  if (promotedType) {
    piece.dataset.type = promotedType;
    piece.classList.add('promoted');
    piece.setAttribute('promoted', '');
  }
  
  piece.dataset.row = String(toRow);
  piece.dataset.col = String(toCol);
  
  // Limpa o alvo anterior de en passant
  position.enPassantTarget = null;
  
  if (isPawn && Math.abs(toRow - fromRow) === 2) {
    position.enPassantTarget = {
      row: (fromRow + toRow) / 2,
      col: fromCol,
      pawnRow: toRow,
      pawnCol: toCol
    };
  }
  
  position.halfmoveClock = isPawn || captured ?
    0 :
    position.halfmoveClock + 1;
  
  if (currentPlayer === 'black') {
    position.fullmoveNumber++;
  }
  
  position.currentPlayer = currentPlayer === 'white' ?
    'black' :
    'white';
  
  return {
    san: move.san,
    piece: piece.dataset.type,
    color: currentPlayer,
    fromRow,
    fromCol,
    toRow,
    toCol,
    captured,
    isEnPassant,
    promotion: promotedType
  };
}

// Recupera o tempo inicial e o incremento informados no PGN
function parsePGNTimeControl(timeControl) {
  const match = /^(\d+)(?:\+(\d+))?$/.exec(
    timeControl ?? ''
  );
  
  if (!match) {
    return {
      initialTimeSetting: null,
      incrementTimeSetting: null
    };
  }
  
  const initialTimeSetting = Number(match[1]) * 1000;
  const incrementTimeSetting = Number(match[2] ?? 0) * 1000;
  
  if (
    !Number.isSafeInteger(initialTimeSetting) ||
    !Number.isSafeInteger(incrementTimeSetting)
  ) {
    throw new Error('Controle de tempo PGN inválido.');
  }
  
  return {
    initialTimeSetting,
    incrementTimeSetting
  };
}

// Captura uma posição importada no formato de estado do jogo
function captureImportedState(position, game, history) {
  return {
    ...captureGameState({
      chessboard: position.board,
      chessVariant: game.variant,
      chess960Position: history.chess960Position,
      currentPlayer: position.currentPlayer,
      currentPlayer2: 'black',
      enPassantTarget: position.enPassantTarget,
      
      ...position.castlingRights,
      
      moveHistory: structuredClone(history.moves),
      capturedPieces: structuredClone(history.captures),
      
      gameOver: false,
      gameResult: '*',
      gameTermination: 'Partida em andamento',
      gameRound: 1,
      initialTimeSetting: history.timeControl.initialTimeSetting,
      incrementTimeSetting: history.timeControl.incrementTimeSetting,
      currentGameId: history.gameId,
      resultRegistered: false,
      halfmoveClock: position.halfmoveClock,
      positionHistory: history.positionHistory,
      drawOfferAvailable: false,
      clockState: {
        remainingTime: { ...history.remainingTime },
        clockRunning: false,
        activePlayer: position.currentPlayer,
        incrementTime: history.timeControl.incrementTimeSetting ?? 0
      },
      checkmateTitle: '',
      checkmateWinnerText: '',
      checkmateOverlayVisible: false
    }),
    
    imported: true,
    chess960Position: history.chess960Position,
    castling: position.castling,
    fullmoveNumber: position.fullmoveNumber
  };
}

// Registra os movimentos e as capturas da partida importada
function registerImportedMove(history, move) {
  history.moves.push({
    color: move.color,
    notation: move.san,
    san: move.san
  });
  
  if (!move.captured) return;
  
  const { type, color } = move.captured;
  
  history.captures[move.color].push({
    type,
    image: `assets/svg/${color}_${type.toLowerCase()}.svg`
  });
}

// Infere o relógio zerado somente quando o resultado indica derrota por tempo
export function applyImportedTimeout(game, state) {
  const termination = game.headers?.Termination ?? '';
  if (!/\b(?:por tempo|time forfeit|time out|timeout|on time|time forfeiture)\b/i.test(termination)) return;

  const loser = game.result === '1-0' ? 'black' :
    game.result === '0-1' ? 'white' : null;

  if (loser && state?.clockState?.remainingTime) {
    state.clockState.remainingTime[loser] = 0;
  }
}

// Reconstrói a partida e gera os estados do histórico
export function buildImportedGame(game) {
  if (game.variant === 'chess960' && !game.initialFEN) throw new Error('PGN Chess960 sem FEN inicial.');
  const position = createPositionFromFEN(
    game.initialFEN || undefined
  );
  
  const history = {
    gameId: crypto.randomUUID(),
    timeControl: parsePGNTimeControl(
      game.headers.TimeControl
    ),
    chess960Position: game.variant === 'chess960' ? identifyChess960(position) : 518,
    positionHistory: [],
    remainingTime: { white: null, black: null },
    moves: [],
    captures: {
      white: [],
      black: []
    }
  };
  
  const snapshots = [];
  const drawRules = createDrawRules({
    getBoard: () => position.board,
    getCurrentPlayer: () => position.currentPlayer,
    getEnPassantTarget: () => position.enPassantTarget,
    getCastlingState: () => position.castlingRights,
    isMoveKingSafe: (piece, row, col) => isMoveKingSafe(piece, row, col, position.enPassantTarget, position.board)
  });
  history.positionHistory.push(drawRules.getPositionKey());
  
  if (!game.initialFEN && history.timeControl.initialTimeSetting !== null) {
    history.remainingTime.white = history.timeControl.initialTimeSetting;
    history.remainingTime.black = history.timeControl.initialTimeSetting;
  }
  snapshots.push(
    captureImportedState(position, game, history)
  );
  
  for (const [index, san] of game.moves.entries()) {
    const move = parseSAN(san);
    
    const executedMove = executeSANMove(position, move);
    
    registerImportedMove(history, executedMove);
    history.remainingTime[executedMove.color] = game.clocks?.[index] ?? null;
    history.positionHistory.push(drawRules.getPositionKey());
    
    snapshots.push(
      captureImportedState(position, game, history)
    );
  }
  
  const finalState = snapshots[snapshots.length - 1];
  
  finalState.gameOver = game.result !== '*';
  finalState.gameResult = game.result;
  
  finalState.gameTermination =
    game.headers.Termination ||
    (finalState.gameOver ?
      'Motivo não registrado' :
      'Partida em andamento');
  
  finalState.checkmateTitle = game.result === '½-½' ? 'EMPATE!' : game.result === '*' ? 'PARTIDA INCOMPLETA' : 'FIM DE PARTIDA!';
  finalState.checkmateWinnerText = finalState.gameTermination !== 'Motivo não registrado' && game.result !== '*'
    ? finalState.gameTermination
    : game.result === '1-0' ? `${game.white} venceu`
      : game.result === '0-1' ? `${game.black} venceu`
        : game.result === '½-½' ? 'Empate' : 'Sem resultado oficial';
  applyImportedTimeout(game, finalState);
  finalState.gameOver = true;  
  return {
    ...game,
    id: history.gameId,
    mode: 'imported',
    endedAt: new Date().toISOString(),
    chess960Position: history.chess960Position,
    humanColor: 'white',
    states: snapshots,
    gameId: history.gameId,
    snapshots,
    finalState
  };
}
// Identifica a posição Scharnagl somente quando a formação inicial é reconhecível
function identifyChess960(position) {
  const rank = row => Array.from({ length: 8 }, (_, col) =>
    position.board.children[row * 8 + col].querySelector('.chess-piece')?.dataset.type.split('-')[0] ?? '').join(',');
  const white = rank(7);
  if (white !== rank(0) || position.board.querySelectorAll('.chess-piece').length !== 32 ||
      rank(1) !== Array(8).fill('Pawn').join(',') || rank(6) !== Array(8).fill('Pawn').join(',')) return null;
  for (let index = 0; index < 960; index++) {
    if (getChess960Position(index).map(type => type.split('-')[0]).join(',') === white) return index;
  }
  return null;
}


 // Identifica automaticamente a variante pelos direitos de roque
function detectFENVariant(position) {
  const { board, castling } = position;

  if (/[A-Ha-h]/.test(castling)) return 'chess960';

  for (const rook of board.querySelectorAll('[data-castling-right]')) {
    const color = rook.classList.contains('white') ? 'white' : 'black';
    const king = board.querySelector(`.chess-piece.king.${color}`);
    const expectedCol = rook.dataset.castlingRight[1] === 'K' ? 7 : 0;

    if (
      Number(rook.dataset.col) !== expectedCol ||
      Number(king.dataset.col) !== 4
    ) {
      return 'chess960';
    }
  }

  return 'classic';
}

// Importa uma posição isolada, sem inventar lances anteriores
export function parseFEN(fen) {
  if (typeof fen !== 'string' || !fen.trim()) {
    throw new Error('A FEN está vazia.');
  }

  const initialFEN = fen.trim().replace(/\s+/g, ' ');
  const position = createPositionFromFEN(initialFEN);
  const variant = detectFENVariant(position);
  const { board, currentPlayer } = position;
  const opponent = currentPlayer === 'white' ? 'black' : 'white';
  const king = board.querySelector(`.chess-piece.king.${opponent}`);

  if (isSquareAttacked(Number(king.dataset.row), Number(king.dataset.col), currentPlayer, board)) {
    throw new Error('FEN inválida: o rei do lado que acabou de jogar está em xeque.');
  }

  for (const piece of board.querySelectorAll('.chess-piece')) {
    if (piece.dataset.type === 'Pawn' && ['0', '7'].includes(piece.dataset.row)) {
      throw new Error('FEN inválida: peão na última fileira.');
    }
  }

  return {
    headers: {},
    moves: [],
    clocks: [],
    result: '*',
    variant,
    initialFEN,
    white: 'Brancas',
    black: 'Pretas',
    importFormat: 'FEN'
  };
}
