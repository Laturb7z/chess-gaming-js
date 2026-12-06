// Code Made By Laturb7z | Vitor Almeida
//
// Rev17 — testes unitários puros de decideReconciliation() (src/script/systems/onlineReconciliation.js).
// Sem Firebase, sem Emulator, sem I/O: cada caso passa diretamente os dados já "lidos" como se
// uma leitura autoritativa tivesse acabado de chegar, cobrindo a árvore de decisão completa
// descrita na revisão arquitetural da Rev17 (seção 12.1/12.2 do documento de aprovação):
//   - rejeições (causa estrutural vs. permission_denied),
//   - publicações uncertain (nunca liberam nova jogada, mesmo com estado remoto intacto),
//   - concorrência/obsolescência (rodada mudou),
//   - identidade divergente / histórico incompatível (invalidação preservada),
//   - outcome estrangeiro já presente na sala,
//   - confirmação no ply exato e confirmação com avanço posterior,
//   - relógio: orçamento esgotado vs. ainda disponível na recuperação,
//   - a propriedade estrutural central: 'recovered'/'timeout' só podem sair quando
//     cause === 'permission-denied' — nunca a partir de uncertain ou de um guard estrutural.
import assert from 'node:assert/strict';
import { decideReconciliation } from '../src/script/systems/onlineReconciliation.js';

let passed = 0;
function check(label, actual, expectedOutcome, expectedReason) {
  const ok = actual.outcome === expectedOutcome && (expectedReason === undefined || actual.reason === expectedReason);
  assert.ok(ok, `${label}: esperado outcome=${expectedOutcome}${expectedReason ? ` reason=${expectedReason}` : ''}, obtido ${JSON.stringify(actual)}`);
  passed++;
}

// Comparador estrutural mínimo para os testes (equivalente de fato a samePublishedState, mas
// isolado aqui para não depender de import cruzado — a função real já tem sua própria suíte em
// tests/publication-gate.mjs).
function sameState(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
const isOwnPlayer = (player, uid) => Boolean(player && player.uid === uid);

const BASE_INITIAL_MATCH = { ply: 4, turn: 'white', turnStartedAt: 1000, budgetWhite: 50000, budgetBlack: 60000, state: { gameOver: false } };
const BASE_TIME_CONTROL = { initialTime: 300000, incrementTime: 0 };
const baseArgs = (overrides = {}) => ({
  cause: null,
  fresh: null,
  initial: { match: BASE_INITIAL_MATCH, timeControl: BASE_TIME_CONTROL },
  side: 'white',
  uid: 'W',
  publishingRound: 0,
  nextPly: 5,
  serverNowEstimate: 2000,
  isOwnPlayer,
  samePublishedState: sameState,
  timelineEntryMatchesProposal: false,
  // Rev17 (revisão corretiva) — valores padrão representam o caso "bom": entrada encontrada (ainda
  // que não necessariamente batendo com a proposta — isso é controlado por
  // timelineEntryMatchesProposal) e conectividade confirmada antes/depois da leitura, sem troca de
  // geração. Os testes da seção 9 desligam cada um deliberadamente para confirmar o rebaixamento
  // para blocked.
  timelineEntryFound: true,
  timelineComparisonAvailable: true,
  connectivitySufficient: true,
  ...overrides
});

// --------------------------------------------------------------------------------------------
// 1) Leitura indisponível / sala obsoleta / sala fora de jogo sem outcome
// --------------------------------------------------------------------------------------------
check('leitura indisponível (fresh null)', decideReconciliation(baseArgs({ fresh: null })), 'blocked', 'leitura-indisponivel');

check('rodada mudou (concorrência/obsolescência)', decideReconciliation(baseArgs({
  fresh: { round: 1, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 5 } },
  publishingRound: 0
})), 'obsolete', 'rodada-alterada');

check('round ausente tratado como 0 (não deve virar obsolete quando publishingRound=0)', decideReconciliation(baseArgs({
  fresh: { players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 5 }, outcome: null },
  publishingRound: 0,
  nextPly: 5,
  timelineEntryMatchesProposal: true
})), 'confirmed', 'ply-igual');

check('sala fora de jogo (status != ready) e sem outcome', decideReconciliation(baseArgs({
  fresh: { round: 0, status: 'closed', players: { white: { uid: 'W' } } }
})), 'blocked', 'sala-fora-de-jogo-sem-outcome');

check('sala fora de jogo mas COM outcome: não bloqueia por isso (segue para foreign-outcome)', decideReconciliation(baseArgs({
  fresh: { round: 0, status: 'closed', players: { white: { uid: 'W' } }, outcome: { type: 'resignation' } }
})), 'foreign-outcome', 'resignation');

// --------------------------------------------------------------------------------------------
// 2) Identidade divergente — invalidação preservada, nunca recuperação
// --------------------------------------------------------------------------------------------
check('identidade divergente (uid do lado não bate mais)', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'OUTRO-UID' } }, match: BASE_INITIAL_MATCH },
  cause: 'permission-denied'
})), 'invalidate', 'identidade-divergente');

