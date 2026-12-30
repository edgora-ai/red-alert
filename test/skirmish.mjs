import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_MODES, MAP_TYPES, RIFT, T, TICK_RATE, DIFFS, UNITS, WEAPONS } from '../src/config.js';
import { findPath } from '../src/sim/pathfind.js';
import { createMatch, matchMinutes } from '../src/sim/match.js';
import { PAINTS, SPAWNS, presetSeats, resolveSeats } from '../src/sim/roster.js';
import { createSkirmish, World } from '../src/sim/world.js';
import { applyDamage, splashDamage, updateCombat, updateProjectiles } from '../src/sim/combat.js';
import { updateRift } from '../src/sim/rift.js';
import { visibleToPlayer } from '../src/sim/visibility.js';
import { describeSeats, editSeat, setupLobby } from '../src/ui/lobby.js';
import { Scoreboard, scoreTeams, resultTable, computeMatchRank, debriefCrestSvg } from '../src/ui/scoreboard.js';
import { RiftScene } from '../src/render/riftScene.js';
import { Input } from '../src/input/input.js';
import { UI } from '../src/ui/ui.js';
import { buildUnitModel, SIDE_COLORS } from '../src/render/models.js';

function removeSide(world, side) {
  for (const entity of world.entities.values()) if (entity.side === side) world.killEntity(entity);
}

test('默认单挑保留原始地图、资金、首波规则和单个指挥官', () => {
  const { world, commanders } = createMatch({ seed: 42 });
  const original = createSkirmish(42);
  assert.deepEqual(world.tiles, original.tiles);
  assert.deepEqual(world.entities, original.entities);
  assert.equal(world.timeLimit, 0);
  assert.equal(world.spectating, false);
  assert.deepEqual(commanders.map(commander => commander.side), ['enemy']);
  assert.equal(commanders[0].waveCd, DIFFS.normal.waveCd0);
});

test('席位配置校验：席位数、唯一真人、队伍、颜色、出生点和难度', () => {
  for (const size of [1, 9]) assert.throws(() => resolveSeats(presetSeats(size)), /席位/);
  for (const [field, value, pattern] of [
    ['role', 'human', /真人/], ['team', 1, /队伍/], ['team', 9, /队/], ['color', 'player', /颜色/],
    ['difficulty', 'test', /难度/], ['faction', 'unknown', /阵营/], ['spawn', 9, /出生点/],
  ]) {
    const seats = presetSeats();
    seats[1][field] = value;
    assert.throws(() => resolveSeats(seats), pattern);
  }
  const seats = presetSeats(4, true);
  seats[2].spawn = seats[3].spawn = 1;
  assert.throws(() => resolveSeats(seats), /出生点/);
  seats[2].spawn = 0;
  assert.deepEqual(resolveSeats(seats).map(seat => seat.position), [2, 3, 4, 1]);
  assert.equal(matchMinutes(seats, '0'), 0);
  assert.equal(matchMinutes(seats, 'auto'), 20);
});

test('房间预设、人数、全电脑切换及取消不污染已确认配置', context => {
  const presets = ['2', '4', '6', '8', 'ffa'].map(preset => ({ dataset: { preset } }));
  const elements = { rosterDialog: { showModal() {}, close() {}, querySelectorAll: () => presets } };
  globalThis.document = { getElementById: key => elements[key] ??= {} };
  context.after(() => { delete globalThis.document; });
  let saves = 0;
  const lobby = setupLobby(() => saves++);
  elements.rosterBtn.onclick();
  presets[4].onclick();
  assert.match(elements.rosterStatus.textContent, /4 人混战/);
  presets[3].onclick();
  assert.match(elements.rosterStatus.textContent, /4v4/);
  elements.watchMatch.checked = true;
  elements.watchMatch.onchange();
  presets[4].onclick();
  elements.applyRoster.onclick();
  assert.equal(describeSeats(lobby.seats), '观战 · 8 人混战');
  assert.equal(createMatch(lobby).commanders.length, 8);
  elements.rosterBtn.onclick();
  elements.seatCount.value = '3'; elements.seatCount.onchange();
  elements.watchMatch.checked = false; elements.watchMatch.onchange();
  elements.seatCount.value = '5'; elements.seatCount.onchange();
  assert.match(elements.rosterStatus.textContent, /5 人混战 · 4 名电脑/);
  elements.cancelRoster.onclick();
  assert.equal(lobby.seats.length, 8);
  assert.equal(saves, 1);
});

