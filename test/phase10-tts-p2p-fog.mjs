// Phase 10 Behavioral Tests — Arena TTS Failover Latency Budget (<12s), P2P TURN Config & Heartbeat Watchdog,
// AI Tactical Fog-of-War Fairness (Fuel Trap / Saboteur / Bunker) & Mobile Dynamic Light Reduction

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createArenaTtsService, TOTAL_SYNTH_BUDGET_MS } from '../server/arena/arenaTts.mjs';
import { P2pClient, parseIceServersConfig } from '../src/net/p2pClient.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { Commander } from '../src/sim/ai.js';
import { tryDetonateFuelTrap, interceptSaboteursAndSaveTransports } from '../src/sim/aiTactics.js';

test('Phase 10.1: arenaTts enforces total failover deadline budget well below 12s clip staleness window', async () => {
  assert.ok(TOTAL_SYNTH_BUDGET_MS > 0 && TOTAL_SYNTH_BUDGET_MS <= 10000, `TOTAL_SYNTH_BUDGET_MS (${TOTAL_SYNTH_BUDGET_MS}) must stay comfortably below 12000ms`);

  // Hanging synthesizer must abort cleanly at budgetMs instead of stalling 19s+
  const slowTts = createArenaTtsService({
    budgetMs: 1200,
    synthFn: () => new Promise(() => {}), // never resolves
  });
  const t0 = Date.now();
  const res = await slowTts.synthesize({ text: '蓝军光棱强推高地！', speaker: 'lead', mood: 'hype', lang: 'zh' });
  const elapsed = Date.now() - t0;
  assert.equal(res, null, 'Hanging TTS job times out cleanly to null fallback');
  assert.ok(elapsed >= 1100 && elapsed < 2500, `Expected bounded abort near 1200ms, took ${elapsed}ms`);

  // Fast synthesizer receives live remainingMs() helper & returns clip immediately
  let seenRemaining = 0;
  const fastTts = createArenaTtsService({
    budgetMs: 4000,
    synthFn: ({ remainingMs }) => {
      seenRemaining = remainingMs();
      return { buffer: Buffer.alloc(1024, 1), contentType: 'audio/mpeg', engine: 'custom', durationSec: 1.5 };
    },
  });
  const ok = await fastTts.synthesize({ text: '红军天启反打！', speaker: 'cohost', mood: 'epic', lang: 'zh' });
  assert.ok(ok?.clipId, 'Fast clip synthesized and cached');
  assert.ok(seenRemaining > 2000 && seenRemaining <= 4000, `remainingMs exposed to synthFn (${seenRemaining})`);
});

test('Phase 10.2: P2pClient parses STUN/TURN credentials & refreshes heartbeat on active turn traffic', () => {
  const servers = parseIceServersConfig(
    'stun:stun.example.org:3478, turn:alice:p%40ss@turn.example.org:3478?transport=tcp, turns:bob:k3y@relay.example.org:5349',
  );
  assert.equal(servers.length, 3);
  assert.deepEqual(servers[0], { urls: 'stun:stun.example.org:3478' });
  assert.deepEqual(servers[1], {
    urls: 'turn:turn.example.org:3478?transport=tcp',
    username: 'alice',
    credential: 'p@ss',
  });
  assert.deepEqual(servers[2], {
    urls: 'turns:relay.example.org:5349',
    username: 'bob',
    credential: 'k3y',
  });

  // P2pClient accepts string iceServers directly & updates lastPongAt on inbound turn packets + match start
  const client = new P2pClient({}, { iceServers: 'turn:u:p@turn.example.org:3478' });
  assert.equal(client.iceConfig.iceServers[0].username, 'u');
  client.role = 'host';
  client.lastPongAt = 0;
  client.beginLocalMatch({ roomCode: 'P2P', seed: 1001, config: {}, seats: [] });
  assert.ok(client.lastPongAt > 0, 'beginLocalMatch initializes heartbeat timestamp');

  client.lastPongAt = 1;
  client.handleMessage({ type: 'turn', turn: 1, commands: [] });
  assert.ok(client.lastPongAt > 1000, 'Inbound turn traffic refreshes heartbeat watchdog to prevent false disconnect');
});

test('Phase 10.3: aiTactics respects Fog of War on Normal difficulty for fuel traps & saboteur interception', () => {
  const m = createMatch({ seed: 10301, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'normal');
  const eYard = w.buildingsOf('enemy')[0];

  // Clear enemy units near NW corner so (16, 16) is strictly fogged for enemy AI
  const trap = w.addBuilding('neutral', 'fuel_depot', 16, 16);
  const f1 = w.addUnit('player', 'rifle', 15.5, 16);
  const f2 = w.addUnit('player', 'rifle', 16.5, 16);
  // Enemy cheetah 9 tiles away (> sight 6, <= 10.5 shooter range)
  const shooter = w.addUnit('enemy', 'cheetah', 25, 16);
  w.tickCount++;
  ai.decisionN = 4;
  tryDetonateFuelTrap(ai);
  assert.notEqual(shooter.order?.type, 'attack', 'Normal AI does NOT detonate fuel trap around unseen enemies in fog');

  // Move enemies & trap inside shooter sight (dist ~5 <= sight 6, and > 3.6 friendly blast safety) -> Normal AI detonates legitimately!
  trap.x = 20; trap.y = 16;
  f1.x = 19.6; f1.y = 16;
  f2.x = 20.4; f2.y = 16;
  w.tickCount++;
  tryDetonateFuelTrap(ai);
  assert.equal(shooter.order?.type, 'attack', 'Normal AI legitimately detonates fuel trap once enemies are spotted');
  assert.equal(shooter.targetId, trap.id);

  // Saboteur engineer sneaking 10 tiles away from an isolated enemy refinery in NW corner (outside refinery sight!)
  const isoRef = w.addBuilding('enemy', 'refinery', 12, 32);
  const guard = w.addUnit('enemy', 'cheetah', 12, 35);
  const sneakyEng = w.addUnit('player', 'engineer', 22, 32); // dist 10 (<= 11 alert scan, > sight 5!)
  w.tickCount++;
  ai.saboteurCd = 0;
  interceptSaboteursAndSaveTransports(ai);
  assert.notEqual(guard.targetId, sneakyEng.id, 'Normal AI does NOT intercept unseen engineer in fog');

  // Once engineer steps inside vision (dist 3 from refinery/guard) -> Normal AI intercepts immediately!
  sneakyEng.x = 15;
  sneakyEng.y = 32;
  w.tickCount++;
  ai.saboteurCd = 0;
  interceptSaboteursAndSaveTransports(ai);
  assert.equal(guard.targetId, sneakyEng.id, 'Normal AI legitimately intercepts spotted saboteur engineer');
  assert.ok(isoRef && eYard);
});

test('Phase 10.4: Renderer cuts mobile/lowfx dynamic light budget (omits fill DirectionalLight & halves boom PointLights)', () => {
  const src = fs.readFileSync('src/render/renderer.js', 'utf8');
  assert.match(src, /if\s*\(!this\.quality\.mobileOptimized\s*&&\s*!this\.lowfx\)\s*this\.scene\.add\(this\.fill\);/, 'Mobile/lowfx omits secondary fill DirectionalLight from scene');
  assert.match(src, /for\s*\(let i = 0;\s*i < \(\(this\.quality\.mobileOptimized \|\| this\.lowfx\) \? 2 : 4\);\s*i\+\+\)/, 'Mobile/lowfx halves explosion PointLight pool from 4 to 2');
});
