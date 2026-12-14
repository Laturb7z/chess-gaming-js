import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {states} from '../audit-emulator/harness/scenarios/common.mjs';
import {typeProbes} from '../audit-emulator/harness/scenarios/phase2b-probes.mjs';
import {auditRulesMode} from '../audit-emulator/harness/rules-mode.mjs';
import {captureGameState} from '../../src/script/systems/gameState.js';
import {appendCompactOnlineTimeline,expandOnlineTimeline} from '../../src/script/systems/onlineTimeline.js';
const load=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const raw=load('../../database.rules.json'),base=load('../audit-emulator/fixtures/database.rules.phase2a.json');
const rules=JSON.parse(raw),old=JSON.parse(base),match=rules.rules.rooms.$roomId.match;
// Interpretador local de .validate; elimina null/coleções vazias como RTDB.
function normalize(v){if(v==null)return null;if(typeof v!=='object')return v;const entries=Object.entries(v).map(([k,x])=>[k,normalize(x)]).filter(([,x])=>x!==null);return entries.length?Object.fromEntries(entries):null;}
class S{constructor(v){this.v=v??null;}val(){return this.v;}exists(){return this.v!==null;}isNumber(){return typeof this.v==='number';}isBoolean(){return typeof this.v==='boolean';}isString(){return typeof this.v==='string';}child(k){return new S(this.v?.[k]);}hasChildren(keys){return this.v!==null&&typeof this.v==='object'&&(keys?keys.every(k=>this.child(k).exists()):Object.keys(this.v).length>0);}}
function errors(rule,v,prior=v,path=''){
 if(v===null)return [];
 const out=[];if(rule['.validate']&&!new Function('newData','data','return ('+rule['.validate']+')')(new S(v),new S(prior)))out.push(path);
 if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){const sub=rule[k]??rule.$entry??rule.$item??rule.$other;if(sub)out.push(...errors(sub,x,prior?.[k],path+'/'+k));}
 return out;
}
const nodes=(r,room)=>[...errors(r.state,room.match.state,room.match.state,'/match/state'),...errors(r.timeline,room.match.timeline,room.match.timeline,'/match/timeline')];
const baseMatch=old.rules.rooms.$roomId.match;
function fixture(){const [s0]=states();return normalize({match:{state:s0,timeline:appendCompactOnlineTimeline([],null,null,s0,0)}});}
function mutate(room,path,value){const parts=path.split('/');let node=room;for(const key of parts.slice(0,-1))node=node[key]??={};node[parts.at(-1)]=normalize(value);}
test('Fase 2B: fixture da #32, espelho e escopo',()=>{
 assert.equal(createHash('sha256').update(base).digest('hex'),'0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed');assert.equal(raw,load('../audit-emulator/database.rules.json'));
 const copy=structuredClone(rules);copy.rules.rooms.$roomId.match.state=baseMatch.state;copy.rules.rooms.$roomId.match.timeline=baseMatch.timeline;assert.deepEqual(copy,old);
 assert.deepEqual(match.state.gameOver,baseMatch.state.gameOver);assert.equal(match.timeline.$entry['.validate'],baseMatch.timeline.$entry['.validate']);
});
for(const [id,path,value] of typeProbes)test(id+' — diferencial local '+path,()=>{const room=fixture();assert.deepEqual(nodes(match,room),[]);mutate(room,path,value);assert.deepEqual(nodes(baseMatch,room),[]);assert(nodes(match,room).some(e=>e.startsWith('/'+path)));});
test('F9 — registro de lance publicado com campo extra',()=>{const [,s1]=states();s1.moveHistory[0].auditInvalidField=true;const room=normalize({match:{state:s1,timeline:appendCompactOnlineTimeline([],null,null,s1,1)}});assert.deepEqual(nodes(baseMatch,room),[]);assert(nodes(match,room).some(e=>e.endsWith('/auditInvalidField')));});
test('produtor real: peças, captura, relógio, en passant, histórico e campos opcionais',()=>{
 const s=captureGameState({chessboard:{querySelectorAll:()=>[{dataset:{type:'King-W',row:'7',col:'4'},classList:{contains:x=>x==='white'}}]},chessVariant:'chess960',chess960Position:959,currentPlayer:'white',currentPlayer2:'black',enPassantTarget:{row:2,col:4,pawnRow:3,pawnCol:4},moveHistory:[{color:'black',notation:'e5',san:null}],capturedPieces:{white:[{type:'Pawn-B',image:'local.png'}],black:[]},positionHistory:['initial','next'],gameOver:false,gameResult:'*',gameRound:1,clockState:{remainingTime:{white:1000.5,black:0},clockRunning:true,activePlayer:'white',incrementTime:0}});
 assert.deepEqual(errors(match.state,normalize(s)),[]);assert.deepEqual(errors(match.timeline,normalize([{ply:1,state:s,historyLengths:{moveHistory:1}}])),[]);
 const timeline=appendCompactOnlineTimeline([],null,null,s,1);assert.deepEqual(errors(match.timeline,normalize(timeline)),[]);assert.deepEqual(expandOnlineTimeline(timeline,s),[{ply:1,state:s}]);
});
test('F10: formatos completo, legado e incremental; transições terminais históricas não são monotônicas',()=>{
 const [s0,s1,s2]=states();let t=appendCompactOnlineTimeline([],null,null,s0,0);t=appendCompactOnlineTimeline(t,s0,0,s1,1);t=appendCompactOnlineTimeline(t,s1,1,s2,2);assert.deepEqual(errors(match.timeline,normalize(t)),[]);
 assert.deepEqual(errors(match.timeline,normalize([{ply:0,state:s0,historyLengths:{moveHistory:0}},{ply:1,state:{...s1,gameOver:true,gameResult:'1-0'}}])),[]);
 assert.deepEqual(errors(match.timeline.$entry.state,normalize(s0),normalize({...s0,gameOver:true})),[]);
 assert(errors(match.state,normalize(s0),normalize({...s0,gameOver:true})).includes('/gameOver'));
});
test('rejeita escalares em mapas e tipos inválidos, preserva ausência de opcionais',()=>{
 for(const k of ['pieces','moveHistory','positionHistory','capturedPieces','clockState','enPassantTarget'])assert(errors(match.state,{[k]:true}).length,k);
 for(const k of ['historyLengths','historyDeltas','state'])assert(errors(match.timeline.$entry,{ply:0,state:{gameOver:false},[k]:true}).length,k);
 assert.deepEqual(errors(match.state,{gameOver:false}),[]);
});
test('modo Fase 2A explícito e incompatibilidades',()=>{assert.equal(auditRulesMode({AUDIT_RULES_FILE:'x',AUDIT_PHASE2A_BASELINE:'1'}),'phase2a');assert.throws(()=>auditRulesMode({AUDIT_PHASE2A_BASELINE:'1'}));assert.throws(()=>auditRulesMode({AUDIT_RULES_FILE:'x',AUDIT_PHASE2A_BASELINE:'1',AUDIT_PHASE1_BASELINE:'1'}));});
