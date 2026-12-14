import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRoom, inspectRooms, roomsFromBackup, unknownFields, emulatorClient, removeSelected, inspectProduction, reviewLegacyRooms } from '../scripts/legacy-room-cleanup.mjs';

const now = 1_800_000_000_000;
const old = now - 10 * 86_400_000;
const white = 'a'.repeat(36);
const black = 'b'.repeat(36);
const waiting = () => ({ status: 'waiting', creatorSide: 'white', round: 0, createdAt: old,
  players: { white: { uid: 'w', sessionId: white } }, presence: { [white]: false }, disconnectedAt: { [white]: old } });
const terminal = () => ({ ...waiting(), status: 'interrupted', terminal: true, rejoinable: false, interruptedAt: old,
  players: { white: { uid: 'w', sessionId: white, connected: false }, black: { uid: 'b', sessionId: black, connected: false } },
  presence: { [white]: false, [black]: false }, disconnectedAt: { [white]: old, [black]: old }, outcome: { type: 'abandon', loser: 'white' } });
const classify = room => classifyRoom('ABC123', room, { now }).kind;

test('sala expirada em espera e encerrada sem reconexão são candidatas', () => {
  assert.equal(classify(waiting()), 'candidate');
  assert.equal(classify(terminal()), 'candidate');
});
test('preserva partida ativa, reconexão, revanche e presença positiva', () => {
  for (const change of [{ status: 'ready' }, { status: 'reconnecting' }, { rejoinable: true }, { reconnect: {} }, { rematchOffer: {} }, { drawOffer: {} }, { presence: { [white]: true } }]) {
    assert.equal(classify({ ...terminal(), ...change }), 'keep');
  }
});
test('preserva sala recente mesmo com criação antiga', () => {
  assert.equal(classify({ ...waiting(), disconnectedAt: { [white]: now - 1000 } }), 'keep');
  assert.equal(classify({ ...terminal(), interruptedAt: now - 1000 }), 'keep');
  assert.equal(classify({ ...terminal(), match: { updatedAt: now - 1000 } }), 'keep');
});
test('ausência de presença, datas ou sessão exige revisão', () => {
  for (const change of [{ presence: {} }, { disconnectedAt: {} }, { createdAt: undefined }, { createdAt: now + 1 }, { disconnectedAt: { [white]: old - 1 } }, { presence: { [white]: false, alien: false } }, { players: {} }, { round: 1 }]) {
    assert.equal(classify({ ...waiting(), ...change }), 'review');
  }
});
test('não remove encerramento ambíguo ou recuperável', () => {
  assert.equal(classify({ ...terminal(), outcome: null }), 'review');
  assert.equal(classify({ ...terminal(), terminal: false }), 'keep');
  assert.equal(classify({ ...terminal(), rejoinable: undefined }), 'keep');
  assert.equal(classify({ ...terminal(), players: { ...terminal().players, black: { uid: 'b', sessionId: black, connected: true } } }), 'keep');
});
test('detecta campos fechados em diferentes níveis das regras', () => {
  const fields = unknownFields({ unknown: true, timeControl: { extra: true }, match: { state: { extra: true }, extra: true } });
  assert.ok(fields.includes('unknown'));
  assert.ok(fields.includes('timeControl/extra'));
  assert.ok(fields.includes('match/extra'));
  assert.ok(fields.includes('match/state/extra'));
  assert.equal(classify({ ...waiting(), extra: true }), 'review');
});
test('lê somente rooms do backup e exige formato explícito', () => {
  const rooms = { ABC123: waiting() };
  assert.deepEqual(roomsFromBackup({ rooms, other: { untouched: true } }), rooms);
  assert.equal(inspectRooms(rooms, { now }).length, 1);
  assert.throws(() => roomsFromBackup(rooms));
  assert.equal(roomsFromBackup(rooms, true), rooms);
  assert.deepEqual(inspectRooms(null, { now }), []);
  assert.throws(() => inspectRooms([], { now }));
});
test('backup precede leitura e remoção com ETag', async () => {
  const calls = []; const value = waiting();
  const result = await removeSelected({ rooms: { ABC123: value }, ids: ['ABC123'], days: 7, now: () => now,
    backup: async saved => { calls.push('backup'); assert.deepEqual(saved.ABC123, value); },
    client: { read: async id => { calls.push('read'); assert.equal(id, 'ABC123'); return { value, etag: '"v1"' }; }, remove: async (id, tag) => { calls.push('remove'); assert.equal(tag, '"v1"'); return true; } } });
  assert.deepEqual(calls, ['backup', 'read', 'remove']); assert.equal(result[0].result, 'removida');
});
test('mudança de estado ou ETag ausente bloqueia remoção', async () => {
  for (const current of [{ value: { ...waiting(), round: 1 }, etag: 'v2' }, { value: waiting(), etag: null }, { value: null, etag: 'v3' }]) {
    const result = await removeSelected({ rooms: { ABC123: waiting() }, ids: ['ABC123'], days: 7, now: () => now, backup: async () => {}, client: { read: async () => current, remove: async () => assert.fail('remoção indevida') } });
    assert.match(result[0].result, /preservada/);
  }
});
test('backup com erro ou seleção inválida não grava', async () => {
  const client = { read: async () => assert.fail('leitura indevida'), remove: async () => assert.fail('remoção indevida') };
  const base = { rooms: { ABC123: waiting() }, days: 7, now: () => now, client };
  await assert.rejects(removeSelected({ ...base, ids: ['ABC123'], backup: async () => { throw new Error('disco'); } }), /disco/);
  for (const ids of [['ABC123', 'ABC123'], ['DEF456'], ['../BAD'], []]) await assert.rejects(removeSelected({ ...base, ids, backup: async () => assert.fail('backup indevido') }));
});
test('cliente HTTP restrito ao Emulator, revalidação e conflito 412', async () => {
  const calls = [];
  const client = emulatorClient(async (url, opts) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'http://127.0.0.1:9000'); assert.equal(parsed.searchParams.get('ns'), 'demo-chess-audit'); assert.equal(opts.redirect, 'error');
    calls.push([parsed.pathname, opts.method]);
    if (opts.method === 'DELETE') { assert.equal(opts.headers['if-match'], '"v1"'); return new Response(null, { status: 412 }); }
    assert.equal(opts.headers['X-Firebase-ETag'], 'true'); return new Response(JSON.stringify(waiting()), { headers: { etag: '"v1"' } });
  });
  const result = await removeSelected({ rooms: { ABC123: waiting() }, ids: ['ABC123'], days: 7, now: () => now, backup: async () => {}, client });
  assert.deepEqual(calls, [['/rooms/ABC123.json', 'GET'], ['/rooms/ABC123.json', 'DELETE']]);
  assert.match(result[0].result, /concorrente/);
  await assert.rejects(client.read('../BAD'));
  await assert.rejects(client.remove('ABC123', '*'));
});


