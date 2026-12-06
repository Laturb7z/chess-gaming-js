export const origin = 'http://127.0.0.1:8088';
export const project = 'demo-chess-audit';
export const fingerprint = '600a9edad4b5048b73ba7265defd8fc121f15a755f7d13923ebc6816980029f8';
export const rulesHash = '269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68';
export const cdn = 'https://www.gstatic.com/firebasejs/10.14.1/';
export const mapped = new Map(['app','auth','database'].map(x=>[`${cdn}firebase-${x}.js`, `/__audit/${x}.js`]));
mapped.set('https://cdnjs.cloudflare.com/ajax/libs/howler/2.2.3/howler.min.js','/__vendor/howler/dist/howler.min.js');
mapped.set('https://cdn.jsdelivr.net/npm/eruda@3.4.3/eruda.min.js','/__vendor/eruda/eruda.js');
mapped.set('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css','/__vendor/@fortawesome/fontawesome-free/css/all.min.css');
export function allowed(raw, websocket=false) {
  try { const u=new URL(raw); if(u.username||u.password||u.hostname!=='127.0.0.1') return false;
    return websocket ? u.protocol==='ws:'&&u.port==='9000'&&u.searchParams.get('ns')===project : u.protocol==='http:'&&['8088','9099','9000'].includes(u.port);
  } catch {return false;}
}
export function localConfig(){return {apiKey:'audit-local-fake-key',authDomain:'127.0.0.1',databaseURL:`http://127.0.0.1:9000/?ns=${project}`,projectId:project,appId:'1:0:web:audit0000000000000000'};}

// Validação antes de qualquer inicialização do SDK.
export function assertLocalConfig(config){
 const u=new URL(config.databaseURL);
 if(config.projectId!==project||u.origin!=='http://127.0.0.1:9000'||u.pathname!=='/'||u.username||u.password||u.hash||u.searchParams.getAll('ns').length!==1||u.searchParams.get('ns')!==project||[...u.searchParams.keys()].some(k=>k!=='ns'))throw Error('audit-namespace-invalid');
 return config;
}
