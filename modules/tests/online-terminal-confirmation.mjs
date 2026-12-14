import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmTerminalRoom, createTerminalRoomGate, terminalReadURL, terminalRoomKey } from '../../src/script/systems/onlineLobby.js';

const databaseURL = 'http://127.0.0.1:9000/?ns=demo-chess-audit';
const user = { uid: 'white-user', getIdToken: async () => 'token-sintetico' };
const room = () => ({ createdAt: 1000, status: 'ready', round: 1,
  players: { white: { uid: 'white-user', sessionId: 'white-session' }, black: { uid: 'black-user', sessionId: 'black-session' } },
  match: { round: 1, ply: 2, state: { gameOver: false, gameResult: '*' } }, outcome: { type: 'resign', loser: 'black' } });
const response = data => ({ ok: true, status: 200, json: async () => structuredClone(data) });
const args = (expected, fetchImpl, extra = {}) => ({ databaseURL, roomCode: 'ABC123', user, expected,
  isCurrent: () => true, fetchImpl, attempts: 1, timeoutMs: 500, delays: [], ...extra });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

// Usa somente respostas e identidades sintéticas, sem comunicação de rede.
test('confirma os formatos legítimos e devolve o conteúdo remoto', async () => {
  for (const outcome of [{ type: 'draw' }, ...['resign', 'timeout', 'abandon', 'abort'].map(type => ({ type, loser: 'black' }))]) {
    const expected = { ...room(), outcome };
    const remote = { ...expected, rematchOffer: { from: 'white' } };
    let requests = 0;
    const result = await confirmTerminalRoom(args(expected, async (url, options) => {
      requests++;
      assert.equal(new URL(url).origin, new URL(databaseURL).origin);
      assert.equal(new URL(url).pathname, '/rooms/ABC123.json');
      assert.equal(new URL(url).searchParams.get('ns'), 'demo-chess-audit');
      assert.equal(new URL(url).searchParams.get('auth'), 'token-sintetico');
      assert.equal(options.method, 'GET');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'error');
      return response(remote);
    }));
    assert.deepEqual(result, remote);
    assert.equal(requests, 1);
  }
  for (const type of ['abort', 'resign', 'draw']) {
    const expected = { ...room(), match: null, outcome: type === 'draw' ? { type } : { type, loser: 'black' } };
    assert.deepEqual(await confirmTerminalRoom(args(expected, async () => response(expected))), expected);
  }
  for (const gameResult of ['1-0', '0-1', '1/2-1/2']) {
    const expected = room(); delete expected.outcome;
    expected.match.state = { gameOver: true, gameResult };
    assert.deepEqual(await confirmTerminalRoom(args(expected, async () => response(expected))), expected);
  }
});

test('não consulta nem confirma quando o próprio eco local já é inválido', async () => {
  for (const invalid of [{ ...room(), outcome: {} }, { ...room(), outcome: { type: 'timeout' } }, { ...room(), match: null, outcome: { type: 'timeout', loser: 'white' } }]) {
    assert.equal(terminalRoomKey(invalid), null);
    assert.equal(await confirmTerminalRoom(args(invalid, () => assert.fail('Não deve consultar contexto inválido'))), null);
  }
});

test('permanece inconclusivo só quando a rede falha em todas as tentativas (nunca lê HTTP 200 válido)', async () => {
  let calls = 0;
  assert.equal(await confirmTerminalRoom(args(room(), async () => { calls++; throw new Error('erro-sintetico'); }, { attempts: 3 })), null);
  assert.equal(calls, 3);
  assert.equal(await confirmTerminalRoom(args(room(), async () => ({ ok: false, status: 403, json: async () => room() }))), null);
});

// Verifica a classificação de leituras incompatíveis da mesma partida após as tentativas.
test('sinaliza divergência para qualquer leitura válida da mesma partida que não bate com o eco local, inclusive quando o servidor nem está terminal', async () => {
  const expected = room();
  const diverged = [{ ...expected, outcome: { type: 'resign', loser: 'white' } }, { ...expected, createdAt: 999 },
    { ...expected, match: { ...expected.match, ply: 3 } },
    { ...expected, outcome: null }, { ...expected, outcome: [] },
    { ...expected, outcome: {} }, { ...expected, outcome: { type: 'draw', loser: 'black' } }];
  for (const data of diverged) {
    const result = await confirmTerminalRoom(args(expected, async () => response(data)));
    assert.equal(result.diverged, true);
    assert.deepEqual(result.data, data);
  }
});

