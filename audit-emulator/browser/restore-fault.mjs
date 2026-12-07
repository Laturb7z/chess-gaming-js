import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {origin} from './safety.mjs';

// Injeção pontual no estado privado de um cliente de teste via debugger Chromium.
// Não altera os bytes de produção, o código da função, o retorno ou o estado remoto.
export function restorationLine(source){
 const lines=source.split('\n');const start=lines.findIndex(l=>l.trim()==='function restoreLastConfirmedOnlineState() {');
 assert(start>=0);const hits=lines.map((l,i)=>l.trim()==='let confirmed = onlineReplaySnapshots.find(item => item.moveHistory?.length === targetPly);'?i:-1).filter(i=>i>=0);
 assert.equal(hits.length,1);assert(hits[0]>start&&hits[0]<start+5);return hits[0];
}
export async function armRestoreFault(page){
 const source=await readFile('../../src/script/chess-game.js','utf8');const line=restorationLine(source);
 const session=await page.context().newCDPSession(page);let hit=null,error=null,pending=Promise.resolve(),id;
 try{
  await session.send('Debugger.enable');
  const bp=await session.send('Debugger.setBreakpointByUrl',{url:origin+'/src/script/chess-game.js',lineNumber:line,condition:'targetPly === 1'});id=bp.breakpointId;
  assert(bp.locations.length>0&&bp.locations.every(l=>l.lineNumber===line));
  session.on('Debugger.paused',event=>{pending=(async()=>{try{
   assert(event.hitBreakpoints?.includes(id));assert.equal(event.callFrames[0]?.functionName,'restoreLastConfirmedOnlineState');assert.equal(hit,null);
   await session.send('Debugger.removeBreakpoint',{breakpointId:id});id=null;
   const result=await session.send('Debugger.evaluateOnCallFrame',{callFrameId:event.callFrames[0].callFrameId,expression:`(()=>{const count=onlineReplaySnapshots.filter(s=>s.moveHistory?.length===targetPly).length;if(targetPly!==1||count!==1)return {targetPly,count,removed:0};onlineReplaySnapshots=onlineReplaySnapshots.filter(s=>s.moveHistory?.length!==targetPly);return {targetPly,count,removed:count,remaining:onlineReplaySnapshots.filter(s=>s.moveHistory?.length===targetPly).length};})()`,returnByValue:true});
   assert(!result.exceptionDetails);hit=result.result.value;assert.deepEqual(hit,{targetPly:1,count:1,removed:1,remaining:0});
  }catch(e){error=e;}finally{await session.send('Debugger.resume').catch(()=>{});}})();});
  return {status:async()=>{await pending;if(error)throw error;return hit;},close:async()=>{await pending;if(id)await session.send('Debugger.removeBreakpoint',{breakpointId:id}).catch(()=>{});await session.send('Debugger.disable').catch(()=>{});await session.detach().catch(()=>{});}};
 }catch(e){await session.detach().catch(()=>{});throw e;}
}
