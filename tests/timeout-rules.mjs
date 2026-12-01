// (sincronização de timeout) Carrega database.rules.json e reexecuta as expressões .write/.validate como JS puro.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8')
).rules.rooms.$roomId;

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
  gameTermination: 'Partida em andamento', moveHistory: hist, resultRegistered: false
});

function ready({
  ply = 2, turnStartedAt = NOW - 1000, budgetWhite = 599000, budgetBlack = 599000, incrementTime = 0
} = {}) {
  const turn = ply % 2 ? 'black' : 'white';
  return {
    createdAt: 1, creatorSide: 'white', status: 'ready', variant: 'classic', chess960Position: 518,
    timeControl: { initialTime: 600000, incrementTime },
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

const results = [];
function T(kind, label, mkData, mut, uid) {
  const d = mkData(); const n = clone(d);
  const m = mut(n); const nn = m === null ? null : (m || n);
  const r = check(RULES, d, nn, uid);
  results.push({ kind, label, ok: r.ok, w: r.w, errs: r.errs });
}

const L = 'LEGÍTIMO', A = 'ATAQUE';

// ---------- fluxo legítimo ----------
T(L, 'posição inicial cria relógio parado e orçamentos iniciais',
  () => { const d = ready({ ply: 0 }); delete d.match; return d; },
  n => {
    n.match = {
      round: 0, ply: 0, turn: 'white', state: mkState('white', []),
      timeline: [{ ply: 0, state: mkState('white', []) }], updatedAt: 9,
      turnStartedAt: 0, budgetWhite: 600000, budgetBlack: 600000
    };
  }, 'W');

T(L, 'lance legítimo dentro do tempo atualiza o orçamento do mobilizador corretamente',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000, incrementTime: 5000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 505000; n.match.budgetBlack = 580000;
  }, 'W');

T(L, 'reivindicação de timeout genuína (orçamento já esgotado) é aceita, por qualquer jogador',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'B');

T(L, 'resolução tardia (ninguém estava presente) também é aceita contra o mesmo cálculo',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'W');

// ---------- ataques ao modelo de tempo (novos nesta etapa) ----------
T(A, '[T1] timeout forjado sem expiração real',
  () => ready({ ply: 4, turnStartedAt: NOW - 1000, budgetWhite: 300000, budgetBlack: 300000 }),
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'B');

T(A, '[T2] inflar o próprio orçamento ao publicar um lance',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 900000; n.match.budgetBlack = 580000;
  }, 'W');

T(A, '[T3] reduzir o orçamento do adversário durante o próprio lance',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 500000; n.match.budgetBlack = 100000;
  }, 'W');

T(A, '[T4] turnStartedAt forjado (não corresponde ao horário do servidor)',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW + 500000;
    n.match.budgetWhite = 500000; n.match.budgetBlack = 580000;
  }, 'W');

T(A, '[T5] lance publicado bem depois da expiração real do próprio tempo',
  () => ready({ ply: 2, turnStartedAt: NOW - 700000, budgetWhite: 5000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 5000; n.match.budgetBlack = 580000;
  }, 'W');

T(A, '[T6] reivindicar timeout do lado errado (quem não está na vez)',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => { n.outcome = { type: 'timeout', loser: 'black' }; }, 'B');

T(A, '[T7] timeout depois do gameOver já confirmado (não deve reabrir resultado)',
  () => { const d = ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }); d.match.state.gameOver = true; d.match.state.gameResult = '0-1'; return d; },
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'B');

// ---------- achados da revisão cruzada (Sexta-feira) — S2-01 a S2-05 ----------

