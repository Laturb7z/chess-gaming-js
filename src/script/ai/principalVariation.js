// Code Made By Laturb7z | Vitor Almeida

const PIECE_VALUES = {
  Pawn: 1,
  Knight: 3,
  Bishop: 3,
  Rook: 5,
  Queen: 9,
  King: 0
};

const PROMOTION_TYPES = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight'
};

// Recupera o tipo básico da peça
export function getPieceKind(piece) {
  return String(piece.type).split('-')[0];
}

// Recupera o valor material da peça
export function getPieceValue(piece) {
  return PIECE_VALUES[getPieceKind(piece)] ?? 0;
}

// Converte uma casa algébrica em coordenadas
function parseSquare(square) {
  return {
    row: 8 - Number(square[1]),
    col: square.charCodeAt(0) - 97
  };
}

// Calcula o balanço material pela perspectiva do jogador
export function getMaterialBalance(pieces, color) {
  return pieces.reduce((balance, piece) => {
    const value = getPieceValue(piece);

    return balance + (
      piece.color === color ? value : -value
    );
  }, 0);
}

// Identifica os movimentos de roque no formato UCI
function getCastlingPlan(pieces, piece, from, to, chess960) {
  if (getPieceKind(piece) !== 'King') {
    return null;
  }

  const homeRow = piece.color === 'white' ? 7 : 0;

  if (from.row !== homeRow || to.row !== homeRow) {
    return null;
  }

  let rook;
  let kingside;

  if (chess960) {
    // No Chess960, o destino UCI é a casa da torre
    rook = pieces.find(candidate =>
      candidate.row === to.row &&
      candidate.col === to.col &&
      candidate.color === piece.color &&
      getPieceKind(candidate) === 'Rook'
    );

    if (!rook) return null;

    kingside = rook.col > from.col;
  } else {
    // No clássico, o destino UCI é a casa final do rei
    if (
      from.col !== 4 ||
      ![2, 6].includes(to.col)
    ) {
      return null;
    }

    kingside = to.col === 6;

    rook = pieces.find(candidate =>
      candidate.row === homeRow &&
      candidate.col === (kingside ? 7 : 0) &&
      candidate.color === piece.color &&
      getPieceKind(candidate) === 'Rook'
    );

    if (!rook) return null;
  }

  const kingCol = kingside ? 6 : 2;
  const rookCol = kingside ? 5 : 3;

  const blocked = pieces.some(candidate =>
    candidate !== piece &&
    candidate !== rook &&
    candidate.row === homeRow && [kingCol, rookCol].includes(candidate.col)
  );

  if (blocked) return null;

  return {
    rook,
    kingCol,
    rookCol,
    side: kingside ? 'kingside' : 'queenside'
  };
}

