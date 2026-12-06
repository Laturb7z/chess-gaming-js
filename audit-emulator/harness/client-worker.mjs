// Rev17-Audit — processo-cliente (uma instância por lado: brancas OU pretas).
//
// AVISO DE EXECUÇÃO (seção 8, 11 da autorização): este arquivo foi escrito para rodar contra o
// pacote npm 'firebase' real + o Firebase Emulator real, mas NÃO foi executado nesta sessão —
// nenhum dos dois está disponível aqui (sem acesso a registry.npmjs.org para 'npm install', ver
// README). É código funcional de primeira versão, verificado por leitura e por `node --check`
// (sintaticamente válido), não por execução integrada.
//
// Sequência de inicialização segura (exatamente a ordem da seção 3 da autorização):
//   1-2. valida AUDIT_EMULATOR (config.mjs, já feito por register-loader.mjs antes deste módulo
//        sequer começar a rodar — ver harness/README.md).
//   3. assertLoaderRegistered() — confere a marca setada por register-loader.mjs nesta mesma
//      thread principal (diferente do hook, que roda em thread separada — ver firebase-loader.mjs).
//   4. validateLocalOnly() — endereços/projeto fixos e locais.
//   5. probeTcp() contra o Database e o Auth Emulator ANTES de importar onlineLobby.js — se
//      qualquer um estiver indisponível, aborta aqui, sem jamais chegar a importar o SDK.
//   6-7. SOMENTE a importação de onlineLobby.js (que, por sua vez, importa o SDK via o prefixo do
//        CDN interceptado pelo loader) já embute os passos 6-7: getDatabase()/initializeAuth()
//        das shims conectam aos emuladores ANTES de devolver qualquer instância utilizável (ver
//        firebase-shim-{app,auth,database}.mjs).
//   8-9. setupOnlineLobby() é chamado só depois de 1-7 terem passado.
import { installNetworkBarrier } from './network-barrier.mjs';
import { probeTcp } from './probe-tcp.mjs';
import {
  assertAuditModeActive, assertLoaderRegistered, validateLocalOnly,
  AUDIT_DB_HOST, AUDIT_DB_PORT, AUDIT_AUTH_HOST, AUDIT_AUTH_PORT
} from './config.mjs';
import { createStubEnvironment } from './dom-stub.mjs';

const side = process.argv[2]; // 'white' | 'black' — determina só o papel no cenário, nunca é
                               // repassado ao Firebase como identidade: cada processo se autentica
                               // anonimamente, de forma independente, via o Auth Emulator.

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

// Passos 6-9 — a importação abaixo é o único lugar em que o SDK do Firebase é efetivamente
// carregado neste processo. Por passar pelo loader (register-loader.mjs, já registrado antes de
// este arquivo rodar — ver harness/README.md), 'onlineLobby.js' importa as shims locais em vez do
// CDN real, e as shims só devolvem instâncias já conectadas ao Emulator (ver
// firebase-shim-{app,auth,database}.mjs). Nenhuma modificação em onlineLobby.js foi necessária.
const { auditAuth } = await import('./firebase-shim-auth.mjs');
const {
  auditDatabase, get, ref, set, goOffline, goOnline,
  setOffsetInjection, clearOffsetInjection,
  armTransactionGate, releaseTransactionGate,
  armReadGate, releaseReadGate,
  shimEvents
} = await import('./firebase-shim-database.mjs');
const { setupOnlineLobby, copyPublicationDiagnostics } = await import('../../src/script/systems/onlineLobby.js');

// Rev17-Audit-Fix2 — orçamento/incremento tornados configuráveis via variáveis de ambiente
// (sempre com os mesmos padrões de antes: 300000ms/5000ms), exclusivamente para permitir que UM
// cenário específico (A3.2, expiração REAL do orçamento) use um orçamento curto o bastante para
// que a expiração aconteça de verdade dentro de um tempo de execução razoável, sem forçar nada:
// continua sendo o relógio real do processo e do Emulator que decide quando o prazo acaba. Nenhum
// outro cenário usa essas variáveis — o padrão (300000/5000) é idêntico ao da entrega anterior.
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

// Protocolo IPC com o coordenador. Mensagens suportadas:
//   {type:'create-room'}                              -> clica "create", devolve o código gerado
//   {type:'join-room', code}                           -> preenche o código e clica "join"
//   {type:'publish', state, round, origin, detail}     -> chama api.publishState(...) de verdade
//   {type:'reconcile', detail}                         -> chama api.reconcilePublication(...) de verdade
//   {type:'action', kind}                              -> chama api.onlineAction(kind) de verdade
//   {type:'set-offline'} / {type:'set-online'}         -> goOffline()/goOnline() reais via a
//                                                          instância de database capturada no onReady
//   {type:'set-offset-injection', ms} / {type:'clear-offset-injection'}
//                                                       -> A3.1: controla o valor sintético entregue
//                                                          ao listener real de '.info/serverTimeOffset'
//   {type:'arm-transaction-gate'} / {type:'release-transaction-gate'}
//                                                       -> B3: pausa/libera a passagem para o
//                                                          runTransaction() real no instante exato
//                                                          de entrada na operação
//   {type:'arm-read-gate'} / {type:'release-read-gate'}
//                                                       -> B4: pausa/libera a ENTREGA de um
//                                                          resultado já real de get(), sem alterar
//                                                          seu conteúdo
//   {type:'shim-events'}                               -> devolve o log de eventos da shim do
//                                                          Database (distinto do log de
//                                                          instrumentação de produção)
//   {type:'snapshot'}                                  -> devolve lastState/lastOutcome/log atuais
//   {type:'shutdown'}                                  -> clica "leave" se houver sala, encerra
process.on('message', async msg => {
  try {
    switch (msg?.type) {
      case 'create-room': {
        env.elements.nameInput.value = `auditoria-${side}`;
        env.elements.create.click();
        // create.addEventListener é assíncrono (await no corpo real); aguardamos o próximo tick
        // em que input.value for preenchido ou um prazo razoável, sem reimplementar a lógica.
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
      // Rev17-Audit-Fix2 — controles explícitos dos três mecanismos de observação/coordenação da
      // shim do Database (ver firebase-shim-database.mjs). Nenhum destes substitui ou falsifica
      // uma operação real do SDK: apenas controlam, de forma isolada ao processo-cliente, QUANDO
      // um valor sintético é entregue (serverTimeOffset) ou QUANDO a execução de uma chamada real
      // prossegue (runTransaction/get).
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
        let text;
        Object.defineProperty(globalThis, 'navigator', {configurable:true,value:{clipboard:{writeText:async value=>{text=value;}}}});
        await copyPublicationDiagnostics();
        send({type:'reply',id:msg.id,ok:!!text,events:JSON.parse(text)});
        break;
      }
      case 'snapshot': {
        send({ type: 'reply', id: msg.id, ok: true, lastState, lastOutcome, log: log.slice() });
        break;
      }
      case 'die-unexpectedly': {
        // Usado SOMENTE por testes de infraestrutura (equivalente de P09 com um cliente real em
        // vez do filho fictício de preflight.mjs) — nunca por um cenário dos Grupos A/B.
        process.exit(66);
        break;
      }
      case 'shutdown': {
        try { if (env.elements.leave) env.elements.leave.click(); } catch { /* sem sala ativa */ }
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
