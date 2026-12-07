// Registra os hooks de isolamento do Node antes do cliente; a marca local comprova registro na thread principal.

import { register } from 'node:module';

if (process.env.AUDIT_EMULATOR !== '1') {
  // Não lança aqui de propósito: um script comum (fora da auditoria) poderia importar este arquivo por engano sem querer ativar nada. Simplesmente não registra o hook nem a marca — o bloqueio efetivo acontece em config.mjs no primeiro uso real.
  console.error('[audit] AUDIT_EMULATOR != "1" — loader NÃO registrado (modo inerte).');
} else {
  register('./firebase-loader.mjs', import.meta.url);
  globalThis.__AUDIT_LOADER_REGISTERED__ = true;
  console.error('[audit] loader de isolamento do Firebase registrado (AUDIT_EMULATOR=1).');
}