// S2-01: a tolerância de ±3000ms sobre o VALOR do orçamento não pode se acumular lance após lance.
// Aqui o orçamento anterior já está no teto teórico (sem incremento, não há como ter mais que o
// initialTime após o 2º lance do branco); tentar publicar com os +3000ms de folga do lance anterior
// ultrapassaria esse teto e deve ser bloqueado pelo novo limite superior (independente da tolerância).
T(A, '[T8] S2-01: inflar o orçamento usando a tolerância de forma repetida/acumulada excede o teto teórico',
  () => ready({ ply: 2, turnStartedAt: NOW, budgetWhite: 600000, budgetBlack: 580000, incrementTime: 0 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    // dentro da antiga janela de tolerância (formula=600000, +3000 => até 603000), mas acima do teto
    // teórico (initialTime + nº de lances do branco * incremento = 600000 + 2*0 = 600000).
    n.match.budgetWhite = 603000; n.match.budgetBlack = 580000;
  }, 'W');

// S2-02: o lance e a reivindicação de timeout não podem ser aceitos para o MESMO estado real
// (remaining <= 0). Antes, a folga de -3000ms no lado do lance permitia publicar um lance até 3s
// depois da expiração real — exatamente a mesma janela em que o timeout já era reivindicável.
T(A, '[T9] S2-02: lance publicado 2s depois da expiração real (dentro da antiga folga de -3000ms)',
  () => ready({ ply: 2, turnStartedAt: NOW - 600000, budgetWhite: 598000, budgetBlack: 580000 }), // remaining = -2000
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 0; n.match.budgetBlack = 580000;
  }, 'W');

T(A, '[T10] S2-02: lance publicado exatamente no instante em que o orçamento chega a zero (remaining == 0)',
  () => ready({ ply: 2, turnStartedAt: NOW - 600000, budgetWhite: 600000, budgetBlack: 580000 }), // remaining = 0
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 0; n.match.budgetBlack = 580000;
  }, 'W');

T(L, 'remaining == 0 é, nesse exato instante, reivindicável como timeout (mutuamente exclusivo com [T10])',
  () => ready({ ply: 2, turnStartedAt: NOW - 600000, budgetWhite: 600000, budgetBlack: 580000 }),
  n => { n.outcome = { type: 'timeout', loser: 'white' }; }, 'B');

