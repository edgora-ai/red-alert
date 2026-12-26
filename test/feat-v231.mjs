import test from 'node:test';
import assert from 'node:assert/strict';
import { DOWNWASH_AIRCRAFT, computeAircraftDownwashSpec } from '../src/render/renderer.js';

test('V231: Heavy aircraft downwash computes biome-aware land dust vortices & turbulent water spray ripples', () => {
  for (const type of ['gunship', 'carrier', 'kirov']) {
    assert.ok(DOWNWASH_AIRCRAFT[type], `downwash configured for ${type}`);
  }
  assert.equal(computeAircraftDownwashSpec('cheetah', false, 'plains'), null, 'ground tank has no aircraft downwash');

  const carrierWater = computeAircraftDownwashSpec('carrier', true, 'river');
  assert.equal(carrierWater.overWater, true);
  assert.equal(carrierWater.ripple, true);
  assert.ok(carrierWater.rippleMax > 3.0, 'Sky Carrier creates wide radial water ripple');
  assert.equal(carrierWater.col0, 0xeafcff, 'water downwash uses turquoise-white mist');

  const gunshipArctic = computeAircraftDownwashSpec('gunship', false, 'arctic');
  assert.equal(gunshipArctic.overWater, false);
  assert.equal(gunshipArctic.ripple, false);
  assert.equal(gunshipArctic.col0, 0xf0f8ff, 'Arctic downwash kicks up crisp snow vortex');

  const kirovCanyon = computeAircraftDownwashSpec('kirov', false, 'canyon');
  assert.equal(kirovCanyon.col0, 0xe2c79f, 'Canyon downwash kicks up ochre desert dust');

  const gunshipUrban = computeAircraftDownwashSpec('gunship', false, 'urban');
  assert.equal(gunshipUrban.col0, 0xc2c6cc, 'Urban downwash kicks up concrete dust');
});
