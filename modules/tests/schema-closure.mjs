// Fase 1 — fechamento estrutural de timeControl e match (ST-01 a ST-20, exceto a
// subdivisão administrativa/produção de ST-12, que exige o Firebase Emulator real
// e/ou credenciais de produção e está documentada separadamente em
// modules/scripts/legacy-room-cleanup.mjs e FASE1-SCHEMA-CLOSURE.md).
//
// Usa a mesma técnica de modules/tests/timeout-rules.mjs: as expressões
// .validate/.write são extraídas do database.rules.json real e executadas
// literalmente (new Function) contra fixtures sintéticas — não é o Firebase
// Emulator (sem rede/Java), mas também não é inferência a partir do texto:
// é a regra de verdade, executada.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, '..', '..', 'database.rules.json');
const RULES_PATH_MIRROR = path.join(__dirname, '..', 'audit-emulator', 'database.rules.json');
const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
if (rulesText !== fs.readFileSync(RULES_PATH_MIRROR, 'utf8')) {
  console.error('[schema-closure] As duas cópias de database.rules.json divergem.');
  process.exitCode = 1;
}
const RULES = JSON.parse(rulesText).rules.rooms.$roomId;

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

let NOW = 2e12;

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

function check(rules, d, n, uid) {
  const errs = [];
  let w;
  try { w = run(rules['.write'], d, n, uid, {}, []); }
  catch (e) { w = 'ERR ' + e.message; }
  if (n !== null) walk(rules, [], { $roomId: 'ABCDEF' }, d, n, uid, errs);
  return { ok: w === true && errs.length === 0, w, errs };
}

const SW = 'a'.repeat(8) + '-aaaa-aaaa-aaaa-aaaaaaaaaaaa', SB = 'b'.repeat(8) + '-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const mkState = (cp, hist) => ({
  currentPlayer: cp, gameOver: false, gameResult: '*',
  gameTermination: 'Partida em andamento', moveHistory: hist.map((notation, i) => ({color: i % 2 ? 'black' : 'white', notation, san: notation})), resultRegistered: false
});

function ready({
  ply = 2, turnStartedAt = NOW - 1000, budgetWhite = 599000, budgetBlack = 599000,
  incrementTime = 0, variant = 'classic', chess960Position = 518, round = 0
} = {}) {
  const turn = ply % 2 ? 'black' : 'white';
  return {
    createdAt: 1, creatorSide: 'white', status: 'ready', variant, chess960Position,
    timeControl: { initialTime: 600000, incrementTime },
    round,
    players: {
      white: { uid: 'W', name: 'aaa', sessionId: SW, connected: true },
      black: { uid: 'B', name: 'bbb', sessionId: SB, connected: true }
    },
    presence: { [SW]: true, [SB]: true },
    match: {
      round, ply, turn, state: mkState(turn, Array(ply).fill('m')),
      timeline: Array.from({ length: ply }, (_, i) => ({ ply: i + 1, state: mkState(i % 2 ? 'white' : 'black', []) })),
      updatedAt: 5, turnStartedAt, budgetWhite, budgetBlack
    }
  };
}

// Avança um lance de forma fisicamente coerente com a regra de relógio
// autoritativo (mesmo cálculo de modules/tests/timeout-rules.mjs): debita do
// lado que estava na vez o tempo decorrido (compensado pelo incremento),
// exatamente no teto permitido pela regra, e preserva o orçamento do lado
// que não jogou.
const advanceMove = (n, ply, turn) => {
  const moverSide = n.match.turn; // quem estava na vez antes deste lance
  const elapsed = NOW - n.match.turnStartedAt;
  const inc = n.timeControl.incrementTime || 0;
  const key = moverSide === 'white' ? 'budgetWhite' : 'budgetBlack';
  n.match[key] = Math.max(0, n.match[key] - elapsed + inc);
  n.match.ply = ply; n.match.turn = turn;
  n.match.state = mkState(turn, Array(ply).fill('m'));
  n.match.timeline.push({ ply, state: n.match.state });
  n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
};

const results = [];
function T(id, kind, label, mkData, mut, uid) {
  const d = mkData(); const n = clone(d);
  const m = mut(n); const nn = m === null ? null : (m || n);
  const r = check(RULES, d, nn, uid);
  results.push({ id, kind, label, ok: r.ok, w: r.w, errs: r.errs });
}

const L = 'POSITIVO (legítimo, deve ser ACEITO)', A = 'NEGATIVO (estrutural, deve ser REJEITADO)';

// ---------- timeControl ----------

