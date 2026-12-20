import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, T, TICK_RATE } from '../src/config.js';
import { AI_PERSONALITIES, Commander } from '../src/sim/ai.js';

test('AI 指挥官性格分配确定性 + 阵营英雄招募与敌方电台通讯', () => {
  const m1 = createMatch({ seed: 2901, map: 'standard', mode: GAME_MODES.classic });
  const m2 = createMatch({ seed: 2901, map: 'standard', mode: GAME_MODES.classic });
  const c1 = m1.commanders[0], c2 = m2.commanders[0];
  assert.equal(c1.personality.id, c2.personality.id, 'personality is deterministic by seed');
  assert.ok(AI_PERSONALITIES[m1.world.sides.enemy.personality], 'stored on seat for UI');

  // 满足雷达 + 兵营 + 资金条件 → 困难/普通 AI 主动招募阵营专属英雄沃尔科夫并触发敌军电台
  const w = m1.world;
  w.addBuilding('enemy', 'barracks', 74, 18);
  w.addBuilding('enemy', 'radar', 70, 18);
  w.credits.enemy = 4500;
  c1.timer = 14;
  c1.tick();
  const barracks = w.buildingsOf('enemy').find(b => b.type === 'barracks');
  assert.ok(barracks.queue.includes('volkov'), 'Soviet AI queues Volkov hero once radar & funds ready');
  assert.ok(w.events.some(e => e.type === 'characterComms' && e.speaker === 'enemy'), 'hero deployment emits rival comms');
});

