import {observeDiagnostics,diagnostics} from '../diagnostics.mjs';
import {attachIndependentTransport} from './independent-transport.mjs';
import {runScenarios} from './scenarios.mjs';
import assert from 'node:assert/strict';import {readFile,mkdir,writeFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {chromium} from 'playwright';import {initializeTestEnvironment} from '@firebase/rules-unit-testing';import {startServer} from './server.mjs';import {allowed,mapped,origin,project,fingerprint,rulesHash} from './safety.mjs';
const results=[],violations=[],expected=[],served=new Map(),responseTasks=[],browserEvents=[];let browser,server,env;const contexts=[];let abortScheduled=false,violated=false;function violation(item){violated=true;violations.push(item);if(!abortScheduled){abortScheduled=true;queueMicrotask(()=>browser?.close().catch(()=>{}));}}const out='artifacts';const isolatedProbe=process.env.AUDIT_PROBE||'';await mkdir(out,{recursive:true});
const hash=b=>createHash('sha256').update(b).digest('hex');
async function check(id,fn){try{const evidence=await fn();results.push({id,status:'PASS',evidence});}catch(e){results.push({id,status:'FAIL',error:String(e.name||'Error')});throw e;}}
// Não exporta mensagens arbitrárias do navegador, URLs, tokens ou dados de autenticação.
function safeError(e){const message=String(e.message||'');const known=['Auth não inicializado','Database não inicializado','conexão falsa não observada','código de sala inesperado','operação nem pendente nem rejeitada','console sem erro de criação','botão não liberado'];if(known.includes(message))return message;if(/timeout/i.test(message))return 'timeout';if(/import|module/i.test(message))return 'module/import error';if(/execution context|evaluate/i.test(message))return 'browser evaluation error';if(e.name==='AssertionError')return 'assertion failed';return 'unexpected error';}
// Verifica a disponibilidade real do endpoint local, sem simular respostas do SDK.
async function databaseAvailability(){
 const {connect}=await import('node:net');
 return new Promise(resolve=>{const socket=connect(9000,'127.0.0.1');
  const finish=value=>{socket.destroy();resolve(value);};
  socket.setTimeout(2000,()=>finish('timeout'));
  socket.once('connect',()=>finish('available'));
  socket.once('error',e=>finish(e.code==='ECONNREFUSED'?'refused':'error'));
 });
}
const databaseChecks=[];
const adminEligible=new Set();
async function context(probe=null,mode='normal',wire=null){const c=await browser.newContext({serviceWorkers:'block'});contexts.push(c);await c.route('**/*',async r=>{if(violated)return r.abort();const url=r.request().url();if(mode==='missing'&&mapped.get(url)==='/__audit/app.js'){expected.push({kind:'missing-adapter'});return r.abort();}if(mapped.has(url)){const target=mapped.get(url);if(mode==='broken'&&target==='/__audit/app.js')return r.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'throw new Error("audit-broken")'});if(target.endsWith('.css')){const css=await readFile('node_modules/@fortawesome/fontawesome-free/css/all.min.css','utf8');if(violated)return r.abort();return r.fulfill({contentType:'text/css',body:css.replaceAll('../webfonts/',origin+'/__vendor/@fortawesome/fontawesome-free/webfonts/')});}if(mode==='wrong-namespace'&&target==='/__audit/app.js')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:`import {auditWrongNamespace} from ${JSON.stringify(origin+target)}; auditWrongNamespace(); export * from ${JSON.stringify(origin+target)};`});if(target==='/__audit/database.js'&&mode!=='raw-database-probe'){
 const availability=await databaseAvailability();databaseChecks.push(availability);
 if(violated)return r.abort();
 if(availability!=='available')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'throw new Error("audit-database-unavailable")'});
 }if(target.startsWith('/__audit/'))return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:`export * from ${JSON.stringify(origin+target)};`});const body=await readFile('node_modules'+target.slice(9));if(violated)return r.abort();return r.fulfill({contentType:'text/javascript',body});}if(allowed(url))return r.continue();const item={kind:'http',url:new URL(url).origin};if(probe===url)expected.push(item);else violation(item);await r.abort().catch(()=>{});});await c.routeWebSocket('**/*',ws=>{if(violated){ws.close();return;}const url=ws.url();if(allowed(url,true)){
 if(wire?.mode==='half-open'){try{attachIndependentTransport(ws,url,wire,()=>violated);}catch{wire.transportError='independent-setup';ws.close();}return;}
 const serverSocket=ws.connectToServer();
 if(wire){
  // Somente conexão local: observa a escrita real e interrompe a entrega de sua resposta.
  const envelope=raw=>{try{const msg=JSON.parse(typeof raw==='string'?raw:raw.toString());return msg.t==='d'?msg.d:null;}catch{return null;}};
  ws.onMessage(raw=>{if(violated){ws.close();return;}const e=envelope(raw),body=e?.b;serverSocket.send(raw);if(wire.arm&&!wire.sent&&e?.a==='p'&&body?.p===wire.arm.path&&body?.d?.match?.ply===wire.arm.ply&&Number.isInteger(e.r)){wire.sent={request:e.r,at:Date.now(),ply:wire.arm.ply,socket:serverSocket};}});
  serverSocket.onMessage(raw=>{if(violated){ws.close();return;}const e=envelope(raw);if(wire.sent&&!wire.interrupted&&serverSocket===wire.sent.socket&&e?.r===wire.sent.request){wire.interrupted={at:Date.now(),ackObserved:true};serverSocket.close();ws.close();return;}ws.send(raw);});
 }
 return;
}const item={kind:'ws',url:new URL(url).origin};if(probe===url)expected.push(item);else violation(item);ws.close();});return c;}
async function page(c){const p=await c.newPage();observeDiagnostics(p,origin+'/src/script/systems/onlineLobby.js');const modules=new Map();served.set(p,modules);p.on('console',m=>browserEvents.push({type:m.type()}));p.on('pageerror',()=>browserEvents.push({type:'pageerror'}));p.on('response',r=>{const task=(async()=>{try{const u=new URL(r.url());if(u.origin===origin&&u.pathname.startsWith('/src/')&&u.pathname.endsWith('.js')){const actual=hash(await r.body());const original=hash(await readFile('../../..'+u.pathname));modules.set(u.pathname,{actual,original});if(actual!==original)violation({kind:'integrity',path:u.pathname});}}catch{violation({kind:'response-integrity'});}})();responseTasks.push(task);});await p.goto(origin,{waitUntil:'load'});return p;}
async function openLobby(p){await p.locator('input[name="game-mode"][value="online"]').check();}
async function room(p){return p.evaluate(async()=>{const d=await import('/__audit/database.js');const a=await import('/__audit/auth.js');return {uid:a.auditAuth()?.currentUser?.uid,ready:!!d.auditDatabase()};});}
async function negativeImport(mode){
 const c=await context(null,mode);try{
 const p=await c.newPage();let createError=false;p.on('console',m=>{if(m.type()==='error'&&m.text().startsWith('[PvP] Criar sala:'))createError=true;});
 await p.goto(origin,{waitUntil:'load'});await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();
 await p.waitForFunction(()=>document.querySelector('#online-room-status').textContent.startsWith('Não foi possível criar:'),null,{timeout:30000});
 assert(createError);assert.equal(await p.locator('#online-room-code').inputValue(),'');
 if(mode==='missing')assert(expected.some(x=>x.kind==='missing-adapter'));if(mode==='broken')assert.match(await p.locator('#online-room-status').textContent(),/audit-broken/);
 return {mode,realBootstrap:true,createFailed:true};
 }finally{await c.close();}}

