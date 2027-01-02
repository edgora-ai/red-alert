// Phase 2 Behavioral Tests — Star Rift Cartridge, ModePlugin Decoupling, Channel Apps & Per-Game Bundling

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GAME_REGISTRY } from '../games/registry.js';
import { defineModePlugin, resolveModeFeatures } from '../packages/platform-core/index.js';
import { createArenaManager, callMcpTool } from '../server/arena/arenaManager.mjs';
import { createArenaStudio } from '../apps/arena-studio/index.mjs';
import { getCartridgeEntryUrl, renderCartridgeHub } from '../apps/web-game/launcher.js';
import { buildDist } from '../scripts/build.mjs';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { computeWorldHash } from '../src/sim/lockstep.js';

test('Phase 2.1: L2 ModePlugin contract & Star Rift bit-exact determinism via RIFT_MODE_PLUGIN', () => {
  const custom = defineModePlugin({
    id: 'test-mode',
    features: { crates: false, overdrive: false },
    onTick() {},
  });
  const feats = resolveModeFeatures(custom);
  assert.equal(feats.crates, false);
  assert.equal(feats.overdrive, false);
  assert.equal(feats.objectives, true);

  // Two independent Star Rift matches with same seed produce bit-exact identical hashes & attach RIFT_MODE_PLUGIN
  const m1 = createMatch({ seed: 55123, map: 'standard', mode: GAME_MODES.rift });
  const m2 = createMatch({ seed: 55123, map: 'standard', mode: GAME_MODES.rift });
  assert.equal(m1.world.modePlugin?.id, 'star-rift');
  assert.equal(m1.world.hasFeature('crates'), false);
  assert.equal(m1.world.hasFeature('objectives'), false);
  assert.equal(m1.world.hasFeature('doctrines'), false);

  for (let i = 0; i < 120; i++) {
    m1.tick();
    m2.tick();
  }
  assert.equal(computeWorldHash(m1.world), computeWorldHash(m2.world), 'Star Rift ModePlugin must stay 100% bit-exact deterministic');
});

test('Phase 2.2: 3-Game Registry & Arena/MCP hosting of red-alert + star-rift + dune-rts side-by-side', async () => {
  const listed = GAME_REGISTRY.list();
  const ids = listed.map(g => g.id);
  assert.deepEqual(ids, ['red-alert', 'star-rift', 'dune-rts']);

  const mgr = createArenaManager({ maxActiveMatches: 8 });
  try {
    const gamesRes = await callMcpTool(mgr, 'arena_list_games', {});
    assert.equal(gamesRes.games.length, 3);

    const riftCat = await callMcpTool(mgr, 'arena_get_catalog', { gameId: 'star-rift' });
    assert.equal(riftCat.gameId, 'star-rift');
    assert.ok(riftCat.allowedCommands.includes('blink') && riftCat.allowedCommands.includes('nova'));

    // Host Star Rift match alongside Dune & Red Alert simultaneously
    const riftCreated = await callMcpTool(mgr, 'arena_create_match', {
      gameId: 'star-rift',
      preset: 'agent_vs_agent',
      seed: 9001,
      stepMode: true,
    });
    assert.equal(riftCreated.gameId, 'star-rift');
    const matchId = riftCreated.id;
    assert.ok(matchId);

    const p1 = await callMcpTool(mgr, 'arena_join_seat', { matchId, side: 'player', agentName: 'RiftPilot-Alpha' });
    const p2 = await callMcpTool(mgr, 'arena_join_seat', { matchId, side: 'enemy', agentName: 'RiftPilot-Beta' });
    assert.ok(p1.token && p2.token);

    mgr.startMatchRoom(matchId);
    const obs = await callMcpTool(mgr, 'arena_observe', { matchId, side: 'player', token: p1.token });
    assert.equal(obs.gameId, 'star-rift');
    assert.ok(obs.starRift && obs.starRift.activeSite && obs.starRift.hero);

    // Execute Star Rift hero blink + contest + reject illegal audienceDrop
    const act = await callMcpTool(mgr, 'arena_act', {
      matchId,
      side: 'player',
      token: p1.token,
      thought: 'Blink toward active Star Core and rally squad',
      actions: [
        { type: 'blink', x: obs.starRift.activeSite.x, y: obs.starRift.activeSite.y },
        { type: 'contest' },
        { type: 'audienceDrop', unit: 'titan' },
      ],
    });
    assert.equal(act.appliedCount, 2);
    assert.equal(act.results[2].ok, false, 'Star Rift must reject privilege-escalation command audienceDrop');

    const stepRes = await callMcpTool(mgr, 'arena_wait_or_step', { matchId, ticks: 60 });
    assert.equal(stepRes.tick, 60);

    // Also attach Star Rift DemoBot on enemy and step cleanly
    mgr.attachDemoBot(matchId, 'enemy', 'RiftDemoBot');
    const step2 = await callMcpTool(mgr, 'arena_wait_or_step', { matchId, ticks: 60 });
    assert.equal(step2.tick, 120);
  } finally {
    mgr.destroyAll();
  }
});

