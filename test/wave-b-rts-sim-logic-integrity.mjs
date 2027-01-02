import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, GAME_MODES, T, TICK_RATE, UNITS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { executeAgentActions, observeWorldForSide } from '../src/sim/agentProtocol.js';
import { applySubFactionDoctrine, castDoctrineProtocol } from '../src/sim/doctrines.js';
import { enterGarrison, evacuateGarrison } from '../src/sim/garrison.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { pickTacticalChoice, maybeTriggerLastStand } from '../src/sim/rewards.js';
import { spawnDropZoneObjective, tickObjectives } from '../src/sim/battleObjectives.js';
import { findNearestDeployFootprint, repairBridge } from '../src/sim/terrainOps.js';
import { findNearestOre } from '../src/sim/economy.js';
import { adaptUnitForFaction } from '../src/sim/viewerMemory.js';
import { pickRiftModule } from '../src/sim/rift.js';

function duelSeats(extra = {}) {
  return [
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 1, ...(extra.p || {}) },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 2, ...(extra.e || {}) },
  ];
}

test('WB-1: Agent Protocol Allowlist Blocks SERVER_ONLY_CMDS & Rift Module Requires Pending Offer', () => {
  const m = createMatch({ seed: 7101, map: 'standard', mode: GAME_MODES.classic, seats: duelSeats(), allowMultiHuman: true });
  const w = m.world;
  const creds0 = w.credits.player;

  const res = executeAgentActions(w, 'player', [
    { type: 'audienceMutator', mutatorId: 'bounty_fever' },
    { type: 'audienceDrop', unitType: 'prism' },
    { type: 'audienceSupport', side: 'player' },
    { type: 'suddenDeath' },
    { type: 'onboardBonus' },
    { type: 'pickModule', id: 'doubleBlink' },
  ]);
  assert.equal(res.appliedCount, 0, 'Every server-only / non-agent command is rejected by allowlist');
  assert.equal(res.results.filter(r => !r.ok).length, 6);
  assert.equal(w.credits.player, creds0, 'Credits untouched by blocked audienceMutator/onboardBonus');
  assert.equal(!!w.noFog, false, 'suddenDeath cannot lift fog via Agent API');
  assert.equal(w.issueCommand('player', { type: 'onboardBonus' }), false, 'onboardBonus disabled in multiHuman');

  // Multi-human / Arena Rift requires pendingModule offer for human/agent seats
  const rm = createMatch({
    seed: 7102,
    map: 'standard',
    mode: GAME_MODES.rift,
    seats: duelSeats(),
    allowMultiHuman: true,
  });
  assert.equal(pickRiftModule(rm.world, 'player', 'doubleBlink'), false, 'Cannot pick Rift module without pending offer');
});

test('WB-2: scorched_nuke Thermobaric Uses Per-Side Vision Grid (100% Lockstep Parity Across Clients)', () => {
  const seats = duelSeats({ p: { doctrine: 'prism_div' }, e: { doctrine: 'scorched_nuke' } });
  const mA = createMatch({ seed: 7201, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'player' });
  const mB = createMatch({ seed: 7201, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'enemy' });

  // Place a small visible enemy unit near enemy's scout, while player's big base stays deep in enemy's fog
  for (const m of [mA, mB]) {
    const w = m.world;
    const eYard = w.buildingsOf('enemy')[0];
    w.addUnit('player', 'rifle', eYard.x + 4, eYard.y);
    w.doctrineCd.enemy = 0;
    w.updateFog();
  }

  // Cast thermobaric WITHOUT coordinates on both peers
  const rA = castDoctrineProtocol(mA.world, 'enemy');
  const rB = castDoctrineProtocol(mB.world, 'enemy');
  assert.equal(!!rA, true);
  assert.equal(!!rB, true);
  for (let i = 0; i < 30; i++) { mA.tick(); mB.tick(); }
  assert.equal(computeWorldHash(mA.world), computeWorldHash(mB.world), 'Both lockstep peers compute identical thermobaric target & world hash');
});

