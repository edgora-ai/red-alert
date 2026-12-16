import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_MODES, MAP_TYPES, RIFT, T, TICK_RATE, UNITS, BUILDINGS, buildTicks } from '../src/config.js';
import { Commander } from '../src/sim/ai.js';
import { applyDamage } from '../src/sim/combat.js';
import { blinkPoint, novaPoint, pilotNeedsRally, updateRift } from '../src/sim/rift.js';
import { createSkirmish } from '../src/sim/world.js';

const match = (map = 'standard') => createSkirmish(2333, map, GAME_MODES.rift);
const player = w => w.rift.pilots.player.unit;
const enemy = w => w.rift.pilots.enemy.unit;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-6, `${value} ≠ ${expected}`);
function advance(w, ticks, ai) {
  for (let i = 0; i < ticks; i++) { w.tick(); ai?.tick(); }
}

test('默认模拟与原有模式不生成指挥机，也不接受星核指令', () => {
  for (const mode of [undefined, GAME_MODES.classic, GAME_MODES.blitz, GAME_MODES.neutral, GAME_MODES.standoff]) {
    const w = createSkirmish(2333, 'standard', mode);
    assert.ok(!w.rift);
    assert.equal(w.unitsOf('player').filter(u => u.type === 'cheetah').length, 2);
    assert.ok(![...w.entities.values()].some(e => e.type === 'falcon'));
    for (const type of ['contest', 'blink', 'field', 'nova']) assert.equal(w.issueCommand('player', { type }), false);
  }
});

for (const map of Object.keys(MAP_TYPES)) {
  test(`${map} · 出生位置与三座星核平台可通行`, () => {
    const w = match(map);
    assert.equal(w.rift.sites.length, 3);
    for (const p of w.rift.sites) {
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        if (Math.hypot(x, y) <= RIFT.radius + .6) assert.ok(!w.isBlocked(Math.floor(p.x) + x, Math.floor(p.y) + y));
      }
    }
    for (const side of ['player', 'enemy']) {
      const units = w.unitsOf(side);
      assert.deepEqual(units.filter(u => u.type === 'falcon'), [w.rift.pilots[side].unit]);
      assert.ok(!w.canProduce(side, 'falcon').ok);
      for (const u of units) assert.ok(!w.isBlocked(Math.floor(u.x), Math.floor(u.y)));
    }
    assert.equal(w.unitsOf('player').filter(u => u.type === 'cheetah').length, 3);
    assert.equal(w.unitsOf('enemy').filter(u => u.type === 'tyrant').length, 2);
  });
}

test('河谷两桥与星核对齐，桥头矿区、补给站和重返点两侧对称', () => {
  const world = match('river');
  const [west, east] = world.rift.sites.slice(1);
  near(west.x + east.x, world.w);
  assert.deepEqual(world.bridges.map(bridge => bridge.x), [west.x, east.x]);
  const stations = world.buildingsOf('neutral');
  assert.equal(stations.length, 2);
  near(stations[0].x + stations[1].x, world.w);
  near(stations[0].y + stations[1].y, world.h);
  assert.deepEqual(world.ore, world.ore.slice().reverse());
  for (const site of [west, east]) {
    for (const offset of [-7, 7]) assert.ok(!world.isBlocked(Math.floor(site.x), Math.floor(site.y + offset)));
  }
});

test('河谷慢速步兵从 B 到 C 不穿水或障碍，换区前能进圈', () => {
  for (let seed = 2333; seed < 2433; seed++) {
    const world = createSkirmish(seed, 'river', GAME_MODES.rift);
    const [, west, east] = world.rift.sites;
    const unit = world.addUnit('player', 'rocket', west.x, west.y);
    world.issueCommand('player', { type: 'move', ids: [unit.id], ...east });
    for (let tick = 0; tick < RIFT.rotation && distance(unit, east) > RIFT.radius; tick++) {
      world.updateMovement(unit);
      assert.ok(!world.isBlocked(Math.floor(unit.x), Math.floor(unit.y)), `seed ${seed} tick ${tick}`);
    }
    assert.ok(distance(unit, east) <= RIFT.radius, `seed ${seed} 未进圈`);
  }
});

