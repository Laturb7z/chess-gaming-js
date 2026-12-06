// Rev17-Audit — shim de 'firebase/auth' para os processos da auditoria.
//
// Garante, na própria função que onlineLobby.js chama para criar o objeto de autenticação, que
// connectAuthEmulator() já foi executado ANTES de devolver esse objeto — portanto antes de
// qualquer authStateReady()/signInAnonymously() que onlineLobby.js execute em seguida (ver
// services(), linhas 142-150 do arquivo de produção, inalterado). Nenhuma chamada de
// autenticação pode, portanto, alcançar produção: o objeto devolvido já está amarrado ao
// Authentication Emulator antes de sair desta função.
//
// Adaptação de ambiente documentada (seção 6 da autorização): browserSessionPersistence depende
// de window.sessionStorage com semântica de aba de navegador, que não existe em Node. Cada
// processo-cliente da auditoria já É o equivalente a uma aba isolada (isolamento por processo),
// então persistência entre abas não precisa ser reproduzida aqui — usamos inMemoryPersistence.
// Isto NÃO deve ser interpretado como prova de que a persistência em navegador real se comporta
// de forma equivalente; é uma diferença de ambiente, não uma validação dela.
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
