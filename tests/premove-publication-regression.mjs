// Regressão: investigação da rejeição de lance próprio sob premove rápido (ver issue de
// segurança / v1.1.0 e o caso real capturado em produção, kind "lance-proprio-rejeitado").
//
// Objetivo: medir, contra as regras REAIS do Firebase (database.rules.json, reexecutadas como
// JS puro — mesmo motor usado em tests/timeout-rules.mjs), exatamente em que condições de
// latência/sincronização de relógio um lance LEGÍTIMO publicado é aceito ou rejeitado pela regra
// de orçamento (budgetWhite/budgetBlack), sem alterar a margem nem a regra. Isto é só
// instrumentação/medição para embasar a decisão da v1.1.1 — não assume de antemão que a margem
// é a causa raiz.
//
// Rev17 — a varredura de fronteira (seção 1) cobre as TRÊS margens efetivamente usadas em
// produção: PUBLICATION_TIME_MARGIN = 1500ms (primeira tentativa) e PUBLICATION_RETRY_MARGINS =
// [2250, 2750]ms (retentativas progressivas), preservadas exatas da Rev16 — mandato explícito da
// revisão arquitetural da Rev17 de estender esta bateria às três margens. A sequência de premove
// (seção 2) continua fixada em 1500ms, porque premove sempre publica como primeira tentativa.
//
// A regra de orçamento (extraída de database.rules.json, sub-regra .validate de match/budget*):
//   trueFormula = orçamentoAnterior - (now_servidor_real - turnStartedAt) + incrementTime
//   aceito  <=>  trueFormula - 3000  <=  orçamentoPublicado  <=  trueFormula
//
// O cliente publica:
//   elapsedCliente = max(0, serverNowCliente + PUBLICATION_TIME_MARGIN - turnStartedAt)
//   orçamentoPublicado = max(0, orçamentoAnterior - elapsedCliente + incrementTime)
//
// Com serverNowCliente = now_servidor_real - gap (gap = diferença entre o "agora" que o cliente
// acredita e o "agora" real do servidor NO MOMENTO EM QUE A ESCRITA É DE FATO AVALIADA no
// servidor — inclui deriva de relógio residual + latência de rede do commit):
//   publicado - trueFormula = gap - PUBLICATION_TIME_MARGIN
// A regra exige trueFormula - 3000 <= publicado <= trueFormula, logo (sem o efeito das
// saturações em max(0, ...), que só entram perto dos extremos do próprio orçamento) a janela
// aceita é um intervalo nos DOIS lados: gap ∈ [-1500, +1500] ms. Acima de +1500 o teto é
// estourado (o cliente subestimou o tempo decorrido); abaixo de -1500 o piso de tolerância de
// 3000ms é estourado (o cliente teria "economizado" tempo decorrido além do que a regra tolera).
// Este arquivo mede exatamente essa fronteira dos dois lados, não assume o valor.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8')
).rules.rooms.$roomId;

// --- motor de regras (idêntico em espírito a tests/timeout-rules.mjs) ---
class S {
  constructor(r, p) { this.r = r; this.p = p; }
  get v() {
    let c = this.r;
    for (const k of this.p) {
      if (c == null || typeof c !== 'object') return null;
      c = c[k];
    }
    return c === undefined ? null : c;
  }
  child(x) { return new S(this.r, this.p.concat(String(x).split('/'))); }
  parent() { return new S(this.r, this.p.slice(0, -1)); }
  val() { return this.v; }
  exists() { return this.v !== null; }
  hasChild(x) { return this.child(x).exists(); }
  hasChildren(k) {
    const v = this.v;
    if (v == null || typeof v !== 'object') return false;
    return !k || k.every(x => this.child(x).exists());
  }
  isNumber() { return typeof this.v === 'number'; }
  isString() { return typeof this.v === 'string'; }
  isBoolean() { return typeof this.v === 'boolean'; }
}

