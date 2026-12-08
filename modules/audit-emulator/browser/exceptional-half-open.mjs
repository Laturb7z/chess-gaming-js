import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// O histórico visual usa símbolos distintos para brancas e pretas.
export const continuationVisualHistory=Object.freeze(['e4','e5','♘f3','♞c6']);

// Retomada exige evidência positiva de novo transporte.
export function resumedTransport(wire, disconnected, restored, events) {
 if(!disconnected||!restored||disconnected.connected!==false||restored.connected!==true||
    !Number.isInteger(disconnected.connectionGeneration)||!Number.isInteger(restored.connectionGeneration)||
    restored.connectionGeneration<=disconnected.connectionGeneration||restored.timestamp<=disconnected.timestamp||
    !wire.interrupted||wire.transportError||wire.upstreamReleasedAt||(wire.independentOpened??0)<2)return null;
 const connections=events.filter(v=>v.event==='connection-state'&&v.timestamp>=restored.timestamp);
 if(connections.some(v=>v.connected!==true||v.connectionGeneration!==restored.connectionGeneration))return null;
 const trace=wire.transportEvents??[];
 const route=trace.find(v=>v.event==='route-open'&&v.resumeParameter===true&&v.at>=wire.interrupted.at);
 if(!route)return null;
 const open=trace.find(v=>v.id===route.id&&v.event==='upstream-open'&&v.at>=route.at&&v.at<=restored.timestamp);
 const hello=trace.find(v=>v.id===route.id&&v.event==='server-control'&&v.kind==='h'&&v.at>=open?.at&&v.at<=restored.timestamp);
 if(!open||!hello||trace.some(v=>v.id===route.id&&['upstream-close','upstream-error','local-close-request'].includes(v.event)))return null;
 if(!wire.upstreamClosedAt)return {mode:'parallel-upstream',id:route.id,generation:restored.connectionGeneration};
 const close=wire.upstreamClose;
 if(!close||close.id===route.id||close.source!=='remote-or-transport'||close.wasClean!==true||
    close.at<open.at||close.at>restored.timestamp||!trace.some(v=>v.id===close.id&&v.event==='upstream-close'&&v.at>=open.at&&v.at<=close.at))return null;
 return {mode:'resumed-replacement',id:route.id,generation:restored.connectionGeneration,oldCloseCode:close.code};
}


// Exige hello de sessão distinta e upstream original ativo.
export function freshTransport(wire,disconnected,restored,events){
 if(!disconnected||!restored||disconnected.connected!==false||restored.connected!==true||
    !Number.isInteger(disconnected.connectionGeneration)||!Number.isInteger(restored.connectionGeneration)||
    restored.connectionGeneration<=disconnected.connectionGeneration||restored.timestamp<=disconnected.timestamp||
    !wire.interrupted||wire.transportError||wire.upstreamReleasedAt||wire.upstreamClosedAt||(wire.independentOpened??0)<2)return null;
 if(events.some(v=>v.event==='connection-state'&&v.timestamp>=restored.timestamp&&
    (v.connected!==true||v.connectionGeneration!==restored.connectionGeneration)))return null;
 const trace=wire.transportEvents??[];
 const route=trace.find(v=>v.event==='route-open'&&v.freshHandshake===true&&v.upstreamResumeParameter===false&&v.at>=wire.interrupted.at);
 if(!route)return null;
 const open=trace.find(v=>v.id===route.id&&v.event==='upstream-open'&&v.at>=route.at&&v.at<=restored.timestamp);
 const hello=trace.find(v=>v.id===route.id&&v.event==='server-control'&&v.kind==='h'&&v.distinctSession===true&&v.at>=open?.at&&v.at<=restored.timestamp);
 const initial=trace.find(v=>v.event==='upstream-open'&&v.id!==route.id&&v.at<wire.interrupted.at);
 if(!open||!hello||!initial||trace.some(v=>[initial.id,route.id].includes(v.id)&&['upstream-close','upstream-error','local-close-request'].includes(v.event)))return null;
 return {mode:'fresh-independent-session',id:route.id,generation:restored.connectionGeneration};
}