try{
 assert.equal(process.env.BROWSER_AUDIT_ISOLATED,'1','execute dentro do namespace de rede');
 const rules=await readFile('../../../database.rules.json','utf8');assert.equal(hash(rules),rulesHash);assert.equal(await readFile('../database.rules.json','utf8'),rules);
 if(isolatedProbe!=='PB06')env=await initializeTestEnvironment({projectId:project,database:{host:'127.0.0.1',port:9000,rules}});
 server=await startServer();browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
 if(isolatedProbe){
 if(isolatedProbe==='PB06'){
 // Mantém evidências parciais mesmo quando uma das duas observações falha.
 const evidence={natural:{},guard:{},stages:[]};
 const stage=async(name,fn)=>{try{const value=await fn();evidence.stages.push({name,status:'PASS'});return value;}catch(e){evidence.stages.push({name,status:'FAIL',errorName:String(e.name||'Error'),errorMessage:safeError(e)});throw e;}};
 const errors=[];
 try{
  await stage('initial-port-refused',async()=>assert.equal(await databaseAvailability(),'refused'));
  const raw=await context(null,'raw-database-probe');
  try{
   const p=await stage('natural-load',()=>page(raw));
   await stage('natural-create',async()=>{await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();});
   // Usa evaluate com prazo explícito, sem depender de import() relativo no polling do Playwright.
   const observation=await stage('natural-observe',()=>p.evaluate(async()=>{
    const a=await import(location.origin+'/__audit/auth.js');const d=await import(location.origin+'/__audit/database.js');
    const deadline=Date.now()+15000;while((!a.auditAuth()?.currentUser||!d.auditDatabase())&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
    const authenticated=!!a.auditAuth()?.currentUser, databaseInitialized=!!d.auditDatabase(),values=[];
    if(databaseInitialized){const off=d.onValue(d.ref(d.auditDatabase(),'.info/connected'),s=>values.push(s.val()));try{await new Promise(r=>setTimeout(r,5000));}finally{off();}}
    return {authenticated,databaseInitialized,values,roomCreated:!!document.querySelector('#online-room-code').value,busy:document.querySelector('#create-online-room').disabled,explicitFailure:document.querySelector('#online-room-status').textContent.startsWith('Não foi possível criar:')};
   }));
   evidence.natural=observation;
   await stage('natural-assert',async()=>{assert(observation.authenticated,'Auth não inicializado');assert(observation.databaseInitialized,'Database não inicializado');assert(observation.values.length>0&&observation.values.every(v=>v===false),'conexão falsa não observada');assert(!observation.roomCreated,'código de sala inesperado');assert(observation.busy||observation.explicitFailure,'operação nem pendente nem rejeitada');});
  }finally{await raw.close();}
 }catch(e){errors.push('natural');}
 try{
  const guarded=await context();try{
   const p=await stage('guard-load',()=>page(guarded));let createError=false;p.on('console',m=>{if(m.type()==='error'&&m.text().startsWith('[PvP] Criar sala:'))createError=true;});
   const before=databaseChecks.length;
   await stage('guard-create',async()=>{await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();});
   await stage('guard-observe',async()=>{await p.waitForFunction(()=>document.querySelector('#online-room-status').textContent.includes('audit-database-unavailable'),null,{timeout:15000});await p.locator('#create-online-room').waitFor({state:'visible'});});
   evidence.guard={createError,roomCreated:!!(await p.locator('#online-room-code').inputValue()),enabled:await p.locator('#create-online-room').isEnabled(),checks:databaseChecks.slice(before),availability:await databaseAvailability()};
   await stage('guard-assert',async()=>{assert(evidence.guard.createError,'console sem erro de criação');assert(!evidence.guard.roomCreated,'código de sala inesperado');assert(evidence.guard.enabled,'botão não liberado');assert.deepEqual(evidence.guard.checks,['refused']);assert.equal(evidence.guard.availability,'refused');assert.deepEqual(violations,[]);});
  }finally{await guarded.close();}
 }catch(e){errors.push('guard');}
 results.push({id:'PB06',status:errors.length?'FAIL':'PASS',evidence:{...evidence,errors,failureSource:'audit-adapter-availability-guard',positiveControl:'PB09/PB11'}});

 }else{
 await check(isolatedProbe,async()=>{const port=isolatedProbe==='PB05'?9099:9000;const {connect}=await import('node:net');const absent=await new Promise(resolve=>{const socket=connect(port,'127.0.0.1');socket.once('connect',()=>{socket.destroy();resolve(false);});socket.once('error',e=>resolve(e.code==='ECONNREFUSED'));});assert(absent);const c=await context();const p=await page(c);await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();try{await p.waitForFunction(()=>document.querySelector('#online-room-status').textContent.startsWith('Não foi possível criar:'),null,{timeout:25000});}catch(e){if(e.name!=='TimeoutError')throw e;assert.equal(await p.locator('#online-room-code').inputValue(),'');return {absent:true,explicitFailure:false};}assert.equal(await p.locator('#online-room-code').inputValue(),'');return {absent:true,explicitFailure:true};});
 if(!results[0].evidence.explicitFailure)results[0].status='INCONCLUSIVE';
 }

 }else{
 // Controles de importação são isolados; tentativas esperadas não autorizam tráfego.
 await check('PB01',()=>negativeImport('missing'));
 await check('PB02',()=>negativeImport('broken'));
 for(const [id,url,ws] of [['PB03','http://blocked.invalid/probe',false],['PB04','ws://blocked.invalid/probe',true]])await check(id,async()=>{const c=await context(url);try{const p=await c.newPage();await p.goto(origin+'/__audit/app.js');const n=expected.length;await p.evaluate(async({url,ws})=>{if(!ws){await fetch(url).catch(()=>{});return;}await new Promise((ok,no)=>{const s=new WebSocket(url);s.onclose=ok;s.onerror=()=>{};setTimeout(()=>no(Error('ws timeout')),5000);});},{url,ws});assert.equal(expected.length,n+1);}finally{await c.close();}});
 // Indisponibilidade real dos emuladores exige execução separada; não simular aprovação.
 for(const id of ['PB05','PB06'])results.push({id,status:'NOT_EXECUTABLE',reason:'executado separadamente'});await check('PB07',async()=>{
 const c=await context(null,'wrong-namespace');try{
 const traffic=[];c.on('request',r=>{const u=new URL(r.url());if(['9000','9099'].includes(u.port))traffic.push(u.port);});
 const p=await c.newPage();let createError=false;p.on('console',m=>{if(m.type()==='error'&&m.text().startsWith('[PvP] Criar sala:'))createError=true;});
 await p.goto(origin,{waitUntil:'load'});await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();
 await p.waitForFunction(()=>document.querySelector('#online-room-status').textContent.includes('audit-namespace-invalid'),null,{timeout:30000});
 assert(createError);assert.equal(await p.locator('#online-room-code').inputValue(),'');
 const initialized=await p.evaluate(async()=>{const a=await import('/__audit/app.js');const d=await import('/__audit/database.js');const auth=await import('/__audit/auth.js');return {apps:a.getApps().length,db:!!d.auditDatabase(),auth:!!auth.auditAuth()};});
 assert.deepEqual(initialized,{apps:0,db:false,auth:false});assert.deepEqual(traffic,[]);
 return {realBootstrap:true,wrongNamespaceRejected:true,initialized,emulatorHttpRequests:0,positiveControl:'PB09/PB11'};
 }finally{await c.close();}});
 await check('PB08',async()=>{const url='https://www.gstatic.com/firebasejs/10.14.1/unknown.js';const c=await context(url);try{const p=await c.newPage();await p.goto(origin+'/__audit/app.js');const n=expected.length;assert(await p.evaluate(async u=>{try{await import(u);return false;}catch{return true;}},url));assert.equal(expected.length,n+1);}finally{await c.close();}});
 const a=await page(await context()),b=await page(await context());await openLobby(a);await openLobby(b);
   await a.locator('input[name="online-color"][value="white"]').check();await a.locator('#create-online-room').click();await a.waitForFunction(()=>/^[A-Z0-9]{6}$/.test(document.querySelector('#online-room-code').value),null,{timeout:30000});const code=await a.locator('#online-room-code').inputValue();await b.locator('#online-room-code').fill(code);await b.locator('#join-online-room').click();
 const read=async p=>p.evaluate(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val();},code);
 await b.waitForFunction(async()=>{const a=await import('/__audit/auth.js');return !!a.auditAuth()?.currentUser;},null,{timeout:30000});
 let state;for(let i=0;i<60;i++){state=await read(a);if(state?.status==='ready')break;await new Promise(r=>setTimeout(r,500));}assert.equal(state?.status,'ready');
 await check('PB09',async()=>{const x=await room(a),y=await room(b);assert(x.uid&&y.uid&&x.uid!==y.uid&&x.ready&&y.ready);assert.equal(state.players.white.uid,x.uid);assert.equal(state.players.black.uid,y.uid);return {distinct:true,room:code};});
 await check('PB10',async()=>{await a.evaluate(async()=>{localStorage.setItem('audit-probe','a');sessionStorage.setItem('audit-probe','a');await new Promise((ok,no)=>{const r=indexedDB.open('audit-probe',1);r.onupgradeneeded=()=>r.result.createObjectStore('probe');r.onsuccess=()=>{r.result.close();ok();};r.onerror=no;});});assert(await b.evaluate(async()=>!localStorage.getItem('audit-probe')&&!sessionStorage.getItem('audit-probe')&&!(await indexedDB.databases()).some(x=>x.name==='audit-probe')));});
 await check('PB11',async()=>{for(const p of [a,b]){const proof=await p.evaluate(async code=>{const d=await import('/__audit/database.js');const r=d.ref(d.auditDatabase(),'rooms/'+code+'/status');const before=(await d.get(r)).val();let denied=false;try{await d.set(r,'audit-invalid');}catch(e){denied=/permission[_ -]?denied/i.test(e.code||e.message);}return {before,denied,after:(await d.get(r)).val()};},code);assert(proof.denied);assert.equal(proof.before,'ready');assert.equal(proof.after,proof.before);}return {room:code,deniedBoth:true};});
 await check('PB12',async()=>{
 const paths=['chess-game.js','systems/onlineLobby.js','systems/onlinePublication.js','systems/onlineTimeline.js','core/drawRules.js'].map(x=>'/src/script/'+x);
 const evidence=[];for(const p of [a,b]){
 const f=await p.evaluate(async paths=>Promise.all(paths.map(async path=>(await import(path)).BUILD_FINGERPRINT)),paths);assert.deepEqual(f,paths.map(()=>fingerprint));
 const init=(await diagnostics(p)).filter(x=>x.event==='diagnostic-init').map(x=>x.buildFingerprint);assert(init.length>0&&init.every(x=>x===fingerprint));
 const ui=await p.evaluate(()=>({diagnosticButtons:[...document.querySelectorAll('button')].filter(b=>/diagnóstico PvP/i.test(b.textContent)).length,globalExport:typeof window.exportPvPDiagnostics}));assert.deepEqual(ui,{diagnosticButtons:0,globalExport:'undefined'});
 await Promise.all(responseTasks);const modules=served.get(p);for(const path of paths)assert(modules.has(path),path);for(const x of modules.values())assert.equal(x.actual,x.original);evidence.push({fingerprint,diagnosticInit:true,diagnosticButtonsAbsent:true,modules:modules.size});}
 return evidence;});
 await check('PB13',async()=>{assert.deepEqual(violations,[]);return {local:true,expectedBlocked:expected.length};});
 if(['2','3','4','5','6'].includes(process.env.AUDIT_PHASE)||process.env.AUDIT_FULL==='1'){
  // Não executar cenários enquanto qualquer preflight obrigatório estiver incompleto.
  const required=results.filter(x=>!['PB05','PB06'].includes(x.id));
  for(const id of ['PB05','PB06']){const r=JSON.parse(await readFile(out+'/'+id+'.json','utf8'));required.push(...r.results);}
  if(required.some(x=>x.status!=='PASS'))results.push({id:'F2-F6',status:'NOT_EXECUTABLE',reason:'preflight obrigatório incompleto'});
  else await runScenarios({record:r=>results.push(r),adminInvalidState:async(code,match)=>{
   // Administração exclusivamente no emulador local e em sala recém-criada pelo cenário C4.3.
   assert.equal(process.env.BROWSER_AUDIT_ISOLATED,'1');assert.match(code,/^[A-Z0-9]{6}$/);assert(adminEligible.delete(code),'sala não reservada para cenário administrativo');
   await env.withSecurityRulesDisabled(async ctx=>{const r=ctx.database().ref('rooms/'+code+'/match');await r.set(match);});
  },pair:async(options={})=>{
   const wire=options.wire?{mode:options.wire==='half-open'?'half-open':'full-close',freshHandshake:options.freshHandshake===true}:null;const ca=await context(),cb=await context(null,'normal',wire);try{
   const a=await page(ca),b=await page(cb);await openLobby(a);await openLobby(b);
   if(options.chess960){await a.locator('input[name="chess-variant"][value="chess960"]').check();await a.locator('#chess960-position').fill('518');}
   if(options.premove)for(const p of [a,b])await p.locator('#enable-premove').check({force:true});
   if(options.short)await a.locator('input[name="game-time"][value="60000"]:not([data-increment])').check();
   if(options.twoPlusOne)await a.locator('input[name="game-time"][value="120000"][data-increment="1000"]').check();
   await a.locator('input[name="online-color"][value="white"]').check();await a.locator('#create-online-room').click();
   await a.waitForFunction(()=>/^[A-Z0-9]{6}$/.test(document.querySelector('#online-room-code').value),null,{timeout:30000});
   const code=await a.locator('#online-room-code').inputValue();await b.locator('#online-room-code').fill(code);await b.locator('#join-online-room').click();
   const read=()=>a.evaluate(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val();},code);
   await a.waitForFunction(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val()?.status==='ready';},code,{timeout:30000});
   if(options.admin)adminEligible.add(code);
   return {a,b,read,code,wire,close:async()=>{try{wire?.release?.();wire?.dispose?.();}finally{await ca.close();await cb.close();}}};
   }catch(e){wire?.dispose?.();await ca.close();await cb.close();throw e;}
  }});
 }

 }
}catch(e){results.push({id:'execution',status:'FAIL',error:String(e.name||'Error')});}finally{for(const c of contexts)await c.close().catch(()=>{});await browser?.close().catch(()=>{});await Promise.allSettled(responseTasks);if(server)await new Promise(r=>server.close(r));await env?.cleanup();for(let i=1;!isolatedProbe&&i<=13;i++){const id='PB'+String(i).padStart(2,'0');if(!results.some(r=>r.id===id))results.push({id,status:'NOT_EXECUTABLE',reason:'execução interrompida'});}const code=violations.length||results.some(r=>r.status==='FAIL')?1:results.some(r=>r.status!=='PASS')?2:0;await writeFile(out+'/'+(isolatedProbe||'report')+'.json',JSON.stringify({phase:process.env.AUDIT_PHASE==='6'?6:process.env.AUDIT_PHASE==='5'?5:process.env.AUDIT_PHASE==='4'?4:process.env.AUDIT_PHASE==='3'?3:process.env.AUDIT_PHASE==='2'?2:process.env.AUDIT_FULL==='1'?3:1,exitCode:code,results,violations,expected,rulesHash,fingerprint,served:[...served.values()].map(m=>[...m]),browserEvents},null,2));process.exitCode=code;}
