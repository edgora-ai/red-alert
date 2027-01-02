import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defineGameCartridge,
  validateGameCartridge,
  createCartridgeRegistry,
} from '../packages/platform-core/cartridgeContract.js';
import { createMobilePowerBar } from '../packages/platform-ui/mobilePowerBar.js';
import { createMobileModalStack } from '../packages/platform-ui/mobileModalStack.js';
import { GAME_REGISTRY, listGameCartridges } from '../games/registry.js';
import { createArenaManager, handleMcpJsonRpc } from '../server/arena/arenaManager.mjs';
import { createAgentArenaServer } from '../server/agentServer.mjs';

test('Phase1-1: GameCartridge contract validates structure & blocks server cheat commands', () => {
  assert.throws(
    () => defineGameCartridge({
      id: 'bad-game',
      title: 'Bad',
      modes: ['classic'],
      maps: ['m1'],
      allowedPlayerCommands: new Set(['move', 'audienceDrop']),
      createMatch: () => ({}),
    }),
    /must not expose server\/cheat command "audienceDrop"/,
  );

  const custom = defineGameCartridge({
    id: 'mini_rts',
    title: 'Mini RTS',
    modes: ['skirmish'],
    maps: ['arena1'],
    allowedPlayerCommands: new Set(['move', 'attack']),
    createMatch: () => ({ world: { tickCount: 0 }, tick() {} }),
  });
  assert.ok(validateGameCartridge(custom));

  const reg = createCartridgeRegistry([custom]);
  assert.equal(reg.defaultId(), 'mini_rts');
  assert.throws(() => reg.register(custom), /Duplicate GameCartridge/);
});

test('Phase1-2: Platform-UI mobileModalStack & mobilePowerBar real behavioral execution', () => {
  // 1) mobilePowerBar renders cooling + ready pills and routes clicks cleanly
  const listeners = new Map();
  const fakeEl = {
    hidden: true,
    innerHTML: '',
    addEventListener(ev, fn) { listeners.set(ev, fn); },
    removeEventListener(ev) { listeners.delete(ev); },
  };
  const activated = [];
  const coolingTaps = [];
  const bar = createMobilePowerBar(fakeEl, {
    onActivate: id => activated.push(id),
    onCoolingTap: id => coolingTaps.push(id),
  });
  bar.render([
    { id: 'surge', icon: '🔥', lbl: '45%', cls: 'cooling surge-charge', cooling: true },
    { id: 'power:0', icon: '⚡', lbl: 'Scan', cls: 'ready' },
  ]);
  assert.equal(fakeEl.hidden, false);
  assert.match(fakeEl.innerHTML, /aria-disabled="true"/);
  listeners.get('click')({
    stopPropagation() {},
    target: { closest: () => ({ dataset: { mpow: 'surge' }, classList: { contains: c => c === 'cooling' }, getAttribute: () => 'true' }) },
  });
  listeners.get('click')({
    stopPropagation() {},
    target: { closest: () => ({ dataset: { mpow: 'power:0' }, classList: { contains: () => false }, getAttribute: () => null }) },
  });
  assert.deepEqual(coolingTaps, ['surge']);
  assert.deepEqual(activated, ['power:0']);
  bar.destroy();

  // 2) mobileModalStack: Back opens settings & pauses -> Tech Tree stays paused -> Back closes Tech Tree -> resumes!
  const makePanel = (hiddenCls = true) => {
    const cls = new Set(hiddenCls ? ['hidden'] : []);
    return {
      hidden: false,
      classList: {
        contains: c => cls.has(c),
        add: c => cls.add(c),
        remove: c => cls.delete(c),
      },
    };
  };
  const panels = {
    settings: makePanel(true),
    techTreePanel: makePanel(true),
    helpPanel: makePanel(true),
    audienceConsoleDrawer: makePanel(true),
  };
  let paused = false;
  let openedSettingsCount = 0;
  let drawerOpen = false;
  const stack = createMobileModalStack({
    getElementById: id => panels[id] || null,
    queryOpenDialogs: () => [],
    isDrawerOpen: () => drawerOpen,
    closeDrawer: () => { drawerOpen = false; },
    isMatchActive: () => true,
    isMatchEnded: () => false,
    canPauseMatch: () => true,
    isPaused: () => paused,
    setPaused: v => { paused = v; },
    onOpenSettings: () => { openedSettingsCount++; },
  });

  // Back in active match opens settings & pauses
  assert.equal(stack.handleBack(), true);
  assert.equal(panels.settings.classList.contains('hidden'), false);
  assert.equal(paused, true);
  assert.equal(openedSettingsCount, 1);

  // User opens Tech Tree BEFORE closing settings -> game stays paused
  panels.techTreePanel.classList.remove('hidden');
  stack.closeSettings();
  assert.equal(panels.settings.classList.contains('hidden'), true);
  assert.equal(paused, true, 'Match must remain paused while Tech Tree overlay is open');

  // Back closes Tech Tree -> no blocking modal left -> automatically resumes!
  assert.equal(stack.handleBack(), true);
  assert.equal(panels.techTreePanel.classList.contains('hidden'), true);
  assert.equal(paused, false, 'Match must resume once all Back-opened blocking overlays close');
});

