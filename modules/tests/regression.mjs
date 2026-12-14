import assert from 'node:assert/strict';
import { test } from 'node:test';
globalThis.Howl = class { play() {} };
const { getChess960Position } = await import('../../src/script/chess960/chess960.js');
const { normalizeChess960UciMove } = await import('../../src/script/chess960/chess960Integration.js');
const { getChess960CastlingRights } = await import('../../src/script/chess960/chess960Fen.js');
const { isValidKnightMove } = await import('../../src/script/core/pieceMovement.js');
const { parsePGN, parseFEN } = await import("../../src/script/systems/gameImport.js");
const { createGameHistory } = await import('../../src/script/systems/gameHistory.js');
const { canPlayOnlineTurn, oppositeColor } = await import('../../src/script/systems/turnFlow.js');
const { registerGameResult, getGameStats } = await import('../../src/script/systems/gameStats.js');
const { scoreToWinChance } = await import('../../src/script/ai/moveFeedback.js');
const { getMaterialBalance } = await import('../../src/script/ai/principalVariation.js');
const { getBoardDisplacements } = await import('../../src/script/ui/moveHighlights.js');
const { getChessCoordinates } = await import('../../src/script/utils/additional.js');
const { getReplaySoundType } = await import('../../src/script/systems/sounds.js');
const { getReplayClockState } = await import('../../src/script/systems/clock.js');
test('Chess960: 960 posições únicas, bispos opostos e rei entre torres', () => {
  const seen = new Set();
  for (let i = 0; i < 960; i++) {
    const rank = getChess960Position(i);
    seen.add(rank.join(','));
    const bishops = rank.flatMap((p,c) => p === 'Bishop' ? [c] : []);
    assert.equal(bishops.length, 2);
    assert.notEqual(bishops[0]%2, bishops[1]%2);
    assert.ok(rank.indexOf('Rook-Q') < rank.indexOf('King') && rank.indexOf('King') < rank.indexOf('Rook-K'));
  }
  assert.equal(seen.size, 960);
  assert.throws(() => getChess960Position(960));
});
test('Chess960: UCI e direitos sem peças', () => {
  assert.deepEqual(normalizeChess960UciMove('e2e4', () => null), {move:'e2e4',castle:null});
  assert.throws(() => normalizeChess960UciMove('e9e4', () => null));
  assert.equal(getChess960CastlingRights(() => null, {}), '-');
});
test('Movimento de cavalo e coordenadas', () => {
  assert.equal(isValidKnightMove(7,1,5,2), true);
  assert.equal(isValidKnightMove(7,1,6,2), false);
  assert.equal(getChessCoordinates(7,0), 'a1');
  assert.equal(getChessCoordinates(0,7), 'h8');
});
test('Importação PGN e rejeição de FEN vazia', () => {
  const pgn = parsePGN('[Result "*"]\n\n1. e4 e5 2. Nf3 *');
  assert.deepEqual(pgn.moves, ['e4','e5','Nf3']);
  assert.equal(pgn.result, '*');
  assert.throws(() => parseFEN(''));
});
test('Histórico: cópias independentes e reset', () => {
  const h = createGameHistory();
  h.registerMove('white','e4','e4');
  const copy = h.getMoveHistory(); copy[0].san = 'x';
  assert.equal(h.getMoveHistory()[0].san, 'e4');
  h.reset(); assert.equal(h.getMoveHistory().length, 0);
});
test('Turnos e relógio de replay', () => {
  assert.equal(oppositeColor('white'),'black');
  assert.equal(canPlayOnlineTurn('online','black','white'),false);
  assert.equal(canPlayOnlineTurn('online','black','black'),true);
  const source = {remainingTime:{white:10,black:20},clockRunning:true};
  const replay = getReplayClockState(source); replay.remainingTime.white = 0;
  assert.equal(source.remainingTime.white,10); assert.equal(replay.clockRunning,false);
});
test('Estatísticas: resultado não é duplicado', () => {
  const store = new Map();
  globalThis.localStorage = {getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  assert.equal(registerGameResult('pvp','whiteWins','teste'),true);
  assert.equal(registerGameResult('pvp','whiteWins','teste'),false);
  assert.equal(getGameStats().pvp.played,1);
});
test('Análise: avaliação e material', () => {
  assert.equal(scoreToWinChance({type:'cp',value:0}),0.5);
  assert.equal(scoreToWinChance({type:'mate',value:-1}),0);
  assert.equal(getMaterialBalance([{type:'Queen-W',color:'white'},{type:'Queen-B',color:'black'}],'white'),0);
});
test('Feedback visual e sons de replay', () => {
  const from = {row:6,col:4,type:'Pawn',color:'white'}, to = {...from,row:4};
  assert.deepEqual(getBoardDisplacements([from],[to]),[{from,to}]);
  assert.equal(getReplaySoundType({san:'Qxe7+'}),'check');
  assert.equal(getReplaySoundType({san:'O-O'}),'castling');
});
