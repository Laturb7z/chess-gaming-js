// Code Made By Laturb7z | Vitor Almeida

// Identidade local de uma publicação e comparação no formato persistido pelo Firebase.
export function createPublicationGate() {
  let active = null;
  return {
    begin(generation, round) {
      if (active) return null;
      return active = { generation, round, timeout: null, incoming: null };
    },
    current: () => active,
    owns: (context, generation) => Boolean(context && active === context && context.generation === generation),
    reset() { active = null; },
    finish(context, generation) {
      if (!context || active !== context || context.generation !== generation) return false;
      active = null;
      return true;
    }
  };
}

// Normaliza ambos para o mesmo formato, preservando a associação índice/valor.
function normalize(value) {
  if (value == null) return undefined;
  if (typeof value !== 'object') return value;
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => [key, normalize(item)]).filter(([, item]) => item !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}
export function samePublishedState(a, b) {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

// Classifica o retorno da transação sem confundir ausência de cache com rejeição.
export async function runPublicationTransaction(run, update, isCurrent) {
  let reason = 'uncertain';
  try {
    const result = await run(current => {
      if (!isCurrent()) { reason = 'obsolete'; return; }
      if (current == null) { reason = 'uncertain'; return; }
      reason = 'rejected';
      const next = update(current);
      if (next !== undefined) reason = 'uncertain';
      return next;
    });
    if (!isCurrent()) return 'obsolete';
    return result.committed ? 'committed' : reason;
  } catch (error) {
    if (!isCurrent()) return 'obsolete';
    console.warn('[PvP] Publicação sem confirmação:', error);
    return 'uncertain';
  }
}

export function confirmsPublishedState(room, round, ply, state) {
  const match = room?.match;
  return Boolean(room?.round === round && match != null && match.round === round && match.ply === ply && samePublishedState(match.state, state));
}