let NOW = 2e12; // representa o "now" REAL do servidor no instante em que a regra é avaliada

const run = (expr, data, nd, uid, vars, path) => {
  expr = expr.replace(/\$roomId\.matches\(([^)]*)\)/, 'true');
  const names = ['data', 'newData', 'auth', 'now', ...Object.keys(vars)];
  return new Function(...names, 'return (' + expr + ')')(
    new S(data, path), new S(nd, path), { uid }, NOW, ...Object.values(vars)
  );
};

function walk(rule, path, vars, data, nd, uid, errs) {
  const nv = new S(nd, path).v;
  if (nv === null) return;
  if (rule['.validate'] !== undefined) {
    let ok;
    try { ok = run(rule['.validate'], data, nd, uid, vars, path); }
    catch (e) { ok = 'ERR ' + e.message; }
    if (ok !== true) errs.push(path.join('/') + ' => ' + ok);
  }
  if (typeof nv !== 'object') return;
  for (const k of Object.keys(nv)) {
    let sub = rule[k]; let v2 = vars;
    if (sub === undefined || k.startsWith('.')) {
      const w = Object.keys(rule).find(x => x.startsWith('$'));
      if (w) { sub = rule[w]; v2 = { ...vars, [w]: k }; }
    }
    if (sub && typeof sub === 'object') walk(sub, path.concat(k), v2, data, nd, uid, errs);
  }
}

const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));

function check(d, n, uid) {
  const errs = [];
  let w;
  try { w = run(RULES['.write'], d, n, uid, {}, []); }
  catch (e) { w = 'ERR ' + e.message; }
  if (n !== null) walk(RULES, [], { $roomId: 'ABCDEF' }, d, n, uid, errs);
  return { ok: w === true && errs.length === 0, w, errs };
}

const SW = 'a'.repeat(8) + '-aaaa-aaaa-aaaa-aaaaaaaaaaaa', SB = 'b'.repeat(8) + '-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
// `over` permite sobrescrever gameOver/gameResult/resultRegistered/etc. (ex.: fixture do [R1] —
// ver forcar-xeque-mate.mjs/timeout-rules.mjs, mesmo padrão). Sem o terceiro parâmetro, o objeto
// extra era silenciosamente ignorado e a fixture do [R1] não representava de fato um mate forjado.
const mkState = (cp, hist, over = {}) => ({
  currentPlayer: cp, gameOver: false, gameResult: '*',
  gameTermination: 'Partida em andamento', moveHistory: hist, resultRegistered: false, ...over
});

function ready({ ply, turnStartedAt, budgetWhite, budgetBlack, incrementTime = 0, initialTime = 600000 }) {
  const turn = ply % 2 ? 'black' : 'white';
  return {
    createdAt: 1, creatorSide: 'white', status: 'ready', variant: 'classic', chess960Position: 518,
    timeControl: { initialTime, incrementTime },
    round: 0,
    players: {
      white: { uid: 'W', name: 'aaa', sessionId: SW, connected: true },
      black: { uid: 'B', name: 'bbb', sessionId: SB, connected: true }
    },
    presence: { [SW]: true, [SB]: true },
    match: {
      round: 0, ply, turn, state: mkState(turn, Array(ply).fill('m')),
      timeline: Array.from({ length: ply }, (_, i) => ({ ply: i + 1, state: mkState('x', []) })),
      updatedAt: 5, turnStartedAt, budgetWhite, budgetBlack
    }
  };
}