test('WB-3: Garrisoned Infantry Prevent False Defeat & Resign Clears bgrid Without Killing Neutral Landmarks', () => {
  // 1) 1v1: last surviving units garrisoned inside neutral bunker_civ must NOT trigger defeat!
  const m1 = createMatch({ seed: 7301, map: 'urban', mode: GAME_MODES.classic, seats: duelSeats(), allowMultiHuman: true });
  const w1 = m1.world;
  const bunker = [...w1.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ')
    || w1.addBuilding('neutral', 'bunker_civ', 46, 46);
  const soldier = w1.addUnit('player', 'rifle', bunker.x + 1, bunker.y);
  assert.equal(enterGarrison(w1, soldier, bunker), true);
  for (const e of [...w1.entities.values()]) {
    if (!e.dead && e.side === 'player' && e.id !== bunker.id) w1.killEntity(e);
  }
  w1.checkWinner();
  assert.equal(w1.winner, null, 'Player with live garrisoned infantry inside bunker_civ is still alive');
  assert.equal(w1.eliminated.has('player'), false);

  // 2) 4P FFA: Resigning clears bgrid (no ghost walls) and reverts neutral landmarks to neutral (not dead!)
  const ffaSeats = [
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 1 },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 2 },
    { role: 'human', difficulty: 'normal', faction: 'player', team: 3, color: 'green', spawn: 3 },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 4, color: 'gold', spawn: 4 },
  ];
  const m2 = createMatch({ seed: 7302, map: 'standard', mode: GAME_MODES.classic, seats: ffaSeats, allowMultiHuman: true });
  const w2 = m2.world;
  const pYard = w2.buildingsOf('player')[0];
  const pYardTile = w2.idx(pYard.tx, pYard.ty);
  const derrick = [...w2.entities.values()].find(e => e.kind === 'building' && e.type === 'derrick')
    || w2.addBuilding('neutral', 'derrick', 48, 48);
  derrick.side = 'player';
  const b2 = w2.addBuilding('neutral', 'bunker_civ', 42, 42);
  const r2 = w2.addUnit('player', 'rifle', b2.x + 1, b2.y);
  enterGarrison(w2, r2, b2);

  assert.equal(w2.issueCommand('player', { type: 'resign' }), true);
  assert.equal(w2.bgrid[pYardTile], -1, 'Resigned Yard footprint cleared from bgrid (no invisible wall)');
  assert.equal(!derrick.dead, true, 'Captured neutral Oil Derrick survives resign');
  assert.equal(derrick.side, 'neutral', 'Captured neutral Oil Derrick reverts to neutral');
  assert.equal(b2.garrison.length, 0, 'Resigned player garrison cleared so eliminated zombies cannot revive');
  assert.equal(evacuateGarrison(w2, b2), false);
});

test('WB-4: Save/Load Preserves Swapped humanSide + Active Objectives/LastStand & Replay Preserves Multi-Seat Doctrines', () => {
  // 1) Replay preserves per-seat doctrines in allowMultiHuman mode (zero tick-0 desync)
  const seats = duelSeats({ p: { doctrine: 'prism_div' }, e: { doctrine: 'iron_tide' } });
  const mLive = createMatch({ seed: 7401, map: 'river', mode: GAME_MODES.blitz, seats, allowMultiHuman: true });
  const rec = attachReplayRecorder(mLive, { seed: 7401, map: 'river', modeKey: 'blitz', allowMultiHuman: true });
  for (let i = 0; i < 60; i++) mLive.tick();
  rec.stop();
  const replay = rec.finalize();
  assert.equal(replay.config.seats[0].doctrine, 'prism_div');
  assert.equal(replay.config.seats[1].doctrine, 'iron_tide');

  const rp = createReplayPlayer(replay);
  rp.seekToTick(60);
  assert.equal(computeWorldHash(rp.world), computeWorldHash(mLive.world), 'Multi-seat doctrine replay matches live world bit-for-bit');

  // 2) Save/Load after takeCommand('enemy') preserves humanSide='enemy' (zero faction swap) + activeObjective + lastStandUsed
  const took = rp.takeCommand('enemy');
  const tookMatch = took.match;
  assert.equal(tookMatch.world.humanSide, 'enemy');
  spawnDropZoneObjective(tookMatch.world, 'credits');
  tookMatch.world.lastStandUsed = new Set(['enemy']);
  const snap = serializeMatch(tookMatch, { label: 'TakeCommandEnemy' });
  const loadedWrap = deserializeMatch(snap);
  assert.ok(loadedWrap?.match);
  const loaded = loadedWrap.match;
  assert.equal(loaded.world.humanSide, 'enemy', 'Deserialized humanSide stays enemy without inverting seat metadata');
  assert.equal(loaded.world.seats[0].side, 'player');
  assert.equal(loaded.world.seats[1].side, 'enemy');
  assert.equal(loaded.world.seats[1].faction, 'enemy');
  assert.ok(loaded.world.activeObjective, 'activeObjective restored across save/load');
  assert.equal(loaded.world.lastStandUsed.has('enemy'), true, 'lastStandUsed restored across save/load');
  const eYard = loaded.world.buildingsOf('enemy')[0];
  eYard.hp = eYard.maxHp * 0.2;
  const attacker = loaded.world.unitsOf('player')[0];
  assert.equal(maybeTriggerLastStand(loaded.world, eYard, attacker), false, 'Last-Stand cannot re-trigger after save/load');
});

