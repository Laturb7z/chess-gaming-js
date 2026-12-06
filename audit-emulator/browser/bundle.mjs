import {build} from 'esbuild';
await build({entryPoints:['app.mjs','auth.mjs','database.mjs'],bundle:true,splitting:true,format:'esm',platform:'browser',outdir:'generated',target:'chrome120',logLevel:'info'});