// Leituras inválidas ou de outro contexto permanecem inconclusivas.
test('não diverge para leitura nula, malformada ou de outra rodada/identidade: fica inconclusivo', async () => {
  const expected = room();
  const inconclusive = [null, [], {}, { ...expected, round: 2 },
    { ...expected, players: { ...expected.players, black: { uid: 'other', sessionId: 'other' } } },
    { ...expected, players: { ...expected.players, black: { ...expected.players.black, sessionId: 'changed' } } }];
  for (const data of inconclusive) {
    assert.equal(await confirmTerminalRoom(args(expected, async () => response(data))), null);
  }
});

// Propagação pode atrasar: uma primeira leitura válida mas ainda não terminal não é motivo pra divergir de cara.
test('tolera atraso de propagação: só diverge após esgotar as tentativas, não na primeira leitura não terminal', async () => {
  const expected = room();
  const stillOngoing = { ...expected, outcome: null };
  let call = 0;
  const result = await confirmTerminalRoom(args(expected, async () => { call++; return response(call === 1 ? stillOngoing : expected); }, { attempts: 2, delays: [1] }));
  assert.deepEqual(result, expected);
  assert.equal(call, 2);
});

test('restringe destino, namespace e identidade antes de usar credenciais', async () => {
  for (const invalid of ['https://example.invalid/', 'http://127.0.0.1:9000/?ns=other', 'http://127.0.0.1:9000/?ns=demo-chess-audit&ns=other', 'http://127.0.0.1:9000/path?ns=demo-chess-audit']) {
    assert.throws(() => terminalReadURL(invalid, 'ABC123'));
    assert.equal(await confirmTerminalRoom(args(room(), () => assert.fail('Destino não permitido'), { databaseURL: invalid })), null);
  }
  assert.throws(() => terminalReadURL(databaseURL, '../x'));
  assert.equal(await confirmTerminalRoom(args(room(), () => assert.fail('Identidade não pertence à sala'), { user: { uid: 'other' } })), null);
});

// Uma leitura concluída não precisa abortar o sinal, inclusive quando há observadores da resposta.
test('não aborta o sinal após concluir a leitura HTTP', async () => {
  const expected = room();
  for (const data of [expected, { ...expected, outcome: null }]) {
    let signal;
    let aborts = 0;
    const result = await confirmTerminalRoom(args(expected, async (_url, options) => {
      signal = options.signal;
      signal.addEventListener('abort', () => { aborts++; });
      return response(data);
    }));
    assert.ok(signal);
    assert.equal(signal.aborted, false);
    assert.equal(aborts, 0);
    assert.deepEqual(result, data === expected ? expected : { diverged: true, data });
  }
});

// O limite de tempo continua cancelando uma leitura do corpo ainda pendente.
test('aborta o sinal somente quando o prazo de leitura é excedido', async () => {
  let signal;
  let aborts = 0;
  const result = await confirmTerminalRoom(args(room(), async (_url, options) => {
    signal = options.signal;
    return { ok: true, status: 200, json: () => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborts++; reject(signal.reason); }, { once: true });
    }) };
  }, { timeoutMs: 50 }));
  assert.equal(result, null);
  assert.ok(signal?.aborted);
  assert.equal(aborts, 1);
});

test('timeout cobre token, cabeçalhos e corpo, sem aceitar respostas tardias', async () => {
  for (const fetchImpl of [() => new Promise(() => {}), async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) })]) {
    assert.equal(await confirmTerminalRoom(args(room(), fetchImpl, { timeoutMs: 20 })), null);
  }
  assert.equal(await confirmTerminalRoom(args(room(), () => assert.fail('Token não confirmado'), {
    timeoutMs: 20, user: { uid: user.uid, getIdToken: () => new Promise(() => {}) }
  })), null);
});

test('esgota tentativas em falhas e nunca confirma status HTTP ou JSON inválido', async () => {
  let calls = 0;
  const result = await confirmTerminalRoom(args(room(), async () => { calls++; throw new Error('erro-sintetico'); }, { attempts: 3 }));
  assert.equal(result, null);
  assert.equal(calls, 3);
  assert.equal(await confirmTerminalRoom(args(room(), async () => ({ ok: false, status: 403, json: async () => room() }))), null);
  assert.equal(await confirmTerminalRoom(args(room(), async () => ({ ok: true, status: 200, json: async () => { throw new Error('JSON inválido'); } }))), null);
});

