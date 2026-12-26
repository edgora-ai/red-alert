import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { isFriendlyStealthExposed } from '../src/render/renderer.js';

test('V247: Friendly stealth units detect cover-blown EXPOSED state via enemy proximity or satellite scan without leaking enemy stealth', () => {
  const { world: w } = createMatch({ seed: 24701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const sniper = w.addUnit('player', 'sniper', yard.x + 4, yard.y + 4);
  const mirage = w.addUnit('player', 'mirage', yard.x + 12, yard.y + 4);
  const enemyMirage = w.addUnit('enemy', 'mirage', yard.x + 22, yard.y + 4);
  sniper.cloak = 0; mirage.cloak = 0; enemyMirage.cloak = 0;

  // Safely hidden -> not exposed
  assert.equal(isFriendlyStealthExposed(w, sniper), false, 'cloaked sniper safely hidden');
  assert.equal(isFriendlyStealthExposed(w, mirage), false, 'cloaked mirage safely hidden');

  // Enemy tank rolls within close proximity (<= 2.6 tiles) of sniper -> sniper cover blown!
  w.addUnit('enemy', 'cheetah', sniper.x + 1.8, sniper.y);
  assert.equal(isFriendlyStealthExposed(w, sniper), true, 'sniper flagged EXPOSED by close enemy proximity');
  assert.equal(isFriendlyStealthExposed(w, mirage), false, 'distant mirage still safely hidden');

  // Enemy satellite scan sweeps over mirage -> mirage cover blown!
  w.scans.push({ side: 'enemy', x: mirage.x, y: mirage.y, r: 6, ttl: 90 });
  assert.equal(isFriendlyStealthExposed(w, mirage), true, 'mirage flagged EXPOSED by hostile satellite scan');

  // When firing breaks cloak manually (cloak > 0), exposed alert yields to uncloaked state
  mirage.cloak = 45;
  assert.equal(isFriendlyStealthExposed(w, mirage), false, 'uncloaked firing unit does not duplicate EXPOSED badge');

  // Enemy stealth unit NEVER triggers friendly exposed badge for the player
  w.addUnit('player', 'cheetah', enemyMirage.x + 1.5, enemyMirage.y);
  assert.equal(isFriendlyStealthExposed(w, enemyMirage), false, 'enemy stealth never exposes via friendly badge');
});