test('presença positiva no registro do jogador impede candidatura', () => {
  const room = waiting();
  room.players.white.connected = true;
  assert.equal(classify(room), 'keep');
});

test('inspeção remota usa somente GET autenticado e retorna contagens sem dados pessoais', async () => {
  const report = await inspectProduction('synthetic-token', { now, fetchImpl: async (url, opts) => {
    assert.equal(url, 'https://chess-game-js-default-rtdb.firebaseio.com/rooms.json');
    assert.equal(opts.method, 'GET');
    assert.equal(opts.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(opts.redirect, 'error');
    return new Response(JSON.stringify({ ABC123: waiting(), DEF456: { ...waiting(), status: 'ready' }, GHI789: {} }));
  } });
  assert.deepEqual(report, { days: 7, total: 3, keep: 1, review: 1, candidate: 1, byReason: [
    { kind: 'candidate', reason: 'sala em espera expirada', count: 1 },
    { kind: 'keep', reason: 'partida ativa ou recuperável', count: 1 },
    { kind: 'review', reason: 'presença ou sessões sem comprovação', count: 1 }
  ] });
});

test('inspeção remota sem token ou prazo válido não consulta o banco', async () => {
  const fetchImpl = async () => assert.fail('requisição indevida');
  for (const token of [undefined, '', 'invalid token']) await assert.rejects(inspectProduction(token, { fetchImpl }), /Token/);
  await assert.rejects(inspectProduction('synthetic-token', { days: 0, fetchImpl }), /Prazo/);
});

test('erros remotos não expõem o corpo da resposta nem o token', async () => {
  for (const status of [401, 403, 429, 500]) await assert.rejects(inspectProduction('synthetic-token', { fetchImpl: async () => new Response('segredo', { status }) }), new RegExp(`HTTP ${status}\\)\\.$`));
  await assert.rejects(inspectProduction('synthetic-token', { fetchImpl: async () => { throw new Error('segredo'); } }), /Falha de comunicação/);
  await assert.rejects(inspectProduction('synthetic-token', { fetchImpl: async () => new Response('segredo') }), /Resposta inválida/);
});

test('produção não aceita flags de remoção, origem alternativa ou seleção', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = fileURLToPath(new URL('../scripts/legacy-room-cleanup.mjs', import.meta.url));
  for (const flag of ['--apply', '--emulator', '--rooms-only', '--ids=ABC123', '--save=backup.json', '--backup=backup.json']) {
    const child = spawnSync(process.execPath, [script, '--production', flag], { encoding: 'utf8', env: { ...process.env, ROOMS_ACCESS_TOKEN: '' } });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /Produção permite somente inspeção/);
  }
});


