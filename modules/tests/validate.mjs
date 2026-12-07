import { createStartPosition, legalMoves, advance, validateSuccessor, findMoveToSnapshot, boardOutcome, claimableDraw, derivedGameFlags, matchesStartPosition, repetitionCount } from '../../src/script/core/moveValidator.js';
import { fromFen } from './fen.mjs';
const NAME={P:'Pawn',N:'Knight',B:'Bishop',R:'Rook-K',Q:'Queen',K:'King'};
const snap=(pos,extra={})=>{const pieces=[];pos.board.forEach((row,r)=>row.forEach((p,c)=>{if(p)pieces.push({type:p.k==='P'?'Pawn':`${NAME[p.k]}-${p.c==='white'?'W':'B'}`,color:p.c,row:r,col:c,promoted:!!p.promoted})}));
 return {pieces,currentPlayer:pos.turn,gameOver:false,gameResult:'*',moveHistory:Array(pos.ply).fill('m'),...extra}};
let fails=0;const t=(name,cond)=>{if(!cond){fails++;console.log('FALHOU:',name)}else console.log('ok    ',name)};
// util: aplica lance dado por "e2e4"
const sq=s=>[8-(+s[1]),s.charCodeAt(0)-97];
const play=(pos,uci)=>{const [f,to]=[sq(uci.slice(0,2)),sq(uci.slice(2,4))];const promo=uci[4]?uci[4].toUpperCase():undefined;
 const m=legalMoves(pos).find(m=>m.from[0]===f[0]&&m.from[1]===f[1]&&m.to[0]===to[0]&&m.to[1]===to[1]&&(m.promo===promo)&&(!m.castle));
 if(!m)throw new Error('lance ilegal no teste '+uci);return advance(pos,m)};
const playSeq=(pos,seq)=>seq.split(' ').reduce(play,pos);

// 1) partidas aleatórias: todo sucessor legal é aceito, com resultados verdadeiros declarados
let accepted=0,rejectedWrong=0,games=0,mates=0;
const rng=(()=>{let s=12345;return()=>(s=(s*1664525+1013904223)>>>0)/2**32})();
for(const [variant,idx] of [['classic',518],['chess960',0],['chess960',100],['chess960',777],['chess960',959],['chess960',356],['chess960',18]]){
 for(let g=0;g<60;g++){
  let shadow=createStartPosition(variant,idx),pos=createStartPosition(variant,idx);games++;
  for(let i=0;i<250;i++){
   const ms=legalMoves(pos);if(!ms.length)break;
   const m=ms[Math.floor(rng()*ms.length)];const next=advance(pos,m);
   const out=boardOutcome(next);
   const s=snap(next,out.over?{gameOver:true,gameResult:out.result}:{});
   const r=validateSuccessor(shadow,s);
   if(r.ok){accepted++;shadow=r.next}else{rejectedWrong++;if(rejectedWrong<4)console.log('  rejeitou legítimo',variant,idx,r.reason)}
   pos=next;if(out.over){if(out.reason==='checkmate')mates++;break}
  }}}
t(`${accepted} sucessores legítimos aceitos em ${games} partidas (${mates} mates), ${rejectedWrong} rejeitados indevidamente`,rejectedWrong===0&&accepted>10000);