test('非首席真人可选红军、互换涂装与出生点；阵营生产和 UI 不看队伍或颜色', () => {
  const seats = presetSeats(4, true);
  editSeat(seats, 1, 'role', 'human');
  editSeat(seats, 1, 'color', 'green');
  editSeat(seats, 0, 'spawn', '2');
  editSeat(seats, 1, 'spawn', '2');
  const { world, commanders } = createMatch({ seats });
  assert.equal(world.sides.player.slot, 2);
  assert.equal(world.paint('player'), 'green');
  assert.equal(world.sides.player.position, 2);
  assert.equal(world.sides.seat3.color, 'enemy');
  assert.equal(commanders.length, 3);
  assert.ok(commanders.every(commander => commander.side !== 'player'));
  assert.equal(world.buildingsOf('player')[0].tx, SPAWNS[1].tx);
  world.addBuilding('player', 'factory', 70, 11);
  assert.ok(world.canProduce('player', 'tyrant').ok);
  assert.equal(world.canProduce('player', 'cheetah').reason, '阵营限定');
  const tooltip = { classList: { remove() {} } };
  UI.prototype.showTip.call({ world, el: { tooltip }, moveTip() {} }, 'factory');
  assert.ok(tooltip.innerHTML.includes(UNITS.tyrant.name));
  assert.ok(!tooltip.innerHTML.includes(UNITS.cheetah.name));
  assert.ok(world.allied('player', world.seats[3].side));
});

test('所有地图和模式均支持八席，出生区互不覆盖，地面单位不在阻挡格', () => {
  for (const map of Object.keys(MAP_TYPES)) for (const mode of Object.values(GAME_MODES)) {
    const { world } = createMatch({ map, mode, seed: 2333, seats: presetSeats(8, true) });
    const occupied = new Set();
    for (const entity of world.entities.values()) {
      if (entity.kind === 'building') {
        for (let column = entity.tx; column < entity.tx + entity.w; column++) {
          for (let row = entity.ty; row < entity.ty + entity.h; row++) {
            assert.equal(world.buildingAt(column, row), entity);
            assert.equal(world.ore[world.idx(column, row)], 0);
          }
        }
      } else {
        assert.ok(!world.isBlocked(Math.floor(entity.x), Math.floor(entity.y)), `${map} ${mode.name} ${entity.side} ${entity.type}`);
        const point = world.idx(Math.floor(entity.x), Math.floor(entity.y));
        assert.ok(!occupied.has(point));
        occupied.add(point);
      }
    }
    for (const { side, faction } of world.seats) {
      const units = world.unitsOf(side);
      if (mode.survival) {
        if (side === 'player') {
          assert.ok(world.buildingsOf(side).length >= 5);
          assert.equal(units.filter(unit => unit.type === 'harvester').length, 1);
        } else {
          assert.equal(world.buildingsOf(side).length, 0);
          assert.equal(units.length, 0);
        }
        continue;
      }
      if (mode.apex || mode.fortifiedStart) assert.ok(world.buildingsOf(side).length >= 5);
      else if (mode.campaign) assert.ok(world.buildingsOf(side).length >= 3);
      else assert.equal(world.buildingsOf(side).length, 3);
      assert.equal(units.filter(unit => unit.type === 'harvester').length, 1);
      if (mode.eliteStart) assert.ok(units.some(unit => unit.type === (faction === 'player' ? 'titan' : 'apoc')));
      if (mode.rift) assert.ok(units.includes(world.rift.pilots[side].unit));
    }
  }
});

test('八个指挥官的难度、生产、采矿、科技、电力和冷却彼此独立，重开可复现', () => {
  const seats = presetSeats(8, true, 'easy', true);
  seats[2].difficulty = 'hard';
  seats[7].difficulty = 'normal';
  const run = () => {
    const match = createMatch({ map: 'river', seats, seed: 71, fund: 10000, graceMul: 1.6 });
    const { world, commanders } = match;
    assert.equal(commanders.length, 8);
    for (const commander of commanders) {
      const seat = world.sides[commander.side];
      assert.equal(commander.diff, DIFFS[seat.difficulty]);
      assert.equal(commander.waveCd, commander.diff.waveCd0 * 1.6);
      assert.equal(world.credits[seat.side], 10000);
    }
    world.superCd.seat8 = 1500;
    world.upgrades.seat4.owned.add('ap');
    for (let tick = 0; tick < 1200; tick++) match.tick();
    for (const side of world.sideIds) {
      assert.ok(world.stats[side].mined > 0, side);
      assert.ok(world.stats[side].spent > 0, side);
      assert.equal(world.power[side].supply, 200);
      assert.equal(world.upgrades[side].owned.has('ap'), side === 'seat4');
      assert.equal(world.superCd[side], side === 'seat8' ? 300 : 0);
    }
    return [world.entities, world.stats, world.credits];
  };
  assert.deepEqual(run(), run());
});

