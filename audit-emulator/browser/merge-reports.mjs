import {readFile,writeFile} from 'node:fs/promises';
const reports=[];
for(const name of ['PB05','PB06','report']){
 try{reports.push(JSON.parse(await readFile(`artifacts/${name}.json`,'utf8')));}catch{reports.push({results:[{id:name,status:'NOT_EXECUTABLE',reason:'relatório ausente'}],violations:[]});}
}
const results=reports[2].results.filter(x=>!['PB05','PB06'].includes(x.id)).concat(...reports.slice(0,2).map(r=>r.results));
const codes=process.argv.slice(2).map(Number);
const required=Array.from({length:13},(_,i)=>'PB'+String(i+1).padStart(2,'0')).concat('F2-normal','F3-offset','F3-read','F3-rejection','F3-rejection-gate','F3-connectivity','C1-recovery','C5-click-drag-premove','D1-timeout-blocked','D2-pgn-blocked','D2-archive-D3-convergence-D5-reconnect','C1-premove-clear','C5-promotion-castling','D5-duplicate-delivery');
const exitCode=codes.some(c=>![0,2].includes(c))||reports.some(r=>r.violations.length)||results.some(r=>r.status==='FAIL')?1:required.some(id=>results.filter(r=>r.id===id).length!==1)||results.some(r=>r.status!=='PASS')?2:0;
await writeFile('artifacts/combined.json',JSON.stringify({exitCode,codes,results},null,2));process.exitCode=exitCode;
