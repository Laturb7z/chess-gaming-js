// Code Made By Laturb7z | Vitor Almeida

// Rev17 — árvore de decisão da reconciliação pós-esgotamento das tentativas de publicação.
//
// Função pura e síncrona: recebe apenas dados já lidos/calculados pelo chamador (nunca acessa o
// Firebase, nunca faz I/O, nunca mede tempo) para que o comportamento inteiro possa ser coberto
// por testes unitários determinísticos, sem Emulator. Ver tests/online-reconciliation.mjs.
//
// Desenho acordado na revisão arquitetural cruzada (ver histórico de revisão Rev17): a
// reconciliação só é convidada a decidir depois que publishState() já esgotou as tentativas
// automáticas (publicação original + até duas recuperações temporais). Esta função NUNCA decide
// sozinha se uma nova jogada pode ser liberada — ela só classifica o desfecho; quem decide o que
// fazer com cada desfecho é o chamador (reconcileUnconfirmedOwnMove, em chess-game.js), que
// aplica as restrições adicionais de segurança (ex.: nunca liberar nova jogada para uncertain).
//
// Desfechos possíveis (outcome):
//   'blocked'            — estado desconhecido; bloquear interação, preservar listener/outcomes.
//   'obsolete'           — a operação não pertence mais à rodada/sessão atual; não tocar em nada.
//   'invalidate'         — inconsistência estrutural comprovada; preservar a invalidação de
//                          segurança existente (Etapa 1/2), nunca tentar recuperar.
//   'foreign-outcome'    — a sala já tem um resultado oficial; encaminhar ao fluxo existente.
//   'confirmed'          — o lance proposto já está publicado no ply esperado (sucesso retroativo).
//   'confirmed-advanced' — o lance proposto está confirmado na timeline, mas a partida já avançou
//                          além dele (o adversário já respondeu); os plies adicionais seguem pelo
//                          fluxo normal de recebimento de lance do adversário.
//   'timeout'            — o orçamento do lado que tentou publicar já está esgotado frente ao
//                          `now` do servidor; encaminhar ao mecanismo existente de timeout, nunca
//                          declarar um resultado a partir só da estimativa local.
//   'recovered'          — rejeição definitiva do servidor (permission_denied) com o estado remoto
//                          comprovadamente intacto: candidata à recuperação não destrutiva com
//                          liberação de uma nova tentativa manual.
// Rev17 (revisão corretiva) — dois parâmetros adicionais, ambos usados apenas para TORNAR a
// decisão mais conservadora, nunca mais permissiva:
//
// `timelineEntryFound` distingue "a entrada da timeline para este ply existe e diverge
// comprovadamente da proposta" (invalidate — inconsistência estrutural real) de "não conseguimos
// localizar/decodificar nenhuma entrada para este ply" (blocked — ausência de evidência não é
// prova de fraude). Sem essa distinção, uma timeline compactada de forma inesperada, uma falha de
// expansão, ou uma proposta ainda não populada acabavam sendo tratadas como se fossem uma
// divergência comprovada.
//
// `connectivitySufficient` reflete se a conectividade (.info/connected) permaneceu confirmada
// ANTES e DEPOIS da leitura de reconciliação, sem troca de geração de conexão no meio do caminho
// — isto é, ausência de evidência de desconexão durante a leitura. A revisão cruzada corrigiu a
// interpretação original: o fato de conectividade não ser PROVA ABSOLUTA de atualidade da leitura
// não significa que deva ser ignorada como condição operacional. Portanto: conectividade
// insuficiente nunca é ignorada — toda vez que não há evidência suficiente de estabilidade da
// conexão durante a leitura, os desfechos que liberariam uma nova jogada ou aplicariam estado novo
// (confirmed, confirmed-advanced, recovered, timeout) são rebaixados para blocked. Conectividade
// suficiente, por si só, continua NUNCA sendo suficiente para liberar nada — é necessária, nunca
// suficiente, exatamente como solicitado.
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
    // Sala não está mais em jogo e ainda não carrega nenhum outcome reconhecível: situação que a
    // aplicação não sabe interpretar com segurança a partir daqui — nunca presumir recuperação.
    return { outcome: 'blocked', reason: 'sala-fora-de-jogo-sem-outcome' };
  }

  if (!isOwnPlayer(fresh.players?.[side], uid)) {
    // A sessão/identidade registrada para este lado já não é a nossa: pode ser uma substituição
    // legítima (reconexão com novo sessionId tratada em outro fluxo) ou algo estrutural — de
    // qualquer forma, não é terreno seguro para recuperação automática.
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
    // Só declara inconsistência estrutural quando a entrada da timeline para este ply existe de
    // fato e diverge comprovadamente da proposta. Entrada ausente/indecodificável nunca é tratada
    // como prova de fraude — fica bloqueada, sem presumir nada nos dois sentidos.
    return timelineEntryFound && timelineComparisonAvailable && connectivitySufficient
      ? { outcome: 'invalidate', reason: 'historico-incompativel' }
      : { outcome: 'blocked', reason: 'historico-indisponivel' };
  }

  // A partir daqui, o lance proposto não está confirmado (nem no ply esperado, nem adiante).
  // Só é candidato a recuperação quando a causa foi uma rejeição definitiva do servidor — nunca
  // quando a própria aplicação abortou por um guard estrutural (round/turno/sequência/etc.): esses
  // casos já indicam, por si só, que a premissa da tentativa deixou de valer.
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