test('各图两侧能量核都在圈外、折跃距离内，桥面投放与两侧重返点等距', () => {
  for (const map of Object.keys(MAP_TYPES)) {
    const world = match(map), rift = world.rift;
    for (const [index, site] of rift.sites.entries()) {
      rift.index = index;
      for (const side of [0, 1]) {
        rift.orb = null;
        rift.orbSide = side;
        rift.nextOrbAt = world.tickCount;
        updateRift(world);
        const orb = rift.orb;
        assert.ok(orb && !world.isBlocked(Math.floor(orb.x), Math.floor(orb.y)));
        assert.ok(distance(orb, site) > RIFT.radius && distance(orb, site) <= RIFT.blink.range);
        if (map === 'river' && index !== 0) near(orb.y, site.y);
        if (side === 0) assert.ok(orb.x < site.x);
        else assert.ok(orb.x > site.x);
      }
    }
  }
});

test('集结采用双方镜像落点，保留矿车、生产集结点和普通排队移动', () => {
  const w = match(), p = w.rift.sites[0];
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.issueCommand('player', { type: 'rally', id: yard.id, x: 20, y: 30 });
  for (const side of ['player', 'enemy']) {
    assert.ok(w.issueCommand(side, { type: 'contest' }));
    const units = w.unitsOf(side), armed = units.filter(u => u.weapon);
    assert.equal(units.find(u => u.type === 'harvester').order.type, 'harvest');
    assert.equal(new Set(armed.map(u => `${u.order.x},${u.order.y}`)).size, armed.length);
    for (const u of armed) assert.ok(distance(u.order, p) <= RIFT.radius);
  }
  assert.deepEqual(yard.rally, { x: 20, y: 30 });
  const a = player(w), b = enemy(w);
  near(a.order.x + b.order.x, p.x * 2);
  near(a.order.y + b.order.y, p.y * 2);
  assert.ok(distance(a.order, b.order) >= RIFT.pilotSpacing);
  w.issueCommand('player', { type: 'move', ids: [a.id], queued: true, x: 30, y: 35 });
  assert.deepEqual(a.oq, [{ type: 'move', x: 30, y: 35 }]);
});

test('只在指挥机停在圈外且可行动、无回溯锚点时提示重新集结', () => {
  const world = match(), pilot = player(world), rift = world.rift;
  const needed = () => pilotNeedsRally(rift, 'player');
  assert.equal(needed(), true);
  world.issueCommand('player', { type: 'contest' });
  assert.equal(needed(), false);
  world.issueCommand('player', { type: 'stop', ids: [pilot.id] });
  assert.equal(needed(), true);
  pilot.stun = 1;
  assert.equal(needed(), false);
  pilot.stun = 0;
  assert.ok(world.issueCommand('player', { type: 'blink', x: pilot.x + 1, y: pilot.y }));
  assert.equal(needed(), false);
  assert.ok(world.issueCommand('player', { type: 'blink' }));
  assert.equal(needed(), true);
  Object.assign(pilot, rift.sites[rift.index]);
  assert.equal(needed(), false);
  world.killEntity(pilot);
  assert.equal(needed(), false);
});

test('早集结和延迟集结均能进圈争夺，两架指挥机逐 tick 保持间距', () => {
  for (const delay of [10, 60, 135, 165, 200]) {
    const w = match(), ai = new Commander(w), a = player(w), b = enemy(w);
    let contested = 0;
    for (let t = 0; t < 400; t++) {
      if (t === delay) w.issueCommand('player', { type: 'contest' });
      w.tick(); ai.tick();
      if (a.dead || b.dead) break;
      if (w.rift.control === 'contested') contested++;
      assert.ok(distance(a, b) >= RIFT.pilotSpacing - 1e-6, `集结 ${delay}，重叠于 ${t}`);
    }
    assert.ok(contested >= TICK_RATE);
  }
});

