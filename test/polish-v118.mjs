import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { SKIRMISH_MUTATORS, parseMutatorsParam, formatMutatorLabels } from '../src/sim/mutators.js';
import { visibleToPlayer, updateVisibility } from '../src/sim/visibility.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { I18N } from '../src/i18n/i18n.js';
import { helpManualHtml, translateZhToEn } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V118: no_fog Reveal Map mutator lifts fog deterministically and survives snapshot & replay roundtrips', () => {
  assert.ok(SKIRMISH_MUTATORS.some(m => m.id === 'no_fog'), 'no_fog registered in SKIRMISH_MUTATORS');
  assert.deepEqual(parseMutatorsParam('no_fog,rich_ore'), ['rich_ore', 'no_fog']);

  const m = createMatch({ seed: 11801, map: 'plains', mode: GAME_MODES.classic, mutators: ['no_fog'] });
  const w = m.world;
  assert.equal(w.noFog, true);
  assert.equal(w.fog[0], 2, 'entire map revealed from tick 0');
  const enemyYard = w.buildingsOf('enemy')[0];
  assert.ok(enemyYard, 'enemy yard exists');
  assert.equal(visibleToPlayer(w, enemyYard), true, 'distant enemy base is visible under no_fog');

  // Stepping keeps full vision intact
  for (let i = 0; i < 15; i++) m.tick();
  updateVisibility(w);
  assert.equal(w.fog[w.fog.length - 1], 2);

  // Snapshot save/load roundtrip preserves noFog
  const snap = serializeMatch(m, { modeKey: 'classic' });
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.noFog, true);
  assert.ok(restored.match.world.mutators.includes('no_fog'));

  // Replay roundtrip preserves no_fog
  const m2 = createMatch({ seed: 11802, map: 'plains', mode: GAME_MODES.classic, mutators: ['no_fog'] });
  const rec = attachReplayRecorder(m2, { seed: 11802, map: 'plains', modeKey: 'classic', mutators: ['no_fog'] });
  for (let i = 0; i < 20; i++) m2.tick();
  const rep = rec.finalize();
  const rp = createReplayPlayer(rep);
  rp.seekToTick(10);
  assert.equal(rp.world.noFog, true);
});

test('V118: Lobby HTML, EN/ZH i18n, and Field Manual cover V115-V118 with zero EN CJK leaks', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /data-mut="no_fog"/);
  assert.ok(I18N.zh.mutatorOpts.no_fog && I18N.en.mutatorOpts.no_fog);
  assert.ok(!HAS_CJK.test(I18N.en.mutatorOpts.no_fog[0]) && !HAS_CJK.test(I18N.en.mutatorOpts.no_fog[1]));
  assert.ok(!HAS_CJK.test(formatMutatorLabels(['no_fog'], true)));

  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(!HAS_CJK.test(enManual), 'EN manual has zero CJK');
  assert.match(enManual, /3D Prism Relay Beams/);
  assert.match(enManual, /Base-Wide Repair-All/);
  assert.match(enManual, /Reveal Map/);
  assert.match(zhManual, /3D 光棱串联光束/);
  assert.match(zhManual, /全基地一键同步维修/);
  assert.match(zhManual, /全图透视/);

  // Low-power diagnostic toast translates cleanly with zero CJK
  const lp1 = translateZhToEn('电力不足！缺口 70（需求170/供应100），耗电大头：光棱防御塔（-55）——补电厂恢复');
  const lp2 = translateZhToEn('电力不足！缺口 40（需求140/供应100）——补电厂恢复');
  assert.ok(!HAS_CJK.test(lp1) && lp1.includes('Prism Tower'), `EN low-power hog toast: ${lp1}`);
  assert.ok(!HAS_CJK.test(lp2) && lp2.includes('-40'), `EN low-power fallback toast: ${lp2}`);
});
