import {allowed} from './safety.mjs';
import {attachHalfOpen} from './half-open.mjs';

// Socket de saída independente da rota Playwright, exclusivamente para o emulador.
// O fechamento do navegador não fecha automaticamente este socket Node.
export function attachIndependentTransport(client, url, wire, violated, {Socket=globalThis.WebSocket}={}) {
 if(!allowed(url,true)||process.env.BROWSER_AUDIT_ISOLATED!=='1'||typeof Socket!=='function')throw Error('independent transport unavailable');
 const socket=new Socket(url);socket.binaryType='arraybuffer';
 let closed=false,closing=false,opened=false,receive=()=>{},onClose=()=>{},queue=[],queuedBytes=0;
 const clean=()=>{if(closed)return;closed=true;clearTimeout(connectTimer);clearTimeout(closeTimer);queue=[];queuedBytes=0;wire.disposers.delete(dispose);onClose();};
 const dispose=()=>{if(closed||closing)return;closing=true;queue=[];queuedBytes=0;clearTimeout(connectTimer);try{socket.close();}catch{clean();}if(!closed)closeTimer=setTimeout(clean,2000);};
 let closeTimer;const connectTimer=setTimeout(()=>{wire.transportError='connect-timeout';dispose();},5000);
 wire.disposers??=new Set();wire.disposers.add(dispose);
 wire.dispose=()=>{for(const close of [...wire.disposers])close();};
 const server={onMessage(fn){receive=fn;},onClose(fn){onClose=fn;},send(raw){if(closed||closing)return;if(violated()){dispose();return;}if(opened){try{socket.send(raw);}catch{wire.transportError='send-error';dispose();}return;}const size=typeof raw==='string'?Buffer.byteLength(raw):raw.byteLength;queuedBytes+=size;if(queuedBytes>2*1024*1024){wire.transportError='queue-limit';dispose();return;}queue.push(raw);},close:dispose};
 socket.addEventListener('open',()=>{clearTimeout(connectTimer);if(closed||closing){try{socket.close();}catch{}return;}if(violated()){dispose();return;}opened=true;wire.independentOpened=(wire.independentOpened??0)+1;try{for(const raw of queue)socket.send(raw);}catch{wire.transportError='send-error';dispose();}queue=[];queuedBytes=0;});
 socket.addEventListener('message',event=>{if(!closed&&!closing){if(violated()){dispose();return;}receive(typeof event.data==='string'?event.data:Buffer.from(event.data));}});
 socket.addEventListener('error',()=>{wire.transportError='upstream-error';dispose();});
 socket.addEventListener('close',clean);
 attachHalfOpen(client,server,wire,violated);
}
