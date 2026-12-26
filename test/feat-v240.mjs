import test from 'node:test';
import assert from 'node:assert/strict';
import { createBurningPatchState, Renderer } from '../src/render/renderer.js';
import { triggerWeaponImpact } from '../src/render/weaponVfx.js';

test('V240: Burning napalm patches merge nearby flames, bound pool to 10 slots, and trigger on thermobaric land hits', () => {
  const st = createBurningPatchState(20, 30, 2.0, 7.2);
  assert.equal(st.x, 20);
  assert.equal(st.duration, 7.2);
  assert.equal(createBurningPatchState(NaN, 10), null);

  const mockR = Object.create(Renderer.prototype);
  // Spawning 2 flames within 1.25 tiles merges & refreshes duration instead of doubling patches
  mockR.spawnBurningPatch(20, 20, 1.4, 5.2);
  mockR.burningPatches[0].age = 3.0;
  mockR.spawnBurningPatch(20.6, 20.4, 1.6, 7.2);
  assert.equal(mockR.burningPatches.length, 1, 'nearby napalm flames merge cleanly');
  assert.equal(mockR.burningPatches[0].age, 0, 'merged flame refreshes burn lifetime');
  assert.equal(mockR.burningPatches[0].duration, 7.2);

  // Fill past 10 distant slots -> FIFO capped at 10
  for (let i = 1; i <= 12; i++) mockR.spawnBurningPatch(20 + i * 4, 20, 1.5, 6.0);
  assert.equal(mockR.burningPatches.length, 10, 'burning patch pool capped at 10 concurrent fires');

  // Thermobaric Kirov bomb on land triggers spawnBurningPatch; water splash does not
  const landCalls = [];
  const fakeRenderer = {
    particles: { explosion: () => {}, ring: () => {}, spawn: () => {}, groundY: () => 0 },
    spawnScorch: () => {},
    spawnBurningPatch: (...args) => landCalls.push(args),
  };
  triggerWeaponImpact(fakeRenderer, { x: 18, y: 24, r: 1.8, alt: 0, weapon: 'kirovW' }, false);
  assert.equal(landCalls.length, 1, 'thermobaric Kirov bomb spawns lingering 3D burning patch on land');
  assert.equal(landCalls[0][3], 7.2);

  triggerWeaponImpact(fakeRenderer, { x: 18, y: 24, r: 1.8, alt: 0, weapon: 'kirovW' }, true);
  assert.equal(landCalls.length, 1, 'thermobaric splash on water does not ignite water surface');
});