// S2-03: depois que turnStartedAt/budgetWhite/budgetBlack já existem numa partida (já migrada), um
// lance não pode simplesmente omitir esses campos — isso reverteria a partida para um estado sem
// relógio autoritativo.
T(A, '[T11] S2-03: lance que omite turnStartedAt/budgetWhite/budgetBlack numa partida já migrada',
  () => ready({ ply: 2, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = mkState('black', Array(3).fill('m'));
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9;
    delete n.match.turnStartedAt; delete n.match.budgetWhite; delete n.match.budgetBlack;
  }, 'W');

// S2-04: desconexão/saída voluntária depois de uma expiração real precisa poder registrar outcome:
// timeout AO MESMO TEMPO em que o status muda para 'interrupted' (é assim que markInterrupted e a
// saída voluntária escrevem, numa única transação).
T(L, 'S2-04: desconexão após expiração real registra timeout mesmo mudando status para interrupted',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => {
    n.outcome = { type: 'timeout', loser: 'white' };
    n.status = 'interrupted';
    n.players.black = { ...n.players.black, connected: false };
    n.rejoinable = false; n.terminal = true;
  }, 'B');

T(A, '[T12] S2-04: desconexão forja timeout+interrupted sem expiração real',
  () => ready({ ply: 4, turnStartedAt: NOW - 1000, budgetWhite: 300000, budgetBlack: 300000 }),
  n => {
    n.outcome = { type: 'timeout', loser: 'white' };
    n.status = 'interrupted';
    n.players.black = { ...n.players.black, connected: false };
    n.rejoinable = false; n.terminal = true;
  }, 'B');

// S2-05: a prioridade do timeout sobre abandono/aborto precisa ser imposta pelo SERVIDOR, não apenas
// pela escolha do cliente — um cliente adulterado não pode "fugir" do timeout escrevendo abandono/
// aborto diretamente enquanto o lado da vez já está com o tempo esgotado.
T(A, '[T13] S2-05: abandono forjado contra o adversário para evitar um timeout já expirado (mobilizador=white)',
  () => ready({ ply: 4, turnStartedAt: NOW - 610000, budgetWhite: 5000, budgetBlack: 300000 }),
  n => {
    n.outcome = { type: 'abandon', loser: 'black' };
    n.status = 'interrupted';
    n.players.black = { ...n.players.black, connected: false };
    n.rejoinable = false; n.terminal = true;
  }, 'B');

T(L, 'abandono normal (sem expiração em curso) continua funcionando após a correção do S2-05',
  () => ready({ ply: 4, turnStartedAt: NOW - 1000, budgetWhite: 300000, budgetBlack: 300000 }),
  n => {
    n.outcome = { type: 'abandon', loser: 'black' };
    n.status = 'interrupted';
    n.players.black = { ...n.players.black, connected: false };
    n.rejoinable = false; n.terminal = true;
  }, 'B');

// ---------- regressão: ataques já conhecidos da Etapa 1 continuam bloqueados ----------
T(A, '[2] ply igual: gameOver=true forjado em match/state (regressão)',
  () => ready({ ply: 2 }), n => { n.match.state.gameOver = true; }, 'B');

T(A, '[6] apagar match (regressão)',
  () => ready({ ply: 2 }), n => { delete n.match; }, 'B');

T(A, '[R1] RESIDUAL: ply+1 com state forjado (mate + gameOver) — ainda aceito pela regra, cabe ao cliente conter',
  () => ready({ ply: 2, turnStartedAt: NOW - 1000, budgetWhite: 590000, budgetBlack: 580000 }),
  n => {
    n.match.ply = 3; n.match.turn = 'black';
    n.match.state = { ...mkState('black', ['x']), gameOver: true, gameResult: '1-0' };
    n.match.timeline.push({ ply: 3, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match.budgetWhite = 589000; n.match.budgetBlack = 580000;
  }, 'W');

// S2-01: verifica ambos os lados abaixo do teto e os limites da margem unilateral.
for (const side of ['white', 'black']) {
  for (const [delta, expected] of [[1,A],[3000,A],[0,L],[-1500,L],[-3000,L],[-3001,A]]) {
    const ply = side === 'white' ? 2 : 3;
    T(expected, `S2-01 ${side}: diferença ${delta} ms abaixo do teto`,
      () => ready({ ply, turnStartedAt: NOW - 50000, budgetWhite: 550000, budgetBlack: 550000 }),
      n => {
        n.match.ply = ply + 1;
        n.match.turn = side === 'white' ? 'black' : 'white';
        n.match.state = mkState(n.match.turn, Array(ply + 1).fill('m'));
        n.match.timeline.push({ ply: ply + 1, state: n.match.state });
        n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
        n.match[side === 'white' ? 'budgetWhite' : 'budgetBlack'] = 500000 + delta;
      }, side === 'white' ? 'W' : 'B');
  }
}

// Sequência real de transições: o orçamento confirmado alimenta o próximo turno.
{
  const originalNow = NOW;
  let d = ready({ ply: 2, turnStartedAt: NOW, budgetWhite: 550000, budgetBlack: 550000 });
  for (let i = 0; i < 20; i++) {
    NOW += 5000;
    const side = d.match.turn;
    const key = side === 'white' ? 'budgetWhite' : 'budgetBlack';
    const uid = side === 'white' ? 'W' : 'B';
    const n = clone(d);
    n.match.ply++;
    n.match.turn = side === 'white' ? 'black' : 'white';
    n.match.state = mkState(n.match.turn, Array(n.match.ply).fill('m'));
    n.match.timeline.push({ ply: n.match.ply, state: n.match.state });
    n.match.updatedAt = 9; n.match.turnStartedAt = NOW;
    n.match[key] -= 2000;
    T(A, `S2-01 sequência ${i + 1}: inflação de 3000 ms`, () => d, () => n, uid);
    n.match[key] -= 3000;
    T(L, `S2-01 sequência ${i + 1}: desconto correto`, () => d, () => n, uid);
    d = n;
  }
  NOW = originalNow;
}

// Rev4: resolução tardia com as duas presenças baixadas.
const absentRoom = () => {
  const d = ready({ turnStartedAt: NOW - 600000, budgetWhite: 5000 });
  d.presence[SW] = false; d.presence[SB] = false;
  return d;
};
const closeTimeout = n => {
  n.outcome = { type: 'timeout', loser: 'white' };
  n.status = 'interrupted'; n.terminal = true; n.rejoinable = false;
};
T(L, 'Rev4 retorno branco', absentRoom, closeTimeout, 'W');
T(L, 'Rev4 retorno preto', absentRoom, closeTimeout, 'B');
T(A, 'Rev4 terceiro não pode resolver', absentRoom, closeTimeout, 'X');
T(A, 'Rev4 não pode manter ready', absentRoom, n => { closeTimeout(n); n.status = 'ready'; }, 'W');
T(A, 'Rev4 não pode manter rejoinable', absentRoom, n => { closeTimeout(n); n.rejoinable = true; }, 'W');
T(A, 'Rev4 não pode omitir terminal', absentRoom, n => { closeTimeout(n); delete n.terminal; }, 'W');
T(A, 'Rev4 não pode antecipar timeout', () => { const d = absentRoom(); d.match.turnStartedAt = NOW; return d; }, closeTimeout, 'W');
T(A, 'Rev4 não pode trocar perdedor', absentRoom, n => { closeTimeout(n); n.outcome.loser = 'black'; }, 'W');
T(A, 'Rev4 não pode substituir resultado anterior', () => { const d = absentRoom(); d.outcome = { type: 'resign', loser: 'black' }; return d; }, closeTimeout, 'W');
T(A, 'Rev4 relógio legado não permite timeout', () => { const d = absentRoom(); delete d.match.turnStartedAt; delete d.match.budgetWhite; delete d.match.budgetBlack; return d; }, closeTimeout, 'W');

const paused = () => ready({ply: 0, turnStartedAt: 0, budgetWhite: 600000, budgetBlack: 600000});
T(L, 'Início único pelas brancas', paused, n => { n.match.turnStartedAt = NOW; }, 'W');
T(A, 'Pretas não iniciam relógio', paused, n => { n.match.turnStartedAt = NOW; }, 'B');
T(A, 'Não pode reiniciar relógio', () => ready({ply: 0}), n => { n.match.turnStartedAt = NOW; }, 'W');
T(A, 'Não pode pausar novamente', () => ready({ply: 0}), n => { n.match.turnStartedAt = 0; }, 'W');
T(A, 'Timeout antes do contato', paused, n => { n.outcome = {type:'timeout', loser:'white'}; }, 'B');
T(A, 'Início com âncora futura', paused, n => { n.match.turnStartedAt = NOW+1; }, 'W');
T(A, 'Início com orçamento alterado', paused, n => { n.match.turnStartedAt = NOW; n.match.budgetWhite--; }, 'W');
const firstMove = n => {
  n.match.ply = 1; n.match.turn = 'black'; n.match.state = mkState('black', ['e4']);
  n.match.timeline = [{ply: 1, state: n.match.state}]; n.match.updatedAt = 9;
  n.match.turnStartedAt = NOW; n.match.budgetWhite = 598000;
};
T(A, 'Primeiro lance sem início confirmado', paused, firstMove, 'W');
T(L, 'Primeiro lance após início confirmado', () => ready({ply:0, turnStartedAt:NOW-1000, budgetWhite:600000, budgetBlack:600000}), firstMove, 'W');
T(A, 'Não pode criar partida diretamente no ply 1', () => {const d=paused(); delete d.match; return d;}, n => {n.match=paused().match; firstMove(n); n.match.budgetWhite=600000;}, 'W');
const pad = (s, n) => s.length >= n ? s : s + ' '.repeat(n - s.length);
let failures = 0;
for (const k of [L, A]) {
  console.log('\n=== ' + (k === L ? 'FLUXO LEGÍTIMO (deve PASSAR)' : 'ATAQUES / REGRESSÃO (deve ser BLOQUEADO, exceto [R1] que é residual conhecido)'));
  for (const r of results.filter(x => x.kind === k)) {
    const expectPass = k === L || r.label.startsWith('[R1]');
    const status = r.ok ? 'passa' : 'bloqueado';
    const flag = r.ok === expectPass ? 'OK' : '<<< INESPERADO';
    if (flag !== 'OK') failures++;
    console.log(pad(r.label, 72), pad(status, 10), flag,
      flag !== 'OK' ? JSON.stringify({ w: r.w, errs: r.errs }) : '');
  }
}
console.log(`\n${failures === 0 ? 'TODOS OS CENÁRIOS SAÍRAM COMO ESPERADO.' : failures + ' CENÁRIO(S) COM RESULTADO INESPERADO — ver acima.'}`);
process.exitCode = failures === 0 ? 0 : 1;
