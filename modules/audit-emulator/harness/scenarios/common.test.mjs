import test from 'node:test';
import assert from 'node:assert/strict';
import {states,waitConfirmed} from './common.mjs';

const [initial,first]=states();
const fixture=(state,anchor)=>({status:'ready',round:0,match:{round:0,ply:state.moveHistory.length,turn:state.currentPlayer,state,turnStartedAt:anchor,budgetWhite:300000,budgetBlack:300000}});
function mock(observe){
 const calls={white:0,black:0};
 return {ctx:{async request(_,side,msg){
  assert(['read-room','diagnostics'].includes(msg.type),'A espera não deve repetir escritas');
  if(msg.type==='read-room'){const room=observe(side,++calls[side]);return {ok:true,room};}
  const r=observe(side,calls[side]);const m=r.match;
  return {ok:true,events:[{event:'receive-state',round:0,ply:m.ply,turn:m.turn,turnStartedAt:m.turnStartedAt}]};
 }},calls};
}
test('RC-20: espera propagação da âncora sem repetir ação',async()=>{
 const {ctx,calls}=mock((side,n)=>fixture(initial,side==='black'&&n===1?0:123));
 assert.equal((await waitConfirmed(ctx,initial)).match.turnStartedAt,123);assert(calls.black>=2);
});
test('RC-21: espera ply confirmado dos dois clientes',async()=>{
 const {ctx,calls}=mock((side,n)=>side==='black'&&n===1?fixture(initial,123):fixture(first,456));
 assert.equal((await waitConfirmed(ctx,first)).match.ply,1);assert(calls.black>=2);
});
test('RC-20/21: não aceita estado divergente, ply adiantado nem resultado terminal',async()=>{
 const bad=mock(()=>fixture(initial,0));await assert.rejects(waitConfirmed(bad.ctx,initial,{timeoutMs:20}),/não propagada/);
 const divergent=mock(()=>fixture({...initial,currentPlayer2:'white'},123));await assert.rejects(waitConfirmed(divergent.ctx,initial,{timeoutMs:20}),/não propagada/);
 const ahead=mock(()=>fixture(first,123));await assert.rejects(waitConfirmed(ahead.ctx,initial),/Ply adiantado/);
 const ended=mock(()=>({...fixture(initial,123),outcome:{type:'abandon'}}));await assert.rejects(waitConfirmed(ended.ctx,initial),/Resultado inesperado/);
});
