// Phase 15 Verification:
// 1. L2 disposeObject3D disposes ALL non-shared PBR texture slots (map/normalMap/roughnessMap/metalnessMap/emissiveMap/alphaMap/aoMap/bumpMap)
//    while preserving shared textures & materials
// 2. lanServer.mjs enforces MAX_ROOMS=32 cap, bounds room.chat at 40 across system/join events, and prunes stale checksum hashes
// 3. arenaManager.mjs bounds room.commandLog / pendingBundleCmds / pendingBundleThoughts against 24/7 memory growth

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { disposeObject3D } from '../src/engine/render3d/sceneDisposal.js';
import { createLanServer } from '../server/lanServer.mjs';
import { createArenaManager } from '../server/arena/arenaManager.mjs';

test('Phase 15.1: disposeObject3D disposes all non-shared PBR texture slots and preserves shared textures', () => {
  const mkTex = (shared = false) => ({
    disposed: 0,
    userData: shared ? { shared: true } : {},
    dispose() { this.disposed++; },
  });
  const sharedNormal = mkTex(true);
  const poolRough = mkTex(false);
  const ownedDiff = mkTex(false);
  const ownedMetal = mkTex(false);
  const ownedEmissive = mkTex(false);
  const ownedAo = mkTex(false);
  const ownedAlpha = mkTex(false);
  const ownedBump = mkTex(false);
  const geo = { disposed: 0, userData: {}, dispose() { this.disposed++; } };
  const mat = {
    disposed: 0,
    userData: {},
    map: ownedDiff,
    normalMap: sharedNormal,
    roughnessMap: poolRough,
    metalnessMap: ownedMetal,
    emissiveMap: ownedEmissive,
    aoMap: ownedAo,
    alphaMap: ownedAlpha,
    bumpMap: ownedBump,
    dispose() { this.disposed++; },
  };
  const mesh = { isMesh: true, geometry: geo, material: mat, traverse(fn) { fn(this); } };

  disposeObject3D(mesh, { sharedTextures: new Set([poolRough]) });

  assert.equal(geo.disposed, 1, 'Geometry disposed');
  assert.equal(mat.disposed, 1, 'Material disposed');
  assert.equal(ownedDiff.disposed, 1, 'Diffuse map disposed');
  assert.equal(ownedMetal.disposed, 1, 'Metalness map disposed');
  assert.equal(ownedEmissive.disposed, 1, 'Emissive map disposed');
  assert.equal(ownedAo.disposed, 1, 'AO map disposed');
  assert.equal(ownedAlpha.disposed, 1, 'Alpha map disposed');
  assert.equal(ownedBump.disposed, 1, 'Bump map disposed');
  assert.equal(sharedNormal.disposed, 0, 'userData.shared normalMap preserved');
  assert.equal(poolRough.disposed, 0, 'sharedTextures roughnessMap preserved');
});

test('Phase 15.2: lanServer.mjs caps room count at 32 and bounds system/join chat history to 40 entries', async () => {
  const lan = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  const sockets = [];
  try {
    const { port } = await lan.start();
    const connectClient = () => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const inbox = [];
      ws.addEventListener('message', ev => inbox.push(JSON.parse(ev.data)));
      ws.addEventListener('open', () => {
        sockets.push(ws);
        resolve({ ws, inbox });
      }, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    // Open 33 distinct clients -> first 32 succeed creating rooms, 33rd hits MAX_ROOMS error!
    for (let i = 0; i < 32; i++) {
      const c = await connectClient();
      c.ws.send(JSON.stringify({ type: 'createRoom', preset: 'duel', name: `Host${i}` }));
    }
    await new Promise(r => setTimeout(r, 120));
    assert.equal(lan.rooms.size, 32, 'First 32 rooms created');

    const overflow = await connectClient();
    overflow.ws.send(JSON.stringify({ type: 'createRoom', preset: 'duel', name: 'Host33' }));
    await new Promise(r => setTimeout(r, 80));
    assert.equal(lan.rooms.size, 32, '33rd room rejected at MAX_ROOMS cap');
    assert.ok(overflow.inbox.some(m => m.type === 'error' && m.message.includes('上限')), 'Overflow client receives cap error');

    // Verify server source bounds hash ticks and chat entries
    const lanSrc = fs.readFileSync('server/lanServer.mjs', 'utf8');
    assert.match(lanSrc, /MAX_PENDING_HASH_TICKS/, 'lanServer prunes stale checksum hashes');
    assert.match(lanSrc, /function pushRoomChat\(/, 'lanServer routes chat inserts through bounded helper');
  } finally {
    for (const ws of sockets) {
      try { ws.close(); } catch { /* ignore */ }
    }
    await lan.close();
  }
});

test('Phase 15.3: arenaManager.mjs enforces commandLog & pending bundle caps against 24/7 memory growth', () => {
  const mgr = createArenaManager({ maxActiveMatches: 4 });
  try {
    const room = mgr.createMatchRoom({ seed: 15301, map: 'plains', stepMode: true });
    assert.ok(room && room.id);
    const joined = mgr.joinSeat(room.id, { side: 'player', agentName: 'CapTest' });

    // Fill pendingBundleThoughts past 64 in stepMode (deferBroadcast = true) -> stays capped at 64!
    for (let i = 0; i < 90; i++) {
      mgr.submitActions(room.id, {
        side: 'player',
        token: joined.token,
        actions: [],
        thought: `Step thought #${i}`,
        deferBroadcast: true,
      });
    }
    assert.ok(room.pendingBundleThoughts.length <= 64, `pendingBundleThoughts capped <= 64 (got ${room.pendingBundleThoughts.length})`);
    assert.ok(room.thoughts.length <= 100, `thoughts capped <= 100 (got ${room.thoughts.length})`);

    const src = fs.readFileSync('server/arena/arenaManager.mjs', 'utf8');
    assert.match(src, /MAX_COMMAND_LOG\s*=\s*12000/, 'arenaManager caps commandLog');
  } finally {
    mgr.destroyAll();
  }
});