// Replica exatamente a fórmula de publicação de src/script/systems/onlineLobby.js (publishState).
// Rev17 — recebe a margem como parâmetro (em vez de uma constante fixa de 1500ms) para que a
// varredura de fronteira (seção 1, abaixo) possa cobrir as TRÊS margens realmente usadas pelo
// código em produção: a margem inicial (PUBLICATION_TIME_MARGIN = 1500) e as duas margens de
// retentativa (PUBLICATION_RETRY_MARGINS = [2250, 2750]) — ver mandato da revisão arquitetural
// da Rev17 ("estender a bateria de testes baseada no motor de regras para cobrir as três
// margens"). A própria regra do Firebase nunca vê qual margem o cliente escolheu — só o valor
// numérico publicado —, então o motor de regras é o mesmo para as três; só a fórmula do cliente
// muda o valor que acaba sendo publicado.
function clientPublishedBudget({ prevBudget, turnStartedAt, clientEstimatedNow, incrementTime, margin }) {
  const elapsedClient = Math.max(0, clientEstimatedNow + margin - turnStartedAt);
  return Math.max(0, prevBudget - elapsedClient + incrementTime);
}

// Previsão independente, direta a partir do texto da regra (ver cabeçalho), para comparar com o
// resultado real do motor — serve de documentação executável da fórmula, não de atalho para burlá-la.
function predictedAccepted({ prevBudget, turnStartedAt, trueServerNow, incrementTime, published }) {
  const trueFormula = prevBudget - (trueServerNow - turnStartedAt) + incrementTime;
  return published >= trueFormula - 3000 && published <= trueFormula;
}

const results = [];
function T(label, expectAccepted, meta, mkData, mut, uid) {
  const d = mkData();
  const n = clone(d);
  mut(n);
  const r = check(d, n, uid);
  results.push({ label, expectAccepted, got: r.ok, meta, errs: r.errs, w: r.w });
}

// --------------------------------------------------------------------------------------------
// 1) Varredura de fronteira: para cada controle de tempo, varia o "gap" (quanto o relógio do
//    cliente, na hora de publicar, ficou atrás do now real do servidor no instante do commit —
//    deriva de sincronização residual + latência de rede do commit) de 0 a bem além da margem,
//    e confirma que o resultado real do motor bate com a previsão feita a partir do texto puro
//    da regra. Isso mede a fronteira de verdade, documentada por controle de tempo.
// --------------------------------------------------------------------------------------------
const TIME_CONTROLS = [
  { label: '1+0', initialTime: 60000, incrementTime: 0 },
  { label: '1+1', initialTime: 60000, incrementTime: 1000 },
  { label: '2+1', initialTime: 120000, incrementTime: 1000 },
  { label: '3+2', initialTime: 180000, incrementTime: 2000 },
  { label: '15+10', initialTime: 900000, incrementTime: 10000 },
  { label: '5+0', initialTime: 300000, incrementTime: 0 },
  { label: '5+5', initialTime: 300000, incrementTime: 5000 },
  { label: '10+0', initialTime: 600000, incrementTime: 0 },
  { label: '10+5', initialTime: 600000, incrementTime: 5000 }
];
// gap = trueServerNow - clientEstimatedNow (quanto o cliente subestimou o tempo já passado)
// Rev17 — a janela de aceitação é [margem-3000, margem]; os pontos interessantes de varredura
// (fronteira e ±1ms de cada lado) dependem da margem em uso, por isso são gerados por margem em
// vez de uma lista fixa. As três margens realmente usadas em produção (ver onlineLobby.js:
// PUBLICATION_TIME_MARGIN e PUBLICATION_RETRY_MARGINS) são cobertas aqui — mandato da Rev17.
const MARGINS = [1500, 2250, 2750];
function gapsForMargin(margin) {
  const lower = margin - 3000, upper = margin;
  const near = [lower - 100, lower - 1, lower, lower + 1, upper - 1, upper, upper + 1, upper + 100];
  const far = [-4000, -3000, -2000, -1000, 0, 1000, 2000, 3000, 4000];
  return [...new Set([...near, ...far])].sort((a, b) => a - b);
}
const BASE_NOW = 2_000_000_000_000;
const TURN_STARTED_AT = BASE_NOW - 2000; // lance anterior "âncora" 2s antes do now real do servidor

