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

  // Enemy satellite scan sweeps over mirage -> mirage cover blown even after updateScans sets cloak = 18!
  w.scans.push({ side: 'enemy', x: mirage.x, y: mirage.y, r: 6, ttl: 90 });
  assert.equal(isFriendlyStealthExposed(w, mirage), true, 'mirage flagged EXPOSED by hostile satellite scan');
  for (let i = 0; i < 6; i++) w.tick();
  assert.ok((mirage.cloak || 0) > 0, 'real sim updateScans pushes mirage.cloak > 0');
  assert.equal(isFriendlyStealthExposed(w, mirage), true, 'mirage stays EXPOSED while hostile satellite scan keeps cloak broken');

  // Clear scan: when firing breaks cloak manually in a safe zone (no scan & no close foe), EXPOSED alert stays quiet
  w.scans.length = 0;
  mirage.cloak = 45;
  assert.equal(isFriendlyStealthExposed(w, mirage), false, 'self-uncloaked firing unit in safe zone does not falsely trigger EXPOSED badge');

  // Enemy stealth unit NEVER triggers friendly exposed badge for the player
  w.addUnit('player', 'cheetah', enemyMirage.x + 1.5, enemyMirage.y);
  assert.equal(isFriendlyStealthExposed(w, enemyMirage), false, 'enemy stealth never exposes via friendly badge');
});
