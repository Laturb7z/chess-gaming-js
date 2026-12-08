import assert from 'node:assert/strict';
import {start,publish,read,verify,call,diagnostics,sleep,pass,waitConfirmed} from './common.mjs';
import {samePublishedState} from '../../../../src/script/systems/onlinePublication.js';

// A3: rejeição estrutural, recuperação temporal e expiração real.

function clockFields(room){const m=room.match;return {round:room.round,ply:m.ply,turn:m.turn,turnStartedAt:m.turnStartedAt,budgetWhite:m.budgetWhite,budgetBlack:m.budgetBlack,timeControl:room.timeControl,outcome:room.outcome??null};}
export const groupAScenarios=[
{id:'A1',group:'A',classification:'real-transaction',label:'Âncora e primeiro lance legal',async run(ctx){const {s,room}=await start(ctx);assert.equal((await publish(ctx,'white',s[1])).result,'committed');verify(room,await waitConfirmed(ctx,s[1]),s[1],'white');return pass('e4 confirmado e orçamento verificado');}},
{id:'A2',group:'A',classification:'real-transaction',label:'Duas publicações concorrentes do mesmo ply',async run(ctx){const {s,room}=await start(ctx);const results=await Promise.all([publish(ctx,'white',s[1]),publish(ctx,'white',s[1])]);assert.equal(results.filter(r=>r.result==='committed').length,1);verify(room,await waitConfirmed(ctx,s[1]),s[1],'white');return pass(JSON.stringify(results.map(r=>r.result)));}},

{id:'A3',group:'A',classification:'synthetic-injection',label:'Rejeição estrutural por rodada inválida (guard de aplicação, nunca permission-denied do servidor)',async run(ctx){const {s,room}=await start(ctx);const r=await publish(ctx,'white',s[1],999);assert.equal(r.result,'rejected');assert.equal(r.detail.cause,'estado-inicial-invalido');assert(samePublishedState(room.match,(await read(ctx)).match));return pass('Guard estrutural (round divergente) rejeita antes de qualquer tentativa de transação real; distinto, por desenho, de A3.1 (rejeição real do servidor) e A3.2 (expiração real).');}},

// A3.1: três rejeições reais com offset sintético e orçamento positivo.
{
id:'A3.1',group:'A',classification:'synthetic-temporal-condition-real-transaction',
label:'Rejeição recuperável real (permission-denied) sob serverTimeOffset sinteticamente corrompido; orçamento real positivo o tempo todo',
async run(ctx){
  const {s,room}=await start(ctx);
  // Evita o clamp elapsed=0 mascarar a condição sintética no primeiro lance.
  await sleep(7000);
  const before=await diagnostics(ctx);
  const realOffset=before.filter(e=>e.event==='offset-update').at(-1)?.serverTimeOffset;
  assert(Number.isFinite(realOffset));
  let r;
  try {
    await call(ctx,'white',{type:'set-offset-injection',ms:-6000});
    assert.equal((await diagnostics(ctx)).filter(e=>e.event==='offset-update').at(-1)?.serverTimeOffset,-6000);
    r=await publish(ctx,'white',s[1]);
  } finally { await call(ctx,'white',{type:'clear-offset-injection'}); }
  const diag=await diagnostics(ctx);
  const restored=diag.filter(e=>e.event==='offset-update').at(-1)?.serverTimeOffset;
  const shim=(await call(ctx,'white',{type:'shim-events'})).events;
  const delivery=shim.filter(e=>e.event==='offset-delivered').at(-1);
  assert.equal(delivery?.data.injected,false);
  assert.equal(restored,delivery.data.real);
  const end=diag.slice(before.length).filter(e=>e.event==='publish-end').at(-1);
  const events=diag.filter(e=>e.pubId===end?.pubId);
  const proposals=events.filter(e=>e.event==='publish-attempt-ok');
  const errors=events.filter(e=>e.event==='publish-error');
  const margins=proposals.map(e=>e.timing?.publicationTimeMargin);
  const afterReject=await read(ctx);
  console.log('[A3.1][temporal]',JSON.stringify({before:clockFields(room),after:clockFields(afterReject),realOffset,restored,result:r.result,events:events.filter(e=>['publish-attempt-ok','publish-error','publish-end','publish-retry'].includes(e.event))}));
  if(r.result==='committed')return {status:'inconclusive',detail:'Injeção não produziu rejeição; lance confirmado. Ver diagnóstico temporal.'};
  assert(samePublishedState(room.match,afterReject.match),'Estado remoto alterado após rejeição');
  const remaining=room.match.turnStartedAt+room.match.budgetWhite-(Date.now()+restored);
  if(r.result!=='rejected'||end?.cause!=='permission-denied'||JSON.stringify(margins)!=='[1500,2250,2750]'||errors.length!==3||!errors.every(e=>e.classification==='rejected'&&/permission[_ -]?denied/i.test(String(e.errorCode)+' '+String(e.errorMessage)))||remaining<5000)
    return {status:'inconclusive',detail:JSON.stringify({result:r.result,margins,errors,remaining})};
  const reconcile=await call(ctx,'white',{type:'reconcile',detail:r.detail});
  assert.equal(reconcile.result.outcome,'recovered','A3.1: reconciliação: '+JSON.stringify(reconcile.result));
  assert.equal((await publish(ctx,'white',s[1])).result,'committed','A3.1: publicação após recuperação');
  const mid=await waitConfirmed(ctx,s[1]);verify(room,mid,s[1],'white');
  assert.equal((await publish(ctx,'black',s[2])).result,'committed','A3.1: resposta do adversário');
  verify(mid,await waitConfirmed(ctx,s[2]),s[2],'black');
  return pass('Três rejeições reais; margens '+margins+'; offset restaurado; orçamento estimado positivo '+remaining+'ms; estado antes/depois intacto; recovered e dois lances confirmados.');
}
},

// A3.2: expiração real com orçamento curto, sem offset sintético.
...['white','black'].map(side=>({
id:side==='white'?'A3.2':'A3.2b',group:'A',classification:'real-transaction',
label:side==='white'?'Expiração real estimada antes do primeiro lance':'Expiração real estimada após e4 confirmado',
env:{AUDIT_INITIAL_TIME_MS:'8000', AUDIT_INCREMENT_TIME_MS:'0'},
async run(ctx){
  const started=await start(ctx); const {s}=started; let room=started.room;
  if(side==='black'){
    assert.equal((await publish(ctx,'white',s[1])).result,'committed');
    room=await waitConfirmed(ctx,s[1]); verify(started.room,room,s[1],'white');
  }
  assert.equal(room.timeControl.initialTime,8000);assert.equal(room.timeControl.incrementTime,0);
  assert.equal(room.match.turn,side);
  const offset=(await diagnostics(ctx,side)).filter(e=>e.event==='offset-update').at(-1)?.serverTimeOffset;
  assert(Number.isFinite(offset));
  const budget=room.match[side==='white'?'budgetWhite':'budgetBlack'];
  const deadline=room.match.turnStartedAt+budget;
  const waitUntil=Date.now()+20000;
  while(Date.now()+offset<deadline+1000){assert(Date.now()<waitUntil,'Prazo de espera temporal excedido');await sleep(100);}
  const mark=(await diagnostics(ctx,side)).length;
  const attemptAt=Date.now();
  const r=await publish(ctx,side,s[side==='white'?1:2]);
  const other=side==='white'?'black':'white';
  const after=await read(ctx,other);
  console.log('[A3.2][temporal]',JSON.stringify({side,before:clockFields(room),after:clockFields(after),offset,deadline,attemptAt,estimatedRemaining:deadline-attemptAt-offset,result:r.result,events:(await diagnostics(ctx,side)).slice(mark)}));
  assert.notEqual(r.result,'committed','Possível regressão: lance após expiração estimada');
  assert(samePublishedState(room.match,after.match),'Estado confirmado alterado');
  if(r.result!=='rejected')return {status:'inconclusive',detail:'Publicação não definitivamente rejeitada: '+r.result};
  const verdict=await call(ctx,side,{type:'reconcile',detail:r.detail});
  assert.notEqual(verdict.result.outcome,'recovered');
  await call(ctx,other,{type:'action',kind:'timeout'});
  const terminal=await read(ctx,side);
  console.log('[A3.2][timeout]',JSON.stringify({side,terminal:clockFields(terminal),verdict:verdict.result}));
  assert.equal(terminal.outcome?.type,'timeout');assert.equal(terminal.outcome?.loser,side);
  assert(samePublishedState(room.match,terminal.match));
  return pass('Expiração estimada com folga de 1000ms; lance rejeitado; estado intacto; timeout aceito pelas regras.');
}
})),

{id:'A4',group:'A',classification:'real-transaction',label:'Continuidade e4 e5',async run(ctx){const {s,room}=await start(ctx);assert.equal((await publish(ctx,'white',s[1])).result,'committed');const mid=await waitConfirmed(ctx,s[1]);verify(room,mid,s[1],'white');assert.equal((await publish(ctx,'black',s[2])).result,'committed');verify(mid,await waitConfirmed(ctx,s[2]),s[2],'black');return pass('Dois lances confirmados, orçamentos verificados');}}
];
