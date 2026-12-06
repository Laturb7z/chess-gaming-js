import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartPosition,legalMoves,advance,boardOutcome} from '../../src/script/core/moveValidator.js';
import {insufficientSequence} from './insufficient-sequence.mjs';
import {lateIds} from './scenarios-late.mjs';
const coord=([r,c])=>String.fromCharCode(97+c)+(8-r);
test('D4: sequência de 34 lances legais, rei preto isolado, brancas na vez',()=>{
 let pos=createStartPosition();for(const uci of insufficientSequence){assert.equal(boardOutcome(pos).over,false);const legal=legalMoves(pos).filter(m=>coord(m.from)+coord(m.to)===uci&&!m.promo&&!m.castle);assert.equal(legal.length,1,uci);pos=advance(pos,legal[0]);}
 assert.equal(pos.ply,34);assert.equal(pos.turn,'white');assert.equal(boardOutcome(pos).over,false);assert.deepEqual(pos.board.flat().filter(p=>p?.c==='black').map(p=>p.k),['K']);assert(pos.board.flat().some(p=>p?.c==='white'&&['Q','R','P'].includes(p.k)));
});
test('identificadores das fases 5/6 são únicos',()=>{assert.equal(lateIds.length,18);assert.equal(new Set(lateIds).size,18);});

import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const previousIds=Array.from({length:13},(_,i)=>'PB'+String(i+1).padStart(2,'0')).concat('F2-normal','F3-offset','F3-read','F3-rejection','F3-rejection-gate','F3-connectivity','C1-recovery','C5-click-drag-premove','D1-timeout-blocked','D2-pgn-blocked','D2-archive-D3-convergence-D5-reconnect','C1-premove-clear','C5-promotion-castling','D5-duplicate-delivery');
test('consolidador: 45 cenários, faltas explícitas, falhas e duplicatas não aprovadas',()=>{
 const dir=mkdtempSync(join(tmpdir(),'browser-audit-merge-'));try{
  mkdirSync(join(dir,'artifacts'));
  const save=(name,results)=>writeFileSync(join(dir,'artifacts',name+'.json'),JSON.stringify({results,violations:[]}));
  const ids=[...previousIds,...lateIds];assert.equal(ids.length,45);
  save('PB05',[{id:'PB05',status:'PASS'}]);save('PB06',[{id:'PB06',status:'PASS'}]);
  const all=ids.filter(id=>!['PB05','PB06'].includes(id)).map(id=>({id,status:'PASS'}));
  const check=(rows,code,codes=['0','0','2'])=>{save('report',rows);const r=spawnSync(process.execPath,[fileURLToPath(new URL('./merge-reports.mjs',import.meta.url)),...codes],{cwd:dir,encoding:'utf8'});assert.equal(r.status,code,r.stderr);return JSON.parse(readFileSync(join(dir,'artifacts','combined.json'),'utf8'));};
  assert.equal(check(all,0).counts.PASS,45);
  assert.equal(check(all.slice(0,-1),2).counts.NOT_EXECUTABLE,1);
  assert.equal(check(all.map(r=>r.id==='C2-restore-failure'?{...r,status:'NOT_EXECUTABLE'}:r),2).counts.NOT_EXECUTABLE,1);
  assert.equal(check(all.map(r=>r.id==='C4.2-snapshot-order'?{...r,status:'FAIL'}:r),1).counts.FAIL,1);
  assert.equal(check([...all,all[0]],1).duplicates.length,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

import {isObsoleteRoomRound} from '../../src/script/systems/onlineLobby.js';
test('C6: rodada anterior é obsoleta; mesma rodada, nova rodada e primeira observação são aceitas',()=>{
 assert.equal(isObsoleteRoomRound(1,0),true);
 assert.equal(isObsoleteRoomRound(3,1),true);
 assert.equal(isObsoleteRoomRound(1,undefined),true);
 assert.equal(isObsoleteRoomRound(1,1),false);
 assert.equal(isObsoleteRoomRound(1,2),false);
 assert.equal(isObsoleteRoomRound(null,0),false);
 assert.equal(isObsoleteRoomRound(0,0),false);
});
test('D4: mate do louco é sequência legal e termina 0-1',()=>{
 let pos=createStartPosition();for(const uci of ['f2f3','e7e5','g2g4','d8h4']){assert.equal(boardOutcome(pos).over,false);const legal=legalMoves(pos).filter(m=>coord(m.from)+coord(m.to)===uci&&!m.promo&&!m.castle);assert.equal(legal.length,1,uci);pos=advance(pos,legal[0]);}
 assert.deepEqual(boardOutcome(pos),{over:true,result:'0-1',reason:'checkmate'});
});