for (const margin of MARGINS) {
  for (const tc of TIME_CONTROLS) {
    for (const gap of gapsForMargin(margin)) {
      const trueServerNow = BASE_NOW;
      const clientEstimatedNow = trueServerNow - gap;
      const prevBudget = tc.initialTime - 1000; // já descontou um lance anterior qualquer
      const published = clientPublishedBudget({
        prevBudget, turnStartedAt: TURN_STARTED_AT, clientEstimatedNow, incrementTime: tc.incrementTime, margin
      });
      const expected = predictedAccepted({
        prevBudget, turnStartedAt: TURN_STARTED_AT, trueServerNow, incrementTime: tc.incrementTime, published
      });
      NOW = trueServerNow;
      const d = ready({
        ply: 2, turnStartedAt: TURN_STARTED_AT, budgetWhite: prevBudget, budgetBlack: prevBudget,
        incrementTime: tc.incrementTime, initialTime: tc.initialTime
      });
      const n = clone(d);
      n.match.ply = 3; n.match.turn = 'black';
      n.match.state = mkState('black', ['e4', 'e5', 'Nf3']);
      n.match.timeline.push({ ply: 3, state: n.match.state });
      n.match.updatedAt = 9;
      n.match.turnStartedAt = trueServerNow; // o servidor resolve o serverTimestamp() com o now real
      n.match.budgetWhite = published;
      const r = check(d, n, 'W');
      results.push({
        label: `fronteira margem=${margin} ${tc.label} gap=${gap}ms`,
        expectAccepted: expected, got: r.ok,
        meta: { margin, timeControl: tc.label, gap, published, prevBudget }, errs: r.errs, w: r.w
      });
    }
  }
}

