import assert from 'node:assert/strict';
import { createPublicationGate, samePublishedState } from '../../src/script/systems/onlinePublication.js';
const gate = createPublicationGate();
const a = gate.begin(1, 0);
assert.equal(gate.begin(1, 0), null);
let release;
const old = new Promise(resolve => { release = resolve; }).then(() => gate.finish(a, 2));
gate.reset();
const b = gate.begin(2, 1);
release();
assert.equal(await old, false);
assert.equal(gate.current(), b);
assert.equal(gate.owns(a, 2), false);
assert.equal(gate.owns(b, 2), true);
assert.equal(gate.finish(b, 2), true);
assert.equal(gate.current(), null);
assert.equal(samePublishedState({ a: [], b: null, c: [1, 2] }, { c: { 0: 1, 1: 2 } }), true);
assert.equal(samePublishedState({ clock: 10 }, { clock: 11 }), false);
assert.equal(samePublishedState({ result: '1-0' }, { result: '0-1' }), false);
assert.equal(samePublishedState({ termination: 'mate' }, { termination: 'tempo' }), false);
assert.equal(samePublishedState({ moves: [1, 2] }, { moves: [2, 1] }), false);
console.log('Gate de produção: 12 verificações aprovadas.');

const { runPublicationTransaction, confirmsPublishedState } = await import('../../src/script/systems/onlinePublication.js');
const simulate = (...values) => async update => {
  let next;
  for (const value of values) next = update(value);
  return { committed: next !== undefined };
};
const live = () => true;
assert.equal(await runPublicationTransaction(simulate(null), () => { throw Error('não deve executar'); }, live), 'uncertain');
assert.equal(await runPublicationTransaction(simulate({}), () => undefined, live), 'rejected');
assert.equal(await runPublicationTransaction(simulate({}), x => x, live), 'committed');
assert.equal(await runPublicationTransaction(simulate({}), x => x, () => false), 'obsolete');
assert.equal(await runPublicationTransaction(async update => { update({}); return { committed: false }; }, x => x, live), 'uncertain');
assert.equal(await runPublicationTransaction(simulate({}, null), x => x, live), 'uncertain');
assert.equal(await runPublicationTransaction(simulate({}, {}), x => x, live), 'committed');
let active = true;
assert.equal(await runPublicationTransaction(async update => { update({}); active = false; return { committed: true }; }, x => x, () => active), 'obsolete');
const state = { gameResult: '*', clock: 10 };
const room = { round: 2, match: { round: 2, ply: 1, state } };
assert.equal(confirmsPublishedState(room, 2, 1, state), true);
assert.equal(confirmsPublishedState(room, 3, 1, state), false);
assert.equal(confirmsPublishedState(room, 2, 2, state), false);
assert.equal(confirmsPublishedState(room, 2, 1, { ...state, clock: 9 }), false);
assert.equal(confirmsPublishedState(null, 2, 1, state), false);
console.log('Classificação e confirmação: 13 verificações aprovadas.');

// Distingue rejeição definitiva de falha de comunicação.
const throwing = error => async () => { throw error; };

// Rejeição definitiva por código ou mensagem resulta em rejected.
const permissionDeniedVariants = [
  { code: 'PERMISSION_DENIED' },
  { code: 'permission_denied' },
  { code: 'permission-denied' },
  { message: 'permission_denied' },
  { message: 'Error: permission_denied at rooms/ABCDEF' },
  { code: 'PERMISSION_DENIED', message: 'Client doesn\'t have permission to access the desired data.' }
];
for (const fields of permissionDeniedVariants) {
  const error = Object.assign(new Error(fields.message || ''), fields);
  const result = await runPublicationTransaction(throwing(error), () => { throw Error('não deve executar'); }, live);
  assert.equal(result, 'rejected', `permission_denied (${JSON.stringify(fields)}) deveria classificar como 'rejected', veio '${result}'`);
}

// Falha de comunicação mantém uncertain e exige reconciliação.
const communicationFailures = [
  new Error('network error'),
  Object.assign(new Error('transport closed'), { code: 'NETWORK_ERROR' }),
  Object.assign(new Error(''), { code: 'UNAVAILABLE' }),
  new TypeError('Failed to fetch')
];
for (const error of communicationFailures) {
  const result = await runPublicationTransaction(throwing(error), () => { throw Error('não deve executar'); }, live);
  assert.equal(result, 'uncertain', `falha de comunicação (${error.code || error.message}) deveria continuar 'uncertain', veio '${result}'`);
}

// Contexto obsoleto prevalece sobre qualquer erro.
assert.equal(
  await runPublicationTransaction(throwing(Object.assign(new Error(), { code: 'PERMISSION_DENIED' })), () => {}, () => false),
  'obsolete'
);

// Falhas no hook onError não alteram a classificação.
{
  const calls = [];
  const err = Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
  const result = await runPublicationTransaction(throwing(err), () => {}, live, (error, classification) => {
    calls.push({ error, classification });
  });
  assert.equal(result, 'rejected');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].classification, 'rejected');
  assert.equal(calls[0].error, err);
}
{
  const result = await runPublicationTransaction(
    throwing(new Error('network error')), () => {}, live,
    () => { throw Error('onError não deve afetar a classificação'); }
  );
  assert.equal(result, 'uncertain');
}

// Simula callbacks repetidos e rejeição local sem permission_denied.
assert.equal(
  await runPublicationTransaction(simulate({ attempt: 1 }, { attempt: 2 }, { attempt: 3 }), x => x.attempt === 3 ? x : undefined, live),
  'committed'
);
assert.equal(
  await runPublicationTransaction(simulate({ attempt: 1 }, { attempt: 2 }), () => undefined, live),
  'rejected'
);

console.log('Classificação permission_denied vs. falha de comunicação: ' +
  `${permissionDeniedVariants.length + communicationFailures.length + 6} verificações aprovadas.`);
