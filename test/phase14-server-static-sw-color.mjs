// Phase 14 Verification:
// 1. Both agentServer.mjs and lanServer.mjs serve /packages/, /games/, /apps/, /examples/ with exact MIME types (.woff2/.glb/.webmanifest)
//    while strictly returning 403 for server/, package.json, kernel.yaml, */tests/*, and dotfiles
// 2. sw.js isolates per-cartridge cache prefix eviction so Star Rift never deletes Red Alert offline cache on same origin
// 3. cmdAudienceDrop uses true faction color instead of hardcoded seat === 'player'

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createAgentArenaServer } from '../server/agentServer.mjs';
import { createLanServer } from '../server/lanServer.mjs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { cmdAudienceDrop } from '../src/sim/audienceEvents.js';

async function verifyStaticPolicy(baseUrl, label) {
  const mustAllow = [
    ['/index.html', 'text/html'],
    ['/packages/platform-ui/mobilePowerBar.js', 'text/javascript'],
    ['/packages/platform-ui/mobileModalStack.js', 'text/javascript'],
    ['/games/registry.js', 'text/javascript'],
    ['/apps/web-game/index.html', 'text/html'],
    ['/examples/dune-rts/index.html', 'text/html'],
    ['/assets/fonts/chakra-petch-600.woff2', 'font/woff2'],
    ['/assets/models/prism.glb', 'model/gltf-binary'],
    ['/manifest.webmanifest', 'application/manifest+json'],
  ];
  for (const [p, mimePrefix] of mustAllow) {
    const res = await fetch(`${baseUrl}${p}`);
    assert.equal(res.status, 200, `${label} must serve ${p} with 200 (got ${res.status})`);
    const ct = res.headers.get('content-type') || '';
    assert.ok(ct.startsWith(mimePrefix), `${label} MIME for ${p} should start with ${mimePrefix}, got ${ct}`);
    await res.arrayBuffer();
  }

  const mustBlock = [
    '/server/agentServer.mjs',
    '/package.json',
    '/kernel.yaml',
    '/packages/kernel.yaml',
    '/packages/tests/acceptance/platformLayerAcceptance.test.mjs',
    '/src/tests/acceptance/rtsCoreAcceptance.test.mjs',
    '/.git/HEAD',
  ];
  for (const p of mustBlock) {
    const res = await fetch(`${baseUrl}${p}`);
    assert.equal(res.status, 403, `${label} must block ${p} with 403 (got ${res.status})`);
    await res.arrayBuffer();
  }
}

test('Phase 14.1: agentServer.mjs and lanServer.mjs both serve platform /packages/, /games/, /apps/, /examples/ and block internal files', async () => {
  const arena = createAgentArenaServer({
    port: 0,
    host: '127.0.0.1',
    silent: true,
    ttsEnabled: false,
    builtinAnchorEnabled: false,
    viewerStorePath: null,
    leaderboardStorePath: null,
    anchorMemoryPath: null,
  });
  const lan = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  try {
    const arenaInfo = await arena.start();
    const lanInfo = await lan.start();
    await verifyStaticPolicy(`http://127.0.0.1:${arenaInfo.port}`, 'agentServer');
    await verifyStaticPolicy(`http://127.0.0.1:${lanInfo.port}`, 'lanServer');
  } finally {
    await Promise.all([arena.close(), lan.close()]);
  }
});

test('Phase 14.2: sw.js isolates cache cleanup strictly to its own cartridge prefix', () => {
  const sw = fs.readFileSync('sw.js', 'utf8');
  assert.doesNotMatch(sw, /k\.startsWith\('future-war-'\)/, 'sw.js does not wipe other cartridges caches on activate');
  assert.match(sw, /k\.startsWith\(prefix\)\s*&&\s*k\s*!==\s*CACHE_NAME/, 'sw.js only cleans outdated caches matching its own prefix');
});

test('Phase 14.3: cmdAudienceDrop floating text uses actual seat faction color (Red player gets red-orange tag)', () => {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[1].faction = 'player';
  const m = createMatch({ seed: 14301, map: 'plains', mode: GAME_MODES.classic, seats });
  const w = m.world;
  w.fx.length = 0;
  const ok = cmdAudienceDrop(w, 'player', { unit: 'tyrant', viewerName: 'RedFan', giftValue: 20, force: true });
  assert.equal(ok, true, 'Audience drop succeeds');
  const txtFx = w.fx.find(f => f.type === 'text' && f.text.includes('RedFan'));
  assert.ok(txtFx, 'Floating callsign text created');
  assert.equal(txtFx.color, '#ff8a6b', 'Red-faction seat gets red-orange callsign even when on seat 0 (player)');
});