test('折跃同点可分开，贴墙时不把任何一方推进阻挡格', () => {
  const w = match(), a = player(w), b = enemy(w);
  Object.assign(a, { x: 44.5, y: 48.5 });
  Object.assign(b, { x: 48.5, y: 48.5 });
  assert.ok(w.issueCommand('player', { type: 'blink', x: b.x, y: b.y }));
  near(b.maxHp - b.hp, RIFT.blink.damage);
  w.tick();
  near(distance(a, b), RIFT.pilotSpacing);
  a.x = 48.5; b.x = 48.99; a.y = b.y = 48.5;
  w.tiles[w.idx(49, 48)] = T.ROCK;
  w.tick();
  assert.ok(b.x < 49);
  near(distance(a, b), RIFT.pilotSpacing);
  const x = w.addUnit('player', 'rifle', 48.8, 46.5), y = w.addUnit('player', 'rifle', 48.999, 46.5);
  w.tiles[w.idx(49, 46)] = T.WATER;
  w.separateUnits();
  assert.ok(x.x < 48.8 && y.x < 49);
});

test('折跃预览与执行共用距离、地形校验；回溯恢复损失的一半并保留冷却', () => {
  const w = match(), a = player(w), { x, y } = a, rev = w.fogVersion;
  const blink = (x, y) => w.issueCommand('player', { type: 'blink', x, y });
  w.tiles[w.idx(x + 2, y)] = T.ROCK;
  for (const dest of [[x,y], [NaN,y], [x,Infinity], [x + 2,y]]) {
    assert.ok(!blinkPoint(w, a, ...dest).valid);
    assert.ok(!blink(...dest));
  }
  assert.equal(a.blinkReady, 0);
  const point = blinkPoint(w, a, x, y - 25);
  assert.ok(blink(x, y - 25));
  near(distance(point, a), 0);
  near(distance(a, { x, y }), RIFT.blink.range);
  assert.ok(w.fogVersion > rev);
  a.hp -= 210;
  w.tiles[w.idx(x, y)] = T.WATER;
  assert.ok(!blink());
  assert.ok(a.anchor);
  w.tiles[w.idx(x, y)] = T.GRASS;
  assert.ok(blink());
  near(distance(a, { x, y }), 0);
  near(a.hp, a.maxHp - 105);
  assert.ok(!blink(x, y - 1));
  advance(w, RIFT.blink.cooldown);
  assert.ok(blink(x, y - 1));
  advance(w, RIFT.blink.recall - 1);
  assert.ok(a.anchor);
  w.tick();
  assert.ok(!a.anchor && !blink());
});

test('力场只保护范围内友军单位，按减伤后数值蓄能，封顶并准时释放一次', () => {
  const w = match(), a = player(w);
  Object.assign(a, { x: 48.5, y: 48.5 });
  const friend = w.addUnit('player', 'cheetah', a.x + 1, a.y);
  const far = w.addUnit('player', 'cheetah', a.x - 4, a.y);
  const rival = w.addUnit('enemy', 'tyrant', a.x, a.y - 2);
  const building = w.addBuilding('player', 'power', 47, 50);
  w.upgrades.player.armor = .8;
  assert.ok(w.issueCommand('player', { type: 'field' }));
  assert.ok(!w.issueCommand('player', { type: 'field' }));
  for (const u of [friend, far, rival, building]) applyDamage(w, u, 100, 'energy');
  near(friend.maxHp - friend.hp, 80 * (1 - RIFT.field.absorb));
  near(far.maxHp - far.hp, 80);
  near(building.maxHp - building.hp, 80);
  near(rival.maxHp - rival.hp, 100);
  near(a.field.charge, 80 * RIFT.field.absorb);
  applyDamage(w, a, 400, 'energy');
  near(a.field.charge, RIFT.field.cap);
  w.tickCount = RIFT.field.duration - 1;
  updateRift(w);
  assert.ok(a.field);
  w.tickCount++;
  updateRift(w);
  assert.ok(!a.field);
  near(rival.maxHp - rival.hp, 100 + RIFT.field.cap + RIFT.field.damage);
  assert.ok(!w.issueCommand('player', { type: 'field' }));
  updateRift(w);
  assert.equal(w.events.filter(e => e.type === 'release').length, 1);
});

