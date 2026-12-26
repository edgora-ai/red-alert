import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILDINGS, DIFFS, ECON, GAME_MODES, T, TICK_RATE, UNITS, UPGRADES, buildTicks } from '../src/config.js';
import { Commander } from '../src/sim/ai.js';
import { updateHarvester } from '../src/sim/economy.js';
import { World } from '../src/sim/world.js';
import { UI, describeMode } from '../src/render/ui.js';
import { Input } from '../src/render/input.js';

function base(side = 'player') {
  const world = new World();
  world.credits[side] = 100000;
  for (const [index, type] of ['yard', 'refinery', 'barracks', 'factory', 'radar', 'npower'].entries()) {
    world.addBuilding(side, type, 5 * index, 2);
  }
  return world;
}

test('开局说明与 AI 共用首波规模、玩法和保护倍率，星核不误报歼灭波次', () => {
  for (const [mode, difficulty, graceMul, time] of [
    [GAME_MODES.classic, 'hard', 1, '2:00'], [GAME_MODES.classic, 'easy', 1.6, '6:56'],
    [GAME_MODES.blitz, 'normal', 1, '1:45'], [GAME_MODES.standoff, 'hard', 0, '集齐即出发'],
  ]) {
    const world = base();
    world.mode = mode;
    const ai = new Commander(world, 'enemy', difficulty, { graceMul });
    const label = describeMode(mode, difficulty, graceMul);
    assert.ok(label.includes(time) && label.includes(`首波 ${ai.diff.waveBase} 个单位`), label);
    if (graceMul) {
      const [minutes, seconds] = time.split(':').map(Number);
      assert.equal(ai.waveCd, (minutes * 60 + seconds) * TICK_RATE);
    } else assert.equal(ai.waveCd, 0);
  }
  assert.equal(describeMode(GAME_MODES.rift, 'hard', 1), GAME_MODES.rift.desc);
});

test('各难度按波次规模出发，超额单位留守，预警位置只统计出发者', () => {
  for (const [difficulty, settings] of Object.entries(DIFFS)) {
    for (const wave of [0, 1, 20]) {
      const world = base();
      const commander = new Commander(world, 'enemy', difficulty);
      const units = Array.from({ length: 24 }, (_, index) => world.addUnit('enemy', 'rifle', 50 + index, 65));
      const size = Math.min(settings.waveBase + wave * settings.waveStep, settings.maxWave);
      commander.waveNo = wave;
      commander.waveCd = 0;
      commander.launchWaves();
      assert.equal(units.filter(unit => unit.order.type === 'attackmove').length, size, `${difficulty}/${wave}`);
      assert.equal(world.lastWaveX, 50 + (size - 1) / 2);
      assert.equal(world.lastWaveY, 65);
      assert.equal(commander.waveCd, settings.waveGap);
      assert.equal(commander.waveNo, wave + 1);
    }
  }
});

test('失去全部建筑的 AI 仍遵守波次冷却，但不再等待无法补齐的部队', () => {
  const world = base();
  const commander = new Commander(world, 'enemy', 'hard');
  const yard = world.addBuilding('enemy', 'yard', 80, 20);
  const last = world.addUnit('enemy', 'apoc', 70.5, 24.5);
  commander.waveCd = 0;
  commander.launchWaves();
  assert.equal(last.order.type, 'idle');
  world.killEntity(yard);
  commander.waveCd = 15;
  commander.launchWaves();
  assert.equal(last.order.type, 'idle');
  commander.launchWaves();
  assert.equal(last.order.type, 'attackmove');
  assert.equal(world.lastWaveX, last.x);
  assert.equal(world.lastWaveY, last.y);
});

test('残局分别标记残部，自动追踪最近的可攻击目标，不打断固守', () => {
  const world = base();
  const ground = world.addUnit('enemy', 'rifle', 42.5, 22.5);
  const air = world.addUnit('enemy', 'kirov', 12.5, 22.5);
  const tank = world.addUnit('player', 'cheetah', 2.5, 22.5);
  const hunter = world.addUnit('player', 'hunter', 2.5, 23.5);
  const sentry = world.addUnit('player', 'rocket', 2.5, 24.5);
  world.issueCommand('player', { type: 'hold', ids: [sentry.id] });
  world.updateLastStand();
  assert.deepEqual(world.alerts.map(alert => alert.x), [ground.x, air.x]);
  world.updateMopup('player');
  assert.equal(tank.order.x, ground.x);
  assert.equal(hunter.order.x, air.x);
  assert.equal(sentry.order.type, 'hold');
  world.killEntity(ground);
  world.issueCommand('player', { type: 'stop', ids: [tank.id] });
  world.tickCount += 900;
  world.updateLastStand();
  assert.match(world.messages.at(-1).text, /空中单位/);
  world.updateMopup('player');
  assert.equal(tank.order.type, 'idle');
  assert.equal(tank.path, null);
});

