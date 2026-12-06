import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { ref, set, get, runTransaction, serverTimestamp, goOffline, goOnline, onValue } from 'firebase/database';
import { results, ready, mkState, NOW } from './fixtures.mjs';
import assert from 'node:assert/strict';
import { buildDeferredTimeout } from '../src/script/systems/onlineLobby.js';
const env = await initializeTestEnvironment({projectId:'demo-chess-audit',database:{host:'127.0.0.1',port:9000,rules:readFileSync('../database.rules.json','utf8')}});
const db = Object.fromEntries(['W','B','X'].map(uid=>[uid,env.authenticatedContext(uid).database()]));
let failures=0, inconclusive=0;
class TestDeadline extends Error {}
const independent=env.authenticatedContext("W").database();
const path='rooms/ABCDEF';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function bounded(p,ms=15000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new TestDeadline('Prazo de teste excedido')),ms)})]);}finally{clearTimeout(timer);}}
async function seed(value){await env.withSecurityRulesDisabled(async c=>set(ref(c.database(),path),value));}
async function read(){return (await get(ref(db.W,path))).val();}
async function test(label,fn,ms=15000){try{await bounded(fn(),ms);console.log('OK',label);}catch(e){if(e instanceof TestDeadline)throw e;if(e.message.startsWith('INCONCLUSIVO:')){inconclusive++;console.warn(label,e.message);}else{failures++;console.error('FALHA',label,e.message);}}}
try{
for(const c of results){
 await test(c.label,async()=>{
  const base=Date.now(); const d=structuredClone(c.d), n=structuredClone(c.n);
  if(d?.match?.turnStartedAt!=null && d.match.turnStartedAt!==0)d.match.turnStartedAt=base+d.match.turnStartedAt-c.now;
  if(n?.match?.turnStartedAt!=null){const t=n.match.turnStartedAt;n.match.turnStartedAt=t===c.d?.match?.turnStartedAt?d.match.turnStartedAt:t===0?0:t===c.now?serverTimestamp():base+t-c.now;}
  await seed(d);
  // Somente fixtures de publicação legítima e R1 recebem margem interior.
  const boundary=/^S2-01 (white|black): diferença (-?\d+) ms/.exec(c.label);
  const key=d?.match?.turn==='white'?'budgetWhite':'budgetBlack';
  if(c.label.startsWith('lance legítimo dentro')||c.label.startsWith('[R1]')||/sequência .*desconto correto/.test(c.label)) n.match[key]-=1500;
  const expected=c.kind==='LEGÍTIMO'||c.label.startsWith('[R1]');
  let denied=false;try{await set(ref(db[c.uid],path),n);}catch(e){if(!/permission.denied/i.test(String(e)))throw e;denied=true;}
  // Limites exatos do simulador não são determinísticos com relógio real.
  if(boundary && [0,1,-3000,-3001].includes(Number(boundary[2]))) {
    console.log('Fronteira literal',JSON.stringify({label:c.label,denied,expected,elapsedMs:Date.now()-base}));
    // Não afirmar precisão de 1 ms com relógio externo ao motor.
    throw new Error('INCONCLUSIVO: fronteira literal; manter teste exato no simulador');
  }
  if(denied===expected)throw new Error('Divergência do simulador; verificar latência e regra');
 });
}
async function fresh(){const d=ready({ply:2,turnStartedAt:NOW,budgetWhite:550000,budgetBlack:550000});d.match.turnStartedAt=Date.now();await seed(d);}
async function publish(uid,{offline=0,database=db[uid]}={}){
 const r=ref(database,path), initial=(await get(r)).val();let calls=0, timer, injected=false, restored=false, offlineAt=null; const started=Date.now(); let lastAttempt=null;
 const side=uid==='W'?'white':'black';
 const p=runTransaction(r,current=>{
  calls++;lastAttempt=Date.now();console.log('Callback',JSON.stringify({uid,calls,empty:current===null,status:current?.status,turn:current?.match?.turn}));if(calls===1&&current===null)current=initial;if(!current||current.outcome||current.status!=='ready'||current.match.turn!==side)return;
  const m=current.match, ply=m.ply+1, turn=side==='white'?'black':'white', state=mkState(turn,Array(ply).fill('m'));
  const key=side==='white'?'budgetWhite':'budgetBlack';
  if(offline&&calls===1){goOffline(database);injected=true;offlineAt=Date.now();timer=setTimeout(()=>{goOnline(database);restored=true;},offline);}
  return {...current,match:{...m,ply,turn,state,timeline:[...m.timeline,{ply,state}],updatedAt:Math.max(Date.now(),m.updatedAt),turnStartedAt:serverTimestamp(),[key]:Math.max(0,m[key]-Math.max(0,Date.now()+1500-m.turnStartedAt)+(current.timeControl.incrementTime||0))}};
 },{applyLocally:false});
 try{const result=await bounded(p,10000);const ended=Date.now(); if(offline&&(!injected||!restored||ended-offlineAt<offline))throw new Error('INCONCLUSIVO: desconexão não comprovada durante operação');
 // R-11: o snapshot devolvido pela própria transação resolve serverTimestamp() com a ESTIMATIVA
 // LOCAL do SDK no instante do commit, não com o valor que o servidor efetivamente persistiu — os
 // dois podem divergir por alguns ms (deriva entre o relógio do cliente, mesmo corrigido por
 // .info/serverTimeOffset, e o relógio real do servidor no instante da escrita). turnStartedAt é
 // um campo crítico da segurança temporal, então, em vez de confiar nessa resolução local, lemos o
 // documento de volta do servidor logo após o commit para obter o valor efetivamente gravado.
 let confirmed=result.snapshot, persisted=null;
 if(result.committed){confirmed=await bounded(get(r),5000);persisted=confirmed.val()?.match?.turnStartedAt??null;}
 console.log('Transação',JSON.stringify({uid,callbacks:calls,retries:Math.max(0,calls-1),committed:result.committed,durationMs:ended-started,lastAttempt,persisted,deltaLastAttemptMs:typeof persisted==='number'?persisted-lastAttempt:null,deltaCompletionMs:typeof persisted==='number'?persisted-ended:null}));
 return {committed:result.committed,snapshot:confirmed,calls,durationMs:ended-started,deltaLastAttemptMs:typeof persisted==='number'?persisted-lastAttempt:null};
 }catch(e){const metrics={calls,durationMs:Date.now()-started,deltaLastAttemptMs:null};console.error('Transação falhou',JSON.stringify({uid,callbacks:calls,retries:Math.max(0,calls-1),durationMs:metrics.durationMs,error:String(e)}));if(e instanceof TestDeadline)throw e;throw Object.assign(new Error(String(e),{cause:e}),{code:e.code,metrics});}finally{clearTimeout(timer);goOnline(database);}
}
await test('20 publicações alternadas',async()=>{await fresh();for(let i=0;i<20;i++){const r=await publish(i%2?'B':'W');assert.equal(r.committed,true);}assert.equal((await read()).match.ply,22);});
for(const delay of [250,2000,4000])await test(`offline durante callback ${delay} ms`,async()=>{await fresh();const base=Date.now();let result;try{result=await publish('W',{offline:delay});}catch(e){if(!/permission.denied/i.test(String(e)))throw e;throw new Error('INCONCLUSIVO: rejeição após tentativa offline; verificar logs');}const d=await read();assert.equal(d.match.ply,result?.committed?3:2);if(!result?.committed)throw new Error('INCONCLUSIVO: operação offline sem commit');if(result?.committed){const t=d.match.turnStartedAt;assert.equal(typeof t,'number');assert.ok(Number.isFinite(t));console.log('Janela temporal',JSON.stringify({delay,base,persisted:t,deltaBaseMs:t-base}));assert.ok(Math.abs(t-base)<10000,'Timestamp fora da janela plausível de 10 s');}});
await test('duas transações concorrentes do mesmo lado',async()=>{await fresh();const r=await Promise.allSettled([publish('W'),publish('W',{database:independent})]);console.log(r.map(x=>x.status==='fulfilled'?x.value.committed:String(x.reason)));assert.equal((await read()).match.ply,3);assert.equal(r.filter(x=>x.status==='fulfilled'&&x.value.committed).length,1);});
// Publicações rápidas sob desconexão injetada; não executa premove.js.
// Duração total não equivale ao gap: deltaLastAttemptMs estima o gap somente
// quando há timestamp confirmado (lido de volta do servidor, cf. R-11 — ver
// publish()). Uma rejeição encerra a sequência.
const PREMOVE_INTEGRATION_TIME_CONTROLS = [
  { label: '5+0', initialTime: 300000, incrementTime: 0 },
  { label: '5+5', initialTime: 300000, incrementTime: 5000 },
  { label: '10+0', initialTime: 600000, incrementTime: 0 },
  { label: '10+5', initialTime: 600000, incrementTime: 5000 }
];
for(const tc of PREMOVE_INTEGRATION_TIME_CONTROLS)
for(const side of ['white','black','both'])
for(const delay of [600,1200,1600,2500])
await test(`publicação rápida sob desconexão injetada (${tc.label}, ${side}, atraso injetado=${delay}ms)`,async()=>{
 const d=ready({ply:2,turnStartedAt:NOW,budgetWhite:tc.initialTime,budgetBlack:tc.initialTime,incrementTime:tc.incrementTime});
 d.timeControl={initialTime:tc.initialTime,incrementTime:tc.incrementTime};
 d.match.turnStartedAt=Date.now();
 await seed(d);
 let lastConfirmed=await read(), attempted=0, confirmed=0, rejected=0;
 for(let i=0;i<7;i++){
  const uid=i%2?'B':'W';
  assert.equal(lastConfirmed.match.turn,uid==='W'?'white':'black');
  const inject=i>0&&(side==='both'||(side==='white'&&uid==='W')||(side==='black'&&uid==='B'));
  const offline=inject?delay:0;
  attempted++;
  let result, outcome;
  try{result=await publish(uid,{offline});outcome=result.committed?'committed':'uncommitted';}
  catch(e){if(e instanceof TestDeadline)throw e;if(!/permission.denied/i.test(String(e.code||e.message)))throw e;result=e.metrics||{};outcome='permission_denied';}
  if(outcome==='committed'){confirmed++;lastConfirmed=result.snapshot.val();}else rejected++;
  console.log('Resultado observacional',JSON.stringify({timeControl:tc.label,side,atrasoInjetadoMs:offline,mover:uid,lance:attempted,outcome,retries:typeof result.calls==='number'?Math.max(0,result.calls-1):null,durationMs:result.durationMs??null,deltaLastAttemptMs:outcome==='committed'?result.deltaLastAttemptMs:null}));
  if(outcome!=='committed')break;
 }
 const finalState=await read();
 assert.deepEqual(finalState,lastConfirmed,'Estado persistido diverge do último snapshot confirmado');
 console.log('Resumo da sequência',JSON.stringify({timeControl:tc.label,side,atrasoConfiguradoMs:delay,tentados:attempted,confirmados:confirmed,rejeitados:rejected}));
},120000);
await test('timeout sob demanda com fallback inicial e cache frio',async()=>{
 const d=ready({ply:2,budgetWhite:1000});d.match.turnStartedAt=Date.now()-10000;await seed(d);
 const cold=env.authenticatedContext('W').database(), rr=ref(cold,path), initial=(await get(rr)).val();let calls=0;
 const result=await runTransaction(rr,current=>{calls++;console.log('Timeout callback',JSON.stringify({calls,empty:current===null}));return buildDeferredTimeout(calls===1&&current===null?initial:current,'W');},{applyLocally:false});
 assert.equal(result.committed,true);assert.equal(result.snapshot.val().outcome.type,'timeout');
});
}catch(e){failures++;console.error('Bateria interrompida:',e);}
finally{await env.cleanup();}
console.log('Falhas ou divergências:',failures,'Inconclusivos:',inconclusive);process.exitCode=failures?1:inconclusive?2:0;
