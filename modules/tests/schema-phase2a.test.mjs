import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {captureGameState} from '../../src/script/systems/gameState.js';
import {appendCompactOnlineTimeline,compactOnlineTimeline,expandOnlineTimeline} from '../../src/script/systems/onlineTimeline.js';
import {auditRulesMode} from '../audit-emulator/harness/rules-mode.mjs';
const load=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const raw=load('../audit-emulator/fixtures/database.rules.phase2a.json'), phase1Raw=load('../audit-emulator/fixtures/database.rules.phase1.json');
const rules=JSON.parse(raw),phase1=JSON.parse(phase1Raw);
const match=rules.rules.rooms.$roomId.match, old=phase1.rules.rooms.$roomId.match;
const state=captureGameState({chessboard:{querySelectorAll:()=>[{dataset:{type:'King-W',row:'7',col:'4'},classList:{contains:x=>x==='white'}}]},currentPlayer:'white',currentPlayer2:'black',positionHistory:['initial'],moveHistory:[],gameOver:false});
const keys=node=>Object.keys(node).filter(k=>!k.startsWith('.')&&!k.startsWith('$')).sort();
function unknowns(rule,value,path=''){
 if(value===null||typeof value!=='object')return [];
 return Object.entries(value).flatMap(([k,v])=>{
  if(v===null||v===undefined)return [];
  const sub=rule[k]??rule.$entry??rule.$other;
  if(!sub)return [];
  if(sub['.validate']==='false')return [path+'/'+k];
  return unknowns(sub,v,path+'/'+k);
 });
}
test('Fase 2A: identidade da base, cópias e escopo exato',()=>{
 assert.equal(createHash('sha256').update(phase1Raw).digest('hex'),'55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1');
 assert.equal(createHash('sha256').update(raw).digest('hex'),'0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed');
 const copy=structuredClone(rules);copy.rules.rooms.$roomId.match.state=old.state;copy.rules.rooms.$roomId.match.timeline=old.timeline;assert.deepEqual(copy,phase1);
 assert.deepEqual(match.state.gameOver,old.state.gameOver);
 assert.equal(match.timeline.$entry['.validate'],old.timeline.$entry['.validate']);
});
test('29 campos do produtor real; piecesPacked exclusivamente no replay',()=>{
 assert.equal(Object.keys(state).length,29);assert.deepEqual(keys(match.state),Object.keys(state).sort());
 assert.deepEqual(keys(match.timeline.$entry.state),[...Object.keys(state),'piecesPacked'].sort());
 assert.deepEqual(unknowns(match.state,state),[]);assert.deepEqual(unknowns(match.state,{...state,piecesPacked:'[]'}),['/piecesPacked']);
});
test('snapshots completos, historyLengths legado, deltas antigos e incrementais',()=>{
 const next={...state,moveHistory:[{color:'white',san:'e4',notation:'e4'}],positionHistory:['initial','next']};
 const full=[{ply:0,state},{ply:1,state:next}];
 const incremental=appendCompactOnlineTimeline(appendCompactOnlineTimeline([],null,null,state,0),state,0,next,1);
 const legacy=[{ply:0,state:{...state,positionHistory:undefined,moveHistory:undefined},historyLengths:{moveHistory:0,positionHistory:1}}];
 for(const entries of [full,legacy,compactOnlineTimeline(full,next),incremental])assert.deepEqual(unknowns(match.timeline,entries),[]);
 assert(incremental.every(e=>e.state.piecesPacked));assert.deepEqual(expandOnlineTimeline(incremental,next),full);
});
test('campos desconhecidos em todos os registros fechados',()=>{
 const delta={base:-1,length:0,tailLength:0};
 const clean={ply:0,state:{gameOver:false},historyLengths:{moveHistory:0},historyDeltas:{moveHistory:{...delta},positionHistory:{...delta}}};
 for(const path of [[],['state'],['historyLengths'],['historyDeltas'],['historyDeltas','moveHistory'],['historyDeltas','positionHistory']]){
  const entry=structuredClone(clean);let n=entry;for(const part of path)n=n[part];n.auditInvalidField=true;
  assert.deepEqual(unknowns(match.timeline,[entry]),['/0/'+[...path,'auditInvalidField'].join('/')]);assert.deepEqual(unknowns(old.timeline,[entry]),[]);
 }
 assert.deepEqual(unknowns(match.state,{auditInvalidField:true}),['/auditInvalidField']);
});
test('modos de regras não confundem baseline original com Fase 1',()=>{
 assert.equal(auditRulesMode({}),'corrected');assert.equal(auditRulesMode({AUDIT_RULES_FILE:'original'}),'original');assert.equal(auditRulesMode({AUDIT_RULES_FILE:'phase1',AUDIT_PHASE1_BASELINE:'1'}),'phase1');assert.throws(()=>auditRulesMode({AUDIT_PHASE1_BASELINE:'1'}));assert.throws(()=>auditRulesMode({AUDIT_RULES_FILE:'x',AUDIT_PHASE1_BASELINE:'0'}));
});
