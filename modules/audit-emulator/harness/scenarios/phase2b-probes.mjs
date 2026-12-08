// Valores sintéticos, destinados exclusivamente a salas descartáveis do Emulator.
export const typeProbes = [
 ['F1','match/state/currentPlayer2',true],
 ['F2','match/state/pieces/0/row',8],
 ['F3','match/state/enPassantTarget',{row:8,col:4,pawnRow:4,pawnCol:4}],
 ['F4','match/state/clockState',{remainingTime:{white:'300000',black:300000},clockRunning:false,activePlayer:'white',incrementTime:0}],
 ['F5','match/state/capturedPieces',{white:[{type:'Pawn-B',image:'local.png',auditInvalidField:true}]}],
 ['F6','match/timeline/0/historyDeltas/moveHistory',{base:-1,length:0,tailLength:1,tail:[{color:'white',notation:'e4',san:'e4',auditInvalidField:true}]}],
 ['F7','match/timeline/0/historyDeltas/moveHistory/length',-1],
 ['F8','match/timeline/0/state/piecesPacked',123]
];