test('简单难度囤兵时，额外小波次不会在相邻决策连续发出', () => {
  const world = base(), commander = new Commander(world, 'enemy', 'easy');
  const units = Array.from({ length: 30 }, (_, index) => world.addUnit('enemy', 'rifle', 50 + index, 65));
  const launched = () => units.filter(unit => unit.order.type === 'attackmove').length;
  commander.waveCd = 0;
  commander.launchWaves();
  for (let step = 1; step < 30 * TICK_RATE / 15; step++) {
    world.tickCount += 15;
    commander.launchWaves();
  }
  assert.equal(launched(), DIFFS.easy.waveBase);
  world.tickCount += 15;
  commander.launchWaves();
  world.tickCount += 15;
  commander.launchWaves();
  assert.equal(launched(), DIFFS.easy.waveBase + DIFFS.easy.maxWave);
  assert.equal(world.lastWaveX, 55.5);
});

test('兵种和科技可从声明的生产建筑下单，保留阵营限制和指挥机例外', () => {
  for (const side of ['player', 'enemy']) {
    const world = base(side);
    world.upgrades[side].owned.add('ap');
    for (const [item, def] of Object.entries({ ...UNITS, ...UPGRADES })) {
      if (item === 'ap') continue;
      const result = world.canProduce(side, item);
      if (!def.producer || (def.side && def.side !== side)) {
        assert.equal(result.ok, false, `${side}/${item}`);
      } else {
        assert.equal(result.producer?.type, def.producer, `${side}/${item}`);
        assert.ok(BUILDINGS[def.producer].produces.includes(item));
      }
    }
  }
});

test('科技前置只认本方已完成的研发，建筑前置仍要求建筑存活', () => {
  const world = base();
  const radar = world.buildingsOf('player').find(building => building.type === 'radar');
  const research = item => world.issueCommand('player', { type: 'produce', item });
  world.upgrades.enemy.owned.add('ap');
  assert.equal(research('composite'), false);
  for (const item of ['ap', 'composite', 'bunker']) {
    assert.ok(research(item), item);
    if (item === 'ap') assert.equal(research('composite'), false);
    for (let tick = 0; tick < buildTicks(UPGRADES[item]); tick++) world.updateProduction(radar);
    assert.ok(world.upgrades.player.owned.has(item));
    assert.equal(research(item), false);
  }
  assert.equal(world.upgrades.player.armor, UPGRADES.composite.value);
  assert.equal(world.upgrades.player.barmor, UPGRADES.bunker.value);
  world.killEntity(world.buildingsOf('player').find(building => building.type === 'refinery'));
  assert.equal(research('mining'), false);
});

test('重复点击已排队的科技不重复扣款，取消后可重新下单', () => {
  const world = base();
  const radar = world.buildingsOf('player').find(building => building.type === 'radar');
  const order = item => world.issueCommand('player', { type: 'produce', item });
  assert.ok(order('engine'));
  assert.ok(order('ap'));
  const balance = world.credits.player;
  assert.equal(order('ap'), false);
  assert.equal(world.credits.player, balance);
  assert.deepEqual(radar.queue, ['engine', 'ap']);
  assert.ok(world.issueCommand('player', { type: 'cancelProduce', item: 'ap' }));
  assert.ok(order('ap'));
  assert.equal(world.credits.player, balance);
  assert.equal(world.stats.player.spent, UPGRADES.engine.cost + UPGRADES.ap.cost);
});

test('建造提示能显示科技前置和本方可生产项目', () => {
  const tooltip = { classList: { remove() {} } };
  const ui = Object.assign(Object.create(UI.prototype), { el: { tooltip }, moveTip() {} });
  ui.showTip('composite');
  assert.ok(tooltip.innerHTML.includes(UPGRADES.ap.name));
  ui.showTip('radar');
  assert.ok(tooltip.innerHTML.includes(UPGRADES.bunker.name));
  assert.ok(!tooltip.innerHTML.includes(UPGRADES.overload.name));
  ui.showTip('barracks');
  assert.ok(tooltip.innerHTML.includes(UNITS.sniper.name));
});