// 2) adulterações genéricas em partidas aleatórias devem ser rejeitadas
let tampered=0,caught=0;
for(let g=0;g<150;g++){
 let pos=createStartPosition('classic');
 for(let i=0;i<80;i++){
  const ms=legalMoves(pos);if(!ms.length)break;
  const m=ms[Math.floor(rng()*ms.length)];const next=advance(pos,m);
  const legalKeys=new Set(ms.map(x=>JSON.stringify(snap(advance(pos,x)).pieces.map(p=>[p.row,p.col,p.color,p.type.split('-')[0]]).sort())));
  const base=snap(next);
  const muts=[
   s=>{const a=s.pieces[Math.floor(rng()*s.pieces.length)];a.row=Math.floor(rng()*8);a.col=Math.floor(rng()*8)},
   s=>{s.pieces=s.pieces.filter(p=>!(p.type.startsWith('King')&&p.color===(next.turn==='white'?'black':'white')))},
   s=>{s.currentPlayer=s.currentPlayer==='white'?'black':'white'},
   s=>{s.pieces.push({type:'Queen-W',color:'white',row:Math.floor(rng()*8),col:Math.floor(rng()*8)})},
   s=>{s.gameOver=true;s.gameResult='1-0'},
   s=>{s.gameOver=true;s.gameResult='0-1'},
   s=>{s.gameOver=true;s.gameResult='1/2-1/2'},
  ];
  for(const mut of muts){
   const s=structuredClone(base);mut(s);
   const key=JSON.stringify(s.pieces.map(p=>[p.row,p.col,p.color,p.type.split('-')[0]]).sort());
   if(JSON.stringify(s)===JSON.stringify(base))continue;
   const coincidesWithLegal=legalKeys.has(key)&&s.currentPlayer===base.currentPlayer&&!s.gameOver;
   if(coincidesWithLegal)continue;
   // resultado forjado em posição terminal verdadeira é válido; ignora
   if(s.gameOver&&boardOutcome(next).over&&boardOutcome(next).result===s.gameResult)continue;
   tampered++;
   if(!validateSuccessor(pos,s).ok)caught++;
  }
  pos=next;
 }}
t(`${caught}/${tampered} adulterações genéricas rejeitadas`,caught===tampered);

// 3) casos construídos
const start=createStartPosition('classic');
t('peão avança 3 casas é rejeitado',!validateSuccessor(start,(()=>{const p=advance(start,legalMoves(start).find(m=>m.to[0]===4&&m.from[1]===4));const s=snap(p);s.pieces.find(x=>x.row===4&&x.col===4).row=3;return s})()).ok);
t('lance fora de turno (brancas jogam duas vezes) é rejeitado',(()=>{const p1=play(start,'e2e4');const s=snap(play(p1,'e7e5'));s.currentPlayer='black';return !validateSuccessor(start,s).ok})());
t('pular um lance (dois plies de uma vez) é rejeitado',!validateSuccessor(start,snap(playSeq(start,'e2e4 e7e5'))).ok);
const fools=playSeq(start,'f2f3 e7e5 g2g4');
const mate=play(fools,'d8h4');
t('mate do pastor às avessas: resultado 0-1 verdadeiro aceito',validateSuccessor(fools,snap(mate,{gameOver:true,gameResult:'0-1'})).ok);
t('mesmo mate declarando 1-0 é rejeitado',!validateSuccessor(fools,snap(mate,{gameOver:true,gameResult:'1-0'})).ok);
t('declarar fim de partida sem motivo é rejeitado',!validateSuccessor(start,snap(play(start,'e2e4'),{gameOver:true,gameResult:'1-0'})).ok);
t('vitória por tempo só vale se o relógio local do perdedor expirou',
 validateSuccessor(start,snap(play(start,'e2e4'),{gameOver:true,gameResult:'1-0'}),{expiredSides:['black']}).ok&&
 !validateSuccessor(start,snap(play(start,'e2e4'),{gameOver:true,gameResult:'0-1'}),{expiredSides:['black']}).ok&&
 !validateSuccessor(start,snap(play(start,'e2e4'),{gameOver:true,gameResult:'1-0'}),{expiredSides:[]}).ok);