test('八席决策均匀错开且周期不变，纯观战不播放电脑的操作确认音', () => {
  const match = createMatch({ seats: presetSeats(8, false, 'normal', true) });
  const { world, commanders } = match;
  const first = new Map();
  for (let tick = 1; tick <= 44; tick++) {
    match.tick();
    for (const commander of commanders) {
      if (commander.decisionN && !first.has(commander)) first.set(commander, tick);
    }
  }
  assert.equal(new Set(first.values()).size, 8);
  assert.ok(commanders.every(commander => commander.decisionN === 2));
  world.issueCommand('player', { type: 'move', ids: [world.unitsOf('player')[1].id], x: 32, y: 32 });
  assert.ok(world.events.every(event => !['move', 'select', 'ready', 'place'].includes(event.type)));
});

test('多席进攻不为被包围的建筑遍历全图，不影响后续限额、绕行或直达寻路', () => {
  const world = new World(42, presetSeats(4));
  const unit = world.addUnit('enemy', 'rifle', 15.5, 20.5);
  const base = world.addBuilding('seat3', 'yard', 60, 19);
  for (let column = 59; column <= 63; column++) {
    for (let row = 18; row <= 22; row++) world.tiles[world.idx(column, row)] = T.ROCK;
  }
  let checks = 0;
  const blocked = world.isBlocked.bind(world);
  world.isBlocked = (...args) => { checks++; return blocked(...args); };
  world.issueCommand(unit.side, { type: 'attackmove', ids: [unit.id], x: base.x, y: base.y });
  const end = unit.path.at(-1);
  assert.ok(checks < world.tiles.length, `阻挡检查次数 ${checks}`);
  assert.ok(Math.hypot(end.x - base.x, end.y - base.y) <= WEAPONS[unit.weapon].range);
  assert.ok(!blocked(Math.floor(end.x), Math.floor(end.y)));
  const cross = budget => findPath(world, unit.x, unit.y, 85, 20, false, budget);
  assert.deepEqual(cross(0), []);
  assert.ok(cross(10).at(-1).x < base.x);
  const route = cross();
  assert.ok(route.some(point => point.y < 18 || point.y > 23));
  assert.deepEqual(route.at(-1), { x: 85.5, y: 20.5 });
  assert.deepEqual(cross(), route);
});

test('友军共享视野和侦察但不能替队友下令，不能选队友为攻击或占领目标', () => {
  const world = new World(1, presetSeats(4, true));
  const ally = world.addUnit('seat3', 'rifle', 32, 25);
  const attacker = world.addUnit('player', 'hunter', 24, 25);
  const engineer = world.addUnit('player', 'engineer', 21, 25);
  const target = world.addBuilding('seat3', 'outpost', 22, 22);
  const enemy = world.addUnit('seat4', 'rifle', 35, 25);
  const remote = world.addUnit('enemy', 'rifle', 50, 50);
  target.hp = 10;
  world.updateFog();
  assert.ok(visibleToPlayer(world, enemy));
  assert.ok(!visibleToPlayer(world, remote));
  ally.x = 25;
  world.updateFog();
  assert.ok(!visibleToPlayer(world, enemy));
  enemy.x = 30;
  world.issueCommand('player', { type: 'move', ids: [ally.id], x: 30, y: 30 });
  assert.equal(ally.order.type, 'idle');
  assert.equal(world.issueCommand('player', { type: 'attack', ids: [attacker.id], targetId: ally.id }), false);
  assert.equal(world.issueCommand('player', { type: 'capture', ids: [engineer.id], targetId: target.id }), false);
  attacker.scanCd = 0;
  updateCombat(world, attacker);
  assert.equal(attacker.targetId, enemy.id);
  assert.equal(world.issueCommand('player', { type: 'sell', id: target.id }), false);
});

