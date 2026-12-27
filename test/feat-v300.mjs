import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V300: Gold Milestone Field Manual EN & ZH document V297-V300 Bunker Overwatch, Protocol Alert & 100% EN Invariant with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V300') && en.includes('Gold Milestone'), 'EN manual celebrates V300 Gold Milestone');
  assert.ok(en.includes('3D Overwatch Kill-Zone Rings'), 'EN manual documents V297');
  assert.ok(en.includes('Protocol Ready') && en.includes('CAST [Alt+Q]'), 'EN manual documents V298');
  assert.ok(en.includes('V300 Gold Battle Posters') && en.includes('Strategic Insights Badges'), 'EN manual documents V299');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V300 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V300 黄金里程碑'));
  assert.ok(zh.includes('3D 射界警戒圈') && zh.includes('释放 [Alt+Q]') && zh.includes('100% 仿真层 EN 零中文残留门禁') && zh.includes('战略洞察徽章条'));
});
