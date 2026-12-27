import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V268: Field Manual EN & ZH document V265-V268 orbital countdowns, control-group intel & safe harvester routing with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V268'), 'EN manual updated to V268');
  assert.ok(en.includes('3D Orbital Lock-On Lasers') && en.includes('SCATTER [X]'), 'EN manual documents V265 orbital countdowns');
  assert.ok(en.includes('Control Groups (1–9)') && en.includes('Hold-Fire'), 'EN manual documents V266 control-group intel');
  assert.ok(en.includes('besieged forward refineries'), 'EN manual documents V267 safe harvester routing');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V268 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V268'), 'ZH manual updated to V268');
  assert.ok(zh.includes('3D 轨道锁定激光束') && zh.includes('1–9 编队栏') && zh.includes('威胁感知选矿'));
});
