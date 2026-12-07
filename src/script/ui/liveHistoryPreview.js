// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

export function createLiveHistoryPreview(board) {
  let overlay = null;

  function clear() {
    overlay?.remove();
    overlay = null;
  }

  function show(state, createPiece) {
    clear();

    if (!state || !Array.isArray(state.pieces)) return false;

    const layer = document.createElement('div');
    layer.className = 'live-history-preview';

    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      zIndex: '30',
      pointerEvents: 'auto',
      touchAction: 'pan-y'
    });

    // Impede interações com o tabuleiro enquanto o jogador consulta uma posição anterior

    const boardRect = board.getBoundingClientRect();

    for (const type of [
      'pointerdown',
      'pointerup',
      'click',
      'mousedown',
      'mouseup',
      'dragstart',
      'drop'
    ]) {
      layer.addEventListener(type, event => {
        event.stopPropagation();

        if (type === 'dragstart' || type === 'drop') {
          event.preventDefault();
        }
      }, true);
    }

    const blackPerspective =
      board.classList.contains('black-perspective');

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const original = board.querySelector(
          `:scope > [data-row="${row}"][data-col="${col}"]`
        );

        if (!original) continue;

        const squareRect = original.getBoundingClientRect();

        const square = document.createElement('div');

        Object.assign(square.style, {
          position: 'absolute',

          left: `${squareRect.left - boardRect.left - board.clientLeft}px`,
          top: `${squareRect.top - boardRect.top - board.clientTop}px`,
          width: `${squareRect.width}px`,
          height: `${squareRect.height}px`,
          backgroundColor: getComputedStyle(original).backgroundColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box'
        });

        const data = state.pieces.find(piece =>
          piece.row === row && piece.col === col
        );

        if (data) {
          const piece = createPiece(
            data.type,
            data.color,
            data.row,
            data.col,
            data.promoted
          );

          const image = piece.querySelector('img');

          if (image) {
            const previewImage = image.cloneNode(true);

            Object.assign(previewImage.style, {
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              pointerEvents: 'none',
              transform: blackPerspective ?
                'rotate(180deg)' : 'none'
            });

            square.appendChild(previewImage);
          }
        }

        layer.appendChild(square);
      }
    }

    if (getComputedStyle(board).position === 'static') {
      board.style.position = 'relative';
    }

    board.appendChild(layer);
    overlay = layer;
    return true;
  }

  return {
    show,
    clear,
    isActive: () => overlay?.isConnected === true
  };
}
