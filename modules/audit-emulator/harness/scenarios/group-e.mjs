// Fase 2A — provas diferenciais exclusivamente em salas sintéticas locais.
import assert from 'node:assert/strict';
import { auditRulesMode } from '../rules-mode.mjs';
import { start, publish, read, verify, call, pass, waitConfirmed } from './common.mjs';
import { samePublishedState } from '../../../../src/script/systems/onlinePublication.js';
const baseline = auditRulesMode() === 'phase1';
const probes = [
 ['E1','match/state','auditInvalidField'],
 ['E2','match/timeline/0','auditInvalidField'],
 ['E3','match/timeline/0/state','auditInvalidField'],
 ['E4','match/timeline/0/historyDeltas','auditInvalidField'],
 ['E5','match/timeline/0/historyDeltas/moveHistory','auditInvalidField'],
 ['E6','match/timeline/0','historyLengths/auditInvalidField']
];
export const groupEScenarios = probes.map(([id,path,key])=>({
 id, group:'E', classification:'schema-phase2a-differential', label:`${path}/${key}: ${baseline?'aceitação Fase 1':'rejeição Fase 2A'}`,
 async run(ctx){
  await start(ctx);
  const r=await call(ctx,'white',{type:'raw-write',path,mode:'update',value:{[key]:true}});
  assert(r.before && typeof r.before==='object','Nó de controle não existe');
  const expected=structuredClone(r.before);
  const parts=key.split('/');let node=expected;
  for(const part of parts.slice(0,-1))node=node[part]??={};
  assert(!Object.hasOwn(node,parts.at(-1)),'Campo de prova já presente');
  if(baseline)node[parts.at(-1)]=true;
  // Em E6, a construção do esperado não deve criar historyLengths no modo corrigido.
  assert.equal(r.denied,!baseline,JSON.stringify(r));
  assert.deepEqual(r.after,baseline?expected:r.before);
  return pass('Resultado diferencial e persistência conferidos.');
 }
}));
groupEScenarios.push({id:'E7',group:'E',classification:'schema-phase2a-real-publication',label:'Publicação legítima com campo extra no state (transação real)',async run(ctx){
 const {s,room}=await start(ctx);const state={...s[1],auditInvalidField:true};
 const result=await publish(ctx,'white',state);assert.equal(result.result,baseline?'committed':'rejected',JSON.stringify(result));
 if(baseline){const after=await waitConfirmed(ctx,state);verify(room,after,state,'white');assert.equal(after.match.state.auditInvalidField,true);}
 else{const after=await read(ctx,'white');assert(samePublishedState(after.match,room.match),'Publicação rejeitada alterou match');}
 return pass('Publicação e estado resultante conferidos.');
}},{id:'E8',group:'E',classification:'schema-phase2a-positive',label:'Dois lances legítimos com snapshots compactados',async run(ctx){
 const {s,room}=await start(ctx);assert.equal((await publish(ctx,'white',s[1])).result,'committed');const first=await waitConfirmed(ctx,s[1]);verify(room,first,s[1],'white');
 assert.equal((await publish(ctx,'black',s[2])).result,'committed');const second=await waitConfirmed(ctx,s[2]);verify(first,second,s[2],'black');
 const entries=Object.values(second.match.timeline);assert.equal(entries.length,3);assert(entries.every(e=>typeof e.state.piecesPacked==='string'&&e.historyDeltas?.moveHistory));
 return pass('Publicações e timeline compactada confirmadas.');
}});
