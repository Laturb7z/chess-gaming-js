// Verificação de sintaxe e carregamento dos módulos, sem rede ou Firebase real.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../../', import.meta.url));
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}
const files = walk(join(root, 'src')).filter(p => p.endsWith('.js')).sort();
const vendor = walk(join(root, 'assets')).filter(p => p.endsWith('.js'));
const listeners = [];
globalThis.document = { getElementById: () => ({}), addEventListener: (name, fn) => listeners.push({name, fn}) };
globalThis.Howl = class { play() {} };
let failures = 0;
for (const file of [...files, ...vendor]) {
  const name = file.slice(root.length);
  try {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || String(result.error));
    if (files.includes(file)) {
      const module = await import(pathToFileURL(file).href);
      if (name.endsWith('/chess-game.js')) assert.ok(listeners.some(x => x.name === 'DOMContentLoaded' && typeof x.fn === 'function'));
      else assert.ok(Object.keys(module).length > 0, 'Módulo sem exportações');
    }
    console.log('OK', name, files.includes(file) ? '(sintaxe/importação)' : '(sintaxe de terceiro)');
  } catch (error) { failures++; console.error('FALHOU', name, error.message); }
}
const css = readFileSync(join(root, 'src/style/chess-style.css'), 'utf8');
assert.match(css, /#invalid-match-return\s*\{[^}]*background:\s*var\(--gold\)/);
assert.match(css, /#invalid-match-return:hover:not\(:disabled\)\s*\{[^}]*background:\s*var\(--gold-hover\)/);
console.log(`${files.length} módulos próprios; ${vendor.length} scripts de terceiros; ${failures} falhas.`);
process.exitCode = failures ? 1 : 0;