test('Phase 2.3: Channel apps (web-game hub, arena-studio) & standalone <1.5MB zero-Red-Alert dune-rts build', () => {
  // 1) Web-game hub renders all 3 cartridges with valid deep links
  const fakeGrid = { innerHTML: '' };
  const rendered = renderCartridgeHub(fakeGrid);
  assert.equal(rendered.length, 3);
  assert.ok(fakeGrid.innerHTML.includes('data-cartridge="red-alert"'));
  assert.ok(fakeGrid.innerHTML.includes('data-cartridge="star-rift"'));
  assert.ok(fakeGrid.innerHTML.includes('data-cartridge="dune-rts"'));
  assert.equal(getCartridgeEntryUrl('star-rift'), '../../index.html?mode=rift&game=star-rift');
  assert.equal(getCartridgeEntryUrl('dune-rts'), '../../examples/dune-rts/index.html');

  // 2) Arena studio factory exposes 3 hosted cartridges without auto-binding a port
  const studio = createArenaStudio({ port: 0 });
  assert.equal(studio.games.length, 3);
  assert.equal(typeof studio.server.start, 'function');

  // 3) Per-game static builds: dune-rts must stay <1.5MB and contain ZERO Red Alert sim/ui/assets
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p2-build-'));
  try {
    const duneDir = path.join(tmpBase, 'dist-dune');
    const duneInfo = buildDist({ game: 'dune-rts', dist: duneDir, quiet: true });
    assert.equal(duneInfo.gameId, 'dune-rts');
    assert.ok(duneInfo.totalBytes < 1.5 * 1024 * 1024, `dune-rts bundle exceeded 1.5MB (${duneInfo.totalBytes} bytes)`);
    assert.ok(fs.existsSync(path.join(duneDir, 'index.html')), 'dune-rts root index.html missing');
    assert.ok(fs.existsSync(path.join(duneDir, 'examples/dune-rts/duneClient.js')), 'duneClient.js missing');
    assert.ok(fs.existsSync(path.join(duneDir, 'vendor/three.module.min.js')), 'three.module.min.js missing');
    assert.equal(fs.existsSync(path.join(duneDir, 'src/sim')), false, 'dune-rts bundle must NOT contain Red Alert src/sim/');
    assert.equal(fs.existsSync(path.join(duneDir, 'assets')), false, 'dune-rts bundle must NOT contain Red Alert assets/');

    const riftDir = path.join(tmpBase, 'dist-rift');
    const riftInfo = buildDist({ game: 'star-rift', dist: riftDir, quiet: true });
    assert.equal(riftInfo.gameId, 'star-rift');
    const riftHtml = fs.readFileSync(path.join(riftDir, 'index.html'), 'utf8');
    assert.ok(riftHtml.includes('window.__DEFAULT_GAME_MODE__="rift"'), 'star-rift bundle must bootstrap into rift mode');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
