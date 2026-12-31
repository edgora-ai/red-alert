import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE, UNITS, RIFT } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { isStealthDetectedBySide } from '../src/sim/visibility.js';
import { findPrismSupporters } from '../src/sim/teamplay.js';
import { applySubFactionDoctrine, castDoctrineProtocol } from '../src/sim/doctrines.js';
import { updateTurretOvercharge } from '../src/sim/tricks.js';
import { collapseBridge } from '../src/sim/terrainOps.js';
import { enterGarrison, evacuateGarrison } from '../src/sim/garrison.js';
import { getAgentCatalog, observeWorldForSide } from '../src/sim/agentProtocol.js';
import { createArenaManager, decideDemoBotActions } from '../server/arena/arenaManager.mjs';
import { classifyStrategicRole } from '../src/render/strategicIcons.js';
import { applyDailyChallengeToWorld } from '../src/sim/daily.js';
import { buildSurvivalWaveRoster } from '../src/sim/survival.js';

test('P1-B.1: Anti-stealth team detection (Radar/Hunter/Tesla/Prism), Prism link cooldown, prism_overdrive & overcharge preservation', () => {
  const { world: w } = createMatch({ seed: 7301, map: 'plains', mode: GAME_MODES.classic });
  const mirage = w.addUnit('player', 'mirage', 50, 50);
  mirage.cloak = 0;
  // Without enemy detectors nearby, mirage is undetected
  assert.equal(isStealthDetectedBySide(w, mirage, 'enemy'), false);
  // Enemy Tesla Coil within 6.5 tiles detects stealthed mirage -> entire Red team can target it!
  w.addBuilding('enemy', 'tesla', 54, 50);
  assert.equal(isStealthDetectedBySide(w, mirage, 'enemy'), true, 'Tesla Coil detects stealth within 6.5 tiles');
  const redTank = w.addUnit('enemy', 'tyrant', 45, 50);
  redTank.scanCd = 0;
  for (let i = 0; i < 4; i++) w.tick();
  assert.equal(redTank.targetId, mirage.id, 'Backline Tyrant opens fire once Tesla Coil reveals stealthed Mirage');

  // findPrismSupporters skips cooling-down Prisms (cooldown > 10)
  const p1 = w.addUnit('player', 'prism', 30, 60);
  const p2 = w.addUnit('player', 'prism', 32, 60);
  p2.cooldown = 25;
  assert.equal(findPrismSupporters(w, p1).length, 0, 'Prism on cooldown > 10 cannot lend refraction link');
  p2.cooldown = 0;
  assert.equal(findPrismSupporters(w, p1).length, 1, 'Ready Prism lends refraction link');

  // prism_overdrive buffs railgun + mirage + sets overclock, and updateTurretOvercharge does not erase 8s duration
  applySubFactionDoctrine(w, 'player', 'prism_div');
  w.doctrineCd.player = 0;
  const rg = w.addBuilding('player', 'railgun', 22, 70);
  const vgd = w.addUnit('player', 'vanguard', rg.x + 1, rg.y);
  assert.equal(castDoctrineProtocol(w, 'player', rg.x, rg.y), true);
  assert.ok((rg.overcharged || 0) >= 200 && (rg.overclock || 0) >= 200, 'prism_overdrive buffs railgun overcharged & overclock');
  assert.ok((mirage.overclock || 0) >= 200, 'prism_overdrive buffs mirage tanks');
  w.tickCount = 6;
  updateTurretOvercharge(w);
  assert.ok(rg.overcharged >= 190, 'Hero overcharge aura does not truncate 8s protocol duration');
  assert.ok(vgd);
});

test('P1-B.2: Bridge collapse spares amphibious hovercraft, garrison preserves entity ID & shield, neutral Domination victory works', () => {
  const { world: rw } = createMatch({ seed: 7302, map: 'river', mode: GAME_MODES.classic });
  const br = rw.bridges[0];
  const hc = rw.addUnit('player', 'hovercraft', br.x, 48);
  const tank = rw.addUnit('player', 'cheetah', br.x + 0.2, 48);
  collapseBridge(rw, br);
  assert.equal(hc.dead, undefined, 'Amphibious Hovercraft survives bridge collapse');
  assert.equal(tank.dead, true, 'Tracked tank still drowns on bridge collapse');

  // Garrison preserves unit ID (control groups intact) and partial shield (no free full-shield exploit)
  const { world: uw } = createMatch({ seed: 7303, map: 'urban', mode: GAME_MODES.classic });
  const bkr = [...uw.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ')
    || uw.addBuilding('neutral', 'bunker_civ', 46, 46);
  const hero = uw.addUnit('player', 'vanguard', bkr.x + 1, bkr.y);
  const origId = hero.id;
  hero.shield = 25;
  assert.equal(enterGarrison(uw, hero, bkr), true);
  const out = evacuateGarrison(uw, 'player', bkr);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, origId, 'Evacuated unit preserves original entity ID');
  assert.equal(out[0].shield, 25, 'Evacuated unit preserves exact shield (no free full-shield exploit)');

  // Neutral mode grants starting Engineer + Landmark Domination 90s victory
  const nm = createMatch({ seed: 7304, map: 'standard', mode: GAME_MODES.neutral });
  const nw = nm.world;
  assert.ok(nw.unitsOf('player').some(u => u.type === 'engineer'), 'Neutral mode grants starting Engineer');
  for (const b of nw.entities.values()) {
    if (b.kind === 'building' && ['outpost', 'derrick', 'uplink', 'hospital'].includes(b.type)) b.side = 'player';
  }
  // Real 1Hz checkWinner() cadence (tickCount += 30 per second) must award victory after 90s (not 45m!)
  for (let sec = 0; sec <= 91 && !nw.winner; sec++) {
    nw.checkWinner();
    nw.tickCount += TICK_RATE;
  }
  assert.equal(nw.winner, 'player', 'Holding all neutral landmarks for 90s awards Landmark Domination victory');
  assert.equal(nw.winReason, '地标霸权');
});

