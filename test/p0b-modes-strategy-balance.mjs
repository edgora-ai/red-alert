import test from 'node:test';
import assert from 'node:assert/strict';
import { DAMAGE_MULT, GAME_MODES, UNITS, WEAPONS, resolveModeKey } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { fire } from '../src/sim/combat.js';
import { encodeReplayCode, decodeReplayCode, REPLAY_VERSION } from '../src/sim/replay.js';
import { SUB_FACTIONS } from '../src/sim/doctrines.js';
import { createArenaManager, decideDemoBotActions } from '../server/arena/arenaManager.mjs';

test('P0-B.1: True Blitz accelerates production, mining & objective/crate tempo for ALL seats + fast->blitz alias safety', () => {
  assert.equal(resolveModeKey('fast'), 'blitz');
  assert.equal(resolveModeKey('blitz'), 'blitz');
  assert.equal(resolveModeKey('unknown_mode'), 'classic');

  const classic = createMatch({ seed: 4001, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, true, 'normal', false) });
  const blitz = createMatch({ seed: 4001, map: 'standard', mode: GAME_MODES.blitz, seats: presetSeats(2, true, 'normal', false) });

  assert.equal(blitz.world.prodSpeedMul, 1.5, 'Blitz applies 1.5x prodSpeedMul');
  assert.equal(blitz.world.upgrades.player.mine, 1.35, 'Blitz applies 1.35x mining to player');
  assert.equal(blitz.world.upgrades.enemy.mine, 1.35, 'Blitz applies 1.35x mining symmetrically to enemy/PvP seat');
  assert.ok(blitz.world.nextCrateAt < classic.world.nextCrateAt, 'Blitz spawns crates earlier');
  assert.ok(blitz.world.nextObjectiveAt < classic.world.nextObjectiveAt, 'Blitz spawns Drop Zones earlier');

  // Verify actual production progress advances ~1.5x faster in Blitz
  classic.world.issueCommand('player', { type: 'produce', item: 'power' });
  blitz.world.issueCommand('player', { type: 'produce', item: 'power' });
  for (let i = 0; i < 40; i++) {
    classic.world.tick();
    blitz.world.tick();
  }
  const cYard = classic.world.buildingsOf('player').find(b => b.type === 'yard');
  const bYard = blitz.world.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(bYard.progress > cYard.progress * 1.4, `Blitz progress (${bYard.progress}) must significantly outpace Classic (${cYard.progress})`);

  // Legacy LAN/Arena replay with modeKey='fast' cleanly decodes as 'blitz' instead of returning null
  const legacyReplay = {
    v: REPLAY_VERSION,
    id: 'rp_fast_test',
    recordedAt: 1,
    endTick: 100,
    config: { seed: 4001, map: 'standard', modeKey: 'fast', fund: 5000 },
    commands: [],
    meta: { label: 'Legacy Fast', modeKey: 'fast', map: 'standard', clock: '00:03' },
  };
  const decoded = decodeReplayCode(encodeReplayCode(legacyReplay));
  assert.ok(decoded, 'Legacy modeKey=fast replay must decode cleanly');
  assert.equal(decoded.config.modeKey, 'blitz', 'Legacy modeKey=fast normalizes to blitz');

  // Arena room creation normalizes modeKey='fast' -> 'blitz'
  const arena = createArenaManager();
  const room = arena.createMatchRoom({ preset: 'agent_vs_agent', modeKey: 'fast', autoStart: false });
  assert.equal(room.config.modeKey, 'blitz', 'Arena modeKey=fast resolves to real blitz mode');
  assert.equal(room.match.world.prodSpeedMul, 1.5, 'Arena blitz room gets 1.5x production speed');
});

