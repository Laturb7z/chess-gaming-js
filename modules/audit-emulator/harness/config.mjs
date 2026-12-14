// Configuração local exclusiva, sem fallback de produção.

export const AUDIT_PROJECT_ID = 'demo-chess-audit';

// Valida projectId e namespace separadamente.
export const AUDIT_DB_NAMESPACE = 'demo-chess-audit';

export const AUDIT_DB_HOST = '127.0.0.1';
export const AUDIT_DB_PORT = 9000;

export const AUDIT_AUTH_HOST = '127.0.0.1';
export const AUDIT_AUTH_PORT = 9099;

// Credenciais fictícias exclusivas do Auth Emulator.
export const LOCAL_FIREBASE_CONFIG = Object.freeze({
  apiKey: 'audit-local-fake-key',
  authDomain: `${AUDIT_PROJECT_ID}.firebaseapp.com`,
  databaseURL: `http://${AUDIT_DB_HOST}:${AUDIT_DB_PORT}/?ns=${AUDIT_DB_NAMESPACE}`,
  projectId: AUDIT_PROJECT_ID,
  appId: '1:0:web:audit0000000000000000'
});

// Aceita somente loopback IPv4/IPv6 e localhost, sem confiar em DNS de outros hosts.
const LOCAL_HOST_PATTERN = /^(127\.0\.0\.1|localhost|\[?::1\]?)$/i;

export class AuditSafetyError extends Error {
  constructor(code, message) {
    super(`[audit:${code}] ${message}`);
    this.code = code;
  }
}

// Recusa configurações diferentes das esperadas.
export function assertAuditModeActive() {
  if (process.env.AUDIT_EMULATOR !== '1') {
    throw new AuditSafetyError('P01', 'AUDIT_EMULATOR não está definido como "1". Abortando antes de qualquer importação de produção.');
  }
}

export function assertLoaderRegistered() {
  if (globalThis.__AUDIT_LOADER_REGISTERED__ !== true) {
    throw new AuditSafetyError('P02', 'O loader de interceptação do Firebase (register-loader.mjs) não foi registrado neste processo. Abortando antes de importar qualquer módulo de produção.');
  }
}

export function assertLocalHost(host, label) {
  if (typeof host !== 'string' || !LOCAL_HOST_PATTERN.test(host)) {
    throw new AuditSafetyError('P03', `Endereço não local rejeitado para ${label}: ${JSON.stringify(host)}. Somente 127.0.0.1/localhost/::1 são aceitos.`);
  }
}

export function assertLocalPort(port, label) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) {
    throw new AuditSafetyError('P03', `Porta inválida para ${label}: ${JSON.stringify(port)}.`);
  }
}

// Valida a configuração efetiva antes de iniciar o SDK.
export function validateLocalOnly() {
  assertLocalHost(AUDIT_DB_HOST, 'Database Emulator host');
  assertLocalPort(AUDIT_DB_PORT, 'Database Emulator port');
  assertLocalHost(AUDIT_AUTH_HOST, 'Auth Emulator host');
  assertLocalPort(AUDIT_AUTH_PORT, 'Auth Emulator port');
  if (LOCAL_FIREBASE_CONFIG.projectId !== AUDIT_PROJECT_ID || !LOCAL_FIREBASE_CONFIG.projectId.startsWith('demo-')) {
    throw new AuditSafetyError('P06', `projectId divergente ou sem prefixo demo-: ${LOCAL_FIREBASE_CONFIG.projectId}`);
  }
  if (!LOCAL_FIREBASE_CONFIG.databaseURL.startsWith(`http://${AUDIT_DB_HOST}:${AUDIT_DB_PORT}/`)) {
    throw new AuditSafetyError('P06', `databaseURL local não corresponde ao host/porta esperados: ${LOCAL_FIREBASE_CONFIG.databaseURL}`);
  }
}