// Simula a variante principal sem modificar o estado original
export function simulatePrincipalVariation(state, pv, color) {
  if (
    !Array.isArray(state?.pieces) ||
    !Array.isArray(pv) ||
    !pv.length ||
    !['white', 'black'].includes(color)
  ) {
    return null;
  }

  const pieces = state.pieces.map(piece => ({ ...piece }));
  const chess960 = state.chessVariant === 'chess960';

  const initialBalance = getMaterialBalance(pieces, color);

  const moves = [];

  let currentPlayer = state.currentPlayer;
  let minimumBalance = initialBalance;
  let enPassantTarget = state.enPassantTarget ? { ...state.enPassantTarget } :
    null;

  for (const uci of pv) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
      break;
    }

    const from = parseSquare(uci.slice(0, 2));
    const to = parseSquare(uci.slice(2, 4));

    const piece = pieces.find(piece =>
      piece.row === from.row &&
      piece.col === from.col
    );

    if (!piece || piece.color !== currentPlayer) {
      break;
    }

    const kind = getPieceKind(piece);

    const castling = getCastlingPlan(
      pieces,
      piece,
      from,
      to,
      chess960
    );

    if (castling) {
      piece.col = castling.kingCol;
      castling.rook.col = castling.rookCol;
      enPassantTarget = null;

      const balance = getMaterialBalance(pieces, color);

      moves.push({
        uci,
        color: currentPlayer,
        piece: kind,
        captured: null,
        capturedValue: 0,
        promotion: null,
        castling: castling.side,
        balance,
        materialChange: balance - initialBalance
      });

      currentPlayer = currentPlayer === 'white' ?
        'black' :
        'white';

      continue;
    }

    let captured = pieces.find(piece =>
      piece.row === to.row &&
      piece.col === to.col
    );

    if (
      captured?.color === piece.color ||
      (kind === 'King' && Math.abs(to.col - from.col) > 1)
    ) {
      break;
    }

    let enPassant = false;

    // Identifica a captura en passant
    if (
      kind === 'Pawn' &&
      from.col !== to.col &&
      !captured
    ) {
      const direction = piece.color === 'white' ? -1 : 1;

      const validTarget =
        enPassantTarget?.row === to.row &&
        enPassantTarget?.col === to.col &&
        to.row === from.row + direction &&
        Math.abs(to.col - from.col) === 1;

      if (!validTarget) break;

      captured = pieces.find(candidate =>
        candidate.row === from.row &&
        candidate.col === to.col &&
        candidate.color !== piece.color &&
        getPieceKind(candidate) === 'Pawn'
      );

      if (!captured) break;

      enPassant = true;
    }

    const promotion = uci[4];

    const requiresPromotion =
      kind === 'Pawn' &&
      to.row === (piece.color === 'white' ? 0 : 7);

    if (Boolean(promotion) !== requiresPromotion) {
      break;
    }

    if (captured && getPieceKind(captured) === 'King') {
      break;
    }

    const capturedType = captured ?
      getPieceKind(captured) :
      null;

    const capturedValue = captured ?
      getPieceValue(captured) :
      0;

    if (captured) {
      pieces.splice(pieces.indexOf(captured), 1);
    }

    piece.row = to.row;
    piece.col = to.col;

    // A oportunidade de en passant expira após cada lance
    enPassantTarget = null;

    if (
      kind === 'Pawn' &&
      from.col === to.col &&
      from.row === (piece.color === 'white' ? 6 : 1) &&
      to.row - from.row === (piece.color === 'white' ? -2 : 2)
    ) {
      enPassantTarget = {
        row: (from.row + to.row) / 2,
        col: to.col
      };
    }

    if (promotion) {
      const suffix = piece.color === 'white' ? 'W' : 'B';

      piece.type = `${PROMOTION_TYPES[promotion]}-${suffix}`;
      piece.promoted = true;
    }

    const balance = getMaterialBalance(pieces, color);

    minimumBalance = Math.min(minimumBalance, balance);

    moves.push({
      uci,
      color: currentPlayer,
      piece: kind,
      captured: capturedType,
      capturedValue,
      enPassant,
      promotion: promotion ?? null,
      balance,
      materialChange: balance - initialBalance
    });

    currentPlayer = currentPlayer === 'white' ?
      'black' :
      'white';
  }

  const finalBalance = getMaterialBalance(pieces, color);

  return {
    initialBalance,
    finalBalance,
    minimumBalance,
    materialChange: finalBalance - initialBalance,
    maximumMaterialLoss: initialBalance - minimumBalance,
    simulatedMoves: moves.length,
    complete: moves.length === pv.length,
    moves
  };
}

// Identifica ofertas de peças com compensação material imediata
export function hasImmediateMaterialRecovery(simulation) {
  if (!simulation?.moves || simulation.moves.length < 2) {
    return false;
  }

  const [capture, reply] = simulation.moves;

  return (
    capture.capturedValue >= 3 &&
    reply.color !== capture.color &&
    reply.capturedValue >= capture.capturedValue &&
    reply.materialChange >= 0
  );
}
