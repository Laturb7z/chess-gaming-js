// Barreira parcial de rede; não substitui isolamento externo.

import http from 'node:http';
import https from 'node:https';
import { AUDIT_DB_HOST, AUDIT_AUTH_HOST } from './config.mjs';

const ALLOWED_HOSTS = new Set([AUDIT_DB_HOST, AUDIT_AUTH_HOST, 'localhost', '127.0.0.1', '::1', '[::1]']);

function hostFromArgs(args) {
  // Cobre os formatos HTTP de URL e opções utilizados pelo SDK.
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
      try { host = new URL(typeof input === 'string' ? input : input.url).hostname; } catch {} // deixa o fetch original reportar o erro de URL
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
        try { host = new URL(url).hostname; } catch {} // deixa o WebSocket original reportar o erro de URL
        if (host && !ALLOWED_HOSTS.has(host)) {
          throw new Error(`[audit:network-barrier] WebSocket bloqueado para host não local: ${host}`);
        }
        super(url, protocols);
      }
    };
  }

  globalThis.__AUDIT_NETWORK_BARRIER_INSTALLED__ = true;
}
