import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStrikeMinimapEta } from '../src/ui/minimap.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V166: formatStrikeMinimapEta formats Nuke & Ion Cannon countdown seconds cleanly', () => {
  const nuke = formatStrikeMinimapEta({ kind: 'nuke', t: 105 });
  assert.equal(nuke.sec, 4);
  assert.equal(nuke.isNuke, true);
  assert.equal(nuke.label, '☢4s');

  const ion = formatStrikeMinimapEta({ kind: 'ion', t: 15 });
  assert.equal(ion.sec, 1);
  assert.equal(ion.isNuke, false);
  assert.equal(ion.label, '⚡1s');
});

test('V166: EN & ZH Field Manuals stay synced through V166 with zero EN CJK leaks', () => {
  const enHtml = helpManualHtml('en');
  assert.equal(CJK_RE.test(enHtml), false, 'EN Field Manual has zero CJK leaks');
  assert.match(enHtml, /Effective Build Time/i);
  assert.match(enHtml, /Superweapon Impact ETA/i);
  assert.match(enHtml, /V73–V150/);

  const zhHtml = helpManualHtml('zh');
  assert.match(zhHtml, /真实有效建造耗时/);
  assert.match(zhHtml, /落点倒计时秒数/);
  assert.match(zhHtml, /V100 黄金版/);
});