test('P0-B.2: Standoff grants generous funds + fortified perimeter turrets + flagship; Apex closes Blue/Red roster gap', () => {
  const st = createMatch({ seed: 4002, map: 'standard', mode: GAME_MODES.standoff, fund: 5000 });
  assert.equal(st.world.credits.player, 7500, 'Standoff adds +$2,500 bonus funds to player');
  assert.equal(st.world.credits.enemy, 7500, 'Standoff adds +$2,500 bonus funds to enemy');
  assert.ok(st.world.buildingsOf('player').some(b => b.type === 'prism_tower'), 'Standoff fortifies Blue with Prism Tower');
  assert.ok(st.world.buildingsOf('enemy').some(b => b.type === 'tesla'), 'Standoff fortifies Red with Tesla Coil');
  assert.ok(st.world.buildingsOf('player').some(b => b.type === 'sam'), 'Standoff fortifies perimeter with SAM');
  assert.ok(st.world.unitsOf('player').some(u => u.type === 'titan'), 'Standoff spawns Blue Titan');
  assert.ok(st.world.unitsOf('enemy').some(u => u.type === 'apoc'), 'Standoff spawns Red Apocalypse');

  const apex = createMatch({ seed: 4003, map: 'plains', mode: GAME_MODES.apex, seats: presetSeats(2, true, 'normal', false), allowMultiHuman: true });
  const blueVal = apex.world.unitsOf('player').filter(u => !UNITS[u.type]?.harvester).reduce((s, u) => s + (UNITS[u.type]?.cost || 0), 0);
  const redVal = apex.world.unitsOf('enemy').filter(u => !UNITS[u.type]?.harvester).reduce((s, u) => s + (UNITS[u.type]?.cost || 0), 0);
  assert.ok(Math.abs(blueVal - redVal) <= 1000, `Apex PvP/Arena starting value parity (Blue=$${blueVal} vs Red=$${redVal})`);
});

test('P0-B.3: Core 5 Strategy & Balance Fixes (missile RPS, Prism link cooldown, Titan side-lock, Apoc shred, Reaper tune, Ace Aura projectiles, Easy AI)', () => {
  // 1) Missile anti-infantry penalty restored
  assert.ok(DAMAGE_MULT.missile.light <= 0.6, `missile vs light must pay RPS tax (got ${DAMAGE_MULT.missile.light})`);

  // 2) Prism Tank linking consumes supporter cooldown (no free full-rate deathball)
  const { world: w } = createMatch({ seed: 4004, map: 'plains', mode: GAME_MODES.classic });
  const pLead = w.addUnit('player', 'prism', 45, 45);
  const pSup = w.addUnit('player', 'prism', 43, 45);
  const target = w.addUnit('enemy', 'apoc', 50, 45);
  pSup.cooldown = 0;
  fire(w, pLead, WEAPONS.prismW, target);
  assert.ok(pSup.cooldown >= 18, `supporting Prism Tank must consume cooldown on link (got ${pSup.cooldown})`);

  // 3) Red cannot produce Allied flagship Titan
  assert.equal(UNITS.titan.side, 'player', 'Titan is strictly Allied exclusive');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'factory', eYard.tx - 5, eYard.ty);
  w.addBuilding('enemy', 'radar', eYard.tx - 5, eYard.ty + 4);
  w.addBuilding('enemy', 'npower', eYard.tx, eYard.ty + 5);
  w.credits.enemy = 20000;
  assert.equal(w.issueCommand('enemy', { type: 'produce', item: 'titan' }), false, 'Red cannot queue Allied Titan');

  // 4) Apocalypse heavy DPS buffed & triggers Armor Shred
  const apoc = w.addUnit('enemy', 'apoc', 30, 30);
  const blueTitan = w.addUnit('player', 'titan', 34, 30);
  blueTitan.shield = 0;
  fire(w, apoc, WEAPONS.apocW, blueTitan);
  for (let i = 0; i < 30; i++) w.tick();
  assert.ok((blueTitan.shred || 0) >= 1, `Apocalypse salvo must apply Armor Shred to heavy armor (got ${blueTitan.shred})`);

  // 5) Reaper balanced while preserving twin-salvo stand-off identity
  assert.equal(WEAPONS.reaperW.dmg, 62);
  assert.equal(WEAPONS.reaperW.cooldown, 66);
  assert.equal(UNITS.reaper.cost, 2100);

  // 6) Lv3 Ace Aura (+10% DMG) applies to projectile weapons
  const solo = w.addUnit('player', 'cheetah', 18, 70);
  const foeA = w.addUnit('enemy', 'tyrant', 22, 70);
  const boosted = w.addUnit('player', 'cheetah', 68, 70);
  const ace = w.addUnit('player', 'cheetah', 67, 70);
  w.addXp(ace, 700);
  const foeB = w.addUnit('enemy', 'tyrant', 72, 70);
  w.tick(); // refresh spatial officer index
  w.projectiles.length = 0;
  fire(w, solo, WEAPONS.cannon, foeA);
  const soloMul = w.projectiles[0].dmgMul;

  w.projectiles.length = 0;
  fire(w, boosted, WEAPONS.cannon, foeB);
  const aceMul = w.projectiles[0].dmgMul;
  assert.ok(aceMul > soloMul * 1.09, `Lv3 Ace Aura must boost projectile dmgMul (${aceMul} vs ${soloMul})`);

  // 7) Easy AI stores string diffKey='easy' so Easy AI never triggers sub-faction protocols
  const easyMatch = createMatch({ seed: 4005, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'easy', false), doctrine: 'prism_div' });
  assert.equal(easyMatch.commanders[0].diffKey, 'easy');
  assert.ok(SUB_FACTIONS.iron_tide.bonusCredits >= 300 && SUB_FACTIONS.scorched_nuke.bonusUnits.length >= 3, 'Red doctrines lifted to parity');
});

