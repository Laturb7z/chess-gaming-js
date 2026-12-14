import {diagnostics} from '../diagnostics.mjs';
import {runLateScenarios} from './scenarios-late.mjs';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readFile} from 'node:fs/promises';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}throw Error('condition timeout');}
async function board(p){return p.locator('#chessboard .chess-piece').evaluateAll(es=>es.map(e=>[e.dataset.row,e.dataset.col,e.dataset.type,e.classList.contains('white')?'white':'black']).sort());}
async function move(p,from,to){for(const s of [from,to]){const col=s.charCodeAt(0)-97,row=8-Number(s[1]);await p.locator(`#chessboard [data-row="${row}"][data-col="${col}"]`).first().click();}}
async function download(p,selector){const [d]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator(selector).click()]);return readFile(await d.path(),'utf8');}
async function storage(p){return p.evaluate(async()=>{const m=await import('/src/script/systems/gameStats.js');const index=m.getFinishedGames();return {registered:JSON.parse(localStorage.getItem('chess-game-registered-results')||'[]'),stats:m.getGameStats(),index,records:await Promise.all(index.map(x=>m.loadFinishedGame(x.id)))};});}
export async function runScenarios({pair,record,adminInvalidState}){
 const pending=(id,reason)=>record({id,status:'NOT_IMPLEMENTED',reason});
 let evidence={};
 const test=async(id,fn)=>{evidence={};try{record({id,status:'PASS',evidence:await fn()});return true;}catch(e){record({id,status:'FAIL',error:e.name,stage,reason:e.code==='ERR_ASSERTION'?'assertion failed':e.message==='condition timeout'?'condition timeout':'operation failed',evidence});return false;}};
 let normal;
 let stage='pair';
 const ok=await test('F2-normal',async()=>{
  normal=await pair();const {a,b,read}=normal;
  stage='initial';await until(async()=> (await read()).match?.ply===0);
  const initial=await read();const start=await board(a);assert.equal(start.length,32);assert.deepEqual(await board(b),start);
  assert.equal(initial.match.turnStartedAt,0);assert.equal(initial.match.budgetWhite,initial.timeControl.initialTime);assert.equal(initial.match.budgetBlack,initial.timeControl.initialTime);
  const clocks=async p=>Promise.all(['#white-time','#black-time'].map(id=>p.locator(id).innerText()));
  const before=await Promise.all([clocks(a),clocks(b)]);await sleep(1100);assert.deepEqual(await Promise.all([clocks(a),clocks(b)]),before);
  const expected=(old,from,to)=>old.map(x=>x[0]===String(8-Number(from[1]))&&x[1]===String(from.charCodeAt(0)-97)?[String(8-Number(to[1])),String(to.charCodeAt(0)-97),...x.slice(2)]:x).sort();
  const sync=async expectedBoard=>{await until(async()=>JSON.stringify(await board(a))===JSON.stringify(expectedBoard)&&JSON.stringify(await board(b))===JSON.stringify(expectedBoard));};
  stage='white-move';await move(a,'e2','e4');await until(async()=> (await read()).match?.ply===1);const first=await read();const e4=expected(start,'e2','e4');assert.notDeepEqual(e4,start);await sync(e4);
  assert.equal(first.match.turn,'black');assert.equal(first.match.budgetBlack,initial.match.budgetBlack);assert(first.match.budgetWhite>0&&first.match.budgetWhite<=initial.match.budgetWhite+initial.timeControl.incrementTime);assert(first.match.turnStartedAt>0);
  stage='black-move';await move(b,'e7','e5');await until(async()=> (await read()).match?.ply===2);const state=await read();await sync(expected(e4,'e7','e5'));assert.equal(state.match.turn,'white');assert.equal(state.match.budgetWhite,first.match.budgetWhite);assert(state.match.budgetBlack>0&&state.match.budgetBlack<=first.match.budgetBlack+initial.timeControl.incrementTime);assert(state.match.turnStartedAt>=first.match.turnStartedAt);
  stage='resign';await a.locator('#resign-game-btn').click();await a.locator('#confirm-resign-btn').click();const terminal=await until(async()=>{const r=await read();return r.outcome?r:null;});assert.equal(terminal.outcome.type,'resign');assert.equal(terminal.outcome.loser,'white');assert.equal(terminal.match.ply,2);
  await Promise.all([a,b].map(p=>p.locator('#checkmate-overlay').waitFor({state:'visible'})));
  stage='pgn';const pgns=await Promise.all([a,b].map(p=>download(p,'#export-finished-pgn-btn')));for(const pgn of pgns){assert.match(pgn,/\b1\.\s*e4\s+e5\b/);assert.match(pgn,/0-1\s*$/);}
  stage='archive';const archives=await Promise.all([a,b].map(p=>until(async()=>{const s=await storage(p);return s.registered.length===1&&s.records.length===1&&s.records[0]?s:null;})));for(const x of archives)assert.deepEqual(x.stats.pvp,{played:1,whiteWins:0,blackWins:1,draws:0});
  return {ply:2,turn:state.match.turn,initialClocks:before,budgets:[initial,first,state].map(r=>({white:r.match.budgetWhite,black:r.match.budgetBlack,anchor:r.match.turnStartedAt})),pgns,archives:archives.map(x=>({registered:x.registered.length,records:x.records.length,stats:x.stats.pvp})),outcome:terminal.outcome};
 });
 if(normal)await normal.close();
 if(process.env.AUDIT_PHASE==='2')return;
 if(!ok)return;
 await test('F3-offset',async()=>{const q=await pair();try{stage='offset-initial';const {a}=q;const before=await diagnostics(a);await until(()=>a.evaluate(async()=> (await import('/__audit/database.js')).auditOffsetStatus().ready));await a.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(-6000));await until(async()=> (await diagnostics(a)).slice(before.length).some(x=>x.event==='offset-update'&&x.serverTimeOffset===-6000));await a.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(null));await until(async()=> {const events=(await diagnostics(a)).slice(before.length).filter(x=>x.event==='offset-update');return events.length>=2&&events.at(-1).serverTimeOffset!==-6000;});const status=await a.evaluate(async()=> (await import('/__audit/database.js')).auditOffsetStatus());assert.equal(status.injected,null);assert.equal((await diagnostics(a)).filter(e=>e.event==='offset-update').at(-1).serverTimeOffset,status.real);return {offsetInjected:true,restored:true,realOffset:status.real};}finally{await q.close();}});
 await test('F3-read',async()=>{const q=await pair();try{stage='read-arm';const {a,read,code}=q;const before=await read();assert.match(code,/^[A-Z0-9]{6}$/);await a.evaluate(async code=>{const d=await import('/__audit/database.js');d.auditArmRead('/rooms/'+code);window.__auditReadDone=false;window.__auditRead=d.get(d.ref(d.auditDatabase(),'rooms/'+code)).then(s=>{window.__auditReadDone=true;return s.val();});},code);await until(()=>a.evaluate(async()=> (await import('/__audit/database.js')).auditReadStatus()?.arrived));assert.equal(await a.evaluate(()=>window.__auditReadDone),false);await a.evaluate(async()=> (await import('/__audit/database.js')).auditReleaseRead());const after=await a.evaluate(()=>window.__auditRead);assert.deepEqual(after.match,before.match);return {realReadRetained:true,unchangedMatch:true};}finally{await q.close();}});
 await test('F3-rejection',async()=>{const q=await pair();try{stage='rejection-initial';const {a,b,read}=q;await until(async()=> (await read()).match?.ply===0);await move(a,'e2','e4');await until(async()=> (await read()).match?.ply===1);await until(async()=>JSON.stringify(await board(a))===JSON.stringify(await board(b)));const initial=await read();assert(initial.match.budgetBlack>20000);await sleep(7000);const mark=(await diagnostics(b)).length;await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(-6000));try{stage='rejection-injected';await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='offset-update'&&e.serverTimeOffset===-6000));stage='rejection-publish';await move(b,'e7','e5');await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='publish-end'&&e.nextPly===2));const events=(await diagnostics(b)).slice(mark);const end=events.find(e=>e.event==='publish-end'&&e.nextPly===2);const errors=events.filter(e=>e.event==='publish-error'&&e.pubId===end.pubId);stage='rejection-assertions';assert.equal(end.classification,'rejected');assert.equal(end.cause,'permission-denied');const proposals=events.filter(e=>e.event==='publish-attempt-ok'&&e.pubId===end.pubId);assert.deepEqual(proposals.map(e=>e.timing?.publicationTimeMargin),[1500,2250,2750]);assert(proposals.every(e=>e.timing.remainingBeforeMargin>0));assert(Date.now()<initial.match.turnStartedAt+initial.match.budgetBlack);assert.equal(errors.length,3);assert(errors.every(e=>e.classification==='rejected'&&/permission[_ -]?denied/i.test(e.errorCode||e.errorMessage)));assert.deepEqual(events.filter(e=>e.event==='publish-retry'&&e.pubId===end.pubId).map(e=>e.publicationMargin),[2250,2750]);assert.deepEqual((await read()).match,initial.match);return {realRejections:3,pubId:end.pubId,remoteMatchPreserved:true,margins:proposals.map(e=>e.timing.publicationTimeMargin),remainingMs:initial.match.turnStartedAt+initial.match.budgetBlack-Date.now()};}finally{await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(null));}}finally{await q.close();}});
 await test('F3-rejection-gate',async()=>{
  stage='gate-pair';const q=await pair();const {a,b,read,code}=q;
  const summarize=r=>({status:r?.status??null,round:r?.round??null,ply:r?.match?.ply??null,turn:r?.match?.turn??null,anchor:r?.match?.turnStartedAt??null,outcome:r?.outcome?.type??null});
  const observe=async()=>{const r=await read();evidence.lastRemote=summarize(r);return r;};
  const received=async(p,ply,anchor)=> (await diagnostics(p)).some(e=>e.event==='receive-state'&&e.roomCode===code&&e.round===0&&e.ply===ply&&(anchor===undefined||e.turnStartedAt===anchor));
  const cell=s=>a.locator(`#chessboard [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`).first();
  const selected=()=>cell('e2').locator('.chess-piece.selected').count();
  try{
   // A sala ready não garante que o estado inicial já foi aplicado pelos dois clientes.
   stage='gate-initial-remote';const zero=await until(async()=>{const r=await observe();return r?.status==='ready'&&r.round===0&&r.match?.ply===0&&r.match.turn==='white'&&!r.outcome?r:null;},30000);
   assert.equal(zero.match.turnStartedAt,0);evidence.initial=summarize(zero);
   stage='gate-initial-ui';await Promise.all([a,b].map(p=>p.locator('#chessboard').waitFor({state:'visible',timeout:30000})));
   await until(async()=>{const x=await board(a);return x.length===32&&isDeepStrictEqual(x,await board(b));},30000);
   stage='gate-initial-listeners';await until(async()=>await received(a,0,0)&&await received(b,0,0),30000);
   const initialBoard=await board(a);
   const expectedBoard=initialBoard.map(x=>x[0]==='6'&&x[1]==='4'?['4','4',...x.slice(2)]:x).sort();
   assert.notDeepEqual(initialBoard,expectedBoard);
   // O primeiro contato legítimo inicia o relógio; o destino exige âncora confirmada.
   stage='gate-first-contact';await cell('e2').locator('.chess-piece.white').click();evidence.selectedOnContact=!!await selected();
   stage='gate-clock-anchor';const started=await until(async()=>{const r=await observe();return r?.status==='ready'&&r.match?.ply===0&&r.match.turnStartedAt>0&&!r.outcome?r:null;},30000);
   const anchor=started.match.turnStartedAt;evidence.started=summarize(started);
   stage='gate-clock-listeners';await until(async()=>await received(a,0,anchor)&&await received(b,0,anchor),30000);
   stage='gate-clock-ui';await until(async()=>await a.locator('#white-clock.active').count()===1&&await b.locator('#white-clock.active').count()===1);
   // Repete apenas a seleção inicial, nunca o destino ou a publicação.
   stage='gate-first-selection';if(!await selected()){
    assert.equal((await observe()).match.ply,0);assert.deepEqual(await board(a),initialBoard);
    assert(!(await diagnostics(a)).some(e=>e.event==='publish-start'&&e.nextPly===1));
    await cell('e2').locator('.chess-piece.white').click();evidence.selectionRepeated=true;
   }
   await until(async()=>await selected()===1);evidence.sourceSelected=true;
   stage='gate-first-destination';await cell('e4').click();
   stage='gate-first-remote';await until(async()=> (await observe()).match?.ply===1);
   stage='gate-first-publication';await until(async()=> (await diagnostics(a)).some(e=>e.event==='publish-end'&&e.nextPly===1&&e.classification==='committed'));
   stage='gate-first-sync';await until(async()=>isDeepStrictEqual(await board(a),expectedBoard)&&isDeepStrictEqual(await board(b),expectedBoard));
   await until(async()=> (await received(b,1))&& (await b.locator('#move-history-list .history-move[data-move-index]').allTextContents()).join(' ')==='e4');
   const initial=await observe();assert.equal(initial.match.ply,1);assert.equal(initial.match.turn,'black');assert.equal(initial.match.state.moveHistory.at(-1).san,'e4');assert(initial.match.budgetBlack>20000);evidence.firstConfirmed=summarize(initial);
   await sleep(7000);const mark=(await diagnostics(b)).length;
   stage='gate-offset-injection';await b.evaluate(async code=>{const d=await import('/__audit/database.js');d.auditArmRejection('/rooms/'+code);d.auditOffset(-6000);},code);
   await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='offset-update'&&e.serverTimeOffset===-6000));
   stage='gate-publish';await move(b,'e7','e5');const held=await until(()=>b.evaluate(async()=>{const g=(await import('/__audit/database.js')).auditRejectionStatus();return g?.arrived?g:null;}));
   evidence.held=held;assert.equal(held.seen,3);assert.match(held.code,/permission[_ -]?denied/i);assert.deepEqual((await observe()).match,initial.match);
   const before=(await diagnostics(b)).slice(mark);assert.equal(before.filter(e=>e.event==='publish-error').length,2);assert(!before.some(e=>e.event==='reconciliation-start'));
   stage='gate-restore-offset';await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(null));const restored=await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffsetStatus());assert.equal(restored.injected,null);assert.equal((await diagnostics(b)).filter(e=>e.event==='offset-update').at(-1).serverTimeOffset,restored.real);
   evidence.restoredOffset=restored.real;await b.evaluate(async()=> (await import('/__audit/database.js')).auditReleaseRejection());
   stage='gate-delivery';await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='reconciliation-start'));
   const events=(await diagnostics(b)).slice(mark);const end=events.find(e=>e.event==='publish-end'&&e.nextPly===2);assert.equal(end?.cause,'permission-denied');assert.equal(events.filter(e=>e.event==='publish-error'&&e.pubId===end.pubId).length,3);assert.deepEqual(events.filter(e=>e.event==='publish-attempt-ok'&&e.pubId===end.pubId).map(e=>e.timing.publicationTimeMargin),[1500,2250,2750]);
   const remainingMs=initial.match.turnStartedAt+initial.match.budgetBlack-Date.now();assert(remainingMs>0);assert.deepEqual((await observe()).match,initial.match);
   return {...evidence,held,restoredOffset:restored.real,remainingMs,margins:[1500,2250,2750],reconciliationStarted:true};
  }catch(error){
   // Evidências sanitizadas e independentes: não exportar mensagens/credenciais do SDK.
   evidence.clients=[];
   for(const [side,p] of [['white',a],['black',b]]){
    const observed={side};
    try{observed.history=await p.locator('#move-history-list .history-move[data-move-index]').allTextContents();observed.pieces=(await board(p)).length;observed.activeClock=await p.locator('#white-clock.active').count()?'white':await p.locator('#black-clock.active').count()?'black':null;observed.invalidated=await p.locator('#invalid-match-title').isVisible();}catch{observed.uiUnavailable=true;}
    try{observed.events=(await diagnostics(p)).filter(e=>['receive-state','publish-start','publish-end','publish-error','invalidate-match','connection-state','reconciliation-start','reconciliation-blocked-ui','reconciliation-recovered-ui'].includes(e.event)).slice(-20).map(e=>({event:e.event,ply:e.ply,nextPly:e.nextPly,round:e.round,turnStartedAt:e.turnStartedAt,classification:e.classification,connected:e.connected,kind:e.kind}));}catch{observed.diagnosticsUnavailable=true;}
    evidence.clients.push(observed);
   }
   throw error;
  }finally{await q.close();}
 });
 await test('F3-connectivity',async()=>{const q=await pair();try{const {b}=q;stage='connection-initial';await until(async()=> (await diagnostics(b)).filter(e=>e.event==='connection-state').at(-1)?.connected===true);const mark=(await diagnostics(b)).length;stage='connection-offline';await b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOffline(d.auditDatabase());});const off=await until(async()=> (await diagnostics(b)).slice(mark).find(e=>e.event==='connection-state'&&e.connected===false));stage='connection-online';await b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOnline(d.auditDatabase());});const on=await until(async()=> (await diagnostics(b)).slice(mark).find(e=>e.event==='connection-state'&&e.connected===true&&e.connectionGeneration>off.connectionGeneration));return {offlineGeneration:off.connectionGeneration,onlineGeneration:on.connectionGeneration};}finally{await q.close();}});
 if(process.env.AUDIT_PHASE==='3')return;
 // Fase 4: recuperação real e convergência após nova publicação manual.
 await test('C1-recovery',async()=>{const q=await pair();try{
  const {a,b,read,code}=q;stage='C1-initial';await move(a,'e2','e4');await until(async()=> (await read()).match?.ply===1);
  await until(async()=>JSON.stringify(await board(a))===JSON.stringify(await board(b)));
  const confirmed=await board(a), initial=await read();const history=await b.locator('#move-history-list').textContent();assert.match(history,/e4/);
  await sleep(7000);const mark=(await diagnostics(b)).length;
  await b.evaluate(async code=>{const d=await import('/__audit/database.js');d.auditArmRejection('/rooms/'+code);d.auditOffset(-6000);},code);
  stage='C1-reject';await move(b,'e7','e5');const held=await until(()=>b.evaluate(async()=>{const g=(await import('/__audit/database.js')).auditRejectionStatus();return g?.arrived?g:null;}));assert.equal(held.seen,3);assert.deepEqual((await read()).match,initial.match);
  assert.notDeepEqual(await board(b),confirmed);assert(!(await diagnostics(b)).slice(mark).some(e=>e.event==='reconciliation-start'));
  stage='C1-restore-offset';await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffset(null));const offset=await b.evaluate(async()=> (await import('/__audit/database.js')).auditOffsetStatus());assert.equal(offset.injected,null);assert.equal((await diagnostics(b)).filter(e=>e.event==='offset-update').at(-1).serverTimeOffset,offset.real);
  await b.evaluate(async()=> (await import('/__audit/database.js')).auditReleaseRejection());
  stage='C1-recovery';await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='reconciliation-recovered-ui'));
  const events=(await diagnostics(b)).slice(mark),end=events.find(e=>e.event==='publish-end'&&e.nextPly===2);assert.equal(end?.classification,'rejected');assert.equal(end.cause,'permission-denied');
  const errors=events.filter(e=>e.event==='publish-error'&&e.pubId===end.pubId);assert.equal(errors.length,3);assert(errors.every(e=>e.classification==='rejected'&&/permission[_ -]?denied/i.test(e.errorCode||e.errorMessage)));
  assert.deepEqual(events.filter(e=>e.event==='publish-attempt-ok'&&e.pubId===end.pubId).map(e=>e.timing.publicationTimeMargin),[1500,2250,2750]);
  const restored=events.findIndex(e=>e.event==='reconciliation-restore-end'&&e.restored===true),released=events.findIndex(e=>e.event==='reconciliation-recovered-ui');assert(restored>=0&&released>restored);assert.deepEqual(await board(b),confirmed);assert.equal(await b.locator('#move-history-list').textContent(),history);assert.deepEqual((await read()).match,initial.match);assert.equal(await b.locator('#checkmate-overlay').isVisible(),false);assert.equal((await storage(b)).records.length,0);
  const remainingMs=initial.match.turnStartedAt+initial.match.budgetBlack-Date.now();assert(remainingMs>0);
  stage='C1-manual-retry';await move(b,'e7','e5');await until(async()=> (await read()).match?.ply===2);await until(async()=>JSON.stringify(await board(a))===JSON.stringify(await board(b)));const second=await read();assert.equal(second.match.turn,'white');assert.equal(second.match.budgetWhite,initial.match.budgetWhite);assert(second.match.budgetBlack<=initial.match.budgetBlack+initial.timeControl.incrementTime);assert.match(await b.locator('#move-history-list').textContent(),/e5/);
  stage='C1-opponent-move';const beforeKnight=await board(a);await move(a,'g1','f3');
  stage='C1-opponent-remote';const third=await until(async()=>{const r=await read();return r.match?.ply===3?r:null;});assert.equal(third.match.turn,'black');assert.equal(third.match.state.moveHistory.length,3);assert.equal(third.match.state.moveHistory.at(-1).san,'Nf3');assert.equal(third.match.budgetBlack,second.match.budgetBlack);
  stage='C1-opponent-board';const expectedKnight=beforeKnight.map(x=>x[0]==='7'&&x[1]==='6'?['5','5',...x.slice(2)]:x).sort();assert.notDeepEqual(expectedKnight,beforeKnight);await until(async()=>JSON.stringify(await board(a))===JSON.stringify(expectedKnight)&&JSON.stringify(await board(b))===JSON.stringify(expectedKnight));
  // O histórico visual usa símbolos Unicode; SAN é verificada no estado remoto.
  const visualHistory=async p=>p.locator('#move-history-list .history-move[data-move-index]').allTextContents();
  stage='C1-opponent-history-white';const whiteHistory=await until(async()=>{const h=await visualHistory(a);return JSON.stringify(h)===JSON.stringify(['e4','e5','♘f3'])?h:null;});
  stage='C1-opponent-history-black';const blackHistory=await until(async()=>{const h=await visualHistory(b);return JSON.stringify(h)===JSON.stringify(['e4','e5','♘f3'])?h:null;});
  stage='C1-opponent-publication';await until(async()=> (await diagnostics(a)).some(e=>e.event==='publish-end'&&e.nextPly===3&&e.classification==='committed'));
  stage='C1-opponent-final';assert.deepEqual((await read()).match,third.match);
  return {realRejections:3,margins:[1500,2250,2750],remainingMs,restoredBoard:true,restoredHistory:true,restoreBeforeRelease:true,manualRetry:true,opponentContinued:true,finalPly:3,finalSAN:third.match.state.moveHistory.at(-1).san,whiteHistory,blackHistory};
 }finally{await q.close();}});
 // Cenários independentes: gate de leitura real mantém a reconciliação aberta.
 const shim=(p,method,...args)=>p.evaluate(async ({method,args})=>(await import('/__audit/database.js'))[method](...args),{method,args});
 const history=p=>p.locator('#move-history-list .history-move[data-move-index]').allTextContents();
 const blocked=async(q,{queue=false}={})=>{
  const {a,b,read,code}=q;await until(async()=> (await read()).match?.ply===0);
  await move(a,'e2','e4');await until(async()=> (await read()).match?.ply===1);
  await until(async()=>JSON.stringify(await board(a))===JSON.stringify(await board(b)));
  const initial=await read(),confirmed=await board(a),mark=(await diagnostics(b)).length;
  await sleep(7000);await shim(b,'auditArmRejection','/rooms/'+code);await shim(b,'auditOffset',-6000);
  await move(b,'e7','e5');await until(async()=> (await shim(b,'auditRejectionStatus'))?.arrived);
  assert.deepEqual((await read()).match,initial.match);
  if(queue){await move(b,'g8','f6');await until(async()=>await b.locator('.premove-visual-piece').count()>0);}
  await shim(b,'auditOffset',null);
  await shim(b,'auditArmRead','/rooms/'+code);await shim(b,'auditReleaseRejection');
  await until(async()=> (await shim(b,'auditReadStatus'))?.arrived);
  const events=(await diagnostics(b)).slice(mark);assert(events.some(e=>e.event==='reconciliation-blocked-ui'&&e.kind==='reconciliando'));assert(!events.some(e=>e.event==='reconciliation-recovered-ui'));
  if(queue){assert(events.some(e=>e.event==='premove-clear'&&e.count>0));assert.equal(await b.locator('.premove-visual-piece').count(),0);}
  return {initial,confirmed,mark,optimistic:await board(b)};
 };
 const recover=async(q,x)=>{await shim(q.b,'auditReleaseRead');await until(async()=> (await diagnostics(q.b)).slice(x.mark).some(e=>e.event==='reconciliation-recovered-ui'));await until(async()=>JSON.stringify(await board(q.b))===JSON.stringify(x.confirmed));assert.deepEqual(await history(q.b),['e4']);};
 const noNewMove=async(q,x,action,label)=>{
  const mark=(await diagnostics(q.b)).length;stage=label+'-action';await action();await sleep(350);
  const observed={boardUnchanged:JSON.stringify(await board(q.b))===JSON.stringify(x.optimistic),remoteUnchanged:isDeepStrictEqual((await readRoom(q)).match,x.initial.match),newPublications:(await diagnostics(q.b)).slice(mark).filter(e=>e.event==='publish-start').length,premoveVisuals:await q.b.locator('.premove-visual-piece').count()};
  evidence[label]=observed;
  stage=label+'-board';assert(observed.boardUnchanged);
  stage=label+'-remote';assert(observed.remoteUnchanged);
  stage=label+'-publication';assert.equal(observed.newPublications,0);
  stage=label+'-queue';assert.equal(observed.premoveVisuals,0);
 };
 const readRoom=q=>q.read();
 const drag=async(p,from,to)=>{const cell=s=>p.locator(`#chessboard [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`).first();const f=await cell(from).boundingBox(),t=await cell(to).boundingBox();assert(f&&t);await p.mouse.move(f.x+f.width/2,f.y+f.height/2);await p.mouse.down();await p.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:10});await p.mouse.up();};
 await test('C5-click-drag-premove',async()=>{const q=await pair({premove:true});try{
  stage='C5-block';const x=await blocked(q);
  const clocks=async p=>({white:await p.locator('#white-time').innerText(),black:await p.locator('#black-time').innerText(),active:await p.locator('#white-clock').evaluate(e=>e.classList.contains('active'))?'white':await p.locator('#black-clock').evaluate(e=>e.classList.contains('active'))?'black':null});
  evidence.clockBefore={whiteClient:await clocks(q.a),blackClient:await clocks(q.b)};
  await noNewMove(q,x,()=>move(q.b,'d7','d5'),'C5-click');
  await noNewMove(q,x,()=>drag(q.b,'g8','f6'),'C5-drag');
  await noNewMove(q,x,()=>move(q.b,'b8','c6'),'C5-premove');
  stage='C5-clock';await sleep(2100);evidence.clockAfter={whiteClient:await clocks(q.a),blackClient:await clocks(q.b)};
  evidence.remoteClock={turn:x.initial.match.turn,anchor:x.initial.match.turnStartedAt,budget:x.initial.match.budgetBlack,remainingMs:x.initial.match.turnStartedAt+x.initial.match.budgetBlack-Date.now()};
  assert.notEqual(evidence.clockAfter.blackClient.black,evidence.clockBefore.blackClient.black);
  stage='C5-recover';await recover(q,x);return {...evidence,click:true,drag:true,premoveVisualAbsent:true,clockContinued:true};
 }finally{await q.close();}});
 await test('D1-timeout-blocked',async()=>{const q=await pair({short:true});try{stage='D1-block';const x=await blocked(q);assert.equal(x.initial.timeControl.initialTime,60000);stage='D1-expiration';const terminal=await until(async()=>{const r=await q.read();return r.outcome?r:null;},75000);assert.equal(terminal.outcome.type,'timeout');assert.equal(terminal.outcome.loser,'black');assert.deepEqual(terminal.match,x.initial.match);stage='D1-release';await shim(q.b,'auditReleaseRead');await Promise.all([q.a,q.b].map(p=>p.locator('#checkmate-overlay').waitFor({state:'visible',timeout:20000})));const archives=await Promise.all([q.a,q.b].map(p=>until(async()=>{const s=await storage(p);return s.records.length===1&&s.records[0]?s:null;})));for(const s of archives){assert.deepEqual(s.records[0].finalState.moveHistory.map(m=>m.san),['e4']);assert.equal(s.records[0].result,'1-0');assert.equal(s.stats.pvp.played,1);}return {outcome:terminal.outcome,confirmedPly:terminal.match.ply,archives:archives.map(s=>s.records.length)};}finally{await q.close();}});
 await test('D2-pgn-blocked',async()=>{const q=await pair();try{
  stage='D2-block';const x=await blocked(q);
  evidence.confirmedSAN=x.initial.match.state.moveHistory.map(m=>m.san);evidence.localHistory=await history(q.b);
  stage='D2-live-export-download';const pgn=await download(q.b,'#export-pgn-btn');
  // Registra movetext e resultado, sem dados dos cabeçalhos.
  evidence.movetext=pgn.split(/\r?\n/).filter(line=>!line.trimStart().startsWith('[')).join(' ').trim().slice(0,2000);
  stage='D2-live-export-confirmed';assert.match(pgn,/\b1\.\s*e4\b/);
  stage='D2-live-export-unconfirmed';assert.doesNotMatch(pgn,/\b1\.\s*e4\s+e5\b/);
  stage='D2-recover';await recover(q,x);return {...evidence,confirmedOnly:true};
 }finally{await q.close();}});
 await test('D2-archive-D3-convergence-D5-reconnect',async()=>{const q=await pair();try{stage='D2-recover';const x=await blocked(q);await recover(q,x);stage='D3-retry';await move(q.b,'e7','e5');await until(async()=> (await q.read()).match?.ply===2);await until(async()=>JSON.stringify(await history(q.a))===JSON.stringify(['e4','e5'])&&JSON.stringify(await history(q.b))===JSON.stringify(['e4','e5']));assert.deepEqual(await board(q.a),await board(q.b));const fens=await Promise.all([q.a,q.b].map(p=>download(p,'#export-fen-btn')));assert.equal(fens[0],fens[1]);stage='D2-terminal';await q.a.locator('#resign-game-btn').click();await q.a.locator('#confirm-resign-btn').click();await Promise.all([q.a,q.b].map(p=>p.locator('#checkmate-overlay').waitFor({state:'visible'})));const pgns=await Promise.all([q.a,q.b].map(p=>download(p,'#export-finished-pgn-btn')));assert.equal(pgns[0],pgns[1]);assert.match(pgns[0],/\b1\.\s*e4\s+e5\b/);assert.match(pgns[0],/0-1\s*$/);const archives=await Promise.all([q.a,q.b].map(p=>until(async()=>{const s=await storage(p);return s.records.length===1&&s.records[0]?s:null;})));for(const s of archives){assert.deepEqual(s.records[0].finalState.moveHistory.map(m=>m.san),['e4','e5']);assert.deepEqual(s.records[0].states.map(t=>t.moveHistory.length),[0,1,2]);assert.equal(s.registered.length,1);assert.equal(s.stats.pvp.played,1);}stage='D5-reconnect';const mark=(await diagnostics(q.b)).length;await q.b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOffline(d.auditDatabase());});await until(async()=> (await diagnostics(q.b)).slice(mark).some(e=>e.event==='connection-state'&&e.connected===false));await q.b.evaluate(async()=>{const d=await import('/__audit/database.js');d.goOnline(d.auditDatabase());});await until(async()=> (await diagnostics(q.b)).slice(mark).some(e=>e.event==='connection-state'&&e.connected===true));await sleep(1000);assert.deepEqual(await storage(q.b),archives[1]);assert.deepEqual(await storage(q.a),archives[0]);return {fensEqual:true,pgnsEqual:true,replayPlies:[0,1,2],archivesStable:true};}finally{await q.close();}});
 await test('C1-premove-clear',async()=>{const q=await pair({premove:true});try{stage='C1-queued-premove';const x=await blocked(q,{queue:true});await recover(q,x);await move(q.b,'e7','e5');await until(async()=> (await q.read()).match?.ply===2);await move(q.a,'g1','f3');await until(async()=> (await q.read()).match?.ply===3);await sleep(1200);assert.equal((await q.read()).match.ply,3);assert.equal(await q.b.locator('.premove-visual-piece').count(),0);return {queueCleared:true,noStaleExecution:true};}finally{await q.close();}});
 await test('C5-promotion-castling',async()=>{
  const cases=[
   {name:'promotion',moves:['h2h3','a7a5','h3h4','a5a4','g2g3','a4a3','g3g4','a3b2','f2f3'],reject:'h7h6',special:'b2a1'},
   ...[false,true].map(chess960=>({name:chess960?'chess960-518':'classic',chess960,moves:['e2e4','e7e5','g1f3','b8c6','f1c4','g8f6','d2d3','f8e7','h2h3'],reject:'a7a6',special:chess960?'e8h8':'e8g8'}))
  ];
  evidence.cases=[];
  for(const c of cases){const q=await pair({chess960:c.chess960});try{
   const {a,b,read,code}=q;stage=c.name+'-setup';
   const received=async(p,ply,anchor)=>(await diagnostics(p)).some(e=>e.event==='receive-state'&&e.roomCode===code&&e.round===0&&e.ply===ply&&e.turnStartedAt===anchor);
   const cell=s=>a.locator(`#chessboard [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`).first();
   const summarize=r=>({status:r?.status??null,round:r?.round??null,ply:r?.match?.ply??null,turn:r?.match?.turn??null,anchor:r?.match?.turnStartedAt??null,outcome:r?.outcome?.type??null});
   const zero=await until(async()=>{const r=await read();return r?.status==='ready'&&r.round===0&&r.match?.ply===0&&r.match.turn==='white'&&!r.outcome?r:null;});
   assert.equal(zero.match.turnStartedAt,0);
   if(c.chess960){assert.equal(zero.variant,'chess960');assert.equal(zero.chess960Position,518);}
   stage=c.name+'-initial-ui';await Promise.all([a,b].map(p=>p.locator('#chessboard').waitFor({state:'visible',timeout:20000})));
   await until(async()=>{const x=await board(a);return x.length===32&&isDeepStrictEqual(x,await board(b));});
   await until(async()=>await received(a,0,0)&&await received(b,0,0));
   const initialBoard=await board(a),first=c.moves[0],source=cell(first.slice(0,2)).locator('.chess-piece.white'),selected=()=>cell(first.slice(0,2)).locator('.chess-piece.selected').count();
   // O destino só pode ser acionado após a confirmação da âncora inicial.
   stage=c.name+'-first-contact';await source.click();
   stage=c.name+'-clock-anchor';const started=await until(async()=>{const r=await read();return r?.status==='ready'&&r.match?.ply===0&&r.match.turnStartedAt>0&&!r.outcome?r:null;});
   await until(async()=>await received(a,0,started.match.turnStartedAt)&&await received(b,0,started.match.turnStartedAt));
   await until(async()=>await a.locator('#white-clock.active').count()===1&&await b.locator('#white-clock.active').count()===1);
   stage=c.name+'-first-selection';if(!await selected()){
    assert.equal((await read()).match.ply,0);assert.deepEqual(await board(a),initialBoard);
    assert(!(await diagnostics(a)).some(e=>e.event==='publish-start'&&e.roomCode===code&&e.nextPly===1));
    await source.click();
   }
   await until(async()=>await selected()===1);
   for(const [i,m] of c.moves.entries()){
    const mover=i%2?b:a,receiver=i%2?a:b,ply=i+1;
    stage=c.name+'-ply-'+ply+'-input';if(i===0)await cell(m.slice(2)).click();else await move(mover,m.slice(0,2),m.slice(2));
    stage=c.name+'-ply-'+ply+'-remote';const committed=await until(async()=>{const r=await read();evidence.lastSetupRemote=summarize(r);return r.match?.ply===ply?r:null;});
    stage=c.name+'-ply-'+ply+'-publication';await until(async()=> (await diagnostics(mover)).some(e=>e.event==='publish-end'&&e.roomCode===code&&e.round===0&&e.nextPly===ply&&e.classification==='committed'));
    stage=c.name+'-ply-'+ply+'-sync';await until(async()=>await received(receiver,ply,committed.match.turnStartedAt)&&isDeepStrictEqual(await board(a),await board(b)));
   }
   const initial=await read(),confirmed=await board(b),mark=(await diagnostics(b)).length;assert.equal(initial.match.turn,'black');
   stage=c.name+'-reject';await sleep(7000);await shim(b,'auditArmRejection','/rooms/'+code);await shim(b,'auditOffset',-6000);await move(b,c.reject.slice(0,2),c.reject.slice(2));await until(async()=> (await shim(b,'auditRejectionStatus'))?.arrived);assert.deepEqual((await read()).match,initial.match);
   await shim(b,'auditOffset',null);await shim(b,'auditArmRead','/rooms/'+code);await shim(b,'auditReleaseRejection');await until(async()=> (await shim(b,'auditReadStatus'))?.arrived);assert((await diagnostics(b)).slice(mark).some(e=>e.event==='reconciliation-blocked-ui'&&e.kind==='reconciliando'));
   const x={initial,optimistic:await board(b)};
   await noNewMove(q,x,()=>move(b,c.special.slice(0,2),c.special.slice(2)),c.name+'-blocked');assert.equal(await b.locator('#promotion-overlay').isVisible(),false);
   stage=c.name+'-recover';await shim(b,'auditReleaseRead');await until(async()=> (await diagnostics(b)).slice(mark).some(e=>e.event==='reconciliation-recovered-ui'));await until(async()=>isDeepStrictEqual(await board(b),confirmed));
   stage=c.name+'-positive';await move(b,c.special.slice(0,2),c.special.slice(2));if(c.name==='promotion'){await b.locator('#promotion-overlay').waitFor({state:'visible'});await b.locator('[data-promotion="Queen"]').click();}
   const final=await until(async()=>{const r=await read();return r.match?.ply===initial.match.ply+1?r:null;});const san=final.match.state.moveHistory.at(-1).san;assert.match(san,c.name==='promotion'?/=Q/:/^O-O[+#]?$/);await until(async()=>isDeepStrictEqual(await board(a),await board(b)));evidence.cases.push({name:c.name,blocked:true,positiveSAN:san,ply:final.match.ply});
  }catch(error){
   // Registra apenas estado e eventos sanitizados do caso que falhou.
   evidence.failedCase=c.name;evidence.clients=[];
   try{const r=await q.read();evidence.lastRemote={status:r?.status??null,round:r?.round??null,ply:r?.match?.ply??null,turn:r?.match?.turn??null,anchor:r?.match?.turnStartedAt??null,outcome:r?.outcome?.type??null};}catch{evidence.remoteUnavailable=true;}
   for(const [side,p] of [['white',q.a],['black',q.b]]){
    const row={side};evidence.clients.push(row);
    try{row.history=await history(p);row.pieces=(await board(p)).length;row.activeClock=await p.locator('#white-clock.active').count()?'white':await p.locator('#black-clock.active').count()?'black':null;}catch{row.uiUnavailable=true;}
    try{row.events=(await diagnostics(p)).filter(e=>e.roomCode===q.code&&['receive-state','publish-start','publish-end','publish-error','connection-state'].includes(e.event)).slice(-20).map(e=>({event:e.event,ply:e.ply,nextPly:e.nextPly,round:e.round,turnStartedAt:e.turnStartedAt,classification:e.classification,connected:e.connected}));}catch{row.diagnosticsUnavailable=true;}
   }
   throw error;
  }finally{await q.close();}}
  return evidence;
 });
 await test('D5-duplicate-delivery',async()=>{const q=await pair();try{
  const pages=[q.a,q.b],sides=['white','black'],marks=[];
  evidence.clients=sides.map(side=>({side}));
  stage='D5-setup';await until(async()=> (await q.read()).match?.ply===0);
  const cell=s=>q.a.locator(`#chessboard [data-row="${8-Number(s[1])}"][data-col="${s.charCodeAt(0)-97}"]`).first();
  const selected=()=>cell('e2').locator('.chess-piece.selected').count();
  await until(async()=>{const a=await board(q.a);return a.length===32&&isDeepStrictEqual(a,await board(q.b));});
  for(const p of pages)await until(async()=> (await diagnostics(p)).some(e=>e.event==='receive-state'&&e.roomCode===q.code&&e.ply===0&&e.turnStartedAt===0));
  await cell('e2').locator('.chess-piece.white').click();
  const anchored=await until(async()=>{const r=await q.read();return r.match?.ply===0&&r.match.turnStartedAt>0?r:null;});
  for(const p of pages)await until(async()=> (await diagnostics(p)).some(e=>e.event==='receive-state'&&e.roomCode===q.code&&e.ply===0&&e.turnStartedAt===anchored.match.turnStartedAt));
  if(!await selected())await cell('e2').locator('.chess-piece.white').click();
  await until(async()=>await selected()===1);await cell('e4').click();
  await until(async()=> (await q.read()).match?.ply===1);
  await until(async()=> (await diagnostics(q.a)).some(e=>e.event==='publish-end'&&e.nextPly===1&&e.classification==='committed'));
  await until(async()=>isDeepStrictEqual(await board(q.a),await board(q.b))&&isDeepStrictEqual(await history(q.a),['e4'])&&isDeepStrictEqual(await history(q.b),['e4']));
  stage='D5-arm';for(const [i,p] of pages.entries()){
   const events=await diagnostics(p);assert(events.some(e=>e.event==='receive-state'&&e.roomCode===q.code&&e.side===sides[i]&&e.ply===1));
   marks[i]=events.length;evidence.clients[i].mark=marks[i];await shim(p,'auditArmDuplicate','/rooms/'+q.code);
   assert.equal((await shim(p,'auditDuplicateStatus'))?.deliveries,0);
  }
  stage='D5-resign';await q.a.locator('#resign-game-btn').click();await q.a.locator('#confirm-resign-btn').click();const terminal=await until(async()=>{const r=await q.read();return r.outcome?r:null;});assert.equal(terminal.outcome.type,'resign');assert.equal(terminal.outcome.loser,'white');
  evidence.terminal={round:terminal.round??0,ply:terminal.match.ply,outcome:terminal.outcome};
  const inspect=async(i)=>{const p=pages[i],row=evidence.clients[i];row.adapter=await shim(p,'auditDuplicateStatus');const events=await diagnostics(p);row.totalEvents=events.length;row.outcomes=events.slice(marks[i]).filter(e=>e.event==='receive-outcome'&&e.roomCode===q.code&&e.side===sides[i]&&e.round===(terminal.round??0)&&e.ply===terminal.match.ply&&e.outcome?.type==='resign'&&e.outcome.loser==='white').map(e=>({timestamp:e.timestamp,ply:e.ply,round:e.round}));return row;};
  for(const [i,side] of sides.entries()){
   stage=`D5-${side}-adapter`;await until(async()=>{const x=await inspect(i);return x.adapter?.deliveries===2;});
   assert.equal(evidence.clients[i].adapter.attempts,2);assert.equal(evidence.clients[i].adapter.sameSnapshot,true);assert.equal(evidence.clients[i].adapter.callbackError,null);
   // Duas entregas do SDK podem ser agrupadas em uma única confirmação REST.
   stage=`D5-${side}-outcome`;await until(async()=> (await inspect(i)).outcomes.length>=1);
  }
  stage='D5-storage';const archives=await Promise.all(pages.map(p=>until(async()=>{const s=await storage(p);return s.records.length===1&&s.records[0]?s:null;})));for(const s of archives){assert.equal(s.registered.length,1);assert.deepEqual(s.stats.pvp,{played:1,whiteWins:0,blackWins:1,draws:0});assert.deepEqual(s.records[0].finalState.moveHistory.map(m=>m.san),['e4']);assert.equal(s.records[0].result,'0-1');}
  await sleep(1200);for(const [i,p] of pages.entries()){const row=await inspect(i);assert.equal(row.adapter.deliveries,2);assert(row.outcomes.length>=1);assert.deepEqual(await storage(p),archives[i]);}assert.deepEqual((await q.read()).match,terminal.match);assert.deepEqual((await q.read()).outcome,terminal.outcome);return {...evidence,sameSnapshotDeliveredTwice:true,archives:archives.map(s=>s.records.length),statsStable:true};
 }catch(error){
  for(const [i,p] of [q.a,q.b].entries()){
   const row=evidence.clients?.[i];if(!row)continue;
   try{row.adapter=await shim(p,'auditDuplicateStatus');}catch{row.adapterUnavailable=true;}
   try{row.recent=(await diagnostics(p)).filter(e=>['receive-state','receive-outcome','connection-state','publish-end'].includes(e.event)&&e.roomCode===q.code).slice(-12).map(e=>({event:e.event,side:e.side,round:e.round,ply:e.ply,outcome:e.outcome?.type,classification:e.classification}));}catch{row.diagnosticsUnavailable=true;}
   try{const s=await storage(p);row.storage={records:s.records.length,registered:s.registered.length,played:s.stats.pvp.played};}catch{row.storageUnavailable=true;}
  }
  throw error;
 }finally{await q.close();}});
 if(process.env.AUDIT_PHASE==='4')return;
 await runLateScenarios({pair,record,adminInvalidState,until,sleep,diagnostics,board,move,download,storage,shim,history,blocked,recover});
}