T('ST-01', A, 'Campo desconhecido em timeControl na criação da sala',
  () => undefined,
  () => ({
    createdAt: 1, creatorSide: 'white', status: 'waiting', round: 0,
    variant: 'classic', chess960Position: 518,
    timeControl: { initialTime: 600000, incrementTime: 0, auditInvalidField: true },
    players: { white: { uid: 'W', sessionId: SW } }
  }), 'W');

T('ST-02', A, 'Campo desconhecido em timeControl via spread num lance legítimo (reprodução do caso D5LUU3)',
  () => { const d = ready({ ply: 2 }); d.timeControl.auditInvalidField = true; return d; },
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-03', L, 'Criação de sala clássica sem campo extra',
  () => undefined,
  () => ({
    createdAt: 1, creatorSide: 'white', status: 'waiting', round: 0,
    variant: 'classic', chess960Position: 518,
    timeControl: { initialTime: 600000, incrementTime: 0 },
    players: { white: { uid: 'W', sessionId: SW } }
  }), 'W');

T('ST-04', L, 'Criação de sala Chess960 sem campo extra',
  () => undefined,
  () => ({
    createdAt: 1, creatorSide: 'white', status: 'waiting', round: 0,
    variant: 'chess960', chess960Position: 742,
    timeControl: { initialTime: 300000, incrementTime: 2000 },
    players: { white: { uid: 'W', sessionId: SW } }
  }), 'W');

// ---------- match (nível superior) ----------

T('ST-05', A, 'Campo desconhecido em match durante lance legítimo',
  () => ready({ ply: 2 }),
  n => { advanceMove(n, 3, 'black'); n.match.auditInvalidField = true; }, 'W');

T('ST-06', L, 'match.round continua aceito como campo legítimo após o fechamento',
  () => ready({ ply: 2, round: 3 }),
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-07', L, 'Lance legítimo normal (linha de base, idêntico ao comportamento anterior)',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-08', L, 'Lance originado por premove (mesmo payload do lance normal — premove não adiciona campo)',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-09', L, 'start-clock (ativação do relógio pelas brancas)',
  () => ready({ ply: 0, turnStartedAt: 0, budgetWhite: 600000, budgetBlack: 600000 }),
  n => { n.match.turnStartedAt = NOW; }, 'W');

T('ST-10', L, 'rematch-accept (match: null, round incrementado)',
  () => {
    const d = ready({ ply: 4, round: 0 });
    d.outcome = { type: 'resign', loser: 'black' }; d.match.state.gameOver = true;
    d.rematchOffer = { from: 'black' };
    return d;
  },
  n => { n.outcome = null; n.rejoinable = false; n.terminal = false; n.drawOffer = null; n.rematchOffer = null; n.match = null; n.round = 1; }, 'W');

T('ST-11', L, 'Timeout não toca em match (só em outcome) — comportamento inalterado',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'B');

// ---------- ST-12: dados preexistentes (ver nota de escopo no cabeçalho) ----------

T('ST-12A', A, 'Sala legada com campo residual em timeControl tentando publicar lance sem limpeza prévia',
  () => { const d = ready({ ply: 16, turnStartedAt: NOW - 1000, budgetWhite: 300000, budgetBlack: 300000 }); d.timeControl.auditInvalidField = true; return d; },
  n => advanceMove(n, 17, 'black'), 'W');

T('ST-12B', L, 'Mesma sala após limpeza controlada (campo residual removido) — lance legítimo aceito',
  () => ready({ ply: 16, turnStartedAt: NOW - 1000, budgetWhite: 300000, budgetBlack: 300000 }),
  n => advanceMove(n, 17, 'black'), 'W');

T('ST-12C', L, 'Sala preexistente legítima sem campos desconhecidos — publicação continua aceita',
  () => ready({ ply: 2, turnStartedAt: NOW - 1000, budgetWhite: 590000, budgetBlack: 590000 }),
  n => advanceMove(n, 3, 'black'), 'W');

// ST-12D (remoção administrativa) não é simulável pelo interpretador local: o
// próprio .write da raiz só permite exclusão por quem criou a sala enquanto
// status == 'waiting'. Ver nota dedicada no relatório.

// ---------- cenários adicionais solicitados ----------

T('ST-13', L, 'Publicação legítima em Chess960',
  () => ready({ ply: 2, variant: 'chess960', chess960Position: 742, turnStartedAt: NOW - 1000, budgetWhite: 590000, budgetBlack: 590000 }),
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-14', L, 'Publicação legítima após reconexão (reconnect não compartilha schema com match)',
  () => {
    const d = ready({ ply: 2, turnStartedAt: NOW - 1000, budgetWhite: 590000, budgetBlack: 590000 });
    d.reconnect = { id: 'r1', from: 'black', expiresAt: NOW + 30000, accepted: { white: true } };
    return d;
  },
  n => advanceMove(n, 3, 'black'), 'W');

