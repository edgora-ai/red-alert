import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computePlacementSynergy } from '../src/render/tacticalUx.js';
import { buildAimBannerData } from '../src/render/ui.js';

test('V236: Building placement warns when inside visible enemy ground turret range (fog-safe & excludes air-only SAM)', () => {
  const { world: w } = createMatch({ seed: 23601, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Pick a guaranteed buildable tile near the yard and place an enemy Laser + air-only SAM nearby
  let ptx = yard.tx + 4, pty = yard.ty;
  outer: for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (w.canPlace('player', 'power', yard.tx + dx, yard.ty + dy)) {
        ptx = yard.tx + dx; pty = yard.ty + dy;
        break outer;
      }
    }
  }
  const foeLaser = w.addBuilding('enemy', 'laser', ptx + 4, pty);
  const foeSam = w.addBuilding('enemy', 'sam', ptx + 4, pty + 3);
  w.tick();

  // Attempting to place a Power Plant near the visible enemy laser triggers threat warning
  const synNear = computePlacementSynergy(w, 'player', 'power', ptx, pty);
  assert.equal(synNear.valid, true, 'test site is buildable');
  assert.equal(synNear.underEnemyFire, true, 'placement inside visible enemy laser range flagged underEnemyFire');
  assert.equal(synNear.hostileTurrets.length, 1, 'air-only SAM excluded; only ground-capable enemy laser warns');
  assert.equal(synNear.hostileTurrets[0].id, foeLaser.id);

  // Check placement aim banner renders warning cleanly in EN & ZH with zero CJK leaks in EN
  w.sides.player.placing = 'power';
  const bannerEn = buildAimBannerData(w, { mouseTile: { tx: ptx, ty: pty } }, null, true);
  assert.equal(bannerEn.tone, 'warn');
  assert.ok(bannerEn.badge.includes('Under Enemy Fire'), 'EN placement banner shows Under Enemy Fire warning');
  assert.equal(/[\u4e00-\u9fff]/.test(bannerEn.badge + bannerEn.title + bannerEn.hint), false, 'EN banner has zero CJK leaks');

  const bannerZh = buildAimBannerData(w, { mouseTile: { tx: ptx, ty: pty } }, null, false);
  assert.ok(bannerZh.badge.includes('敌塔射程覆盖'));

  // Fog-of-War check: shroud the enemy laser tile & confirm it NEVER leaks hidden turret range!
  w.fog[w.idx(Math.floor(foeLaser.x), Math.floor(foeLaser.y))] = 0;
  const synFogged = computePlacementSynergy(w, 'player', 'power', ptx, pty);
  assert.equal(synFogged.underEnemyFire, false, 'hidden enemy turret under fog never leaks placement threat');
  assert.equal(synFogged.hostileTurrets.length, 0);
});