// --------------------------------------------------------------------------------------------
// 3) Outcome estrangeiro já presente na sala — encaminha ao fluxo existente
// --------------------------------------------------------------------------------------------
check('outcome estrangeiro com tipo', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, outcome: { type: 'timeout' } }
})), 'foreign-outcome', 'timeout');

check('outcome estrangeiro sem tipo reconhecível', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, outcome: {} }
})), 'foreign-outcome', 'outcome');

// --------------------------------------------------------------------------------------------
// 4) Estado remoto ausente (match null/undefined) — nunca presumir nada
// --------------------------------------------------------------------------------------------
check('match remoto ausente', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } } }
})), 'blocked', 'estado-remoto-ausente');

// --------------------------------------------------------------------------------------------
// 5) Confirmação no ply exato — só quando a timeline bate com a proposta
// --------------------------------------------------------------------------------------------
check('confirmado: ply igual e timeline bate com a proposta', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 5 } },
  nextPly: 5,
  timelineEntryMatchesProposal: true
})), 'confirmed', 'ply-igual');

check('ply igual mas timeline NÃO bate: nenhum dos dois ramos de confirmação, cai no inconclusivo/estrutural', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 5 } },
  nextPly: 5,
  timelineEntryMatchesProposal: false,
  cause: null
})), 'blocked', 'inconclusivo');

// --------------------------------------------------------------------------------------------
// 6) Avanço posterior (o adversário já respondeu) — confirmado-avançado vs. invalidação
// --------------------------------------------------------------------------------------------
check('confirmado com avanço: ply remoto maior, timeline bate com a proposta no ply esperado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 7 } },
  nextPly: 5,
  timelineEntryMatchesProposal: true
})), 'confirmed-advanced', 'avanco-posterior');

check('histórico incompatível: ply remoto maior, entrada da timeline EXISTE e diverge da proposta — invalida', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 7 } },
  nextPly: 5,
  timelineEntryMatchesProposal: false,
  timelineEntryFound: true
})), 'invalidate', 'historico-incompativel');

// R17-03 (revisão corretiva) — entrada da timeline AUSENTE/indecodificável nunca é tratada como
// prova de fraude: ausência de evidência não é evidência de adulteração. Fica bloqueada em vez de
// invalidada.
check('histórico indisponível: ply remoto maior, mas NENHUMA entrada foi encontrada para o ply esperado — bloqueia, não invalida', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 7 } },
  nextPly: 5,
  timelineEntryMatchesProposal: false,
  timelineEntryFound: false
})), 'blocked', 'historico-indisponivel');

// --------------------------------------------------------------------------------------------
// 7) Recuperação não destrutiva — SÓ quando cause === 'permission-denied' e estado intacto
// --------------------------------------------------------------------------------------------
const intactMatch = { ...BASE_INITIAL_MATCH }; // ply 4 == initial.match.ply, turn white, não terminado, orçamento finito
check('recuperado: rejeição definitiva (permission-denied), estado remoto intacto, orçamento disponível', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied',
  serverNowEstimate: intactMatch.turnStartedAt + 1000 // decorreu menos que o orçamento (50000)
})), 'recovered', 'rejeicao-definitiva-estado-intacto');

check('timeout na recuperação: rejeição definitiva, estado intacto, mas orçamento já esgotado frente ao now do servidor', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied',
  serverNowEstimate: intactMatch.turnStartedAt + intactMatch.budgetWhite + 1 // decorreu mais que o orçamento
})), 'timeout', 'orcamento-esgotado');

check('permission-denied mas ply remoto diferente do ply inicial: não é candidato a recuperação, fica bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, ply: 3 }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, ply igual ao inicial, mas não é a vez do lado (turn != side): estado não intacto, bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, turn: 'black' }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, mas state.gameOver=true remotamente: estado não intacto, bloqueado (nunca recupera uma partida já encerrada)', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, state: { gameOver: true } }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, mas turnStartedAt remoto <= 0 (relógio não iniciado): estado não intacto, bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, turnStartedAt: 0 }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, mas budget remoto não finito: estado não intacto, bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, budgetWhite: NaN }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, mas o match remoto diverge estruturalmente do match inicial (samePublishedState falso): bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...intactMatch, budgetBlack: 999 }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('permission-denied, mas o timeControl remoto diverge do inicial: bloqueado', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: { ...BASE_TIME_CONTROL, incrementTime: 5000 } },
  cause: 'permission-denied'
})), 'blocked', 'inconclusivo');