// Um encerramento pelo onDisconnect pode tornar a janela de avanço impossível.
// O ramo interrupted/abandon do lobby chama onOutcome antes de receive-outcome.
// Nesse ramo, a UI e o arquivo confirmado são evidências independentes do log.
export function confirmedAbandonArchive(stored, whiteHistory) {
 const record=stored?.records?.[0],stats=stored?.stats?.pvp;
 return Boolean(stored?.registered?.length===1&&stored.records?.length===1&&
  record?.id&&stored.registered[0]===record.id&&record.mode==='online'&&record.result==='1-0'&&
  record.finalState?.gameOver===true&&record.finalState.gameResult==='1-0'&&
  record.finalState.gameTermination==='Brancas venceram por abandono'&&
  isDeepStrictEqual(record.finalState.moveHistory?.map(m=>m.san),['e4','e5'])&&
  isDeepStrictEqual(whiteHistory,['e4','e5'])&&
  stats?.played===1&&stats.whiteWins===1&&stats.blackWins===0&&stats.draws===0);
}

export function lostAdvanceWindow({previous,remote,whiteEvents,whiteUI,oldClose,advanceStartedAt,roomCode,whiteArchive,whiteHistory}) {
 const received=whiteEvents?.find(v=>v.event==='receive-outcome'&&v.ply===2&&v.outcome?.type==='abandon'&&v.outcome.loser==='black'&&v.timestamp>=oldClose?.at);
 const priorState=whiteEvents?.some(v=>v.event==='receive-state'&&v.roomCode===roomCode&&v.side==='white'&&v.round===previous?.match?.round&&v.ply===2&&v.turn==='white'&&v.timestamp<=oldClose?.at);
 const archiveConfirmed=Boolean(roomCode&&priorState&&confirmedAbandonArchive(whiteArchive,whiteHistory));
 return Boolean(oldClose?.source==='remote-or-transport'&&oldClose.wasClean===true&&Number.isFinite(oldClose.at)&&Number.isFinite(advanceStartedAt)&&
  previous?.status==='ready'&&!previous.outcome&&previous.match?.ply===2&&previous.match.turn==='white'&&
  remote?.status==='interrupted'&&remote.terminal===true&&remote.rejoinable===false&&remote.round===previous.round&&
  remote.interruptedBy==='black'&&remote.departureKind==='disconnected'&&remote.outcome?.type==='abandon'&&remote.outcome.loser==='black'&&
  isDeepStrictEqual(remote.match,previous.match)&&(received||archiveConfirmed)&&whiteUI?.overlays?.some(o=>o.label==='opponent-left-title'&&o.text.includes('VITÓRIA POR ABANDONO'))&&
  !whiteEvents.some(v=>v.event==='invalidate-match'||v.event==='reconciliation-blocked-ui'||
   (v.event==='publish-start'&&v.nextPly>=3&&v.timestamp>=advanceStartedAt)||
   (v.event==='receive-state'&&v.ply>2)||
   (v.event==='receive-outcome'&&v.timestamp>=oldClose.at&&(v.ply!==2||v.outcome?.type!=='abandon'||v.outcome.loser!=='black'))));
}

// Sem interação forçada, sem alterações na página; coleta somente evidência local.
async function inspectPage(p){
 return p.evaluate(()=>{
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
  const squares=Object.fromEntries(['g1','f3','b8','c6'].map(s=>{
   const cell=document.querySelector(`#chessboard > [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`);
   if(!cell)return [s,null];const rect=cell.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
   const piece=cell.querySelector('.chess-piece');return [s,{visible:visible(cell),classes:cell.className,piece:piece?{type:piece.dataset.type,classes:piece.className}:null,hit:hit?{id:hit.id,classes:typeof hit.className==='string'?hit.className:null,inside:cell.contains(hit),overlayLabel:hit.closest('.checkmate-overlay')?.querySelector('[aria-labelledby]')?.getAttribute('aria-labelledby')??null}:null}];
  }));
  const overlays=[...document.querySelectorAll('.checkmate-overlay,[role="dialog"]')].filter(visible).map(e=>({label:e.querySelector('[aria-labelledby]')?.getAttribute('aria-labelledby')??e.getAttribute('aria-labelledby'),text:e.innerText.slice(0,220)}));
  return {squares,overlays};
 });
}

