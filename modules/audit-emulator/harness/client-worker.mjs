// Cliente por cor, com preflight antes do lobby real.
import { randomInt, randomUUID } from 'node:crypto';
import { installNetworkBarrier } from './network-barrier.mjs';
import { probeTcp } from './probe-tcp.mjs';
import {
  assertAuditModeActive, assertLoaderRegistered, validateLocalOnly,
  AUDIT_DB_HOST, AUDIT_DB_PORT, AUDIT_AUTH_HOST, AUDIT_AUTH_PORT
} from './config.mjs';
import { createStubEnvironment } from './dom-stub.mjs';
import { createDiagnosticCollector } from '../diagnostics.mjs';

const side = process.argv[2];

function send(msg) { if (process.send) process.send(msg); }
function fail(code, detail) { send({ type: 'fatal', code, detail: String(detail) }); process.exitCode = 1; process.exit(1); }

try {
  // Passos 1-4.
  assertAuditModeActive();
  assertLoaderRegistered();
  validateLocalOnly();
  installNetworkBarrier();

  // Confirma disponibilidade dos emuladores antes de importar o SDK.
  const [dbUp, authUp] = await Promise.all([
    probeTcp(AUDIT_DB_HOST, AUDIT_DB_PORT, 3000),
    probeTcp(AUDIT_AUTH_HOST, AUDIT_AUTH_PORT, 3000)
  ]);
  if (!dbUp) fail('P05', `Database Emulator indisponível em ${AUDIT_DB_HOST}:${AUDIT_DB_PORT}.`);
  if (!authUp) fail('P04', `Auth Emulator indisponível em ${AUDIT_AUTH_HOST}:${AUDIT_AUTH_PORT}.`);
} catch (error) {
  fail('preflight-startup', error);
}

// Importa o lobby real após redirecionar o CDN para shims locais.
const { auditAuth } = await import('./firebase-shim-auth.mjs');
const {
  auditDatabase, get, ref, set, update, goOffline, goOnline, runTransaction,
  setOffsetInjection, clearOffsetInjection,
  armTransactionGate, releaseTransactionGate,
  armReadGate, releaseReadGate,
  shimEvents
} = await import('./firebase-shim-database.mjs');
const collector = createDiagnosticCollector();
const originalDebug = console.debug.bind(console);
console.debug = (...args) => { if (!collector.accept(args[0])) originalDebug(...args); };
const { setupOnlineLobby } = await import('../../../src/script/systems/onlineLobby.js');

// A3.2: orçamento curto configurável para expiração real.
const initialTimeMs = Number(process.env.AUDIT_INITIAL_TIME_MS) || 300000;
const incrementTimeMs = Number(process.env.AUDIT_INCREMENT_TIME_MS ?? 5000);
const env = createStubEnvironment({ playerName: `auditoria-${side}`, initialTime: initialTimeMs, incrementTime: incrementTimeMs });
env.setColor('white');

let api = null;
let lastState = null;
let lastOutcome = null;
const log = [];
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

// IPC de sala, publicação, reconciliação e controles de auditoria.
process.on('message', async msg => {
  try {
    switch (msg?.type) {
      case 'create-room': {
        env.elements.nameInput.value = `auditoria-${side}`;
        env.elements.create.click();
        // Aguarda a criação assíncrona sem reimplementar o lobby.
        const code = await waitFor(() => env.elements.roomCodeInput.value || null, 8000);
        send({ type: 'reply', id: msg.id, ok: Boolean(code), code });
        break;
      }
      // ST-01: deriva o payload de uma criação legítima pelo lobby e testa
      // criação em chaves novas, autenticado normalmente, sem bypass.
      case 'probe-create-schema': {
        if (side !== 'white' || !/^[A-HJ-NP-Z2-9]{6}$/.test(msg.code)) throw new Error('Fixture de criação inválida');
        const db=auditDatabase(),uid=auditAuth()?.currentUser?.uid;
        const source=(await get(ref(db,`rooms/${msg.code}`))).val();
        if(!uid||source?.status!=='waiting'||source.creatorSide!=='white'||source.players?.white?.uid!==uid||source.players?.black||source.match)throw new Error('Fixture não é sala legítima de espera');
        const fixture={createdAt:source.createdAt,creatorSide:source.creatorSide,status:'waiting',round:source.round,variant:source.variant,chess960Position:source.chess960Position,timeControl:structuredClone(source.timeControl),players:{white:{uid,sessionId:randomUUID(),...(source.players.white.name?{name:source.players.white.name}:{})}}};
        const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const freshCode=()=>Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');
        const run=async polluted=>{
          const code=freshCode(),target=ref(db,`rooms/${code}`);
          if((await get(target)).exists())throw new Error('Colisão em código de fixture ST-01');
          const value=structuredClone(fixture);if(polluted)value.timeControl.auditInvalidField=true;
          let denied=false,errorCode=null,committed=false;
          try{
            // A mesma forma transacional da criação real, sem sobrescrever uma sala existente.
            try{const result=await runTransaction(target,current=>current===null?value:undefined,{applyLocally:false});committed=result.committed;}
            catch(error){errorCode=String(error.code||error.message);denied=/permission[_ -]?denied/i.test(errorCode);if(!denied)throw error;}
            const persisted=(await get(target)).val();
            return {denied,errorCode,committed,persisted,expected:value};
          }finally{if(committed)await set(target,null);}
        };
        const clean=await run(false),polluted=await run(true);
        send({type:'reply',id:msg.id,ok:true,clean,polluted});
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
      // Shims controlam offset ou entrega, sem fabricar resultados.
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
      // Generalização de 'rules-negative-probe' para a Fase 1 (fechamento de
      // schema): escreve diretamente num subcaminho da PRÓPRIA sala do
      // cliente (rooms/{api.roomCode}/<msg.path>) — como um atacante externo
      // faria por fora de publishState/onlineLobby.js — e relata se o
      // servidor rejeitou (permission_denied) ou aceitou. msg.mode: 'set'
      // sobrescreve o nó inteiro, 'update' aplica um merge raso (ex.: injetar
      // um único campo desconhecido sem tocar nos demais). Nunca mascara uma
      // rejeição por outro motivo: qualquer erro que não seja
      // permission_denied é relançado, exatamente como em
      // 'rules-negative-probe'.
      case 'raw-write': {
        if (!api) throw new Error('raw-write indisponível: onReady ainda não disparou (sem sala/roomCode).');
        // msg.path vazio/'' aponta para a raiz da própria sala (rooms/{roomCode}),
        // usado pelo Grupo C para reproduzir um update() multi-caminho ancorado
        // na raiz (ex.: {'timeControl/campo': valor}), e não apenas um update
        // de subcaminho — ver group-c.mjs (RC-05).
        const target = ref(auditDatabase(), msg.path ? `rooms/${api.roomCode}/${msg.path}` : `rooms/${api.roomCode}`);
        const before = (await get(target)).val();
        let denied = false, errorCode = null;
        try {
          if (msg.mode === 'update') await update(target, msg.value);
          else await set(target, msg.value);
        } catch (error) {
          errorCode = String(error.code || error.message);
          denied = /permission[_ -]?denied/i.test(errorCode);
          if (!denied) throw error;
        }
        const after = (await get(target)).val();
        send({ type: 'reply', id: msg.id, ok: true, denied, errorCode, before, after, endpoint: target.toString() });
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
        // Controle de infraestrutura com cliente real, fora dos grupos A/B.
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