test('矿车、工程师、飞行单位不计分；争夺冻结积分，转场立即按新区结算', () => {
  const w = match('river'), r = w.rift, [p, q] = r.sites;
  for (const type of ['harvester', 'engineer', 'ghost']) w.addUnit('player', type, p.x, p.y);
  updateRift(w);
  assert.equal(r.control, null);
  Object.assign(player(w), p);
  advance(w, TICK_RATE);
  assert.equal(r.score.player, TICK_RATE);
  Object.assign(enemy(w), { x: p.x + 3, y: p.y });
  w.tick();
  assert.equal(r.control, 'contested');
  assert.deepEqual(r.score, { player: TICK_RATE, enemy: 0 });
  w.tickCount = RIFT.rotation - 1;
  Object.assign(enemy(w), q);
  w.tick();
  assert.equal(r.index, 1);
  assert.equal(r.until, 2 * RIFT.rotation);
  assert.equal(r.control, 'enemy');
  assert.equal(r.score.enemy, 1);
  assert.equal(w.events.filter(e => e.type === 'shift').length, 1);
});

test('双方都能积分取胜，只结算一次，结束后拒绝技能和集结', () => {
  for (const side of ['player', 'enemy']) {
    const w = match(), r = w.rift;
    Object.assign(r.pilots[side].unit, r.sites[0]);
    r.score[side] = RIFT.goal - 1;
    advance(w, 5);
    w.checkWinner();
    assert.equal(w.winner, side);
    assert.equal(r.score[side], RIFT.goal);
    assert.equal(w.events.filter(e => e.type === (side === 'player' ? 'win' : 'lose')).length, 1);
    for (const type of ['contest', 'field', 'blink']) assert.ok(!w.issueCommand(side, { type }));
  }
});

test('瘫痪与阵亡不能施法；满 15 秒且仍有建造厂，才会在当前目标附近重返', () => {
  const w = match('river'), a = player(w);
  a.stun = 1;
  const cast = () => {
    assert.ok(!w.issueCommand('player', { type: 'field' }));
    assert.ok(!w.issueCommand('player', { type: 'blink', x: a.x + 1, y: a.y }));
  };
  cast();
  w.tickCount = RIFT.rotation - TICK_RATE;
  w.killEntity(a);
  cast();
  w.killEntity(enemy(w));
  w.killEntity(w.buildingsOf('enemy').find(b => b.type === 'yard'));
  advance(w, RIFT.respawn - 1);
  assert.ok(!player(w));
  w.tick();
  assert.notEqual(player(w).id, a.id);
  assert.ok(distance(player(w), w.rift.sites[1]) <= 8);
  assert.ok(!enemy(w));
});

test('AI 遵守首波倍率并在换区后重新集结', () => {
  for (const [diff, graceMul, seconds] of [['easy', 1, 8], ['normal', 1, 4], ['hard', 1, 2], ['normal', 1.6, 6.5]]) {
    const w = match(), ai = new Commander(w, 'enemy', diff, { graceMul });
    advance(w, seconds * TICK_RATE - 1, ai);
    assert.equal(enemy(w).order.type, 'idle');
    advance(w, 1, ai);
    assert.equal(enemy(w).riftIndex, 0);
    w.tickCount = RIFT.rotation - 15;
    advance(w, 15, ai);
    assert.equal(enemy(w).riftIndex, 1);
    assert.ok(distance(enemy(w).order, w.rift.sites[1]) <= RIFT.radius);
  }
});

test('两次同种子开局之间穿插其他对局，指令、经济、索敌和比分仍可复现', () => {
  function replay() {
    const w = match('maze'), ai = new Commander(w);
    for (let i = 0; i < RIFT.rotation + 150; i++) {
      if (i === 165 || i === RIFT.rotation) w.issueCommand('player', { type: 'contest' });
      if (i === 205) w.issueCommand('player', { type: 'field' });
      w.tick(); ai.tick();
    }
    return { entities: [...w.entities.values()], scores: w.rift.score, credits: w.credits, stats: w.stats, fog: w.fog };
  }
  const first = replay();
  advance(createSkirmish(44, 'plains'), 90);
  assert.deepEqual(replay(), first);
});

