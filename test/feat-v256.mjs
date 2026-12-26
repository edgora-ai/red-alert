import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDebuffVisualSpec } from '../src/render/renderer.js';

test('V256: computeDebuffVisualSpec distinguishes Armor Shred 1/2/3 (Shatter-Ready crimson) and Infantry Suppression', () => {
  assert.equal(computeDebuffVisualSpec(null), null);
  assert.equal(computeDebuffVisualSpec({ kind: 'building', dead: false, shred: 3 }), null);
  assert.equal(computeDebuffVisualSpec({ kind: 'unit', dead: true, shred: 3 }), null);
  assert.equal(computeDebuffVisualSpec({ kind: 'unit', dead: false, shred: 0, suppressed: 0 }), null);

  const s1 = computeDebuffVisualSpec({ kind: 'unit', dead: false, shred: 1 });
  const s2 = computeDebuffVisualSpec({ kind: 'unit', dead: false, shred: 2 });
  const s3 = computeDebuffVisualSpec({ kind: 'unit', dead: false, shred: 3 });
  assert.equal(s1.kind, 'shred');
  assert.equal(s1.stacks, 1);
  assert.equal(s1.shatterReady, false);
  assert.equal(s2.stacks, 2);
  assert.equal(s3.stacks, 3);
  assert.equal(s3.shatterReady, true);
  assert.equal(s3.colorHex, 0xff2818);
  assert.ok(s3.pulseHz > s1.pulseHz && s3.radiusMul > s1.radiusMul, 'max Shred x3 pulses faster and wider');

  const sup = computeDebuffVisualSpec({ kind: 'unit', dead: false, shred: 0, suppressed: 30 });
  assert.equal(sup.kind, 'suppressed');
  assert.equal(sup.shatterReady, false);
  assert.equal(sup.colorHex, 0xffa038);
});
