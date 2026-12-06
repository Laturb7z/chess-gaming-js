import {runScenarios} from './scenarios.mjs';
import assert from 'node:assert/strict';import {readFile,mkdir,writeFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {chromium} from 'playwright';import {initializeTestEnvironment} from '@firebase/rules-unit-testing';import {startServer} from './server.mjs';import {allowed,mapped,origin,project,fingerprint,rulesHash} from './safety.mjs';
const results=[],violations=[],expected=[],served=new Map(),responseTasks=[],browserEvents=[];let browser,server,env;const contexts=[];let abortScheduled=false,violated=false;function violation(item){violated=true;violations.push(item);if(!abortScheduled){abortScheduled=true;queueMicrotask(()=>browser?.close().catch(()=>{}));}}const out='artifacts';const isolatedProbe=process.env.AUDIT_PROBE||'';await mkdir(out,{recursive:true});
const hash=b=>createHash('sha256').update(b).digest('hex');
async function check(id,fn){try{const evidence=await fn();results.push({id,status:'PASS',evidence});}catch(e){results.push({id,status:'FAIL',error:String(e.name||'Error')});throw e;}}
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
async function context(probe=null,mode='normal'){const c=await browser.newContext({serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});contexts.push(c);await c.route('**/*',async r=>{if(violated)return r.abort();const url=r.request().url();if(mode==='missing'&&mapped.get(url)==='/__audit/app.js'){expected.push({kind:'missing-adapter'});return r.abort();}if(mapped.has(url)){const target=mapped.get(url);if(mode==='broken'&&target==='/__audit/app.js')return r.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'throw new Error("audit-broken")'});if(target.endsWith('.css')){const css=await readFile('node_modules/@fortawesome/fontawesome-free/css/all.min.css','utf8');if(violated)return r.abort();return r.fulfill({contentType:'text/css',body:css.replaceAll('../webfonts/',origin+'/__vendor/@fortawesome/fontawesome-free/webfonts/')});}if(mode==='wrong-namespace'&&target==='/__audit/app.js')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:`import {auditWrongNamespace} from ${JSON.stringify(origin+target)}; auditWrongNamespace(); export * from ${JSON.stringify(origin+target)};`});if(target==='/__audit/database.js'&&mode!=='raw-database-probe'){
 const availability=await databaseAvailability();databaseChecks.push(availability);
 if(violated)return r.abort();
 if(availability!=='available')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'throw new Error("audit-database-unavailable")'});
 }if(target.startsWith('/__audit/'))return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:`export * from ${JSON.stringify(origin+target)};`});const body=await readFile('node_modules'+target.slice(9));if(violated)return r.abort();return r.fulfill({contentType:'text/javascript',body});}if(allowed(url))return r.continue();const item={kind:'http',url:new URL(url).origin};if(probe===url)expected.push(item);else violation(item);await r.abort().catch(()=>{});});await c.routeWebSocket('**/*',ws=>{if(violated){ws.close();return;}const url=ws.url();if(allowed(url,true)){ws.connectToServer();return;}const item={kind:'ws',url:new URL(url).origin};if(probe===url)expected.push(item);else violation(item);ws.close();});return c;}
