import {initializeApp as init} from 'firebase/app';
import {localConfig,assertLocalConfig} from './safety.mjs';
export * from 'firebase/app';
let wrongNamespace=false;
export function auditWrongNamespace(){wrongNamespace=true;}
export function initializeApp(){const config=localConfig();if(wrongNamespace)config.databaseURL='http://127.0.0.1:9000/?ns=demo-chess-audit-wrong';return init(assertLocalConfig(config));}
