import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { buildMicroTiles, buildEconomyTooltipHtml } from '../src/ui/ui.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V162: buildMicroTiles marks squad top killer (>=3 kills) with MVP crown & kill count in EN/ZH', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 16201 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const t1 = world.addUnit('player', 'cheetah', yard.x + 4, yard.y + 4);
  const t2 = world.addUnit('player', 'cheetah', yard.x + 5, yard.y + 4);
  t1.kills = 1;
  t2.kills = 5;
  t2.level = 2;

  const enTiles = buildMicroTiles(world, [t1, t2], true);
  const mvpEn = enTiles.find(t => t.id === t2.id);
  const regEn = enTiles.find(t => t.id === t1.id);
  assert.equal(mvpEn.isMvp, true);
  assert.equal(mvpEn.kills, 5);
  assert.match(mvpEn.title, /👑.*5K/);
  assert.equal(CJK_RE.test(mvpEn.title), false);
  assert.equal(regEn.isMvp, false);

  const zhTiles = buildMicroTiles(world, [t1, t2], false);
  assert.match(zhTiles.find(t => t.id === t2.id).title, /👑.*5击杀/);
});

test('V162: buildEconomyTooltipHtml distinguishes Active Lines vs ON HOLD / Powered Off lines cleanly', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 16202 });
  world.credits.player = 10000;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  world.addBuilding('player', 'power', yard.tx - 3, yard.ty);
  const bar = world.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);

  world.issueCommand('player', { type: 'produce', item: 'power' });
  world.issueCommand('player', { type: 'produce', item: 'rifle' });
  yard.prodPaused = true;

  const enHtml = buildEconomyTooltipHtml(world, true);
  assert.match(enHtml, /Active Lines: <\/b><b>1<\/b>|Active Lines: <b>1<\/b>/);
  assert.match(enHtml, /⏸ 1 on hold/);
  assert.equal(CJK_RE.test(enHtml), false);

  const zhHtml = buildEconomyTooltipHtml(world, false);
  assert.match(zhHtml, /运转产线：<b>1<\/b>/);
  assert.match(zhHtml, /⏸ 1 暂挂\/断电/);

  // Field Manual EN/ZH V162 parity check
  const enManual = helpManualHtml('en');
  assert.equal(CJK_RE.test(enManual), false);
  assert.match(enManual, /Prioritize Next/i);
  assert.match(enManual, /MVP/);
});