test('Phase1-3: Multi-Game Arena Platform hosts BOTH red-alert and dune-rts cartridges side-by-side via MCP & REST', async () => {
  const games = listGameCartridges();
  assert.ok(games.some(g => g.id === 'red-alert'));
  assert.ok(games.some(g => g.id === 'dune-rts'));

  const mgr = createArenaManager({ persistLeaderboard: false, persistViewers: false });
  try {
    // 1) MCP lists both games and fetches Dune catalog without Red Alert leakage
    const listRes = await handleMcpJsonRpc(mgr, {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'arena_list_games', arguments: {} },
    });
    assert.ok(listRes.result.structuredContent.games.some(g => g.id === 'dune-rts'));

    const catRes = await handleMcpJsonRpc(mgr, {
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'arena_get_catalog', arguments: { gameId: 'dune-rts' } },
    });
    assert.equal(catRes.result.structuredContent.gameId, 'dune-rts');
    assert.ok(catRes.result.structuredContent.units.sonic_tank);
    assert.equal(catRes.result.structuredContent.units.cheetah, undefined, 'Dune catalog must contain zero Red Alert units');

    // 2) Create BOTH a Dune RTS room and a Red Alert room side-by-side in the same ArenaManager
    const duneCreated = await handleMcpJsonRpc(mgr, {
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'arena_create_match', arguments: { gameId: 'dune-rts', preset: 'agent_vs_agent', stepMode: true, seed: 202701 } },
    });
    const duneId = duneCreated.result.structuredContent.id;
    assert.equal(duneCreated.result.structuredContent.gameId, 'dune-rts');

    const raRoom = mgr.createMatchRoom({ gameId: 'red-alert', preset: 'agent_vs_agent', stepMode: true, seed: 202702 });
    assert.equal(raRoom.gameId, 'red-alert');

    // 3) Join Dune Atreides seat, observe fog-of-war, train sonic_tank, deploy_thumper, reject cheat/RA command, step 30 ticks
    const joined = mgr.joinSeat(duneId, { side: 'atreides', agentName: 'MuadDib-LLM' });
    assert.equal(joined.side, 'atreides');
    const obs0 = mgr.observe(duneId, { side: 'atreides', token: joined.token, isAdmin: false });
    assert.equal(obs0.gameId, 'dune-rts');
    assert.equal(obs0.visibleEnemies.totalVisible, 0, 'Dune fog-of-war hides distant Harkonnen base');

    const act = mgr.submitActions(duneId, {
      side: 'atreides',
      token: joined.token,
      thought: 'Train Sonic Tank and drop Thumper on equatorial spice',
      actions: [
        { type: 'train', unitType: 'sonic_tank' },
        { type: 'deploy_thumper', x: 24, y: 15 },
        { type: 'audienceMutator', mutatorId: 'bounty_fever' },
      ],
      advanceTicks: 30,
    });
    assert.equal(act.appliedCount, 2, 'Should apply valid Dune train + deploy_thumper and reject audienceMutator');
    assert.equal(act.results[2].ok, false);
    assert.equal(act.tick, 30);

    const obs1 = mgr.observe(duneId, { side: 'atreides', token: joined.token, isAdmin: false });
    assert.equal(obs1.myUnits.filter(u => u.type === 'sonic_tank').length, 2, 'Atreides should now have 2 Sonic Tanks');
    assert.equal(obs1.environment.thumperActive, true);

    // 4) Live HTTP REST /api/arena/games & /api/arena/catalog?gameId=dune-rts
    const srv = createAgentArenaServer({
      port: 0, silent: true, viewerStorePath: null, leaderboardStorePath: null,
      anchorMemoryPath: null, ttsEnabled: false, builtinAnchorEnabled: false,
    });
    const started = await srv.start();
    try {
      const base = `http://127.0.0.1:${started.port}`;
      const gRes = await (await fetch(`${base}/api/arena/games`)).json();
      assert.equal(gRes.ok, true);
      assert.ok(gRes.games.some(g => g.id === 'dune-rts'));
      const cRes = await (await fetch(`${base}/api/arena/catalog?gameId=dune-rts`)).json();
      assert.equal(cRes.gameId, 'dune-rts');
      assert.ok(cRes.units.ornithopter);
    } finally {
      await srv.close();
    }
  } finally {
    mgr.destroyAll();
  }
});
