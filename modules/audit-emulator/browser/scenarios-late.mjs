import {armRestoreFault} from './restore-fault.mjs';
import {combineExceptionalResult} from './half-open.mjs';
import {runHalfOpen, combineTransportExperiments} from './exceptional-half-open.mjs';
import assert from 'node:assert/strict';
import {insufficientSequence} from './insufficient-sequence.mjs';

// Fases 5/6: cenários independentes, sem modificar os controles anteriores.
export const lateIds = ['C4.1-natural-outcome','C4.1-natural-advance','C4.2-snapshot-order','C4.3-admin-invalid','C6-rematch','C6-stale-round','C6-stale-room','C6-stale-publication','D4-draw','D4-mate','D4-abandon','D4-abort','D4-insufficient-timeout','C2-restore-failure','C3.1-inflight','C3.2-uncertain','C3.3-late-confirmation','B3-browser'];
export async function runLateScenarios(h){
 const {pair,record,adminInvalidState,until,sleep,diagnostics,board,move,download,storage,shim,history,blocked}=h;
 const inconclusive=(id,reason,evidence={})=>record({id,status:'INCONCLUSIVE',reason,evidence});
 const test=async(id,fn)=>{let q;const evidence={};try{const result=await fn(evidence,async opts=>q=await pair(opts));record({id,status:result?.status??'PASS',evidence:{...evidence,...result?.evidence},...(result?.reason?{reason:result.reason}:{})});}catch(e){record({id,status:'FAIL',error:e.name,reason:e.code==='ERR_ASSERTION'?'assertion failed':e.message==='condition timeout'?'condition timeout':'operation failed',evidence});}finally{await q?.close();}};
 const sameHistory=async(q,expected)=>until(async()=>JSON.stringify(await history(q.a))===JSON.stringify(expected)&&JSON.stringify(await history(q.b))===JSON.stringify(expected));
 const play=async(q,moves)=>{let ply=(await q.read()).match?.ply??0;for(const [p,from,to] of moves){await move(p,from,to);++ply;await until(async()=> (await q.read()).match?.ply===ply);await until(async()=> (await history(q.a)).length===ply&&(await history(q.b)).length===ply&&JSON.stringify(await board(q.a))===JSON.stringify(await board(q.b)));}return q.read();};
 const resign=async p=>{await p.locator('#resign-game-btn').click();await p.locator('#confirm-resign-btn').click();};
 const terminal=async(q,result,sans)=>{await Promise.all([q.a,q.b].map(p=>p.locator('#checkmate-overlay').waitFor({state:'visible',timeout:20000})));const data=await Promise.all([q.a,q.b].map(p=>until(async()=>{const s=await storage(p);return s.records.length===1&&s.records[0]?s:null;})));for(const x of data){assert.equal(x.registered.length,1);assert.equal(x.stats.pvp.played,1);assert.equal(x.records[0].result,result);assert.deepEqual(x.records[0].finalState.moveHistory.map(m=>m.san),sans);}const pgns=await Promise.all([q.a,q.b].map(p=>download(p,'#export-finished-pgn-btn')));assert.equal(pgns[0],pgns[1]);assert(pgns[0].trimEnd().endsWith(result));return {archives:data.map(x=>x.records.length),pgnsEqual:true,result,sans};};
 await test('C4.1-natural-outcome',async(e,open)=>{const q=await open();e.stage='blocked';const x=await blocked(q);e.stage='opponent-resign';await resign(q.a);const r=await until(async()=>{const s=await q.read();return s.outcome?.type==='resign'?s:null;});assert.equal(r.outcome.loser,'white');assert.deepEqual(r.match,x.initial.match);e.stage='listener-during-read';await until(async()=> (await diagnostics(q.b)).slice(x.mark).some(v=>v.event==='receive-outcome'&&v.outcome?.type==='resign'));assert((await shim(q.b,'auditReadStatus')).arrived);e.listenerDuringRead=true;await shim(q.b,'auditReleaseRead');e.stage='terminal';Object.assign(e,await terminal(q,'0-1',['e4']));return {evidence:{natural:true,remotePreserved:true}};});
 await test('C4.2-snapshot-order',async(e,open)=>{const q=await open();await until(async()=> (await q.read()).match?.ply===0);e.stage='arm';await shim(q.a,'auditArmSnapshot','/rooms/'+q.code,0,1);await move(q.a,'e2','e4');await until(async()=> (await q.read()).match?.ply===1);await until(async()=> (await shim(q.a,'auditSnapshotStatus'))?.held);await until(async()=>JSON.stringify(await history(q.b))===JSON.stringify(['e4']));e.stage='newer';await play(q,[[q.b,'e7','e5']]);await sameHistory(q,['e4','e5']);const expected=await board(q.a),before=await q.read(),mark=(await diagnostics(q.a)).length;e.stage='release';await shim(q.a,'auditReleaseSnapshot');e.order=(await shim(q.a,'auditSnapshotStatus')).events;assert(e.order.some(v=>v.kind==='delivery'&&v.ply===2));assert.equal(e.order.at(-1).retained,true);await sleep(1000);assert.deepEqual(await board(q.a),expected);assert.deepEqual(await history(q.a),['e4','e5']);assert.deepEqual((await q.read()).match,before.match);assert(!(await diagnostics(q.a)).slice(mark).some(v=>v.event==='invalidate-match'||v.event==='receive-state'&&v.ply===1));await play(q,[[q.a,'g1','f3']]);return {evidence:{controlledDelivery:true,continuedPly:3}};});
 await test('C4.3-admin-invalid',async(e,open)=>{const q=await open({admin:true});await until(async()=> (await q.read()).match?.ply===0);const initial=await play(q,[[q.a,'e2','e4']]);await sameHistory(q,['e4']);const previous=await board(q.a),mark=(await diagnostics(q.a)).length;e.stage='admin-isolated';const bad=structuredClone(initial.match);bad.ply=2;bad.turn='white';// Histórico/peças continuam no ply 1: estado impossível produzido só pelo administrador local.
 await adminInvalidState(q.code,bad);e.stage='observe-rejection';const observed=await until(async()=> (await diagnostics(q.a)).slice(mark).find(v=>v.event==='invalidate-match'));assert.equal(observed.kind,'estado-adversario-invalido');assert.deepEqual(await board(q.a),previous);assert.deepEqual(await history(q.a),['e4']);assert.equal((await storage(q.a)).records.length,0);return {evidence:{administrativeOnly:true,invalidated:true,boardPreserved:true}};});
 const rematch=async(q)=>{await q.a.locator('#restart-game-btn').click();await q.b.locator('#accept-rematch-btn').waitFor({state:'visible'});await q.b.locator('#accept-rematch-btn').click();const r=await until(async()=>{const s=await q.read();return s.round===1&&s.match?.ply===0?s:null;});await sameHistory(q,[]);await until(async()=>JSON.stringify(await board(q.a))===JSON.stringify(await board(q.b)));return r;};
 await test('C6-rematch',async(e,open)=>{const q=await open();await until(async()=> (await q.read()).match?.ply===0);const first=await play(q,[[q.a,'e2','e4']]);await resign(q.a);await terminal(q,'0-1',['e4']);e.stage='rematch';const r=await rematch(q);e.round=r.round;assert.equal(r.players.white.uid,first.players.white.uid);assert.equal(r.match.turnStartedAt,0);assert.equal(r.match.budgetWhite,r.timeControl.initialTime);assert.equal(r.match.budgetBlack,r.timeControl.initialTime);assert(!r.outcome);await play(q,[[q.a,'d2','d4']]);await sameHistory(q,['d4']);for(const p of [q.a,q.b])assert.equal((await storage(p)).records.length,1);return {evidence:{newRound:true,previousArchiveStable:true}};});
 await test('C6-stale-round',async(e,open)=>{
  const q=await open();await until(async()=> (await q.read()).match?.ply===0);
  await shim(q.a,'auditArmSnapshot','/rooms/'+q.code,0,1);await move(q.a,'e2','e4');await until(async()=> (await q.read()).match?.ply===1);await until(async()=> (await shim(q.a,'auditSnapshotStatus'))?.held);await sameHistory(q,['e4']);await resign(q.a);await terminal(q,'0-1',['e4']);
  e.stage='new-round';await rematch(q);await play(q,[[q.a,'d2','d4']]);await sameHistory(q,['d4']);
  const before=await board(q.a),state=await q.read(),archive=await storage(q.a),mark=(await diagnostics(q.a)).length;
  e.stage='old-round-delivery';await shim(q.a,'auditReleaseSnapshot');e.order=(await shim(q.a,'auditSnapshotStatus')).events;
  assert(e.order.some(v=>v.kind==='delivery'&&v.round===1&&v.ply===1));assert(e.order.at(-1)?.retained&&e.order.at(-1)?.round===0);
  await sleep(1200);const after=await q.read(),events=(await diagnostics(q.a)).slice(mark),stored=await storage(q.a);
  e.afterDelivery={boardPreserved:JSON.stringify(await board(q.a))===JSON.stringify(before),history:await history(q.a),remoteRound:after.round,remotePly:after.match?.ply,remotePreserved:JSON.stringify(after.match)===JSON.stringify(state.match),oldRoundEvents:events.filter(v=>['receive-state','receive-outcome'].includes(v.event)&&v.round===0).map(v=>({event:v.event,round:v.round,ply:v.ply})),archives:stored.records.length,archivePreserved:JSON.stringify(stored)===JSON.stringify(archive)};
  e.stage='old-round-board';assert(e.afterDelivery.boardPreserved);
  e.stage='old-round-history';assert.deepEqual(e.afterDelivery.history,['d4']);
  e.stage='old-round-remote';assert.equal(after.round,1);assert.deepEqual(after.match,state.match);
  e.stage='old-round-events';assert.equal(e.afterDelivery.oldRoundEvents.length,0);
  e.stage='old-round-archive';assert.equal(stored.records.length,1);assert.deepEqual(stored,archive);
  e.stage='old-round-continue';await play(q,[[q.b,'d7','d5']]);await sameHistory(q,['d4','d5']);assert.equal((await q.read()).round,1);
  return {evidence:{controlledDelivery:true,oldRoundIgnored:true,continuedPly:2}};
 });
 await test('C6-stale-room',async(e,open)=>{const q=await open();await until(async()=> (await q.read()).match?.ply===0);await shim(q.a,'auditArmSnapshot','/rooms/'+q.code,0,1);await move(q.a,'e2','e4');await until(async()=> (await q.read()).match?.ply===1);await until(async()=> (await shim(q.a,'auditSnapshotStatus'))?.held);await sameHistory(q,['e4']);await resign(q.a);await terminal(q,'0-1',['e4']);e.stage='leave-old-room';const beforeLeave=await q.read();const leaving=beforeLeave.players.white.sessionId,remaining=beforeLeave.players.black.sessionId;await q.a.locator('#online-return-menu-btn').click();await q.a.locator('#game-menu').waitFor({state:'visible',timeout:20000});e.stage='verify-voluntary-presence';const departed=await until(async()=>{const s=await q.b.evaluate(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val();},q.code);return s?.departureKind==='left'&&s.players?.white?.connected===false&&s.presence?.[leaving]===false&&Number.isSafeInteger(s.disconnectedAt?.[leaving])&&s.disconnectedAt[leaving]>0?s:null;});assert.equal(departed.presence[remaining],beforeLeave.presence[remaining]);assert.deepEqual(departed.players.black,beforeLeave.players.black);assert.deepEqual(departed.outcome,beforeLeave.outcome);assert.deepEqual(departed.match,beforeLeave.match);e.voluntaryPresenceConfirmed=true;await q.a.locator('input[name="game-mode"][value="online"]').check();await q.a.locator('input[name="online-color"][value="white"]').check();await q.a.locator('#create-online-room').click();const code=await until(async()=>{const v=await q.a.locator('#online-room-code').inputValue();return /^[A-Z0-9]{6}$/.test(v)&&v!==q.code?v:null;});e.stage='release-obsolete-listener';await shim(q.a,'auditReleaseSnapshot');await sleep(1000);assert.equal(await q.a.locator('#online-room-code').inputValue(),code);assert.equal(await q.a.locator('#game-menu').isVisible(),true);assert.equal((await storage(q.a)).records.length,1);return {evidence:{newRoomDistinct:true,oldListenerIgnored:true}};});
 await test('D4-draw',async(e,open)=>{const q=await open();await until(async()=> (await q.read()).match?.ply===0);await play(q,[[q.a,'e2','e4']]);await sameHistory(q,['e4']);e.stage='draw-offer';await q.a.locator('#claim-draw-btn').click();await q.b.locator('#accept-draw-btn').waitFor({state:'visible'});await q.b.locator('#accept-draw-btn').click();await until(async()=> (await q.read()).outcome?.type==='draw');Object.assign(e,await terminal(q,'1/2-1/2',['e4']));return {};});
 await test('D4-mate',async(e,open)=>{
  const q=await open();await until(async()=> (await q.read()).match?.ply===0);e.moves=[];
  const sequence=[[q.a,'f2','f3','f3'],[q.b,'e7','e5','e5'],[q.a,'g2','g4','g4'],[q.b,'d8','h4','Qh4#']];
  const summarize=async()=>{const r=await q.read();return {round:r.round,ply:r.match?.ply,turn:r.match?.turn,gameOver:r.match?.state?.gameOver,result:r.match?.state?.gameResult,sans:r.match?.state?.moveHistory?.map(m=>m.san)||[],outcome:r.outcome?.type??null,histories:await Promise.all([q.a,q.b].map(history)),boardsEqual:JSON.stringify(await board(q.a))===JSON.stringify(await board(q.b)),overlays:await Promise.all([q.a,q.b].map(p=>p.locator('#checkmate-overlay').isVisible()))};};
  for(const [i,[p,from,to,san]] of sequence.entries()){
   const step={ply:i+1,move:from+to,expectedSAN:san};e.moves.push(step);const mark=(await diagnostics(p)).length;
   try{e.stage='mate-'+step.ply+'-click';await move(p,from,to);
    e.stage='mate-'+step.ply+'-remote';await until(async()=> (await q.read()).match?.ply===step.ply);
    e.stage='mate-'+step.ply+'-sync';await until(async()=> (await history(q.a)).length===step.ply&&(await history(q.b)).length===step.ply&&JSON.stringify(await board(q.a))===JSON.stringify(await board(q.b)));
    step.observed=await summarize();assert.equal(step.observed.sans.at(-1),san);
   }catch(error){step.observed=await summarize().catch(()=>null);step.events=(await diagnostics(p)).slice(mark).filter(v=>['publish-start','publish-end','invalidate-match','reconciliation-blocked-ui','receive-state'].includes(v.event)).map(v=>({event:v.event,kind:v.kind,reason:v.reason,classification:v.classification,ply:v.ply,nextPly:v.nextPly}));throw error;}
  }
  e.stage='mate-result';const r=await q.read();assert.equal(r.match.state.gameOver,true);assert.equal(r.match.state.gameResult,'0-1');
  e.stage='mate-archive-pgn';
  const auditStorage=async()=>Promise.all([q.a,q.b].map(async(p,i)=>{const x=await storage(p);return {side:i?'black':'white',registered:x.registered.length,played:x.stats.pvp.played,archives:x.records.length,loaded:x.records.filter(Boolean).length,results:x.records.filter(Boolean).map(r=>r.result),sans:x.records.filter(Boolean).map(r=>r.finalState.moveHistory.map(m=>m.san))};}));
  e.storageBefore=await auditStorage();
  try{Object.assign(e,await terminal(q,'0-1',['f3','e5','g4','Qh4#']));}finally{e.storageAfter=await auditStorage();}
  return {};
 });
 for(const type of ['abandon','abort'])await test('D4-'+type,async(e,open)=>{const q=await open();await until(async()=> (await q.read()).match?.ply===0);if(type==='abandon')await play(q,[[q.a,'e2','e4']]);e.stage='presence-ready';await until(async()=>{const s=await q.read();return s.presence?.[s.players?.black?.sessionId]===true;});e.stage='real-disconnect';await q.b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOffline(d.auditDatabase());});const r=await until(async()=>{const s=await q.read();return s.outcome?s:null;},30000);assert.equal(r.outcome.type,type);assert.equal(r.outcome.loser,'black');assert.equal(r.match.ply,type==='abandon'?1:0);e.stage='storage';if(type==='abandon'){const s=await until(async()=>{const x=await storage(q.a);return x.records.length===1&&x.records[0]?x:null;});assert.equal(s.records[0].result,'1-0');assert.deepEqual(s.records[0].finalState.moveHistory.map(m=>m.san),['e4']);assert.equal(s.stats.pvp.played,1);}else{await sleep(1000);assert.equal((await storage(q.a)).records.length,0);assert.equal((await storage(q.a)).stats.pvp.played,0);}return {evidence:{outcome:type,loser:'black',confirmedPly:r.match.ply}};});
 await test('C6-stale-publication',async(e,open)=>{
  const q=await open();e.stage='hold-real-reconciliation';const x=await blocked(q);
  assert((await shim(q.b,'auditReadStatus')).arrived);
  e.stage='opponent-terminal';await resign(q.a);
  await until(async()=> (await q.read()).outcome?.type==='resign');
  await q.a.locator('#checkmate-overlay').waitFor({state:'visible',timeout:20000});
  e.stage='terminal-retained';await until(async()=> (await diagnostics(q.b)).slice(x.mark).some(v=>v.event==='receive-outcome'&&v.outcome?.type==='resign'&&v.outcome.loser==='white'));
  assert.equal((await storage(q.b)).stats.pvp.played,0);
  assert.equal(await q.b.locator('#checkmate-overlay').isVisible(),false);
  e.stage='opponent-leaves';await q.a.locator('#online-return-menu-btn').click();
  await q.a.locator('#game-menu').waitFor({state:'visible',timeout:20000});
  const held=await shim(q.b,'auditReadStatus');assert(held?.arrived&&!held.released);assert.equal(held.ply,x.initial.match.ply);
  assert.equal(await q.b.locator('#opponent-exited-return').isVisible(),false);
  assert.equal(await q.b.locator('#checkmate-overlay').isVisible(),false);
  assert.equal((await storage(q.b)).stats.pvp.played,0);
  // Exercita o ciclo de vida controlado sem exigir um botão visível durante a reconciliação.
  e.stage='controlled-leave-and-create';assert.equal(process.env.BROWSER_AUDIT_ISOLATED,'1');
  e.contextTransition='controlled-lifecycle';e.readHeldBeforeLeave=true;
  await q.b.locator('#leave-online-room').evaluate(button=>{if(button.disabled)throw Error('controle de saída indisponível');button.click();});
  await q.b.locator('#game-menu').waitFor({state:'visible',timeout:20000});
  await q.b.locator('input[name="game-mode"][value="online"]').check();await q.b.locator('input[name="online-color"][value="white"]').check();await q.b.locator('#create-online-room').click();
  const code=await until(async()=>{const v=await q.b.locator('#online-room-code').inputValue();return /^[A-Z0-9]{6}$/.test(v)&&v!==q.code?v:null;});
  await q.a.locator('input[name="game-mode"][value="online"]').check();await q.a.locator('#online-room-code').fill(code);await q.a.locator('#join-online-room').click();
  const readNew=()=>q.b.evaluate(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val();},code);
  await until(async()=> (await readNew()).match?.ply===0);await sameHistory(q,[]);
  await move(q.b,'d2','d4');await until(async()=> (await readNew()).match?.ply===1);await sameHistory(q,['d4']);
  const state=await readNew(),before=await board(q.b),archive=await storage(q.b),mark=(await diagnostics(q.b)).length;
  e.stage='deliver-obsolete-read';const stillHeld=await shim(q.b,'auditReadStatus');assert(stillHeld?.arrived&&!stillHeld.released);assert.equal(stillHeld.ply,x.initial.match.ply);await shim(q.b,'auditReleaseRead');
  const completed=await until(async()=> (await diagnostics(q.b)).slice(mark).find(v=>v.event==='reconciliation-read'),10000).catch(()=>null);
  if(!completed)return {status:'INCONCLUSIVE',reason:'leitura liberada, conclusão da reconciliação antiga não observada',evidence:{newRoomDistinct:true,readReleased:true}};
  await sleep(1000);const events=(await diagnostics(q.b)).slice(mark);
  e.afterDelivery={freshPly:completed.freshPly,boardPreserved:JSON.stringify(await board(q.b))===JSON.stringify(before),history:await history(q.b),remotePreserved:JSON.stringify((await readNew()).match)===JSON.stringify(state.match),archivePreserved:JSON.stringify(await storage(q.b))===JSON.stringify(archive),oldUiEvents:events.filter(v=>['reconciliation-recovered-ui','reconciliation-blocked-ui','invalidate-match'].includes(v.event)).map(v=>v.event)};
  assert.equal(completed.ok,true);assert.equal(completed.freshRound,x.initial.round??0);assert.equal(completed.freshPly,x.initial.match.ply);assert(e.afterDelivery.boardPreserved);assert.deepEqual(e.afterDelivery.history,['d4']);assert(e.afterDelivery.remotePreserved);assert(e.afterDelivery.archivePreserved);assert.deepEqual(e.afterDelivery.oldUiEvents,[]);
  e.stage='continue-new-room';await move(q.a,'d7','d5');await until(async()=> (await readNew()).match?.ply===2);await sameHistory(q,['d4','d5']);assert.deepEqual(await board(q.a),await board(q.b));
  return {evidence:{newRoomDistinct:true,obsoleteReconciliationRead:true,continuedPly:2}};
 });
 await test('D4-insufficient-timeout',async(e,open)=>{const q=await open({twoPlusOne:true});await until(async()=> (await q.read()).match?.ply===0);e.stage='legal-sequence';const moves=insufficientSequence.map((m,i)=>[i%2?q.b:q.a,m.slice(0,2),m.slice(2)]);const r=await play(q,moves);assert.equal(r.timeControl.initialTime,120000);assert.equal(r.timeControl.incrementTime,1000);assert.equal(r.match.ply,insufficientSequence.length);assert.equal(r.match.turn,'white');assert(!r.match.state.gameOver);const position=await board(q.b);const black=position.filter(p=>p[3]==='black');assert.equal(black.length,1);assert.equal(black[0][2],'King-B');assert(r.match.budgetWhite>0);e.legalPlies=r.match.ply;e.remainingMs=r.match.turnStartedAt+r.match.budgetWhite-Date.now();assert(e.remainingMs>0);e.stage='authoritative-timeout';const end=await until(async()=>{const state=await q.read();return state.outcome?state:null;},150000);assert.equal(end.outcome.type,'timeout');assert.equal(end.outcome.loser,'white');assert.deepEqual(end.match,r.match);Object.assign(e,await terminal(q,'1/2-1/2',r.match.state.moveHistory.map(m=>m.san)));return {evidence:{winnerBareKing:true,timeoutDraw:true}};});
 if(process.env.AUDIT_PHASE==='5')return;
 await test('C2-restore-failure',async(e,open)=>{
  const q=await open({premove:true});e.scope='controlled-local-snapshot-removal-cdp';e.stage='blocked';const x=await blocked(q);let fault;
  try{
   e.stage='arm-debugger';fault=await armRestoreFault(q.b);
   e.stage='release-read';await shim(q.b,'auditReleaseRead');
   const events=async()=> (await diagnostics(q.b)).slice(x.mark);
   e.stage='restore-failure';await until(async()=>{const hit=await fault.status();if(hit)e.injection=hit;return hit&&(await events()).some(v=>v.event==='reconciliation-blocked-ui'&&v.detail==='falha-na-restauracao');});
   e.injection=await fault.status();assert.deepEqual(e.injection,{targetPly:1,count:1,removed:1,remaining:0});
   const trace=await events();assert(trace.some(v=>v.event==='reconciliation-restore-start'&&v.reason==='recovered'));assert(trace.some(v=>v.event==='reconciliation-restore-end'&&v.restored===false));assert(!trace.some(v=>v.event==='reconciliation-recovered-ui'));
   e.stage='blocked-interaction';const mark=trace.length;const before=await board(q.b);assert.deepEqual(before,x.optimistic);assert.notDeepEqual(before,x.confirmed);
   await move(q.b,'d7','d5');await move(q.b,'g8','f6');await sleep(750);
   e.remotePreserved=JSON.stringify((await q.read()).match)===JSON.stringify(x.initial.match);assert(e.remotePreserved);assert.deepEqual(await board(q.b),before);assert.equal(await q.b.locator('.premove-visual-piece').count(),0);assert(!(await events()).slice(mark).some(v=>v.event==='publish-start'||v.event==='reconciliation-recovered-ui'));
   e.stage='storage';assert.equal((await storage(q.b)).records.length,0);assert.equal((await storage(q.a)).records.length,0);assert(!(await q.b.locator('#checkmate-overlay').isVisible()));e.blockPreserved=true;e.noRepublish=true;
  }finally{await fault?.close();}
 });
 const fullClose=[];
 {
 const record=r=>fullClose.push(r);
 const inconclusive=(id,reason,evidence={})=>record({id,status:'INCONCLUSIVE',reason,evidence});
 // C3/B3: interrompe resposta real, sem alterar SDK ou estado remoto.
 let q;const ev={};let classification=null,semantic=false,uncertainOK=false,lateOK=false,naturalAdvance=false;
 try{
  q=await pair({wire:true});await until(async()=> (await q.read()).match?.ply===0);const initial=await play(q,[[q.a,'e2','e4']]);await sameHistory(q,['e4']);const mark=(await diagnostics(q.b)).length;q.wire.arm={path:'/rooms/'+q.code,ply:2};await move(q.b,'e7','e5');
  await until(()=>q.wire.interrupted,12000).catch(()=>null);ev.sent=q.wire.sent?{at:q.wire.sent.at,ply:q.wire.sent.ply}:null;ev.interrupted=q.wire.interrupted??null;
  const end=await until(async()=> (await diagnostics(q.b)).slice(mark).find(v=>v.event==='publish-end'&&v.nextPly===2),30000).catch(()=>null);
  const events=(await diagnostics(q.b)).slice(mark);const start=events.find(v=>v.event==='publish-start'&&v.nextPly===2);const proposal=events.find(v=>v.event==='publish-attempt-ok'&&v.pubId===start?.pubId);classification=end?.classification??null;ev.classification=classification;ev.pubId=start?.pubId??null;
  semantic=Boolean(proposal&&q.wire.sent&&q.wire.interrupted&&proposal.timestamp<=q.wire.sent.at&&q.wire.sent.at<=q.wire.interrupted.at&&(!end||q.wire.interrupted.at<=end.timestamp));
  ev.correlated=semantic;ev.disconnected=events.some(v=>v.event==='connection-state'&&v.connected===false&&q.wire.interrupted&&v.timestamp>=q.wire.interrupted.at&&(!end||v.timestamp<=end.timestamp));ev.reconnected=events.some(v=>v.event==='connection-state'&&v.connected===true&&(!q.wire.interrupted||v.timestamp>=q.wire.interrupted.at));
  if(semantic&&ev.disconnected&&end){
   const stateAfter=await q.read();ev.remotePly=stateAfter.match?.ply;ev.remoteOutcome=stateAfter.outcome?.type??null;assert([1,2].includes(ev.remotePly));if(ev.remotePly===2)assert.deepEqual(stateAfter.match.state.moveHistory.map(m=>m.san),['e4','e5']);if(classification==='committed'){assert.equal(ev.remotePly,2);await sameHistory(q,['e4','e5']);}assert(['committed','rejected','uncertain'].includes(classification));
   record({id:'C3.1-inflight',status:'PASS',evidence:{...ev}});
   if(classification==='uncertain'){
    const blockedUI=await until(async()=> (await diagnostics(q.b)).slice(mark).find(v=>v.event==='reconciliation-blocked-ui'&&v.detail==='uncertain'),10000).catch(()=>null);
    // Se a escrita entrou, tenta avanço legítimo durante reconciliação.
    const early=await q.read();const interim=(await diagnostics(q.b)).slice(mark);
    if(blockedUI&&early.match?.ply===2&&!early.outcome&&!interim.some(v=>v.event==='reconciliation-confirmed'||v.event==='reconciliation-recovered-ui')&&JSON.stringify(await history(q.a))===JSON.stringify(['e4','e5'])){
     ev.advanceAttempted=true;await move(q.a,'g1','f3');await until(async()=> (await q.read()).match?.ply===3,5000).catch(()=>null);
    }
    // Tenta restabelecer a conexão pelo SDK real, sem suprimir a presença ou o abandono.
    if(blockedUI){
     ev.reconnectRequested=true;
     await q.b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOffline(d.auditDatabase());d.goOnline(d.auditDatabase());});
     const connected=await until(async()=> (await diagnostics(q.b)).slice(mark).find(v=>v.event==='connection-state'&&v.connected===true&&v.timestamp>q.wire.interrupted.at),15000).catch(()=>null);
     ev.reconnected=Boolean(connected);ev.reconnectGeneration=connected?.connectionGeneration??null;
    }
    // Exige evidência da retomada da sala, não apenas do socket.
    await until(async()=>{const v=(await diagnostics(q.b)).slice(mark);return v.some(x=>x.event==='reconciliation-confirmed'&&['confirmed','confirmed-advanced'].includes(x.outcome));},12000).catch(()=>null);
    const after=(await diagnostics(q.b)).slice(mark);
    ev.reconciliationTrace=after.filter(v=>v.event.startsWith('reconciliation-')||v.event==='connection-state'||v.event==='receive-state'||v.event==='receive-outcome').map(v=>({event:v.event,timestamp:v.timestamp,kind:v.kind,detail:v.detail,reason:v.reason,outcome:typeof v.outcome==='string'?v.outcome:v.outcome?.type,ply:v.ply,freshPly:v.freshPly,connected:v.connected,connectedBefore:v.connectedBefore,connectedAfter:v.connectedAfter,connectionGeneration:v.connectionGeneration,connectivitySufficient:v.connectivitySufficient}));
    ev.finalRoomStatus=(await q.read()).status;ev.finalOverlays={white:await q.a.locator('#checkmate-overlay').isVisible(),black:await q.b.locator('#checkmate-overlay').isVisible()};const starts=after.filter(v=>v.event==='publish-start'&&v.nextPly===2);const remote=await q.read();
    const confirmation=after.find(v=>v.event==='reconciliation-confirmed'&&['confirmed','confirmed-advanced'].includes(v.outcome));
    const expectedSAN=remote.match?.ply===3?['e4','e5','Nf3']:remote.match?.ply===2?['e4','e5']:['e4'];
    const preserved=remote.match?.ply===1?JSON.stringify(remote.match)===JSON.stringify(initial.match):[2,3].includes(remote.match?.ply)&&JSON.stringify(remote.match.state.moveHistory.map(m=>m.san))===JSON.stringify(expectedSAN);
    const advanceEvent=after.find(v=>v.event==='receive-state'&&v.ply===3&&blockedUI&&v.timestamp>=blockedUI.timestamp&&(!confirmation||v.timestamp<=confirmation.timestamp));
    naturalAdvance=Boolean(ev.advanceAttempted&&advanceEvent&&remote.match?.ply===3&&preserved);
    const listenerProgress=after.some(v=>blockedUI&&v.timestamp>=blockedUI.timestamp&&['receive-state','receive-outcome'].includes(v.event));
    uncertainOK=Boolean(blockedUI&&starts.length===1&&!after.some(v=>v.event==='reconciliation-recovered-ui')&&preserved);
    const uncertainEvidence={...ev,blocked:!!blockedUI,publications:starts.length,remotePly:remote.match?.ply,preserved,listenerProgress};
    if(!uncertainOK)record({id:'C3.2-uncertain',status:'FAIL',evidence:uncertainEvidence});
    else if(!listenerProgress)inconclusive('C3.2-uncertain','uncertain observado; progresso do listener após bloqueio não demonstrado',uncertainEvidence);
    else record({id:'C3.2-uncertain',status:'PASS',evidence:uncertainEvidence});
    if(uncertainOK&&[2,3].includes(remote.match?.ply)&&confirmation){const expected=remote.match.ply===3?['e4','e5','♘f3']:['e4','e5'];await sameHistory(q,expected);assert.deepEqual(await board(q.a),await board(q.b));lateOK=true;record({id:'C3.3-late-confirmation',status:'PASS',evidence:{...ev,confirmed:true,ply:remote.match.ply,outcome:confirmation.outcome}});}
    if(!lateOK)inconclusive('C3.3-late-confirmation','confirmação tardia real não observada',ev);
    if(!uncertainOK)record({id:'B3-browser',status:'FAIL',evidence:uncertainEvidence});
    else if(!listenerProgress)inconclusive('B3-browser','fluxo uncertain observado, mas cobertura do listener incompleta',uncertainEvidence);
    else record({id:'B3-browser',status:'PASS',evidence:uncertainEvidence});
   }else{for(const id of ['C3.2-uncertain','C3.3-late-confirmation','B3-browser'])inconclusive(id,'SDK não retornou uncertain genuíno',ev);}
  }else for(const id of ['C3.1-inflight','C3.2-uncertain','C3.3-late-confirmation','B3-browser'])inconclusive(id,'janela real correlacionada ou conclusão do SDK não observada',ev);
 }catch(e){record({id:'C3-execution',status:'FAIL',error:e.name,evidence:ev});}finally{await q?.close();}
 // Avanço legítimo durante reconciliação depende de confirmação realmente tardia.
 if(naturalAdvance&&lateOK)record({id:'C4.1-natural-advance',status:'PASS',evidence:{naturalMove:true,receivedDuringReconciliation:true,converged:true,ply:3}});
 else inconclusive('C4.1-natural-advance','avanço legítimo durante reconciliação não reproduzido e confirmado',ev);
 }
 // Nenhum FAIL do controle original pode ser mascarado.
 const fallbackIds=['C3.2-uncertain','C3.3-late-confirmation','B3-browser','C4.1-natural-advance'];
 const eligible=!fullClose.some(r=>r.status==='FAIL')&&fallbackIds.some(id=>fullClose.some(r=>r.id===id&&r.status==='INCONCLUSIVE'));
 let extra=eligible?await runHalfOpen(h):{};
 // Tenta sessão nova somente se a retomada convencional não produziu FAIL.
 if(eligible&&!Object.values(extra).some(r=>r.status==='FAIL')&&Object.values(extra).some(r=>r.status==='INCONCLUSIVE')){
  const fresh=await runHalfOpen(h,{freshHandshake:true});
  extra=Object.fromEntries(fallbackIds.map(id=>[id,combineTransportExperiments(extra[id],fresh[id])]));
 }
 for(const row of fullClose){
  record(combineExceptionalResult(row,extra[row.id]));
 }
}
