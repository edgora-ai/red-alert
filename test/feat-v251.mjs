import test from 'node:test';
import assert from 'node:assert/strict';
import { computeUpgradeAuraSpec } from '../src/render/renderer.js';

test('V251: computeUpgradeAuraSpec resolves distinct 3D auras for Scrap Lv1/Lv2 vehicles & Hero-Overcharged turrets', () => {
  // Stock unit & dead entity return null
  assert.equal(computeUpgradeAuraSpec(null), null);
  assert.equal(computeUpgradeAuraSpec({ kind: 'unit', dead: false, scrapLevel: 0 }), null);
  assert.equal(computeUpgradeAuraSpec({ kind: 'unit', dead: true, scrapLevel: 2 }), null);

  // Scrap Lv1 combat vehicle -> bronze-gold base octagon, non-elevated
  const lv1 = computeUpgradeAuraSpec({ kind: 'unit', dead: false, scrapLevel: 1 });
  assert.equal(lv1.kind, 'scrap');
  assert.equal(lv1.level, 1);
  assert.equal(lv1.primaryHex, 0xffaa33);
  assert.equal(lv1.elevated, false);

  // Scrap Lv2 veteran combat vehicle -> bright forged-gold twin-tier elevated aura, wider radius & faster spin
  const lv2 = computeUpgradeAuraSpec({ kind: 'unit', dead: false, scrapLevel: 2 });
  assert.equal(lv2.kind, 'scrap');
  assert.equal(lv2.level, 2);
  assert.equal(lv2.primaryHex, 0xffe46b);
  assert.equal(lv2.elevated, true);
  assert.ok(lv2.spin > lv1.spin && lv2.radiusMul > lv1.radiusMul, 'Lv2 aura spins faster and expands wider than Lv1');

  // Hero/Doctrine Overcharged defense turret -> electric-cyan elevated dual plasma collar
  const oc = computeUpgradeAuraSpec({ kind: 'building', dead: false, overcharged: 40 });
  assert.equal(oc.kind, 'overcharge');
  assert.equal(oc.primaryHex, 0x5ef6ff);
  assert.equal(oc.elevated, true);
  assert.ok(oc.spin > lv2.spin, 'overcharged turret spins at high-voltage cadence');

  // Non-overcharged building returns null
  assert.equal(computeUpgradeAuraSpec({ kind: 'building', dead: false, overcharged: 0 }), null);
});
