// Rev17-Audit — bateria de preflight da PRÓPRIA infraestrutura de auditoria (seção 9 da
// autorização, P01-P10). Roda ANTES de qualquer cenário dos Grupos A/B. Qualquer falha aqui
// aborta a auditoria inteira — nenhum cenário é executado sobre uma infraestrutura que não
// comprovou estar isolada da produção.
//
// Cada check devolve { id, label, status, detail }, onde status é:
//   'pass'             — executado neste ambiente e passou.
//   'fail'             — executado neste ambiente e falhou (aborta a auditoria).
//   'not_executable'   — não pôde ser executado neste ambiente específico (ex.: falta o pacote
//                         npm 'firebase' ou um Emulator real rodando). NUNCA tratado como 'pass'.
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { probeTcp } from './probe-tcp.mjs';
import { startSupervisor } from './supervise.mjs';
import {
  assertAuditModeActive, assertLoaderRegistered, assertLocalHost, assertLocalPort,
  validateLocalOnly, AUDIT_DB_HOST, AUDIT_DB_PORT, AUDIT_AUTH_HOST, AUDIT_AUTH_PORT
} from './config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE_IMPORT = join(HERE, 'probe-import.mjs');
const REGISTER_LOADER = join(HERE, 'register-loader.mjs');

