import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGameExport } from '../../src/script/systems/gameExport.js';

test('PGN usa histórico e resultado confirmados sem alterar histórico otimista', async () => {
  const previous = { document: globalThis.document, window: globalThis.window, alert: globalThis.alert, create: URL.createObjectURL, revoke: URL.revokeObjectURL, timeout: globalThis.setTimeout };
  let blob, alerted = false;
  const local = [{san:'e4'}, {san:'e5'}];
  const state = {gameMode:'online', gameResult:'0-1', gameTermination:'Xeque-mate', confirmedPGN:{moveHistory:[{san:'e4'}],gameResult:'*'}};
  try {
    globalThis.document = {createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}};
    globalThis.window = {location:{hostname:'localhost',href:'http://localhost/'}};
    globalThis.alert = ()=>{alerted=true;};
    URL.createObjectURL = b=>{blob=b;return 'blob:test';}; URL.revokeObjectURL=()=>{};
    globalThis.setTimeout=()=>0;
    const {exportPGN}=createGameExport({getState:()=>state,getGameHistory:()=>({getMoveHistory:()=>local})});
    exportPGN(); let text=await blob.text();
    assert.match(text,/\[Result "\*"\]/); assert.match(text,/1\. e4 \*$/); assert.doesNotMatch(text,/e5|Xeque-mate/); assert.equal(local.length,2);
    state.confirmedPGN={moveHistory:[]}; blob=null; exportPGN(); assert.equal(blob,null); assert.equal(alerted,true);
    state.confirmedPGN=null; exportPGN(); text=await blob.text(); assert.match(text,/1\. e4 e5 0-1$/);
    state.gameMode='pvp'; exportPGN(); assert.match(await blob.text(),/1\. e4 e5 0-1$/);
    state.analysisMode=true; state.officialFinalState={moveHistory:[{san:'d4'}]}; exportPGN(); assert.match(await blob.text(),/1\. d4 0-1$/);
  } finally {globalThis.document=previous.document;globalThis.window=previous.window;globalThis.alert=previous.alert;URL.createObjectURL=previous.create;URL.revokeObjectURL=previous.revoke;globalThis.setTimeout=previous.timeout;}
});

test('relógio autoritativo volta a correr após alternância otimista sem incremento adicional', async()=>{
  const oldDoc=globalThis.document, oldHowl=globalThis.Howl;
  globalThis.Howl=class {play(){}};
  globalThis.document={getElementById:()=>({classList:{toggle(){}},textContent:''})};
  const {createChessClock}=await import('../../src/script/systems/clock.js');
  let remaining=9000, timeouts=0;
  const clock=createChessClock({onTimeout:()=>timeouts++});
  const restore=()=>clock.restoreAuthoritativeClock({remainingTime:{white:10000,black:remaining},activePlayer:'black',incrementTime:5000,clockRunning:true},()=>({white:10000,black:remaining}));
  try {restore();clock.switchClock('white',false);assert.equal(clock.isClockRunning(),false);remaining=8000;restore();remaining=7000;assert.deepEqual(clock.getClockState().remainingTime,{white:10000,black:7000});assert.equal(clock.getClockState().activePlayer,'black');assert.equal(clock.isClockRunning(),true);remaining=0;clock.syncClock();clock.syncClock();assert.equal(timeouts,1);assert.equal(clock.isClockRunning(),false);}
  finally {clock.stopClock();globalThis.document=oldDoc;globalThis.Howl=oldHowl;}
});