test('战斗易主后停止连射、跳过排队目标，来源消失时弹道仍不误伤队友', () => {
  const world = new World(1, presetSeats(4, true));
  const attacker = world.addUnit('seat3', 'mlrs', 10, 10);
  const target = world.addBuilding('enemy', 'power', 16, 10);
  attacker.scanCd = 0;
  updateCombat(world, attacker);
  assert.ok(attacker.burst && world.projectiles.length);
  world.queueOrder(attacker, { type: 'attack', targetId: target.id });
  target.side = 'player';
  assert.equal(world.popQueued(attacker), false);
  updateCombat(world, attacker);
  assert.equal(attacker.burst, null);
  world.killEntity(attacker);
  while (world.projectiles.length) updateProjectiles(world);
  assert.equal(target.hp, target.maxHp);
  const foe = world.addUnit('seat4', 'rifle', target.x, target.y);
  splashDamage(world, target.x, target.y, { dmg: 40, dtype: 'shell', splash: 3 }, { side: 'seat3' });
  assert.ok(foe.hp < foe.maxHp);
  assert.equal(target.hp, target.maxHp);
});

test('队友占领的同一帧立即解除锁定和连射，点名及占领指令继续下一项', () => {
  const world = new World(42, presetSeats(7, true));
  const station = world.addBuilding('enemy', 'outpost', 20, 20);
  station.hp = 100;
  const engineer = world.addUnit('seat3', 'engineer', 19.5, 20.5);
  const backup = world.addUnit('player', 'engineer', 15.5, 15.5);
  const guard = world.addUnit('seat5', 'hunter', 24.5, 20.5);
  const attacker = world.addUnit('seat7', 'mlrs', 28.5, 20.5);
  const opponent = world.addUnit('seat4', 'rifle', 25.5, 22.5);
  guard.targetId = station.id;
  guard.order = { type: 'attackmove', x: 10, y: 20 };
  for (const unit of [engineer, backup, attacker]) {
    world.issueCommand(unit.side, { type: 'attack', ids: [unit.id], targetId: station.id });
    world.queueOrder(unit, { type: 'move', x: 32, y: 28 });
  }
  updateCombat(world, attacker);
  assert.ok(attacker.burst);
  world.updateCapture(engineer);
  assert.equal(station.side, 'seat3');
  assert.equal(guard.targetId, null);
  assert.equal(guard.order.type, 'attackmove');
  assert.equal(attacker.burst, null);
  for (const unit of [backup, attacker]) {
    assert.equal(unit.targetId, null);
    assert.equal(unit.order.type, 'move');
  }
  opponent.scanCd = 0;
  updateCombat(world, opponent);
  assert.ok(opponent.targetId != null);
});

test('同队按单倍速度计分，第三队入圈冻结；力场保护队友，积分不因队长出局丢失', () => {
  const seats = presetSeats(4, true);
  seats[3].team = 3;
  const { world } = createMatch({ mode: GAME_MODES.rift, seats });
  const rift = world.rift, site = rift.sites[0];
  const pilot = rift.pilots.player.unit, ally = rift.pilots.seat3.unit;
  Object.assign(pilot, site);
  Object.assign(ally, site, { x: site.x + 2.4 });
  world.issueCommand('player', { type: 'field' });
  applyDamage(world, ally, 100, 'energy');
  assert.ok(ally.hp > ally.maxHp - 100);
  assert.ok(pilot.field.charge > 0);
  updateRift(world);
  assert.equal(rift.score.player, 1);
  assert.equal(rift.control, 'player');
  assert.ok(rift.charge.seat3 > 0);
  Object.assign(rift.pilots.seat4.unit, site, { x: site.x - 2.4 });
  updateRift(world);
  assert.equal(rift.control, 'contested');
  assert.equal(rift.score.player, 1);
  removeSide(world, 'player');
  removeSide(world, 'seat4');
  world.checkWinner();
  assert.equal(world.winner, null);
  assert.equal(world.spectating, false);
  assert.equal(world.observing, true);
  rift.score.player = RIFT.goal - 1;
  updateRift(world);
  assert.equal(world.winner, 'player');
  assert.equal(world.winReason, '星核达标');
});

