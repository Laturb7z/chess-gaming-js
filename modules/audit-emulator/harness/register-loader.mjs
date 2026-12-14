// Registra hooks de isolamento antes do cliente.

import { register } from 'node:module';

if (process.env.AUDIT_EMULATOR !== '1') {
  // Sem modo de auditoria, não registra hooks; config valida no uso.
  console.error('[audit] AUDIT_EMULATOR != "1" — loader NÃO registrado (modo inerte).');
} else {
  register('./firebase-loader.mjs', import.meta.url);
  globalThis.__AUDIT_LOADER_REGISTERED__ = true;
  console.error('[audit] loader de isolamento do Firebase registrado (AUDIT_EMULATOR=1).');
}
