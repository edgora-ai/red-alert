import test from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computePlacementSynergy } from '../src/render/tacticalUx.js';
import { buildAimBannerData } from '../src/render/ui.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V115: computePlacementSynergy projects power grid, Prism Relay links, Refinery Ore distance & High Ground bonus', () => {
  const w = createSkirmish(11501, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(yard, 'player starts with yard');

  // 1) Prism Tower relay links: place 2 allied prism towers, check 3rd preview links to both (+80% DMG)
  const p1 = w.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty);
  const p2 = w.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty + 3);
  const synPrism = computePlacementSynergy(w, 'player', 'prism_tower', yard.tx + 6, yard.ty + 1);
  assert.equal(synPrism.prismLinks.length, 2, 'detects 2 allied Prism Towers in relay range');
  assert.equal(synPrism.prismBonusPct, 80, '+80% DMG relay bonus');
  assert.ok([p1.id, p2.id].every(id => synPrism.prismLinks.some(l => l.id === id)));

  // 2) Power grid low-power warning & Power Plant restoration preview
  w.power.player = { supply: 100, demand: 95, low: false };
  const synLow = computePlacementSynergy(w, 'player', 'prism_tower', yard.tx + 6, yard.ty + 1);
  assert.equal(synLow.power.willLow, true, 'placing -35 power tower at 95/100 predicts low power');

  w.power.player = { supply: 100, demand: 130, low: true };
  const synRestore = computePlacementSynergy(w, 'player', 'power', yard.tx + 6, yard.ty + 1);
  assert.equal(synRestore.power.restoresPower, true, 'placing +100 power plant restores grid');

  // 3) Refinery nearest Ore link detection
  const synRef = computePlacementSynergy(w, 'player', 'refinery', yard.tx + 4, yard.ty - 3);
  assert.ok(synRef.oreLink && synRef.oreLink.d > 0, 'Refinery detects nearest ore vein distance');

  // 4) High Ground turret bonus detection
  const hgTx = yard.tx + 7, hgTy = yard.ty;
  w.tiles[w.idx(hgTx, hgTy)] = T.HIGH;
  w.tiles[w.idx(hgTx + 1, hgTy)] = T.HIGH;
  w.tiles[w.idx(hgTx, hgTy + 1)] = T.HIGH;
  w.tiles[w.idx(hgTx + 1, hgTy + 1)] = T.HIGH;
  const synHg = computePlacementSynergy(w, 'player', 'laser', hgTx, hgTy);
  assert.equal(synHg.highGround, true, 'detects high ground turret placement');

  // 5) Overcharge link detection (Volkov near Tesla Coil)
  const volk = w.addUnit('player', 'volkov', yard.tx + 5.5, yard.ty + 1.5);
  const synTesla = computePlacementSynergy(w, 'player', 'tesla', yard.tx + 6, yard.ty + 1);
  assert.ok(synTesla.overchargeLinks.some(o => o.id === volk.id), 'detects Volkov overcharge synergy');
});

test('V115: collectAimBanner surfaces bilingual placement telemetry with zero EN CJK leaks', () => {
  const w = createSkirmish(11502, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty);
  w.sides.player.placing = 'prism_tower';
  w.power.player = { supply: 100, demand: 95, low: false };

  const game = { mouseTile: { tx: yard.tx + 6, ty: yard.ty } };
  const enBanner = buildAimBannerData(w, game, null, true);
  assert.ok(enBanner && enBanner.mode === 'place');
  assert.match(enBanner.badge, /Relay ×1 \(\+40% DMG\)/);
  assert.match(enBanner.badge, /LOW POWER/);
  assert.ok(!HAS_CJK.test(enBanner.title) && !HAS_CJK.test(enBanner.badge) && !HAS_CJK.test(enBanner.hint), `EN placement banner zero CJK: ${JSON.stringify(enBanner)}`);

  const zhBanner = buildAimBannerData(w, game, null, false);
  assert.match(zhBanner.badge, /串联 ×1/);
  assert.match(zhBanner.badge, /落基将缺电/);
});
