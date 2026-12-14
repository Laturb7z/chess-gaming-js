import assert from 'node:assert/strict';
import { compactOnlineTimeline, expandOnlineTimeline } from '../../src/script/systems/onlineTimeline.js';
const moves = Array.from({length:120}, (_,i)=>({san:`move${i}`, detail:'x'.repeat(100)}));
const positions = Array.from({length:121}, (_,i)=>`${i}:${'p'.repeat(80)}`);
const timeline = Array.from({length:121}, (_,ply)=>({ply,state:{pieces:[{type:'King',row:0,col:0}],moveHistory:moves.slice(0,ply),positionHistory:positions.slice(0,ply+1),currentPlayer:ply%2?'black':'white'}}));
const current = timeline.at(-1).state;
const compact = compactOnlineTimeline(timeline,current);
assert.deepEqual(expandOnlineTimeline(JSON.parse(JSON.stringify(compact)),current),timeline);
assert.ok(JSON.stringify(compact).length < JSON.stringify(timeline).length/10);
const changed = {...current,positionHistory:['different']};
assert.deepEqual(expandOnlineTimeline(compactOnlineTimeline(timeline,changed),changed),timeline);
assert.equal(expandOnlineTimeline([{ply:2,state:{},historyLengths:{moveHistory:999}}],current)[0],null);
assert.deepEqual(expandOnlineTimeline(timeline,current),timeline);
console.log('Timeline: round-trip, prefixo divergente, referência inválida e legado OK');
console.log('Bytes sintéticos:',JSON.stringify(timeline).length, '->',JSON.stringify(compact).length);

// Dois clientes com prefixos locais diferentes, alternando publicações.
for (const count of [60, 120, 200, 300]) {
  const entries = Array.from({length:count+1}, (_,ply)=>({ply,state:{pieces:[{type:'King',row:0,col:0}],moveHistory:Array.from({length:ply},(_,i)=>({color:i%2?'black':'white',san:`m${i}`})),positionHistory:Array.from({length:ply+1},(_,i)=>`${i===0?ply%2:i}:${'p'.repeat(1500)}`)}}));
  const current = entries.at(-1).state;
  const encoded = compactOnlineTimeline(entries,current);
  const wire = JSON.parse(JSON.stringify(encoded));
  // Firebase omite coleções vazias; os deltas preservam seus comprimentos.
  assert.deepEqual(expandOnlineTimeline(wire,current),entries);
  const before=Buffer.byteLength(JSON.stringify(entries)), after=Buffer.byteLength(JSON.stringify(encoded));
  assert.ok(after < before/10);
  console.log(`Prefixos alternados ${count}: ${before} -> ${after} bytes`);
}

const {appendCompactOnlineTimeline} = await import('../../src/script/systems/onlineTimeline.js');
for (const count of [100,200,300,500,1000]) {
  const start = performance.now();
  let wire = [], previous;
  const expected = [];
  for (let ply=0;ply<=count;ply++) {
    const state = {pieces:[{type:'King',row:0,col:0}],moveHistory:moves.slice(0,Math.min(ply,120)),positionHistory:Array.from({length:ply+1},(_,i)=>`${i===0?ply%2:i}:${'p'.repeat(100)}`)};
    const next = appendCompactOnlineTimeline(wire,previous,ply-1,state,ply);
    assert.ok(next);
    assert.deepEqual(next.slice(0,-1),wire);
    wire=next; previous=state; expected.push({ply,state});
  }
  assert.deepEqual(expandOnlineTimeline(JSON.parse(JSON.stringify(wire)),previous),expected);
  console.log(`Incremental ${count}: ${Buffer.byteLength(JSON.stringify(wire))} bytes, ${Math.round(performance.now()-start)} ms (sequência inteira)`);
}
const migrated = appendCompactOnlineTimeline(compact,current,120,{...current,positionHistory:[...current.positionHistory,'new']},121);
assert.deepEqual(expandOnlineTimeline(migrated,current).slice(0,121),timeline);
const fullPieces = Array.from({length:32}, (_,i)=>({type:i===0?'Rook-K-white':'Pawn',color:i<16?'white':'black',row:Math.floor(i/8),col:i%8,promoted:i===3}));
const fullState = {...current,pieces:fullPieces};
const packed = appendCompactOnlineTimeline([],null,-1,fullState,120);
assert.ok(packed[0].state.piecesPacked);
assert.deepEqual(expandOnlineTimeline(JSON.parse(JSON.stringify(packed)),fullState),[{ply:120,state:fullState}]);
assert.equal(expandOnlineTimeline([{ply:0,state:{piecesPacked:'bad'}}],fullState)[0],null);
console.log('Peças compactadas:',JSON.stringify(fullPieces).length,'->',JSON.stringify(packed[0].state.piecesPacked).length);