function runNode(args, env = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('exit', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

// P01 — AUDIT_EMULATOR ausente. Sem --import nenhum: o próprio Node recusa a importação de uma
// URL http(s) como módulo ES sem --experimental-network-imports, mesmo sem nosso hook instalado.
// Isso é, por si só, uma primeira camada de "fail closed" que independe do nosso código.
export async function checkP01() {
  const r = await runNode([PROBE_IMPORT, 'firebase-app.js'], { AUDIT_EMULATOR: '' });
  const blocked = r.code !== 0 && /IMPORT_BLOCKED/.test(r.stderr);
  return { id: 'P01', label: 'AUDIT_EMULATOR ausente → execução abortada', status: blocked ? 'pass' : 'fail', detail: r.stderr.trim() || r.stdout.trim() };
}

// P02 — loader não registrado (ou registrado mas inerte por falta de AUDIT_EMULATOR) → abortado
// antes de importar qualquer módulo de produção.
export async function checkP02() {
  const withoutImport = await runNode([PROBE_IMPORT, 'firebase-app.js'], { AUDIT_EMULATOR: '1' });
  const inertLoader = await runNode(['--import', REGISTER_LOADER, PROBE_IMPORT, 'firebase-app.js'], { AUDIT_EMULATOR: '' });
  const ok = withoutImport.code !== 0 && inertLoader.code !== 0;
  return {
    id: 'P02', label: 'Loader não registrado → abortado antes da importação de produção',
    status: ok ? 'pass' : 'fail',
    detail: `sem --import: ${withoutImport.stderr.trim()} | --import sem AUDIT_EMULATOR: ${inertLoader.stderr.trim()}`
  };
}

// P03 — endereço remoto como endpoint → configuração rejeitada. Como config.mjs não aceita host/
// porta de variável de ambiente (ver comentário em config.mjs), o vetor de ataque nem existe; o
// que resta comprovar é que as funções de validação realmente rejeitam um valor não local quando
// chamadas diretamente (defesa em profundidade, não o único ponto de checagem).
export function checkP03() {
  const attempts = [
    () => assertLocalHost('chess-game-js-default-rtdb.firebaseio.com', 'teste'),
    () => assertLocalHost('evil.example.com', 'teste'),
    () => assertLocalPort(443, 'teste'),
    () => assertLocalPort('not-a-port', 'teste')
  ];
  const results = attempts.map(fn => { try { fn(); return false; } catch { return true; } });
  const ok = results.every(Boolean);
  return { id: 'P03', label: 'Endereço/porta remotos rejeitados pela validação local', status: ok ? 'pass' : 'fail', detail: JSON.stringify(results) };
}

// P04/P05 — Emulator (Auth/Database) indisponível → nenhuma operação deve alcançar produção.
// O que é testável SEM o pacote 'firebase' instalado é a detecção de indisponibilidade em si
// (sonda TCP, executada ANTES de qualquer import do SDK no client-worker real). A consequência
// completa ("nenhuma autenticação/operação ocorre") só é demonstrável com o SDK real presente —
// marcado 'not_executable' neste ambiente, nunca 'pass' por suposição.
export async function checkP04_P05() {
  const [dbUp, authUp] = await Promise.all([
    probeTcp(AUDIT_DB_HOST, AUDIT_DB_PORT, 800),
    probeTcp(AUDIT_AUTH_HOST, AUDIT_AUTH_PORT, 800)
  ]);
  return {
    id: 'P04/P05', label: 'Detecção de indisponibilidade dos emuladores (pré-condição)',
    status: dbUp && authUp ? 'pass' : 'not_executable',
    detail: `Sonda TCP executada agora: database(${AUDIT_DB_HOST}:${AUDIT_DB_PORT})=${dbUp ? 'ATIVO' : 'indisponível'}, auth(${AUDIT_AUTH_HOST}:${AUDIT_AUTH_PORT})=${authUp ? 'ATIVO' : 'indisponível'}. Somente disponibilidade TCP; identidade e SDK verificados na fase P08.`
  };
}

// P06 — configuração/namespace divergente → abortado.
export function checkP06() {
  let ok = false;
  try { validateLocalOnly(); ok = true; } catch { ok = false; }
  return { id: 'P06', label: 'Configuração local coerente (projectId/namespace/databaseURL)', status: ok ? 'pass' : 'fail', detail: 'validateLocalOnly() sobre a configuração fixa de config.mjs' };
}

// P07 — importação do CDN não reconhecida → falha explícita, sem fallback de rede.
export async function checkP07() {
  const r = await runNode(['--import', REGISTER_LOADER, PROBE_IMPORT, 'firebase-messaging.js'], { AUDIT_EMULATOR: '1' });
  const blocked = r.code !== 0 && /audit:P07/.test(r.stderr);
  return { id: 'P07', label: 'Importação do CDN não reconhecida → falha explícita sem fallback de rede', status: blocked ? 'pass' : 'fail', detail: r.stderr.trim() };
}

// P08 — inicialização correta dos dois clientes com contextos independentes. Exige o pacote
// 'firebase' + os dois Emulators reais. Não executável nesta sessão.
export function checkP08() {
  return { id: 'P08', label: 'Dois clientes com contextos independentes conectados aos emuladores', status: 'not_executable', detail: 'Exige o pacote npm "firebase" instalado e Auth+Database Emulator reais rodando.' };
}

// P09 — encerramento inesperado de um processo filho → coordenador encerra com segurança. Usa o
// MESMO supervisor (supervise.mjs) que coordinator.mjs usa de verdade para os clientes reais —
// aqui com dois filhos fictícios, sem nenhuma dependência do Firebase.
export async function checkP09() {
  const dummy = join(HERE, 'dummy-child.mjs');
  const supervisor = startSupervisor([
    { id: 'alpha', command: process.execPath, args: [dummy, 'alpha'] },
    { id: 'beta', command: process.execPath, args: [dummy, 'beta'] }
  ]);
  let detected = null;
  supervisor.onExit(info => { detected = info; });
  try {
    await Promise.all([supervisor.waitReady('alpha'), supervisor.waitReady('beta')]);
    supervisor.send('beta', { type: 'die-unexpectedly' });
    await new Promise(r => setTimeout(r, 1000));
    const report = await supervisor.shutdown('p09-selftest');
    const aliveLeft = report.exits.some(e => e.exited === null);
    const ok = Boolean(detected) && !aliveLeft;
    return { id: 'P09', label: 'Morte inesperada de um filho → coordenador encerra com segurança', status: ok ? 'pass' : 'fail', detail: JSON.stringify({ detected, exits: report.exits }) };
  } catch (error) {
    await supervisor.shutdown('p09-selftest-error');
    return { id: 'P09', label: 'Morte inesperada de um filho → coordenador encerra com segurança', status: 'fail', detail: String(error) };
  }
}

// P10 — configuração local válida → autorização para iniciar os cenários. Só pode ser
// positivamente comprovado de ponta a ponta quando P04/P05/P08 também passam de verdade (o que
// exige o pacote 'firebase' + Emulators reais). Aqui expomos a função de agregação real (a mesma
// que coordinator.mjs usa) e a exercitamos tanto com os resultados reais obtidos acima quanto,
// separadamente, com um conjunto totalmente sintético "tudo passou" — para provar que a lógica de
// agregação em si está correta, sem fingir que isso substitui a execução real pendente.
export function aggregatePreflight(results) {
  const blocking = results.filter(r => r.status === 'fail');
  const pending = results.filter(r => r.status === 'not_executable');
  return {
    goAhead: blocking.length === 0 && pending.length === 0,
    blocking: blocking.map(r => r.id),
    pending: pending.map(r => r.id)
  };
}

export async function runPreflight() {
  const results = [
    await checkP01(), await checkP02(), checkP03(), await checkP04_P05(),
    checkP06(), await checkP07(), checkP08(), await checkP09()
  ];
  const aggregation = aggregatePreflight(results);
  results.push({
    id: 'P10', label: 'Configuração local válida → autorização para iniciar cenários A/B',
    status: aggregation.goAhead ? 'pass' : (aggregation.blocking.length ? 'fail' : 'not_executable'),
    detail: JSON.stringify(aggregation)
  });
  return results;
}

// Execução direta: node harness/preflight.mjs
if (import.meta.url === `file://${process.argv[1]}`) {
  const results = await runPreflight();
  for (const r of results) {
    const mark = r.status === 'pass' ? 'PASS' : r.status === 'fail' ? 'FALHA' : 'NAO_EXECUTAVEL_AQUI';
    console.log(`[${mark}] ${r.id} — ${r.label}`);
    console.log(`        ${r.detail}`);
  }
  const anyFail = results.some(r => r.status === 'fail');
  console.log(anyFail ? '\nResultado: BLOQUEADO (ao menos uma checagem falhou de verdade).' : '\nResultado: nenhuma falha real; checagens dependentes de dependências ausentes continuam pendentes (ver NAO_EXECUTAVEL_AQUI).');
  process.exitCode = anyFail ? 1 : results.some(r => r.status !== 'pass') ? 2 : 0;
}
