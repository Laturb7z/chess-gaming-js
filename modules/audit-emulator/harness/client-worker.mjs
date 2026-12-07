// Cliente isolado por cor: valida configuração, loader e TCP dos emuladores antes de importar o lobby real e inicializá-lo.
import { installNetworkBarrier } from './network-barrier.mjs';
import { probeTcp } from './probe-tcp.mjs';
import {
  assertAuditModeActive, assertLoaderRegistered, validateLocalOnly,
  AUDIT_DB_HOST, AUDIT_DB_PORT, AUDIT_AUTH_HOST, AUDIT_AUTH_PORT
} from './config.mjs';
import { createStubEnvironment } from './dom-stub.mjs';
import { createDiagnosticCollector } from '../diagnostics.mjs';

const side = process.argv[2]; // 'white' | 'black' — determina só o papel no cenário, nunca é
                               // repassado ao Firebase como identidade: cada processo se autentica anonimamente, de forma independente, via o Auth Emulator.

function send(msg) { if (process.send) process.send(msg); }
function fail(code, detail) { send({ type: 'fatal', code, detail: String(detail) }); process.exitCode = 1; process.exit(1); }

try {
  // Passos 1-4.
  assertAuditModeActive();
  assertLoaderRegistered();
  validateLocalOnly();
  installNetworkBarrier();

  // Passo 5 — nunca tenta importar o SDK sem antes confirmar que há algo real do outro lado.
  const [dbUp, authUp] = await Promise.all([
    probeTcp(AUDIT_DB_HOST, AUDIT_DB_PORT, 3000),
    probeTcp(AUDIT_AUTH_HOST, AUDIT_AUTH_PORT, 3000)
  ]);
  if (!dbUp) fail('P05', `Database Emulator indisponível em ${AUDIT_DB_HOST}:${AUDIT_DB_PORT}.`);
  if (!authUp) fail('P04', `Auth Emulator indisponível em ${AUDIT_AUTH_HOST}:${AUDIT_AUTH_PORT}.`);
} catch (error) {
  fail('preflight-startup', error);
}

// O lobby real é importado somente após o preflight; o loader redireciona o CDN para shims conectadas aos emuladores.
const { auditAuth } = await import('./firebase-shim-auth.mjs');
const {
  auditDatabase, get, ref, set, goOffline, goOnline,
  setOffsetInjection, clearOffsetInjection,
  armTransactionGate, releaseTransactionGate,
  armReadGate, releaseReadGate,
  shimEvents
} = await import('./firebase-shim-database.mjs');
const collector = createDiagnosticCollector();
const originalDebug = console.debug.bind(console);
console.debug = (...args) => { if (!collector.accept(args[0])) originalDebug(...args); };
const { setupOnlineLobby } = await import('../../../src/script/systems/onlineLobby.js');

// A3.2 usa orçamento curto configurável para expiração real; os padrões continuam 300000 ms e incremento de 5000 ms.
const initialTimeMs = Number(process.env.AUDIT_INITIAL_TIME_MS) || 300000;
const incrementTimeMs = Number(process.env.AUDIT_INCREMENT_TIME_MS ?? 5000);
const env = createStubEnvironment({ playerName: `auditoria-${side}`, initialTime: initialTimeMs, incrementTime: incrementTimeMs });
env.setColor('white');

let api = null;           // { publishState, reconcilePublication, onlineAction, ... } — ver onReady
let lastState = null;     // último payload recebido via onState
let lastOutcome = null;   // último payload recebido via onOutcome
const log = [];           // registro cronológico de tudo que os callbacks reais reportaram
const note = (event, data) => { const entry = { t: Date.now(), event, data }; log.push(entry); send({ type: 'event', entry }); };

setupOnlineLobby({
  onReady: payload => { api = payload; note('ready', { side: payload.side, round: payload.round, hasMatch: payload.hasMatch }); },
  onState: (state, ply) => { lastState = { state, ply }; note('state', { ply }); },
  onOutcome: (outcome, departureKind, ply) => { lastOutcome = { outcome, departureKind, ply }; note('outcome', { outcome, departureKind, ply }); },
  onLeave: () => note('leave', {}),
  onOpponentLeft: info => note('opponent-left', info),
  onOffer: offer => note('offer', offer),
  onRematch: offer => note('rematch', offer),
  onRound: round => note('round', { round }),
  onReconnectPrompt: info => note('reconnect-prompt', info),
  onReconnectWaiting: () => note('reconnect-waiting', {}),
  onReconnectFailed: () => note('reconnect-failed', {}),
  onReconnectDeclined: () => note('reconnect-declined', {})
});

