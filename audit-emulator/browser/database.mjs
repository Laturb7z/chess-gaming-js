import {getDatabase as db,connectDatabaseEmulator} from 'firebase/database';
export * from 'firebase/database';
let instance;
export function getDatabase(app){if(instance)return instance;const d=db(app);connectDatabaseEmulator(d,'127.0.0.1',9000);instance=d;return d;}
export function auditDatabase(){return instance;}

// Adaptador experimental: somente entrega do offset; demais snapshots permanecem reais.
import {onValue as realOnValue} from 'firebase/database';
let duplicate=null;
// Retenção experimental de um snapshot real, apenas no caminho/round/ply selecionados.
let snapshotGate=null;
export function auditArmSnapshot(path,round,ply){if(snapshotGate)throw Error('snapshot gate active');snapshotGate={path,round,ply,events:[],held:null};}
export function auditSnapshotStatus(){const g=snapshotGate;return g?{held:!!g.held,events:g.events.slice()}:null;}
export function auditReleaseSnapshot(){const g=snapshotGate;if(!g?.held)throw Error('snapshot not held');const h=g.held;g.held=null;g.events.push({kind:'delivery',round:g.round,ply:g.ply,retained:true});h.callback(h.snapshot);}

export function auditArmDuplicate(path){if(duplicate)throw Error('duplicate already armed');duplicate={path,deliveries:0,attempts:0,sameSnapshot:false,callbackError:null};}
export function auditDuplicateStatus(){return duplicate?{deliveries:duplicate.deliveries,attempts:duplicate.attempts,sameSnapshot:duplicate.sameSnapshot,callbackError:duplicate.callbackError}:null;}
let injectedOffset=null;
const offsets=new Set();
export function onValue(ref,callback,...args){
 if(!ref.toString().includes('/.info/serverTimeOffset'))return realOnValue(ref,snapshot=>{
  const sg=snapshotGate;
  const data=snapshot.val();
  const samePath=sg&&new URL(ref.toString()).pathname===sg.path;
  if(samePath){
   const round=data?.round??0,ply=data?.match?.ply??null;
   sg.events.push({kind:'arrival',round,ply});
   if(!sg.held&&!sg.events.some(e=>e.kind==='held')&&round===sg.round&&ply===sg.ply){sg.held={callback,snapshot};sg.events.push({kind:'held',round,ply});return;}
   sg.events.push({kind:'delivery',round,ply,retained:false});
  }
  const g=duplicate;
  const replay=g&&g.attempts===0&&new URL(ref.toString()).pathname===g.path&&snapshot.val()?.outcome?.type==='resign';
  if(!replay){callback(snapshot);return;}
  // A mesma instância real é entregue duas vezes. Contabiliza tentativas e retornos
  // separadamente para distinguir uma exceção do listener de ausência de entrega.
  const first=snapshot;
  try{g.attempts++;callback(first);g.deliveries++;g.attempts++;g.sameSnapshot=first===snapshot;callback(snapshot);g.deliveries++;}
  catch(error){g.callbackError=error?.name==='AssertionError'?'AssertionError':'listener-error';throw error;}
 },...args);
 const entry={callback,last:null};offsets.add(entry);
 const unsubscribe=realOnValue(ref,snapshot=>{entry.last=snapshot;deliverOffset(entry);},...args);
 return ()=>{offsets.delete(entry);unsubscribe();};
}
function deliverOffset(entry){if(!entry.last)return;entry.callback(injectedOffset===null?entry.last:new Proxy(entry.last,{get(target,key){if(key==='val')return ()=>injectedOffset;const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;}}));}
export function auditOffset(value){if(value!==null&&!Number.isFinite(value))throw Error('offset inválido');injectedOffset=value;for(const entry of offsets)deliverOffset(entry);}

// Retém somente a entrega de uma leitura real, nunca seu conteúdo.
import {get as realGet} from 'firebase/database';
let gate=null;
export function auditArmRead(path){if(gate)throw Error('gate ativo');gate={path,arrived:false,released:false};}
export function auditReadStatus(){return gate?{arrived:gate.arrived,released:gate.released,ply:gate.ply??null}:null;}
export function auditReleaseRead(){if(!gate?.arrived)throw Error('leitura não chegou');gate.released=true;gate.resolve();}
export async function get(ref){const g=gate;const snapshot=await realGet(ref);if(g&&gate===g&&!g.arrived&&new URL(ref.toString()).pathname===g.path){g.arrived=true;g.ply=snapshot.val()?.match?.ply??null;await new Promise(resolve=>{g.resolve=resolve;});gate=null;}return snapshot;}

export function auditOffsetStatus(){const entries=[...offsets].filter(e=>e.last);return {ready:entries.length>0,real:entries.at(-1)?.last.val()??null,injected:injectedOffset};}

// Retém a rejeição real selecionada, sem substituir o erro do SDK.
import {runTransaction as realTransaction} from 'firebase/database';
let rejectionGate=null;
let uncertainRead=null;
// Arma a retenção somente após erro real da transação (não no get inicial da publicação).
export function auditArmUncertainRead(path){if(uncertainRead||gate)throw Error('gate ativo');uncertainRead={path};}
export function auditUncertainReadStatus(){return uncertainRead?{triggered:!!uncertainRead.triggered}:null;}

export function auditArmRejection(path,count=3){if(rejectionGate||!Number.isInteger(count)||count<1)throw Error('gate inválido');rejectionGate={path,count,seen:0,arrived:false};}
export function auditRejectionStatus(){const g=rejectionGate;return g?{seen:g.seen,arrived:g.arrived,code:g.code??null}:null;}
export function auditReleaseRejection(){const g=rejectionGate;if(!g?.arrived)throw Error('rejeição não chegou');rejectionGate=null;g.resolve();}
export async function runTransaction(ref,update,...args){const g=rejectionGate;try{return await realTransaction(ref,update,...args);}catch(error){
 if(uncertainRead&&!uncertainRead.triggered&&!gate&&new URL(ref.toString()).pathname===uncertainRead.path&&!/permission[_ -]?denied/i.test(error.code||error.message||'')){uncertainRead.triggered=true;auditArmRead(uncertainRead.path);}
 if(g&&g===rejectionGate&&new URL(ref.toString()).pathname===g.path&&/permission[_ -]?denied/i.test(error.code||error.message||'')){g.seen++;if(g.seen===g.count){g.code=error.code||'permission_denied';g.arrived=true;await new Promise(resolve=>{g.resolve=resolve;});}}throw error;}}
