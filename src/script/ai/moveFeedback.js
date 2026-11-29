// Code Made By Laturb7z | Vitor Almeida

import {
  getPieceKind,
  getPieceValue,
  getMaterialBalance
} from './principalVariation.js';


const LABELS = Object.freeze({
  brilliant: { symbol: '!!', label: 'Lance brilhante', color: '#35b8d6' },
  excellent: { symbol: '!', label: 'Lance excelente', color: '#729cc1' },
  best: { symbol: '★', label: 'Melhor lance', color: '#78b96a' },
  great: { symbol: '+', label: 'Ótimo lance', color: '#5dbb8b' },
  good: { symbol: '✓', label: 'Bom lance', color: '#87ad71' },
  book: { symbol: '📖', label: 'Lance de livro', color: '#c6a17e' },
  inaccuracy: { symbol: '?!', label: 'Imprecisão', color: '#e0b447' },
  mistake: { symbol: '?', label: 'Erro', color: '#e88b4a' },
  missed: { symbol: '×', label: 'Chance perdida', color: '#ef7770' },
  blunder: { symbol: '??', label: 'Erro grave', color: '#dc5861' }
});

// Converte centipeões ou mate em chance de vitória, limitando vantagens extremas
export function scoreToWinChance(score) {
  if (!score || !Number.isFinite(score.value)) {
    return null;
  }
  
  if (score.type === 'mate') {
    if (score.value === 0) return null;
    
    return score.value > 0 ? 1 : 0;
  }
  
  if (score.type !== 'cp') return null;
  
  return 1 / (1 + Math.exp(-score.value / 170));
}

// bestBefore: melhor avaliação antes do lance; playedAfter: avaliação após o lance. Ambas pelas brancas
export function classifyMove({ bestBefore, playedAfter, color, isBestMove = false } = {}) {
  if (!['white', 'black'].includes(color)) return null;
  const before = scoreToWinChance(bestBefore);
  const after = scoreToWinChance(playedAfter);
  if (before === null || after === null) return null;
  
  const perspective = color === 'white' ? 1 : -1;
  const beforeForPlayer = perspective === 1 ? before : 1 - before;
  const afterForPlayer = perspective === 1 ? after : 1 - after;
  const loss = Math.max(0, beforeForPlayer - afterForPlayer);
  
  let category;
  if (isBestMove) category = 'best';
  else if (loss <= 0.015) category = 'great';
  else if (loss <= 0.045) category = 'good';
  else if (loss <= 0.105) category = 'inaccuracy';
  else if (loss <= 0.22) category = 'mistake';
  else category = 'blunder';
  
  return {
    category,
    ...LABELS[category],
    winChanceLoss: Number((loss * 100).toFixed(2)),
    isBestMove: Boolean(isBestMove),
    // Reservado para futura detecção de sacrifícios e lances brilhantes
    brilliant: false
  };
}

// Brilhante: lance ótimo, peça valiosa capturada em seguida e avaliação ainda favorável
export function classifyBrilliantSacrifice({ feedback, before, after, reply, beforeScore, replyScore, color } = {}) {
  if (!feedback || !['best', 'great', 'excellent'].includes(feedback.category) ||
    feedback.winChanceLoss > 1.5 || !before?.pieces || !after?.pieces || !reply?.pieces) return feedback;
  
  const previous = before.pieces.filter(piece =>
    piece.color === color
  );
  
  const destinations = after.pieces.filter(piece =>
    piece.color === color &&
    !previous.some(old =>
      old.row === piece.row &&
      old.col === piece.col &&
      getPieceKind(old) === getPieceKind(piece)
    )
  );
  
  if (destinations.length !== 1) return feedback;
  
  const sacrificed = destinations[0];
  
  if (getPieceValue(sacrificed) < 3) return feedback;
  
  // A peça sacrificada precisa ser capturada na resposta adversária
  if (reply.pieces.some(piece =>
      piece.color === color &&
      piece.row === sacrificed.row &&
      piece.col === sacrificed.col
    )) return feedback;
  
  if (!reply.pieces.some(piece =>
      piece.color !== color &&
      piece.row === sacrificed.row &&
      piece.col === sacrificed.col
    )) return feedback;
  
  const balanceBefore = getMaterialBalance(before.pieces, color);
  const balanceAfterReply = getMaterialBalance(reply.pieces, color);
  const materialLoss = balanceBefore - balanceAfterReply;
  
  if (materialLoss < 2) return feedback;
  
  
  // Não considera brilhante um sacrifício realizado quando o jogador já tinha vantagem praticamente decisiva
  const previousChance = scoreToWinChance(beforeScore);
  
  if (previousChance === null) return feedback;
  
  const previousForPlayer = color === 'white' ?
    previousChance :
    1 - previousChance;
  
  if (previousForPlayer >= 0.95) return feedback;
  
  
  // O sacrifício precisa preservar uma avaliação favorável
  const chance = scoreToWinChance(replyScore);
  if (chance === null) return feedback;
  
  const forPlayer = color === 'white' ? chance : 1 - chance;
  if (forPlayer < 0.55) return feedback;
  
  return {
    ...feedback,
    category: 'brilliant',
    ...LABELS.brilliant,
    brilliant: true
  };
}

