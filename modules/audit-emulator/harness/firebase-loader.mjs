// Loader em thread separada: exige AUDIT_EMULATOR=1, redireciona apenas os três módulos Firebase permitidos para shims locais e recusa outros imports do CDN.

const SDK_PREFIX = 'https://www.gstatic.com/firebasejs/10.14.1/';

const SHIM_BY_FILE = {
  'firebase-app.js': 'firebase-shim-app.mjs',
  'firebase-auth.js': 'firebase-shim-auth.mjs',
  'firebase-database.js': 'firebase-shim-database.mjs'
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(SDK_PREFIX)) {
    if (process.env.AUDIT_EMULATOR !== '1') {
      // Mesma mensagem/código de config.mjs::assertAuditModeActive, repetida aqui porque este processo (a thread de hooks) não importa config.mjs — evita qualquer acoplamento que pudesse, por engano, reintroduzir um caminho de rede antes da checagem.
      throw new Error('[audit:P01] AUDIT_EMULATOR != "1" — importação do CDN do Firebase bloqueada pelo hook de resolução.');
    }
    const file = specifier.slice(SDK_PREFIX.length);
    const shim = SHIM_BY_FILE[file];
    if (!shim) {
      throw new Error(`[audit:P07] Importação do CDN do Firebase não reconhecida pela shim de auditoria: "${file}". Nenhuma tentativa de rede foi feita.`);
    }
    // Resolvido relativo a este próprio arquivo de hook — nunca via rede, nunca via node_modules do pacote npm diretamente (isso é responsabilidade exclusiva das shims, não do hook).
    const shimUrl = new URL(shim, import.meta.url).href;
    return nextResolve(shimUrl, context);
  }
  if (/^https?:/i.test(specifier)) throw new Error("[audit:P07] Importação remota não autorizada");
  return nextResolve(specifier, context);
}
