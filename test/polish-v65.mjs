import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { ScenicWorld, TIME_PRESETS } from '../src/render/scenicWorld.js';
import { Particles } from '../src/engine/render3d/particles.js';
import { unitCallsign } from '../src/render/livingWorld.js';

test('V65: Night lighting readability, biome-authentic motes & dust palette, highland weather elevation, replay wildlife visibility, and Falcon callsign', () => {
  // 1) Night readability tuning
  assert.ok(TIME_PRESETS.night.sunMul >= 0.55, 'night moonlight rim bright enough for silhouette clarity');
  assert.ok(TIME_PRESETS.night.hemiMul >= 1.0, 'night hemisphere fill prevents pitch-black terrain');
  assert.ok(TIME_PRESETS.night.fogMul <= 1.2, 'night fog stays readable even combined with storm rain');
  assert.ok(TIME_PRESETS.night.headlightAlpha >= 0.6, 'night vehicle headlights pop crisply');

  // 2) Arctic dust palette & highland weather particle elevation + replay fog visibility
  const scene = new THREE.Scene();
  const spawned = [];
  const particles = {
    dustCol0: 0x766a58,
    dustCol1: 0x453e33,
    dustAlpha: 0.24,
    setDustPalette: Particles.prototype.setDustPalette,
    spawn(o) { spawned.push(o); },
    impact() {},
    ring() {},
  };

  const m = createMatch({ seed: 6501, map: 'arctic', mode: GAME_MODES.classic });
  const w = m.world;
  w.replaying = true; // Replay observer must still see wildlife & weather!
  const fakeRenderer = {
    scene,
    lowfx: true,
    particles,
    sun: new THREE.DirectionalLight(),
    hemi: new THREE.HemisphereLight(),
    rim: new THREE.DirectionalLight(),
    meshMap: new Map(),
    viewCam: { x: 48, y: 48, dist: 20 },
  };
  const scenic = new ScenicWorld(fakeRenderer);
  const field = { heightAt: () => 1.5 };
  scenic.rebuild(w, field, null, null);
  assert.equal(particles.dustCol0, 0xdff2ff, 'Arctic snow biome sets snow-white vehicle dust palette');

  // Trigger mote + weather particles on highland (height=1.5) in Arctic Snow
  scenic.moteFxT = 0;
  scenic.weatherFxT = 0;
  scenic.update(0.1, 1.0);
  assert.ok(spawned.length >= 2, 'Arctic motes & snowfall spawn cleanly in replay visibility');
  for (const p of spawned) {
    assert.ok(p.y >= 1.5, `weather/mote particle y=${p.y.toFixed(2)} must stay above 1.5 highland terrain`);
    assert.notEqual(p.col0, 0x7cb35c, 'Arctic biome must NEVER emit bright green summer leaves');
  }

  // Test rain splash on highland terrain
  spawned.length = 0;
  scenic.setWeather('rain', true);
  assert.equal(particles.dustCol0, 0x6b7c8a, 'Rain weather updates dust palette to wet storm spray');
  scenic.weatherFxT = 0;
  scenic.update(0.1, 1.2);
  const splash = spawned.find(p => p.grav === -6.5);
  assert.ok(splash && splash.y >= 1.55, `rain splash spawns above highland plateau (y=${splash?.y})`);

  // Test lightning bolt lands on highland elevation (not y=0.1 underground)
  scenic.triggerLightning(48, 48);
  assert.ok(scenic.lightningBolt.children.length > 0, 'lightning bolt geometry built');
  const minBoltY = Math.min(...scenic.lightningBolt.children.map(ch => ch.position.y));
  assert.ok(minBoltY >= 1.5, `lightning touchdown respects highland elevation (minY=${minBoltY.toFixed(2)})`);

  // 3) Falcon hero jet callsign (no fallback infantry callsign)
  const zhCall = unitCallsign({ kind: 'unit', type: 'falcon', id: 7 }, false);
  const enCall = unitCallsign({ kind: 'unit', type: 'falcon', id: 7 }, true);
  assert.ok(!zhCall.startsWith('铁卫'), `Falcon must use aerospace callsign, got ${zhCall}`);
  assert.ok(!enCall.startsWith('UNIT') && !enCall.startsWith('ALPHA'), `Falcon EN callsign must be aerospace, got ${enCall}`);
});
