import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { World } from '../src/sim/world.js';
import { buildPosterPayload } from '../src/ui/scoreboard.js';
import { locText } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V150: Battle Poster payload computes & renders Trade-Efficiency % KPI cleanly in EN & ZH', () => {
  const world = new World({ mode: 'classic', mapType: 'river', seed: 15001 });
  world.winner = 'player';
  world.winReason = '敌军主基地摧毁';
  world.tickCount = 30 * 325;
  world.stats.player.kills = 24;
  world.stats.player.lost = 8;
  world.stats.player.killsValue = 18000;
  world.stats.player.spent = 12000;
  world.stats.player.mined = 15500;
  world.stats.player.built = 19;

  const enPayload = buildPosterPayload(world, { en: true });
  assert.equal(enPayload.tradeEffPct, 150, 'tradeEffPct should equal round(killsValue*100 / spent)');
  assert.equal(enPayload.kpis[2].sub, 'Trade Eff 150%', 'EN KPI #3 sub should show Trade Eff %');
  assert.equal(CJK_RE.test(JSON.stringify(enPayload)), false, 'EN Battle Poster payload must contain zero CJK');

  const zhPayload = buildPosterPayload(world, { en: false });
  assert.equal(zhPayload.tradeEffPct, 150);
  assert.equal(zhPayload.kpis[2].sub, '战损转化 150%', 'ZH KPI #3 sub should show 战损转化 %');

  // Fallback when spent === 0
  world.stats.player.spent = 0;
  const fallbackEn = buildPosterPayload(world, { en: true });
  assert.equal(fallbackEn.tradeEffPct, 0);
  assert.equal(fallbackEn.kpis[2].sub, 'Combat Output');
});

test('V150: EN & ZH Field Manuals document V147-V150 features with zero EN CJK leaks', () => {
  const enHtml = helpManualHtml('en');
  assert.equal(CJK_RE.test(enHtml), false, 'EN Field Manual must contain zero CJK characters');
  assert.match(enHtml, /V73–V150/, 'EN manual references Gold Master V150');
  assert.match(enHtml, /Alt\+S/, 'EN manual documents [Alt+S] Siege & Specialists');
  assert.match(enHtml, /Landmark Hover Tooltips/i, 'EN manual documents fog-safe Minimap landmark hover tooltips');
  assert.match(enHtml, /Trade-Efficiency/i, 'EN manual documents Battle Poster Trade-Efficiency KPI');

  const zhHtml = helpManualHtml('zh');
  assert.match(zhHtml, /V150 黄金里程碑/, 'ZH manual references V150 Gold Master');
  assert.match(zhHtml, /Alt\+S/, 'ZH manual documents [Alt+S] Siege & Specialists');
  assert.match(zhHtml, /战略地标悬停提示/, 'ZH manual documents Minimap landmark hover tooltips');
  assert.match(zhHtml, /战损转化 %/, 'ZH manual documents Battle Poster Trade-Efficiency KPI');
});

test('V150: Automated full-sim Zero-Leak EN Battle Message regression gate', () => {
  const simDir = path.resolve('src/sim');
  const files = fs.readdirSync(simDir).filter(f => f.endsWith('.js'));
  const leaks = [];
  for (const file of files) {
    const src = fs.readFileSync(path.join(simDir, file), 'utf8');
    const lines = src.split('\n');
    lines.forEach((line, idx) => {
      if (!line.includes('messages.push(') || !CJK_RE.test(line)) return;
      for (const m of line.matchAll(/'([^']*[\u4e00-\u9fff][^']*)'/g)) {
        const raw = m[1];
        if (raw === 'AI 盟友' || raw === '盟友' || raw === '我方') continue;
        const tr = locText(raw, true);
        if (CJK_RE.test(tr)) leaks.push(`${file}:${idx + 1} => ${raw} -> ${tr}`);
      }
    });
  }
  assert.deepEqual(leaks, [], `Zero static sim messages should leak CJK in EN mode: ${leaks.join('; ')}`);

  // Dynamic template spot-checks across all sim modules
  const dynamicSamples = [
    '🤝 [AI 盟友] 收到，4 支部队正在赶往集火目标！',
    '📡 [我方] 战术信号：进攻集火',
    '💰 已向「盟友」划拨应急军费 $500！',
    '✦ 指挥官支援「卫星扫描」充能就绪（F2）',
    '👑 斩首 Boss 赏金 +$750!（额外充能战术狂热）',
    '💰 猎杀敌方王牌 +$500!（额外充能战术狂热）',
    '天基离子炮充能中',
    '战术核导弹已锁定目标！',
    '⚠ 侦测到敌方战术核导弹发射！立即疏散部队！',
    '🔧 工程师安全拆除敌方潜伏地雷（+$50 拆弹回收）',
    '★ 光棱坦克 晋升为 Lv3 精英王牌！',
    '⚡ 已在 03:20 接管战局实时指挥权！',
  ];
  for (const msg of dynamicSamples) {
    const tr = locText(msg, true);
    assert.equal(CJK_RE.test(tr), false, `Dynamic message leaked CJK in EN: "${msg}" -> "${tr}"`);
  }
});
