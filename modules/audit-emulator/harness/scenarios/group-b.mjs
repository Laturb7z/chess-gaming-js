import assert from 'node:assert/strict';
import {start,setup,call,raw,publish,read,waitForShimEvent,waitReconnected,waitConnection,diagnostics,sleep,verify,pass} from './common.mjs';
import {samePublishedState} from '../../../../src/script/systems/onlinePublication.js';

// B3-pre-sdk é um controle de fronteira distinto de B3-browser (ACK real perdido).
// O antigo B3 ficou INCONCLUSIVE: não comprovava envio em voo. Não converte
// essa evidência histórica em PASS de uncertain; testa somente a entrada real.
async function runB3(ctx){
  const {s,room}=await start(ctx);
  const mark=(await diagnostics(ctx)).length;
  const shimMark=(await call(ctx,'white',{type:'shim-events'})).events.length;
  await call(ctx,'white',{type:'arm-transaction-gate'});
  const pending=raw(ctx,'white',{type:'publish',state:s[1],round:0,origin:'integrated-audit'}).then(reply=>({reply}),error=>({error:String(error)}));
  let entered=false, offline=null, connected=false;
  try {
    entered=await waitForShimEvent(ctx,'white',e=>e.event==='transaction-gate-wait');
    if(entered){
      await call(ctx,'white',{type:'set-offline'});
      offline=await waitConnection(ctx,'white',false,mark);
      await call(ctx,'white',{type:'release-transaction-gate'});
      await sleep(500);
    }
  } finally {
    await call(ctx,'white',{type:'release-transaction-gate'});
    await call(ctx,'white',{type:'set-online'});
  }
  if(offline!==null)connected=await waitReconnected(ctx,'white',offline);
  const settled=await pending;
  assert(!settled.error,settled.error);assert(settled.reply.ok,JSON.stringify(settled.reply));
  const after=await read(ctx);
  const reply=settled.reply;
  if(reply.result==='committed')verify(room,after,s[1],'white');
  if(reply.result==='rejected')assert(samePublishedState(room.match,after.match));
  const trace=(await call(ctx,'white',{type:'shim-events'})).events.slice(shimMark);
  const diag=(await diagnostics(ctx)).slice(mark);
  const gate=trace.findIndex(e=>e.event==='transaction-gate-wait');
  const release=trace.findIndex((e,i)=>i>gate&&e.event==='transaction-gate-released-by-caller');
  const passed=trace.findIndex((e,i)=>i>release&&e.event==='transaction-gate-passed');
  const sdk=trace.findIndex((e,i)=>i>passed&&e.event==='transaction-sdk-start');
  const disconnected=diag.find(e=>e.event==='connection-state'&&e.connected===false);
  const publication=diag.find(e=>e.event==='publish-start'&&e.nextPly===1&&e.roomCode===room.code);
  const completed=diag.find(e=>e.event==='publish-end'&&e.pubId===publication?.pubId);
  const correlated=publication&&completed&&trace[gate-1]?.event==='transaction-entry'&&trace[gate-1].data.path.endsWith('/rooms/'+room.code)&&publication.timestamp<=trace[gate].t&&completed.timestamp>=trace[sdk]?.t&&completed.classification===reply.result;
  const evidence={result:reply.result,cause:reply.detail?.cause,gate:trace[gate]?.t,release:trace[release]?.t,sdk:trace[sdk]?.t,disconnected:disconnected?.timestamp,ply:after.match?.ply,correlated:!!correlated};
  console.log('[B3-pre-sdk]',JSON.stringify(evidence));
  if(!entered||offline===null||!connected||gate<0||release<=gate||passed<=release||sdk<=passed||!disconnected||!correlated||disconnected.timestamp>trace[sdk].t)return {status:'inconclusive',detail:'Janela pré-SDK ou reconexão não comprovada: '+JSON.stringify(evidence)};
  if(reply.result==='rejected'){
    assert.equal(after.match.ply,room.match.ply);assert(samePublishedState(room.match,after.match));
    return pass('Controle pré-SDK: fluxo rejeitado e match preservado. Não demonstra uncertain em voo. '+JSON.stringify(evidence));
  }
  if(reply.result==='uncertain'){
    const verdict=await call(ctx,'white',{type:'reconcile',detail:{...reply.detail,uncertain:true}});
    assert.notEqual(verdict.result.outcome,'recovered');
    assert.notEqual(verdict.result.outcome,'invalidate');
    assert(['blocked','confirmed','confirmed-advanced','foreign-outcome'].includes(verdict.result.outcome));
    if(verdict.result.outcome==='confirmed')verify(room,await read(ctx),s[1],'white');
    if(verdict.result.outcome==='blocked'&&after.match.ply===0)assert(samePublishedState(room.match,after.match));
    return pass('SDK retornou uncertain; reconciliação: '+JSON.stringify({outcome:verdict.result.outcome,reason:verdict.result.reason,ply:after.match.ply}));
  }
  return {status:'inconclusive',detail:'SDK retornou '+reply.result+' após desconexão na entrada (antes da chamada SDK); caminho uncertain não exercitado.'};
}
async function runB4(ctx,induceInstability){
  const {s,room}=await start(ctx);
  const mark=(await diagnostics(ctx)).length;
  await call(ctx,'white',{type:'arm-read-gate'});
  const pending=raw(ctx,'white',{type:'reconcile',detail:{initial:room,nextPly:1,proposedState:s[1],cause:'permission-denied'}}).then(reply=>({reply}),error=>({error:String(error)}));
  let held=false, observed=!induceInstability;
  try {
    held=await waitForShimEvent(ctx,'white',e=>e.event==='get-delivery-held');
    if(held&&induceInstability){
      await call(ctx,'white',{type:'set-offline'});
      const offline=await waitConnection(ctx,'white',false,mark);
      await call(ctx,'white',{type:'set-online'});
      observed=offline!==null&&await waitReconnected(ctx,'white',offline);
    }
  } finally {
    await call(ctx,'white',{type:'set-online'});
    await call(ctx,'white',{type:'release-read-gate'});
  }
  const settled=await pending;
  assert(!settled.error,settled.error);assert(settled.reply.ok,JSON.stringify(settled.reply));
  assert(samePublishedState(room.match,(await read(ctx)).match));
  if(!held||!observed)return {status:'inconclusive',detail:'Janela ou sequência de conectividade não comprovada'};
  const result=settled.reply.result;
  const diag=(await diagnostics(ctx)).slice(mark);
  const event=diag.filter(e=>e.event.startsWith('reconciliation-')).at(-1);
  if(induceInstability){assert.equal(result.outcome,'blocked');assert.equal(result.reason,'conectividade-insuficiente');assert.equal(event?.connectivitySufficient,false);}
  else {assert(!diag.some(e=>e.event==='connection-state'&&e.connected===false));assert.equal(result.outcome,'recovered');assert.equal(event?.connectivitySufficient,true);}
  return pass('Leitura real retida; resultado '+result.outcome+'; conectividade suficiente='+event.connectivitySufficient);
}

