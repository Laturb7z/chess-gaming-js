import assert from 'node:assert/strict';
import {createStartPosition, legalMoves, advance, derivedGameFlags, matchesStartPosition, validateSuccessor} from '../../../../src/script/core/moveValidator.js';
import {samePublishedState} from '../../../../src/script/systems/onlinePublication.js';
const names={P:'Pawn',N:'Knight',B:'Bishop',R:'Rook-K',Q:'Queen',K:'King'};
export function states(){
 let pos=createStartPosition(), history=[];
 const snap=()=>({pieces:pos.board.flatMap((row,r)=>row.flatMap((p,c)=>p?[{type:names[p.k],color:p.c,row:r,col:c,promoted:!!p.promoted}]:[])),currentPlayer:pos.turn, currentPlayer2:pos.turn==='white'?'black':'white', chessVariant:'classic',chess960Position:518,gameOver:false,gameResult:'*',gameTermination:'Partida em andamento',resultRegistered:false,moveHistory:structuredClone(history),...derivedGameFlags(pos)});
 const out=[snap()]; assert(matchesStartPosition(pos,out[0]));
 for(const [r,c,tr,tc,san] of [[6,4,4,4,'e4'],[1,4,3,4,'e5']]){
 const m=legalMoves(pos).find(m=>m.from[0]===r&&m.from[1]===c&&m.to[0]===tr&&m.to[1]===tc); assert(m); const prev=pos; pos=advance(pos,m); history.push({san,from:{row:r,col:c},to:{row:tr,col:tc}}); const state=snap(); assert(validateSuccessor(prev,state).ok); out.push(state);
 } return out;
}
export async function call(ctx,side,msg){const r=await ctx.request(ctx.supervisor,side,msg); assert(r.ok,JSON.stringify(r)); return r;}
// raw aceita falhas esperadas; call exige sucesso.
export async function raw(ctx,side,msg){return ctx.request(ctx.supervisor,side,msg);}
export async function read(ctx,side='black'){return (await call(ctx,side,{type:'read-room'})).room;}
// Aguarda evento real da shim por polling de 50 ms, respeitando timeoutMs.
export async function waitForShimEvent(ctx,side,predicate,timeoutMs=5000){
  const deadline=Date.now()+timeoutMs;
  while (Date.now()<deadline) {
    const r=await call(ctx,side,{type:'shim-events'});
    if (r.events.some(predicate)) return true;
    await new Promise(res=>setTimeout(res,50));
  }
  return false;
}
// Exige diagnóstico real de reconexão; goOnline não basta.
export const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function diagnostics(ctx,side='white'){return (await call(ctx,side,{type:'diagnostics'})).events;}
export async function waitConnection(ctx,side,connected,mark,timeoutMs=8000){
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    const events=await diagnostics(ctx,side);
    const index=events.findIndex((e,i)=>i>=mark&&e.event==='connection-state'&&e.connected===connected);
    if(index>=0)return index+1;
    await sleep(100);
  }
  return null;
}
export async function waitReconnected(ctx,side,mark){return (await waitConnection(ctx,side,true,mark))!==null;}
export async function setup(ctx){const created=await call(ctx,'white',{type:'create-room'}); await call(ctx,'black',{type:'join-room',code:created.code}); const ids=await Promise.all(['white','black'].map(side=>call(ctx,side,{type:'wait-room',code:created.code}))); assert(ids[0].uid&&ids[1].uid&&ids[0].uid!==ids[1].uid); const room=await read(ctx); assert.equal(room.status,'ready'); assert.equal(room.players.white.uid,ids[0].uid); assert.equal(room.players.black.uid,ids[1].uid); for(const side of ['white','black']) { const deadline=Date.now()+8000; let connected=false; while(Date.now()<deadline){const d=await call(ctx,side,{type:'diagnostics'}); connected=d.events.filter(e=>e.event==='connection-state').at(-1)?.connected===true; if(connected)break; await new Promise(r=>setTimeout(r,100));} assert(connected,'Conexão não confirmada: '+side); } console.log('[P08] identidades distintas e sala local confirmada',created.code); room.code=created.code; /* usado pelo Grupo D (RC-08) para operações administrativas fora das regras; não é um campo gravado no banco. */ return room;}
export async function publish(ctx,side,state,round=0){return call(ctx,side,{type:'publish',state,round,origin:'integrated-audit'});}
// Uma confirmação de transação não implica entrega imediata ao outro cliente.
// Espera somente leituras/listeners reais, sem repetir nenhuma escrita.
export async function waitConfirmed(ctx,state,{round=0,anchor='positive',timeoutMs=5000}={}){
 const ply=state.moveHistory.length, deadline=Date.now()+timeoutMs;
 let evidence;
 do {
  const observations=await Promise.all(['white','black'].map(async side=>({side,room:await read(ctx,side),events:await diagnostics(ctx,side)})));
  evidence=observations.map(({side,room,events})=>({side,status:room.status,outcome:room.outcome??null,round:room.round,ply:room.match?.ply,anchor:room.match?.turnStartedAt,listener:events.filter(e=>e.event==='receive-state').at(-1)}));
  for(const {room} of observations){
   assert.equal(room.status,'ready','Sala deixou de estar pronta: '+JSON.stringify(evidence));
   assert(!room.outcome,'Resultado inesperado: '+JSON.stringify(evidence));
   assert.equal(room.round,round,'Rodada divergente: '+JSON.stringify(evidence));
   assert(!(room.match?.ply>ply),'Ply adiantado inesperado: '+JSON.stringify(evidence));
  }
  const matches=observations.every(({room,events})=>{
   const m=room.match, last=events.filter(e=>e.event==='receive-state').at(-1);
   return m?.ply===ply&&m.round===round&&m.turn===state.currentPlayer&&samePublishedState(m.state,state)&&
    Number.isFinite(m.turnStartedAt)&&(anchor==='zero'?m.turnStartedAt===0:m.turnStartedAt>0)&&
    last?.round===round&&last.ply===ply&&last.turn===m.turn&&last.turnStartedAt===m.turnStartedAt;
  });
  if(matches&&samePublishedState(observations[0].room.match,observations[1].room.match))return observations[1].room;
  if(Date.now()<deadline)await sleep(50);
 }while(Date.now()<deadline);
 assert.fail('Confirmação não propagada no prazo: '+JSON.stringify({ply,anchor,evidence}));
}
export async function start(ctx){
 const {code}=await setup(ctx),s=states();
 assert.equal((await publish(ctx,'white',s[0])).result,'committed','Publicação inicial');
 await waitConfirmed(ctx,s[0],{anchor:'zero'});
 const action=await call(ctx,'white',{type:'action',kind:'start-clock'});
 assert.equal(action.result,true,'Transação start-clock não confirmada: '+JSON.stringify(action));
 const room=await waitConfirmed(ctx,s[0]);
 assert.equal(room.match.ply,0);assert(room.match.turnStartedAt>0);
 return {s,room:{...room,code}};
}
export function verify(before,after,state,side){assert.equal(after.round,before.round);assert.equal(after.match.ply,before.match.ply+1);assert.equal(after.match.turn,state.currentPlayer);assert(samePublishedState(after.match.state,state));assert(after.match.turnStartedAt>=before.match.turnStartedAt);const own=side==='white'?'budgetWhite':'budgetBlack',other=side==='white'?'budgetBlack':'budgetWhite';assert.equal(after.match[other],before.match[other]);const expected=before.match[own]-(after.match.turnStartedAt-before.match.turnStartedAt)+before.timeControl.incrementTime;assert(after.match[own]<=expected&&after.match[own]>=expected-3000);}
export const pass=detail=>({status:'pass',detail});
