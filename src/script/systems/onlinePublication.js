// Code Made By Laturb7z | Vitor Almeida

// Rev17 — ver onlineLobby.js para a explicação completa do mecanismo de fingerprint de build
// (scripts/build-fingerprint.mjs). Este arquivo contém a classificação de publicação e a
// comparação estrutural usadas tanto pela publicação quanto pela reconciliação.
export const BUILD_FINGERPRINT = '76285124fd45ac0db65246630324d2fba7631d74949e8ba6d0a5e6a9deb1616e';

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

// Somente no primeiro callback do primeiro lance: substitui uma estimativa
// local da âncora pela leitura inicial, sem aceitar outras divergências.
// O CAS do Firebase continua verificando a base real no servidor.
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

// Reconhece uma rejeição definitiva do servidor (regras do Firebase) independentemente de
// variações de capitalização/formatação do código ou da mensagem de erro entre SDKs/versões
// (ex.: "PERMISSION_DENIED", "permission_denied", "permission-denied"). Prioriza error.code
// quando presente — é o campo estruturado e estável do SDK — e só recorre a error.message como
// reserva quando não há code algum, para não arriscar um falso positivo por uma mensagem que
// mencione "permission" incidentalmente enquanto o code já indica outra causa (ex.: UNAVAILABLE).
function isPermissionDenied(error) {
  const normalize = value => String(value || '').toLowerCase().replace(/[^a-z]+/g, '_');
  const code = normalize(error?.code);
  if (code) return code.includes('permission_denied');
  return normalize(error?.message).includes('permission_denied');
}

// Classifica o retorno da transação sem confundir ausência de cache com rejeição, e sem
// confundir uma rejeição definitiva do servidor (permission_denied — as regras recusaram o
// dado proposto) com uma falha de comunicação genuína (rede instável, etc., onde o resultado
// real da escrita é desconhecido). As duas levavam ao mesmo "uncertain" antes desta correção,
// o que forçava uma reconsulta (peekRoomMatch) desnecessária para uma rejeição que já era
// definitiva, atrasando a invalidação e poluindo o diagnóstico.
// onError (opcional, parte da instrumentação temporária — ver onlineLobby.js) é chamado com
// (error, classificacaoFinal) sempre que a transação lançar, antes do retorno. Nunca participa
// da classificação em si; serve só para o chamador conseguir correlacionar o erro bruto (código
// e mensagem) com o restante dos dados de uma mesma tentativa de publicação.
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
      try { onError?.(error, 'rejected'); } catch { /* instrumentação nunca derruba o fluxo real */ }
      return 'rejected';
    }
    console.warn('[PvP] Publicação sem confirmação:', error);
    try { onError?.(error, 'uncertain'); } catch { /* instrumentação nunca derruba o fluxo real */ }
    return 'uncertain';
  }
}

export function confirmsPublishedState(room, round, ply, state) {
  const match = room?.match;
  return Boolean(room?.round === round && match != null && match.round === round && match.ply === ply && samePublishedState(match.state, state));
}
