// Code Made By Laturb7z | Vitor Almeida

import { samePublishedState } from './onlinePublication.js';

// Rev17 — ver onlineLobby.js para a explicação completa do mecanismo de fingerprint de build
// (scripts/build-fingerprint.mjs). Este arquivo participa diretamente da compactação/expansão da
// timeline usada pela publicação e pela reconciliação, por isso carrega seu próprio marcador.
export const BUILD_FINGERPRINT = '600a9edad4b5048b73ba7265defd8fc121f15a755f7d13923ebc6816980029f8';

const histories = ['moveHistory', 'positionHistory'];

// Compacta apenas snapshots de replay, preservando identidade e promoção das peças.
function packPieces(state) {
  const pieces = state.pieces;
  if (!Array.isArray(pieces) || !pieces.length || !pieces.every(p => p &&
    Object.keys(p).length === 5 && typeof p.type === 'string' &&
    ['white', 'black'].includes(p.color) && Number.isInteger(p.row) && p.row >= 0 && p.row < 8 &&
    Number.isInteger(p.col) && p.col >= 0 && p.col < 8 && typeof p.promoted === 'boolean')) return;
  state.piecesPacked = JSON.stringify(pieces.map(p => [p.type, p.color === 'white' ? 0 : 1, p.row * 8 + p.col, p.promoted ? 1 : 0]));
  delete state.pieces;
}

function unpackPieces(state) {
  if (!Object.hasOwn(state, 'piecesPacked')) return true;
  try {
    const rows = JSON.parse(state.piecesPacked);
    if (Object.hasOwn(state, 'pieces') || !Array.isArray(rows) || !rows.length || !rows.every(p =>
      Array.isArray(p) && p.length === 4 && typeof p[0] === 'string' && [0,1].includes(p[1]) &&
      Number.isInteger(p[2]) && p[2] >= 0 && p[2] < 64 && [0,1].includes(p[3]))) return false;
    state.pieces = rows.map(([type,color,square,promoted]) => ({type,color:color === 0 ? 'white' : 'black',row:Math.floor(square/8),col:square%8,promoted:promoted === 1}));
    delete state.piecesPacked;
    return true;
  } catch { return false; }
}

// Referências apontam somente para o estado atual ou snapshots anteriores.
export function expandOnlineTimeline(timeline, currentState) {
  const expanded = [];
  for (const entry of Object.values(timeline || {})) {
    if (!entry?.state) { expanded.push(null); continue; }
    const state = { ...entry.state };
    let valid = unpackPieces(state);
    for (const key of histories) {
      const delta = entry.historyDeltas?.[key];
      if (delta) {
        const { base, length, tailLength } = delta;
        const source = base === -1 ? currentState?.[key] : expanded[base]?.state?.[key];
        const tail = delta.tail ?? [];
        if (!Number.isInteger(base) || base < -1 || base >= expanded.length ||
            !Number.isInteger(length) || length < 0 ||
            !Number.isInteger(tailLength) || tailLength < 0 || !Array.isArray(tail) || tail.length !== tailLength ||
            (length > 0 && (!Array.isArray(source) || source.length < length))) { valid = false; break; }
        state[key] = [...(length ? source.slice(0, length) : []), ...tail];
      } else if (Object.hasOwn(entry.historyLengths || {}, key)) {
        const length = entry.historyLengths[key], source = currentState?.[key];
        if (!Number.isInteger(length) || length < 0 ||
            (length > 0 && (!Array.isArray(source) || source.length < length))) { valid = false; break; }
        state[key] = length ? source.slice(0, length) : [];
      }
    }
    expanded.push(valid ? { ply: entry.ply, state } : null);
  }
  return expanded;
}

export function compactOnlineTimeline(timeline, currentState) {
  return timeline.map((entry, index) => {
    if (!entry?.state) return entry;
    const state = { ...entry.state }, historyDeltas = {};
    for (const key of histories) {
      const history = state[key];
      if (!Array.isArray(history)) continue;
      let best = { base: -1, length: 0 };
      // O histórico local de posições pode divergir entre os dois clientes.
      for (const base of [-1, index - 1, index - 2].filter((v, i) => v >= -1 && (i === 0 || v >= 0))) {
        const source = base === -1 ? currentState?.[key] : timeline[base]?.state?.[key];
        if (!Array.isArray(source)) continue;
        let length = 0;
        while (length < history.length && length < source.length &&
          (history[length] === source[length] || samePublishedState(history[length], source[length]))) length++;
        if (length > best.length) best = { base, length };
      }
      const tail = history.slice(best.length);
      const delta = { ...best, tailLength: tail.length, ...(tail.length ? { tail } : {}) };
      if (history.length && JSON.stringify(delta).length >= JSON.stringify(history).length) continue;
      historyDeltas[key] = delta;
      delete state[key];
    }
    return Object.keys(historyDeltas).length ? { ply: entry.ply, state, historyDeltas } : entry;
  });
}

