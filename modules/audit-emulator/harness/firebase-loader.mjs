// Redireciona apenas imports Firebase permitidos no modo de auditoria.

const SDK_PREFIX = 'https://www.gstatic.com/firebasejs/10.14.1/';

const SHIM_BY_FILE = {
  'firebase-app.js': 'firebase-shim-app.mjs',
  'firebase-auth.js': 'firebase-shim-auth.mjs',
  'firebase-database.js': 'firebase-shim-database.mjs'
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(SDK_PREFIX)) {
    if (process.env.AUDIT_EMULATOR !== '1') {
      // Hook isolado replica a guarda sem importar config.mjs.
      throw new Error('[audit:P01] AUDIT_EMULATOR != "1" — importação do CDN do Firebase bloqueada pelo hook de resolução.');
    }
    const file = specifier.slice(SDK_PREFIX.length);
    const shim = SHIM_BY_FILE[file];
    if (!shim) {
      throw new Error(`[audit:P07] Importação do CDN do Firebase não reconhecida pela shim de auditoria: "${file}". Nenhuma tentativa de rede foi feita.`);
    }
    // Resolve shims locais, nunca por rede ou diretamente via npm.
    const shimUrl = new URL(shim, import.meta.url).href;
    return nextResolve(shimUrl, context);
  }
  if (/^https?:/i.test(specifier)) throw new Error("[audit:P07] Importação remota não autorizada");
  return nextResolve(specifier, context);
}
