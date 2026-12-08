import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartPosition,legalMoves,advance,boardOutcome} from '../../../src/script/core/moveValidator.js';
import {insufficientSequence} from './insufficient-sequence.mjs';
import {lateIds} from './scenarios-late.mjs';
const coord=([r,c])=>String.fromCharCode(97+c)+(8-r);
test('D4: sequência de 34 lances legais, rei preto isolado, brancas na vez',()=>{
 let pos=createStartPosition();for(const uci of insufficientSequence){assert.equal(boardOutcome(pos).over,false);const legal=legalMoves(pos).filter(m=>coord(m.from)+coord(m.to)===uci&&!m.promo&&!m.castle);assert.equal(legal.length,1,uci);pos=advance(pos,legal[0]);}
 assert.equal(pos.ply,34);assert.equal(pos.turn,'white');assert.equal(boardOutcome(pos).over,false);assert.deepEqual(pos.board.flat().filter(p=>p?.c==='black').map(p=>p.k),['K']);assert(pos.board.flat().some(p=>p?.c==='white'&&['Q','R','P'].includes(p.k)));
});
test('identificadores das fases 5/6 são únicos',()=>{assert.equal(lateIds.length,18);assert.equal(new Set(lateIds).size,18);});

import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const previousIds=Array.from({length:13},(_,i)=>'PB'+String(i+1).padStart(2,'0')).concat('F2-normal','F3-offset','F3-read','F3-rejection','F3-rejection-gate','F3-connectivity','C1-recovery','C5-click-drag-premove','D1-timeout-blocked','D2-pgn-blocked','D2-archive-D3-convergence-D5-reconnect','C1-premove-clear','C5-promotion-castling','D5-duplicate-delivery');
test('consolidador: 45 cenários, faltas explícitas, falhas e duplicatas não aprovadas',()=>{
 const dir=mkdtempSync(join(tmpdir(),'browser-audit-merge-'));try{
  mkdirSync(join(dir,'artifacts'));
  const save=(name,results)=>writeFileSync(join(dir,'artifacts',name+'.json'),JSON.stringify({results,violations:[]}));
  const ids=[...previousIds,...lateIds];assert.equal(ids.length,45);
  save('PB05',[{id:'PB05',status:'PASS'}]);save('PB06',[{id:'PB06',status:'PASS'}]);
  const all=ids.filter(id=>!['PB05','PB06'].includes(id)).map(id=>({id,status:'PASS'}));
  const check=(rows,code,codes=['0','0','2'])=>{save('report',rows);const r=spawnSync(process.execPath,[fileURLToPath(new URL('./merge-reports.mjs',import.meta.url)),...codes],{cwd:dir,encoding:'utf8'});assert.equal(r.status,code,r.stderr);return JSON.parse(readFileSync(join(dir,'artifacts','combined.json'),'utf8'));};
  assert.equal(check(all,0).counts.PASS,45);
  assert.equal(check(all.slice(0,-1),2).counts.NOT_EXECUTABLE,1);
  assert.equal(check(all.map(r=>r.id==='C2-restore-failure'?{...r,status:'NOT_EXECUTABLE'}:r),2).counts.NOT_EXECUTABLE,1);
  assert.equal(check(all.map(r=>r.id==='C4.2-snapshot-order'?{...r,status:'FAIL'}:r),1).counts.FAIL,1);
  assert.equal(check([...all,all[0]],1).duplicates.length,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

import {isObsoleteRoomRound} from '../../../src/script/systems/onlineLobby.js';
test('C6: rodada anterior é obsoleta; mesma rodada, nova rodada e primeira observação são aceitas',()=>{
 assert.equal(isObsoleteRoomRound(1,0),true);
 assert.equal(isObsoleteRoomRound(3,1),true);
 assert.equal(isObsoleteRoomRound(1,undefined),true);
 assert.equal(isObsoleteRoomRound(1,1),false);
 assert.equal(isObsoleteRoomRound(1,2),false);
 assert.equal(isObsoleteRoomRound(null,0),false);
 assert.equal(isObsoleteRoomRound(0,0),false);
});
test('D4: mate do louco é sequência legal e termina 0-1',()=>{
 let pos=createStartPosition();for(const uci of ['f2f3','e7e5','g2g4','d8h4']){assert.equal(boardOutcome(pos).over,false);const legal=legalMoves(pos).filter(m=>coord(m.from)+coord(m.to)===uci&&!m.promo&&!m.castle);assert.equal(legal.length,1,uci);pos=advance(pos,legal[0]);}
 assert.deepEqual(boardOutcome(pos),{over:true,result:'0-1',reason:'checkmate'});
});

// Testa consolidação real isoladamente; não substitui D4 integrado.
import {runInNewContext} from 'node:vm';
test('D4: consolidação do resultado remoto exige posição terminal validada e não duplica registros',()=>{
 const source=readFileSync(new URL('../../../src/script/chess-game.js',import.meta.url),'utf8');
 const start=source.indexOf('    if (receivedFinalResult && ply > 0 && verified.shadow');
 const end=source.indexOf('\n    }',start)+6;assert(start>=0&&end>start);
 const fragment=source.slice(start,end);
 let mate=createStartPosition();for(const uci of ['f2f3','e7e5','g2g4','d8h4'])mate=advance(mate,legalMoves(mate).find(m=>coord(m.from)+coord(m.to)===uci));
 const calls=[];const ctx={receivedFinalResult:true,ply:4,verified:{shadow:mate},onlineSyncBlocked:false,resultRegistered:false,onlinePublication:{current:()=>null},boardOutcome,gameResult:'0-1',consolidateGameResult:r=>{calls.push(r);ctx.resultRegistered=true;}};
 runInNewContext(fragment,ctx);runInNewContext(fragment,ctx);assert.deepEqual(calls,['0-1']);
 for(const overrides of [{receivedFinalResult:false},{ply:0},{verified:{shadow:null}},{onlineSyncBlocked:true},{onlinePublication:{current:()=>({})}},{gameResult:'1-0'},{verified:{shadow:createStartPosition()}}]){
  ctx.resultRegistered=false;runInNewContext(fragment,{...ctx,...overrides});assert.deepEqual(calls,['0-1']);
 }
});

// C2 local testa restauração; não injeta falha no navegador.
test('C2: snapshot ausente impede restauração e mantém bloqueio; snapshot confirmado restaura',()=>{
 const source=readFileSync(new URL('../../../src/script/chess-game.js',import.meta.url),'utf8');
 const start=source.indexOf('  function restoreLastConfirmedOnlineState() {');
 const end=source.indexOf('\n  }',start)+4;assert(start>=0&&end>start);
 const calls=[];const ctx={onlinePly:1,onlineReplaySnapshots:[{moveHistory:[]}],restoreGameState:s=>calls.push(s),structuredClone,console:{error(){}}};
 const restore=runInNewContext(source.slice(start,end)+'\nrestoreLastConfirmedOnlineState;',ctx);
 assert.equal(restore(),false);assert.equal(calls.length,0);
 ctx.onlineReplaySnapshots.push({moveHistory:[{san:'e4'}]});assert.equal(restore(),true);assert.equal(calls.length,1);assert.equal(calls[0].moveHistory[0].san,'e4');
 const a=source.indexOf("      case 'recovered': {");const b=source.indexOf("      case 'timeout': {",a);assert(a>=0&&b>a);
 const fragment='(function(){switch("recovered"){'+source.slice(a,b)+'}})()';
 const events=[];const branch={uncertain:false,onlinePendingResult:{},onlineSide:'black',onlinePly:1,instrumentLog(){},restoreLastConfirmedOnlineState:()=>false,blockOnlineSync:(...args)=>events.push(args),clearOnlineSyncBlock:()=>assert.fail('bloqueio liberado'),syncAuthoritativeOnlineClock:()=>assert.fail('sincronização indevida'),verdict:{fresh:{match:{}}}};
 runInNewContext(fragment,branch);assert.deepEqual(events,[['sincronizacao-impossivel','falha-na-restauracao']]);
});

import { attachHalfOpen, combineExceptionalResult } from './half-open.mjs';
test('transporte half-open: somente ACK correlacionado interrompe navegador; servidor fecha com limite',()=>{
 const make=()=>({sent:[],closed:0,onMessage(fn){this.message=fn;},onClose(fn){this.closedHandler=fn;},send(v){this.sent.push(v);},close(){this.closed++;this.closedHandler?.();}});
 const client=make(),server=make(),wire={arm:{path:'/rooms/ABC123',ply:2}};let callback,delay;let time=100;
 attachHalfOpen(client,server,wire,()=>false,{now:()=>++time,schedule:(fn,ms)=>{callback=fn;delay=ms;return 1;},cancel:()=>{}});
 const msg=d=>JSON.stringify({t:'d',d});
 const sent=msg({a:'p',r:5,b:{p:'/rooms/ABC123',d:{match:{ply:2}}}});
 client.message(sent);assert.deepEqual(server.sent,[sent]);assert.equal(wire.sent.request,5);
 const unrelated=msg({r:4,b:{s:'ok'}});server.message(unrelated);assert.deepEqual(client.sent,[unrelated]);
 server.message(msg({r:5,b:{s:'ok'}}));assert.equal(client.closed,1);assert.equal(server.closed,0);assert.equal(delay,35000);assert.equal(wire.interrupted.ackObserved,true);
 server.message(msg({a:'d',b:{p:'/rooms/ABC123'}}));assert.deepEqual(client.sent,[unrelated]);
 callback();assert.equal(server.closed,1);wire.release();assert.equal(server.closed,1);assert(wire.upstreamReleasedAt);
});
test('transporte half-open: fechamento normal e violação não mantêm socket aberto',()=>{
 const make=()=>({closed:0,onMessage(fn){this.message=fn;},onClose(fn){this.closedHandler=fn;},send(){},close(){if(this.closed++)return;this.closedHandler?.();}});
 let client=make(),server=make();attachHalfOpen(client,server,{},()=>false);client.close();assert.equal(server.closed,1);
 client=make();server=make();attachHalfOpen(client,server,{},()=>true);client.message('{}');assert.equal(server.closed,1);assert(client.closed>=1);
});

test('controle complementar conserva FAIL, registra escopo e nunca converte resultado ausente em PASS',()=>{
 const row=status=>({id:'B3-browser',status,evidence:{mode:'full-close'}});
 const alternative=status=>({id:'B3-browser',status,evidence:{mode:'controlled-half-open'}});
 assert.equal(combineExceptionalResult(row('FAIL'),alternative('PASS')).status,'FAIL');
 assert.equal(combineExceptionalResult(row('PASS'),alternative('FAIL')).status,'FAIL');
 assert.equal(combineExceptionalResult(row('INCONCLUSIVE'),undefined).status,'INCONCLUSIVE');
 assert.equal(combineExceptionalResult(row('INCONCLUSIVE'),alternative('INCONCLUSIVE')).status,'INCONCLUSIVE');
 const result=combineExceptionalResult(row('INCONCLUSIVE'),alternative('PASS'));
 assert.equal(result.status,'PASS');assert.equal(result.evidence.fullCloseStatus,'INCONCLUSIVE');assert.equal(result.evidence.approvalScope,'controlled-half-open');
});

import { attachIndependentTransport, upstreamTarget } from './independent-transport.mjs';
import {restorationLine} from './restore-fault.mjs';
test('transporte Node independente: valida destino, preserva upstream após ACK e limpa recursos',()=>{
 const old=process.env.BROWSER_AUDIT_ISOLATED;process.env.BROWSER_AUDIT_ISOLATED='1';
 class FakeSocket extends EventTarget {
  constructor(url){super();this.url=url;this.sent=[];this.closed=0;FakeSocket.last=this;}
  send(raw){this.sent.push(raw);}
  close(){this.closed++;this.dispatchEvent(new Event('close'));}
  message(data){this.dispatchEvent(new MessageEvent('message',{data}));}
 }
 const client={sent:[],closed:0,onMessage(fn){this.message=fn;},onClose(fn){this.closedHandler=fn;},send(raw){this.sent.push(raw);},close(){this.closed++;this.closedHandler?.();}};
 const wire={arm:{path:'/rooms/ABC123',ply:2}};
 try{
  assert.throws(()=>attachIndependentTransport(client,'ws://external.invalid/',wire,()=>false,{Socket:FakeSocket}));
  attachIndependentTransport(client,'ws://127.0.0.1:9000/.ws?ns=demo-chess-audit&v=5',wire,()=>false,{Socket:FakeSocket});
  const socket=FakeSocket.last;const msg=d=>JSON.stringify({t:'d',d});
  const write=msg({a:'p',r:5,b:{p:'/rooms/ABC123',d:{match:{ply:2}}}});
  client.message(write);assert.deepEqual(socket.sent,[]);socket.dispatchEvent(new Event('open'));assert.deepEqual(socket.sent,[write]);
  const other=msg({r:4,b:{s:'ok'}});socket.message(other);assert.deepEqual(client.sent,[other]);
  socket.message(msg({r:5,b:{s:'ok'}}));assert.equal(client.closed,1);assert.equal(socket.closed,0);assert.equal(wire.independentOpened,1);assert(wire.interrupted.ackObserved);
  socket.message(other);assert.deepEqual(client.sent,[other]);wire.release();assert.equal(socket.closed,1);wire.dispose();assert.equal(socket.closed,1);assert.equal(wire.disposers.size,0);
 }finally{wire.dispose?.();if(old===undefined)delete process.env.BROWSER_AUDIT_ISOLATED;else process.env.BROWSER_AUDIT_ISOLATED=old;}
});
test('C2: breakpoint identificado de forma exclusiva no corpo real de restauração',()=>{
 const source=readFileSync(new URL('../../../src/script/chess-game.js',import.meta.url),'utf8');const line=restorationLine(source);
 assert(source.split('\n')[line].includes('onlineReplaySnapshots.find'));assert.throws(()=>restorationLine(source.replace('function restoreLastConfirmedOnlineState() {','function renamed() {')));
});

import {createDiagnosticCollector,observeDiagnostics,diagnostics} from '../diagnostics.mjs';
import {EventEmitter} from 'node:events';
import {instrumentLog} from '../../../src/script/systems/onlineLobby.js';
test('diagnósticos: clientes independentes, eventos reais e ausência de API pública de exportação',async()=>{
 const source='http://127.0.0.1:8088/src/script/systems/onlineLobby.js';
 const message=(text,url=source,type='debug')=>({text:()=>text,type:()=>type,location:()=>({url})});
 const make=()=>Object.assign(new EventEmitter(),{async evaluate(fn){return fn();}});
 const a=make(),b=make();observeDiagnostics(a,source);observeDiagnostics(b,source);
 const debug=console.debug;
 try {
  console.debug=text=>a.emit('console',message(text));
  instrumentLog('diagnostic-init',{buildFingerprint:'a'});
  console.debug=text=>b.emit('console',message(text));
  instrumentLog('publish-end',{nextPly:2,classification:'committed'});
 }finally{console.debug=debug;}
 a.emit('console',message('mensagem não relacionada'));
 a.emit('console',message('[PvP][INSTRUMENT] '+JSON.stringify({event:'invalid-source',timestamp:1}),'http://127.0.0.1:8088/other.js'));
 a.emit('console',message('[PvP][INSTRUMENT] '+JSON.stringify({event:'invalid-type',timestamp:1}),source,'log'));
 const [x,y]=await Promise.all([diagnostics(a),diagnostics(b)]);
 assert.equal(x.length,1);assert.equal(x[0].event,'diagnostic-init');assert.equal(x[0].buildFingerprint,'a');
 assert.equal(y.length,1);assert.equal(y[0].event,'publish-end');assert.equal(y[0].nextPly,2);
 x[0].event='alterado';assert.equal((await diagnostics(a))[0].event,'diagnostic-init');
 await assert.rejects(diagnostics(new EventEmitter()),/não registrada/);assert.throws(()=>observeDiagnostics(a,source),/já registrada/);
 a.emit('console',message('[PvP][INSTRUMENT] {invalid'));await assert.rejects(diagnostics(a),/inválido/);assert.equal((await diagnostics(b)).length,1);
 const lobby=await import('../../../src/script/systems/onlineLobby.js');
 for(const key of ['copyPublicationDiagnostics','exportPublicationDiagnostics','publicationDiagnosticsEnabled'])assert(!(key in lobby));
});
test('diagnósticos: limite de retenção e rejeição de registros inválidos',()=>{
 const c=createDiagnosticCollector();assert.equal(c.accept('outro log'),false);
 for(let i=0;i<3001;i++)assert(c.accept('[PvP][INSTRUMENT] '+JSON.stringify({event:'receive-state',timestamp:i,ply:i})));
 const events=c.read();assert.equal(events.length,3000);assert.equal(events[0].ply,1);assert.equal(events.at(-1).ply,3000);
 c.accept('[PvP][INSTRUMENT] '+JSON.stringify({event:'receive-state'}));assert.throws(()=>c.read(),/inválido/);
});

test('transporte independente: separa novo handshake, registra fechamento remoto sem expor URL e cancela fila',async()=>{
 const old=process.env.BROWSER_AUDIT_ISOLATED;process.env.BROWSER_AUDIT_ISOLATED='1';
 class FakeSocket extends EventTarget {
  static sockets=[];
  constructor(){super();this.sent=[];FakeSocket.sockets.push(this);}
  send(raw){this.sent.push(raw);}
  close(){this.dispatchEvent(new Event('close'));}
  message(data){this.dispatchEvent(new MessageEvent('message',{data}));}
  remoteClose(){const e=new Event('close');Object.defineProperties(e,{code:{value:1001},wasClean:{value:true},reason:{value:'private-value'}});this.dispatchEvent(e);}
 }
 const make=()=>({onMessage(fn){this.message=fn;},onClose(fn){this.closedHandler=fn;},send(){},close(){this.closedHandler?.();}});
 const wire={arm:{path:'/rooms/ABC123',ply:2}},a=make(),b=make();const url='ws://127.0.0.1:9000/.ws?ns=demo-chess-audit&v=5';
 try{
  attachIndependentTransport(a,url,wire,()=>false,{Socket:FakeSocket});const first=FakeSocket.sockets[0];first.dispatchEvent(new Event('open'));
  const msg=d=>JSON.stringify({t:'d',d});a.message(msg({a:'p',r:5,b:{p:'/rooms/ABC123',d:{match:{ply:2}}}}));first.message(msg({r:5,b:{s:'ok'}}));
  attachIndependentTransport(b,url+'&ls=private-session',wire,()=>false,{Socket:FakeSocket,reconnectDelayMs:30});assert.equal(FakeSocket.sockets.length,1);assert(wire.reconnectDelayed);
  b.message('queued');await new Promise(resolve=>setTimeout(resolve,60));assert.equal(FakeSocket.sockets.length,2);const second=FakeSocket.sockets[1];second.dispatchEvent(new Event('open'));assert.deepEqual(second.sent,['queued']);
  first.message(JSON.stringify({t:'c',d:{t:'s',d:'private-value'}}));first.remoteClose();assert.equal(wire.upstreamClose.code,1001);assert.equal(wire.upstreamClose.source,'remote-or-transport');assert(wire.upstreamClosedAt);assert(!wire.upstreamReleasedAt);
  const events=wire.transportEvents;assert(events.some(e=>e.id===2&&e.event==='route-open'&&e.resumeParameter&&e.delayMs===30));assert(events.some(e=>e.id===1&&e.event==='server-control'&&e.kind==='s'));assert(!JSON.stringify(events).includes('private-'));
  wire.dispose();assert.equal(wire.disposers.size,0);
  const w={interrupted:{at:1}},c=make();attachIndependentTransport(c,url,w,()=>false,{Socket:FakeSocket,reconnectDelayMs:30});w.dispose();await new Promise(resolve=>setTimeout(resolve,60));assert.equal(FakeSocket.sockets.length,2);assert.equal(w.disposers.size,0);
 }finally{wire.dispose?.();if(old===undefined)delete process.env.BROWSER_AUDIT_ISOLATED;else process.env.BROWSER_AUDIT_ISOLATED=old;}
});

import { resumedTransport, freshTransport, combineTransportExperiments, continuationVisualHistory } from './exceptional-half-open.mjs';
test('aceita troca limpa do socket antigo apenas com retomada e nova geração estável',()=>{
 const disconnected={event:'connection-state',timestamp:110,connected:false,connectionGeneration:2};
 const restored={event:'connection-state',timestamp:1320,connected:true,connectionGeneration:3};
 const events=[disconnected,restored];
 const base={interrupted:{at:100},independentOpened:2,upstreamClosedAt:1318,upstreamClose:{id:1,at:1318,code:1005,wasClean:true,source:'remote-or-transport'},transportEvents:[{id:1,event:'upstream-open',at:50},{id:2,event:'route-open',at:115,resumeParameter:true},{id:2,event:'upstream-open',at:1316},{id:1,event:'upstream-close',at:1318},{id:2,event:'server-control',kind:'h',at:1318}]};
 assert.deepEqual(resumedTransport(base,disconnected,restored,events),{mode:'resumed-replacement',id:2,generation:3,oldCloseCode:1005});
 assert.deepEqual(resumedTransport({...base,upstreamClosedAt:null,upstreamClose:null,transportEvents:base.transportEvents.filter(v=>v.event!=='upstream-close')},disconnected,restored,events),{mode:'parallel-upstream',id:2,generation:3});
 for(const changes of [{transportError:'upstream-error'},{upstreamReleasedAt:1310},{independentOpened:1},{upstreamClose:{...base.upstreamClose,source:'scenario-cleanup'}},{upstreamClose:{...base.upstreamClose,wasClean:false}},{upstreamClose:{...base.upstreamClose,at:1200}},{transportEvents:base.transportEvents.filter(v=>v.event!=='server-control')},{transportEvents:base.transportEvents.map(v=>v.event==='route-open'?{...v,resumeParameter:false}:v)},{transportEvents:[...base.transportEvents,{id:2,event:'upstream-close',at:1400}]}])assert.equal(resumedTransport({...base,...changes},disconnected,restored,events),null);
 assert.equal(resumedTransport(base,disconnected,{...restored,connectionGeneration:2},events),null);
 assert.equal(resumedTransport(base,disconnected,restored,[...events,{event:'connection-state',timestamp:1500,connected:false,connectionGeneration:4}]),null);
});

test('handshake novo remove somente ls no emulador autorizado',()=>{
 const url='ws://127.0.0.1:9000/.ws?ns=demo-chess-audit&v=5&ls=private-session&x=keep';
 assert.equal(upstreamTarget(url),url);
 const target=new URL(upstreamTarget(url,true));assert(!target.searchParams.has('ls'));assert.equal(target.searchParams.get('ns'),'demo-chess-audit');assert.equal(target.searchParams.get('v'),'5');assert.equal(target.searchParams.get('x'),'keep');
 assert.throws(()=>upstreamTarget('ws://external.invalid/?ns=demo-chess-audit&ls=x',true));
 assert.throws(()=>upstreamTarget('ws://127.0.0.1:9000/.ws?ns=wrong&ls=x',true));
});
test('sessão distinta exige hello real, conexão estável e upstream original aberto',()=>{
 const disconnected={event:'connection-state',timestamp:110,connected:false,connectionGeneration:2};
 const restored={event:'connection-state',timestamp:1320,connected:true,connectionGeneration:3};
 const events=[disconnected,restored];
 const wire={interrupted:{at:100},independentOpened:2,transportEvents:[{id:1,event:'upstream-open',at:50},{id:2,event:'route-open',at:115,freshHandshake:true,upstreamResumeParameter:false},{id:2,event:'upstream-open',at:1316},{id:2,event:'server-control',kind:'h',distinctSession:true,at:1318}]};
 assert.deepEqual(freshTransport(wire,disconnected,restored,events),{mode:'fresh-independent-session',id:2,generation:3});
 for(const changes of [{upstreamClosedAt:1318},{upstreamReleasedAt:1318},{transportError:'error'},{independentOpened:1},{transportEvents:wire.transportEvents.map(v=>v.kind==='h'?{...v,distinctSession:false}:v)},{transportEvents:wire.transportEvents.map(v=>v.event==='route-open'?{...v,upstreamResumeParameter:true}:v)},{transportEvents:[...wire.transportEvents,{id:1,event:'upstream-close',at:1400}]},{transportEvents:[...wire.transportEvents,{id:2,event:'local-close-request',at:1400}]}])assert.equal(freshTransport({...wire,...changes},disconnected,restored,events),null);
 assert.equal(freshTransport(wire,disconnected,restored,[...events,{event:'connection-state',timestamp:1400,connected:false,connectionGeneration:4}]),null);
});
test('novo upstream recebe URL sem ls e registra apenas comparação de sessões',async()=>{
 const old=process.env.BROWSER_AUDIT_ISOLATED;process.env.BROWSER_AUDIT_ISOLATED='1';
 class Socket extends EventTarget {static all=[];constructor(url){super();this.url=url;Socket.all.push(this);}send(){}close(){this.dispatchEvent(new Event('close'));}message(data){this.dispatchEvent(new MessageEvent('message',{data}));}}
 const client=()=>({onMessage(fn){this.message=fn;},onClose(fn){this.closed=fn;},send(){},close(){this.closed?.();}});
 const wire={freshHandshake:true,arm:{path:'/rooms/ABC123',ply:2}},a=client(),b=client();const url='ws://127.0.0.1:9000/.ws?ns=demo-chess-audit&v=5';
 try{
  attachIndependentTransport(a,url,wire,()=>false,{Socket,reconnectDelayMs:0});const one=Socket.all[0];one.dispatchEvent(new Event('open'));one.message(JSON.stringify({t:'c',d:{t:'h',d:{s:'private-initial'}}}));
  a.message(JSON.stringify({t:'d',d:{a:'p',r:5,b:{p:'/rooms/ABC123',d:{match:{ply:2}}}}}));one.message(JSON.stringify({t:'d',d:{r:5,b:{s:'ok'}}}));
  attachIndependentTransport(b,url+'&ls=private-initial',wire,()=>false,{Socket,reconnectDelayMs:0});const two=Socket.all[1];assert(!new URL(two.url).searchParams.has('ls'));two.dispatchEvent(new Event('open'));two.message(JSON.stringify({t:'c',d:{t:'h',d:{s:'private-new'}}}));
  assert(wire.transportEvents.some(v=>v.id===2&&v.event==='server-control'&&v.distinctSession===true));assert(!JSON.stringify(wire.transportEvents).includes('private-'));assert(!wire.upstreamClosedAt);assert(!wire.upstreamReleasedAt);
 }finally{wire.dispose?.();if(old===undefined)delete process.env.BROWSER_AUDIT_ISOLATED;else process.env.BROWSER_AUDIT_ISOLATED=old;}
});
test('preserva tentativas originais e nunca mascara FAIL com PASS complementar',()=>{
 const row=(status,mode)=>({id:'B3-browser',status,evidence:{mode}});
 const r=status=>row(status,'controlled-half-open'),f=status=>row(status,'controlled-fresh-handshake');
 assert.equal(combineTransportExperiments(r('FAIL'),f('PASS')).status,'FAIL');assert.equal(combineTransportExperiments(r('PASS'),f('FAIL')).status,'FAIL');assert.throws(()=>combineTransportExperiments(r('PASS'),null));
 const both=combineTransportExperiments(r('INCONCLUSIVE'),f('PASS'));assert.equal(both.status,'PASS');assert.equal(both.evidence.resumedExperiment.status,'INCONCLUSIVE');assert.equal(both.evidence.freshHandshakeExperiment.status,'PASS');
 const final=combineExceptionalResult(row('INCONCLUSIVE','full-close'),both);assert.equal(final.evidence.approvalScope,'controlled-fresh-handshake');assert.equal(final.evidence.fullCloseStatus,'INCONCLUSIVE');assert.equal(combineExceptionalResult(row('FAIL','full-close'),both).status,'FAIL');
});


import {renderMoveHistoryUI} from '../../../src/script/ui/capturedPiecesUI.js';
test('histórico real distingue os cavalos das brancas e das pretas na continuidade',()=>{
 const previous=globalThis.document;
 const element=()=>({children:[],dataset:{},classList:{add(){}},append(...items){this.children.push(...items);},appendChild(item){this.children.push(item);return item;},replaceChildren(...items){this.children=items.flatMap(item=>item.fragment?item.children:[item]);},addEventListener(){},textContent:'',scrollLeft:0});
 try{
  globalThis.document={createElement:element,createDocumentFragment:()=>({...element(),fragment:true})};
  const list=element();
  const moveHistory=['e4','e5','Nf3','Nc6'].map((san,i)=>({san,color:i%2?'black':'white'}));
  renderMoveHistoryUI({moveHistoryList:list,moveHistory,currentMoveCount:4,analysisMode:false,onMoveClick(){}});
  const actual=list.children.flatMap(row=>row.children.filter(child=>child.dataset.moveIndex!==undefined).map(child=>child.textContent));
  assert.deepEqual(actual,continuationVisualHistory);
  assert.equal(actual[2],'♘f3');assert.equal(actual[3],'♞c6');
  assert.notDeepEqual(actual,['e4','e5','♘f3','♘c6']);
 }finally{globalThis.document=previous;}
});

import {lostAdvanceWindow} from './exceptional-half-open.mjs';
test('RC-22: só reconhece perda da janela por abandono confirmado, sem publicação ou invalidação',()=>{
 const match={ply:2,turn:'white',state:{moveHistory:[{san:'e4'},{san:'e5'}]}};
 const before={status:'ready',match};
 const data={previous:before,remote:{status:'interrupted',match:structuredClone(match),terminal:true,rejoinable:false,interruptedBy:'black',departureKind:'disconnected',outcome:{type:'abandon',loser:'black'}},whiteEvents:[{event:'receive-outcome',ply:2,outcome:{type:'abandon',loser:'black'},timestamp:12}],whiteUI:{overlays:[{label:'opponent-left-title',text:'VITÓRIA POR ABANDONO!'}]},oldClose:{source:'remote-or-transport',wasClean:true,at:10},advanceStartedAt:11};
 assert.equal(lostAdvanceWindow(data),true);
 for(const patch of [{oldClose:null},{remote:{...data.remote,match:{...match,ply:3}}},{whiteUI:{overlays:[]}},{whiteEvents:[]},{whiteEvents:[...data.whiteEvents,{event:'publish-start',nextPly:3,timestamp:13}]},{whiteEvents:[...data.whiteEvents,{event:'invalidate-match'}]},{remote:{...data.remote,outcome:{type:'timeout',loser:'black'}}}])assert.equal(lostAdvanceWindow({...data,...patch}),false);
});

import {confirmedAbandonArchive} from './exceptional-half-open.mjs';
test('RC-23: ramo interrupted sem receive-outcome exige arquivo oficial, histórico e correlação',()=>{
 const match={round:0,ply:2,turn:'white',state:{moveHistory:[{san:'e4'},{san:'e5'}]}};
 const archive={registered:['game-1'],records:[{id:'game-1',mode:'online',result:'1-0',finalState:{gameOver:true,gameResult:'1-0',gameTermination:'Brancas venceram por abandono',moveHistory:match.state.moveHistory}}],stats:{pvp:{played:1,whiteWins:1,blackWins:0,draws:0}}};
 const data={previous:{status:'ready',round:0,match},remote:{status:'interrupted',round:0,match:structuredClone(match),terminal:true,rejoinable:false,interruptedBy:'black',departureKind:'disconnected',outcome:{type:'abandon',loser:'black'}},roomCode:'ZF8ZXD',whiteEvents:[{event:'receive-state',roomCode:'ZF8ZXD',side:'white',round:0,ply:2,turn:'white',timestamp:5}],whiteUI:{overlays:[{label:'opponent-left-title',text:'VITÓRIA POR ABANDONO!'}]},oldClose:{source:'remote-or-transport',wasClean:true,at:10},advanceStartedAt:11,whiteArchive:archive,whiteHistory:['e4','e5']};
 assert(confirmedAbandonArchive(archive,data.whiteHistory));assert(lostAdvanceWindow(data));
 for(const patch of [{whiteArchive:null},{whiteHistory:['e4']},{roomCode:'WRONG1'},{whiteEvents:[]},{oldClose:{...data.oldClose,wasClean:false}},{remote:{...data.remote,round:1}},{remote:{...data.remote,match:{...match,ply:3}}},{remote:{...data.remote,outcome:{type:'timeout',loser:'black'}}},{whiteUI:{overlays:[]}},{whiteEvents:[...data.whiteEvents,{event:'publish-start',nextPly:3,timestamp:12}]},{whiteEvents:[...data.whiteEvents,{event:'invalidate-match'}]},{whiteEvents:[...data.whiteEvents,{event:'receive-state',ply:3}]},{whiteEvents:[...data.whiteEvents,{event:'receive-outcome',ply:2,outcome:{type:'resign',loser:'black'},timestamp:12}]}])assert.equal(lostAdvanceWindow({...data,...patch}),false);
 for(const bad of [{...archive,registered:['other']},{...archive,records:[...archive.records,...archive.records]},{...archive,stats:{pvp:{...archive.stats.pvp,whiteWins:0}}},{...archive,records:[{...archive.records[0],result:'0-1'}]},{...archive,records:[{...archive.records[0],finalState:{...archive.records[0].finalState,gameTermination:'Brancas venceram por desistência'}}]}])assert.equal(lostAdvanceWindow({...data,whiteArchive:bad}),false);
});
