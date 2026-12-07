// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

// Fingerprint próprio do módulo, gerado no empacotamento.
export const BUILD_FINGERPRINT = '4ded3a8c66e05840f745a7c4b89293fa2ce28147adffb7f91abd8654ebf7c6a9';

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
function isAbsent(value) {
  return value == null || (typeof value === 'object' && Object.values(value).every(isAbsent));
}
export function samePublishedState(a, b) {
  if (a === b) return true;
  if (isAbsent(a)) return isAbsent(b);
  if (isAbsent(b)) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  for (const key of Object.keys(a)) {
    if (!samePublishedState(a[key], Object.hasOwn(b, key) ? b[key] : undefined)) return false;
  }
  for (const key of Object.keys(b)) {
    if (!Object.hasOwn(a, key) && !isAbsent(b[key])) return false;
  }
  return true;
}

// Somente no primeiro callback do primeiro lance: substitui uma estimativa local da âncora pela leitura inicial, sem aceitar outras divergências. O CAS do Firebase continua verificando a base real no servidor.
export function canRebaseInitialClock(current, initial, nextPly, firstAttempt) {
  const cached = current?.match;
  const confirmed = initial?.match;
  return Boolean(firstAttempt && nextPly === 1 && cached?.ply === 0 &&
    confirmed?.ply === 0 && cached.turn === 'white' && confirmed.turn === 'white' &&
    Number.isFinite(cached.turnStartedAt) && cached.turnStartedAt >= 0 &&
    Number.isFinite(confirmed.turnStartedAt) && confirmed.turnStartedAt > 0 &&
    cached.turnStartedAt !== confirmed.turnStartedAt &&
    samePublishedState({...current, match: {...cached, turnStartedAt: confirmed.turnStartedAt}}, initial));
}

// Reconhece permission_denied por código ou mensagem, independentemente de capitalização e separadores.
function isPermissionDenied(error) {
  const normalize = value => String(value || '').toLowerCase().replace(/[^a-z]+/g, '_');
  const code = normalize(error?.code);
  if (code) return code.includes('permission_denied');
  return normalize(error?.message).includes('permission_denied');
}

// Distingue rejeição definitiva, ausência de cache e falha de comunicação de resultado incerto.
export async function runPublicationTransaction(run, update, isCurrent, onError) {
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
    if (isPermissionDenied(error)) {
      console.warn('[PvP] Publicação rejeitada pelo servidor (permission_denied):', error);
      try { onError?.(error, 'rejected'); } catch {} // instrumentação nunca derruba o fluxo real
      return 'rejected';
    }
    console.warn('[PvP] Publicação sem confirmação:', error);
    try { onError?.(error, 'uncertain'); } catch {} // instrumentação nunca derruba o fluxo real
    return 'uncertain';
  }
}

export function confirmsPublishedState(room, round, ply, state) {
  const match = room?.match;
  return Boolean(room?.round === round && match != null && match.round === round && match.ply === ply && samePublishedState(match.state, state));
}