test('混战淘汰后转全图观战；最后一队存活才判胜，结算后不可继续操作', () => {
  const match = createMatch({ seats: presetSeats(4) });
  const { world } = match;
  for (const side of ['player', 'enemy', 'seat3']) {
    removeSide(world, side);
    world.checkWinner();
    if (side !== 'seat3') assert.equal(world.winner, null);
  }
  assert.ok(world.spectating && world.fog.every(tile => tile === 2));
  assert.equal(world.winner, 'seat4');
  match.tick();
  assert.equal(world.tickCount, 0);
  assert.equal(world.issueCommand('seat4', { type: 'produce', item: 'power' }), false);
  assert.match(resultTable(world), /4 · 普通 AI/);
});

test('观战控制器禁止鼠标、快捷键和技能命令，保留镜头定位、变速和暂停', () => {
  const { world } = createMatch({ seats: presetSeats(4, true, 'hard', true), mode: GAME_MODES.rift });
  const game = { selection: new Set([world.rift.pilots.player.unit.id]), SPEEDS: [1, 2], speedIdx: 0 };
  const input = Object.assign(Object.create(Input.prototype), { world, game, sound: { unlock() {} }, cam: {}, keys: new Set(), cv: { classList: { toggle() {} } } });
  world.issueCommand = () => assert.fail('观战输入不应发出指令');
  world.sides.player.placing = 'power';
  input.onDown({ button: 0 });
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: 100, clientY: 100 }] });
  assert.ok(!input.touchTap && !input.longTimer);
  input.rightCommand(50, 50);
  for (const key of ['s', 'g', 'u', 'w', 'v', 'x', 'l', 'tab', 'a', 'p', '+']) input.onKey({ key }, true);
  input.riftAction('rally');
  input.focusSeat('seat4');
  assert.equal(input.cam.x, world.buildingsOf('seat4')[0].x);
  assert.ok(game.paused && game.speedIdx === 1);
  assert.ok(world.fog.every(tile => tile === 2));
});

test('战况栏随淘汰切换定位权限和变速，再开一局恢复建造', context => {
  const seats = presetSeats(5, true);
  seats[4].team = 3;
  const { world } = createMatch({ seats });
  const rows = world.sideIds.map(side => {
    const label = {};
    return { dataset: { side }, classList: { toggle() {} }, disabled: false, querySelector: () => label };
  });
  const board = { querySelectorAll: () => rows, firstElementChild: {} };
  const toggle = { setAttribute() {} };
  const body = { classList: { toggle(name, active) { body[name] = active; } } };
  globalThis.document = { body, getElementById: id => id === 'scoreBtn' ? toggle : board };
  context.after(() => { delete globalThis.document; });
  const game = { SPEEDS: [1, 2], speedIdx: 0 };
  const input = { focusSeat(side) { input.focus = side; } };
  const scoreboard = new Scoreboard(world, input, game);
  assert.ok(board.hidden);
  toggle.onclick();
  assert.ok(!board.hidden && rows[1].disabled && !rows[2].disabled);
  rows[2].onclick();
  assert.equal(input.focus, 'seat3');
  toggle.onclick();
  removeSide(world, 'player'); world.checkWinner(); scoreboard.update();
  assert.ok(body.observing && !board.hidden && rows[1].disabled);
  assert.match(board.firstElementChild.textContent, /队友视野/);
  removeSide(world, 'seat3'); world.checkWinner(); scoreboard.update();
  assert.ok(!rows[1].disabled && rows[0].disabled);
  assert.match(board.firstElementChild.textContent, /全图观战/);
  toggle.onclick();
  assert.equal(game.speedIdx, 1);
  const next = new Scoreboard(createMatch({ seats: presetSeats(5) }).world, input, game);
  next.update();
  assert.ok(!body.observing && board.hidden);
  assert.equal(toggle.textContent, '战况');
});

test('各队时限优先积分、再比队伍总击毁价值，完全相同为平局，歼灭优先', () => {
  for (const [points, value, winner] of [[1, 0, 'enemy'], [0, 400, 'player'], [0, 0, 'draw']]) {
    const { world } = createMatch({ seats: presetSeats(4, true, 'easy', true), mode: GAME_MODES.rift, limit: 10 });
    world.tickCount = 600 * TICK_RATE;
    world.rift.score.enemy = points;
    world.stats.seat3.killsValue = value + 100;
    world.stats.enemy.killsValue = 100;
    world.checkWinner();
    assert.equal(world.winner, winner);
    assert.equal(world.winReason, '限时结算');
  }
  const { world } = createMatch({ seats: presetSeats(3), limit: 10 });
  world.tickCount = world.timeLimit;
  world.stats.player.killsValue = 1000;
  removeSide(world, 'player'); removeSide(world, 'enemy');
  world.checkWinner();
  assert.equal(world.winner, 'seat3');
  assert.equal(world.winReason, '歼灭');
});

