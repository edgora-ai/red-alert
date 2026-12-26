import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStrategicRole } from '../src/render/strategicIcons.js';

test('V131: Strategic Zoom NATO icons cover Prism Tower, Railgun, Repair/Hospital/NPower, MCV HQ & Air Flagships', () => {
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'prism_tower' }), 'turret');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'railgun' }), 'turret');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'hospital' }), 'econ');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'repair' }), 'econ');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'npower' }), 'econ');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'mcv' }), 'hq');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'kirov' }), 'air');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'carrier' }), 'air');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'ghost' }), 'air');
});
