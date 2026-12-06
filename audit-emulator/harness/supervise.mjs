// Rev17-Audit — supervisão de processos filhos, compartilhada entre coordinator.mjs (uso real,
// clientes brancas/pretas) e preflight.selftest.mjs (P09, com filhos fictícios). Deliberadamente
// o MESMO código nos dois casos — não uma reimplementação paralela só para o preflight — porque
// o que a seção 4/9 da autorização quer comprovar é justamente o comportamento real do
// coordenador diante de uma morte inesperada, não uma simulação dele.
import { spawn } from 'node:child_process';

// Inicia um conjunto de processos filhos e devolve um supervisor com:
//   .children         — mapa id -> ChildProcess
//   .waitReady(id)     — resolve quando o filho envia {type:'ready'} por IPC, rejeita se ele
//                        morrer antes disso ou se o prazo expirar.
//   .send(id, msg)     — envia uma mensagem IPC a um filho específico.
//   .onExit(fn)        — registra um callback chamado na primeira saída inesperada de QUALQUER
//                        filho (código != 0 ou sinal), antes de qualquer cenário ser concluído.
//   .shutdown(reason)  — encerra todos os filhos restantes e aguarda a saída de cada um, com um
//                        prazo máximo; nunca deixa um processo orfão para trás.
export function startSupervisor(specs, { readyTimeoutMs = 10000, shutdownTimeoutMs = 5000 } = {}) {
  const children = new Map();
  const exitHandlers = [];
  let shuttingDown = false;

  for (const { id, command, args = [], env = {} } of specs) {
    const child = spawn(command, args, {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, ...env }
    });
    child.on('exit', (code, signal) => {
      children.get(id).exited = { code, signal };
      if (!shuttingDown) {
        for (const fn of exitHandlers) fn({ id, code, signal });
      }
    });
    children.set(id, { id, process: child, exited: null });
  }

  function waitReady(id) {
    const entry = children.get(id);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`[audit] Filho "${id}" não sinalizou pronto em ${readyTimeoutMs}ms.`));
      }, readyTimeoutMs);
      function onMessage(msg) {
        if (msg && msg.type === 'ready') { cleanup(); resolve(msg); }
      }
      function onExit(code, signal) {
        cleanup();
        reject(new Error(`[audit] Filho "${id}" encerrou antes de sinalizar pronto (code=${code}, signal=${signal}).`));
      }
      function cleanup() {
        clearTimeout(timer);
        entry.process.off('message', onMessage);
        entry.process.off('exit', onExit);
      }
      entry.process.on('message', onMessage);
      entry.process.on('exit', onExit);
    });
  }

  function send(id, msg) {
    const entry = children.get(id);
    if (!entry || entry.exited) throw new Error(`[audit] Não é possível enviar mensagem: filho "${id}" não está ativo.`);
    entry.process.send(msg);
  }

  function onExit(fn) { exitHandlers.push(fn); }

  async function shutdown(reason) {
    shuttingDown = true;
    const waits = [];
    for (const entry of children.values()) {
      if (entry.exited) continue;
      waits.push(new Promise(resolve => {
        const timer = setTimeout(() => { entry.process.kill('SIGKILL'); resolve(); }, shutdownTimeoutMs);
        entry.process.once('exit', () => { clearTimeout(timer); resolve(); });
        entry.process.kill('SIGTERM');
      }));
    }
    await Promise.all(waits);
    return { reason, exits: [...children.values()].map(e => ({ id: e.id, exited: e.exited })) };
  }

  return { children, waitReady, send, onExit, shutdown };
}