test('relatório remoto agrupa motivos sem expor identificadores ou campos recebidos', async () => {
  const room = { ...waiting(), extraSecret: 'private-data' };
  const rooms = { ABC123: room, DEF456: room, GHI789: { ...waiting(), status: 'ready' }, JKL012: waiting() };
  const report = await inspectProduction('synthetic-token', { now, fetchImpl: async () => new Response(JSON.stringify(rooms)) });
  assert.equal(report.total, 4);
  assert.equal(report.byReason.reduce((sum, entry) => sum + entry.count, 0), report.total);
  assert.deepEqual(report.byReason.filter(entry => entry.kind === 'review'), [
    { kind: 'review', reason: 'campos fora do schema atual', count: 2 }
  ]);
  for (const kind of ['keep', 'review', 'candidate']) {
    assert.equal(report.byReason.filter(entry => entry.kind === kind).reduce((sum, entry) => sum + entry.count, 0), report[kind]);
  }
  for (const secret of [...Object.keys(rooms), 'extraSecret', 'private-data', 'synthetic-token', white]) {
    assert.ok(!JSON.stringify(report).includes(secret));
  }
});

test('relatório remoto de coleção vazia não inventa motivos', async () => {
  const report = await inspectProduction('synthetic-token', { now, fetchImpl: async () => new Response('null') });
  assert.deepEqual(report, { days: 7, total: 0, keep: 0, review: 0, candidate: 0, byReason: [] });
});

const recoverableFinished = () => ({ ...terminal(), terminal: false, rejoinable: true,
  departureKind: 'left', interruptedBy: 'white', outcome: undefined,
  match: { round: 0, ply: 12, updatedAt: old, state: { gameOver: true, gameResult: '1-0' } } });

test('sala recuperável encerrada por saída explícita expira somente após o prazo', () => {
  const room = recoverableFinished();
  assert.equal(classifyRoom('ABC123', room, { now }).reason, 'sala recuperável encerrada e expirada');
  assert.equal(classifyRoom('ABC123', room, { now, days: 11 }).kind, 'keep');
  assert.equal(classifyRoom('ABC123', room, { now: old + 7 * 86_400_000 - 1 }).kind, 'keep');
  assert.equal(classifyRoom('ABC123', room, { now: old + 7 * 86_400_000 }).kind, 'candidate');
  const recent = now - 1000;
  for (const change of [{ disconnectedAt: { [white]: old, [black]: recent } }, { interruptedAt: recent },
    { match: { ...room.match, updatedAt: recent } }]) assert.equal(classify({ ...room, ...change }), 'keep');
});

test('preserva reconexão, ofertas, presença e saídas não comprovadas na sala recuperável', () => {
  const room = recoverableFinished();
  for (const change of [{ status: 'ready' }, { status: 'reconnecting' }, { reconnect: {} }, { rematchOffer: {} },
    { drawOffer: {} }, { departureKind: 'disconnected' }, { presence: { ...room.presence, [black]: true } },
    { players: { ...room.players, black: { ...room.players.black, connected: true } } },
    { disconnectedAt: { [white]: old } }, { interruptedAt: undefined }, { extra: true }]) {
    assert.notEqual(classify({ ...room, ...change }), 'candidate');
  }
});

