// Rev17-Audit — script-sonda usado pelo preflight (P01/P02/P07) para dirigir, de ponta a ponta
// num processo filho real, o comportamento efetivo do mecanismo de resolução de módulos do Node
// diante do especificador do CDN do Firebase — nunca uma suposição sobre o que "deveria"
// acontecer. Uso: node [--import ./register-loader.mjs] probe-import.mjs <arquivo-do-cdn>
const target = process.argv[2] || 'firebase-app.js';
const SDK_PREFIX = 'https://www.gstatic.com/firebasejs/10.14.1/';
try {
  await import(`${SDK_PREFIX}${target}`);
  console.log('IMPORT_OK');
  process.exit(0);
} catch (error) {
  console.error('IMPORT_BLOCKED:', error.message);
  process.exit(1);
}
