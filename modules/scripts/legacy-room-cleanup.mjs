// Inspeção de salas e limpeza seletiva restrita ao Firebase Emulator.
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const DAY = 86_400_000;
const DEFAULT_DAYS = 7;
const MAX_BATCH = 25;
const ROOM_ID = /^[A-Z0-9]{6}$/;
const EMULATOR = 'http://127.0.0.1:9000';
const NAMESPACE = 'demo-chess-audit';
const PRODUCTION_ROOMS = 'https://chess-game-js-default-rtdb.firebaseio.com/rooms.json';
const own = (obj, key) => Object.hasOwn(obj, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const present = value => value !== undefined && value !== null;
const timestamp = (value, now) => Number.isSafeInteger(value) && value > 0 && value <= now;
const rules = JSON.parse(await readFile(new URL('../../database.rules.json', import.meta.url), 'utf8'));
const roomSchema = rules.rules.rooms.$roomId;

// Identifica campos desconhecidos nos registros fechados pelas regras atuais.
export function unknownFields(value, schema = roomSchema, path = '') {
  if (!schema || value === null || typeof value !== 'object') return [];
  const wildcard = Object.keys(schema).find(key => key.startsWith('$') && key !== '$other');
  const closed = schema.$other?.['.validate'] === 'false';
  const result = [];
  for (const [key, child] of Object.entries(value)) {
    const next = path ? `${path}/${key}` : key;
    if (!key.startsWith('.') && !key.startsWith('$') && own(schema, key)) {
      result.push(...unknownFields(child, schema[key], next));
    } else if (wildcard) {
      result.push(...unknownFields(child, schema[wildcard], next));
    } else if (closed) result.push(next);
  }
  return result;
}

export function classifyRoom(id, room, { now = Date.now(), days = DEFAULT_DAYS } = {}) {
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new Error('Prazo inválido (1 a 3650 dias).');
  const result = (kind, reason, fields = []) => ({ id, kind, reason, fields });
  if (!ROOM_ID.test(id) || !record(room)) return result('review', 'identificador ou registro inválido');
  const fields = unknownFields(room);
  const recoverableExit = room.status === 'interrupted' && room.rejoinable === true &&
    room.terminal === false && room.departureKind === 'left';
  if (room.status === 'ready' || room.status === 'reconnecting' || (room.rejoinable === true && !recoverableExit) || present(room.reconnect)) {
    return result('keep', 'partida ativa ou recuperável', fields);
  }
  if (present(room.drawOffer) || present(room.rematchOffer)) return result('keep', 'oferta pendente', fields);
  if (!record(room.players) || !record(room.presence) || !record(room.disconnectedAt)) {
    return result('review', 'presença ou sessões sem comprovação', fields);
  }
  if (Object.values(room.presence).some(value => value === true) || Object.values(room.players).some(player => player?.connected === true)) return result('keep', 'presença ativa', fields);
  if (fields.length) return result('review', 'campos fora do schema atual', fields);
  const players = Object.entries(room.players);
  if (!players.length || players.length > 2 || players.some(([side, player]) =>
    !['white', 'black'].includes(side) || !record(player) || typeof player.uid !== 'string' || !player.uid ||
    typeof player.sessionId !== 'string' || player.sessionId.length !== 36)) {
    return result('review', 'participantes inválidos');
  }
  const sessions = new Set(players.map(([, player]) => player.sessionId));
  if (sessions.size !== players.length || Object.keys(room.presence).some(key => !sessions.has(key)) ||
      Object.keys(room.disconnectedAt).some(key => !sessions.has(key))) return result('review', 'sessões ambíguas');
  if (players.some(([, player]) => room.presence[player.sessionId] !== false || !timestamp(room.disconnectedAt[player.sessionId], now))) {
    return result('review', 'desconexão não comprovada');
  }
  const times = [room.createdAt, ...Object.values(room.disconnectedAt)];
  if (room.status === 'waiting') {
    if (players.length !== 1 || players[0][0] !== room.creatorSide || room.round !== 0 ||
        present(room.match) || present(room.outcome) || room.terminal === true || present(room.interruptedAt)) {
      return result('review', 'sala em espera fora do fluxo esperado');
    }
  } else if (recoverableExit) {
    if (players.length !== 2 || players.some(([, player]) => player.connected !== false)) {
      return result('keep', 'encerramento ou saída não comprovados');
    }
    const match = room.match;
    const outcome = room.outcome;
    const state = match?.state;
    if (!['white', 'black'].includes(room.interruptedBy) || room.players.white.uid === room.players.black.uid ||
        !Number.isSafeInteger(room.round) || room.round < 0 || !record(match) ||
        (match.round ?? 0) !== room.round || !Number.isSafeInteger(match.ply) || match.ply < 1) {
      return result('review', 'encerramento recuperável sem comprovação');
    }
    let outcomeResult = null;
    if (present(outcome)) {
      if (!record(outcome)) return result('review', 'resultado recuperável ausente ou inválido');
      if (outcome.type === 'draw' && Object.keys(outcome).length === 1) outcomeResult = '1/2-1/2';
      else if (['resign', 'timeout'].includes(outcome.type) && Object.keys(outcome).length === 2 && ['white', 'black'].includes(outcome.loser)) {
        outcomeResult = outcome.loser === 'white' ? '0-1' : '1-0';
      } else return result('review', 'resultado recuperável ausente ou inválido');
    }
    const stateResult = state?.gameOver === true ? state.gameResult : null;
    if ((state?.gameOver === true && !['1-0', '0-1', '1/2-1/2'].includes(stateResult)) ||
        (!outcomeResult && !stateResult) || (outcomeResult && stateResult && outcomeResult !== stateResult)) {
      return result('review', 'resultado recuperável ausente ou inválido');
    }
    // Usa a atividade mais recente, nunca apenas a criação da sala.
    times.push(room.interruptedAt, match.updatedAt);
    if (present(match.turnStartedAt) && match.turnStartedAt !== 0) times.push(match.turnStartedAt);
  } else if (['interrupted', 'reconnect-failed', 'reconnect-declined'].includes(room.status)) {
    if (room.terminal !== true || room.rejoinable !== false || players.length !== 2 ||
        players.some(([, player]) => player.connected !== false)) return result('keep', 'encerramento ou saída não comprovados');
    const outcome = room.outcome;
    const validOutcome = record(outcome) && (outcome.type === 'draw' ||
      (['resign', 'abort', 'abandon', 'timeout'].includes(outcome.type) && ['white', 'black'].includes(outcome.loser)));
    if (!validOutcome) return result('review', 'resultado terminal ausente ou inválido');
    times.push(room.interruptedAt);
    if (present(room.match)) {
      if (!record(room.match)) return result('review', 'partida inválida');
      times.push(room.match.updatedAt);
      if (present(room.match.turnStartedAt) && room.match.turnStartedAt !== 0) times.push(room.match.turnStartedAt);
    }
  } else return result('review', 'estado não reconhecido');
  if (times.some(value => !timestamp(value, now)) || times.slice(1).some(value => value < room.createdAt)) {
    return result('review', 'datas ausentes, incoerentes ou futuras');
  }
  if (now - Math.max(...times) < days * DAY) return result('keep', 'prazo de inatividade não atingido');
  return result('candidate', room.status === 'waiting' ? 'sala em espera expirada' : recoverableExit ? 'sala recuperável encerrada e expirada' : 'sala encerrada e inativa');
}

export function inspectRooms(rooms, options) {
  if (rooms === null) return [];
  if (!record(rooms)) throw new Error('A coleção rooms deve ser um objeto.');
  return Object.entries(rooms).map(([id, room]) => classifyRoom(id, room, options));
}

export function roomsFromBackup(data, roomsOnly = false) {
  if (roomsOnly) return data;
  if (!record(data) || !own(data, 'rooms')) throw new Error('Backup sem rooms/. Use --rooms-only apenas para exportação dessa coleção.');
  return data.rooms;
}

// Compara backups locais sem alterar a elegibilidade para remoção.
export function reviewLegacyRooms(rooms, previous = null, { now = Date.now(), days = DEFAULT_DAYS } = {}) {
  const report = inspectRooms(rooms, { now, days });
  if (previous !== null && !record(previous)) throw new Error('Backup anterior inválido.');
  return report.map(({ id, kind, reason }) => {
    const room = rooms[id];
    const times = [room?.createdAt, room?.interruptedAt, room?.match?.updatedAt,
      room?.match?.turnStartedAt === 0 ? undefined : room?.match?.turnStartedAt,
      ...Object.values(record(room?.disconnectedAt) ? room.disconnectedAt : {})].filter(present);
    const last = record(room) && timestamp(room.createdAt, now) &&
      times.every(value => timestamp(value, now) && value >= room.createdAt) ? Math.max(...times) : null;
    const age = last === null ? 'desconhecida' : now - last >= days * DAY ? 'antiga' : 'recente';
    const comparison = previous === null ? 'sem comparação' : !own(previous, id) ? 'ausente no anterior' :
      isDeepStrictEqual(room, previous[id]) ? 'inalterada' : 'alterada';
    return { id: ROOM_ID.test(id) ? id : '(identificador inválido)', kind, reason, age, comparison };
  });
}

// A inspeção remota não possui operações de escrita nem segue redirecionamentos.
export async function inspectProduction(token, { days = DEFAULT_DAYS, now = Date.now(), fetchImpl = fetch } = {}) {
  if (typeof token !== 'string' || !token.trim() || /\s/.test(token)) throw new Error('Token OAuth ausente ou inválido.');
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new Error('Prazo inválido (1 a 3650 dias).');
  let response;
  try {
    response = await fetchImpl(PRODUCTION_ROOMS, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  } catch { throw new Error('Falha de comunicação na inspeção remota.'); }
  if (!response.ok) throw new Error(`Inspeção remota rejeitada (HTTP ${response.status}).`);
  let report;
  try { report = inspectRooms(await response.json(), { now, days }); }
  catch { throw new Error('Resposta inválida na inspeção remota.'); }
  const counts = { keep: 0, review: 0, candidate: 0 };
  const reasons = new Map();
  for (const { kind, reason } of report) {
    counts[kind]++;
    const key = `${kind}:${reason}`;
    const entry = reasons.get(key) ?? { kind, reason, count: 0 };
    entry.count++;
    reasons.set(key, entry);
  }
  const byReason = [...reasons.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.reason.localeCompare(b.reason));
  return { days, total: report.length, ...counts, byReason };
}

// A URL e o namespace são fixos; não há caminho para escrita em produção.
export function emulatorClient(fetchImpl = fetch) {
  const request = async (id, method = 'GET', headers = {}) => {
    if (id !== null && !ROOM_ID.test(id)) throw new Error('Código de sala inválido.');
    const path = id === null ? '/rooms.json' : `/rooms/${id}.json`;
    const url = `${EMULATOR}${path}?ns=${NAMESPACE}&auth=owner`;
    return fetchImpl(url, { method, headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  };
  return {
    async list() {
      const response = await request(null);
      if (!response.ok) throw new Error(`Leitura do Emulator falhou (HTTP ${response.status}).`);
      return response.json();
    },
    async read(id) {
      const response = await request(id, 'GET', { 'X-Firebase-ETag': 'true' });
      if (!response.ok) throw new Error(`Leitura da sala falhou (HTTP ${response.status}).`);
      return { value: await response.json(), etag: response.headers.get('etag') };
    },
    async remove(id, etag) {
      if (!etag || etag === '*' || etag === 'null_etag') throw new Error('ETag inválida.');
      const response = await request(id, 'DELETE', { 'if-match': etag });
      if (response.status === 412) return false;
      if (!response.ok) throw new Error(`Remoção não confirmada (HTTP ${response.status}).`);
      return true;
    }
  };
}

export async function removeSelected({ client, rooms, ids, days, backup, now = Date.now }) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BATCH || new Set(ids).size !== ids.length) throw new Error('Selecione de 1 a 25 salas distintas.');
  const saved = Object.create(null);
  for (const id of ids) {
    if (!ROOM_ID.test(id) || !own(rooms, id) || classifyRoom(id, rooms[id], { now: now(), days }).kind !== 'candidate') throw new Error('A seleção contém uma sala não elegível.');
    saved[id] = rooms[id];
  }
  // Salva a seleção antes de qualquer exclusão.
  await backup(saved);
  const results = [];
  for (const id of ids) {
    const { value, etag } = await client.read(id);
    if (!isDeepStrictEqual(value, saved[id]) || classifyRoom(id, value, { now: now(), days }).kind !== 'candidate' || !etag) {
      results.push({ id, result: 'preservada: estado alterado ou sem ETag' });
      continue;
    }
    const removed = await client.remove(id, etag);
    results.push({ id, result: removed ? 'removida' : 'preservada: alteração concorrente' });
  }
  return results;
}

function parseArgs(args) {
  const flags = new Set();
  const values = new Map();
  for (const arg of args) {
    if (['--emulator', '--production', '--rooms-only', '--apply', '--legacy-review', '--help'].includes(arg)) {
      if (flags.has(arg)) throw new Error('Opção duplicada.');
      flags.add(arg);
    } else {
      const match = /^--(backup|days|ids|save|previous)=(.+)$/.exec(arg);
      if (!match || values.has(match[1])) throw new Error('Opção inválida ou duplicada. Use --help.');
      values.set(match[1], match[2]);
    }
  }
  return { flags, values };
}

async function main() {
  const { flags, values } = parseArgs(process.argv.slice(2));
  if (flags.has('--help')) {
    console.log('Inspeção: --backup=/caminho/backup.json [--rooms-only] [--days=7]\nRevisão local: --legacy-review --backup=/caminho/atual.json [--previous=/caminho/anterior.json] [--rooms-only] [--days=7]\nEmulator: --emulator [--days=7]\nInspeção remota somente leitura: --production [--days=7] (ROOMS_ACCESS_TOKEN)\nLimpeza local: --emulator --apply --ids=ABC123,DEF456 --save=/caminho/backup-selecao.json');
    return;
  }
  const local = flags.has('--emulator');
  const apply = flags.has('--apply');
  const source = values.get('backup');
  const days = Number(values.get('days') ?? DEFAULT_DAYS);
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new Error('Prazo inválido (1 a 3650 dias).');
  if (flags.has('--legacy-review')) {
    if (!source || local || apply || flags.has('--production') || values.has('ids') || values.has('save')) throw new Error('Revisão de salas antigas exige backup local e somente leitura.');
    const roomsOnly = flags.has('--rooms-only');
    const current = roomsFromBackup(JSON.parse(await readFile(source, 'utf8')), roomsOnly);
    const previousPath = values.get('previous');
    const previous = previousPath ? (roomsFromBackup(JSON.parse(await readFile(previousPath, 'utf8')), roomsOnly) ?? {}) : null;
    const report = reviewLegacyRooms(current, previous, { days });
    console.log('Revisão local de salas — idade da última data registrada e comparação de backups.');
    for (const item of report) console.log(`${item.id}: ${item.kind} | ${item.reason} | ${item.age} | ${item.comparison}`);
    const counts = new Map();
    for (const { kind, age, comparison } of report) {
      const key = `${kind} | ${age} | ${comparison}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts) console.log(`${key}: ${count}`);
    console.log(`Total: ${report.length}. Registros antigos ou inalterados não comprovam desconexão. Somente leitura.`);
    return;
  }
  if (values.has('previous')) throw new Error('Backup anterior exige --legacy-review.');
  if (flags.has('--production')) {
    if (local || source || apply || flags.has('--rooms-only') || values.has('ids') || values.has('save')) throw new Error('Produção permite somente inspeção.');
    const report = await inspectProduction(process.env.ROOMS_ACCESS_TOKEN, { days });
    console.log(`Inspeção remota — ${report.days} dias de inatividade.`);
    console.log(`Total: ${report.total} | Preservar: ${report.keep} | Revisar: ${report.review} | Candidatas: ${report.candidate}`);
    const labels = { keep: 'Preservar', review: 'Revisar', candidate: 'Candidatas' };
    for (const { kind, reason, count } of report.byReason) console.log(`${labels[kind]} — ${reason}: ${count}`);
    console.log('Somente leitura. Nenhuma alteração realizada.');
    return;
  }
  if (local === Boolean(source) || (local && flags.has('--rooms-only'))) throw new Error('Escolha --backup ou --emulator.');
  if (apply && (!local || !values.has('ids') || !values.has('save') || !process.stdin.isTTY || !process.stdout.isTTY)) throw new Error('Limpeza exige Emulator, seleção, backup e terminal interativo.');
  if (!apply && (values.has('ids') || values.has('save'))) throw new Error('Seleção e backup de remoção exigem --apply.');
  const client = local ? emulatorClient() : null;
  const rooms = local ? await client.list() : roomsFromBackup(JSON.parse(await readFile(source, 'utf8')), flags.has('--rooms-only'));
  const report = inspectRooms(rooms, { days });
  console.log(`Inspeção ${local ? 'do Emulator' : 'do backup local'} — inatividade mínima: ${days} dias.`);
  for (const item of report) console.log(`${item.id}: ${item.kind} — ${item.reason}${item.fields.length ? ` (${item.fields.join(', ')})` : ''}`);
  for (const kind of ['keep', 'review', 'candidate']) console.log(`${kind}: ${report.filter(item => item.kind === kind).length}`);
  if (!apply) { console.log('Somente leitura. Nenhuma alteração realizada.'); return; }
  const ids = values.get('ids').split(',');
  const candidates = new Set(report.filter(item => item.kind === 'candidate').map(item => item.id));
  if (!ids.length || ids.length > MAX_BATCH || new Set(ids).size !== ids.length || ids.some(id => !candidates.has(id))) throw new Error('Seleção inválida.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answer;
  try { answer = await rl.question(`Remover ${ids.join(', ')} apenas do Emulator? Digite LIMPAR EMULATOR: `); }
  finally { rl.close(); }
  if (answer !== 'LIMPAR EMULATOR') { console.log('Cancelado.'); return; }
  const results = await removeSelected({ client, rooms, ids, days, backup: saved => writeFile(values.get('save'), JSON.stringify({ rooms: saved }, null, 2), { flag: 'wx', mode: 0o600 }) });
  for (const item of results) console.log(`${item.id}: ${item.result}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
