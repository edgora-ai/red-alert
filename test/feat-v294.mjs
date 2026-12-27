import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeHeroUltReadySpec } from '../src/render/renderer.js';

test('V294: computeHeroUltReadySpec drives fog/privacy-safe 3D royal diamond crest for charged Hero Ultimates', () => {
  const { world: w } = createMatch({ seed: 29401, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  const rifle = w.addUnit('player', 'rifle', yard.x + 3, yard.y + 3);
  const titan = w.addUnit('player', 'titan', yard.x + 5, yard.y + 5);
  const eApoc = w.addUnit('enemy', 'apoc', eYard.x - 4, eYard.y - 4);
  titan.skillCd = 0;
  eApoc.skillCd = 0;

  // Non-hero unit -> null
  assert.equal(computeHeroUltReadySpec(w, rifle), null);

  // Friendly charged Titan -> electric cyan + gold royal crest
  const ready = computeHeroUltReadySpec(w, titan);
  assert.ok(ready, 'Charged friendly Titan emits hero ult crest spec');
  assert.equal(ready.colorHex, 0x56f4ff);
  assert.equal(ready.starHex, 0xffe46b);

  // On cooldown or EMP stunned -> null
  titan.skillCd = 120;
  assert.equal(computeHeroUltReadySpec(w, titan), null);
  titan.skillCd = 0;
  titan.stun = 30;
  assert.equal(computeHeroUltReadySpec(w, titan), null);

  // Enemy cooldown privacy: never leaks to player, visible to spectator
  assert.equal(computeHeroUltReadySpec(w, eApoc), null, 'Enemy Hero Ult readiness must not leak to player');
  w.spectating = true;
  const specEnemy = computeHeroUltReadySpec(w, eApoc);
  assert.ok(specEnemy && specEnemy.colorHex === 0xff743c, 'Spectator sees Soviet crimson-amber ult crest');
});