test('WB-5: frontlineAnchor Drops Reinforcements at Forward Army (Not Base) & Campaign Guardian Shield Fixes', () => {
  const m = createMatch({ seed: 7501, map: 'plains', mode: GAME_MODES.classic, seats: duelSeats(), allowMultiHuman: true });
  const w = m.world;
  assert.ok(w.opponents('player').length > 0, 'world.opponents(side) without kind returns opposing entities');

  // Place forward spearhead tank right near enemy base (far from player's Yard)
  const pYard = w.buildingsOf('player')[0];
  const eYard = w.buildingsOf('enemy')[0];
  const spear = w.addUnit('player', 'cheetah', eYard.x - 10, eYard.y - 10);
  w.rewardsBySide.player.pendingChoice = {
    title: 'Frontline Drop',
    options: [{ id: 'drop_prism', name: 'Drop Prism', desc: 'Test' }],
  };
  const beforeIds = new Set(w.unitsOf('player').map(u => u.id));
  assert.equal(pickTacticalChoice(w, 'player', 'drop_prism'), true);
  const dropped = w.unitsOf('player').filter(u => !beforeIds.has(u.id));
  assert.equal(dropped.length, 2);
  const distToSpear = Math.hypot(dropped[0].x - spear.x, dropped[0].y - spear.y);
  const distToYard = Math.hypot(dropped[0].x - pYard.x, dropped[0].y - pYard.y);
  assert.ok(distToSpear < 12 && distToSpear < distToYard, 'Frontline drop lands near forward spearhead, not home Yard');

  // Urban Purge bunker heal via BUILDINGS[b.type].garrisonCap + Bridge Hold finite FX y
  w.campaignState = { missionId: 'urban_purge' };
  const bnk = w.addBuilding('player', 'bunker_civ', 35, 35);
  bnk.hp = 100;
  w.rewardsBySide.player.pendingChoice = { options: [{ id: 'guardian_shield', name: 'Shield' }] };
  assert.equal(pickTacticalChoice(w, 'player', 'guardian_shield'), true);
  assert.equal(bnk.hp, bnk.maxHp, 'urban_purge guardian_shield heals garrisonable bunkers');

  w.campaignState = { missionId: 'bridge_hold' };
  w.bridges = [{ id: 0, x: 48, width: 4, yStart: 44, yEnd: 51, hp: 500, maxHp: 1000, broken: false }];
  w.fx.length = 0;
  w.rewardsBySide.player.pendingChoice = { options: [{ id: 'guardian_shield', name: 'Shield' }] };
  assert.equal(pickTacticalChoice(w, 'player', 'guardian_shield'), true);
  assert.ok(w.fx.every(f => Number.isFinite(f.x) && Number.isFinite(f.y)), 'bridge_hold FX coordinates are finite (no NaN br.y)');
});

