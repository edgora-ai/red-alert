import test from 'node:test';
import assert from 'node:assert/strict';
import { ECON, TICK_RATE } from '../src/config.js';
import { buildSuperStrikeTelegraphSpec } from '../src/render/renderer.js';

test('V265: buildSuperStrikeTelegraphSpec distinguishes Ion cyan vs Nuke crimson 3D impact countdowns with zero EN CJK', () => {
  assert.equal(buildSuperStrikeTelegraphSpec(null, true), null);

  const ionEn = buildSuperStrikeTelegraphSpec({ kind: 'ion', x: 32, y: 40, t: Math.round(2.4 * TICK_RATE) }, true);
  const ionZh = buildSuperStrikeTelegraphSpec({ kind: 'ion', x: 32, y: 40, t: Math.round(2.4 * TICK_RATE) }, false);
  assert.equal(ionEn.isSuperStrike, true);
  assert.equal(ionEn.isIon, true);
  assert.equal(ionEn.outerHex, 0x4ef6ff);
  assert.equal(ionEn.r, ECON.super.radius);
  assert.match(ionEn.label, /ION STRIKE 2\.4s.*SCATTER \[X\]/);
  assert.equal(/[\u4e00-\u9fff]/.test(ionEn.label), false, 'Ion EN billboard zero CJK');
  assert.match(ionZh.label, /离子炮锁定 2\.4s/);

  const nukeEn = buildSuperStrikeTelegraphSpec({ kind: 'nuke', x: 64, y: 40, t: Math.round(3.1 * TICK_RATE) }, true);
  const nukeZh = buildSuperStrikeTelegraphSpec({ kind: 'nuke', x: 64, y: 40, t: Math.round(3.1 * TICK_RATE) }, false);
  assert.equal(nukeEn.isIon, false);
  assert.equal(nukeEn.outerHex, 0xff3b28);
  assert.match(nukeEn.label, /NUKE IMPACT 3\.1s.*SCATTER \[X\]/);
  assert.equal(/[\u4e00-\u9fff]/.test(nukeEn.label), false, 'Nuke EN billboard zero CJK');
  assert.match(nukeZh.label, /战术核爆 3\.1s/);
});
