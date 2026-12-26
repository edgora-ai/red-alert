import test from 'node:test';
import assert from 'node:assert/strict';
import { SEARCHLIGHT_TURRET_TYPES, resolveSearchlightColor } from '../src/render/renderer.js';
import { HEAVY_WATER_GEYSER_WEAPONS, triggerWeaponImpact } from '../src/render/weaponVfx.js';

test('V228: Prism Tower & SAM join night/dusk turret searchlights with distinct faction-aware beam colors', () => {
  for (const type of ['laser', 'railgun', 'tesla', 'prism_tower', 'sam', 'bunker_civ']) {
    assert.ok(SEARCHLIGHT_TURRET_TYPES.has(type), `searchlight supports ${type}`);
  }
  assert.equal(resolveSearchlightColor('prism_tower', 'p0', 'player'), 0x7efaff, 'friendly Prism Tower gets electric cyan cone');
  assert.equal(resolveSearchlightColor('sam', 'p0', 'player'), 0x6effa8, 'friendly SAM gets radar emerald cone');
  assert.equal(resolveSearchlightColor('laser', 'p0', 'player'), 0x9ceeff, 'friendly Laser keeps ice-blue cone');
  assert.equal(resolveSearchlightColor('bunker_civ', 'neutral', 'neutral'), 0xffe4a8, 'neutral bunker keeps warm amber cone');
  assert.equal(resolveSearchlightColor('prism_tower', 'ai1', 'enemy'), 0xff9a68, 'enemy Prism Tower gets warm hostile tint');
  assert.equal(resolveSearchlightColor('sam', 'ai1', 'enemy'), 0xffc864, 'enemy SAM gets hostile gold tint');
});

test('V228: Heavy ordnance water impacts spawn tall 3D water column geysers & dual foam rings while light rounds stay lean', () => {
  assert.ok(HEAVY_WATER_GEYSER_WEAPONS.has('mlrsW') && HEAVY_WATER_GEYSER_WEAPONS.has('kirovW') && HEAVY_WATER_GEYSER_WEAPONS.has('hcannon'));

  const makeMockRenderer = () => {
    const calls = { explosions: [], rings: [], spawns: [] };
    return {
      calls,
      particles: {
        explosion: (...args) => calls.explosions.push(args),
        ring: (...args) => calls.rings.push(args),
        spawn: (opts) => calls.spawns.push(opts),
        groundY: () => 0,
      },
    };
  };

  // Heavy artillery shell splashing into water
  const rHeavy = makeMockRenderer();
  triggerWeaponImpact(rHeavy, { x: 24, y: 18, r: 1.4, alt: 0.1, weapon: 'mlrsW' }, true);
  assert.equal(rHeavy.calls.explosions.length, 1, 'base water splash explosion called');
  assert.equal(rHeavy.calls.explosions[0][3], true, 'explosion marked as water');
  assert.equal(rHeavy.calls.rings.length, 2, 'dual turquoise-white foam shockwave rings emitted');
  assert.equal(rHeavy.calls.rings[0][4], 0xdcfbff, 'inner foam ring turquoise-white');
  assert.equal(rHeavy.calls.rings[1][4], 0x4cc9f0, 'outer foam ring ocean-cyan');
  const tallPlumes = rHeavy.calls.spawns.filter(s => s.layer === 'smoke' && s.vy >= 4.0 && s.grav < -9);
  const crestDrops = rHeavy.calls.spawns.filter(s => s.layer === 'spark' && s.vy >= 5.0);
  assert.equal(tallPlumes.length, 10, '10 tall vertical water column mist particles spawned');
  assert.equal(crestDrops.length, 6, '6 high-arcing whitewater crest droplets spawned');

  // Light rifle/MG round splashing into water stays compact (no giant geyser)
  const rLight = makeMockRenderer();
  triggerWeaponImpact(rLight, { x: 24, y: 18, r: 0.4, alt: 0.1, weapon: 'mg' }, true);
  assert.equal(rLight.calls.explosions.length, 1);
  assert.equal(rLight.calls.rings.length, 0, 'light MG water splash emits no giant heavy foam rings');
  assert.equal(rLight.calls.spawns.length, 0, 'light MG water splash emits no heavy geyser column');
});