test('多队比分优先显示本队和未出局的领先对手，观战显示前两队', () => {
  const { world } = createMatch({ seats: presetSeats(5), mode: GAME_MODES.rift });
  Object.assign(world.rift.score, { seat3: 700, seat4: 1000, seat5: 900 });
  removeSide(world, 'seat4'); world.checkWinner();
  assert.deepEqual(scoreTeams(world), ['player', 'seat5']);
  removeSide(world, 'player'); world.checkWinner();
  assert.deepEqual(scoreTeams(world), ['seat5', 'seat3']);
});

test('八种席位涂装均进入模型和地图色表，不改变阵营生产权限', () => {
  const colors = new Set();
  for (const key of Object.keys(PAINTS)) {
    assert.equal(SIDE_COLORS[key], PAINTS[key].color);
    const model = buildUnitModel('cheetah', key);
    let sample;
    model.traverse(mesh => {
      if (!mesh.isMesh || sample) return;
      const color = mesh.geometry?.getAttribute('color');
      if (color) sample = color.array;
      else if (mesh.material?.color) sample = mesh.material.color.toArray();
    });
    assert.ok(sample?.every(Number.isFinite));
    colors.add(sample.join(','));
  }
  assert.equal(colors.size, 8);
});

test('八席星核场景独立显示护盾和同时释放的技能，效果结束后全部回收', context => {
  const canvas = {
    translate() {}, rotate() {}, beginPath() {}, arc() {}, stroke() {}, fillRect() {}, moveTo() {}, lineTo() {}, fill() {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => canvas }) };
  context.after(() => { delete globalThis.document; });
  const { world } = createMatch({ seats: presetSeats(8, false, 'hard', true), mode: GAME_MODES.rift });
  const scene = new RiftScene(world), visible = new Map();
  for (const side of world.sideIds) {
    const pilot = world.rift.pilots[side].unit;
    visible.set(pilot.id, { group: { visible: true } });
    assert.ok(world.issueCommand(side, { type: 'field' }));
    world.rift.charge[side] = RIFT.nova.maxCharge;
    assert.ok(world.issueCommand(side, { type: 'nova', ...world.rift.sites[0] }));
  }
  scene.update(world, {}, visible);
  assert.ok(world.sideIds.every(side => scene.teams[side].shield.visible));
  const colors = scene.novaPool.filter(slot => slot.g.visible).map(slot => slot.outer.material.color.getHex());
  assert.equal(new Set(colors).size, 8);
  world.rift.novas.length = 0;
  for (const { unit } of Object.values(world.rift.pilots)) unit.field = null;
  scene.update(world, {}, visible);
  assert.ok(scene.novaPool.every(slot => !slot.g.visible));
  assert.ok(world.sideIds.every(side => !scene.teams[side].shield.visible));
});

test('PR14 战后商业评级、双边对比战报与勋章 SVG 准确输出', () => {
  const { world } = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  world.tickCount = 30 * 240; // 4:00
  world.stats.player = { kills: 26, lost: 3, killsValue: 18500, mined: 22400, built: 12, superFired: 1, spent: 19200 };
  world.stats.enemy = { kills: 3, lost: 26, killsValue: 2100, mined: 15800, built: 9, superFired: 0, spent: 14100 };
  world.winner = 'player';
  world.winReason = '全歼敌方指挥部';
  const sRank = computeMatchRank(world);
  assert.equal(sRank.grade, 'S');
  assert.equal(sRank.tone, 'gold');
  const html = resultTable(world);
  assert.ok(html.includes('debrief-kpis') && html.includes('debrief-bars'), '战报应包含 4 张 KPI 卡片与双边对比条');
  assert.ok(html.includes('$18,500') && html.includes('$22,400'));
  assert.ok(debriefCrestSvg('win').includes('<svg') && debriefCrestSvg('lose').includes('<svg') && debriefCrestSvg('draw').includes('<svg'));

  world.winner = 'enemy';
  const loseRank = computeMatchRank(world);
  assert.ok(['B', 'C'].includes(loseRank.grade), '战败评级不应出现 S/A');
});
