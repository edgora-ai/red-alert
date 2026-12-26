import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildMicroTiles, detectOffscreenBaseAlert } from '../src/render/ui.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V109-1: buildMicroTiles prioritizes wounded units first, then veteran rank, with clean EN tooltips', () => {
  const w = createSkirmish(10901, 'plains', GAME_MODES.classic);
  const full = w.addUnit('player', 'cheetah', 20, 20);
  const vet = w.addUnit('player', 'prism', 22, 20);
  vet.level = 2;
  const crit = w.addUnit('player', 'titan', 24, 20);
  crit.hp = Math.round(crit.maxHp * 0.22);

  const tilesEn = buildMicroTiles(w, [full, vet, crit], true, 16);
  assert.equal(tilesEn.length, 3);
  assert.equal(tilesEn[0].id, crit.id, 'critically wounded unit sorted first for immediate micro');
  assert.equal(tilesEn[0].tone, 'crit');
  assert.equal(tilesEn[1].id, vet.id, 'Lv3 veteran sorted ahead of standard full-HP tank');
  assert.equal(tilesEn[1].vet, 2);
  assert.equal(tilesEn[2].id, full.id);
  for (const t of tilesEn) {
    assert.ok(!HAS_CJK.test(t.title), `EN micro tile tooltip must have zero CJK: ${t.title}`);
  }
});

test('V109-2: detectOffscreenBaseAlert triggers only for off-camera local alerts or active superweapon strike alarms', () => {
  const w = createSkirmish(10902, 'plains', GAME_MODES.classic);
  const cam = { x: 20, y: 20 };

  // On-camera alert does not trigger off-screen pulse
  w.alerts = [{ side: 'player', x: 24, y: 22, ttl: 160 }];
  assert.equal(detectOffscreenBaseAlert(w, cam).active, false);

  // Off-camera local alert triggers offscreen edge pulse
  w.alerts = [{ side: 'player', x: 75, y: 75, ttl: 160 }];
  const res = detectOffscreenBaseAlert(w, cam);
  assert.equal(res.active, true);
  assert.equal(res.kind, 'offscreen');

  // Hostile alert never leaks into player edge pulse
  w.alerts = [{ side: 'enemy', x: 75, y: 75, ttl: 160 }];
  assert.equal(detectOffscreenBaseAlert(w, cam).active, false);

  // Superweapon alarm always triggers high-intensity strike pulse
  w.strikeAlarm = { kind: 'nuke', ttl: 40 };
  const strike = detectOffscreenBaseAlert(w, cam);
  assert.equal(strike.active, true);
  assert.equal(strike.kind, 'strike');
});
