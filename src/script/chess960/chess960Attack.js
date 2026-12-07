// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Detecção de casas atacadas para o roque no Chess960, sem modificar o DOM
export function isChess960SquareAttacked(row, col, attackerColor, at) {
  if (typeof at !== 'function') return false;
  const clear = (r, c, tr, tc) => {
    const dr = Math.sign(tr - r), dc = Math.sign(tc - c);
    r += dr; c += dc;
    while (r !== tr || c !== tc) {
      if (at(r, c)) return false;
      r += dr; c += dc;
    }
    return true;
  };
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const piece = at(r, c);
    if (!piece || piece.color !== attackerColor) continue;
    const type = piece.type.split('-')[0];
    const dr = row - r, dc = col - c, ar = Math.abs(dr), ac = Math.abs(dc);
    if (type === 'Pawn' && dr === (attackerColor === 'white' ? -1 : 1) && ac === 1) return true;
    if (type === 'Knight' && ((ar === 2 && ac === 1) || (ar === 1 && ac === 2))) return true;
    if (type === 'King' && Math.max(ar, ac) === 1) return true;
    if (type === 'Bishop' && ar === ac && ar > 0 && clear(r, c, row, col)) return true;
    if (type === 'Rook' && ((dr === 0 && dc !== 0) || (dc === 0 && dr !== 0)) && clear(r, c, row, col)) return true;
    if (type === 'Queen' && (ar === ac && ar > 0 || dr === 0 && dc !== 0 || dc === 0 && dr !== 0) && clear(r, c, row, col)) return true;
  }
  return false;
}

// Avalia os ataques durante o roque sem modificar o tabuleiro
export function createChess960AttackEvaluator(at) {
  return (row, col, plan) => {
    const enemy = plan.color === 'white' ? 'black' : 'white';
    const home = plan.color === 'white' ? 7 : 0;

    const read = (r, c) => {
      const piece = at(r, c);

      return piece ? {
        type: piece.dataset.type,
        color: piece.classList.contains('white') ? 'white' : 'black'
      } : null;
    };

    // Verifica a posição inicial e as casas percorridas pelo rei
    const attacked = isChess960SquareAttacked(
      row, col, enemy, (r, c) => {
        if (r === home && c === plan.kingFrom) return null;

        return read(r, c);
      }
    );

    if (attacked) return true;

    if (col !== plan.kingTo) return false;

    // Verifica a posição final após o deslocamento da torre
    return isChess960SquareAttacked(
      row, col, enemy, (r, c) => {
        if (r === home) {
          if (c === plan.kingTo) {
            return { type: 'King', color: plan.color };
          }

          if (c === plan.rookTo) {
            return { type: 'Rook', color: plan.color };
          }

          if (c === plan.kingFrom || c === plan.rookFrom) {
            return null;
          }
        }

        return read(r, c);
      }
    );
  };
}
