// Rev17-Audit — ponto de entrada do loader de isolamento.
//
// Uso: node --import ./harness/register-loader.mjs algum-script.mjs
//
// Usa module.register(), o mecanismo de hooks de customização de módulos oficialmente suportado
// (estável desde o Node 20.6/21 — ver seção 7 da autorização, "preferir --import com
// module.register(), quando compatível"). NÃO usa --experimental-loader.
//
// Este arquivo roda na thread principal. firebase-loader.mjs (os hooks resolve/load em si) roda
// numa thread/realm separada que o próprio Node cria para os hooks — por isso qualquer variável
// setada DENTRO de firebase-loader.mjs não é visível aqui. A marca que config.mjs::
// assertLoaderRegistered() verifica é setada AQUI, na thread principal, logo após o registro ter
// sucesso — nunca pelo hook.
//
// Falha fechada: se AUDIT_EMULATOR não estiver ativo, este arquivo nem chega a registrar o hook —
// a marca global nunca é setada, e qualquer tentativa posterior de importar os módulos de
// produção via o prefixo do CDN falha em config.mjs::assertLoaderRegistered() antes de tocar em
// qualquer coisa de rede.

import { register } from 'node:module';

if (process.env.AUDIT_EMULATOR !== '1') {
  // Não lança aqui de propósito: um script comum (fora da auditoria) poderia importar este
  // arquivo por engano sem querer ativar nada. Simplesmente não registra o hook nem a marca —
  // o bloqueio efetivo acontece em config.mjs no primeiro uso real.
  console.error('[audit] AUDIT_EMULATOR != "1" — loader NÃO registrado (modo inerte).');
} else {
  register('./firebase-loader.mjs', import.meta.url);
  globalThis.__AUDIT_LOADER_REGISTERED__ = true;
  console.error('[audit] loader de isolamento do Firebase registrado (AUDIT_EMULATOR=1).');
}
