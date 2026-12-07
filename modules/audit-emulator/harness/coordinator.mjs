// Coordenador: executa preflight obrigatório, inicia clientes isolados, orquestra grupos A/B e registra o relatório.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { AUDIT_PROJECT_ID, AUDIT_DB_HOST, AUDIT_DB_PORT } from './config.mjs';
import { installNetworkBarrier } from './network-barrier.mjs';
import { runPreflight, aggregatePreflight } from './preflight.mjs';
import { startSupervisor } from './supervise.mjs';
import { groupAScenarios } from './scenarios/group-a.mjs';
import { groupBScenarios } from './scenarios/group-b.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = join(HERE, 'client-worker.mjs');
const REGISTER_LOADER = join(HERE, 'register-loader.mjs');

let requestSeq = 0;
function request(supervisor, id, msg) {
  return new Promise((resolve, reject) => {
    const reqId = ++requestSeq;
    const timer = setTimeout(() => { cleanup(); reject(new Error(`[audit] Tempo esgotado aguardando resposta de "${id}" para ${msg.type} (#${reqId}).`)); }, 20000);
    function onMessage(m) {
      if (m?.type === 'reply' && m.id === reqId) { cleanup(); resolve(m); }
      if (m?.type === 'fatal') { cleanup(); reject(new Error(`[audit] Cliente "${id}" abortou: ${m.code} — ${m.detail}`)); }
    }
    function cleanup() { clearTimeout(timer); supervisor.children.get(id).process.off('message', onMessage); }
    supervisor.children.get(id).process.on('message', onMessage);
    supervisor.send(id, { ...msg, id: reqId });
  });
}

async function main() {
  console.log('=== Auditoria integrada — preflight da infraestrutura (P01-P10) ===');
  const preflightResults = await runPreflight();
  for (const r of preflightResults) console.log(`[${r.status.toUpperCase()}] ${r.id} — ${r.label}`);
  const aggregation = aggregatePreflight(preflightResults.filter(r => !['P08','P10'].includes(r.id)));
  if (!aggregation.goAhead) {
    console.error(`\n[audit] BLOQUEADO antes de subir qualquer cliente. Bloqueantes: ${aggregation.blocking.join(', ') || '(nenhum)'}; pendentes: ${aggregation.pending.join(', ') || '(nenhum)'}.`);
    console.error('[audit] Nenhum processo-cliente foi iniciado. Nenhum cenário dos Grupos A/B foi executado.');
    process.exitCode = aggregation.blocking.length ? 1 : 2; // 1=falha real, 2=pendente por ambiente
    return;
  }

  // P08 is a separate phase: actual room creation and distinct authenticated identities.
  const results = [];
  let aborted = false;
  const scenarios = [...groupAScenarios, ...groupBScenarios];
  const env = { AUDIT_EMULATOR: '1', NODE_OPTIONS: '' };
  // extraEnv permite orçamento curto no A3.2 sem alterar o padrão dos demais cenários.
  const spawnPair = (extraEnv = {}) => startSupervisor(['white','black'].map(id => ({id, command:process.execPath,args:['--import',REGISTER_LOADER,CLIENT,id],env:{...env,...extraEnv}})));
  const { setup } = await import('./scenarios/common.mjs');
  // Carrega explicitamente as regras no namespace de auditoria.
  const rules = readFileSync(join(HERE,'../database.rules.json'),'utf8');
  assert.equal(rules,readFileSync(join(HERE,'../../../database.rules.json'),'utf8'));
  const hash = createHash('sha256').update(rules).digest('hex');
  assert.equal(hash,'269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68');
  installNetworkBarrier();
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const rulesEnv = await initializeTestEnvironment({projectId:AUDIT_PROJECT_ID,database:{host:AUDIT_DB_HOST,port:AUDIT_DB_PORT,rules}});
  await rulesEnv.cleanup();
  console.log('[audit] regras carregadas explicitamente',AUDIT_PROJECT_ID,hash);
  const pre = spawnPair();
  try {
    await Promise.all(['white','black'].map(id=>pre.waitReady(id)));
    await setup({supervisor:pre,request});
    const probe = await request(pre,'white',{type:'rules-negative-probe'});
    console.log('[P11] prova negativa de regras',JSON.stringify(probe));
    assert(probe.ok && probe.denied && probe.before==='ready' && probe.after===probe.before,'P11: regras não comprovadas; auditoria bloqueada');
    console.log('[PASS] P11 — escrita proibida rejeitada no cliente autenticado');
    console.log('[PASS] P08 — clientes autenticados e sala local confirmada');
  } finally { await pre.shutdown('preflight'); }
  console.log('[PASS] P10 — autorização para cenários');
  for (const scenario of scenarios) {
    const supervisor = spawnPair(scenario.env || {});
    let died = false;
    supervisor.onExit(()=>{died=true;});
    try {
      await Promise.all(['white','black'].map(id=>supervisor.waitReady(id)));
      const outcome = await scenario.run({supervisor,request});
      results.push({...outcome,id:scenario.id,group:scenario.group,label:scenario.label,classification:scenario.classification});
    } catch(error) {
      results.push({id:scenario.id,group:scenario.group,label:scenario.label,classification:scenario.classification,status:'error',detail:String(error)});
    } finally {
      const report=await supervisor.shutdown('fim-do-cenario');
      if(died || report.exits.some(e=>!e.exited)) aborted=true;
    }
    if(aborted) break;
  }
  console.log('\n=== Relatório dos cenários ===');
  for (const r of results) console.log(`[${r.status.toUpperCase()}] ${r.group}/${r.id} (${r.classification}) — ${r.label}\n        ${r.detail}`);

  const anyFail = results.some(r => r.status === 'fail' || r.status === 'error') || Boolean(aborted);
  process.exitCode = anyFail ? 1 : results.length !== scenarios.length || results.some(r=>r.status !== 'pass') ? 2 : 0;
}

main().catch(error => { console.error('[audit] Falha não tratada no coordenador:', error); process.exitCode = 1; });