test('回斩：力场生效时回溯沿路径胶囊范围提前释放，命中中段敌人并产生残影与回斩飘字', () => {
  const w = match(), a = player(w);
  Object.assign(a, { x: 44.5, y: 48.5 });
  const mid = w.addUnit('enemy', 'tyrant', 47.5, 49.4);   // 距回溯线段 0.9 <= echoRadius(1.5)
  const out = w.addUnit('enemy', 'tyrant', 47.5, 51.2);   // 距回溯线段 2.7 > echoRadius(1.5)
  assert.ok(w.issueCommand('player', { type: 'blink', x: 50.5, y: 48.5 }));
  assert.ok(w.issueCommand('player', { type: 'field' }));
  applyDamage(w, a, 100, 'energy');
  const expectedDmg = RIFT.field.damage + a.field.charge;
  w.fx.length = 0;
  assert.ok(w.issueCommand('player', { type: 'blink' }));
  assert.equal(a.field, null);
  assert.equal(a.anchor, null);
  near(mid.maxHp - mid.hp, expectedDmg);
  near(out.maxHp - out.hp, 0);
  assert.ok(w.fx.some(f => f.type === 'beam' && f.echo));
  assert.ok(w.fx.some(f => f.type === 'ghost' && f.echo));
  assert.ok(w.fx.some(f => f.type === 'text' && f.text === '回斩 ×1'));
});

test('一键部署与增援自动跟随星核轮转；手动集结点和排队移动不受劫持', () => {
  const w = match('standard'), r = w.rift;
  assert.ok(w.issueCommand('player', { type: 'produce', item: 'barracks' }));
  advance(w, buildTicks(BUILDINGS.barracks) + 5);
  assert.equal(w.sides.player.placing, 'barracks');
  assert.ok(w.issueCommand('player', { type: 'placeNearBase' }));
  assert.equal(w.sides.player.placing, null);
  const bar = w.buildingsOf('player').find(b => b.type === 'barracks');
  assert.ok(bar?.rally?.followRift);
  const beforeIds = new Set(w.unitsOf('player').map(u => u.id));
  assert.ok(w.issueCommand('player', { type: 'produce', item: 'rifle' }));
  advance(w, buildTicks(UNITS.rifle) + 5);
  const rifle = w.unitsOf('player').find(u => u.type === 'rifle' && !beforeIds.has(u.id));
  assert.ok(rifle?.order?.followRift);
  // 换区后自动重定向到 B 区
  w.tickCount = RIFT.rotation - 1;
  w.tick();
  assert.equal(r.index, 1);
  near(bar.rally.x, r.sites[1].x);
  near(rifle.order.x, r.sites[1].x);
  // 手动改集结点后不再随换区变化
  w.issueCommand('player', { type: 'rally', id: bar.id, x: 18, y: 78 });
  assert.ok(!bar.rally.followRift);
  w.tickCount = 2 * RIFT.rotation - 1;
  w.tick();
  near(bar.rally.x, 18);
});

test('易主的生产建筑清除旧队列与手动集结点，恢复跟随星核', () => {
  for (const type of ['factory', 'barracks']) {
    const world = match(), rift = world.rift;
    const building = world.addBuilding('enemy', type, 8, 12);
    building.hp = 1;
    building.queue.push(type === 'factory' ? 'tyrant' : 'rifle');
    building.progress = 50;
    world.issueCommand('enemy', { type: 'rally', id: building.id, x: 2, y: 3 });
    const engineer = world.addUnit('player', 'engineer', building.x, building.ty - .5);
    world.issueCommand('player', { type: 'capture', ids: [engineer.id], targetId: building.id });
    world.updateCapture(engineer);
    assert.equal(building.side, 'player');
    assert.deepEqual(building.queue, []);
    assert.equal(building.progress, 0);
    assert.deepEqual(building.rally, { ...rift.sites[0], followRift: true });
    world.tickCount = rift.until - 1;
    world.tick();
    assert.deepEqual(building.rally, { ...rift.sites[1], followRift: true });
  }
});