test('descarta resposta HTTP correta após invalidação do contexto', async () => {
  let active = true;
  const pending = deferred();
  const result = confirmTerminalRoom(args(room(), async () => pending.promise, { isCurrent: () => active }));
  await tick(); active = false; pending.resolve(response(room()));
  assert.equal(await result, null);
});

function harness(confirm) {
  const applied = [], phases = [], diverged = [];
  let active = true;
  const gate = createTerminalRoomGate({ confirm, apply: value => applied.push(value), pending: phase => phases.push(phase),
    diverge: (localData, remoteData) => diverged.push({ localData, remoteData }), isCurrent: () => active });
  return { gate, applied, phases, diverged, close: () => { active = false; gate.cancel(); } };
}

test('gate não entrega terminal provisório, entrega somente o snapshot confirmado', async () => {
  const pending = deferred();
  const h = harness(() => pending.promise);
  const expected = room(), remote = { ...expected, rematchOffer: { from: 'white' } };
  h.gate.observe(expected);
  assert.deepEqual(h.applied, []); assert.equal(h.phases.at(-1), 'confirming');
  pending.resolve(remote); await tick();
  assert.deepEqual(h.applied, [remote]); assert.equal(h.phases.at(-1), 'idle');
});

test('gate agrupa entregas duplicadas durante confirmação e aplica somente o resultado confirmado', async () => {
  const pending = deferred(), expected = room();
  let calls = 0;
  const h = harness(async () => ++calls === 1 ? pending.promise : expected);
  h.gate.observe(expected); h.gate.observe(expected);
  assert.equal(calls, 1); assert.deepEqual(h.applied, []);
  pending.resolve(expected); await tick();
  assert.equal(calls, 2); assert.deepEqual(h.applied, [expected]);
  assert.deepEqual(h.diverged, []); assert.equal(h.phases.at(-1), 'idle');
});

// Um estado não-terminal da mesma rodada só atualiza o tabuleiro; não cancela a confirmação do candidato terminal pendente.
test('gate preserva a confirmação pendente mesmo com estado não-terminal da mesma rodada entre o candidato e a resposta', async () => {
  const pending = deferred(); const h = harness(() => pending.promise);
  const terminal = room(), ongoing = { ...terminal, outcome: null };
  h.gate.observe(terminal); h.gate.observe(ongoing);
  assert.deepEqual(h.applied, [ongoing]); assert.equal(h.phases.at(-1), 'confirming');
  pending.resolve(terminal); await tick();
  assert.deepEqual(h.applied, [ongoing, terminal]); assert.equal(h.phases.at(-1), 'idle');
});

// Mudança de rodada é um contexto legitimamente diferente: aí sim cancela o candidato pendente da rodada anterior.
test('gate cancela a confirmação pendente quando a rodada muda antes da resposta remota', async () => {
  const pending = deferred(); const h = harness(() => pending.promise);
  const forged = room(), newRound = { ...forged, round: 2, outcome: null, match: null };
  h.gate.observe(forged);
  assert.equal(h.phases.at(-1), 'confirming');
  h.gate.observe(newRound);
  assert.deepEqual(h.applied, [newRound]); assert.equal(h.phases.at(-1), 'idle');
  pending.resolve(forged); await tick();
  assert.deepEqual(h.applied, [newRound]);
});

// Atualizações não terminais da mesma rodada não descartam a confirmação pendente.
test('gate invalida por divergência confirmada via REST mesmo com estado não-terminal observado durante a confirmação', async () => {
  const forged = room();
  const ongoing = { ...forged, outcome: null };
  const pending = deferred();
  const h = harness(() => pending.promise);
  h.gate.observe(forged);
  h.gate.observe(ongoing);
  assert.deepEqual(h.applied, [ongoing]); assert.equal(h.phases.at(-1), 'confirming');
  pending.resolve({ diverged: true, data: ongoing }); await tick();
  assert.deepEqual(h.applied, [ongoing]);
  assert.equal(h.diverged.length, 1);
  assert.deepEqual(h.diverged[0].localData, forged);
  assert.deepEqual(h.diverged[0].remoteData, ongoing);
  assert.equal(h.phases.at(-1), 'idle');
});

test('gate permite retomar confirmação após esgotamento sem efeitos prematuros', async () => {
  let calls = 0; const h = harness(async expected => ++calls === 1 ? null : expected);
  const expected = room(); h.gate.observe(expected); await tick();
  assert.deepEqual(h.applied, []); assert.equal(h.phases.at(-1), 'unconfirmed');
  await h.gate.retry(); assert.deepEqual(h.applied, [expected]); assert.equal(calls, 2);
  await h.gate.retry(); assert.equal(calls, 2);
});