// roque
const castleReady=fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
const castleMove=legalMoves(castleReady).find(m=>m.castle==='K');
t('roque curto legítimo aceito (rei g1, torre f1)',validateSuccessor(castleReady,snap(advance(castleReady,castleMove))).ok);
t('roque com rei já movido não é gerado',!legalMoves(fromFen('r3k2r/8/8/8/8/8/8/R3K2R w kq - 0 1')).some(m=>m.castle&&m.from[0]===7));
t('roque atravessando casa atacada é rejeitado',!legalMoves(fromFen('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1')).some(m=>m.castle==='K'));
t('roque em xeque é rejeitado',!legalMoves(fromFen('r3k2r/8/8/8/8/8/4r3/R3K2R w KQkq - 0 1')).some(m=>m.castle));
t('forjar roque: rei em g1 sem torre em f1 é rejeitado',(()=>{const p=advance(castleReady,castleMove);const s=snap(p);s.pieces.find(x=>x.type.startsWith('Rook')&&x.row===7&&x.col===5).col=7;return !validateSuccessor(castleReady,s).ok})());
// en passant
let ep=playSeq(start,'e2e4 a7a6 e4e5 d7d5');
t('en passant legítimo aceito',validateSuccessor(ep,snap(play(ep,'e5d6'))).ok);
t('en passant tardio (um lance depois) rejeitado',(()=>{const later=playSeq(ep,'b1c3 a6a5');const p=snap(later);p.currentPlayer='white';const f=fromFen('rnbqkbnr/1pp1pppp/8/p2pP3/8/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 1');return !legalMoves(f).some(m=>m.ep)})());
// promoção
const promo=fromFen('8/P7/8/8/8/8/8/k6K w - - 0 1');
t('promoção a dama aceita',validateSuccessor(promo,(()=>{const s=snap(promo);s.pieces.find(p=>p.row===1&&p.col===0).row=0;s.pieces.find(p=>p.row===0&&p.col===0).type='Queen-W';s.currentPlayer='black';return s})()).ok);
t('promoção a rei é rejeitada',!validateSuccessor(promo,(()=>{const s=snap(promo);const pawn=s.pieces.find(p=>p.row===1&&p.col===0);pawn.row=0;pawn.type='King-W';s.currentPlayer='black';return s})()).ok);
t('peão chegando à última fileira sem promover é rejeitado',!validateSuccessor(promo,(()=>{const s=snap(promo);s.pieces.find(p=>p.row===1&&p.col===0).row=0;s.currentPlayer='black';return s})()).ok);
// fim por regras
const insuf=fromFen('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1');
t('material insuficiente (Rxe2 deixa só reis): empate declarado aceito',validateSuccessor(insuf,snap(play(insuf,'e1e2'),{gameOver:true,gameResult:'1/2-1/2'})).ok);
const stale=fromFen('7k/5Q2/8/8/8/8/8/K7 w - - 0 1');
t('afogamento: empate aceito, vitória rejeitada',validateSuccessor(stale,snap(play(stale,'f7f7'.replace('f7f7','f7g6')),{gameOver:true,gameResult:'1/2-1/2'})).ok&&!validateSuccessor(stale,snap(play(stale,'f7g6'),{gameOver:true,gameResult:'1-0'})).ok);
const h149=fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 149 90');
t('75 lances: empate aceito em halfmove 150',validateSuccessor(h149,snap(play(h149,'a1a2'),{gameOver:true,gameResult:'1/2-1/2'})).ok);
// repetição
let rp=start;const shuffle='g1f3 g8f6 f3g1 f6g8';
for(let i=0;i<4;i++)rp=playSeq(rp,shuffle);
t('após 4 ciclos a posição ocorreu 5 vezes (empate automático)',repetitionCount(rp)===5&&boardOutcome(rp).reason==='fivefold');
let rp3=start;for(let i=0;i<2;i++)rp3=playSeq(rp3,shuffle);
t('3 repetições: empate reivindicável, mas não automático',claimableDraw(rp3)&&!boardOutcome(rp3).over);
let rp2=playSeq(start,shuffle);
t('1 ciclo: empate declarado sem motivo é rejeitado',!validateSuccessor(playSeq(start,'g1f3 g8f6 f3g1'),snap(play(playSeq(start,'g1f3 g8f6 f3g1'),'f6g8'),{gameOver:true,gameResult:'1/2-1/2'})).ok);
// flags saneadas
const f1=derivedGameFlags(playSeq(start,'e2e4 e7e5 e1e2'));
t('flags: rei branco movido, rei preto não',f1.WkingMoved===true&&f1.BkingMoved===false&&f1.WKrookMoved===false);
const f2=derivedGameFlags(playSeq(start,'a2a4 a7a5 a1a3'));
t('flags: torre de dama branca movida',f2.WQrookMoved===true&&f2.WKrookMoved===false);
t('en passant derivado após avanço duplo',derivedGameFlags(play(start,'e2e4')).enPassantTarget?.row===5&&derivedGameFlags(play(start,'e2e4')).enPassantTarget?.col===4);
t('estado inicial confere com a posição inicial',matchesStartPosition(start,snap(start)));
t('estado inicial adulterado é rejeitado',(()=>{const s=snap(start);s.pieces.pop();return !matchesStartPosition(start,s)})());
console.log(fails?`\n${fails} FALHA(S)`:'\nTODOS OS TESTES PASSARAM');process.exit(fails?1:0);
