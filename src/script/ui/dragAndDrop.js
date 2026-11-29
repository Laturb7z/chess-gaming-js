// Code Made By Laturb7z | Vitor Almeida

// Gerencia a movimentação das peças por arrastar e soltar
export function createDragAndDrop({
  chessboard,
  getCurrentPlayer,
  getSelectedPiece,
  handlePieceClick,
  handleSquareClick,
  isGameOver,
  isPromotionPending,
  canCastleInPlace = () => false,
  resolveCastleDrop = () => null,
  canPremove = () => false,
  queuePremove = () => false,
  cancelPremove = () => {}
}) {
  let drag = null;
  
  const DRAG_THRESHOLD = 6;
  
  // Obtém a posição da casa
  function getSquareAt(x, y) {
    const element = document.elementFromPoint(x, y);
    
    const square = element?.closest('#chessboard > [data-row][data-col]') ||
      element?.closest('#chessboard [data-row][data-col]')?.closest('#chessboard > [data-row][data-col]');
    
    return square && chessboard.contains(square) ?
      square :
      null;
  }
  
  // Limpa o estado do arraste
  function clearDrag() {
    if (!drag) return;
    
    drag.preview?.remove();
    
    drag.piece.classList.remove('dragging');
    
    drag = null;
  }
  
  // Identifica o início da interação ao pressionar uma peça
  function onPointerDown(event) {
    
    if (drag || event.button !== 0) return;
    if (isGameOver() || isPromotionPending()) return;
    
    const piece = event.target.closest('.chess-piece, .premove-visual-piece');
    
    if (!piece || !chessboard.contains(piece)) return;
    
    const color = piece.classList.contains('premove-visual-piece') ?
      piece.dataset.color :
      piece.classList.contains('white') ? 'white' : 'black';
    
    const premoveDrag = color !== getCurrentPlayer() && canPremove(color);
    if (color !== getCurrentPlayer() && !premoveDrag) return;
    
    drag = {
      piece,
      premoveDrag,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      preview: null
    };
  }
  
  // Inicia o arraste da peça
  function startDragging(event) {
    if (!drag || drag.active) return;
    
    drag.active = true;
    
    const piece = drag.piece;
    
    if (!drag.premoveDrag && getSelectedPiece() !== piece) {
      handlePieceClick({
        currentTarget: piece
      });
    }
    
    if (!drag.premoveDrag && getSelectedPiece() !== piece) {
      clearDrag();
      return;
    }
    
    const preview = piece.cloneNode(true);
    
    preview.classList.remove('selected');
    preview.classList.add('drag-preview');
    
    document.body.appendChild(preview);
    
    drag.preview = preview;
    
    piece.classList.add('dragging');
    
    updatePreview(event);
    
    event.preventDefault();
  }
  
  // Atualiza a prévia visual do arraste
  function updatePreview(event) {
    if (!drag?.preview) return;
    
    drag.preview.style.left = `${event.clientX}px`;
    drag.preview.style.top = `${event.clientY}px`;
  }
  
  // Atualiza a posição da peça durante o arraste
  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    
    if (!drag.active) {
      const distance = Math.hypot(
        event.clientX - drag.startX,
        event.clientY - drag.startY
      );
      
      if (distance < DRAG_THRESHOLD) return;
      
      startDragging(event);
    }
    
    if (drag?.active) {
      updatePreview(event);
      event.preventDefault();
    }
  }
  
  // Finaliza a interação de arraste ao soltar a peça
  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    
    if (!drag.active) {
      clearDrag();
      return;
    }
    
    const square = getSquareAt(
      event.clientX,
      event.clientY
    );
    
    const piece = drag.piece;
    const premoveDrag = drag.premoveDrag;
    
    const originRow = Number(piece.dataset.row);
    const originCol = Number(piece.dataset.col);
    
    const destinationRow = square ?
      Number(square.dataset.row) :
      null;
    
    const destinationCol = square ?
      Number(square.dataset.col) :
      null;
    
    clearDrag();
    
    if (!square) {
      if (premoveDrag) cancelPremove();
      return;
    }
    
    if (
      destinationRow === originRow &&
      destinationCol === originCol &&
      !canCastleInPlace(piece, originRow, originCol)
    ) {
      return;
    }
    
    if (premoveDrag) {
      if (!square) return;
      queuePremove({ row: originRow, col: originCol }, { row: destinationRow, col: destinationCol });
      return;
    }
    
    // Chess960: soltar rei na torre solicita roque; o jogo valida caminho, ataques e direitos
    const castleSquare = resolveCastleDrop(piece, square);
    handleSquareClick({
      currentTarget: castleSquare || square,
      dragged: true,
      explicitCastle: Boolean(castleSquare) || (destinationRow === originRow && destinationCol === originCol)
    });
  }
  
  // Cancela a interação de arraste quando o ponteiro é interrompido
  function onPointerCancel(event) {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    
    clearDrag();
  }
  
  let suppressNextClick = false;
  
  function suppressClick(event) {
    if (!suppressNextClick) return;
    
    suppressNextClick = false;
    
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  
  // Finaliza o arraste e evita eventos de clique indesejados
  function onPointerUpWithSuppression(event) {
    const wasDragging = Boolean(
      drag && drag.active &&
      event.pointerId === drag.pointerId
    );
    
    onPointerUp(event);
    
    if (wasDragging) {
      suppressNextClick = true;
    }
  }
  
  // Libera o clique ao iniciar uma nova interação
  document.addEventListener('pointerdown', () => {
    suppressNextClick = false;
  }, true);
  
  chessboard.addEventListener(
    'pointerdown',
    onPointerDown
  );
  
  document.addEventListener(
    'pointermove',
    onPointerMove, { passive: false }
  );
  
  document.addEventListener(
    'pointerup',
    onPointerUpWithSuppression
  );
  
  document.addEventListener(
    'pointercancel',
    onPointerCancel
  );
  
  chessboard.addEventListener(
    'click',
    suppressClick,
    true
  );
  
  return {
    cancelDrag: clearDrag
  };
}