// --------------------------------------------------------------------------------------------
// 2) Sequências consecutivas de premove — apenas brancas, apenas pretas, e ambos os lados —
//    numa cadeia de vários lances, com reação quase instantânea (gap=0, o caso "ideal" sem
//    jitter de rede) e depois repetindo a mesma cadeia com um gap moderado (800ms) e um gap
//    acima da margem (1800ms) para ver o efeito acumulado ao longo de uma sequência, não só
//    numa transição isolada.
// --------------------------------------------------------------------------------------------
// Começa já com o relógio em andamento a partir do lance 1 (branco já jogou e o relógio já foi
// iniciado via a ação dedicada 'start-clock' — ver modelo de relógio parado/confirmado da Etapa
// 2.5). O caso específico da toda primeira transação (criação do match vazio em ply=0, sem
// orçamento/relógio envolvidos) não faz parte da fórmula de orçamento sob investigação aqui e
// já é coberto por tests/timeout-rules.mjs; o que importa para o premove é a partir daqui.
function simulateSequence({ label, timeControl, plies, fastSide, gapMs }) {
  const tc = TIME_CONTROLS.find(t => t.label === timeControl);
  let budgetWhite = tc.initialTime;
  let budgetBlack = tc.initialTime;
  let turnStartedAt = BASE_NOW;
  let trueServerNow = BASE_NOW;
  let ply = 1; // lance 1 (branco) já publicado; relógio já em andamento, é a vez das pretas
  let allAccepted = true;
  for (let i = 0; i < plies; i++) {
    const mover = ply % 2 ? 'black' : 'white';
    const isFast = fastSide === 'both' || fastSide === mover;
    const reactionMs = isFast ? 20 : 4000; // premove quase instantâneo vs. reação humana normal
    trueServerNow = turnStartedAt + reactionMs;
    const gap = isFast ? gapMs : 0; // só o lado "rápido" sofre o jitter sendo testado
    const clientEstimatedNow = trueServerNow - gap;
    const prevBudget = mover === 'white' ? budgetWhite : budgetBlack;
    // Premove sempre publica como a PRIMEIRA tentativa (margem inicial, 1500ms) — retentativas só
    // acontecem depois de uma classificação uncertain/rejected já ter sido observada, o que não é
    // o caso aqui (sequência de lances bem-sucedidos).
    const published = clientPublishedBudget({
      prevBudget, turnStartedAt, clientEstimatedNow, incrementTime: tc.incrementTime, margin: 1500
    });
    NOW = trueServerNow;
    const d = ready({
      ply, turnStartedAt, budgetWhite, budgetBlack,
      incrementTime: tc.incrementTime, initialTime: tc.initialTime
    });
    const n = clone(d);
    n.match.ply = ply + 1;
    n.match.turn = mover === 'white' ? 'black' : 'white';
    n.match.state = mkState(mover === 'white' ? 'black' : 'white', Array(ply + 1).fill('m'));
    n.match.timeline.push({ ply: ply + 1, state: n.match.state });
    n.match.updatedAt = 9;
    n.match.turnStartedAt = trueServerNow;
    if (mover === 'white') n.match.budgetWhite = published; else n.match.budgetBlack = published;
    const uid = mover === 'white' ? 'W' : 'B';
    const r = check(d, n, uid);
    const expected = predictedAccepted({
      prevBudget, turnStartedAt, trueServerNow, incrementTime: tc.incrementTime, published
    });
    results.push({
      label: `${label} · lance ${ply + 1} (${mover}${isFast ? ', rápido' : ''})`,
      expectAccepted: expected, got: r.ok,
      meta: { timeControl, gapMs: isFast ? gapMs : 0, published, mover }, errs: r.errs, w: r.w
    });
    if (!r.ok) {
      allAccepted = false;
      // Uma escrita rejeitada nunca é confirmada pelo Firebase: o estado real da sala permanece
      // o último confirmado. Continuar avançando ply/turnStartedAt/orçamento a partir de uma
      // escrita que nunca aconteceu produziria cenários que o servidor jamais teria — e, na
      // prática, uma rejeição do próprio lance encerra a partida (invalidateOnlineMatch), então
      // a sequência real também pararia aqui. Interrompe a cadeia em vez de seguir sobre um
      // estado hipotético não confirmado.
      break;
    }
    if (mover === 'white') budgetWhite = published; else budgetBlack = published;
    turnStartedAt = trueServerNow;
    ply += 1;
  }
  return allAccepted;
}

for (const tc of TIME_CONTROLS) {
  for (const fastSide of ['white', 'black', 'both']) {
    for (const gapMs of [0, 800, 1800]) {
      simulateSequence({
        label: `sequência ${tc.label} premove=${fastSide} gap=${gapMs}ms`,
        timeControl: tc.label, plies: 6, fastSide, gapMs
      });
    }
  }
}

