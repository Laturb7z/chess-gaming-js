// Rev17-Audit — barreira de rede best-effort para os processos-cliente da auditoria.
//
// LEITURA OBRIGATÓRIA ANTES DE CONFIAR NESTA PROTEÇÃO (seção 5 da autorização): isto NÃO é uma
// prova de isolamento de rede completo. É uma camada DEFENSIVA ADICIONAL, depois da shim do
// Firebase (que já é o mecanismo primário: nenhuma operação real acontece sem passar por
// connectDatabaseEmulator/connectAuthEmulator). Esta barreira existe para que, SE algum caminho
// de código tentar abrir uma conexão fora da shim (um bug na própria shim, uma dependência
// transitiva, um módulo que a auditoria ainda não previu), o processo trave em vez de
// silenciosamente conversar com um host externo.
//
// Cobertura real, por transporte:
//   - globalThis.fetch (undici global, usado por fetch() direto): INTERCEPTADO.
//   - node:http / node:https (http.request/get, https.request/get): INTERCEPTADO.
//   - WebSocket global (Node 22 expõe um WebSocket nativo baseado em undici): INTERCEPTADO
//     quando presente.
//   - node:net (net.Socket/net.connect) usado DIRETAMENTE por alguma dependência, sem passar por
//     http/https/undici: NÃO interceptado por este módulo. O SDK modular do Firebase, até onde
//     verificamos lendo o código-fonte servido pelo CDN nesta auditoria, usa fetch/WebSocket para
//     tudo (REST + long-polling/websocket do RTDB) — mas isso é uma leitura de código, não uma
//     garantia formal de todas as versões/caminhos internos do pacote npm 'firebase'. Por isso
//     esta limitação é documentada aqui e no README, e não apresentada como cobertura completa.
//   - undici "dispatcher" interno usado por fetch(): interceptado indiretamente porque
//     sobrescrevemos o próprio globalThis.fetch antes de qualquer outro módulo ter a chance de
//     capturar uma referência a ele — mas um módulo que importasse 'undici' diretamente e usasse
//     seu próprio dispatcher sem passar por fetch() escaparia desta barreira.
//
// Em caso de dúvida sobre cobertura em um Termux específico, a defesa primária (a shim, que
// nunca entrega uma instância de app/auth/database sem já ter chamado connect*Emulator) continua
// valendo independentemente desta barreira.

import http from 'node:http';
import https from 'node:https';
import { AUDIT_DB_HOST, AUDIT_AUTH_HOST } from './config.mjs';

const ALLOWED_HOSTS = new Set([AUDIT_DB_HOST, AUDIT_AUTH_HOST, 'localhost', '127.0.0.1', '::1', '[::1]']);

function hostFromArgs(args) {
  // http.request/get aceitam (url), (url, options), (options), (options, callback) etc. —
  // cobrimos as formas realmente usadas pelo SDK do Firebase (URL/string e objeto de opções).
  const first = args[0];
  if (typeof first === 'string') { try { return new URL(first).hostname; } catch { return null; } }
  if (first instanceof URL) return first.hostname;
  if (first && typeof first === 'object') return first.hostname || first.host || null;
  return null;
}

function guardHttpModule(mod, label) {
  for (const method of ['request', 'get']) {
    const original = mod[method].bind(mod);
    mod[method] = (...args) => {
      const host = hostFromArgs(args);
      if (host && !ALLOWED_HOSTS.has(host)) {
        throw new Error(`[audit:network-barrier] Conexão ${label}.${method}() bloqueada para host não local: ${host}`);
      }
      return original(...args);
    };
  }
}

export function installNetworkBarrier() {
  guardHttpModule(http, 'http');
  guardHttpModule(https, 'https');

  if (typeof globalThis.fetch === 'function') {
    const originalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (input, init) => {
      let host = null;
      try { host = new URL(typeof input === 'string' ? input : input.url).hostname; } catch { /* deixa o fetch original reportar o erro de URL */ }
      if (host && !ALLOWED_HOSTS.has(host)) {
        throw new Error(`[audit:network-barrier] fetch() bloqueado para host não local: ${host}`);
      }
      return originalFetch(input, init);
    };
  }

  if (typeof globalThis.WebSocket === 'function') {
    const OriginalWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = class GuardedWebSocket extends OriginalWebSocket {
      constructor(url, protocols) {
        let host = null;
        try { host = new URL(url).hostname; } catch { /* deixa o WebSocket original reportar o erro de URL */ }
        if (host && !ALLOWED_HOSTS.has(host)) {
          throw new Error(`[audit:network-barrier] WebSocket bloqueado para host não local: ${host}`);
        }
        super(url, protocols);
      }
    };
  }

  globalThis.__AUDIT_NETWORK_BARRIER_INSTALLED__ = true;
}