export const groupBScenarios=[
{id:'B1',group:'B',classification:'real-read',label:'Reconciliação sem contexto',async run(ctx){await setup(ctx);const r=await call(ctx,'white',{type:'reconcile',detail:null});assert.equal(r.result.outcome,'blocked');assert.equal(r.result.reason,'reconciliacao-sem-contexto');return pass(r.result.reason);}},
{id:'B2',group:'B',classification:'synthetic-injection',label:'Uncertain com causa residual e contexto válido',async run(ctx){const {s,room}=await start(ctx);const detail={initial:room,nextPly:1,proposedState:s[1],cause:'permission-denied',uncertain:true};const r=await call(ctx,'white',{type:'reconcile',detail});assert.equal(r.result.outcome,'blocked');assert.equal(r.result.reason,'inconclusivo');const control=await call(ctx,'white',{type:'reconcile',detail:{...detail,uncertain:false}});assert.equal(control.result.outcome,'recovered');return pass('Uncertain bloqueado; controle definitivo recuperável (entrada sintética)');}},

{id:'B3-pre-sdk',group:'B',classification:'pre-sdk-disconnect-real-operations',label:'Controle de desconexão antes da chamada SDK (não equivale a B3-browser em voo)',run:runB3},
{id:'B4',group:'B',classification:'synthetic-sync-real-operations',label:'Mudança de conectividade durante entrega de leitura',run:ctx=>runB4(ctx,true)},
{id:'B4-controle',group:'B',classification:'real-read',label:'Controle sem instabilidade',run:ctx=>runB4(ctx,false)}
];
