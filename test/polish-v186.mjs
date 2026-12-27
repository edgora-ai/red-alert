// V186: 顶栏反制顾问 (#advisorPill) 悬停小地图十字标靶 + 3D 伤兵定位环 + V183–V186 手册同步与 EN 零中文门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computeCounterAdvisor } from '../src/ui/tacticalUx.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V186: computeCounterAdvisor 附带迷雾安全 focusPt 与伤兵 highlightIds，支持悬停预览小地图标靶与 3D 金环', () => {
  const w = createSkirmish(18601, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', yard.x + 4, yard.y);
  w.addBuilding('player', 'repair', yard.x - 4, yard.y);
  const t1 = w.addUnit('player', 'cheetah', yard.x + 5, yard.y + 3);
  const t2 = w.addUnit('player', 'cheetah', yard.x + 6, yard.y + 3);
  t1.hp = Math.round(t1.maxHp * 0.3);
  t2.hp = Math.round(t2.maxHp * 0.35);
  w.tick();

  const advDmg = computeCounterAdvisor(w, 'player', { en: true });
  assert.equal(advDmg?.id, 'retreatDamaged');
  assert.ok(advDmg.focusPt && Number.isFinite(advDmg.focusPt.x));
  assert.deepEqual(new Set(advDmg.highlightIds), new Set([t1.id, t2.id]));
  assert.equal(CJK.test(`${advDmg.text} ${advDmg.cta}`), false);

  // 可见敌方空中威胁附带红警 focusPt 标靶坐标
  w.addBuilding('player', 'factory', yard.x + 4, yard.y + 4);
  const foeKirov = w.addUnit('enemy', 'kirov', yard.x + 5, yard.y);
  w.tick();
  const advAir = computeCounterAdvisor(w, 'player', { en: true });
  assert.equal(advAir?.id, 'airThreat');
  assert.equal(advAir.focusPt?.x, foeKirov.x);
  assert.equal(advAir.focusPt?.color, '#ff5642');
  assert.equal(CJK.test(`${advAir.text} ${advAir.cta}`), false);
});

test('V186: Field Manual 同步 V183–V186 全特性且 EN 零中文残留', () => {
  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(enManual.includes('V73–V150') && /V(18[6-9]|19\d|[2-9]\d\d)/.test(enManual));
  assert.ok(enManual.includes('Commander Powers [F2–F4]') && enManual.includes('Counter Advisor'));
  assert.equal(CJK.test(enManual), false, 'EN manual V186 has zero CJK');
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑') && /V(18[6-9]|19\d|[2-9]\d\d)/.test(zhManual));
});
