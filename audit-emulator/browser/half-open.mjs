// Transporte experimental local: perda da resposta no navegador, detecção tardia no servidor.
// Não cancela onDisconnect, não altera mensagens/dados, nem fabrica retorno do SDK.
export function attachHalfOpen(ws, server, wire, violated, {now=Date.now, schedule=setTimeout, cancel=clearTimeout}={}) {
 const envelope=raw=>{try{const msg=JSON.parse(typeof raw==='string'?raw:raw.toString());return msg.t==='d'?msg.d:null;}catch{return null;}};
 let detached=false, closed=false, timer;
 const closeUpstream=()=>{if(closed)return;closed=true;if(timer!==undefined)cancel(timer);if(detached)wire.upstreamReleasedAt=now();server.close();};
 ws.onClose(()=>{if(!detached)closeUpstream();});
 server.onClose(()=>{closed=true;if(timer!==undefined)cancel(timer);if(detached)wire.upstreamClosedAt=now();else ws.close();});
 ws.onMessage(raw=>{
  if(violated()){closeUpstream();ws.close();return;}
  if(detached||closed)return;
  const e=envelope(raw),body=e?.b;
  if(wire.arm&&!wire.sent&&e?.a==='p'&&body?.p===wire.arm.path&&body?.d?.match?.ply===wire.arm.ply&&Number.isInteger(e.r))wire.sent={request:e.r,at:now(),ply:wire.arm.ply,socket:server};
  server.send(raw);
 });
 server.onMessage(raw=>{
  if(violated()){closeUpstream();ws.close();return;}
  if(detached||closed)return;
  const e=envelope(raw);
  if(wire.sent&&!wire.interrupted&&server===wire.sent.socket&&e?.r===wire.sent.request){
   detached=true;wire.interrupted={at:now(),ackObserved:true,mode:'half-open'};
   wire.release=closeUpstream;timer=schedule(closeUpstream,35000);ws.close();return;
  }
  ws.send(raw);
 });
}

// Mantém o resultado original e o escopo do controle complementar no relatório.
export function combineExceptionalResult(row, alternative) {
 if(!alternative)return row;
 const status=alternative.status==='FAIL'?'FAIL':row.status==='INCONCLUSIVE'&&alternative.status==='PASS'?'PASS':row.status;
 return {...row,status,reason:status==='PASS'?undefined:alternative.status==='FAIL'?alternative.reason:row.reason,evidence:{fullClose:row.evidence,fullCloseStatus:row.status,controlledHalfOpen:alternative.evidence,controlledHalfOpenStatus:alternative.status,approvalScope:status==='PASS'&&row.status!=='PASS'?(alternative.evidence?.selectedExperiment??'controlled-half-open'):status==='PASS'?'full-close':null}};
}