test('AI 主动抢占城市路口堡垒 + 派喷火兵/狙击手定向反制清楼', () => {
  const m = createMatch({ seed: 2902, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'normal', { personality: 'guerrilla' });
  const eYard = w.buildingsOf('enemy')[0];
  const openBunker = w.addBuilding('neutral', 'bunker_civ', Math.floor(eYard.x - 6), Math.floor(eYard.y + 4));
  const r1 = w.addUnit('enemy', 'rifle', openBunker.x + 2, openBunker.y);
  const r2 = w.addUnit('enemy', 'rocket', openBunker.x + 3, openBunker.y);
  ai.manageUrbanGarrison();
  assert.equal(r1.order?.type, 'garrison', 'AI dispatches rifle to garrison open crossroads bunker');
  assert.equal(r2.order?.type, 'garrison', 'AI dispatches rocket trooper to garrison open bunker');

  // 敌方玩家占领另一座堡垒 → AI 派喷火兵定向进攻清楼
  const playerBunker = w.addBuilding('player', 'bunker_civ', Math.floor(eYard.x - 10), Math.floor(eYard.y + 8));
  playerBunker.garrison = [{ id: 9991, type: 'rifle', side: 'player', hp: 120, maxHp: 120, weapon: 'mg', cooldown: 0 }];
  const flamer = w.addUnit('enemy', 'flamer', playerBunker.x + 4, playerBunker.y);
  ai.garrisonCd = 0;
  ai.manageUrbanGarrison();
  assert.equal(flamer.order?.type, 'attack', 'AI dispatches flamer to clear hostile garrisoned bunker');
  assert.equal(flamer.targetId, playerBunker.id);
});

test('AI 两栖气垫登陆艇跨河偷袭：自动装兵、渡河、靠岸卸载并进攻敌后基地', () => {
  const m = createMatch({ seed: 2903, map: 'river', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'hard', { personality: 'guerrilla' });
  const hover = w.addUnit('enemy', 'hovercraft', 48.0, 42.5);
  const t1 = w.addUnit('enemy', 'tyrant', 47.0, 42.5);
  const t2 = w.addUnit('enemy', 'flamer', 49.0, 42.5);
  ai.manageAmphibiousRaid();
  assert.equal(t1.order?.type, 'embark', 'AI loads nearby tank into hovercraft');
  assert.equal(t2.order?.type, 'embark', 'AI loads nearby flamer into hovercraft');

  // 模拟已完成装载并渡过河道抵达南岸平地 (48, 53.5) → AI 自动卸载并发动突袭
  hover.cargo = [
    { id: t1.id, type: 'tyrant', side: 'enemy', hp: t1.hp, maxHp: t1.maxHp, weight: 2, level: 0, xp: 0, weapon: 'hcannon', dmgMul: 1 },
    { id: t2.id, type: 'flamer', side: 'enemy', hp: t2.hp, maxHp: t2.maxHp, weight: 1, level: 0, xp: 0, weapon: 'flameW', dmgMul: 1 },
  ];
  w.entities.delete(t1.id);
  w.entities.delete(t2.id);
  ai.manageAmphibiousRaid();
  assert.equal(ai.amphibState?.phase, 'crossing', 'loaded hovercraft starts river crossing');

  hover.x = 48.0; hover.y = 53.5;
  assert.notEqual(w.tileAt(48, 53), T.WATER);
  ai.manageAmphibiousRaid();
  assert.equal(hover.cargo.length, 0, 'hovercraft unloads raiders upon reaching far shore');
  const raiders = w.unitsOf('enemy').filter(u => u.order?.type === 'attackmove');
  assert.ok(raiders.length >= 2, 'unloaded raiders immediately attack-move enemy rear base');
  assert.ok(w.events.some(e => e.type === 'characterComms' && e.speaker === 'enemy'), 'amphibious landing triggers rival taunt');
});

test('AI 工程兵主动打捞高价值残骸 + 重坦残血挨打放烟幕 + 进攻中躲避超武/巡航导弹 + 简单难度保留新手保护', () => {
  const m = createMatch({ seed: 2904, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'normal', { personality: 'iron' });

  // 1) 残骸打捞
  const eng = w.addUnit('enemy', 'engineer', 50, 50);
  w.wrecks.push({ id: 701, x: 56, y: 50, unitType: 'apoc', side: 'player', value: 420, ttl: 600, max: 1080 });
  // 清除中立据点以便测试工程师转向残骸打捞
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'building' && (e.type === 'outpost' || e.type === 'derrick' || e.type === 'uplink' || e.type === 'hospital')) w.entities.delete(e.id);
  }
  ai.tryCapture();
  assert.equal(eng.order?.type, 'move', 'idle AI engineer moves to salvage nearby high-value wreck');
  assert.equal(Math.round(eng.order.x), 56);

  // 2) 重坦受损挨打释放战术烟幕
  const tank = w.addUnit('enemy', 'tyrant', 40, 40);
  tank.hp = tank.maxHp * 0.42;
  tank.flash = 4;
  ai.manageTacticalSmoke();
  assert.ok(w.smokeClouds.length >= 1, 'wounded heavy AI tank deploys tactical smoke under fire');

  // 3) 进攻态同样躲避高爆巡航导弹预警
  tank.order = { type: 'attack', targetId: 99999 };
  w.projectiles.push({ x: 32, y: 40, tx: 40.2, ty: 40.1, weapon: 'cruise', side: 'player', speed: 0.3 });
  ai.dodgeCd = 0;
  ai.dodgeSuper();
  assert.equal(tank.order?.type, 'move', 'attacking AI unit still evades incoming cruise missile impact');

  // 4) 简单难度保留新手保护（不放烟幕、不偷渡抢滩）
  const easyMatch = createMatch({ seed: 2905, map: 'river', mode: GAME_MODES.classic });
  const easyAi = new Commander(easyMatch.world, 'enemy', 'easy');
  const eTank = easyMatch.world.addUnit('enemy', 'tyrant', 40, 40);
  eTank.hp = eTank.maxHp * 0.35; eTank.flash = 4;
  easyAi.manageTacticalSmoke();
  assert.equal(easyMatch.world.smokeClouds.length, 0, 'easy AI keeps smoke micro disabled for beginners');
});
