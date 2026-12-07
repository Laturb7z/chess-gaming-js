import {test} from 'node:test';import assert from 'node:assert/strict';import {allowed,mapped,localConfig,assertLocalConfig} from './safety.mjs';
test('allowlist HTTP',()=>{for(const u of ['http://127.0.0.1:8088/','http://127.0.0.1:9099/','http://127.0.0.1:9000/'])assert(allowed(u));for(const u of ['https://127.0.0.1:8088/','http://127.0.0.1:80/','http://localhost:8088/','http://127.0.0.1.evil.test:8088/','http://user@127.0.0.1:8088/','https://example.invalid/'])assert(!allowed(u));});
test('allowlist WS',()=>{assert(allowed('ws://127.0.0.1:9000/.ws?ns=demo-chess-audit',true));assert(!allowed('ws://127.0.0.1:9000/.ws?ns=other',true));assert(!allowed('wss://example.invalid/',true));});
test('config and exact imports',()=>{assert.equal(localConfig().projectId,'demo-chess-audit');assert.equal(mapped.size,6);assert(!mapped.has('https://www.gstatic.com/firebasejs/10.14.1/unknown.js'));});

test('namespace guard',()=>{assert.deepEqual(assertLocalConfig(localConfig()),localConfig());for(const url of ['http://127.0.0.1:9000/?ns=wrong','http://127.0.0.1:9000/','http://127.0.0.1:9000/?ns=demo-chess-audit&ns=wrong','https://example.invalid/?ns=demo-chess-audit'])assert.throws(()=>assertLocalConfig({...localConfig(),databaseURL:url}),/audit-namespace-invalid/);assert.throws(()=>assertLocalConfig({...localConfig(),projectId:'wrong'}),/audit-namespace-invalid/);});

// Confere os caminhos reorganizados e a identidade esperada pelo preflight PB12.
test('fingerprint e regras da árvore reorganizada', async()=>{
 const {readFile}=await import('node:fs/promises');
 const {createHash}=await import('node:crypto');
 const {fingerprint,rulesHash}=await import('./safety.mjs');
 const root=new URL('../../../',import.meta.url);
 for(const rel of ['src/script/chess-game.js','src/script/core/drawRules.js','src/script/systems/onlineLobby.js','src/script/systems/onlinePublication.js','src/script/systems/onlineTimeline.js']){
  const source=await readFile(new URL(rel,root),'utf8');
  assert.equal(source.match(/export const BUILD_FINGERPRINT = '([0-9a-f]{64})';/)?.[1],fingerprint,rel);
 }
 for(const rel of ['database.rules.json','modules/audit-emulator/database.rules.json']){
  const bytes=await readFile(new URL(rel,root));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),rulesHash,rel);
 }
});