// --------------------------------------------------------------------------------------------
// 3) Sanidade: confirma que isto não afrouxou nada — um orçamento genuinamente inflado (tentando
//    reportar menos tempo decorrido do que o real, para além de qualquer gap de latência
//    plausível) continua bloqueado, e um resultado forjado (residual [R1], aceito por design)
//    continua aceito, exatamente como em tests/timeout-rules.mjs.
// --------------------------------------------------------------------------------------------
{
  const tc = TIME_CONTROLS[2]; // 10+0
  NOW = BASE_NOW;
  const d = ready({
    ply: 2, turnStartedAt: BASE_NOW - 5000, budgetWhite: 599000, budgetBlack: 599000,
    incrementTime: tc.incrementTime, initialTime: tc.initialTime
  });
  const n = clone(d);
  n.match.ply = 3; n.match.turn = 'black';
  n.match.state = mkState('black', ['e4', 'e5', 'Nf3']);
  n.match.timeline.push({ ply: 3, state: n.match.state });
  n.match.updatedAt = 9; n.match.turnStartedAt = BASE_NOW;
  n.match.budgetWhite = 599000; // alega quase nenhum tempo decorrido num lance com 5s de diferença real
  const r = check(d, n, 'W');
  results.push({ label: 'sanidade: orçamento inflado além de qualquer gap plausível', expectAccepted: false, got: r.ok, meta: {}, errs: r.errs, w: r.w });
}
{
  // Mesmos valores do cenário original do [R1] em forcar-xeque-mate.mjs/timeout-rules.mjs:
  // turnStartedAt anterior = NOW-1000, budgetWhite anterior = 599000, publicado = 598000
  // (exatamente 599000 - 1000, dentro da tolerância), moveHistory forjado ['x'] com
  // gameOver/gameResult/resultRegistered alegando um mate que nunca ocorreu no tabuleiro.
  NOW = BASE_NOW;
  const d = ready({ ply: 2, turnStartedAt: BASE_NOW - 1000, budgetWhite: 599000, budgetBlack: 599000, incrementTime: 0, initialTime: 600000 });
  const n = clone(d);
  n.match.ply = 3; n.match.turn = 'black';
  n.match.state = mkState('black', ['x'], { gameOver: true, gameResult: '1-0', resultRegistered: true });
  n.match.timeline.push({ ply: 3, state: n.match.state });
  n.match.updatedAt = 9; n.match.turnStartedAt = BASE_NOW; n.match.budgetWhite = 598000;
  // Confirma que o override de fato chegou ao newData publicado — sem isto, a fixture poderia
  // silenciosamente voltar a testar um lance comum em vez do mate forjado (foi exatamente o bug
  // encontrado na Rev1: mkState() de dois parâmetros ignorava este terceiro objeto).
  assert.equal(n.match.state.gameOver, true, 'fixture do [R1] não representa um mate forjado — gameOver não chegou ao newData');
  assert.equal(n.match.state.gameResult, '1-0', 'fixture do [R1] não representa um mate forjado — gameResult não chegou ao newData');
  assert.equal(n.match.state.resultRegistered, true, 'fixture do [R1] não representa um mate forjado — resultRegistered não chegou ao newData');
  const r = check(d, n, 'W');
  results.push({ label: 'sanidade: [R1] residual continua aceito (por design, cf. issue)', expectAccepted: true, got: r.ok, meta: {}, errs: r.errs, w: r.w });
}

// --------------------------------------------------------------------------------------------
// Relatório
// --------------------------------------------------------------------------------------------
let failures = 0;
for (const r of results) {
  const pass = r.got === r.expectAccepted;
  if (!pass) failures++;
  const status = pass ? 'OK' : '** DIVERGÊNCIA **';
  console.log(
    `${status.padEnd(18)} ${r.label.padEnd(55)} esperado=${r.expectAccepted ? 'ACEITO' : 'BLOQUEADO'} ` +
    `obtido=${r.got ? 'ACEITO' : 'BLOQUEADO'}` +
    (pass ? '' : ` | meta=${JSON.stringify(r.meta)} w=${r.w} errs=${JSON.stringify(r.errs)}`)
  );
}

console.log(`\n${results.length} cenários, ${failures} divergência(s) entre o resultado real da regra e a previsão feita a partir do texto da regra.`);
console.log('Resumo da fronteira observada: para cada margem M em {1500, 2250, 2750}ms (margem inicial e as duas margens de retentativa), aceito enquanto gap (now real do servidor no commit menos o now estimado pelo cliente) permanece em [M-3000, M] ms; bloqueado fora dessa janela dos dois lados — em todos os 9 controles de tempo testados, para as três margens, sem exceção encontrada.');
console.log('Esta medição confirma o comportamento da fórmula sob a margem atual; NÃO confirma, por si só, qual foi a causa raiz do incidente real em produção (ver achado R-05 da revisão cruzada) — isso requer testes integrados com o Firebase Emulator real.');

assert.equal(failures, 0, 'Divergência entre o motor de regras e a fórmula documentada — ver detalhes acima.');
