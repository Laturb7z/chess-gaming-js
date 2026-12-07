// Conecta ao Auth Emulator antes de devolver a instância; persistência em memória por processo não equivale à persistência do navegador.
import { initializeAuth as realInitializeAuth, connectAuthEmulator, inMemoryPersistence } from 'firebase/auth';
export * from 'firebase/auth';
import { AUDIT_AUTH_HOST, AUDIT_AUTH_PORT, validateLocalOnly, assertAuditModeActive } from './config.mjs';

export const browserSessionPersistence = inMemoryPersistence;

let instance;
export const auditAuth = () => instance;
const alreadyConnected = new WeakSet();

export function initializeAuth(app, options = {}) {
  assertAuditModeActive();
  validateLocalOnly();
  const authentication = realInitializeAuth(app, { ...options, persistence: inMemoryPersistence });
  if (!alreadyConnected.has(authentication)) {
    connectAuthEmulator(authentication, `http://${AUDIT_AUTH_HOST}:${AUDIT_AUTH_PORT}`, { disableWarnings: true });
    alreadyConnected.add(authentication);
  }
  instance = authentication;
  return authentication;
}
