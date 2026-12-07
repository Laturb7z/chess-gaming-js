// Sonda P01/P02/P07 executada em processo filho para verificar a resolução efetiva dos módulos do Firebase.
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
