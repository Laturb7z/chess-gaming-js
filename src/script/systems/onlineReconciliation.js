// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Conexão instável ou evidência insuficiente impedem recuperação.
export function decideReconciliation({
  cause,
  fresh,
  initial,
  side,
  uid,
  publishingRound,
  nextPly,
  serverNowEstimate,
  isOwnPlayer,
  samePublishedState,
  timelineEntryMatchesProposal,
  timelineEntryFound,
  timelineComparisonAvailable = false,
  uncertain = false,
  connectivitySufficient
}) {
  if (!fresh) return { outcome: 'blocked', reason: 'leitura-indisponivel' };

  if ((fresh.round || 0) !== publishingRound) {
    return { outcome: 'obsolete', reason: 'rodada-alterada' };
  }

  if (fresh.status && fresh.status !== 'ready' && !fresh.outcome) {
    // Sala sem estado ativo ou resultado conhecido não permite recuperação.
    return { outcome: 'blocked', reason: 'sala-fora-de-jogo-sem-outcome' };
  }

  if (!isOwnPlayer(fresh.players?.[side], uid)) {
    // Identidade divergente impede recuperação automática.
    return { outcome: 'invalidate', reason: 'identidade-divergente' };
  }

  if (fresh.outcome) {
    return { outcome: 'foreign-outcome', reason: fresh.outcome.type || 'outcome' };
  }

  const freshMatch = fresh.match;
  if (!freshMatch) return { outcome: 'blocked', reason: 'estado-remoto-ausente' };

  if (freshMatch.ply === nextPly) {
    if (timelineEntryMatchesProposal) {
      return connectivitySufficient
        ? { outcome: 'confirmed', reason: 'ply-igual' }
        : { outcome: 'blocked', reason: 'conectividade-insuficiente' };
    }
  } else if (freshMatch.ply > nextPly) {
    if (timelineEntryMatchesProposal) {
      return connectivitySufficient
        ? { outcome: 'confirmed-advanced', reason: 'avanco-posterior' }
        : { outcome: 'blocked', reason: 'conectividade-insuficiente' };
    }
    // Só divergência comprovada na timeline justifica invalidação.
    return timelineEntryFound && timelineComparisonAvailable && connectivitySufficient
      ? { outcome: 'invalidate', reason: 'historico-incompativel' }
      : { outcome: 'blocked', reason: 'historico-indisponivel' };
  }

  // Somente rejeição definitiva permite avaliar recuperação.
  if (!uncertain && cause === 'permission-denied' && freshMatch.ply === (initial?.match?.ply ?? null)) {
    const budgetField = side === 'white' ? 'budgetWhite' : 'budgetBlack';
    const budget = freshMatch[budgetField];
    const intact = Boolean(
      freshMatch.turn === side &&
      !freshMatch.state?.gameOver &&
      Number(freshMatch.turnStartedAt) > 0 &&
      Number.isFinite(budget) &&
      samePublishedState(freshMatch, initial.match) &&
      samePublishedState(fresh.timeControl, initial.timeControl)
    );
    if (intact) {
      if (!connectivitySufficient) return { outcome: 'blocked', reason: 'conectividade-insuficiente' };
      const elapsed = serverNowEstimate - freshMatch.turnStartedAt;
      if (budget <= elapsed) return { outcome: 'timeout', reason: 'orcamento-esgotado' };
      return { outcome: 'recovered', reason: 'rejeicao-definitiva-estado-intacto' };
    }
  }

  if (cause && cause !== 'permission-denied') {
    return { outcome: 'blocked', reason: `estrutural-${cause}` };
  }

  return { outcome: 'blocked', reason: 'inconclusivo' };
}
