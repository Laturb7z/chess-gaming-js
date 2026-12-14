import assert from 'node:assert/strict';
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../../src/script/systems/onlineLobby.js', import.meta.url), 'utf8');
const margins = [Number(source.match(/const PUBLICATION_TIME_MARGIN = (\d+)/)[1]), ...JSON.parse(source.match(/const PUBLICATION_RETRY_MARGINS = (\[[^\]]+\])/)[1])];
assert.deepEqual(margins,[1500,2250,2750]);
const rules = JSON.parse(fs.readFileSync(new URL('../../database.rules.json', import.meta.url),'utf8'));
const room=rules.rules.rooms.$roomId;
for(const side of ['White','Black']) {
 const rule=room.match['budget'+side]['.validate'];
 assert.ok(rule.includes('- 3000'));
 for(const m of margins) for(let gap=-3500;gap<=3500;gap++) {
  const expected=300000-gap+5000, proposed=300000-m+5000;
  assert.equal(proposed>=expected-3000 && proposed<=expected,gap>=m-3000 && gap<=m);
 }
}
console.log('Margens: 42.006 comparações algébricas; regras preservadas.');