test('星穹裂变终极技：充能校验、射程钳制、延迟引爆伤害瘫痪并急救友军', () => {
  const w = match(), r = w.rift, a = player(w);
  Object.assign(a, { x: 48.5, y: 48.5 });
  assert.equal(w.issueCommand('player', { type: 'nova', x: 50, y: 48.5 }), false);
  r.charge.player = RIFT.nova.maxCharge;
  const clamped = novaPoint(w, a, 70, 48.5);
  near(clamped.x, a.x + RIFT.nova.range);
  const foe = w.addUnit('enemy', 'tyrant', 52.5, 48.5);
  const ally = w.addUnit('player', 'cheetah', 52.0, 48.5);
  for (const u of w.entities.values()) if (u.kind === 'unit') u.cooldown = 999;
  ally.hp = 150;
  assert.ok(w.issueCommand('player', { type: 'nova', x: 52.5, y: 48.5 }));
  assert.equal(r.charge.player, 0);
  assert.equal(r.novas.length, 1);
  advance(w, RIFT.nova.delay - 1);
  near(foe.hp, foe.maxHp);
  w.tick();
  assert.equal(r.novas.length, 0);
  near(foe.maxHp - foe.hp, RIFT.nova.damage);
  assert.ok(foe.stun >= RIFT.nova.stun - 1);
  near(ally.hp, 150 + RIFT.nova.heal);
  assert.ok(w.fx.some(f => f.type === 'novaHit' && f.side === 'player'));
});

test('战术能量核：按时刷新、地面作战单位拾取获军费/充能/回血，非战斗或飞行单位不可拾取', () => {
  const w = match(), r = w.rift;
  w.tickCount = RIFT.orb.firstAt - 1;
  w.tick();
  assert.ok(r.orb);
  assert.ok(!w.isBlocked(Math.floor(r.orb.x), Math.floor(r.orb.y)));
  const ghost = w.addUnit('player', 'ghost', r.orb.x, r.orb.y);
  const harv = w.addUnit('player', 'harvester', r.orb.x, r.orb.y);
  w.tick();
  assert.ok(r.orb, '飞行与矿车不能拾取能量核');
  const ally = w.addUnit('player', 'cheetah', r.orb.x + 1.5, r.orb.y);
  ally.hp = 100;
  const credits0 = w.credits.player, charge0 = r.charge.player;
  Object.assign(player(w), { x: r.orb.x, y: r.orb.y });
  w.tick();
  assert.equal(r.orb, null);
  assert.equal(w.credits.player, credits0 + RIFT.orb.credits);
  assert.ok(r.charge.player >= charge0 + RIFT.orb.charge);
  near(ally.hp, 100 + RIFT.orb.heal);
  assert.equal(r.nextOrbAt, w.tickCount + RIFT.orb.interval);
  assert.ok(ghost && harv);
});

test('白隼击杀缩减冷却、击坠敌方指挥机悬赏与连杀播报', () => {
  const w = match(), a = player(w), b = enemy(w);
  a.blinkReady = w.tickCount + 200;
  a.fieldReady = w.tickCount + 200;
  const credits0 = w.credits.player;
  const grunt = w.addUnit('enemy', 'rifle', a.x + 1, a.y);
  w.killEntity(grunt, a);
  assert.equal(a.blinkReady, w.tickCount + 200 - RIFT.killCdRefund);
  assert.equal(a.fieldReady, w.tickCount + 200 - RIFT.killCdRefund);
  assert.ok(w.rift.charge.player >= RIFT.nova.killBonus);
  w.killEntity(b, a);
  assert.equal(w.credits.player, credits0 + RIFT.pilotBounty);
  const streakEv = w.events.find(e => e.type === 'streak');
  assert.ok(streakEv && streakEv.label.includes('双杀'));
});