T('ST-15', L, 'Desistência legítima',
  () => ready({ ply: 4 }),
  n => { n.outcome = { type: 'resign', loser: 'white' }; n.drawOffer = null; }, 'W');

T('ST-16', L, 'Aceitação legítima de empate',
  () => { const d = ready({ ply: 4 }); d.drawOffer = { from: 'black', id: 'd1' }; return d; },
  n => { n.outcome = { type: 'draw' }; n.drawOffer = null; }, 'W');

T('ST-17', L, 'Recusa legítima de empate',
  () => { const d = ready({ ply: 4 }); d.drawOffer = { from: 'black', id: 'd1' }; return d; },
  n => { n.drawOffer = null; }, 'W');

T('ST-18', A, 'Rejeição de match.round incompatível com o round da sala (proteção preexistente, não afetada pelo fechamento)',
  () => ready({ ply: 2, round: 0 }),
  n => { advanceMove(n, 3, 'black'); n.match.round = 1; }, 'W');

T('ST-19', A, 'Rejeição de publicação sem campo obrigatório de match (state ausente)',
  () => ready({ ply: 2 }),
  n => { advanceMove(n, 3, 'black'); delete n.match.state; }, 'W');

T('ST-20', L, 'Primeiro lance legítimo após revanche (round incrementado, ply 0 -> 1, relógio já iniciado)',
  () => ready({ ply: 0, turnStartedAt: NOW - 1000, budgetWhite: 600000, budgetBlack: 600000, round: 1 }),
  n => {
    n.match.ply = 1; n.match.turn = 'black';
    n.match.state = mkState('black', ['e4']);
    n.match.timeline = [{ ply: 1, state: n.match.state }];
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW; n.match.budgetWhite = 598000;
  }, 'W');

const pad = (s, n) => s.length >= n ? s : s + ' '.repeat(n - s.length);
let failures = 0;
for (const k of [L, A]) {
  console.log('\n=== ' + k);
  for (const r of results.filter(x => x.kind === k)) {
    const expectPass = k === L;
    const status = r.ok ? 'ACEITO' : 'REJEITADO';
    const flag = r.ok === expectPass ? 'OK' : '<<< INESPERADO';
    if (flag !== 'OK') failures++;
    console.log(pad(r.id, 8), pad(r.label, 90), pad(status, 10), flag,
      flag !== 'OK' ? JSON.stringify({ w: r.w, errs: r.errs }) : '');
  }
}
console.log(`\n${failures === 0 ? 'TODOS OS CENÁRIOS ST-01..ST-20 (exceto ST-12D) SAÍRAM COMO ESPERADO.' : failures + ' CENÁRIO(S) COM RESULTADO INESPERADO — ver acima.'}`);
console.log('ST-12D (remoção administrativa) não é simulável por este interpretador — ver FASE1-SCHEMA-CLOSURE.md.');
process.exitCode = failures === 0 ? 0 : 1;

// Fase 2A: usa as mesmas expressões literais de .write/.validate, comparando
// a fixture da Fase 1 com o candidato. Não altera a matriz histórica ST.
const phase1=JSON.parse(fs.readFileSync(path.join(__dirname,'../audit-emulator/fixtures/database.rules.phase1.json'),'utf8')).rules.rooms.$roomId;
let phase2Failures=0;
const phase2Cases=[
 ['E1',n=>{n.match.state.auditInvalidField=true;}],
 ['E2',n=>{n.match.timeline[0].auditInvalidField=true;}],
 ['E3',n=>{n.match.timeline[0].state.auditInvalidField=true;}],
 ['E4',n=>{n.match.timeline[0].historyDeltas.auditInvalidField=true;}],
 ['E5',n=>{n.match.timeline[0].historyDeltas.moveHistory.auditInvalidField=true;}],
 ['E6',n=>{n.match.timeline[0].historyLengths={auditInvalidField:true};}],
 ['E7',n=>{advanceMove(n,3,'black');n.match.state.auditInvalidField=true;}],
 ['E8',n=>{advanceMove(n,3,'black');}]
];
for(const [id,mutate] of phase2Cases){
 const d=ready();d.match.timeline[0].historyDeltas={moveHistory:{base:-1,length:0,tailLength:0}};
 const n=clone(d);mutate(n);const a=check(phase1,d,n,'W'),b=check(RULES,d,n,'W');
 const expected=id==='E8';const ok=a.ok&&b.ok===expected&&(expected||b.errs.some(e=>e.includes('auditInvalidField')));
 console.log(`[fase2a] ${id} ${ok?'OK':'FALHA'}: fase1=${a.ok} candidato=${b.ok}`,ok?'':JSON.stringify({a,b}));
 if(!ok)phase2Failures++;
}
if(phase2Failures)process.exitCode=1;
