// Rev17-Audit — shim de 'firebase/database' para os processos da auditoria.
//
// getDatabase() é o único ponto, em onlineLobby.js, em que a instância do Realtime Database é
// criada (services(), linha 152 do arquivo de produção, inalterado). Esta shim garante que
// connectDatabaseEmulator() seja chamado ANTES de devolver essa instância — portanto antes de
// qualquer ref()/onValue()/runTransaction()/onDisconnect() que onlineLobby.js execute depois.
// Nenhuma operação de leitura, escrita, listener ou transação pode, portanto, alcançar o banco
// de produção: a instância devolvida já está amarrada ao Database Emulator antes de sair desta
// função. Todas as demais funções (ref, onValue, runTransaction, serverTimestamp, onDisconnect,
// goOffline, goOnline, get) são reexportadas sem alteração — são operações reais do SDK sobre a
// instância já isolada, exatamente como a autorização pede (seção 10: "não substituir por
// implementações simuladas... o SDK deverá executar operações transacionais reais contra o
// Emulator").
//
// Rev17-Audit-Fix2 — três pontos de OBSERVAÇÃO E COORDENAÇÃO adicionais, todos limitados à
// infraestrutura de auditoria, nunca às regras do Firebase, nunca ao conteúdo de uma transação ou
// leitura real, e nunca a publishState()/reconcilePublication() em si (autorização
// "Rev17-Audit — Complementação dos cenários A3/B3/B4"):
//
//   1. Injeção de serverTimeOffset (A3.1) — intercepta ESPECIFICAMENTE o listener que
//      onlineLobby.js registra em '.info/serverTimeOffset' (linhas ~153-163 do arquivo de
//      produção) e, somente enquanto setOffsetInjection(ms) estiver ativo, entrega ao callback
//      real de onlineLobby.js um valor sintético no lugar do valor reportado pelo Emulator. Isso
//      faz com que o cálculo real de margem/orçamento em publishState() (produção, inalterado)
//      trabalhe com uma estimativa de tempo de servidor deliberadamente divergente da realidade
//      do lado do cliente, enquanto o orçamento de fato armazenado no servidor permanece correto
//      e positivo — exatamente a "condição temporal sinteticamente induzida" pedida, sem alterar
//      regras, sem falsificar o resultado de nenhuma transação e sem substituir publishState().
//      Nenhum outro ref()/onValue() é afetado: só o path exato '.info/serverTimeOffset' é
//      interceptado (ver WeakSet `offsetRefs` abaixo).
//
//   2. Portão de entrada em runTransaction (B3) — sinaliza, de forma observável via
//      shimEvents(), o instante exato em que o código de produção (dentro de publishState())
//      invoca runTransaction() de verdade sobre a referência real. Quando armado
//      (armTransactionGate()), a shim aguarda um release explícito (releaseTransactionGate())
//      ANTES de repassar a chamada para o runTransaction() real do SDK — permitindo ao cenário
//      coordenar uma desconexão real (goOffline) exatamente nesse ponto, sem jamais substituir o
//      resultado da transação ou fabricar uma rejeição do SDK. Quando não armado, o
//      comportamento é idêntico ao runTransaction() real, sem qualquer atraso.
//
//   3. Portão de entrega em get() (B4) — obtém o resultado REAL de uma leitura contra o Emulator
//      (o conteúdo nunca é alterado) e, quando armado (armReadGate()), retém apenas a ENTREGA
//      desse resultado já obtido até um release explícito (releaseReadGate()) — permitindo
//      induzir uma mudança de conectividade real entre a conclusão da leitura no servidor e o
//      momento em que o código de produção (reconcilePublication()) efetivamente recebe o valor,
//      sem jamais falsificar o conteúdo devolvido pelo Emulator.
//
// Todos os eventos destes três mecanismos são registrados em um log próprio da shim
// (shimEvents()), distinto do log de instrumentação de produção (copyPublicationDiagnostics()),
// para que os cenários possam comprovar — e não apenas presumir — que o ponto de observação
// pretendido foi de fato alcançado.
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