// Proxy atrasa detecção de queda; aprova só o caminho observado.
export async function runHalfOpen(h,{freshHandshake=false}={}){
 const {pair,until,sleep,diagnostics,board,move,shim,history,storage}=h;
 const ids=['C3.2-uncertain','C3.3-late-confirmation','B3-browser','C4.1-natural-advance'];
 const e={mode:freshHandshake?'controlled-fresh-handshake':'controlled-half-open',transport:'independent-node-websocket',stage:'setup'}, verdicts={};let q,advanceBase,advanceStartedAt;
 const observed=async(fn,ms=8000)=>{try{return await until(fn,ms);}catch(err){if(err.message==='condition timeout')return null;throw err;}};
 const evidence=()=>({...e,independentOpened:q?.wire?.independentOpened??0,transportError:q?.wire?.transportError??null,upstreamReleasedAt:q?.wire?.upstreamReleasedAt??null,upstreamClosedAt:q?.wire?.upstreamClosedAt??null,upstreamClose:q?.wire?.upstreamClose??null,transportEvents:(q?.wire?.transportEvents??[]).slice()});
 const finish=()=>Object.fromEntries(ids.map(id=>[id,{id,status:verdicts[id]??'INCONCLUSIVE',reason:verdicts[id]==='PASS'?undefined:verdicts[id]==='FAIL'?'violação de invariantes durante cenário controlado':'janela necessária não demonstrada',evidence:evidence()}]));
 try{
  q=await pair({wire:'half-open',freshHandshake});const {a,b,read,wire,code}=q;
  await until(async()=> (await read()).match?.ply===0);
  // Aguarda a âncora do relógio e o recebimento inicial antes do destino.
  const cell=s=>a.locator(`#chessboard [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`).first();
  const selected=()=>cell('e2').locator('.chess-piece.selected').count();
  await until(async()=>{const x=await board(a);return x.length===32&&JSON.stringify(x)===JSON.stringify(await board(b));});
  for(const p of [a,b])await until(async()=> (await diagnostics(p)).some(v=>v.event==='receive-state'&&v.ply===0&&v.turnStartedAt===0));
  await cell('e2').locator('.chess-piece.white').click();
  const anchored=await until(async()=>{const r=await read();return r.match?.ply===0&&r.match.turnStartedAt>0?r:null;});
  for(const p of [a,b])await until(async()=> (await diagnostics(p)).some(v=>v.event==='receive-state'&&v.ply===0&&v.turnStartedAt===anchored.match.turnStartedAt));
  if(!await selected())await cell('e2').locator('.chess-piece.white').click();
  await until(async()=>await selected()===1);
  await cell('e4').click();
  await until(async()=> (await read()).match?.ply===1);
  await until(async()=>JSON.stringify(await history(a))==='["e4"]'&&JSON.stringify(await history(b))==='["e4"]');
  const initial=await read();assert.equal(initial.status,'ready');assert(!initial.outcome);
  const mark=(await diagnostics(b)).length;
  const events=async()=> (await diagnostics(b)).slice(mark);
  const live=async(ply)=>{const r=await read();return r.status==='ready'&&!r.outcome&&r.match?.ply===ply?r:null;};
  const independent=()=>wire.independentOpened>0&&!wire.transportError&&!wire.upstreamReleasedAt&&!wire.upstreamClosedAt;
  e.stage='send';await shim(b,'auditArmUncertainRead','/rooms/'+code);wire.arm={path:'/rooms/'+code,ply:2};await move(b,'e7','e5');
  if(!await observed(()=>wire.interrupted,10000))return finish();
  e.wire={sentAt:wire.sent.at,interruptedAt:wire.interrupted.at,ackObserved:wire.interrupted.ackObserved};
  e.stage='uncertain';const end=await observed(async()=> (await events()).find(v=>v.event==='publish-end'&&v.nextPly===2),10000);
  e.classification=end?.classification??null;if(e.classification!=='uncertain')return finish();
  const ev=await events(), start=ev.find(v=>v.event==='publish-start'&&v.nextPly===2), proposal=ev.find(v=>v.event==='publish-attempt-ok'&&v.pubId===start?.pubId), disconnected=ev.find(v=>v.event==='connection-state'&&v.connected===false&&v.timestamp>=wire.interrupted.at&&v.timestamp<=end.timestamp);
  e.correlated=Boolean(proposal&&wire.sent&&wire.interrupted&&proposal.timestamp<=wire.sent.at&&wire.sent.at<=wire.interrupted.at&&wire.interrupted.at<=end.timestamp);e.disconnected=!!disconnected;
  if(!e.correlated||!disconnected)return finish();
  const block=await observed(async()=> (await events()).find(v=>v.event==='reconciliation-blocked-ui'&&v.detail==='uncertain'));
  e.blocked=!!block;if(!block)return finish();
  const firstRead=await observed(async()=>{const gate=await shim(b,'auditReadStatus');return gate?.arrived?gate:null;});e.heldRead=firstRead;
  if(!firstRead||firstRead.released||!independent()){e.interruptedBeforeReconnect=true;return finish();}
  if(firstRead.ply!==2)return finish();
  // Observa a sala antes do handshake, sem alterar presença ou leitura.
  const beforeReconnect=await read();e.beforeReconnectObservation={at:Date.now(),status:beforeReconnect.status,ply:beforeReconnect.match?.ply??null,outcome:beforeReconnect.outcome?.type??null};
  if(beforeReconnect.status!=='ready'||beforeReconnect.outcome||beforeReconnect.match?.ply!==2)return finish();
  e.stage='reconnect';
  const connected=await observed(async()=> (await events()).find(v=>v.event==='connection-state'&&v.connected===true&&v.timestamp>disconnected.timestamp),8000);
  if(!connected){await b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOnline(d.auditDatabase());});}
  const restored=connected??await observed(async()=> (await events()).find(v=>v.event==='connection-state'&&v.connected===true&&v.timestamp>disconnected.timestamp),4000);
  e.reconnected=!!restored;e.reconnectGeneration=restored?.connectionGeneration??null;
  const captureTrace=async()=>{const trace=await events();e.connectionTrace=trace.filter(v=>v.event==='connection-state').map(v=>({timestamp:v.timestamp,connected:v.connected,generation:v.connectionGeneration}));e.reconciliationTrace=trace.filter(v=>v.event.startsWith('reconciliation-')||v.event==='receive-state'||v.event==='receive-outcome').map(v=>({event:v.event,timestamp:v.timestamp,ply:v.ply,freshPly:v.freshPly,reason:v.reason,outcome:typeof v.outcome==='string'?v.outcome:v.outcome?.type,connected:v.connected,connectionGeneration:v.connectionGeneration,connectedBefore:v.connectedBefore,connectedAfter:v.connectedAfter,stable:v.connectionStableDuringRead,connectivitySufficient:v.connectivitySufficient}));return trace;};
  const transportOK=async()=>{e.resumedTransport=(freshHandshake?freshTransport:resumedTransport)(wire,disconnected,restored,await captureTrace());return !!e.resumedTransport;};
  if(!restored||!await transportOK()){
   const r=await read();e.remoteStatus=r.status;e.remoteOutcome=r.outcome?.type??null;e.remotePly=r.match?.ply??null;
   e.connectionTrace=(await events()).filter(v=>v.event==='connection-state').map(v=>({timestamp:v.timestamp,connected:v.connected,generation:v.connectionGeneration}));return finish();
  }
  const after=await live(2);if(!after){const r=await read();e.remoteStatus=r.status;e.remoteOutcome=r.outcome?.type??null;e.remotePly=r.match?.ply??null;return finish();}
  assert.deepEqual(after.match.state.moveHistory.map(m=>m.san),['e4','e5']);
  await until(async()=>JSON.stringify(await history(a))==='["e4","e5"]');
  const beforeMove=await events();assert(!beforeMove.some(v=>v.event==='reconciliation-recovered-ui'||v.event==='reconciliation-confirmed'));
  e.stage='opponent-advance';advanceBase=after;advanceStartedAt=Date.now();
  const captureAdvance=async()=>{
   let remote=await read(),whiteEvents=await diagnostics(a),whiteUI=await inspectPage(a),whiteHistory=await history(a),whiteArchive=null;
   const candidate=()=>!freshHandshake&&wire.upstreamClose?.wasClean===true&&wire.upstreamClose.source==='remote-or-transport'&&
    remote?.status==='interrupted'&&remote.terminal===true&&remote.outcome?.type==='abandon'&&remote.outcome.loser==='black'&&
    isDeepStrictEqual(remote.match,advanceBase.match)&&whiteUI.overlays.some(o=>o.label==='opponent-left-title'&&o.text.includes('VITÓRIA POR ABANDONO'));
   if(candidate()){
    // Arquivo assíncrono: somente observa, sem repetir clique, publicação ou resultado.
    whiteArchive=await observed(async()=>{const x=await storage(a);return confirmedAbandonArchive(x,whiteHistory)?x:null;},5000);
    if(!whiteArchive)whiteArchive=await storage(a);
    remote=await read();whiteEvents=await diagnostics(a);whiteUI=await inspectPage(a);whiteHistory=await history(a);
   }
   const archiveConfirmed=confirmedAbandonArchive(whiteArchive,whiteHistory);
   e.advanceObservation={remote:{status:remote.status,round:remote.round,ply:remote.match?.ply,turn:remote.match?.turn,outcome:remote.outcome??null,departureKind:remote.departureKind??null,terminal:remote.terminal??null,rejoinable:remote.rejoinable??null,interruptedBy:remote.interruptedBy??null,matchPreserved:isDeepStrictEqual(remote.match,advanceBase.match)},whiteUI,whiteEvents:whiteEvents.slice(-25),blackUI:await inspectPage(b),blackEvents:(await events()).slice(-25),whiteHistory,blackHistory:await history(b),whiteArchive:whiteArchive?{registered:whiteArchive.registered.length,records:whiteArchive.records.length,stats:whiteArchive.stats.pvp,results:whiteArchive.records.filter(Boolean).map(r=>({result:r.result,termination:r.finalState?.gameTermination,san:r.finalState?.moveHistory?.map(m=>m.san)})),confirmed:archiveConfirmed}:null};
   return !freshHandshake&&lostAdvanceWindow({previous:advanceBase,remote,whiteEvents,whiteUI,oldClose:wire.upstreamClose,advanceStartedAt,roomCode:code,whiteArchive,whiteHistory});
  };
  // A leitura anterior ao handshake não garante que o onDisconnect antigo
  // ainda não vai encerrar a sala. Registra a condição antes de clicar.
  const lostBeforeAdvance=await captureAdvance();e.advanceBefore=e.advanceObservation;
  if(lostBeforeAdvance){e.windowLost='confirmed-abandon-before-advance';return finish();}
  try{await move(a,'g1','f3');}catch(error){
   e.advanceError={name:error.name,message:String(error.message).slice(0,1800),stack:String(error.stack??'').slice(0,3000)};
   if(error.name==='TimeoutError'&&await captureAdvance()&&['g1','f3'].some(square=>e.advanceObservation.whiteUI.squares[square]?.hit?.overlayLabel==='opponent-left-title')){
    e.windowLost='confirmed-abandon-with-ui-before-publication';return finish();
   }
   throw error;
  }
  const advanced=await observed(()=>live(3));if(!advanced){await captureAdvance();return finish();}
  assert.deepEqual(advanced.match.state.moveHistory.map(m=>m.san),['e4','e5','Nf3']);
  const receive=await observed(async()=> (await events()).find(v=>v.event==='receive-state'&&v.ply===3&&v.timestamp>=block.timestamp));
  e.listenerAfterBlock=!!receive;e.advanceConfirmed=!!advanced;
  if(!receive||!await transportOK())return finish();
  const held=await shim(b,'auditReadStatus');assert(held?.arrived&&!held.released);assert.equal(held.ply,firstRead.ply);assert(!(await events()).some(v=>v.event==='reconciliation-confirmed'));
  e.stage='release';e.releasedAt=Date.now();await shim(b,'auditReleaseRead');
  // Leitura iniciada desconectado não libera a partida após reconexão.
  const firstVerdict=await observed(async()=> (await events()).find(v=>v.event==='reconciliation-blocked'||v.event==='reconciliation-confirmed'||v.event==='reconciliation-recovered'||v.event==='reconciliation-invalidated'),5000);
  e.firstVerdict=firstVerdict?{event:firstVerdict.event,reason:firstVerdict.reason,freshPly:firstVerdict.freshPly,connectivitySufficient:firstVerdict.connectivitySufficient}:null;
  await captureTrace();if(!firstVerdict)return finish();
  assert.equal(firstVerdict.event,'reconciliation-blocked');assert.equal(firstVerdict.reason,'conectividade-insuficiente');assert.equal(firstVerdict.connectivitySufficient,false);assert.equal(firstVerdict.freshPly,firstRead.ply);
  const confirmation=await observed(async()=> (await events()).find(v=>v.event==='reconciliation-confirmed'&&v.outcome==='confirmed-advanced'&&v.freshPly===3&&v.connectivitySufficient===true));
  e.confirmation=confirmation?{outcome:confirmation.outcome,freshPly:confirmation.freshPly,connectivitySufficient:confirmation.connectivitySufficient,timestamp:confirmation.timestamp}:null;
  await captureTrace();if(!confirmation||!await transportOK()||!await live(3))return finish();
  const completedReads=(await events()).filter(v=>v.event==='reconciliation-read');
  e.reads=completedReads.map(v=>({freshPly:v.freshPly,connectedBefore:v.connectedBefore,connectedAfter:v.connectedAfter,stable:v.connectionStableDuringRead,timestamp:v.timestamp}));
  assert.equal(completedReads[0]?.freshPly,firstRead.ply);
  assert.equal(completedReads[0]?.connectionStableDuringRead,false);
  const retryTrace=await events();
  assert(retryTrace.some(v=>v.event==='reconciliation-backoff-retry'&&v.timestamp>=firstVerdict.timestamp&&v.timestamp<=confirmation.timestamp));
  assert(retryTrace.some(v=>v.event==='reconciliation-start'&&v.connected===true&&v.connectionGeneration===restored.connectionGeneration&&v.timestamp>=firstVerdict.timestamp&&v.timestamp<=confirmation.timestamp));
  assert(completedReads.slice(1).some(v=>v.freshPly===3&&v.connectionStableDuringRead===true&&v.timestamp>=firstVerdict.timestamp&&v.timestamp<=confirmation.timestamp));
  assert.equal(confirmation.timelineEntryFound,true);
  e.stage='convergence';const expected=['e4','e5','♘f3'];await until(async()=>JSON.stringify(await history(a))===JSON.stringify(expected)&&JSON.stringify(await history(b))===JSON.stringify(expected)&&JSON.stringify(await board(a))===JSON.stringify(await board(b)));
  const trace=await events();e.publications=trace.filter(v=>v.event==='publish-start'&&v.nextPly===2).length;assert.equal(e.publications,1);assert(!trace.some(v=>['reconciliation-recovered-ui','invalidate-match'].includes(v.event)));
  assert.equal((await storage(a)).records.length,0);assert.equal((await storage(b)).records.length,0);
  e.stage='continue';await move(b,'b8','c6');const continued=await observed(()=>live(4));if(!continued||!await transportOK())return finish();
  const expectedHistory=continuationVisualHistory;
  e.continuation={remotePly:continued.match.ply,remoteSAN:continued.match.state.moveHistory.map(m=>m.san),expectedHistory:[...expectedHistory]};
  assert.deepEqual(e.continuation.remoteSAN,['e4','e5','Nf3','Nc6']);
  await until(async()=>{
   const whiteHistory=await history(a),blackHistory=await history(b);
   const boardsEqual=JSON.stringify(await board(a))===JSON.stringify(await board(b));
   Object.assign(e.continuation,{whiteHistory,blackHistory,boardsEqual});
   return JSON.stringify(whiteHistory)===JSON.stringify(expectedHistory)&&JSON.stringify(blackHistory)===JSON.stringify(expectedHistory)&&boardsEqual;
  });
  if(!await live(4)||!await transportOK())return finish();
  assert.equal((await events()).filter(v=>v.event==='publish-start'&&v.nextPly===2).length,1);
  e.continuedPly=4;e.noRepublish=true;e.converged=true;e.stage='complete';for(const id of ids)verdicts[id]='PASS';
  return finish();
 }catch(error){e.error=error.name;e.errorMessage=String(error.message).slice(0,1800);e.errorStack=String(error.stack??'').slice(0,3000);e.reason=error.code==='ERR_ASSERTION'?'assertion failed':error.message==='condition timeout'?'condition timeout':'operation failed';if(q){const snapshots=await Promise.allSettled([inspectPage(q.a),inspectPage(q.b),diagnostics(q.a),diagnostics(q.b),q.read()]);e.failureObservation=snapshots.map((r,i)=>r.status==='fulfilled'?(i===2||i===3?r.value.slice(-25):i===4?{status:r.value?.status,ply:r.value?.match?.ply,outcome:r.value?.outcome??null}:r.value):{error:String(r.reason).slice(0,300)});}if(error.message!=='condition timeout'||['setup','convergence'].includes(e.stage))for(const id of ids)verdicts[id]='FAIL';return finish();}
 finally{if(q){try{const g=await shim(q.b,'auditReadStatus');if(g?.arrived&&!g.released)await shim(q.b,'auditReleaseRead');}catch{}await q.close();}}
}

// Uma tentativa complementar não oculta falhas nem reclassifica resultados ausentes.
export function combineTransportExperiments(resumed,fresh){
 if(!resumed||!fresh||resumed.id!==fresh.id)throw Error('transport evidence missing');
 const selected=resumed.status==='FAIL'?resumed:fresh.status==='FAIL'?fresh:resumed.status==='PASS'?resumed:fresh.status==='PASS'?fresh:resumed;
 return {...selected,evidence:{...selected.evidence,selectedExperiment:selected===fresh?'controlled-fresh-handshake':'controlled-half-open',resumedExperiment:{status:resumed.status,evidence:resumed.evidence},freshHandshakeExperiment:{status:fresh.status,evidence:fresh.evidence}}};
}