// Formato incremental: referências estáveis a snapshots anteriores, nunca ao estado futuro.
export function appendCompactOnlineTimeline(timeline, previousState, previousPly, state, ply) {
  let entries = Object.values(timeline || {});
  const stable = entries.every(entry => entry?.state && !entry.historyLengths &&
    Object.values(entry.historyDeltas || {}).every(delta => delta.base !== -1 || delta.length === 0));
  if (!stable) {
    const expanded = expandOnlineTimeline(entries, previousState);
    if (expanded.some(entry => !entry?.state)) return null;
    entries = [];
    for (const entry of expanded) entries.push(encodeStableEntry(entry, entries.length, expanded));
  }
  // Valida todas as referências sem materializar os históricos completos.
  const lengths = [];
  for (const entry of entries) {
    if (!entry?.state) return null;
    const sizes = {};
    for (const key of histories) {
      const delta = entry.historyDeltas?.[key];
      if (!delta) { sizes[key] = Array.isArray(entry.state[key]) ? entry.state[key].length : 0; continue; }
      const {base,length,tailLength} = delta, tail = delta.tail ?? [];
      if (!Number.isInteger(base) || base < -1 || base >= lengths.length ||
          !Number.isInteger(length) || length < 0 || !Number.isInteger(tailLength) || tailLength < 0 ||
          !Array.isArray(tail) || tail.length !== tailLength || (length > 0 && (base < 0 || lengths[base][key] < length))) return null;
      sizes[key] = length + tailLength;
    }
    lengths.push(sizes);
  }
  // Resolve apenas as cadeias necessárias, compartilhando prefixos durante esta operação.
  const memo = new Map();
  function resolve(index, key) {
    const id = `${index}:${key}`;
    if (memo.has(id)) return memo.get(id);
    const chain = [];
    let cursor = index, value;
    while (true) {
      const k = `${cursor}:${key}`;
      if (memo.has(k)) { value = memo.get(k); break; }
      const entry = entries[cursor], delta = entry?.historyDeltas?.[key];
      if (!entry?.state) return null;
      if (!delta) { value = entry.state[key] ?? []; break; }
      const {base,length,tailLength} = delta, tail = delta.tail ?? [];
      if (!Number.isInteger(base) || base < -1 || base >= cursor || !Number.isInteger(length) || length < 0 ||
          !Number.isInteger(tailLength) || tailLength < 0 || !Array.isArray(tail) || tail.length !== tailLength) return null;
      chain.push({length,tail});
      if (!length) { value = []; break; }
      if (base < 0) return null;
      cursor = base;
    }
    if (!Array.isArray(value)) return null;
    // Uma única cópia mutável para resolver a cadeia inteira.
    value = value.slice();
    for (let i = chain.length - 1; i >= 0; i--) {
      const {length,tail} = chain[i];
      if (length > value.length) return null;
      value.length = length;
      for (const item of tail) value.push(item);
    }
    memo.set(id,value);
    return value;
  }
  function append(entry) {
    const index = entries.length;
    const bases = [];
    for (let i = Math.max(0,index-2); i < index; i++) {
      const histories = {};
      for (const key of ['moveHistory','positionHistory']) {
        histories[key] = resolve(i,key);
        if (histories[key] === null) return false;
      }
      bases[i] = {state:histories};
    }
    entries.push(encodeStableEntry(entry,index,bases));
    return true;
  }
  if (previousState && !entries.some(entry => entry.ply === previousPly) && !append({ply:previousPly,state:previousState})) return null;
  return append({ply,state}) ? entries : null;
}

function encodeStableEntry(entry,index,bases) {
  const state = {...entry.state}, historyDeltas = {};
  packPieces(state);
  for (const key of histories) {
    const history = state[key];
    if (!Array.isArray(history)) continue;
    let best = {base:-1,length:0};
    for (let base = Math.max(0,index-2); base < index; base++) {
      const source = bases[base]?.state?.[key];
      if (!Array.isArray(source)) continue;
      let length = 0;
      while (length < history.length && length < source.length && samePublishedState(history[length],source[length])) length++;
      if (length > best.length) best = {base,length};
    }
    const tail = history.slice(best.length);
    historyDeltas[key] = {...best,tailLength:tail.length,...(tail.length ? {tail} : {})};
    delete state[key];
  }
  return {ply:entry.ply,state,historyDeltas};
}
