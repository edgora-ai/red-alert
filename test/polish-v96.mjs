import test from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { ENV_RULES, tickEnvironment } from '../src/sim/environment.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { classifyUnitVoice } from '../src/audio/voiceCatalog.js';
import { helpManualHtml, translateZhToEn } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V96: All-6-map dynamic environmental events (Basalt Ion Storm, Basin Rich Ore Surge, Plains Air-Drop Convoy) are deterministic & zero-CJK in EN', () => {
  // 1) Basalt Canyon (maze): Ion Storm boosts energy weapon damage +15%, slows air -20%, and round-trips through snapshot
  const mazeMatch = createMatch({ seed: 9601, map: 'maze', mode: GAME_MODES.classic });
  const mw = mazeMatch.world;
  mw.tickCount = ENV_RULES.ionStormCycle;
  tickEnvironment(mw, null);
  assert.equal(mw.ionStormTicks, ENV_RULES.ionStormDuration, 'maze triggers Canyon Ion Storm for 12s');
  const ionMsg = mw.messages.find(m => m.text.includes('离子风暴'));
  assert.ok(ionMsg, 'Canyon Ion Storm broadcasts tactical alert');
  assert.ok(!CJK.test(translateZhToEn(ionMsg.text)), `Ion Storm alert translates cleanly: ${translateZhToEn(ionMsg.text)}`);

  // Compare energy damage with vs without Ion Storm
  const mNoIon = createMatch({ seed: 9602, map: 'maze', mode: GAME_MODES.classic });
  const p1 = mNoIon.world.addUnit('player', 'prism', 30, 48);
  const t1 = mNoIon.world.addUnit('enemy', 'apoc', 35, 48);
  const hp1 = t1.hp;
  p1.targetId = t1.id; p1.cooldown = 0;
  mNoIon.tick();
  const baseDmg = hp1 - t1.hp;

  const mIon = createMatch({ seed: 9602, map: 'maze', mode: GAME_MODES.classic });
  mIon.world.ionStormTicks = 200;
  const p2 = mIon.world.addUnit('player', 'prism', 30, 48);
  const t2 = mIon.world.addUnit('enemy', 'apoc', 35, 48);
  const hp2 = t2.hp;
  p2.targetId = t2.id; p2.cooldown = 0;
  mIon.tick();
  const ionDmg = hp2 - t2.hp;
  assert.ok(ionDmg > baseDmg * 1.10, `Ion Storm boosts Prism energy damage by +15% (${ionDmg} vs ${baseDmg})`);

  // Snapshot preserves ionStormTicks
  const restored = deserializeMatch(serializeMatch(mazeMatch));
  assert.equal(restored.match.world.ionStormTicks, ENV_RULES.ionStormDuration, 'snapshot preserves ionStormTicks');

  // 2) Industrial Mining Basin (standard): Rich Ore Vein Surge regrows center ore tiles
  const stdMatch = createMatch({ seed: 9603, map: 'standard', mode: GAME_MODES.classic });
  const sw = stdMatch.world;
  const oreBefore = sw.tiles.reduce((acc, v) => acc + (v === T.ORE ? 1 : 0), 0);
  sw.tickCount = ENV_RULES.oreSurgeCycle;
  tickEnvironment(sw, null);
  const oreAfter = sw.tiles.reduce((acc, v) => acc + (v === T.ORE ? 1 : 0), 0);
  assert.ok(oreAfter > oreBefore, `standard basin Ore Surge regrows mineral tiles (${oreBefore} -> ${oreAfter})`);
  const oreMsg = sw.messages.find(m => m.text.includes('富矿井喷'));
  assert.ok(oreMsg && !CJK.test(translateZhToEn(oreMsg.text)), 'Ore Surge alert translates cleanly to EN');

  // 3) Open Plains (plains): Strategic Air-Drop Convoy spawns 2 tactical supply crates
  const plMatch = createMatch({ seed: 9604, map: 'plains', mode: GAME_MODES.classic });
  const pw = plMatch.world;
  const cratesBefore = (pw.crates || []).length;
  pw.tickCount = ENV_RULES.plainsDropCycle;
  tickEnvironment(pw, null);
  assert.equal((pw.crates || []).length, cratesBefore + 2, 'plains Air-Drop Convoy spawns 2 center crates');
  const dropMsg = pw.messages.find(m => m.text.includes('空投走廊'));
  assert.ok(dropMsg && !CJK.test(translateZhToEn(dropMsg.text)), 'Air-Drop Convoy alert translates cleanly to EN');
});

test('V96: Distinctive voice class routing for new units & Field Manual V93-V96 EN zero-CJK sync', () => {
  assert.equal(classifyUnitVoice('tesla_trooper'), 'heavy', 'Soviet Tesla Trooper uses heavy shock voice bank (not Allied prism)');
  assert.equal(classifyUnitVoice('terror_drone'), 'heavy', 'Soviet Terror Drone uses heavy mechanical voice bank (not Allied prism)');
  assert.equal(classifyUnitVoice('aurora'), 'prism', 'Aurora uses energy/prism voice bank');
  assert.equal(classifyUnitVoice('hovercraft'), 'heavy', 'Hovercraft uses heavy turbine voice bank');

  const enManual = helpManualHtml('en');
  assert.ok(enManual.includes('Prism Towers') && enManual.includes('4-Tier Faction Tech Tree') && enManual.includes('Canyon Ion Storms'), 'EN manual documents V93-V96 systems');
  assert.ok(!CJK.test(enManual), `EN manual has zero CJK leaks, got: ${(enManual.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);
  const zhManual = helpManualHtml('zh');
  assert.ok(zhManual.includes('光棱防御塔') && zhManual.includes('交互式阵营科技树') && zhManual.includes('峡谷离子风暴'), 'ZH manual documents V93-V96 systems');
});
