import {initializeAuth as init,connectAuthEmulator} from 'firebase/auth';
export * from 'firebase/auth';
let instance;
export function initializeAuth(app,options){if(instance)return instance; const a=init(app,options);connectAuthEmulator(a,'http://127.0.0.1:9099',{disableWarnings:true});instance=a;return a;}
export function auditAuth(){return instance;}
