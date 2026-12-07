const prefix = '[PvP][INSTRUMENT] ';
const limit = 3000;

export function createDiagnosticCollector() {
  const entries = [];
  let failure = null;
  return {
    accept(text) {
      if (typeof text !== 'string' || !text.startsWith(prefix)) return false;
      try {
        const entry = JSON.parse(text.slice(prefix.length));
        if (!entry || typeof entry.event !== 'string' || !Number.isFinite(entry.timestamp)) throw Error('invalid entry');
        entries.push(entry);
        if (entries.length > limit) entries.shift();
      } catch {
        failure = new Error('Evento de diagnóstico inválido');
      }
      return true;
    },
    read() {
      if (failure) throw failure;
      return structuredClone(entries);
    }
  };
}

const clients = new WeakMap();

export function observeDiagnostics(page, source) {
  if (clients.has(page)) throw Error('Coleta já registrada');
  const collector = createDiagnosticCollector();
  clients.set(page, collector);
  page.on('console', message => {
    if (message.type() !== 'debug' || message.location().url !== source) return;
    collector.accept(message.text());
  });
}

export async function diagnostics(page) {
  const collector = clients.get(page);
  if (!collector) throw Error('Coleta não registrada');
  await page.evaluate(() => null);
  return collector.read();
}
