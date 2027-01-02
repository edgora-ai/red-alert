// Phase 16 Verification:
// 1. Runtime quality switching updates PostFX BEFORE syncToneMapping (no double ACES tone-mapping) & syncs fill DirectionalLight
// 2. Multi-game Arena buildWatchUrls routes red-alert, star-rift, and dune-rts to their exact playable client endpoints
// 3. Dune RTS standalone client implements Android AudioFocus, background visibility suspend & WebGL context-loss recovery

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { applyMobileRenderProfile } from '../src/render/mobilePerf.js';
import { buildWatchUrls } from '../server/arena/arenaGameHost.mjs';

test('Phase 16.1: setQuality updates PostFX before syncToneMapping and applyMobileRenderProfile syncs fill DirectionalLight', () => {
  const renSrc = fs.readFileSync('src/render/renderer.js', 'utf8');
  const setQIdx = renSrc.indexOf('setQuality(tier)');
  assert.ok(setQIdx > 0);
  const body = renSrc.slice(setQIdx, setQIdx + 1200);
  const postfxIdx = body.indexOf('this.postfx?.setQuality(q.postfx, q.msaa);');
  const profileIdx = body.indexOf('applyMobileRenderProfile(this);');
  assert.ok(postfxIdx > 0 && profileIdx > 0 && postfxIdx < profileIdx,
    'postfx.setQuality runs BEFORE applyMobileRenderProfile so syncToneMapping sees live postfx.enabled');

  // Behavioral verification: switching Low -> High updates toneMapping and attaches fill light; High -> Low detaches fill light
  const scene = new THREE.Scene();
  const fill = new THREE.DirectionalLight(0xbcd0e2, 0.34);
  const ren = {
    scene,
    fill,
    qualityTier: 'low',
    lowfx: true,
    quality: { postfx: false, shadowFast: true, shadowSkipFrames: 2, mobileOptimized: false },
    postfx: { enabled: false },
    renderer: { shadowMap: { type: THREE.PCFSoftShadowMap, enabled: false, autoUpdate: true, needsUpdate: false }, toneMapping: THREE.NoToneMapping, toneMappingExposure: 1 },
  };
  applyMobileRenderProfile(ren);
  assert.equal(ren.renderer.toneMapping, THREE.ACESFilmicToneMapping, 'Low quality without PostFX uses ACESFilmicToneMapping');
  assert.equal(fill.parent, null, 'Low quality detaches secondary fill DirectionalLight');

  // Switch to High desktop with PostFX enabled
  ren.qualityTier = 'high';
  ren.lowfx = false;
  ren.quality = { postfx: true, shadowFast: false, shadowSkipFrames: 1, mobileOptimized: false };
  ren.postfx.enabled = true;
  applyMobileRenderProfile(ren);
  assert.equal(ren.renderer.toneMapping, THREE.NoToneMapping, 'High quality with PostFX uses NoToneMapping to avoid double ACES');
  assert.equal(fill.parent, scene, 'High desktop quality re-attaches secondary fill DirectionalLight');

  // Switch to mobile medium -> detaches fill light while keeping ACESFilmic without PostFX
  ren.qualityTier = 'medium';
  ren.lowfx = false;
  ren.quality = { postfx: false, shadowFast: true, shadowSkipFrames: 2, mobileOptimized: true };
  ren.postfx.enabled = false;
  applyMobileRenderProfile(ren);
  assert.equal(ren.renderer.toneMapping, THREE.ACESFilmicToneMapping, 'Mobile medium without PostFX uses ACESFilmicToneMapping');
  assert.equal(fill.parent, null, 'Mobile profile detaches secondary fill DirectionalLight');
});

test('Phase 16.2: buildWatchUrls routes red-alert, star-rift, and dune-rts Arena rooms to their respective clients', () => {
  const base = 'http://127.0.0.1:8090';
  const ra = buildWatchUrls({ id: 'RA01', gameId: 'red-alert', seatMeta: [{ side: 'player', controller: 'human' }] }, base);
  assert.equal(ra.spectateUrl, 'http://127.0.0.1:8090/?arena=RA01&seat=spectator');
  assert.equal(ra.playUrl, 'http://127.0.0.1:8090/?arena=RA01&seat=player');

  const sr = buildWatchUrls({ id: 'SR02', gameId: 'star-rift', seatMeta: [{ side: 'player', controller: 'agent' }] }, base);
  assert.equal(sr.spectateUrl, 'http://127.0.0.1:8090/?arena=SR02&seat=spectator&game=star-rift');
  assert.equal(sr.playUrl, null);

  const dn = buildWatchUrls({ id: 'DN03', gameId: 'dune-rts', seatMeta: [{ side: 'atreides', controller: 'human' }] }, base);
  assert.equal(dn.spectateUrl, 'http://127.0.0.1:8090/examples/dune-rts/index.html?arena=DN03&seat=spectator&game=dune-rts');
  assert.equal(dn.playUrl, 'http://127.0.0.1:8090/examples/dune-rts/index.html?arena=DN03&seat=atreides&game=dune-rts');
});

test('Phase 16.3: Dune RTS standalone client wires Android AudioFocus, background visibility pause & WebGL context-loss guards', () => {
  const duneSrc = fs.readFileSync('examples/dune-rts/duneClient.js', 'utf8');
  assert.match(duneSrc, /window\.__onAndroidAudioFocus\s*=/, 'Dune client handles Android AudioFocus callbacks');
  assert.match(duneSrc, /document\.addEventListener\('visibilitychange'/, 'Dune client pauses and suspends audio on background');
  assert.match(duneSrc, /addEventListener\('webglcontextlost'/, 'Dune client guards WebGL context loss');
  assert.match(duneSrc, /addEventListener\('webglcontextrestored'/, 'Dune client resizes on WebGL context restore');
});
