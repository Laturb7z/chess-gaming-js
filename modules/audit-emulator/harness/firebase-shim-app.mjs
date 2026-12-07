// Ignora a configuração recebida da produção e inicializa apenas com a configuração local validada.
import { initializeApp as realInitializeApp } from 'firebase/app';
export * from 'firebase/app';
import { LOCAL_FIREBASE_CONFIG, validateLocalOnly, assertAuditModeActive } from './config.mjs';

export function initializeApp(_ignoredProductionConfig) {
  assertAuditModeActive();
  validateLocalOnly();
  return realInitializeApp(LOCAL_FIREBASE_CONFIG);
}