test('gate agrupa candidatos concorrentes e ignora resposta de rodada antiga', async () => {
  const first = deferred(); const second = deferred(); let calls = 0;
  const h = harness(() => ++calls === 1 ? first.promise : second.promise);
  const old = room(), latest = { ...old, round: 2, match: { ...old.match, round: 2 } };
  h.gate.observe(old); h.gate.observe(latest);
  assert.equal(calls, 1); first.resolve(old); await tick();
  assert.deepEqual(h.applied, []); assert.equal(calls, 2);
  second.resolve(latest); await tick(); assert.deepEqual(h.applied, [latest]);
});

test('gate invalida sem aplicar nada quando a confirmação sinaliza divergência', async () => {
  const expected = room();
  const remoteDiverged = { ...expected, outcome: { type: 'resign', loser: 'white' } };
  const h = harness(async () => ({ diverged: true, data: remoteDiverged }));
  h.gate.observe(expected); await tick();
  assert.deepEqual(h.applied, []);
  assert.equal(h.diverged.length, 1);
  assert.deepEqual(h.diverged[0].localData, expected);
  assert.deepEqual(h.diverged[0].remoteData, remoteDiverged);
  assert.equal(h.phases.at(-1), 'idle');
});

test('gate invalida quando o resultado real da mesma rodada chega antes da confirmação do eco forjado resolver', async () => {
  const forged = room();
  const real = { ...forged, outcome: { type: 'timeout', loser: 'white' } };
  const pending = deferred();
  const h = harness(() => pending.promise);
  h.gate.observe(forged);
  assert.equal(h.phases.at(-1), 'confirming');
  h.gate.observe(real);
  assert.deepEqual(h.applied, []);
  assert.equal(h.diverged.length, 1);
  assert.deepEqual(h.diverged[0].localData, forged);
  assert.deepEqual(h.diverged[0].remoteData, real);
  assert.equal(h.phases.at(-1), 'idle');
  pending.resolve(forged); await tick();
  assert.deepEqual(h.applied, []);
});

test('gate invalida mesmo quando um estado não-terminal é observado entre o eco forjado e o resultado real da mesma rodada', async () => {
  const forged = room();
  const ongoing = { ...forged, outcome: null };
  const real = { ...forged, outcome: { type: 'timeout', loser: 'white' } };
  const pending = deferred();
  const h = harness(() => pending.promise);
  h.gate.observe(forged);
  assert.equal(h.phases.at(-1), 'confirming');
  h.gate.observe(ongoing);
  assert.deepEqual(h.applied, [ongoing]);
  assert.equal(h.phases.at(-1), 'confirming');
  h.gate.observe(real);
  assert.deepEqual(h.applied, [ongoing]);
  assert.equal(h.diverged.length, 1);
  assert.deepEqual(h.diverged[0].localData, forged);
  assert.deepEqual(h.diverged[0].remoteData, real);
  assert.equal(h.phases.at(-1), 'idle');
  pending.resolve(forged); await tick();
  assert.deepEqual(h.applied, [ongoing]);
});

test('gate não reabre divergência para escrita legítima após o terminal da rodada já ter sido confirmado', async () => {
  const real = room();
  const afterLeave = { ...real, status: 'interrupted', outcome: { type: 'abandon', loser: 'black' }, departureKind: 'left', interruptedBy: 'black' };
  const h = harness(async expected => expected);
  h.gate.observe(real); await tick();
  assert.deepEqual(h.applied, [real]);
  assert.equal(h.diverged.length, 0);
  h.gate.observe(afterLeave); await tick();
  assert.equal(h.diverged.length, 0);
  assert.deepEqual(h.applied, [real, afterLeave]);
});

test('gate não entrega resultado incompatível nem resultado após saída da sala', async () => {
  const mismatch = harness(async () => ({ ...room(), outcome: { type: 'draw' } }));
  mismatch.gate.observe(room()); await tick();
  assert.deepEqual(mismatch.applied, []); assert.equal(mismatch.phases.at(-1), 'unconfirmed');
  const pending = deferred(); const h = harness(() => pending.promise);
  h.gate.observe(room()); h.close(); pending.resolve(room()); await tick();
  assert.deepEqual(h.applied, []);
});

