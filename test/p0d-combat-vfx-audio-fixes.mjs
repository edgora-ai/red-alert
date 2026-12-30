import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, T } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { classifyUnitVoice } from '../src/data/entityTraits.js';
import { layoutTopLeftHud } from '../src/ui/hudDockActions.js';
import { deployCarriedVeterans } from '../src/sim/campaignCarry.js';

test('P0-D.1: Mass move (>12 units) defers excess pathfinding instead of silently canceling orders', () => {
  const { world: w } = createMatch({ seed: 7101, map: 'river', mode: GAME_MODES.classic });
  const tanks = [];
  for (let i = 0; i < 20; i++) {
    const u = w.addUnit('player', 'cheetah', 14 + (i % 5) * 1.4, 72 + Math.floor(i / 5) * 1.4);
    if (u) tanks.push(u);
  }
  w.issueCommand('player', { type: 'move', ids: tanks.map(u => u.id), x: 74, y: 20 });
  for (let t = 0; t < 15; t++) w.tick();
  const activeMovers = tanks.filter(u => !u.dead && u.order?.type === 'move');
  assert.equal(activeMovers.length, tanks.length, 'All 20 tanks preserve move orders across deferred pathfinding ticks');
});

test('P0-D.2: Harvester respects repathCd cooldown when blocked & tolerates minor loading nudge', () => {
  const { world: w } = createMatch({ seed: 7102, map: 'standard', mode: GAME_MODES.classic });
  const harv = w.unitsOf('player').find(u => u.type === 'harvester');
  assert.ok(harv);
  // Nudge loading harvester slightly within 0.85 tile -> stays loading instead of aborting!
  harv.harvest = { state: 'loading', oreTx: 20, oreTy: 70, timer: 40 };
  w.ore[w.idx(20, 70)] = 2000;
  harv.x = 20.99;
  harv.y = 70.5;
  w.tick();
  assert.equal(harv.harvest.state, 'loading', 'Minor friendly nudge inside 0.85 tile does not abort mining');

  // Unreachable refinery does not thrash setPath 30x/sec
  const ref = w.buildingsOf('player').find(b => b.type === 'refinery');
  harv.load = 600;
  harv.harvest = { state: 'toRefinery', refId: ref.id, timer: 0, repathCd: 0 };
  harv.x = 50.5; harv.y = 50.5; harv.path = null;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx === 0 && dy === 0) continue;
    w.tiles[w.idx(50 + dx, 50 + dy)] = T.ROCK;
  }
  let pathOpsSum = 0;
  for (let t = 0; t < 20; t++) {
    w._pathOps = 0;
    w.tick();
    pathOpsSum += w._pathOps;
  }
  assert.ok(pathOpsSum <= 3, `Blocked harvester respects repath cooldown (pathOps over 20 ticks = ${pathOpsSum})`);
});

test('P0-D.3: Focus-fire filters non-AA units vs aircraft, clears path on dead target & stop cancels burst', () => {
  const { world: w } = createMatch({ seed: 7103, map: 'plains', mode: GAME_MODES.classic });
  const tank = w.addUnit('player', 'cheetah', 30, 50);
  const aa = w.addUnit('player', 'hunter', 32, 50);
  const kirov = w.addUnit('enemy', 'kirov', 60, 50);
  w.issueCommand('player', { type: 'attack', ids: [tank.id, aa.id], targetId: kirov.id });
  assert.equal(tank.order?.type, 'idle', 'Ground-only Cheetah ignores focus-fire on airborne Kirov');
  assert.equal(tank.path, null, 'Ground-only Cheetah does not suicide-march toward Kirov');
  assert.equal(aa.order?.type, 'attack', 'AA Hunter accepts focus-fire on Kirov');

  // Target dying en route clears stale path instead of continuing suicide march
  const foe = w.addUnit('enemy', 'tyrant', 55, 50);
  w.issueCommand('player', { type: 'attack', ids: [tank.id], targetId: foe.id });
  assert.ok(tank.path && tank.path.length > 0);
  w.killEntity(foe, null);
  w.tick();
  assert.equal(tank.order?.type, 'idle');
  assert.equal(tank.path, null, 'Clearing dead attack target also clears stale movement path');

  // cmdStop interrupts active burst salvo
  const mlrs = w.addUnit('player', 'mlrs', 35, 50);
  mlrs.burst = { targetId: kirov.id, left: 3, cd: 4 };
  w.issueCommand('player', { type: 'stop', ids: [mlrs.id] });
  assert.equal(mlrs.burst, null, 'Stop command cancels ongoing burst salvo');
});

