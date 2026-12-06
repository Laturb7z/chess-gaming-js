// Code Made By Laturb7z | Vitor Almeida
//
// Rev17 — Proposta 1 (identificação do build efetivamente executado). Ver a revisão arquitetural
// completa para o raciocínio; resumo do que este script faz e por que faz assim:
//
// 1. Os cinco módulos diretamente envolvidos na publicação/compactação/validação/restauração
//    (chess-game.js, drawRules.js, onlineLobby.js, onlinePublication.js, onlineTimeline.js) cada
//    um carrega sua própria constante `export const BUILD_FINGERPRINT = '__PENDING_BUILD_FINGERPRINT__';`.
//    Em runtime, cada módulo reporta a SUA PRÓPRIA constante (nunca uma importada de um único
//    arquivo compartilhado) — isso é o que permite detectar, só a partir dos próprios diagnósticos,
//    um carregamento MISTO (alguns módulos em cache antigo, outros atualizados).
//
// 2. O identificador é gerado aqui, DURANTE O EMPACOTAMENTO — nunca calculado em runtime via
//    fetch() do próprio módulo: o conteúdo que fetch() devolveria não tem nenhuma garantia de ser
//    o mesmo bytes-a-bytes que o motor JS já carregou e está executando (cache do navegador,
//    service worker, edge de CDN dessincronizado — fetch() leria uma coisa, o módulo já carregado
//    seria outra). Um valor embutido no próprio arquivo, avaliado na carga do módulo, não tem esse
//    problema: se o navegador está servindo um arquivo antigo do cache, o identificador embutido
//    NELE também é o antigo — exatamente o que queremos detectar.
//
// 3. Ausência de dependência circular: o hash é calculado sobre uma representação canônica dos
//    cinco arquivos com o marcador `__PENDING_BUILD_FINGERPRINT__` (ou, numa segunda rodada, com
//    qualquer hash já embutido NORMALIZADO de volta para esse marcador) — nunca sobre o conteúdo
//    já com o hash final inserido. O hash nunca é calculado sobre o próprio resultado.
//
// 4. A representação canônica inclui o CAMINHO e o TAMANHO EM BYTES de cada arquivo antes do seu
//    conteúdo, numa ordem determinística (ordenação alfabética dos caminhos) — evita qualquer
//    ambiguidade de concatenação simples (dois conjuntos de arquivos diferentes produzindo a
//    mesma string concatenada).
//
// Uso:
//   node scripts/build-fingerprint.mjs write    — calcula e embute o fingerprint nos 5 arquivos
//   node scripts/build-fingerprint.mjs verify   — confere a integridade do pacote já embutido
//
// Em ambos os modos, imprime também o SHA-256 de database.rules.json, registrado separadamente
// como "versão esperada das regras" — nunca como prova do que está de fato implantado no servidor
// (isso só uma auditoria direta do console do Firebase pode confirmar).

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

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
  for (const rel of ['database.rules.json', 'audit-emulator/database.rules.json']) {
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
      console.error(`FALHA: ${relPath} ainda não foi empacotado (contém só o marcador).`);
      ok = false;
      continue;
    }
    embeddedValues.add(info.embedded);
    if (info.embedded !== recomputed) {
      console.error(`FALHA: ${relPath} tem fingerprint embutido (${info.embedded}) que não bate com o recalculado (${recomputed}) — o arquivo pode ter sido alterado depois do empacotamento, ou os cinco arquivos pertencem a builds diferentes.`);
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
  console.error('Uso: node scripts/build-fingerprint.mjs write|verify');
  process.exitCode = 1;
}
