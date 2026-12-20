// M5 玩法爽点闭环自动化测试：补给箱、4 兵种特性、4 项指挥官技能、星核三选一模组、确定性与红蓝阵营直选

import assert from 'node:assert/strict';
import test from 'node:test';
import { CRATES, GAME_MODES, POWERS, RIFT, RIFT_MODULES, TICK_RATE, UNIT_SKILLS, WEAPONS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { applyDamage, effectiveCooldown, effectiveRange } from '../src/sim/combat.js';
import { applyCrateReward, factionPowers } from '../src/sim/powers.js';
import { hasRiftModule } from '../src/sim/rift.js';
import { presetSeats } from '../src/sim/roster.js';
import { Commander } from '../src/sim/ai.js';

function redPlayerSeats() {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[0].color = 'enemy';
  seats[1].faction = 'player';
  seats[1].color = 'player';
  return seats;
}

test('M5 补给箱：经典模式 40s 首次对称空投，星核模式不投放，超时自动清理', () => {
  const classic = createSkirmish(50501, 'standard', GAME_MODES.classic);
  const rift = createSkirmish(50501, 'standard', GAME_MODES.rift);
  for (let i = 0; i < CRATES.firstAt + 5; i++) {
    classic.tick();
    rift.tick();
  }
  assert.equal(rift.crates.length, 0, '星核模式不应投放经典补给箱');
  assert.equal(classic.crates.length, 2, '经典模式 40s 应投放一对对称补给箱');
  const [a, b] = classic.crates;
  assert.ok(Math.abs((a.x + b.x) - classic.w) <= 6 && Math.abs((a.y + b.y) - classic.h) <= 6, '补给箱需近似中心对称');
  // 过期清理
  for (let i = 0; i < CRATES.dropTicks + CRATES.lifeTicks + 5; i++) classic.tick();
  assert.ok(classic.crates.every(c => c.id !== a.id && c.id !== b.id), '超时未拾取补给箱应清理');
});

test('M5 补给箱：四种奖励（资金 / 老兵急救 / 装甲增援 / 超频 15s）均准确生效', () => {
  const w = createSkirmish(50502, 'plains', GAME_MODES.classic);
  const picker = w.addUnit('player', 'cheetah', 48.5, 48.5);
  const crate = { id: 99, x: 48.5, y: 48.5, drop: 0 };

  // 0: 资金 +$500
  const c0 = w.credits.player;
  applyCrateReward(w, picker, crate, 0);
  assert.equal(w.credits.player, c0 + CRATES.credits);

  // 1: 老兵晋升 + 周边急救
  picker.hp = 120;
  const lvl0 = picker.level;
  applyCrateReward(w, picker, crate, 1);
  assert.ok(picker.level > lvl0 && picker.hp > 120, `level=${picker.level} hp=${picker.hp}`);

  // 2: 空降装甲增援（蓝军猎豹）
  const beforeTanks = w.unitsOf('player').filter(u => u.type === 'cheetah').length;
  applyCrateReward(w, picker, crate, 2);
  const afterTanks = w.unitsOf('player').filter(u => u.type === 'cheetah').length;
  assert.equal(afterTanks, beforeTanks + 1);

  // 3: 武器超频 15s（攻速与移速提升）
  const baseCd = effectiveCooldown(w, picker, WEAPONS[picker.weapon]);
  applyCrateReward(w, picker, crate, 3);
  assert.equal(picker.overclock, CRATES.overclockTicks);
  const ocCd = effectiveCooldown(w, picker, WEAPONS[picker.weapon]);
  assert.ok(ocCd < baseCd, `超频冷却应下降 ${baseCd} -> ${ocCd}`);
});

test('M5 兵种特性 1：雷霆火箭炮与长剑导弹车按 D 架设（射程 +2.5、装填 -20%、移动自动收起）', () => {
  const w = createSkirmish(50503, 'plains', GAME_MODES.classic);
  for (const type of ['mlrs', 'longsword']) {
    const u = w.addUnit('player', type, 40.5, 50.5);
    const wep = WEAPONS[u.weapon];
    const r0 = effectiveRange(u, wep);
    const cd0 = effectiveCooldown(w, u, wep);

    w.issueCommand('player', { type: 'deploy', ids: [u.id] });
    assert.equal(u.sieged, true);
    assert.equal(effectiveRange(u, wep), r0 + UNIT_SKILLS.siege.rangeBonus);
    assert.equal(effectiveCooldown(w, u, wep), Math.round(cd0 * UNIT_SKILLS.siege.cdMul));

    // 显式移动自动收起支架，不卡壳
    w.issueCommand('player', { type: 'move', ids: [u.id], x: 45, y: 50 });
    assert.equal(u.sieged, false);
  }
});

test('M5 兵种特性 2：幻影坦克隐形首击触发 150% 伏击暴击，现形后回归普通伤害', () => {
  const w = createSkirmish(50504, 'plains', GAME_MODES.classic);
  const mir = w.addUnit('player', 'mirage', 40.5, 40.5);
  const t1 = w.addUnit('enemy', 'tyrant', 45.5, 40.5);
  t1.order = { type: 'hold', x: t1.x, y: t1.y };
  mir.order = { type: 'attack', targetId: t1.id };
  mir.targetId = t1.id;
  const hp0 = t1.hp;
  // 推进至开出第一枪（隐形伏击）
  for (let i = 0; i < 15 && t1.hp === hp0; i++) w.tick();
  const ambushDmg = hp0 - t1.hp;
  assert.ok(Math.abs(ambushDmg - WEAPONS.mirageW.dmg * UNIT_SKILLS.mirage.ambushMul) < 0.5,
    `首击伏击应为 1.5x 伤害，实际=${ambushDmg}`);
  assert.ok(mir.cloak > 0, '开火后应现形');

  // 现形期间打第二枪（普通 1.0x）
  const hp1 = t1.hp;
  mir.cooldown = 0;
  w.tick();
  const normalDmg = hp1 - t1.hp;
  assert.ok(Math.abs(normalDmg - WEAPONS.mirageW.dmg) < 0.5, `现形后续射击应为 1.0x，实际=${normalDmg}`);
});

test('M5 兵种特性 3：泰坦 250 偏导护盾优先承伤，脱战 5s 自动回充', () => {
  const w = createSkirmish(50505, 'plains', GAME_MODES.classic);
  const titan = w.addUnit('player', 'titan', 40.5, 40.5);
  assert.equal(titan.shield, UNIT_SKILLS.titan.maxShield);
  const hp0 = titan.hp;

  applyDamage(w, titan, 150, 'shell', null);
  assert.equal(titan.hp, hp0, '护盾未破前本体不应扣血');
  assert.equal(titan.shield, 100);

  // 再吃 200 伤害：剩余 100 护盾全破，本体扣 100
  applyDamage(w, titan, 200, 'shell', null);
  assert.equal(titan.shield, 0);
  assert.equal(titan.hp, hp0 - 100);

  // 脱战 4s 内不回充，5s 后开始按 25/s 回充
  for (let i = 0; i < 4 * TICK_RATE; i++) w.tick();
  assert.equal(titan.shield, 0);
  for (let i = 0; i < 3 * TICK_RATE; i++) w.tick();
  assert.ok(titan.shield > 40, `脱战超过 5s 护盾应回充，当前=${titan.shield}`);
});

test('M5 兵种特性 4：基洛夫对建筑造成 135% 伤害且升空触发全图警报', () => {
  const w = createSkirmish(50506, 'plains', GAME_MODES.classic);
  const kirov = w.addUnit('enemy', 'kirov', 48.5, 48.5);
  const bld = w.addBuilding('player', 'power', 50, 50);
  const hp0 = bld.hp;
  applyDamage(w, bld, 100, 'shell', kirov);
  assert.ok(Math.abs((hp0 - bld.hp) - 100 * UNIT_SKILLS.kirov.buildingMul) < 0.5, `建筑伤害=${hp0 - bld.hp}`);

  // 生产完成播报全图警报
  const fac = w.addBuilding('enemy', 'factory', 70, 20);
  fac.queue.push('kirov');
  fac.progress = 99999;
  w.messages.length = 0;
  w.events.length = 0;
  w.updateProduction(fac);
  assert.ok(w.events.some(e => e.type === 'kirovAlert'), '敌方基洛夫升空应触发 kirovAlert');
  assert.ok(w.messages.some(m => m.text.includes('基洛夫')), '应向玩家广播基洛夫警告');
});

test('M5 指挥官支援技能：蓝军卫星扫描/电磁脉冲与红军前沿空降/战术铁幕', () => {
  // 蓝军测试
  const wBlue = createSkirmish(50507, 'plains', GAME_MODES.classic);
  assert.deepEqual(factionPowers('player').map(p => p.id), ['scan', 'emp', 'airstrike']);
  wBlue.powerCd.player.scan = 0;
  wBlue.powerCd.player.emp = 0;

  // 禁止跨阵营施放
  assert.equal(wBlue.issueCommand('player', { type: 'power', power: 'paradrop', x: 48, y: 48 }), false);

  // 卫星扫描：揭开迷雾 + 反隐
  const enemyMir = wBlue.addUnit('enemy', 'mirage', 75.5, 22.5);
  enemyMir.cloak = 0;
  assert.equal(wBlue.issueCommand('player', { type: 'power', power: 'scan', x: 75.5, y: 22.5 }), true);
  assert.equal(wBlue.fog[wBlue.idx(75, 22)], 2, '扫描区视野应为可见(2)');
  assert.ok(enemyMir.cloak > 0, '扫描区隐形单位应现形');

  // 电磁脉冲：瘫痪载具与炮塔 3.5s 并清除泰坦护盾
  const eTitan = wBlue.addUnit('enemy', 'titan', 52.5, 48.5);
  const eLaser = wBlue.addBuilding('enemy', 'laser', 54, 48);
  const eRifle = wBlue.addUnit('enemy', 'rifle', 53.5, 48.5);
  assert.equal(wBlue.issueCommand('player', { type: 'power', power: 'emp', x: 53, y: 48.5 }), true);
  assert.equal(eTitan.stun, POWERS.emp.stun);
  assert.equal(eTitan.shield, 0, 'EMP 应清除能量护盾');
  assert.equal(eLaser.stun, POWERS.emp.stun, 'EMP 应瘫痪防御塔');
  assert.equal(eRifle.stun || 0, 0, 'EMP 不瘫痪步兵');

  // 红军测试（玩家直选红军阵营）
  const wRed = createSkirmish(50508, 'plains', GAME_MODES.classic, redPlayerSeats());
  assert.equal(wRed.sides.player.faction, 'enemy');
  assert.deepEqual(factionPowers(wRed.sides.player.faction).map(p => p.id), ['paradrop', 'ironcurtain', 'barrage']);
  wRed.powerCd.player.paradrop = 0;
  wRed.powerCd.player.ironcurtain = 0;

  // 前沿空降：4 突击兵 + 2 火箭兵
  const inf0 = wRed.unitsOf('player').filter(u => u.type === 'rifle' || u.type === 'rocket').length;
  assert.equal(wRed.issueCommand('player', { type: 'power', power: 'paradrop', x: 48.5, y: 48.5 }), true);
  const inf1 = wRed.unitsOf('player').filter(u => u.type === 'rifle' || u.type === 'rocket').length;
  assert.equal(inf1 - inf0, 6, '前沿空降应投放 6 名步兵');

  // 战术铁幕：范围内友方载具 4s 减伤 70%
  const redTank = wRed.addUnit('player', 'tyrant', 40.5, 40.5);
  assert.equal(wRed.issueCommand('player', { type: 'power', power: 'ironcurtain', x: 40.5, y: 40.5 }), true);
  assert.equal(redTank.ironCurtain, POWERS.ironcurtain.duration);
  const hp0 = redTank.hp;
  applyDamage(wRed, redTank, 100, 'shell', null);
  assert.ok(Math.abs((hp0 - redTank.hp) - 30) < 0.5, `铁幕期间 100 伤害应只扣 30，实际=${hp0 - redTank.hp}`);
});

test('M5 星核模式白隼战术模组三选一：20/45 分解锁且 6 种模组效果全部生效', () => {
  const w = createSkirmish(50509, 'standard', GAME_MODES.rift);
  // 推进至 20 分触发第一阶段三选一
  w.rift.score.player = RIFT_MODULES.thresholds[0];
  w.tick();
  const offer1 = w.rift.pendingModule.player;
  assert.ok(offer1 && offer1.choices.length === 3 && new Set(offer1.choices).size === 3, '20 分应弹出 3 张不重复模组卡');
  assert.equal(w.issueCommand('player', { type: 'pickModule', id: offer1.choices[0] }), true);
  assert.equal(w.rift.pendingModule.player, null);
  assert.ok(hasRiftModule(w, 'player', offer1.choices[0]));

  // 推进至 45 分触发第二阶段三选一且不包含已选模组
  w.rift.score.player = RIFT_MODULES.thresholds[1];
  w.tick();
  const offer2 = w.rift.pendingModule.player;
  assert.ok(offer2 && offer2.choices.length === 3 && !offer2.choices.includes(offer1.choices[0]), '45 分不应重复已装备模组');

  // 独立验证 6 项核心模组效果
  // 1. doubleBlink: 连续折跃 2 次
  const w1 = createSkirmish(50510, 'plains', GAME_MODES.rift);
  w1.issueCommand('player', { type: 'pickModule', id: 'doubleBlink' });
  const h1 = w1.rift.pilots.player.unit;
  assert.equal(h1.blinkCharges, 2);
  assert.equal(w1.issueCommand('player', { type: 'blink', x: h1.x + 3, y: h1.y }), true);
  h1.anchor = null; // 清除回溯态测试第二层充能立即折跃
  assert.equal(w1.issueCommand('player', { type: 'blink', x: h1.x + 3, y: h1.y }), true);
  assert.equal(h1.blinkCharges, 0);

  // 2 & 3. fieldStun + fieldHeal: 力场结束击晕敌人并治疗友军
  const w2 = createSkirmish(50511, 'plains', GAME_MODES.rift);
  w2.issueCommand('player', { type: 'pickModule', id: 'fieldStun' });
  w2.issueCommand('player', { type: 'pickModule', id: 'fieldHeal' });
  const h2 = w2.rift.pilots.player.unit;
  const ally = w2.addUnit('player', 'cheetah', h2.x + 1, h2.y);
  const foe = w2.addUnit('enemy', 'tyrant', h2.x + 1.5, h2.y);
  ally.hp = 200;
  w2.issueCommand('player', { type: 'field' });
  h2.field.charge = 120;
  h2.field.until = w2.tickCount + 1;
  w2.tick();
  assert.ok(foe.stun >= 30, `震荡力场应击晕敌人，stun=${foe.stun}`);
  assert.ok(ally.hp > 240, `纳米力场应治疗友军，hp=${ally.hp}`);

  // 4. novaBurn: 裂变落地残留灼烧区持续掉血
  const w3 = createSkirmish(50512, 'plains', GAME_MODES.rift);
  w3.issueCommand('player', { type: 'pickModule', id: 'novaBurn' });
  const h3 = w3.rift.pilots.player.unit;
  w3.rift.charge.player = RIFT.nova.maxCharge;
  assert.equal(w3.issueCommand('player', { type: 'nova', x: h3.x + 2, y: h3.y }), true);
  for (let i = 0; i < RIFT.nova.delay + 2; i++) w3.tick();
  assert.equal(w3.rift.burnZones.length, 1, '余烬裂变应生成 5s 灼烧区');

  // 5 & 6. fireAura + overcharge
  const w4 = createSkirmish(50513, 'plains', GAME_MODES.rift);
  const h4 = w4.rift.pilots.player.unit;
  const mate = w4.addUnit('player', 'cheetah', h4.x + 2, h4.y);
  const baseCd = effectiveCooldown(w4, mate, WEAPONS[mate.weapon]);
  w4.issueCommand('player', { type: 'pickModule', id: 'fireAura' });
  assert.ok(effectiveCooldown(w4, mate, WEAPONS[mate.weapon]) < baseCd, '指挥光环应提升周边友军攻速');
  w4.issueCommand('player', { type: 'pickModule', id: 'overcharge' });
  w4.issueCommand('player', { type: 'field' });
  assert.ok((h4.fieldReady - w4.tickCount) < RIFT.field.cooldown, '疾速充能应缩短技能冷却');
});

test('M5 确定性校验：同种子对局经补给箱与指挥官技能演化完全一致', () => {
  const run = () => {
    const w = createSkirmish(50599, 'standard', GAME_MODES.classic);
    const ais = ['player', 'enemy'].map(side => new Commander(w, side, 'normal'));
    for (let i = 0; i < 3600 && !w.winner; i++) {
      w.tick();
      for (const ai of ais) ai.tick();
      w.events.length = w.messages.length = 0;
    }
    return {
      credits: w.credits,
      crates: w.crates,
      stats: w.stats,
      entities: w.entities.size,
    };
  };
  assert.deepEqual(run(), run(), '同种子双跑状态必须逐字一致');
});

test('M5 大厅阵营直选：切换红/蓝军自动互换 1v1 对手与涂装且通过席位校验', async () => {
  const { resolveSeats } = await import('../src/sim/roster.js');
  const { setupLobby } = await import('../src/render/lobby.js');
  const noop = () => {};
  const fakeEl = () => ({ value: '', checked: false, innerHTML: '', textContent: '', disabled: false, showModal: noop, close: noop, querySelectorAll: () => [], querySelector: () => ({ focus: noop }) });
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: fakeEl };
  try {
    const lobby = setupLobby(noop);
    assert.equal(lobby.seats[0].faction, 'player');
    assert.equal(lobby.seats[0].color, 'player');
    lobby.setFaction('enemy');
    assert.equal(lobby.seats[0].faction, 'enemy');
    assert.equal(lobby.seats[0].color, 'enemy');
    assert.equal(lobby.seats[1].faction, 'player');
    assert.equal(lobby.seats[1].color, 'player');
    const resolved = resolveSeats(lobby.seats);
    assert.equal(resolved[0].faction, 'enemy');
    assert.equal(resolved[0].color, 'enemy');
    lobby.setFaction('player');
    assert.equal(lobby.seats[0].faction, 'player');
    assert.equal(lobby.seats[0].color, 'player');
  } finally {
    globalThis.document = prevDoc;
  }
});
