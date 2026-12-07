// Conecta ao Database Emulator antes de devolver a instância; offset sintético (A3.1), gate de entrada de transação (B3) e gate de entrega de leitura real (B4) são controles isolados, com eventos próprios e sem fabricar respostas.
import {
  getDatabase as realGetDatabase, connectDatabaseEmulator,
  ref as realRef, onValue as realOnValue,
  runTransaction as realRunTransaction,
  get as realGet
} from 'firebase/database';
export * from 'firebase/database';
import { AUDIT_DB_HOST, AUDIT_DB_PORT, validateLocalOnly, assertAuditModeActive } from './config.mjs';

let instance;
export const auditDatabase = () => instance;
const alreadyConnected = new WeakSet();

export function getDatabase(app) {
  assertAuditModeActive();
  validateLocalOnly();
  const database = realGetDatabase(app);
  if (!alreadyConnected.has(database)) {
    connectDatabaseEmulator(database, AUDIT_DB_HOST, AUDIT_DB_PORT);
    alreadyConnected.add(database);
  }
  instance = database;
  return database;
}

// --- Log próprio da shim (distinto do log de instrumentação de produção) ---------------------
const events = [];
function note(event, data) { events.push({ t: Date.now(), event, data }); }
export function shimEvents() { return events.slice(); }

// --- 1. Injeção de serverTimeOffset (A3.1) -----------------------------------------------------
const OFFSET_PATH = '.info/serverTimeOffset';
const offsetRefs = new WeakSet();
let offsetInjectionMs = null;
const offsetListeners = new Set();
function deliver(entry) {
  if (!entry.snapshot) return;
  const real = entry.snapshot.val();
  const value = offsetInjectionMs ?? real;
  note('offset-delivered', { real, value, injected: offsetInjectionMs !== null });
  entry.callback(offsetInjectionMs === null ? entry.snapshot : {val:()=>value, exists:()=>true});
}
export function setOffsetInjection(ms) {
  if (!Number.isFinite(ms)) throw new Error('Offset inválido');
  offsetInjectionMs = ms;
  for (const entry of offsetListeners) deliver(entry);
}
export function clearOffsetInjection() {
  offsetInjectionMs = null;
  for (const entry of offsetListeners) deliver(entry);
}
export function ref(db, path) {
  const r = realRef(db, path);
  if (path === OFFSET_PATH) offsetRefs.add(r);
  return r;
}
export function onValue(reference, callback, ...rest) {
  if (!offsetRefs.has(reference)) return realOnValue(reference, callback, ...rest);
  const entry = {callback, snapshot:null};
  offsetListeners.add(entry);
  const unsubscribe = realOnValue(reference, snapshot => {entry.snapshot=snapshot; deliver(entry);}, ...rest);
  return ()=>{offsetListeners.delete(entry); unsubscribe();};
}

// --- 2. Portão de entrada em runTransaction (B3) ------------------------------------------------
let transactionGate = null;

export function armTransactionGate() {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  transactionGate = { gate, release, armed: true };
  note('transaction-gate-armed', {});
  return transactionGate;
}
export function releaseTransactionGate() {
  if (transactionGate?.armed) {
    transactionGate.armed = false;
    note('transaction-gate-released-by-caller', {});
    transactionGate.release();
  }
}

export async function runTransaction(reference, updateFunction, options) {
  note('transaction-entry', { path: reference.toString() });
  if (transactionGate?.armed) {
    note('transaction-gate-wait', {});
    await transactionGate.gate;
    note('transaction-gate-passed', {});
  }
  note('transaction-sdk-start', {});
  try { return await realRunTransaction(reference, updateFunction, options); }
  finally { note('transaction-sdk-end', {}); }
}

// --- 3. Portão de entrega em get() (B4) ----------------------------------------------------------
let readGate = null;

export function armReadGate() {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  readGate = { gate, release, armed: true };
  note('read-gate-armed', {});
  return readGate;
}
export function releaseReadGate() {
  if (readGate?.armed) {
    readGate.armed = false;
    note('read-gate-released-by-caller', {});
    readGate.release();
  }
}

export async function get(reference) {
  const result = await realGet(reference); // conteúdo real, obtido de verdade; nunca alterado.
  note('get-resolved', { path: reference.toString() });
  if (readGate?.armed) {
    note('get-delivery-held', {});
    await readGate.gate;
    note('get-delivery-released', {});
  }
  return result;
}
