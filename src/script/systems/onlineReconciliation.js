// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Decisão pura: ausência de timeline não prova divergência, conectividade insuficiente bloqueia e uncertain não autoriza recuperação por evidência negativa.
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
    // Sala não está mais em jogo e ainda não carrega nenhum outcome reconhecível: situação que a aplicação não sabe interpretar com segurança a partir daqui — nunca presumir recuperação.
    return { outcome: 'blocked', reason: 'sala-fora-de-jogo-sem-outcome' };
  }

  if (!isOwnPlayer(fresh.players?.[side], uid)) {
    // A sessão/identidade registrada para este lado já não é a nossa: pode ser uma substituição legítima (reconexão com novo sessionId tratada em outro fluxo) ou algo estrutural — de qualquer forma, não é terreno seguro para recuperação automática.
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
    // Só declara inconsistência estrutural quando a entrada da timeline para este ply existe de fato e diverge comprovadamente da proposta. Entrada ausente/indecodificável nunca é tratada como prova de fraude — fica bloqueada, sem presumir nada nos dois sentidos.
    return timelineEntryFound && timelineComparisonAvailable && connectivitySufficient
      ? { outcome: 'invalidate', reason: 'historico-incompativel' }
      : { outcome: 'blocked', reason: 'historico-indisponivel' };
  }

  // Sem confirmação do lance, apenas rejeição definitiva permite avaliar recuperação; guard estrutural ou uncertain não bastam.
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
