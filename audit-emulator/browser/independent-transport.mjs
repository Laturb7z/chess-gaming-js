import {allowed} from './safety.mjs';
import {attachHalfOpen} from './half-open.mjs';

// Registra apenas metadados de transporte; nunca URL integral, token, payload ou session ID.
function trace(wire,id,event,extra={}) {
 const list=wire.transportEvents??=[];
 if(list.length<128)list.push({id,event,at:Date.now(),...extra});
}

// Um novo handshake é um experimento separado, nunca uma mudança de presença.
// A URL só pode apontar para o emulador autorizado, antes e depois da transformação.
export function upstreamTarget(raw,fresh=false){
 if(!allowed(raw,true))throw Error('independent transport unavailable');
 const url=new URL(raw);if(fresh)url.searchParams.delete('ls');
 if(!allowed(url.href,true))throw Error('independent transport unavailable');
 return url.href;
}
const helloSessions=new WeakMap();

// Socket de saída independente, exclusivamente para o emulador. Um atraso limitado
// na primeira reconexão separa a janela sem novo handshake da janela após o handshake.
export function attachIndependentTransport(client,url,wire,violated,{Socket=globalThis.WebSocket,reconnectDelayMs=1200}={}) {
 if(!allowed(url,true)||process.env.BROWSER_AUDIT_ISOLATED!=='1'||typeof Socket!=='function')throw Error('independent transport unavailable');
 const id=wire.transportSequence=(wire.transportSequence??0)+1;
 const resumed=new URL(url).searchParams.has('ls');
 const fresh=Boolean(wire.freshHandshake&&wire.interrupted);
 const target=upstreamTarget(url,fresh);
 const upstreamResumed=new URL(target).searchParams.has('ls');
 const delay=wire.interrupted&&!wire.reconnectDelayed&&!wire.upstreamClosedAt?Math.min(2000,Math.max(0,reconnectDelayMs)):0;
 if(delay)wire.reconnectDelayed=true;
 trace(wire,id,'route-open',{resumeParameter:resumed,upstreamResumeParameter:upstreamResumed,freshHandshake:fresh,delayMs:delay});
 let socket,closed=false,closing=false,opened=false,receive=()=>{},onClose=()=>{},queue=[],queuedBytes=0;
 let startTimer,connectTimer,closeTimer,closeSource=null;
 const clearTimers=()=>{clearTimeout(startTimer);clearTimeout(connectTimer);clearTimeout(closeTimer);};
 const clean=()=>{if(closed)return;closed=true;clearTimers();queue=[];queuedBytes=0;wire.disposers.delete(dispose);onClose();};
 const dispose=(source='adapter-release')=>{
  if(closed||closing)return;closing=true;closeSource=source;trace(wire,id,'local-close-request',{source});queue=[];queuedBytes=0;clearTimeout(startTimer);clearTimeout(connectTimer);
  if(!socket){clean();return;}try{socket.close();}catch{clean();}if(!closed)closeTimer=setTimeout(clean,2000);
 };
 wire.disposers??=new Set();wire.disposers.add(dispose);
 wire.dispose=()=>{for(const close of [...wire.disposers])close('scenario-cleanup');};
 const server={onMessage(fn){receive=fn;},onClose(fn){onClose=fn;},send(raw){
  if(closed||closing)return;if(violated()){dispose('isolation-violation');return;}
  if(opened){try{socket.send(raw);}catch{wire.transportError='send-error';dispose('send-error');}return;}
  const size=typeof raw==='string'?Buffer.byteLength(raw):raw.byteLength;queuedBytes+=size;
  if(queuedBytes>2*1024*1024){wire.transportError='queue-limit';dispose('queue-limit');return;}queue.push(raw);
 },close:()=>dispose()};
 const start=()=>{
  if(closed||closing)return;if(violated()){dispose('isolation-violation');return;}
  trace(wire,id,'upstream-connect',{resumeParameter:upstreamResumed,freshHandshake:fresh});
  try{socket=new Socket(target);socket.binaryType='arraybuffer';}catch{wire.transportError='socket-constructor';dispose('constructor-error');return;}
  connectTimer=setTimeout(()=>{wire.transportError='connect-timeout';dispose('connect-timeout');},5000);
  socket.addEventListener('open',()=>{clearTimeout(connectTimer);if(closed||closing){try{socket.close();}catch{}return;}if(violated()){dispose('isolation-violation');return;}opened=true;wire.independentOpened=(wire.independentOpened??0)+1;trace(wire,id,'upstream-open');try{for(const raw of queue)socket.send(raw);}catch{wire.transportError='send-error';dispose('send-error');}queue=[];queuedBytes=0;});
  socket.addEventListener('message',event=>{
   if(closed||closing)return;if(violated()){dispose('isolation-violation');return;}
   const raw=typeof event.data==='string'?event.data:Buffer.from(event.data);
   // Só categorias conhecidas do protocolo; não registrar o conteúdo do controle.
   try{const x=JSON.parse(typeof raw==='string'?raw:raw.toString());if(x.t==='c'&&['h','s','r','o','n','p'].includes(x.d?.t)){
    const meta={kind:x.d.t};
    if(x.d.t==='h'&&typeof x.d.d?.s==='string'&&x.d.d.s){
     if(!helloSessions.has(wire))helloSessions.set(wire,{id,session:x.d.d.s});
     const initial=helloSessions.get(wire);meta.distinctSession=initial.id!==id&&initial.session!==x.d.d.s;
    }
    trace(wire,id,'server-control',meta);
   }}catch{}
   receive(raw);
  });
  socket.addEventListener('error',()=>{trace(wire,id,'upstream-error');wire.transportError='upstream-error';dispose('upstream-error');});
  socket.addEventListener('close',event=>{
   const meta={code:Number.isInteger(event.code)?event.code:null,wasClean:typeof event.wasClean==='boolean'?event.wasClean:null,reasonLength:typeof event.reason==='string'?event.reason.length:0,source:closeSource??'remote-or-transport'};
   trace(wire,id,'upstream-close',meta);
   if(wire.sent?.socket===server&&wire.interrupted)wire.upstreamClose={id,at:Date.now(),...meta};
   clean();
  });
 };
 attachHalfOpen(client,server,wire,violated);
 if(delay)startTimer=setTimeout(start,delay);else start();
}
