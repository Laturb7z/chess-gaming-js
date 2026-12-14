import assert from 'node:assert/strict';
import {auditRulesMode} from '../rules-mode.mjs';
import {start,publish,read,verify,call,pass,waitConfirmed} from './common.mjs';
import {adminOperation} from './group-d.mjs';
import {typeProbes} from './phase2b-probes.mjs';
import {samePublishedState} from '../../../../src/script/systems/onlinePublication.js';
const baseline=auditRulesMode()==='phase2a';
const adminRead=code=>adminOperation(code,async ref=>(await ref.once('value')).val());
// Cada prova usa sala distinta; a fase anterior deve aceitar exatamente a mesma escrita.
export const groupFScenarios=typeProbes.map(([id,path,value])=>({id,group:'F',classification:'schema-phase2b-differential',label:path,async run(ctx){
 const {room}=await start(ctx);
 const r=await call(ctx,'white',{type:'raw-write',path,mode:'set',value});
 assert.equal(r.denied,!baseline,JSON.stringify(r));
 assert.deepEqual(r.after,baseline?value:r.before);
 if(baseline)assert.notDeepEqual(r.before,value);
 const after=await adminRead(room.code);let target=after;
 for(const key of path.split('/'))target=target?.[key];
 assert.deepEqual(target??null,baseline?value:r.before);
 return pass('Decisão diferencial e leitura administrativa independente conferidas.');
}}));
groupFScenarios.push({id:'F9',group:'F',classification:'schema-phase2b-publication',label:'Publicação com campo desconhecido no registro do lance',async run(ctx){
 const {s,room}=await start(ctx);const state=structuredClone(s[1]);state.moveHistory[0].auditInvalidField=true;
 const r=await publish(ctx,'white',state);assert.equal(r.result,baseline?'committed':'rejected',JSON.stringify(r));
 if(baseline){const after=await waitConfirmed(ctx,state);verify(room,after,state,'white');assert.equal((await adminRead(room.code)).match.state.moveHistory[0].auditInvalidField,true);}
 else assert(samePublishedState((await adminRead(room.code)).match,room.match));
 return pass('Resultado da transação e estado persistido conferidos.');
}},{id:'F10',group:'F',classification:'schema-phase2b-legacy-positive',label:'Snapshot completo e historyLengths legado, seguido de publicação',async run(ctx){
 const {s,room}=await start(ctx);
 const legacy={ply:0,state:room.match.state,historyLengths:{moveHistory:0}};
 const r=await call(ctx,'white',{type:'raw-write',path:'match/timeline/0',mode:'set',value:legacy});assert(!r.denied,JSON.stringify(r));assert.deepEqual(r.after,legacy);
 assert.deepEqual((await adminRead(room.code)).match.timeline[0],legacy);
 const result=await publish(ctx,'white',s[1]);assert.equal(result.result,'committed',JSON.stringify(result));const first=await waitConfirmed(ctx,s[1]);verify(room,first,s[1],'white');
 assert.equal((await publish(ctx,'black',s[2])).result,'committed');verify(first,await waitConfirmed(ctx,s[2]),s[2],'black');
 return pass('Formato legado aceito, convertido pelo compactador e dois lances confirmados.');
}});
// Dados históricos contaminados devem ser preparados por administrador local; nunca em produção.
export const legacyPhase2Scenarios=[['F11','auditInvalidField',true],['F12','checkmateTitle',123]].map(([id,key,value])=>({id,group:'F',classification:'schema-phase2-legacy-remediation',label:'Recuperação seletiva de snapshot legado: '+key,async run(ctx){
 const {s,room}=await start(ctx);const original=await adminRead(room.code);const path='match/timeline/0/state/'+key;
 assert(!Object.hasOwn(original.match.timeline[0].state,key));
 await adminOperation(room.code,ref=>ref.child(path).set(value));
 const polluted=structuredClone(original.match);polluted.timeline[0].state[key]=value;
 assert.deepEqual((await adminRead(room.code)).match,polluted);
 const denied=await publish(ctx,'white',s[1]);assert.equal(denied.result,'rejected',JSON.stringify(denied));
 assert.deepEqual((await adminRead(room.code)).match,polluted);
 await adminOperation(room.code,ref=>ref.child(path).remove());
 assert.deepEqual((await adminRead(room.code)).match,original.match);
 const retry=await publish(ctx,'white',s[1]);assert.equal(retry.result,'committed',JSON.stringify(retry));verify(room,await waitConfirmed(ctx,s[1]),s[1],'white');
 return pass('Contaminação persistida, rejeição, limpeza exclusivamente do campo e retomada na mesma sala.');
}}));