export function getMoveFeedbackLabels() {
  return structuredClone(LABELS);
}

// Identifica recuos sem captura ou xeque de peças ameaçadas por peões
function isRoutinePawnEscape(before, move, color, notation) {
  if (!Array.isArray(before?.pieces) || !notation ||
    /[x+#=]/.test(notation) ||
    !/^[a-h][1-8][a-h][1-8]$/.test(move)) return false;
  
  const from = {
    row: 8 - Number(move[1]),
    col: move.charCodeAt(0) - 97
  };
  
  const to = {
    row: 8 - Number(move[3]),
    col: move.charCodeAt(2) - 97
  };
  
  const piece = before.pieces.find(p =>
    p.row === from.row &&
    p.col === from.col &&
    p.color === color
  );
  
  if (!piece || !['Bishop', 'Knight', 'Rook', 'Queen']
    .includes(getPieceKind(piece))) return false;
  
  if (before.pieces.some(p =>
      p.row === to.row && p.col === to.col)) return false;
  
  const retreat = color === 'white' ?
    to.row > from.row :
    to.row < from.row;
  
  if (!retreat) return false;
  
  const attackedByPawn = square => before.pieces.some(p =>
    p.color !== color &&
    getPieceKind(p) === 'Pawn' &&
    p.row + (p.color === 'white' ? -1 : 1) === square.row &&
    Math.abs(p.col - square.col) === 1
  );
  
  return attackedByPawn(from) && !attackedByPawn(to);
}


// Reconhece uma escolha crítica confirmada por duas variantes da mesma pesquisa
export function classifyExcellentMove({ feedback, best, alternative, playedMove, color, before, notation } = {}) {
  if (feedback?.category !== 'best' || !playedMove || best?.move !== playedMove ||
    !alternative?.move || alternative.move === playedMove || !['white', 'black'].includes(color)) return feedback;
  const first = scoreToWinChance(best.score);
  const second = scoreToWinChance(alternative.score);
  if (first === null || second === null) return feedback;
  const chance = color === 'white' ? first : 1 - first;
  const gap = (first - second) * (color === 'white' ? 1 : -1);
  if (chance < 0.30) return feedback;
  const sign = color === 'white' ? 1 : -1;
  const cpGap = best.score.type === 'cp' && alternative.score.type === 'cp' ?
    (best.score.value - alternative.score.value) * sign : 0;
  const criticalCapture = /x/.test(notation ?? '') &&
    best.score.type === 'cp' && best.score.value * sign >= 150 &&
    cpGap >= 400 && (gap >= 0.25 || /[+#]/.test(notation ?? ''));
  const tacticalCapture =
    /x/.test(notation ?? '') &&
    best.score.type === 'cp' &&
    best.score.value * sign >= 0 &&
    cpGap >= 200 &&
    gap >= 0.20;
  
  const criticalDefense = !/x/.test(notation ?? '') &&
    best.score.type === 'cp' &&
    alternative.score.type === 'cp' &&
    best.score.value * sign >= -100 &&
    alternative.score.value * sign <= -200 &&
    cpGap >= 200 &&
    gap >= 0.20 &&
    !isRoutinePawnEscape(before, playedMove, color, notation);
  
  if (criticalCapture || tacticalCapture || criticalDefense) {
    return { ...feedback, category: 'excellent', ...LABELS.excellent };
  }
  
  if (chance >= 0.95 || gap < 0.30) return feedback;
  
  const previousSAN = String(
    before?.moveHistory?.at(-1)?.san ??
    before?.moveHistory?.at(-1)?.notation ??
    ''
  );
  
  const previousCapture = /x([a-h][1-8])/.exec(previousSAN)?.[1];
  
  if (previousCapture === playedMove.slice(2, 4) &&
    /x/.test(notation ?? '')) return feedback;
  
  const strongPosition =
    best.score.type === 'cp' &&
    best.score.value * sign >= 150;
  
  const difficultDefense =
    best.score.type === 'cp' &&
    alternative.score.type === 'cp' &&
    alternative.score.value * sign <= -300 &&
    !/x/.test(notation ?? '') &&
    !isRoutinePawnEscape(before, playedMove, color, notation);
  
  if (!strongPosition && !difficultDefense) return feedback;
  
  if (best.score.type === 'cp' &&
    Math.abs(best.score.value) <= 100 &&
    isRoutinePawnEscape(before, playedMove, color, notation)) {
    return feedback;
  }
  return { ...feedback, category: 'excellent', ...LABELS.excellent };
}

// Reconhece oportunidades decisivas desperdiçadas pelo jogador
export function classifyMissedChance({ feedback, bestBefore, playedAfter, color } = {}) {
  if (!['mistake', 'blunder'].includes(feedback?.category)) return feedback;
  
  const before = scoreToWinChance(bestBefore);
  const after = scoreToWinChance(playedAfter);
  
  if (before === null || after === null ||
    !['white', 'black'].includes(color)) return feedback;
  
  const best = color === 'white' ? before : 1 - before;
  const played = color === 'white' ? after : 1 - after;
  const loss = best - played;
  
  if (loss < 0.35) return feedback;
  
  const missedWin = best >= 0.85 && played <= 0.55;
  
  const missedDraw = best >= 0.45 && best <= 0.55 &&
    played <= 0.10;
  
  if (!missedWin && !missedDraw) return feedback;
  
  if (feedback.category === 'blunder' && played <= 0.10 && bestBefore?.type === 'cp' && playedAfter?.type === 'cp' && Math.abs(bestBefore.value - playedAfter.value) >= 400) return feedback;
  
  return {
    ...feedback,
    category: 'missed',
    ...LABELS.missed
  };
}

export function classifyBookMove(feedback) {
  if (!feedback) return feedback;
  return { ...feedback, category: 'book', ...LABELS.book, brilliant: false };
}

// Calcula a precisão individual a partir da perda de chance de vitória
export function calculatePlayerAccuracy(results, color) {
  if (
    !Array.isArray(results) ||
    !['white', 'black'].includes(color)
  ) return null;

  let total = 0;
  let reciprocalTotal = 0;
  let count = 0;

  for (const result of results) {
    if (result.color !== color) continue;

    const feedback = result.feedback;

    if (
      !feedback ||
      feedback.category === 'book' ||
      !Number.isFinite(feedback.winChanceLoss)
    ) continue;

    const loss = Math.max(
      0,
      Math.min(100, feedback.winChanceLoss)
    );

    const accuracy = 100 * Math.exp(-0.055 * loss);

    total += accuracy;
    reciprocalTotal += 1 / Math.max(5, accuracy);
    count++;
  }

  if (!count) return null;

  const arithmeticMean = total / count;
  const harmonicMean = count / reciprocalTotal;

  const accuracy =
    arithmeticMean * 0.70 +
    harmonicMean * 0.30;

  return Number(accuracy.toFixed(1));
}
