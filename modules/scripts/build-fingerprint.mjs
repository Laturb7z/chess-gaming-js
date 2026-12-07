// Calcula SHA-256 canônico dos cinco módulos críticos com caminho, tamanho e marcador normalizado; embute identidade própria por arquivo para detectar builds mistos. Uso e limites em modules/README.md.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '../..');

const PLACEHOLDER = '__PENDING_BUILD_FINGERPRINT__';
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const FIELD_PATTERN = /export const BUILD_FINGERPRINT = '([^']*)';/;

// Ordem determinística: alfabética pelo caminho relativo à raiz do projeto.
const CRITICAL_FILES = [
  'src/script/chess-game.js',
  'src/script/core/drawRules.js',
  'src/script/systems/onlineLobby.js',
  'src/script/systems/onlinePublication.js',
  'src/script/systems/onlineTimeline.js'
].sort();

function readNormalized(relPath) {
  const absPath = path.join(ROOT, relPath);
  if (!existsSync(absPath)) throw new Error(`Arquivo crítico não encontrado: ${relPath}`);
  const content = readFileSync(absPath, 'utf8');
  const match = FIELD_PATTERN.exec(content);
  if (!match) throw new Error(`${relPath} não contém um campo BUILD_FINGERPRINT reconhecível.`);
  const current = match[1];
  if (current !== PLACEHOLDER && !HASH_PATTERN.test(current)) {
    throw new Error(`${relPath} tem um BUILD_FINGERPRINT em formato inesperado: "${current}"`);
  }
  // Normaliza de volta ao marcador para o cálculo — nunca calcula sobre um hash já inserido.
  const normalized = content.replace(FIELD_PATTERN, `export const BUILD_FINGERPRINT = '${PLACEHOLDER}';`);
  return { absPath, content, normalized, embedded: current };
}

function canonicalManifest(entries) {
  const encoder = new TextEncoder();
  const chunks = [];
  for (const [relPath, { normalized }] of entries) {
    const bytes = encoder.encode(normalized);
    chunks.push(encoder.encode(`${relPath}\n${bytes.byteLength}\n`));
    chunks.push(bytes);
    chunks.push(encoder.encode('\n--END-FILE--\n'));
  }
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const manifest = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { manifest.set(chunk, offset); offset += chunk.byteLength; }
  return manifest;
}

function computeFingerprint() {
  const entries = CRITICAL_FILES.map(relPath => [relPath, readNormalized(relPath)]);
  const manifest = canonicalManifest(entries);
  const fingerprint = createHash('sha256').update(manifest).digest('hex');
  return { entries, fingerprint };
}

function reportRulesHash() {
  for (const rel of ['database.rules.json', 'modules/audit-emulator/database.rules.json']) {
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) continue;
    const hash = createHash('sha256').update(readFileSync(abs)).digest('hex');
    console.log(`  ${rel}: ${hash}`);
  }
}

const mode = process.argv[2];

if (mode === 'write') {
  const { entries, fingerprint } = computeFingerprint();
  for (const [relPath, info] of entries) {
    const rewritten = info.normalized.replace(
      `export const BUILD_FINGERPRINT = '${PLACEHOLDER}';`,
      `export const BUILD_FINGERPRINT = '${fingerprint}';`
    );
    writeFileSync(info.absPath, rewritten, 'utf8');
    console.log(`Fingerprint embutido em ${relPath}`);
  }
  console.log(`\nBUILD_FINGERPRINT (SHA-256 dos ${CRITICAL_FILES.length} módulos críticos): ${fingerprint}`);
  console.log('\nHash de referência das regras do Firebase (identidade separada, nunca prova do que está implantado):');
  reportRulesHash();
} else if (mode === 'verify') {
  const entries = CRITICAL_FILES.map(relPath => [relPath, readNormalized(relPath)]);
  const manifest = canonicalManifest(entries);
  const recomputed = createHash('sha256').update(manifest).digest('hex');
  let ok = true;
  const embeddedValues = new Set();
  for (const [relPath, info] of entries) {
    if (info.embedded === PLACEHOLDER) {
      console.error(`FALHA: ${relPath} ainda não possui fingerprint (contém só o marcador).`);
      ok = false;
      continue;
    }
    embeddedValues.add(info.embedded);
    if (info.embedded !== recomputed) {
      console.error(`FALHA: ${relPath} tem fingerprint embutido (${info.embedded}) que não bate com o recalculado (${recomputed}) — o conteúdo pode ter mudado após a geração do fingerprint, ou os cinco arquivos pertencem a builds diferentes.`);
      ok = false;
    }
  }
  if (embeddedValues.size > 1) {
    console.error(`FALHA: os módulos críticos carregam fingerprints DIFERENTES entre si: ${[...embeddedValues].join(', ')}`);
    ok = false;
  }
  if (ok) {
    console.log(`OK — pacote íntegro. BUILD_FINGERPRINT: ${recomputed}`);
  }
  console.log('\nHash de referência das regras do Firebase (identidade separada, nunca prova do que está implantado):');
  reportRulesHash();
  process.exitCode = ok ? 0 : 1;
} else {
  console.error('Uso: node modules/scripts/build-fingerprint.mjs write|verify');
  process.exitCode = 1;
}
