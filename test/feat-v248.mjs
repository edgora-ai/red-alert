import test from 'node:test';
import assert from 'node:assert/strict';
import { computeParachuteDropPose, Renderer } from '../src/render/renderer.js';

test('V248: 3D supply crate parachute descends smoothly with sway, lands on terrain groundY, collapses canopy & shares geometries', () => {
  const start = computeParachuteDropPose(0, 1.2);
  const mid = computeParachuteDropPose(0.4, 1.2);
  const land = computeParachuteDropPose(0.80, 1.2);
  const end = computeParachuteDropPose(1.0, 1.2);

  assert.equal(start.landed, false);
  assert.ok(start.y > 14.0, 'starts high above terrain elevation');
  assert.ok(mid.y < start.y && mid.y > land.y, 'smooth monotonic descent');
  assert.equal(land.landed, true);
  assert.ok(Math.abs(land.y - 1.55) < 0.01, 'lands cleanly at groundY + 0.35');
  assert.ok(end.canopyScaleY < 0.3 && end.opacity === 0, 'canopy deflates & fades cleanly at end');

  const mockR = Object.create(Renderer.prototype);
  const g1 = mockR._getParachuteGeos();
  assert.equal(g1.canopy.userData.shared, true);
  assert.equal(g1.crate.userData.shared, true);
  assert.equal(g1.cord.userData.shared, true);
  assert.equal(mockR._getParachuteGeos(), g1, 'shared parachute geometries cached');
});
