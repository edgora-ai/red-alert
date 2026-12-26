import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBattleDamageTrailSpec } from '../src/render/renderer.js';

test('V270: computeBattleDamageTrailSpec drives mid-air burning aircraft trails & structural building fire plumes', () => {
  assert.equal(computeBattleDamageTrailSpec(null), null);
  assert.equal(computeBattleDamageTrailSpec({ kind: 'unit', type: 'kirov', hp: 600, maxHp: 1000, dead: false }), null);
  assert.equal(computeBattleDamageTrailSpec({ kind: 'unit', type: 'tyrant', hp: 100, maxHp: 500, dead: false }), null, 'ground tanks use existing diesel exhaust');

  const kirovMid = computeBattleDamageTrailSpec({ kind: 'unit', type: 'kirov', hp: 400, maxHp: 1000, dead: false });
  const kirovCrit = computeBattleDamageTrailSpec({ kind: 'unit', type: 'kirov', hp: 200, maxHp: 1000, dead: false });
  assert.equal(kirovMid.kind, 'airBurn');
  assert.equal(kirovMid.heavy, true);
  assert.equal(kirovMid.critical, false);
  assert.equal(kirovCrit.critical, true);
  assert.ok(kirovCrit.interval < kirovMid.interval && kirovCrit.flameChance > kirovMid.flameChance);

  const bldOk = computeBattleDamageTrailSpec({ kind: 'building', type: 'yard', w: 3, h: 3, hp: 700, maxHp: 1200, dead: false });
  assert.equal(bldOk, null);
  const bldCrit = computeBattleDamageTrailSpec({ kind: 'building', type: 'yard', w: 3, h: 3, hp: 240, maxHp: 1200, dead: false });
  assert.equal(bldCrit.kind, 'bldBurn');
  assert.equal(bldCrit.heavy, true);
  assert.equal(bldCrit.critical, true);
});