// Protocolo IPC: criação/ingresso, publicação, reconciliação, ações, conectividade, offset, gates de transação/leitura, diagnósticos e encerramento.
process.on('message', async msg => {
  try {
    switch (msg?.type) {
      case 'create-room': {
        env.elements.nameInput.value = `auditoria-${side}`;
        env.elements.create.click();
        // create.addEventListener é assíncrono (await no corpo real); aguardamos o próximo tick em que input.value for preenchido ou um prazo razoável, sem reimplementar a lógica.
        const code = await waitFor(() => env.elements.roomCodeInput.value || null, 8000);
        send({ type: 'reply', id: msg.id, ok: Boolean(code), code });
        break;
      }
      case 'join-room': {
        env.elements.nameInput.value = `auditoria-${side}`;
        env.elements.roomCodeInput.value = msg.code;
        env.elements.join.click();
        const ready = await waitFor(() => (api ? true : null), 8000);
        send({ type: 'reply', id: msg.id, ok: Boolean(ready) });
        break;
      }
      case 'publish': {
        if (!api) throw new Error('publishState indisponível: onReady ainda não disparou.');
        const detail = {};
        const result = await api.publishState(msg.state, msg.round, () => msg.isCurrent !== false, msg.origin ?? 'auditoria', detail);
        send({ type: 'reply', id: msg.id, ok: true, result, detail });
        break;
      }
      case 'reconcile': {
        if (!api) throw new Error('reconcilePublication indisponível: onReady ainda não disparou.');
        const result = await api.reconcilePublication(msg.detail ?? null);
        send({ type: 'reply', id: msg.id, ok: true, result });
        break;
      }
      case 'action': {
        if (!api) throw new Error('onlineAction indisponível: onReady ainda não disparou.');
        const result = await api.onlineAction(msg.kind);
        send({ type: 'reply', id: msg.id, ok: true, result });
        break;
      }
      case 'set-offline':
      case 'set-online': {
        (msg.type === 'set-offline' ? goOffline : goOnline)(auditDatabase());
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      // Controles experimentais da shim alteram apenas offset ou momento da chamada/entrega real, nunca fabricam resultados.
      case 'set-offset-injection': {
        setOffsetInjection(msg.ms);
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'clear-offset-injection': {
        clearOffsetInjection();
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'arm-transaction-gate': {
        armTransactionGate();
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'release-transaction-gate': {
        releaseTransactionGate();
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'arm-read-gate': {
        armReadGate();
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'release-read-gate': {
        releaseReadGate();
        send({type:'reply', id:msg.id, ok:true});
        break;
      }
      case 'shim-events': {
        send({type:'reply', id:msg.id, ok:true, events: shimEvents()});
        break;
      }
      case 'wait-room': {
        const ready = await waitFor(() => api?.roomCode === msg.code && api?.side === side, 8000);
        send({type:'reply', id:msg.id, ok:!!ready, side:api?.side, roomCode:api?.roomCode, uid: auditAuth()?.currentUser?.uid});
        break;
      }
      case 'rules-negative-probe': {
        const target = ref(auditDatabase(), `rooms/${api.roomCode}/status`);
        const before = (await get(target)).val();
        let denied = false, errorCode = null;
        try { await set(target, 'audit-invalid-status'); }
        catch (error) { errorCode = String(error.code || error.message); denied = /permission[_ -]?denied/i.test(errorCode); if (!denied) throw error; }
        const after = (await get(target)).val();
        send({type:'reply',id:msg.id,ok:true,denied,errorCode,before,after,endpoint:target.toString()});
        break;
      }
      case 'read-room': {
        const room = (await get(ref(auditDatabase(), `rooms/${api.roomCode}`))).val();
        send({type:'reply', id:msg.id, ok:!!room, room});
        break;
      }
      case 'diagnostics': {
        send({type:'reply',id:msg.id,ok:true,events:collector.read()});
        break;
      }
      case 'snapshot': {
        send({ type: 'reply', id: msg.id, ok: true, lastState, lastOutcome, log: log.slice() });
        break;
      }
      case 'die-unexpectedly': {
        // Usado SOMENTE por testes de infraestrutura (equivalente de P09 com um cliente real em vez do filho fictício de preflight.mjs) — nunca por um cenário dos Grupos A/B.
        process.exit(66);
        break;
      }
      case 'shutdown': {
        try { if (env.elements.leave) env.elements.leave.click(); } catch {} // sem sala ativa
        send({ type: 'reply', id: msg.id, ok: true });
        setTimeout(() => process.exit(0), 200);
        break;
      }
      default:
        send({ type: 'reply', id: msg.id, ok: false, error: `Mensagem desconhecida: ${msg?.type}` });
    }
  } catch (error) {
    send({ type: 'reply', id: msg?.id, ok: false, error: String(error) });
  }
});

function waitFor(fn, timeoutMs) {
  return new Promise(resolve => {
    const start = Date.now();
    (function poll() {
      const v = fn();
      if (v) return resolve(v);
      if (Date.now() - start > timeoutMs) return resolve(null);
      setTimeout(poll, 50);
    })();
  });
}

send({ type: 'ready', id: side });
