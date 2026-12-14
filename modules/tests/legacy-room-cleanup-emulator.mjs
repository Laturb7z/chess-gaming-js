// Integração exclusiva com um Emulator descartável e vazio.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emulatorClient, inspectRooms, removeSelected } from '../scripts/legacy-room-cleanup.mjs';

assert.equal(process.env.FIREBASE_DATABASE_EMULATOR_HOST, '127.0.0.1:9000');
const client = emulatorClient();
assert.equal(await client.list(), null, 'O Emulator deve estar vazio.');
const now = Date.now();
const old = now - 10 * 86_400_000;
const session = 'a'.repeat(36);
const candidate = { status: 'waiting', creatorSide: 'white', round: 0, createdAt: old,
  players: { white: { uid: 'test', sessionId: session, connected: false } }, presence: { [session]: false }, disconnectedAt: { [session]: old } };
const active = { ...candidate, presence: { [session]: true } };
async function seed(id, room) {
  assert.match(id, /^[A-Z0-9]{6}$/);
  const response = await fetch(`http://127.0.0.1:9000/rooms/${id}.json?ns=demo-chess-audit&auth=owner`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(room), redirect: 'error', signal: AbortSignal.timeout(15_000)
  });
  assert.equal(response.ok, true, `Falha na fixture local: HTTP ${response.status}`);
}
const dir = await mkdtemp(join(tmpdir(), 'rooms-emulator-'));
try {
  await seed('AUD001', candidate);
  await seed('AUD002', active);
  await seed('AUD003', candidate);
  const rooms = await client.list();
  assert.deepEqual(inspectRooms(rooms, { now }).map(({ id, kind }) => [id, kind]).sort(), [['AUD001', 'candidate'], ['AUD002', 'keep'], ['AUD003', 'candidate']]);
  const path = join(dir, 'backup.json');
  const results = await removeSelected({ client, rooms, ids: ['AUD001'], days: 7, now: () => now,
    backup: saved => writeFile(path, JSON.stringify({ rooms: saved }), { flag: 'wx', mode: 0o600 }) });
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { rooms: { AUD001: candidate } });
  assert.equal(results[0].result, 'removida');
  assert.equal((await client.read('AUD001')).value, null);
  assert.deepEqual((await client.read('AUD002')).value, active);
  const stale = await client.read('AUD003');
  await seed('AUD003', active);
  assert.equal(await client.remove('AUD003', stale.etag), false);
  assert.deepEqual((await client.read('AUD003')).value, active);
  console.log('PASS: classificação, backup, exclusão condicional e preservação após alteração concorrente.');
} finally { await rm(dir, { recursive: true, force: true }); }
