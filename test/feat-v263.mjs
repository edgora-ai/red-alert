import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { applyDamage } from '../src/sim/combat.js';

test('V263: 100% of src/sim/ world.events types are handled in src/audio.js, and armorShatter / harvDistress emit cleanly', () => {
  const simDir = path.resolve('src/sim');
  const simEvents = new Set();
  for (const f of fs.readdirSync(simDir).filter(x => x.endsWith('.js'))) {
    const txt = fs.readFileSync(path.join(simDir, f), 'utf8');
    for (const m of txt.matchAll(/events\.push\(\s*\{\s*type:\s*'([^']+)'/g)) simEvents.add(m[1]);
  }
  const audioTxt = fs.readFileSync(path.resolve('src/audio.js'), 'utf8');
  const audioCases = new Set([...audioTxt.matchAll(/case\s*'([^']+)'/g)].map(m => m[1]));
  const missing = [...simEvents].filter(e => !audioCases.has(e));
  assert.deepEqual(missing, [], `every sim event must have an audio.js case (missing: ${missing.join(', ')})`);
  assert.ok(audioCases.has('armorShatter') && audioCases.has('harvDistress'));

  // Verify live sim emission of armorShatter & rate-limited harvDistress
  const { world: w } = createMatch({ seed: 26301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const foe = w.addUnit('enemy', 'apoc', yard.x + 8, yard.y + 4);
  foe.shred = 3;
  foe.shredT = 80;
  const prism = w.addUnit('player', 'prism', yard.x + 4, yard.y + 4);
  w.events.length = 0;
  applyDamage(w, foe, 60, 'energy', prism);
  assert.ok(w.events.some(ev => ev.type === 'armorShatter'), 'precision hit on max-shredded armor emits armorShatter event');

  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.x + 5, yard.y + 5);
  const raider = w.addUnit('enemy', 'terror_drone', harv.x + 1, harv.y);
  w.events.length = 0;
  applyDamage(w, harv, 40, 'shell', raider);
  applyDamage(w, harv, 40, 'shell', raider);
  const distressCount = w.events.filter(ev => ev.type === 'harvDistress').length;
  assert.equal(distressCount, 1, 'harvDistress fires once and rate-limits rapid consecutive hits');
});