test('P1-B.3: Agent Arena protocol truth (5 schema fixes), seat token enforcement, Demo Bot VIP isolation & Survival/Daily fixes', () => {
  const cat = getAgentCatalog();
  assert.ok(cat.powers.scan.cooldownSec > 0, 'Catalog power cooldownSec reads real cooldown (non-zero)');
  assert.equal(cat.units.engineer.engineer, true, 'Catalog engineer flag is true for Engineer');
  assert.ok(cat.actions.some(a => a.type === 'garrison') && cat.actions.some(a => a.type === 'doctrine'), 'Catalog lists live actions');

  const rm = createMatch({ seed: 7305, map: 'standard', mode: GAME_MODES.rift });
  const obsRift = observeWorldForSide(rm.world, 'player');
  assert.equal(obsRift.mode, 'rift', 'Observation reports real world.modeKey');
  assert.equal(obsRift.rift.goal, RIFT.goal, 'Rift goal is defined');
  assert.ok(obsRift.rift.shiftInSec > 0, 'Rift shiftInSec is real remaining seconds');

  // Seat token enforced when seat is claimed by external agent
  const mgr = createArenaManager();
  const room = mgr.createMatchRoom({ preset: 'agent_vs_agent', stepMode: true });
  const joined = mgr.joinSeat(room.id, { side: 'player', agentName: 'TokenTest' });
  assert.throws(() => mgr.submitActions(room.id, { side: 'player', actions: [] }), /token/i, 'Missing token rejected on claimed seat');
  const okRes = mgr.submitActions(room.id, { side: 'player', token: joined.token, actions: [] });
  assert.equal(okRes.side, 'player');

  // Demo Bot excludes retreating VIP from same-tick attackmove
  const fakeObs = {
    tick: 600, timeSec: 20, mapSize: { w: 96, h: 96 }, enemies: ['enemy'],
    economy: { credits: 3000, powerSupply: 100, powerDemand: 50, lowPower: false, harvesters: 2 },
    myBuildings: [{ id: 1, type: 'yard', x: 15, y: 80, hp: 2000, maxHp: 2000, queue: [] }],
    myUnits: [
      { id: 10, type: 'titan', x: 40, y: 50, hp: 200, maxHp: 1200, idle: false },
      { id: 11, type: 'cheetah', x: 42, y: 50, hp: 500, maxHp: 500, idle: true },
      { id: 12, type: 'cheetah', x: 43, y: 50, hp: 500, maxHp: 500, idle: true },
      { id: 13, type: 'cheetah', x: 44, y: 50, hp: 500, maxHp: 500, idle: true },
      { id: 14, type: 'cheetah', x: 45, y: 50, hp: 500, maxHp: 500, idle: true },
    ],
    myArmySummary: { totalCombat: 5, idleCombat: 4 },
    visibleEnemies: { units: [{ id: 99, type: 'tyrant', x: 20, y: 78 }], buildings: [] },
    capabilities: { buildableBuildings: [], buildableUnits: [], buildableUpgrades: [] },
    incomingStrikes: [], landmarks: [], crates: [], wrecks: [],
  };
  const { actions } = decideDemoBotActions(fakeObs, {});
  const retreatAct = actions.find(a => a.type === 'retreatRepair');
  const amAct = actions.find(a => a.type === 'attackmove');
  assert.ok(retreatAct && retreatAct.ids.includes(10), 'Wounded Titan retreats');
  assert.ok(amAct && Array.isArray(amAct.ids) && !amAct.ids.includes(10), 'Retreating VIP excluded from same-tick attackmove');

  // Survival Wave 7+ themed templates vary & Daily glass_cannon applies to newly built units
  const w7 = buildSurvivalWaveRoster(7).roster;  // 7 % 4 === 3 (stealth)
  const w9 = buildSurvivalWaveRoster(9).roster;  // 9 % 4 === 1 (artillery/mech)
  const w10 = buildSurvivalWaveRoster(10).roster; // 10 % 4 === 2 (air swarm)
  assert.ok(w7.includes('mirage') && w9.includes('mlrs') && w10.includes('ghost'), 'Waves 7/9/10 use distinct themed rosters');

  const dm = createMatch({ seed: 7306, map: 'standard', mode: GAME_MODES.survival });
  applyDailyChallengeToWorld(dm.world, { id: 'test', seed: 7306, map: 'standard', faction: 'player', mutators: [{ id: 'glass_cannon', name: 'Glass' }], mutatorIds: ['glass_cannon'] });
  const freshTank = dm.world.addUnit('player', 'cheetah', 30, 70);
  assert.equal(freshTank.maxHp, Math.round(UNITS.cheetah.hp * 0.8), 'glass_cannon 0.8x HP applies to newly trained units');

  // Strategic icon classifies gunship as air flagship & terrain.js loads *_rough.jpg
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'gunship', dead: false }), 'air');
  const iconSrc = fs.readFileSync(new URL('../src/render/strategicIcons.js', import.meta.url), 'utf8');
  assert.ok(iconSrc.includes('MAX_POOL = 320') && iconSrc.includes("'gunship'"), 'strategicIcons raises MAX_POOL to 320 and flags gunship as flagship air');
  const terrSrc = fs.readFileSync(new URL('../src/render/terrain.js', import.meta.url), 'utf8');
  assert.ok(terrSrc.includes('_rough.jpg') && terrSrc.includes('uRoughPack'), 'terrain.js loads & RGBA-packs all 4 PBR roughness maps');
});
