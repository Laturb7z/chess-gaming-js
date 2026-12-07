// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Recebe os dados do histórico, sem modificar o estado da partida
function renderCapturedPiecesUI(capturedPieces, whiteCaptures, blackCaptures) {
  whiteCaptures.innerHTML = '';
  blackCaptures.innerHTML = '';

  for (const color of ['white', 'black']) {
    const container = color === 'white' ? whiteCaptures : blackCaptures;

    for (const piece of capturedPieces[color]) {
      const img = document.createElement('img');
      img.src = piece.image;
      img.alt = piece.type;
      container.appendChild(img);
    }

    container.scrollLeft = container.scrollWidth;
  }
}

// Atualiza a visibilidade dos painéis da interface
function updatePanelsVisibilityUI(moveHistoryPanel, capturedPiecesPanel) {
  moveHistoryPanel.hidden = false;
  if (capturedPiecesPanel) capturedPiecesPanel.hidden = true;
}

// Centraliza a atualização dos painéis sem alterar os dados da partida
export function updateCapturedPiecesPanelsUI({
  capturedPieces,
  whiteCaptures,
  blackCaptures,
  moveHistory,
  moveHistoryPanel,
  capturedPiecesPanel
}) {
  if (whiteCaptures && blackCaptures) {
    renderCapturedPiecesUI(capturedPieces, whiteCaptures, blackCaptures);
  }

  if (moveHistory && moveHistoryPanel) {
    updatePanelsVisibilityUI(moveHistoryPanel, capturedPiecesPanel);
  }
}

const HISTORY_PIECE_SYMBOLS = {
  white: {
    K: '♔',
    R: '♖',
    Q: '♕',
    B: '♗',
    N: '♘'
  },
  black: {
    K: '♚',
    R: '♜',
    Q: '♛',
    B: '♝',
    N: '♞'
  }
};

// Exibe os símbolos das peças sem modificar a notação original
function formatMoveWithPieceSymbol(move, color) {
  if (!move) return '';

  const notation = move.san || move.notation || '';
  const symbols = HISTORY_PIECE_SYMBOLS[color];

  const pieceMap = move.san ? symbols : {
    ...symbols,
    R: symbols.K,
    T: symbols.R,
    D: symbols.Q,
    C: symbols.N
  };

  return notation
    .replace(/^([KRQBN TDC])(?=[a-h1-8x])/, (match, piece) =>
      pieceMap[piece] || match
    )
    .replace(/=([RQBN TDC])/g, (match, piece) =>
      pieceMap[piece] ? `=${pieceMap[piece]}` : match
    );
}

// Posiciona a rolagem horizontal no último lance exibido
export function scrollMoveHistoryToEnd(moveHistoryList) {
  if (!moveHistoryList) return;
  moveHistoryList.scrollLeft = moveHistoryList.scrollWidth;
}

// Exibe os lances e encaminha os cliques para o controlador da partida
export function renderMoveHistoryUI({
  moveHistoryList,
  moveHistory,
  currentMoveCount,
  initialMoveNumber = 1,
  startsBlack = false,
  analysisMode,
  analysisVariantActive,
  analysisVariantStart,
  onMoveClick
}) {
  if (!moveHistory.length) {
    moveHistoryList.replaceChildren();
    return;
  }

  const previousScrollLeft = moveHistoryList.scrollLeft;

  if (analysisMode) {
    const existingMoves = moveHistoryList.querySelectorAll(
      '.history-move[data-move-index]'
    );

    const sameHistory =
      existingMoves.length === moveHistory.length &&
      [...existingMoves].every((move, index) =>
        move.classList.contains('history-variant') ===
        Boolean(
          analysisVariantActive &&
          index >= analysisVariantStart
        ) &&
        move.firstChild?.textContent ===
        formatMoveWithPieceSymbol(
          moveHistory[index],
          moveHistory[index]?.color ?? (index % 2 ? 'black' : 'white')
        )
      );

    if (sameHistory) {
      const activeMove = moveHistoryList.querySelector(
        '.history-active'
      );

      const nextActive = existingMoves[currentMoveCount - 1];

      if (activeMove !== nextActive) {
        activeMove?.classList.remove('history-active');
        nextActive?.classList.add('history-active');
      }

      return;
    }
  }

  const fragment = document.createDocumentFragment();

  for (let i = startsBlack ? -1 : 0; i < moveHistory.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'history-row';

    const number = document.createElement('span');
    number.className = 'history-number';
    number.textContent = `${initialMoveNumber + Math.floor((i + (startsBlack ? 1 : 0)) / 2)}.`;

    const whiteMove = document.createElement('span');
    whiteMove.className = 'history-move';
    whiteMove.textContent = formatMoveWithPieceSymbol(
      moveHistory[i],
      'white'
    );

    const blackMove = document.createElement('span');
    blackMove.className = 'history-move';
    blackMove.textContent = formatMoveWithPieceSymbol(
      moveHistory[i + 1],
      'black'
    );

    [whiteMove, blackMove].forEach((element, offset) => {
      const moveIndex = i + offset;

      if (moveIndex < 0 || moveIndex >= moveHistory.length) return;

      element.dataset.moveIndex = String(moveIndex);

      if (
        analysisVariantActive &&
        moveIndex >= analysisVariantStart
      ) {
        element.classList.add('history-variant');
      }

      element.classList.add('history-clickable');

      if (moveIndex === currentMoveCount - 1) {
        element.classList.add('history-active');
      }

      element.addEventListener('click', () =>
        onMoveClick(moveIndex)
      );
    });

    row.append(number, whiteMove, blackMove);
    fragment.appendChild(row);
  }

  moveHistoryList.replaceChildren(fragment);

  if (analysisMode) {
    moveHistoryList.scrollLeft = previousScrollLeft;
  } else {
    scrollMoveHistoryToEnd(moveHistoryList);
  }
}

// Localiza o lance mais próximo do centro do histórico
export function getNearestHistoryMove(moveHistoryList) {
  const moves = moveHistoryList.querySelectorAll(
    '.history-move[data-move-index]'
  );
  
  const center =
    moveHistoryList.getBoundingClientRect().left +
    moveHistoryList.clientWidth / 2;
  
  let nearestIndex = -1;
  let nearestDistance = Infinity;
  
  for (const move of moves) {
    const rect = move.getBoundingClientRect();
    
    const distance = Math.abs(
      rect.left + rect.width / 2 - center
    );
    
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = Number(move.dataset.moveIndex);
    }
  }
  return { moves, nearestIndex };
}
