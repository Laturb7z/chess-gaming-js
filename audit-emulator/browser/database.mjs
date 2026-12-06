import {getDatabase as db,connectDatabaseEmulator} from 'firebase/database';
export * from 'firebase/database';
let instance;
export function getDatabase(app){if(instance)return instance;const d=db(app);connectDatabaseEmulator(d,'127.0.0.1',9000);instance=d;return d;}
export function auditDatabase(){return instance;}

// Adaptador experimental: somente entrega do offset; demais snapshots permanecem reais.
import {onValue as realOnValue} from 'firebase/database';
let injectedOffset=null;
const offsets=new Set();
export function onValue(ref,callback,...args){
 if(!ref.toString().includes('/.info/serverTimeOffset'))return realOnValue(ref,callback,...args);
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
export function auditReadStatus(){return gate?{arrived:gate.arrived,released:gate.released}:null;}
export function auditReleaseRead(){if(!gate?.arrived)throw Error('leitura não chegou');gate.released=true;gate.resolve();}
export async function get(ref){const g=gate;const snapshot=await realGet(ref);if(g&&gate===g&&!g.arrived&&new URL(ref.toString()).pathname===g.path){g.arrived=true;await new Promise(resolve=>{g.resolve=resolve;});gate=null;}return snapshot;}

export function auditOffsetStatus(){const entries=[...offsets].filter(e=>e.last);return {ready:entries.length>0,real:entries.at(-1)?.last.val()??null,injected:injectedOffset};}
