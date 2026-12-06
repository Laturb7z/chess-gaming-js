// Rev17-Audit — shim de 'firebase/app' para os processos da auditoria.
//
// Substitui, nunca repassa, a configuração recebida de onlineLobby.js (que seria
// firebaseConfig.js, a identidade REAL do projeto de produção). Mesmo que, por qualquer motivo,
// um objeto de configuração de produção chegue até initializeApp(), ele é ignorado — só a
// configuração local fixa e validada de config.mjs é efetivamente usada. Isso é intencional:
// o requisito da auditoria (seção 4/5 da autorização) é que a configuração de produção NUNCA
// sirva de entrada real, nem mesmo como fallback silencioso.
import { initializeApp as realInitializeApp } from 'firebase/app';
export * from 'firebase/app';
import { LOCAL_FIREBASE_CONFIG, validateLocalOnly, assertAuditModeActive } from './config.mjs';

export function initializeApp(_ignoredProductionConfig) {
  assertAuditModeActive();
  validateLocalOnly();
  return realInitializeApp(LOCAL_FIREBASE_CONFIG);
}