test('科技页按未解锁、资金不足、排队、完成依次更新，队列进度可见', () => {
  const world = base();
  const fields = {};
  const button = {
    classList: { toggle(key, active) { fields[key] = active; } },
    querySelector(key) { return fields[key] ??= { style: {} }; },
  };
  const refresh = () => UI.prototype.updateBuildGrid.call({ world, buttons: new Map([['composite', button]]) });
  refresh();
  assert.equal(fields['.block'].textContent, `需要${UPGRADES.ap.name}`);
  world.upgrades.player.owned.add('ap');
  world.credits.player = 0;
  refresh();
  assert.equal(fields['.block'].textContent, '');
  assert.equal(fields['.bcost'].style.color, 'var(--red)');
  world.credits.player = UPGRADES.composite.cost;
  const { producer } = world.canProduce('player', 'composite');
  world.issueCommand('player', { type: 'produce', item: 'composite' });
  producer.progress = buildTicks(UPGRADES.composite) / 2;
  refresh();
  assert.equal(fields['.block'].textContent, '研发中');
  assert.equal(fields['.bprog'].style.width, '50%');
  producer.progress = buildTicks(UPGRADES.composite) - 1;
  world.updateProduction(producer);
  refresh();
  assert.ok(fields.disabled);
  assert.match(fields['.block'].textContent, /已装备/);
});

test('建造栏按队列顺序预告缺电，待放置不重复计入，也不阻止下单', () => {
  const world = new World();
  const yard = world.addBuilding('player', 'yard', 4, 4);
  world.addBuilding('player', 'power', 10, 4);
  world.addBuilding('player', 'refinery', 14, 4);
  const fields = {};
  const button = {
    classList: { toggle(key, active) { fields[key] = active; } },
    querySelector(key) { return fields[key] ??= { style: {} }; },
  };
  function warning(item) {
    UI.prototype.updateBuildGrid.call({ world, buttons: new Map([[item, button]]) });
    return fields['.block'].textContent;
  }
  const order = item => world.issueCommand('player', { type: 'produce', item });
  assert.match(warning('factory'), /需要兵营/);
  assert.equal(warning('laser'), '');
  assert.ok(world.issueCommand('player', { type: 'produce', item: 'laser', n: 3 }));
  for (const gap of [50, 20, 0]) {
    assert.equal(warning('laser'), gap ? `将缺电 ${gap}` : '');
    assert.ok(world.issueCommand('player', { type: 'cancelProduce', item: 'laser' }));
  }
  assert.ok(order('barracks'));
  assert.equal(warning('laser'), '将缺电 10');
  assert.equal(fields.disabled, false);
  assert.ok(order('power'));
  assert.equal(warning('laser'), '');
  assert.ok(world.issueCommand('player', { type: 'cancelProduce', item: 'power' }));
  assert.ok(order('laser'));
  assert.ok(order('power'));
  yard.progress = buildTicks(BUILDINGS.barracks) - 1;
  world.updateProduction(yard);
  assert.equal(warning('laser'), '将缺电 10');
  assert.ok(world.issueCommand('player', { type: 'placeNearBase' }));
  assert.equal(warning('laser'), '将缺电 10');
  assert.equal(warning('factory'), '');
});

test('短距直连、转角和不可达目标的逼近路线都不能穿过水格', () => {
  for (const [startX, startY, endX, endY] of [[10.95, 10.2, 13.5, 14.5], [10.5, 10.5, 14.5, 14.5], [10.5, 10.5, 22.5, 10.5]]) {
    const world = new World();
    world.tiles[world.idx(11, 10)] = T.WATER;
    for (let row = 0; row < world.h; row++) world.tiles[world.idx(17, row)] = T.WATER;
    const unit = world.addUnit('player', 'rifle', startX, startY);
    world.issueCommand('player', { type: 'move', ids: [unit.id], x: endX, y: endY });
    assert.ok(unit.path.length > 1);
    for (let tick = 0; unit.path && tick < 10 * TICK_RATE; tick++) {
      world.updateMovement(unit);
      assert.ok(!world.isBlocked(Math.floor(unit.x), Math.floor(unit.y)));
    }
    assert.equal(unit.path, null);
    assert.equal(unit.x, Math.min(endX, 16.5));
    assert.equal(unit.y, endY);
  }
});

