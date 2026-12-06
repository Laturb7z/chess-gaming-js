// Rev17-Audit — hooks de customização de módulos (resolve/load), registrados por
// register-loader.mjs via module.register(). Roda numa thread separada criada pelo próprio Node
// (por isso não compartilha globalThis com a thread principal — ver register-loader.mjs).
//
// Responsabilidade única: interceptar os ÚNICOS três especificadores que
// src/script/systems/onlineLobby.js importa dinamicamente do CDN do Firebase
// (SDK = 'https://www.gstatic.com/firebasejs/10.14.1/') e redirecioná-los para as shims locais
// deste diretório — nunca para o pacote npm diretamente, e nunca para a rede.
//
// onlineLobby.js (produção, inalterado) nunca é modificado. O que muda é só PARA ONDE a string
// 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js' resolve durante a execução da
// auditoria — e isso só acontece quando AUDIT_EMULATOR=1, verificado abaixo, dentro do próprio
// hook (independente da marca da thread principal, porque esta thread não a vê).
//
// P07 (autorização, seção 9): qualquer importação do CDN que NÃO seja um dos três arquivos
// conhecidos falha explicitamente, sem fallback de rede — nextResolve() nunca é chamado nesse
// caminho, então o Node nunca tenta de fato buscar a URL.

const SDK_PREFIX = 'https://www.gstatic.com/firebasejs/10.14.1/';

const SHIM_BY_FILE = {
  'firebase-app.js': 'firebase-shim-app.mjs',
  'firebase-auth.js': 'firebase-shim-auth.mjs',
  'firebase-database.js': 'firebase-shim-database.mjs'
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(SDK_PREFIX)) {
    if (process.env.AUDIT_EMULATOR !== '1') {
      // Mesma mensagem/código de config.mjs::assertAuditModeActive, repetida aqui porque este
      // processo (a thread de hooks) não importa config.mjs — evita qualquer acoplamento que
      // pudesse, por engano, reintroduzir um caminho de rede antes da checagem.
      throw new Error('[audit:P01] AUDIT_EMULATOR != "1" — importação do CDN do Firebase bloqueada pelo hook de resolução.');
    }
    const file = specifier.slice(SDK_PREFIX.length);
    const shim = SHIM_BY_FILE[file];
    if (!shim) {
      throw new Error(`[audit:P07] Importação do CDN do Firebase não reconhecida pela shim de auditoria: "${file}". Nenhuma tentativa de rede foi feita.`);
    }
    // Resolvido relativo a este próprio arquivo de hook — nunca via rede, nunca via node_modules
    // do pacote npm diretamente (isso é responsabilidade exclusiva das shims, não do hook).
    const shimUrl = new URL(shim, import.meta.url).href;
    return nextResolve(shimUrl, context);
  }
  if (/^https?:/i.test(specifier)) throw new Error("[audit:P07] Importação remota não autorizada");
  return nextResolve(specifier, context);
}