test('sala recuperável exige partida e resultado coerentes na mesma rodada', () => {
  const room = recoverableFinished();
  for (const change of [{ match: undefined }, { match: { ...room.match, round: 1 } }, { match: { ...room.match, ply: 0 } },
    { match: { ...room.match, state: { gameOver: false } } }, { match: { ...room.match, state: { gameOver: true } } },
    { outcome: { type: 'resign', loser: 'white' } }, { outcome: { type: 'abandon', loser: 'black' } },
    { players: { ...room.players, black: { ...room.players.black, uid: room.players.white.uid } } }]) {
    assert.equal(classify({ ...room, ...change }), 'review');
  }
  for (const outcome of [{ type: 'draw' }, { type: 'resign', loser: 'black' }, { type: 'timeout', loser: 'black' }]) {
    assert.equal(classify({ ...room, outcome, match: { ...room.match, state: { gameOver: false } } }), 'candidate');
  }
});

test('reconexão posterior à seleção impede remoção de sala recuperável', async () => {
  const room = recoverableFinished();
  const result = await removeSelected({ rooms: { ABC123: room }, ids: ['ABC123'], days: 7, now: () => now,
    backup: async () => {}, client: { read: async () => ({ value: { ...room, status: 'reconnecting' }, etag: 'v2' }),
      remove: async () => assert.fail('remoção indevida') } });
  assert.match(result[0].result, /preservada/);
});


test('revisão local não altera a classificação de salas antigas com presença ou dados incompletos', () => {
  const active = { ...waiting(), status: 'ready' };
  const stale = { ...waiting(), presence: { [white]: true } };
  const incomplete = { ...waiting(), disconnectedAt: undefined };
  const rooms = { ABC123: active, DEF456: stale, GHI789: incomplete };
  const report = reviewLegacyRooms(rooms, rooms, { now });
  assert.deepEqual(report.map(item => [item.kind, item.age, item.comparison]), [
    ['keep', 'antiga', 'inalterada'], ['keep', 'antiga', 'inalterada'], ['review', 'antiga', 'inalterada']
  ]);
  assert.ok(!JSON.stringify(report).includes(white));
  assert.deepEqual(report.map(item => item.kind), inspectRooms(rooms, { now }).map(item => item.kind));
});

test('comparação distingue mudanças e registros ausentes sem inferir inatividade', () => {
  const rooms = { ABC123: waiting(), DEF456: { ...waiting(), createdAt: now - 1000, disconnectedAt: { [white]: now - 500 } }, GHI789: {} };
  const report = reviewLegacyRooms(rooms, { ABC123: { ...waiting(), round: 1 }, DEF456: rooms.DEF456 }, { now });
  assert.deepEqual(report.map(item => [item.age, item.comparison]), [['antiga', 'alterada'], ['recente', 'inalterada'], ['desconhecida', 'ausente no anterior']]);
  assert.equal(reviewLegacyRooms(rooms, null, { now })[0].comparison, 'sem comparação');
  assert.deepEqual(reviewLegacyRooms(null, null, { now }), []);
  assert.throws(() => reviewLegacyRooms(rooms, [], { now }));
});

test('datas incoerentes e identificadores inválidos não são tratados como evidência', () => {
  const report = reviewLegacyRooms({ ABC123: { ...waiting(), interruptedAt: now + 1 },
    'private-key': { ...waiting(), match: { updatedAt: old - 1 } } }, null, { now });
  assert.equal(report[0].age, 'desconhecida');
  assert.equal(report[1].age, 'desconhecida');
  assert.equal(report[1].id, '(identificador inválido)');
});

test('revisão de backups rejeita produção, Emulator e opções de exclusão', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = fileURLToPath(new URL('../scripts/legacy-room-cleanup.mjs', import.meta.url));
  for (const args of [['--legacy-review'], ...['--production', '--emulator', '--apply', '--ids=ABC123', '--save=backup.json'].map(flag => ['--legacy-review', '--backup=inexistente.json', flag])]) {
    const child = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /Revisão de salas antigas exige backup local e somente leitura/);
  }
  const child = spawnSync(process.execPath, [script, '--production', '--previous=backup.json'], { encoding: 'utf8' });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /Backup anterior exige --legacy-review/);
});