test('工程师从建筑四角和偏离格心的邻格出发，均能走到占领距离内', () => {
  for (const [startX, startY] of [[8.5, 8.5], [12.5, 9.5], [9.5, 12.5], [16.5, 16.5], [9.1, 10.5]]) {
    const world = new World();
    const station = world.addBuilding('neutral', 'outpost', 10, 10);
    world.addBuilding('enemy', 'yard', 60, 60);
    const engineer = world.addUnit('player', 'engineer', startX, startY);
    world.issueCommand('player', { type: 'capture', ids: [engineer.id], targetId: station.id });
    for (let tick = 0; tick < 8 * TICK_RATE && station.side === 'neutral'; tick++) {
      world.tick();
      assert.ok(!world.isBlocked(Math.floor(engineer.x), Math.floor(engineer.y)));
    }
    assert.equal(station.side, 'player', `${startX},${startY}`);
    assert.ok(world.distToBuilding(engineer, station) <= 0.6);
    assert.ok(!world.entities.has(engineer.id));
  }
});

test('占领指令替换旧路线，目标失效后执行下一条排队指令', () => {
  const world = new World();
  const station = world.addBuilding('neutral', 'outpost', 10, 10);
  const engineer = world.addUnit('player', 'engineer', 5.5, 5.5);
  const ids = [engineer.id];
  world.issueCommand('player', { type: 'move', ids, x: 1, y: 1 });
  world.issueCommand('player', { type: 'capture', ids, targetId: station.id });
  world.issueCommand('player', { type: 'move', ids, x: 21, y: 5, queued: true });
  world.updateCapture(engineer);
  world.updateMovement(engineer);
  assert.ok(engineer.x > 5.5 && engineer.y > 5.5);
  world.killEntity(station);
  world.updateCapture(engineer);
  assert.equal(engineer.order.type, 'move');
  assert.deepEqual(engineer.path.at(-1), { x: 21.5, y: 5.5 });
});

test('矿车能从可达的精炼厂斜角卸货，不绕到远端或在格内停住', () => {
  for (const start of [6.5, 9.05]) {
    const world = new World();
    world.addBuilding('player', 'refinery', 10, 10);
    world.addBuilding('player', 'factory', 7, 10);
    world.addBuilding('player', 'power', 10, 8);
    const truck = world.addUnit('player', 'harvester', start, start);
    truck.load = ECON.loadAmount;
    updateHarvester(world, truck);
    for (let tick = 0; tick < 3 * TICK_RATE && truck.load; tick++) {
      world.updateMovement(truck);
      updateHarvester(world, truck);
      assert.ok(truck.x < 10 && truck.y < 10);
    }
    assert.equal(world.stats.player.mined, ECON.loadAmount);
  }
});

test('矿车返程途中建厂挡路，改走可达卸货口，不穿建筑也不等超时传送', () => {
  const world = new World();
  const refinery = world.addBuilding('player', 'refinery', 10, 71);
  world.addBuilding('player', 'yard', 10, 74);
  world.addBuilding('player', 'barracks', 8, 72);
  world.addBuilding('player', 'power', 8, 74);
  const truck = world.addUnit('player', 'harvester', 24.5, 67.5);
  truck.load = ECON.loadAmount;
  updateHarvester(world, truck);
  assert.equal(truck.harvest.refId, refinery.id);
  for (let tick = 0; tick < TICK_RATE * 18 && truck.load; tick++) {
    if (tick === TICK_RATE) world.addBuilding('player', 'factory', 13, 71);
    world.updateMovement(truck);
    assert.ok(!world.isBlocked(Math.floor(truck.x), Math.floor(truck.y)), `tick ${tick}`);
    updateHarvester(world, truck);
  }
  assert.equal(world.stats.player.mined, ECON.loadAmount);
  assert.equal(truck.load, 0);
  assert.ok(world.distToBuilding(truck, refinery) < 1.2);
});

