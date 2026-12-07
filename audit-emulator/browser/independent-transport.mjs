import {allowed} from './safety.mjs';
import {attachHalfOpen} from './half-open.mjs';

// Registra apenas metadados de transporte; nunca URL integral, token, payload ou session ID.
function trace(wire,id,event,extra={}) {
 const list=wire.transportEvents??=[];
 if(list.length<128)list.push({id,event,at:Date.now(),...extra});
}

// Socket de saída independente, exclusivamente para o emulador. Um atraso limitado
// na primeira reconexão separa a janela sem novo handshake da janela após o handshake.
export function attachIndependentTransport(client,url,wire,violated,{Socket=globalThis.WebSocket,reconnectDelayMs=1200}={}) {
 if(!allowed(url,true)||process.env.BROWSER_AUDIT_ISOLATED!=='1'||typeof Socket!=='function')throw Error('independent transport unavailable');
 const id=wire.transportSequence=(wire.transportSequence??0)+1;
 const resumed=new URL(url).searchParams.has('ls');
 const delay=wire.interrupted&&!wire.reconnectDelayed&&!wire.upstreamClosedAt?Math.min(2000,Math.max(0,reconnectDelayMs)):0;
 if(delay)wire.reconnectDelayed=true;
 trace(wire,id,'route-open',{resumeParameter:resumed,delayMs:delay});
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
  trace(wire,id,'upstream-connect',{resumeParameter:resumed});
  try{socket=new Socket(url);socket.binaryType='arraybuffer';}catch{wire.transportError='socket-constructor';dispose('constructor-error');return;}
  connectTimer=setTimeout(()=>{wire.transportError='connect-timeout';dispose('connect-timeout');},5000);
  socket.addEventListener('open',()=>{clearTimeout(connectTimer);if(closed||closing){try{socket.close();}catch{}return;}if(violated()){dispose('isolation-violation');return;}opened=true;wire.independentOpened=(wire.independentOpened??0)+1;trace(wire,id,'upstream-open');try{for(const raw of queue)socket.send(raw);}catch{wire.transportError='send-error';dispose('send-error');}queue=[];queuedBytes=0;});
  socket.addEventListener('message',event=>{
   if(closed||closing)return;if(violated()){dispose('isolation-violation');return;}
   const raw=typeof event.data==='string'?event.data:Buffer.from(event.data);
   // Só categorias conhecidas do protocolo; não registrar o conteúdo do controle.
   try{const x=JSON.parse(typeof raw==='string'?raw:raw.toString());if(x.t==='c'&&['h','s','r','o','n','p'].includes(x.d?.t))trace(wire,id,'server-control',{kind:x.d.t});}catch{}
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