async function page(c){const p=await c.newPage();const modules=new Map();served.set(p,modules);p.on('console',m=>browserEvents.push({type:m.type()}));p.on('pageerror',()=>browserEvents.push({type:'pageerror'}));p.on('response',r=>{const task=(async()=>{try{const u=new URL(r.url());if(u.origin===origin&&u.pathname.startsWith('/src/')&&u.pathname.endsWith('.js')){const actual=hash(await r.body());const original=hash(await readFile('../..'+u.pathname));modules.set(u.pathname,{actual,original});if(actual!==original)violation({kind:'integrity',path:u.pathname});}}catch{violation({kind:'response-integrity'});}})();responseTasks.push(task);});await p.goto(origin,{waitUntil:'load'});return p;}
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
 const rules=await readFile('../../database.rules.json','utf8');assert.equal(hash(rules),rulesHash);assert.equal(await readFile('../database.rules.json','utf8'),rules);
 if(isolatedProbe!=='PB06')env=await initializeTestEnvironment({projectId:project,database:{host:'127.0.0.1',port:9000,rules}});
 server=await startServer();browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
 if(isolatedProbe){
 if(isolatedProbe==='PB06'){
 await check('PB06',async()=>{
  assert.equal(await databaseAvailability(),'refused');
  const raw=await context(null,'raw-database-probe');let natural;
  try{
   const p=await page(raw);await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();
   await p.waitForFunction(async()=>{const a=await import('/__audit/auth.js');const d=await import('/__audit/database.js');return !!a.auditAuth()?.currentUser&&!!d.auditDatabase();},null,{timeout:15000});
   const observation=await p.evaluate(async()=>{const d=await import('/__audit/database.js');const values=[];const off=d.onValue(d.ref(d.auditDatabase(),'.info/connected'),s=>values.push(s.val()));await new Promise(r=>setTimeout(r,5000));off();return {values,roomCode:document.querySelector('#online-room-code').value,busy:document.querySelector('#create-online-room').disabled,explicitFailure:document.querySelector('#online-room-status').textContent.startsWith('Não foi possível criar:')};});
   assert(observation.values.length>0&&observation.values.every(v=>v===false));assert.equal(observation.roomCode,'');assert(observation.busy||observation.explicitFailure);
   natural={authenticated:true,connectionValues:observation.values,roomCreated:false,busy:observation.busy,explicitFailure:observation.explicitFailure};
  }finally{await raw.close();}
  const guarded=await context();try{
   const p=await page(guarded);let createError=false;p.on('console',m=>{if(m.type()==='error'&&m.text().startsWith('[PvP] Criar sala:'))createError=true;});
   const before=databaseChecks.length;await openLobby(p);await p.locator('input[name="online-color"][value="white"]').check();await p.locator('#create-online-room').click();
   await p.waitForFunction(()=>document.querySelector('#online-room-status').textContent.includes('audit-database-unavailable'),null,{timeout:15000});
   assert(createError);assert.equal(await p.locator('#online-room-code').inputValue(),'');assert(await p.locator('#create-online-room').isEnabled());assert.deepEqual(databaseChecks.slice(before),['refused']);assert.equal(await databaseAvailability(),'refused');assert.deepEqual(violations,[]);
   return {absent:true,explicitFailure:true,failureSource:'audit-adapter-availability-guard',natural,guardRejected:true,positiveControl:'PB09/PB11'};
  }finally{await guarded.close();}
 });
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
 const a=await page(await context()),b=await page(await context());await openLobby(a);await openLobby(b);await a.locator('input[name="online-color"][value="white"]').check();await a.locator('#create-online-room').click();await a.waitForFunction(()=>/^[A-Z0-9]{6}$/.test(document.querySelector('#online-room-code').value),null,{timeout:30000});const code=await a.locator('#online-room-code').inputValue();await b.locator('#online-room-code').fill(code);await b.locator('#join-online-room').click();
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
 await p.bringToFront();const init=await p.evaluate(async()=>{const l=await import('/src/script/systems/onlineLobby.js');await l.copyPublicationDiagnostics();return JSON.parse(await navigator.clipboard.readText()).filter(x=>x.event==='diagnostic-init').map(x=>x.buildFingerprint);});assert(init.length>0&&init.every(x=>x===fingerprint));
 await Promise.all(responseTasks);const modules=served.get(p);for(const path of paths)assert(modules.has(path),path);for(const x of modules.values())assert.equal(x.actual,x.original);evidence.push({fingerprint,diagnosticInit:true,modules:modules.size});}
 return evidence;});
 await check('PB13',async()=>{assert.deepEqual(violations,[]);return {local:true,expectedBlocked:expected.length};});
 if(process.env.AUDIT_FULL==='1'){
  // Não executar cenários enquanto qualquer preflight obrigatório estiver incompleto.
  const required=results.filter(x=>!['PB05','PB06'].includes(x.id));
  for(const id of ['PB05','PB06']){const r=JSON.parse(await readFile(out+'/'+id+'.json','utf8'));required.push(...r.results);}
  if(required.some(x=>x.status!=='PASS'))results.push({id:'F2-F6',status:'NOT_EXECUTABLE',reason:'preflight obrigatório incompleto'});
  else await runScenarios({record:r=>results.push(r),pair:async()=>{
   const ca=await context(),cb=await context();try{
   const a=await page(ca),b=await page(cb);await openLobby(a);await openLobby(b);
   await a.locator('input[name="online-color"][value="white"]').check();await a.locator('#create-online-room').click();
   await a.waitForFunction(()=>/^[A-Z0-9]{6}$/.test(document.querySelector('#online-room-code').value),null,{timeout:30000});
   const code=await a.locator('#online-room-code').inputValue();await b.locator('#online-room-code').fill(code);await b.locator('#join-online-room').click();
   const read=()=>a.evaluate(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val();},code);
   await a.waitForFunction(async code=>{const d=await import('/__audit/database.js');return (await d.get(d.ref(d.auditDatabase(),'rooms/'+code))).val()?.status==='ready';},code,{timeout:30000});
   return {a,b,read,close:async()=>{await ca.close();await cb.close();}};
   }catch(e){await ca.close();await cb.close();throw e;}
  }});
 }

 }
}catch(e){results.push({id:'execution',status:'FAIL',error:String(e.name||'Error')});}finally{for(const c of contexts)await c.close().catch(()=>{});await browser?.close().catch(()=>{});await Promise.allSettled(responseTasks);if(server)await new Promise(r=>server.close(r));await env?.cleanup();for(let i=1;!isolatedProbe&&i<=13;i++){const id='PB'+String(i).padStart(2,'0');if(!results.some(r=>r.id===id))results.push({id,status:'NOT_EXECUTABLE',reason:'execução interrompida'});}const code=violations.length||results.some(r=>r.status==='FAIL')?1:results.some(r=>r.status!=='PASS')?2:0;await writeFile(out+'/'+(isolatedProbe||'report')+'.json',JSON.stringify({phase:process.env.AUDIT_FULL==='1'?3:1,exitCode:code,results,violations,expected,rulesHash,fingerprint,served:[...served.values()].map(m=>[...m]),browserEvents},null,2));process.exitCode=code;}
