// Regressão das rejeições de premove: avalia regras reais com modelo local e compara fronteiras das margens, sequências e controles de segurança; não substitui o Emulator.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8')
).rules.rooms.$roomId;

// Motor local de regras, mantido separado da suíte timeout-rules.mjs.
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
// over permite incluir os campos de resultado e encerramento da fixture R1 sem ignorar sobrescritas.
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

// Replica a fórmula de publishState com margem parametrizada para cobrir 1500/2250/2750 ms.
function clientPublishedBudget({ prevBudget, turnStartedAt, clientEstimatedNow, incrementTime, margin }) {
  const elapsedClient = Math.max(0, clientEstimatedNow + margin - turnStartedAt);
  return Math.max(0, prevBudget - elapsedClient + incrementTime);
}

// Previsão independente, direta a partir do texto da regra (ver cabeçalho), para comparar com o resultado real do motor — serve de documentação executável da fórmula, não de atalho para burlá-la.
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

// Varredura das fronteiras temporais por controle de tempo e margem, incluindo valores adjacentes de 1 ms.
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
// gap = trueServerNow - clientEstimatedNow; janela de aceitação [margem - 3000, margem].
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

// Sequências de premoves das brancas, pretas e ambos os lados; cada publicação depende do estado anteriormente confirmado.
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
    // Premove sempre publica como a PRIMEIRA tentativa (margem inicial, 1500ms) — retentativas só acontecem depois de uma classificação uncertain/rejected já ter sido observada, o que não é o caso aqui (sequência de lances bem-sucedidos).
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
      // Interrompe a sequência na primeira rejeição: nenhum estado recusado pode servir de base para o próximo lance.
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

// Controles negativos verificam que orçamento expirado e demais restrições continuam bloqueando escritas.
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
  // Fixture R1: orçamento compatível com a regra temporal, histórico fictício e resultado terminal não confirmado pelo tabuleiro.
  NOW = BASE_NOW;
  const d = ready({ ply: 2, turnStartedAt: BASE_NOW - 1000, budgetWhite: 599000, budgetBlack: 599000, incrementTime: 0, initialTime: 600000 });
  const n = clone(d);
  n.match.ply = 3; n.match.turn = 'black';
  n.match.state = mkState('black', ['x'], { gameOver: true, gameResult: '1-0', resultRegistered: true });
  n.match.timeline.push({ ply: 3, state: n.match.state });
  n.match.updatedAt = 9; n.match.turnStartedAt = BASE_NOW; n.match.budgetWhite = 598000;
  // Confirma que o estado terminal de teste foi realmente incluído no newData publicado.
  assert.equal(n.match.state.gameOver, true, 'fixture do [R1] não representa um mate forjado — gameOver não chegou ao newData');
  assert.equal(n.match.state.gameResult, '1-0', 'fixture do [R1] não representa um mate forjado — gameResult não chegou ao newData');
  assert.equal(n.match.state.resultRegistered, true, 'fixture do [R1] não representa um mate forjado — resultRegistered não chegou ao newData');
  const r = check(d, n, 'W');
  results.push({ label: 'sanidade: [R1] residual continua aceito (por design, cf. issue)', expectAccepted: true, got: r.ok, meta: {}, errs: r.errs, w: r.w });
}

// Relatório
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
console.log('Esta medição confirma o comportamento da fórmula sob a margem atual; NÃO confirma, por si só, a causa de rejeições em produção — isso requer testes integrados com o Firebase Emulator real.');

assert.equal(failures, 0, 'Divergência entre o motor de regras e a fórmula documentada — ver detalhes acima.');