check('lado black: usa budgetBlack para decidir intactidão/orçamento', decideReconciliation(baseArgs({
  side: 'black',
  uid: 'B',
  initial: { match: { ...BASE_INITIAL_MATCH, turn: 'black' }, timeControl: BASE_TIME_CONTROL },
  fresh: { round: 0, players: { black: { uid: 'B' } }, match: { ...BASE_INITIAL_MATCH, turn: 'black' }, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied',
  serverNowEstimate: BASE_INITIAL_MATCH.turnStartedAt + 1000
})), 'recovered', 'rejeicao-definitiva-estado-intacto');

// --------------------------------------------------------------------------------------------
// 7.1) R17-02 (revisão corretiva) — conectividade insuficiente é necessária, nunca suficiente: todo
//      desfecho que liberaria uma nova jogada ou aplicaria estado novo (confirmed, confirmed-
//      advanced, recovered, timeout) é rebaixado para blocked quando não há evidência suficiente de
//      estabilidade da conexão durante a leitura — mesmo com todas as outras condições satisfeitas.
// --------------------------------------------------------------------------------------------
check('confirmado NEGADO por conectividade insuficiente (mesmo com ply igual e timeline batendo)', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 5 } },
  nextPly: 5,
  timelineEntryMatchesProposal: true,
  connectivitySufficient: false
})), 'blocked', 'conectividade-insuficiente');

check('confirmado-avançado NEGADO por conectividade insuficiente', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 7 } },
  nextPly: 5,
  timelineEntryMatchesProposal: true,
  connectivitySufficient: false
})), 'blocked', 'conectividade-insuficiente');

check('recuperação NEGADA por conectividade insuficiente (mesmo com estado remoto comprovadamente intacto)', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied',
  serverNowEstimate: intactMatch.turnStartedAt + 1000,
  connectivitySufficient: false
})), 'blocked', 'conectividade-insuficiente');

check('timeout NEGADO por conectividade insuficiente (mesmo com orçamento comprovadamente esgotado)', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied',
  serverNowEstimate: intactMatch.turnStartedAt + intactMatch.budgetWhite + 1,
  connectivitySufficient: false
})), 'blocked', 'conectividade-insuficiente');

// --------------------------------------------------------------------------------------------
// 8) Propriedade estrutural central: 'recovered'/'timeout' NUNCA saem fora de permission-denied,
//    mesmo com um estado remoto perfeitamente intacto — é isto que garante, estruturalmente, que
//    uncertain nunca libera uma nova jogada (ver reconcileUnconfirmedOwnMove em chess-game.js, que
//    nunca passa cause: 'permission-denied' para uma publicação uncertain).
// --------------------------------------------------------------------------------------------
for (const cause of [null, undefined, 'initial-mismatch', 'sala-jogador-round-outcome', 'estado-inicial', 'sequencia-ply-turno', 'primeiro-lance-invalido', 'relogio-nao-iniciado', 'currentPlayer-paridade-ply', 'compactacao-falhou', 'causa-desconhecida']) {
  const verdict = decideReconciliation(baseArgs({
    fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
    cause,
    serverNowEstimate: intactMatch.turnStartedAt + 1000 // mesmas condições que dariam 'recovered' SE a causa fosse permission-denied
  }));
  assert.notEqual(verdict.outcome, 'recovered', `cause=${cause} com estado intacto não deveria produzir 'recovered' — só permission-denied pode`);
  assert.notEqual(verdict.outcome, 'timeout', `cause=${cause} com estado intacto não deveria produzir 'timeout' por este caminho — só permission-denied pode`);
  const expectedReason = cause ? `estrutural-${cause}` : 'inconclusivo';
  check(`causa não-permission-denied (${cause}) com estado intacto: bloqueado, nunca recuperado`, verdict, 'blocked', expectedReason);
}

// Caso explícito do cenário "uncertain": nenhuma causa é passada (uncertain nunca carrega
// detail.cause — ver publishOnlineTurn/reconcileUnconfirmedOwnMove), ainda que o estado remoto
// esteja tecnicamente intacto e o ply bata — nunca deve ser tratado como recuperável.
{
  const verdict = decideReconciliation(baseArgs({
    fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
    cause: null, // uncertain: detail.cause nunca é 'permission-denied'
    serverNowEstimate: intactMatch.turnStartedAt + 1000
  }));
  check('uncertain (cause=null) com estado intacto: bloqueado, nunca recuperado/timeout', verdict, 'blocked', 'inconclusivo');
}

check('entrada presente sem proposta comparável', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: { ...BASE_INITIAL_MATCH, ply: 7 } },
  timelineEntryFound: true, timelineComparisonAvailable: false
})), 'blocked', 'historico-indisponivel');
check('uncertain com causa residual permission-denied', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied', uncertain: true
})), 'blocked');
check('uncertain com orçamento esgotado e causa residual', decideReconciliation(baseArgs({
  fresh: { round: 0, players: { white: { uid: 'W' } }, match: intactMatch, timeControl: BASE_TIME_CONTROL },
  cause: 'permission-denied', uncertain: true, serverNowEstimate: 100000
})), 'blocked');
console.log(`Reconciliação (onlineReconciliation.js): ${passed} verificações aprovadas.`);