test('P0-B.4: Agent Arena Demo Bot researches upgrades/superweapons, never queues Allied gunship for Red, builds AA & casts Iron Curtain', () => {
  const obs = {
    tick: 6000,
    timeSec: 200,
    faction: 'enemy',
    mapSize: { w: 96, h: 96 },
    base: { x: 80, y: 16 },
    economy: { credits: 4500, lowPower: false, powerSupply: 180, powerDemand: 100, harvesters: 3 },
    myBuildings: [
      { id: 1, type: 'yard', hp: 1500, maxHp: 1500, queue: [] },
      { id: 2, type: 'refinery', hp: 900, maxHp: 900, queue: [] },
      { id: 3, type: 'refinery', hp: 900, maxHp: 900, queue: [] },
      { id: 4, type: 'barracks', hp: 700, maxHp: 700, queue: [] },
      { id: 5, type: 'factory', hp: 1000, maxHp: 1000, queue: [] },
      { id: 6, type: 'factory', hp: 1000, maxHp: 1000, queue: [] },
      { id: 7, type: 'radar', hp: 700, maxHp: 700, queue: [] },
      { id: 8, type: 'npower', hp: 900, maxHp: 900, queue: [] },
      { id: 9, type: 'tesla', hp: 500, maxHp: 500, queue: [] },
      { id: 10, type: 'tesla', hp: 500, maxHp: 500, queue: [] },
    ],
    myUnits: [
      { id: 20, type: 'tyrant', hp: 400, maxHp: 620, x: 50, y: 45, harvester: false, fly: false, idle: false },
    ],
    myArmySummary: { totalCombat: 1, idleCombat: 0 },
    visibleEnemies: {
      units: [{ id: 90, type: 'reaper', x: 55, y: 45, hp: 420, maxHp: 420 }],
      buildings: [],
    },
    capabilities: {
      buildableBuildings: [{ id: 'sam' }, { id: 'tesla' }],
      buildableUnits: [{ id: 'hunter' }, { id: 'tyrant' }, { id: 'apoc' }],
      buildableUpgrades: [{ id: 'super' }, { id: 'ap' }],
      readyPowers: [{ id: 'ironcurtain', ready: true }],
    },
    rewards: {},
    landmarks: [],
    crates: [],
    wrecks: [],
  };
  const { actions } = decideDemoBotActions(obs, {});
  assert.ok(actions.some(a => a.type === 'produce' && a.item === 'super'), 'Demo Bot unlocks superweapon via buildableUpgrades');
  assert.ok(actions.some(a => a.type === 'produce' && a.item === 'sam'), 'Demo Bot builds SAM vs spotted enemy air');
  assert.ok(actions.some(a => a.type === 'produce' && a.item === 'hunter'), 'Demo Bot trains Hunter AA vs spotted enemy air');
  assert.ok(actions.some(a => a.type === 'power' && a.power === 'ironcurtain'), 'Soviet Demo Bot casts Iron Curtain on engaged frontline armor');
  assert.equal(actions.some(a => a.item === 'gunship'), false, 'Soviet Demo Bot never tries to queue Allied gunship');
});