test('批量生产按余额截断，撤单和取消待放置建筑都冲销军费', () => {
  const world = base();
  world.credits.player = 2 * UNITS.rifle.cost + 1;
  const barracks = world.canProduce('player', 'rifle').producer;
  world.issueCommand('player', { type: 'produce', item: 'rifle', n: 5 });
  assert.deepEqual(barracks.queue, ['rifle', 'rifle']);
  assert.equal(world.credits.player, 1);
  world.issueCommand('player', { type: 'cancelProduce', item: 'rifle' });
  assert.equal(world.stats.player.spent, UNITS.rifle.cost);
  world.credits.player = BUILDINGS.power.cost;
  const yard = world.canProduce('player', 'power').producer;
  world.issueCommand('player', { type: 'produce', item: 'power' });
  yard.progress = buildTicks(BUILDINGS.power) - 1;
  world.updateProduction(yard);
  assert.ok(world.issueCommand('player', { type: 'cancelPlace' }));
  assert.equal(world.stats.player.spent, UNITS.rifle.cost);
  assert.equal(world.credits.player, BUILDINGS.power.cost);
  assert.deepEqual(yard.queue, []);
});

test('建造厂被摧毁、出售或易主时清除待放置项目，不误伤其他建造厂', () => {
  for (const event of ['destroy', 'sell', 'capture']) {
    const world = base();
    const yard = world.canProduce('player', 'power').producer;
    const spare = world.addBuilding('player', 'yard', 12, 20);
    world.issueCommand('player', { type: 'produce', item: 'power' });
    yard.progress = buildTicks(BUILDINGS.power) - 1;
    world.updateProduction(yard);
    world.killEntity(spare);
    assert.equal(world.sides.player.placing, 'power');
    if (event === 'capture') {
      const engineer = world.addUnit('enemy', 'engineer', yard.x, yard.ty - .5);
      yard.hp = 1;
      engineer.order = { type: 'capture', targetId: yard.id };
      world.updateCapture(engineer);
      assert.equal(yard.side, 'enemy');
      assert.deepEqual(yard.queue, []);
    } else if (event === 'sell') world.issueCommand('player', { type: 'sell', id: yard.id });
    else world.killEntity(yard);
    const balance = world.credits.player;
    assert.equal(world.sides.player.placing, null, event);
    assert.equal(world.issueCommand('player', { type: 'build', tx: 5, ty: 5 }), false);
    assert.equal(world.issueCommand('player', { type: 'cancelPlace' }), false);
    assert.equal(world.credits.player, balance);
    // V203: 主动变卖退还排队费用（spent 归零），战毁/被占仍不退款
    assert.equal(world.stats.player.spent, event === 'sell' ? 0 : BUILDINGS.power.cost);
  }
});

test('可见区域未变时不重复刷新，但飞行单位首次进入仍要预警', () => {
  const world = new World();
  const scout = world.addUnit('player', 'rifle', 3.5, 3.5);
  world.updateFog();
  const revision = world.fogVersion;
  scout.x += .2;
  world.addUnit('enemy', 'kirov', 4.5, 3.5);
  world.updateFog();
  world.updateFog();
  assert.equal(world.fogVersion, revision);
  assert.equal(world.events.filter(event => event.type === 'siren').length, 1);
  scout.x = 21.5;
  world.updateFog();
  assert.equal(world.fogVersion, revision + 1);
  assert.equal(world.fog[world.idx(3, 3)], 1);
  assert.equal(world.fog[world.idx(21, 3)], 2);
});

test('非整数视野以格心为圆心，地图边缘不越行', () => {
  const world = new World();
  const tower = world.addBuilding('player', 'tesla', 0, 10);
  world.updateFog();
  for (let row = 0; row < world.h; row++) {
    for (let column = 0; column < world.w; column++) {
      const visible = Math.hypot(column, row - 10) <= tower.sight;
      assert.equal(world.fog[world.idx(column, row)], visible ? 2 : 0, `${column},${row}`);
    }
  }
});

test('点选与小地图遵守同一视野规则：建筑需已探索，单位需当前可见', () => {
  const world = new World();
  const building = world.addBuilding('enemy', 'yard', 50, 50);
  const unit = world.addUnit('enemy', 'rifle', 53.5, 51.5);
  const pick = entity => Input.prototype.pickAt.call({ world }, entity.x, entity.y);
  assert.equal(pick(building), null);
  const scout = world.addUnit('player', 'rifle', 54.5, 51.5);
  world.updateFog();
  assert.equal(pick(unit), unit);
  assert.equal(pick(building), building);
  world.killEntity(scout);
  world.updateFog();
  assert.equal(pick(unit), null);
  assert.equal(pick(building), building);
});

