import { createStartPosition } from '../src/script/core/moveValidator.js';
const K={p:'P',n:'N',b:'B',r:'R',q:'Q',k:'K'};
export function fromFen(fen){
  const [place,turn,castle,ep,half]=fen.split(' ');
  const board=Array.from({length:8},()=>Array(8).fill(null));
  place.split('/').forEach((rank,row)=>{let col=0;for(const ch of rank){if(/\d/.test(ch))col+=+ch;else{board[row][col++]={k:K[ch.toLowerCase()],c:ch===ch.toUpperCase()?'white':'black'}}}});
  const find=(color,kind)=>{for(let r=0;r<8;r++)for(let c=0;c<8;c++){const p=board[r][c];if(p&&p.c===color&&p.k===kind)return [r,c]}};
  const wk=find('white','K'),bk=find('black','K');
  const pos={board,turn:turn==='w'?'white':'black',ep:null,moved:{white:{king:true,K:true,Q:true},black:{king:true,K:true,Q:true}},rookFile:{K:7,Q:0},kingFile:4,halfmove:+(half||0),ply:0,history:[],variant:'classic'};
  let kingFile=null;
  for(const ch of castle==='-'?'':castle){
    const color=ch===ch.toUpperCase()?'white':'black';const row=color==='white'?7:0;const kc=(color==='white'?wk:bk)[1];
    let side,file;
    const u=ch.toUpperCase();
    if(u==='K'){side='K';file=7;for(let c=7;c>kc;c--){if(board[row][c]?.k==='R'){file=c;break}}}
    else if(u==='Q'){side='Q';file=0;for(let c=0;c<kc;c++){if(board[row][c]?.k==='R'){file=c;break}}}
    else{file=u.charCodeAt(0)-65;side=file>kc?'K':'Q'}
    pos.moved[color].king=false;pos.moved[color][side]=false;pos.rookFile[side]=file;kingFile=kc;
  }
  if(kingFile!==null)pos.kingFile=kingFile;
  if(ep!=='-'){const col=ep.charCodeAt(0)-97,row=8-(+ep[1]);const dir=pos.turn==='white'?1:-1;pos.ep={row,col,pawnRow:row+dir,pawnCol:col}}
  return pos;
}