test('WB-6: 2v2 Allies Cooperate on Drop Zone, MCV Refuses Ore Footprint & Survival Protects Last Building', () => {
  // 1) 2v2 Drop-Zone cooperative capture (no friendly de-capture!)
  const coopSeats = [
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 1 },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 2 },
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'green', spawn: 3 },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'gold', spawn: 4 },
  ];
  const m = createMatch({ seed: 7601, map: 'plains', mode: GAME_MODES.classic, seats: coopSeats, allowMultiHuman: true });
  const w = m.world;
  const obj = spawnDropZoneObjective(w, 'credits');
  const u1 = w.addUnit('player', 'cheetah', obj.x, obj.y);
  for (let i = 0; i < 60; i++) tickObjectives(w);
  assert.equal(obj.progress, 60);
  // Teammate seat3 enters while player steps out -> progress MUST continue rising from 60 -> 120!
  u1.x = 5; u1.y = 5;
  w.addUnit('seat3', 'cheetah', obj.x, obj.y);
  for (let i = 0; i < 60; i++) tickObjectives(w);
  assert.equal(obj.progress, 120, '2v2 teammate continues team capture progress without resetting at -2/tick');

  // 2) MCV deploy footprint rejects ore patches & findNearestOre skips blocked tiles
  const tx = 40, ty = 40;
  for (let dy = -2; dy <= 5; dy++) {
    for (let dx = -2; dx <= 5; dx++) {
      const idx = w.idx(tx + dx, ty + dy);
      w.tiles[idx] = T.ORE;
      w.ore[idx] = 400;
      w.bgrid[idx] = -1;
    }
  }
  assert.equal(findNearestDeployFootprint(w, tx, ty, 3, 3, 1), null, 'MCV cannot deploy directly on top of ore patch');
  // Block one ore tile in bgrid -> findNearestOre must skip it
  const oreIdx = w.idx(tx, ty);
  w.bgrid[oreIdx] = 9999;
  const pickedOre = findNearestOre(w, tx + 0.5, ty + 0.5);
  assert.ok(!pickedOre || !(pickedOre.x === tx && pickedOre.y === ty), 'findNearestOre skips blocked bgrid ore tiles');

  // 3) Survival mode blocks repacking the last building into an MCV
  const sm = createMatch({
    seed: 7602,
    map: 'standard',
    mode: GAME_MODES.survival,
    seats: [
      { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 1 },
      { role: 'ai', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 2 },
    ],
  });
  const sw = sm.world;
  const syard = sw.buildingsOf('player').find(b => b.type === 'yard');
  for (const b of sw.buildingsOf('player')) if (b.id !== syard.id) sw.killEntity(b);
  sw.issueCommand('player', { type: 'deploy', ids: [syard.id] });
  assert.equal(sw.buildingsOf('player').length, 1, 'Survival mode prevents repacking the last building into an MCV');
});

test('WB-7: Refinery Anti-Arbitrage, Faction Drop Pools, Overdrive Crate Visibility, Sieged Telemetry & Consumed Engineer Dead Flag', () => {
  const m = createMatch({ seed: 7701, map: 'plains', mode: GAME_MODES.classic, seats: duelSeats(), allowMultiHuman: true });
  const w = m.world;
  w.tickCount = 600;
  w.credits.player = 5000;
  const engBefore = w.unitsOf('player').filter(u => u.type === 'engineer').length;
  // Build & immediately sell a brand new Refinery
  const pYard = w.buildingsOf('player')[0];
  w.sides.player.placing = 'refinery';
  assert.equal(w.cmdPlaceNearBase('player'), true);
  const newRef = w.buildingsOf('player').find(b => b.type === 'refinery' && b._placedAtTick === 600);
  assert.ok(newRef);
  const creditsAfterPlace = w.credits.player;
  assert.equal(w.cmdSell('player', newRef.id), true);
  assert.equal(w.credits.player - creditsAfterPlace, 450, 'Refinery sell refunds net structure value ($450), excluding granted $900 Harvester');
  assert.equal(w.unitsOf('player').filter(u => u.type === 'engineer').length, engBefore, 'Rapid Refinery build-sell (<20s) does not print free Engineers');

  // Faction drop pools match unitCatalog (carrier=Soviet, gunship/ghost=Allied)
  assert.equal(adaptUnitForFaction('carrier', 'enemy'), 'carrier');
  assert.equal(adaptUnitForFaction('carrier', 'player'), 'gunship');
  assert.equal(adaptUnitForFaction('ghost', 'player'), 'ghost');
  assert.equal(adaptUnitForFaction('cheetah', 'enemy'), 'tyrant');

  // 7:00 Overdrive crate has drop: 0 and is visible to Agents
  w.triggerOverdrivePhase();
  const obs = observeWorldForSide(w, 'player', { fullVision: true });
  assert.ok(obs.crates.length >= 1, 'Overdrive $1,200 crate is visible to observeWorldForSide & AI');

  // Artillery e.sieged exposes deployed: true in Agent observation
  const mlrs = w.addUnit('enemy', 'mlrs', 60, 60);
  mlrs.sieged = true;
  const obsE = observeWorldForSide(w, 'enemy', { fullVision: true });
  const obsMlrs = obsE.myUnits.find(u => u.id === mlrs.id);
  assert.equal(obsMlrs?.deployed, true, 'Sieged artillery reports deployed: true to Agents');

  // Consumed engineer sets dead = true immediately upon bridge repair
  const br = { id: 0, x: 48, width: 4, yStart: 44, yEnd: 51, hp: 200, maxHp: 1000, broken: true, destructible: true };
  w.bridges = [br];
  const eng = w.addUnit('player', 'engineer', 48, 44);
  assert.equal(repairBridge(w, br, 'player', eng), true);
  assert.equal(eng.dead, true, 'Consumed engineer marked dead=true immediately so spatial index skips it same tick');
});
