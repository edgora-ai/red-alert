// V170: 电网遥测断电建筑精准排除与节能统计 + 渗透瘫痪倒计时 + V167–V170 手册同步与全 EN 零中文防泄漏回归门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildPowerTooltipHtml, collectTacticalAlerts, buildHoverCardData, buildItemTooltipHtml } from '../src/render/ui.js';
import { computeEntityStatusChips } from '../src/render/entityHud.js';
import { buildTechTreeHtml } from '../src/render/techTree.js';
import { helpManualHtml } from '../src/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V170: buildPowerTooltipHtml 排除断电建筑耗电、准确报告断电节能 +N⚡ 并识别敌方渗透瘫痪倒计时', () => {
  const w = createSkirmish(17001, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', yard.x + 4, yard.y);
  const radar = w.addBuilding('player', 'radar', yard.x + 7, yard.y);
  const fac = w.addBuilding('player', 'factory', yard.x + 4, yard.y + 4);
  w.tick();

  // 手动断电雷达站（-50⚡）：不应再出现在主要耗电 Top Drains 中，应展示断电节能 +50⚡
  w.issueCommand('player', { type: 'togglePower', id: radar.id });
  w.tick();
  const enOff = buildPowerTooltipHtml(w, true);
  const zhOff = buildPowerTooltipHtml(w, false);
  assert.ok(enOff.includes('Powered Off: 1 building (saved +50⚡)'), 'EN power tooltip shows offline savings');
  assert.ok(zhOff.includes('已断电待机：1 座建筑（节能 +50⚡）'), 'ZH power tooltip shows offline savings');
  assert.equal(enOff.includes('Radar×1'), false, 'Powered-off Radar excluded from active Top Drains');
  assert.equal(CJK.test(enOff), false, 'EN offline power tooltip has zero CJK');

  // 渗透破坏停电倒计时
  w.powerSabotage = { ...(w.powerSabotage || {}), player: Math.round(TICK_RATE * 5.2) };
  w.power.player.low = true;
  const enSab = buildPowerTooltipHtml(w, true);
  const zhSab = buildPowerTooltipHtml(w, false);
  assert.ok(enSab.includes('POWER SABOTAGED (6s remaining)'));
  assert.ok(zhSab.includes('电网遭渗透瘫痪（剩余 6s）'));
  assert.equal(CJK.test(enSab), false);
  assert.ok(fac && !fac.dead);
});

test('V170: Field Manual 完整同步 V167–V170（保留 V73–V150 / V100 / V150 里程碑标识）且全链 EN 零中文残留', () => {
  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(enManual.includes('V73–V150') && /V(17\d|1[89]\d|[2-9]\d\d)/.test(enManual));
  assert.ok(enManual.includes('PROD ON HOLD') && enManual.includes('Powered-Off Savings'));
  assert.equal(CJK.test(enManual), false, 'EN manual has zero CJK');
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑') && /V(17\d|1[89]\d|[2-9]\d\d)/.test(zhManual));

  const w = createSkirmish(17002, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.credits.player = 4000;
  w.issueCommand('player', { type: 'produce', item: 'power', n: 1 });
  w.issueCommand('player', { type: 'toggleHoldProd', id: yard.id });
  const u = w.addUnit('player', 'titan', yard.x + 3, yard.y);
  u.stun = 90;
  u.ironCurtain = 120;
  const enBundle = [
    ...computeEntityStatusChips(w, u, true).map(c => c.text),
    ...collectTacticalAlerts(w, true).map(a => `${a.label} ${a.sub}`),
    ...(buildHoverCardData(w, u, true)?.tags || []).map(t => t.text),
    buildItemTooltipHtml(w, 'titan', true, 'player'),
    buildPowerTooltipHtml(w, true),
    buildTechTreeHtml({ faction: 'player', world: w, side: 'player', en: true }),
    enManual,
  ].join('\n');
  assert.equal(CJK.test(enBundle), false, 'Full V167–V170 EN UI bundle has zero CJK leaks');
});