test('estatísticas reais com armazenamento sintético não registram candidato e deduplicam confirmação', async () => {
  const { getGameStats, registerGameResult, isGameResultRegistered } = await import('../../src/script/systems/gameStats.js');
  const oldStorage = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  try {
    const wait = deferred();
    let attempts = 0;
    const gate = createTerminalRoomGate({ confirm: async expected => ++attempts === 1 ? wait.promise : expected,
      apply: data => { if (data.outcome) registerGameResult('pvp', data.outcome.loser === 'black' ? 'whiteWins' : 'blackWins', 'synthetic-game'); },
      pending: () => {}, isCurrent: () => true });
    const expected = room();
    gate.observe(expected);
    assert.equal(getGameStats().pvp.played, 0);
    assert.equal(isGameResultRegistered('synthetic-game'), false);
    wait.resolve(null); await tick();
    assert.equal(getGameStats().pvp.played, 0);
    await gate.retry();
    assert.equal(getGameStats().pvp.played, 1);
    assert.equal(isGameResultRegistered('synthetic-game'), true);
    gate.observe(expected); await tick();
    assert.equal(getGameStats().pvp.played, 1);
    assert.equal(getGameStats().pvp.whiteWins, 1);
    assert.equal(getGameStats().pvp.blackWins, 0);
  } finally { globalThis.localStorage = oldStorage; }
});

// O diálogo de saída explícita depende do resultado confirmado, não de uma denúncia local.
test('classifica a saída explícita confirmada do adversário sem alterar timeout, aborto ou rodada', async () => {
  const { confirmedVoluntaryDeparture } = await import('../../src/script/systems/onlineLobby.js');
  for (const own of ['white', 'black']) {
    const other = own === 'white' ? 'black' : 'white';
    const data = { ...room(), status: 'interrupted', departureKind: 'left', interruptedBy: other,
      terminal: true, rejoinable: false, outcome: { type: 'abandon', loser: other } };
    assert.equal(confirmedVoluntaryDeparture(data, own, 1), true);
    const abort = { ...data, match: { ...data.match, ply: 0 }, outcome: { type: 'abort', loser: other } };
    assert.equal(confirmedVoluntaryDeparture(abort, own, 1), true);
    assert.equal(confirmedVoluntaryDeparture({ ...abort, match: null }, own, 1), true);
    for (const otherState of [
      { ...data, outcome: null }, { ...data, status: 'ready' }, { ...data, terminal: false },
      { ...data, rejoinable: true }, { ...data, departureKind: 'disconnected' },
      { ...data, interruptedBy: own }, { ...data, outcome: { type: 'abandon', loser: own } },
      { ...data, outcome: { type: 'timeout', loser: other } },
      { ...data, outcome: { type: 'abort', loser: other } },
      { ...data, match: { ...data.match, ply: 0 } }, { ...data, match: { ...data.match, round: 0 } },
      { ...data, match: { ...data.match, state: { gameOver: true } } }
    ]) assert.equal(confirmedVoluntaryDeparture(otherState, own, 1), false);
    assert.equal(confirmedVoluntaryDeparture(data, own, 0), false);
    assert.equal(confirmedVoluntaryDeparture(data, own, null), false);
  }
});

test('entrega saída explícita somente após confirmação REST e preserva histórico da sala', async () => {
  const { confirmedVoluntaryDeparture } = await import('../../src/script/systems/onlineLobby.js');
  const data = { ...room(), status: 'interrupted', departureKind: 'left', interruptedBy: 'black',
    terminal: true, rejoinable: false, outcome: { type: 'abandon', loser: 'black' } };
  const wait = deferred();
  const applied = [];
  const gate = createTerminalRoomGate({ confirm: () => wait.promise, apply: state => applied.push(state),
    pending() {}, isCurrent: () => true });
  gate.observe(data);
  assert.deepEqual(applied, []);
  wait.resolve(data);
  await tick();
  assert.deepEqual(applied, [data]);
  assert.equal(confirmedVoluntaryDeparture(applied[0], 'white', 1), true);
  assert.equal(applied[0].match.ply, 2);
});

test('ações finais ocultam revanche no abandono explícito e mantêm retorno ao menu', async () => {
  const previousHowl = globalThis.Howl;
  globalThis.Howl = class { play() {} };
  let updateFinishedOnlineActionsUI;
  try { ({ updateFinishedOnlineActionsUI } = await import('../../src/script/ui/gameMenu.js')); }
  finally { globalThis.Howl = previousHowl; }
  const restartGameBtn = { classList: { toggle() {} } };
  const restartGameLabel = {}, restartGameIcon = {}, onlineReturnMenuBtn = {};
  const base = { gameMode: 'online', reviewingArchivedGame: false, restartGameBtn, restartGameLabel,
    restartGameIcon, onlineReturnMenuBtn };
  updateFinishedOnlineActionsUI({ ...base, allowOnlineRematch: false });
  assert.equal(restartGameBtn.hidden, true);
  assert.equal(onlineReturnMenuBtn.hidden, false);
  updateFinishedOnlineActionsUI(base);
  assert.equal(restartGameBtn.hidden, false);
  assert.equal(restartGameLabel.textContent, 'Revanche');
});

