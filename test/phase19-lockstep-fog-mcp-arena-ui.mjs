import test from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES, HERO_SKILLS, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { presetSeats } from '../src/sim/roster.js';
import { applySubFactionDoctrine, aiMaybeCastDoctrineProtocol, castDoctrineProtocol } from '../src/sim/doctrines.js';
import { aiUsePowers, aiUseHeroSkills } from '../src/sim/powers.js';
import { createArenaManager, callMcpTool, MCP_TOOLS } from '../server/arena/arenaManager.mjs';
import { setupArenaLobby } from '../src/ui/arenaLobby.js';

test('Phase 19: resolveProtocolAnchor (thermobaric) is 100% lockstep-deterministic across Host/Guest localSide and respects per-side Fog-of-War', () => {
  const seats = [
    { slot: 1, role: 'human', difficulty: 'normal', faction: 'enemy', team: 1, color: 'player', spawn: 0 },
    { slot: 2, role: 'human', difficulty: 'normal', faction: 'player', team: 2, color: 'enemy', spawn: 0 },
  ];
  const buildPeer = localSide => {
    const m = createMatch({
      seed: 9191,
      map: 'plains',
      mode: GAME_MODES.classic,
      seats: JSON.parse(JSON.stringify(seats)),
      allowMultiHuman: true,
      localSide,
    });
    const w = m.world;
    applySubFactionDoctrine(w, 'player', 'scorched_nuke');
    w.doctrineCd.player = 0;

    // Place 1 small visible target near player's forward scout at (46, 52)
    w.addUnit('player', 'cheetah', 44, 52);
    w.addUnit('enemy', 'rifle', 47, 52);

    // Place a MUCH higher-scoring cluster far away in player's fog (visible on Guest's world.fog!)
    for (let i = 0; i < 6; i++) {
      w.addUnit('enemy', 'cheetah', 80 + (i % 3), 18 + Math.floor(i / 3));
    }
    w.updateFog();
    return m;
  };

  const host = buildPeer('player');
  const guest = buildPeer('enemy');
  assert.equal(computeWorldHash(host.world), computeWorldHash(guest.world), 'Peers start hash-locked');

  assert.equal(castDoctrineProtocol(host.world, 'player'), true);
  assert.equal(castDoctrineProtocol(guest.world, 'player'), true);

  assert.equal(
    computeWorldHash(host.world),
    computeWorldHash(guest.world),
    'Thermobaric auto-targeting must produce 100% identical hash on Host and Guest (no world.localSide/world.fog branch!)',
  );
  const hostBlast = host.world.fx.find(f => f.type === 'fuelBlast');
  const guestBlast = guest.world.fx.find(f => f.type === 'fuelBlast');
  assert.ok(hostBlast && guestBlast);
  assert.equal(hostBlast.x, guestBlast.x);
  assert.equal(hostBlast.y, guestBlast.y);
  assert.ok(Math.hypot(hostBlast.x - 47, hostBlast.y - 52) < 2, 'Must target the scouted cluster instead of maphacking the distant hidden cluster');
});

