import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { ENV_RULES, tickEnvironment } from '../src/sim/environment.js';
import { computeSideVisionGrid, updateVisibility } from '../src/sim/visibility.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { helpManualHtml, translateZhToEn } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V92: Arctic Blizzard Squall cycles deterministically, shrinks vision by -2 tiles, and round-trips through snapshot', () => {
  const m = createMatch({ seed: 9201, map: 'arctic', mode: GAME_MODES.classic });
  const w = m.world;
  const u = w.addUnit('player', 'cheetah', 48, 48);
  // Isolate unit vision on flat center area
  for (const e of [...w.entities.values()]) {
    if (e.id !== u.id && e.side === 'player') e.dead = true;
  }

  // Clear vision count
  w.blizzardTicks = 0;
  const clearGrid = computeSideVisionGrid(w, 'player');
  const clearCount = clearGrid.reduce((acc, v) => acc + (v >= 2 ? 1 : 0), 0);

  // Trigger deterministic blizzard at ENV_RULES.blizzardCycle
  w.tickCount = ENV_RULES.blizzardCycle;
  w.events.length = 0;
  w.messages.length = 0;
  tickEnvironment(w, null);

  assert.equal(w.blizzardTicks, ENV_RULES.blizzardDuration, 'blizzard activates for 15s on arctic map');
  assert.equal(w.weather, 'snow', 'blizzard locks weather to snow');
  assert.ok(w.events.some(e => e.type === 'weatherShift' && e.weather === 'snow'), 'emits weatherShift event');
  const notice = w.messages.find(msg => msg.text.includes('暴风雪'));
  assert.ok(notice, 'broadcasts blizzard tactical warning');
  const enNotice = translateZhToEn(notice.text);
  assert.ok(!CJK.test(enNotice), `blizzard alert translates cleanly to EN with zero CJK: ${enNotice}`);
  const enPromo = translateZhToEn('★ 泰坦重型机甲 晋升为 老兵（Lv2）！');
  assert.ok(enPromo.includes('Aegis Titan') && !CJK.test(enPromo), `promotion message translates to EN cleanly: ${enPromo}`);

  // Vision shrinks during blizzard
  const blizGrid = computeSideVisionGrid(w, 'player');
  const blizCount = blizGrid.reduce((acc, v) => acc + (v >= 2 ? 1 : 0), 0);
  assert.ok(blizCount < clearCount, `blizzard reduces visible tiles (${blizCount} < ${clearCount})`);

  // updateVisibility also applies penalty cleanly
  w.fog.fill(0);
  updateVisibility(w);
  const fogSeen = w.fog.reduce((acc, v) => acc + (v >= 2 ? 1 : 0), 0);
  assert.equal(fogSeen, blizCount, 'updateVisibility matches computeSideVisionGrid during blizzard');

  // Snapshot preserves blizzardTicks
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.blizzardTicks, ENV_RULES.blizzardDuration, 'snapshot preserves blizzardTicks');

  // Counts down to 0 cleanly
  w.tickCount++;
  tickEnvironment(w, null);
  assert.equal(w.blizzardTicks, ENV_RULES.blizzardDuration - 1, 'blizzardTicks decrements each tick');

  // Non-arctic map stays unaffected
  const std = createMatch({ seed: 9202, map: 'standard', mode: GAME_MODES.classic }).world;
  std.tickCount = ENV_RULES.blizzardCycle;
  tickEnvironment(std, null);
  assert.equal(std.blizzardTicks, 0, 'standard map never triggers Arctic Blizzard');
});

test('V92: UnitBatches sizes contact shadows for V89 units cleanly & Field Manual sync passes EN zero-CJK gate', () => {
  const scene = new THREE.Scene();
  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  const batches = new UnitBatches(scene, dummyTex);
  for (const t of ['tesla_trooper', 'terror_drone', 'titan', 'apoc']) {
    const rec = batches.create(t, 'enemy');
    assert.ok(rec?.group, `UnitBatches creates ${t}`);
    const hasContact = rec.group.children.some(c => c.isMesh && c.material?.map === dummyTex);
    assert.ok(hasContact, `${t} carries grounded contact shadow mesh`);
  }
  batches.reset();
  dummyTex.dispose();

  const enManual = helpManualHtml('en');
  assert.ok(enManual.includes('Tesla Troopers'), 'EN manual documents Tesla Troopers');
  assert.ok(enManual.includes('Terror Drones'), 'EN manual documents Terror Drones');
  assert.ok(enManual.includes('Arctic Blizzard'), 'EN manual documents Arctic Blizzard');
  assert.ok(enManual.includes('PNG Battle Poster'), 'EN manual documents PNG Battle Poster');
  assert.ok(!CJK.test(enManual), `EN manual has zero CJK leaks, got: ${(enManual.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);

  const zhManual = helpManualHtml('zh');
  assert.ok(zhManual.includes('磁暴步兵') && zhManual.includes('恐怖自爆蜘蛛') && zhManual.includes('极地暴风雪') && zhManual.includes('PNG 海报'), 'ZH manual documents V88–V92 features');
});