// A saída atualiza apenas a presença da sessão autenticada na transação.
test('saída voluntária registra presença e desconexão sem alterar o adversário ou a partida', async () => {
  const { buildVoluntaryDeparture } = await import('../../src/script/systems/onlineLobby.js');
  const timestamp = { '.sv': 'timestamp' };
  for (const side of ['white', 'black']) {
    const other = side === 'white' ? 'black' : 'white';
    for (const ply of [0, 2]) {
      const data = room();
      delete data.outcome;
      data.match.ply = ply;
      data.presence = { 'white-session': true, 'black-session': true };
      data.disconnectedAt = { [data.players[other].sessionId]: 123 };
      const before = structuredClone(data);
      const next = buildVoluntaryDeparture(data, data.players[side].uid, data.players[side].sessionId, timestamp);
      assert.deepEqual(data, before);
      assert.deepEqual(next.match, before.match);
      assert.equal(next.players[side].connected, false);
      assert.deepEqual(next.players[other], before.players[other]);
      assert.equal(next.presence[data.players[side].sessionId], false);
      assert.equal(next.presence[data.players[other].sessionId], true);
      assert.equal(next.disconnectedAt[data.players[side].sessionId], timestamp);
      assert.equal(next.disconnectedAt[data.players[other].sessionId], 123);
      assert.deepEqual(next.outcome, { type: ply ? 'abandon' : 'abort', loser: side });
      assert.equal(next.departureKind, 'left');
      assert.equal(next.terminal, true);
      assert.equal(next.rejoinable, false);
    }
  }
});

test('saída mantém resultados anteriores, prioridade do timeout e rejeita sessão obsoleta', async () => {
  const { buildVoluntaryDeparture } = await import('../../src/script/systems/onlineLobby.js');
  const data = room();
  const id = data.players.white.sessionId;
  const uid = data.players.white.uid;
  const at = Date.now();
  assert.equal(buildVoluntaryDeparture(data, uid, 'outra-sessao', at), undefined);
  assert.equal(buildVoluntaryDeparture(data, 'outro-uid', id, at), undefined);
  for (const outcome of [{ type: 'draw' }, { type: 'resign', loser: 'black' }, { type: 'timeout', loser: 'black' }]) {
    const next = buildVoluntaryDeparture({ ...data, outcome }, uid, id, at);
    assert.deepEqual(next.outcome, outcome);
    assert.equal(next.rejoinable, true);
    assert.equal(next.presence[id], false);
  }
  const expired = { ...data, outcome: null, match: { ...data.match, turn: 'black', turnStartedAt: at - 10000, budgetBlack: 1000 } };
  const result = buildVoluntaryDeparture(expired, uid, id, at);
  assert.deepEqual(result.outcome, { type: 'timeout', loser: 'black' });
  assert.equal(result.presence[id], false);
  const absent = buildVoluntaryDeparture({ ...expired, presence: { 'white-session': false, 'black-session': false } }, uid, id, at);
  assert.equal(absent.terminal, true);
  assert.equal(absent.rejoinable, false);
  assert.deepEqual(absent.outcome, result.outcome);
  assert.equal(absent.disconnectedAt[id], at);
});

test('saída de sala em espera conserva a remoção pelo criador e a baixa do visitante', async () => {
  const { buildVoluntaryDeparture } = await import('../../src/script/systems/onlineLobby.js');
  const data = { ...room(), status: 'waiting', creatorSide: 'white', match: null, outcome: null, presence: { 'white-session': true, 'black-session': true } };
  assert.equal(buildVoluntaryDeparture(data, 'white-user', 'white-session', 1234), null);
  const next = buildVoluntaryDeparture(data, 'black-user', 'black-session', 1234);
  assert.equal(next.status, 'waiting');
  assert.equal(next.players.black.connected, false);
  assert.equal(next.presence['white-session'], true);
  assert.equal(next.presence['black-session'], false);
  assert.equal(next.disconnectedAt['black-session'], 1234);
  assert.equal(next.outcome, null);
});