function mineFixture(amount = ECON.orePerTile) {
  const world = new World();
  const spot = world.idx(10, 10);
  world.tiles[spot] = T.ORE;
  world.ore[spot] = amount;
  const truck = world.addUnit('player', 'harvester', 10.5, 10.5);
  const advance = ticks => {
    for (let tick = 0; tick < ticks; tick++) {
      world.tickCount++;
      world.updateMovement(truck);
      updateHarvester(world, truck);
    }
  };
  return { world, spot, truck, advance };
}

for (const rate of [1, UPGRADES.mining.value]) {
  test(`采矿倍率 ${rate}：每 tick 货物、矿格、已入账之和守恒，最后一车全部入账`, () => {
    const { world, spot, truck, advance } = mineFixture();
    world.upgrades.player.mine = rate;
    world.addBuilding('player', 'refinery', 12, 10);
    const balance = world.credits.player;
    const capacity = Math.round(ECON.loadAmount * rate);
    let peak = 0;
    for (let tick = 0; tick < 1500; tick++) {
      advance(1);
      peak = Math.max(peak, truck.load);
      assert.equal(world.ore[spot] + truck.load + world.stats.player.mined, ECON.orePerTile, `tick=${tick}`);
    }
    assert.equal(peak, capacity);
    assert.equal(world.tiles[spot], T.GRASS);
    assert.equal(world.credits.player, balance + ECON.orePerTile);
    assert.equal(truck.load, 0);
  });
}

test('精炼厂被毁后抱矿待命，不叠装；重建后即使已无矿也能交货', () => {
  const { world, truck, spot, advance } = mineFixture(ECON.loadAmount + 20);
  const refinery = world.addBuilding('player', 'refinery', 14, 10);
  advance(ECON.harvestTicks + 3);
  assert.equal(truck.harvest.state, 'toRefinery');
  world.killEntity(refinery);
  advance(300);
  assert.equal(truck.load, ECON.loadAmount);
  assert.equal(world.ore[spot], 20);
  assert.equal(world.messages.filter(message => message.text.includes('精炼厂')).length, 1);
  world.addBuilding('player', 'refinery', 14, 10);
  advance(500);
  assert.equal(world.stats.player.mined, ECON.loadAmount + 20);
  assert.equal(truck.load, 0);
});

test('无精炼厂时保留不足半车的尾矿，重建后自动卸货', () => {
  const { world, truck, advance } = mineFixture(17);
  advance(100);
  assert.equal(truck.load, 17);
  world.addBuilding('player', 'refinery', 12, 10);
  advance(100);
  assert.equal(world.stats.player.mined, 17);
  assert.equal(truck.load, 0);
});

test('Shift 追加多单位混合指令只保留最近 12 条，每次下令只播一次确认', () => {
  const world = new World();
  const squad = [8, 9, 10].map(column => world.addUnit('player', 'rifle', column, 10));
  const ids = squad.map(unit => unit.id);
  world.issueCommand('player', { type: 'move', ids, x: 10, y: 11 });
  world.events.length = 0;
  for (let index = 0; index < 50; index++) {
    world.issueCommand('player', { type: index % 2 ? 'move' : 'attackmove', ids, x: index, y: 20, queued: true });
  }
  world.issueCommand('player', { type: 'patrol', ids, x: 12, y: 14, queued: true });
  assert.deepEqual(squad.map(unit => unit.oq.length), [12, 12, 12]);
  assert.equal(squad[0].oq[0].x, 39);
  assert.equal(squad[0].oq.at(-1).type, 'patrol');
  assert.equal(world.events.filter(event => event.type === 'move').length, 51);
});

test('结算后拒绝生产、取消、变卖和移动，战报与队列不再变化', () => {
  const world = base();
  const unit = world.addUnit('player', 'rifle', 4, 10);
  const yard = world.canProduce('player', 'power').producer;
  world.issueCommand('player', { type: 'produce', item: 'power' });
  world.checkWinner();
  assert.equal(world.winner, 'player');
  const before = structuredClone([world.credits, world.stats, world.events, yard.queue, unit.order]);
  for (const command of [
    { type: 'produce', item: 'barracks' }, { type: 'cancelProduce', item: 'power' },
    { type: 'sell', id: yard.id }, { type: 'move', ids: [unit.id], x: 20, y: 25 },
  ]) assert.equal(world.issueCommand('player', command), false);
  assert.deepEqual([world.credits, world.stats, world.events, yard.queue, unit.order], before);
});