test('P0-D.4: Sniping AI NPower does not deadlock army production & neutral bunker capture exploit is blocked', () => {
  const m = createMatch({ seed: 7104, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'hard', true) });
  const w = m.world;
  const ai = m.commanders.find(c => c.side === 'enemy');
  const yard = w.buildingsOf('enemy')[0];
  w.addBuilding('enemy', 'barracks', yard.tx - 4, yard.ty);
  w.addBuilding('enemy', 'factory', yard.tx - 4, yard.ty + 4);
  w.addBuilding('enemy', 'radar', yard.tx - 8, yard.ty);
  ai.bi = 99; // past BUILD_ORDER, npower destroyed
  w.credits.enemy = 1500;
  assert.equal(ai.nextBuilding(), 'npower', 'AI automatically rebuilds destroyed NPower after Radar');
  ai.produceArmy();
  const fac = w.buildingsOf('enemy').find(b => b.type === 'factory');
  assert.ok(fac.queue.length > 0, 'Missing NPower no longer freezes AI War Factory production');

  // Neutral bunker capture exploit blocked
  const nm = createMatch({ seed: 7105, map: 'urban', mode: GAME_MODES.neutral });
  const nw = nm.world;
  const bunker = [...nw.entities.values()].find(b => b.kind === 'building' && b.type === 'bunker_civ' && b.side === 'neutral')
    || nw.addBuilding('neutral', 'bunker_civ', 45, 45);
  const eng = nw.addUnit('player', 'engineer', bunker.x + 1, bunker.y);
  assert.equal(nw.issueCommand('player', { type: 'capture', ids: [eng.id], targetId: bunker.id }), false, 'Engineer cannot capture neutral civilian bunker');
});

test('P0-D.5: Own superLaunch carries side (no false Enemy alarm), Soviet voice bank fixed, carried vet silent & arenaHud shifts right alerts', () => {
  const { world: w } = createMatch({ seed: 7106, map: 'plains', mode: GAME_MODES.classic });
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  w.events.length = 0;
  assert.equal(w.issueCommand('player', { type: 'superstrike', x: 50, y: 50 }), true);
  const launchEv = w.events.find(e => e.type === 'superLaunch');
  assert.equal(launchEv?.side, 'player', 'superLaunch event includes launcher side');
  assert.equal(w.hostile(w.humanSide, launchEv.side), false, 'Own superLaunch is never treated as hostile');

  // Soviet units no longer speak Allied Prism lines
  assert.notEqual(classifyUnitVoice('tesla_trooper'), 'prism');
  assert.notEqual(classifyUnitVoice('terror_drone'), 'prism');

  // Carried veteran deployment uses silent addXp (zero tick-0 promote spam)
  w.events.length = 0;
  w.chronicle.length = 0;
  deployCarriedVeterans(w, {
    veterans: [{ type: 'cheetah', callsignZh: '老兵一号', callsignEn: 'Vet-1', xp: 700, kills: 12, missionsServed: 2 }],
  }, (world, side, type, x, y) => world.addUnit(side, type, x, y), '测试关', 'Test');
  assert.equal(w.events.some(e => e.type === 'promote'), false, 'Carried veteran spawn does not emit fake tick-0 promote event');

  // #arenaHud pushes right-rail alerts downward so they are never buried
  const mk = (w0, h0, top0 = 0) => ({
    hidden: false, offsetWidth: w0, offsetHeight: h0, clientWidth: w0, clientHeight: h0, offsetTop: top0,
    style: { top: top0 ? `${top0}px` : '' }, classList: { contains: () => false },
  });
  const nodes = {
    canvasWrap: mk(1022, 674),
    arenaHud: mk(330, 220, 12),
    alertStrip: mk(180, 32),
    hvFeed: mk(200, 56),
  };
  const tops = layoutTopLeftHud({ getElementById: id => nodes[id] || null });
  assert.ok(tops.alertStrip >= 242, `alertStrip (${tops.alertStrip}) sits strictly below #arenaHud (12 + 220)`);
});