test('Phase 19: AI doctrine protocols, commander powers & hero ultimates respect Fog-of-War and stealth cloak', () => {
  // 1) aiMaybeCastDoctrineProtocol must NOT target cloaked stealth units (Normal OR Hard) or unscouted Fog targets (Normal)
  const mDoc = createMatch({ seed: 4242, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const wDoc = mDoc.world;
  for (const e of [...wDoc.entities.values()]) {
    if (e.side === 'player') wDoc.entities.delete(e.id);
  }
  applySubFactionDoctrine(wDoc, 'enemy', 'scorched_nuke');
  wDoc.doctrineCd.enemy = 0;
  for (let i = 0; i < 4; i++) wDoc.addUnit('enemy', 'tyrant', 50 + i * 0.6, 50);
  // Cloaked sniper at dist 5 (inside tyrant sight 6, outside near-reveal 2.6)
  const hiddenSniper = wDoc.addUnit('player', 'sniper', 55, 50);
  hiddenSniper.cloak = 0;
  assert.equal(aiMaybeCastDoctrineProtocol(wDoc, 'enemy', 'normal', 2), false, 'Normal AI must not fire thermobaric on cloaked sniper');
  assert.equal(aiMaybeCastDoctrineProtocol(wDoc, 'enemy', 'hard', 2), false, 'Hard AI must not snipe cloaked sniper either');
  // Unseen tank at dist 9 (within engagement scan 10, outside tyrant sight 6)
  const fogTank = wDoc.addUnit('player', 'cheetah', 59.2, 50);
  assert.equal(aiMaybeCastDoctrineProtocol(wDoc, 'enemy', 'normal', 2), false, 'Normal AI must not fire thermobaric at tank hidden in Fog-of-War');
  // Reveal the sniper -> Normal AI engages cleanly
  hiddenSniper.cloak = 60;
  assert.equal(aiMaybeCastDoctrineProtocol(wDoc, 'enemy', 'normal', 2), true, 'Normal AI casts doctrine protocol once target is actually seen');
  assert.ok(fogTank);

  // 2) aiUsePowers paradrop & scan respect Normal AI Fog-of-War & stealth
  const mPow = createMatch({ seed: 4343, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const wPow = mPow.world;
  wPow.powerCd.enemy.paradrop = 0;
  wPow.powerCd.enemy.ironcurtain = 9999;
  wPow.powerCd.enemy.barrage = 9999;
  const eSlot = wPow.sides.enemy.slot;
  // Player base is unscouted across the map -> Normal AI must NOT blind-paradrop onto unseen ConYard
  aiUsePowers(wPow, 'enemy', { incomeMul: 1.0 }, 2, eSlot);
  assert.equal(wPow.powerCd.enemy.paradrop, 0, 'Normal AI must not blind-drop paratroopers on unscouted hidden base');
  // Scout player's ConYard -> Normal AI can now paradrop
  const pYard = wPow.buildingsOf('player')[0];
  wPow.addUnit('enemy', 'cheetah', pYard.x + 4, pYard.y);
  wPow.tickCount++;
  aiUsePowers(wPow, 'enemy', { incomeMul: 1.0 }, 2, eSlot);
  assert.ok(wPow.powerCd.enemy.paradrop > 0, 'Normal AI drops paratroopers once player base is scouted');

  // 3) aiUseHeroSkills must NOT fire Titan/Volkov ultimates at cloaked sniper or unseen Fog-of-War enemies
  const mHero = createMatch({ seed: 4444, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const wHero = mHero.world;
  for (const e of [...wHero.entities.values()]) {
    if (e.side === 'player' || (e.side === 'enemy' && e.kind === 'unit')) wHero.entities.delete(e.id);
  }
  const titan = wHero.addUnit('enemy', 'titan', 40, 48);
  titan.skillCd = 0;
  const cloakedSniper = wHero.addUnit('player', 'sniper', 44, 48);
  cloakedSniper.cloak = 0;
  const fogTarget = wHero.addUnit('player', 'cheetah', 50.2, 48); // dist 10.2: within Titan railbeam range-1 (10.5), outside sight (8)
  const hSlot = wHero.sides.enemy.slot;
  aiUseHeroSkills(wHero, 'enemy', { incomeMul: 1.0 }, hSlot);
  assert.equal(titan.skillCd, 0, 'Normal AI Titan must not fire railbeam at cloaked sniper or unscouted Fog unit');
  // Remove fogTarget, verify Hard AI STILL does not snipe cloaked sniper
  wHero.entities.delete(fogTarget.id);
  wHero.tickCount++;
  aiUseHeroSkills(wHero, 'enemy', { incomeMul: 1.35 }, hSlot);
  assert.equal(titan.skillCd, 0, 'Hard AI Titan must not fire railbeam at cloaked invisible sniper');
  // Reveal cloaked sniper -> fires immediately!
  cloakedSniper.cloak = 60;
  wHero.tickCount++;
  aiUseHeroSkills(wHero, 'enemy', { incomeMul: 1.0 }, hSlot);
  assert.ok(titan.skillCd > 0 && titan.skillCd <= HERO_SKILLS.titan.cooldown, 'Titan fires once sniper is revealed');
});

test('Phase 19: MCP schemas expose star-rift/dune-rts/rotateMap/token & arena_wait_or_step enforces non-admin seat token auth', async () => {
  const createTool = MCP_TOOLS.find(t => t.name === 'arena_create_match');
  const waitTool = MCP_TOOLS.find(t => t.name === 'arena_wait_or_step');
  const ctrlTool = MCP_TOOLS.find(t => t.name === 'arena_control');
  assert.ok(createTool.inputSchema.properties.map.enum.includes('arrakis_basin'));
  assert.ok(createTool.inputSchema.properties.modeKey.enum.includes('spice_skirmish'));
  assert.ok(waitTool.inputSchema.properties.token);
  assert.ok(ctrlTool.inputSchema.properties.rotateMap);
  assert.ok(ctrlTool.inputSchema.properties.token);

  const mgr = createArenaManager();
  try {
    const dune = await callMcpTool(mgr, 'arena_create_match', {
      gameId: 'dune-rts',
      map: 'arrakis_basin',
      modeKey: 'spice_skirmish',
      stepMode: true,
      autoStart: true,
    });
    assert.equal(dune.gameId, 'dune-rts');
    const joined = await callMcpTool(mgr, 'arena_join_seat', { matchId: dune.id, side: 'atreides', agentName: 'Paul-MCP' });
    assert.equal(joined.faction, 'atreides');

    // Non-admin call with wrong token must be rejected
    await assert.rejects(
      () => callMcpTool(mgr, 'arena_wait_or_step', { matchId: dune.id, side: 'atreides', ticks: 3, token: 'bad-token' }, { isAdmin: false }),
      /token/i,
    );
    // Non-admin call with valid seat token succeeds
    const obs = await callMcpTool(mgr, 'arena_wait_or_step', { matchId: dune.id, side: 'atreides', ticks: 3, token: joined.token }, { isAdmin: false });
    assert.equal(obs.gameId, 'dune-rts');
    assert.equal(obs.side, 'atreides');
    assert.ok(obs.tick >= 3);
  } finally {
    mgr.destroyAll();
  }
});

test('Phase 19: arenaLobby links external Dune watch URL, auto-launches Star Rift DemoBots & resets gameSel on curated Red Alert showdowns', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevLoc = globalThis.location;

  const makeEl = (extra = {}) => {
    const listeners = {};
    return {
      value: '',
      checked: true,
      hidden: false,
      textContent: '',
      innerHTML: '',
      style: {},
      dataset: {},
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {},
      addEventListener(ev, fn) { (listeners[ev] ??= []).push(fn); },
      querySelectorAll: () => [],
      close() { this.open = false; },
      showModal() { this.open = true; },
      ...extra,
    };
  };

  const gameSel = makeEl({ value: 'star-rift' });
  const mapSel = makeEl({ value: 'standard' });
  const modeSel = makeEl({ value: 'classic' });
  const speedSel = makeEl({ value: '1' });
  const demoBotsChk = makeEl({ checked: true });
  const doctrinesChk = makeEl({ checked: false });
  const listEl = makeEl();
  const presetBtn = makeEl({ dataset: { arenaPreset: 'agent_vs_agent' } });
  const showdownBtn = makeEl({ dataset: { showdown: 'royale_heroes' } });
  const dialog = makeEl({
    querySelectorAll(sel) {
      if (sel.includes('arena-preset')) return [presetBtn];
      if (sel.includes('arena-showdown-btn')) return [showdownBtn];
      return [];
    },
  });
  const byId = {
    arenaDialog: dialog,
    arenaGameSel: gameSel,
    arenaMapSel: mapSel,
    arenaModeSel: modeSel,
    arenaSpeedSel: speedSel,
    arenaDemoBotsChk: demoBotsChk,
    arenaDoctrinesChk: doctrinesChk,
    arenaMatchesList: listEl,
  };
  globalThis.document = { getElementById: id => byId[id] || null };
  globalThis.location = { protocol: 'http:', hostname: '127.0.0.1', port: '8090', host: '127.0.0.1:8090' };

  const createdPayloads = [];
  const entered = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.endsWith('/api/arena/health')) return { ok: true, json: async () => ({ ok: true }) };
    if (u.endsWith('/api/arena/games')) {
      return {
        ok: true,
        json: async () => ({
          games: [
            { id: 'red-alert', title: '红警', titleEn: 'Red Alert' },
            { id: 'star-rift', title: '星渊', titleEn: 'Star Rift' },
            { id: 'dune-rts', title: '沙丘', titleEn: 'Dune' },
          ],
        }),
      };
    }
    if (u.endsWith('/api/arena/matches') && (!opts || !opts.method || opts.method === 'GET')) {
      return {
        ok: true,
        json: async () => ({
          matches: [{
            id: 'DN42',
            gameId: 'dune-rts',
            map: 'arrakis_basin',
            modeKey: 'spice_skirmish',
            status: 'running',
            speed: 1,
            timeSec: 12,
            seats: [],
            urls: { spectateUrl: 'http://127.0.0.1:8090/examples/dune-rts/index.html?arena=DN42&seat=spectator&game=dune-rts' },
          }],
        }),
      };
    }
    if (u.endsWith('/api/arena/matches') && opts?.method === 'POST') {
      const body = JSON.parse(opts.body);
      createdPayloads.push(body);
      return {
        ok: true,
        json: async () => ({
          id: body.gameId === 'star-rift' ? 'SR01' : 'RA01',
          gameId: body.gameId,
          seats: [{ side: 'player', controller: 'agent' }, { side: 'enemy', controller: 'agent' }],
        }),
      };
    }
    return { ok: true, json: async () => ({}) };
  };

  try {
    const lobby = setupArenaLobby({ onEnterMatch: info => entered.push(info) });
    await lobby.refreshMatches();
    assert.ok(
      listEl.innerHTML.includes('examples/dune-rts/index.html?arena=DN42&amp;seat=spectator&amp;game=dune-rts'),
      'External Dune match card must link to authoritative spectateUrl with ?arena=DN42',
    );

    // 1) Creating a Star Rift match with DemoBots enabled auto-launches 3D view!
    gameSel.value = 'star-rift';
    await presetBtn.onclick();
    assert.equal(createdPayloads[0].gameId, 'star-rift');
    assert.equal(createdPayloads[0].modeKey, 'rift');
    assert.equal(entered.length, 1, 'Star Rift DemoBot match should auto-enter 3D spectator/play');
    assert.equal(entered[0].matchId, 'SR01');

    // 2) Clicking curated Red Alert showdown while gameSel='dune-rts' resets gameSel='red-alert'
    gameSel.value = 'dune-rts';
    await showdownBtn.onclick();
    assert.equal(gameSel.value, 'red-alert');
    assert.equal(createdPayloads[1].gameId, 'red-alert');
    assert.equal(createdPayloads[1].preset, 'ffa_4p');
  } finally {
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
    globalThis.location = prevLoc;
  }
});
