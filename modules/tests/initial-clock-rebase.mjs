import assert from 'node:assert/strict';
import { canRebaseInitialClock } from '../../src/script/systems/onlinePublication.js';
const initial = {status:'ready', round:0, players:{white:{uid:'w'},black:{uid:'b'}}, timeControl:{initialTime:300000,incrementTime:5000}, match:{round:0,ply:0,turn:'white',turnStartedAt:1796408887623,budgetWhite:300000,budgetBlack:300000,state:{currentPlayer:'white'},timeline:[{ply:0,state:{currentPlayer:'white'}}]}};
const cached = structuredClone(initial);
cached.match.turnStartedAt = 1796408887338;
assert.equal(canRebaseInitialClock(cached,initial,1,true),true);
assert.equal(canRebaseInitialClock(cached,initial,1,false),false);
assert.equal(canRebaseInitialClock(cached,initial,2,true),false);
for (const anchor of [0,1796408887900]) { const c=structuredClone(cached); c.match.turnStartedAt=anchor; assert.equal(canRebaseInitialClock(c,initial,1,true),true); }
for (const change of [c=>c.match.budgetWhite--,c=>c.match.ply++,c=>c.match.turn='black',c=>c.round++,c=>c.players.white.uid='other',c=>c.outcome={type:'timeout'},c=>c.status='interrupted',c=>c.timeControl.incrementTime++,c=>c.match.state.currentPlayer='black',c=>c.match.timeline[0].ply++,c=>c.match.turnStartedAt=-1]) {const c=structuredClone(cached);change(c);assert.equal(canRebaseInitialClock(c,initial,1,true),false);}
assert.equal(canRebaseInitialClock(cached,{...initial,match:{...initial.match,turnStartedAt:0}},1,true),false);
console.log('Regressão da âncora inicial: OK');
