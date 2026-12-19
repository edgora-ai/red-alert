// 英雄级模型与史诗玩法闭环自动化测试：终极主动大招、双阵营超级武器分化、基洛夫坠毁巨爆、轨道空投舱与「机甲决战」模式

import assert from 'node:assert/strict';
import test from 'node:test';
import { ECON, GAME_MODES, HERO_SKILLS, TICK_RATE, UNIT_SKILLS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { applyDamage } from '../src/sim/combat.js';
import { presetSeats } from '../src/sim/roster.js';

function redPlayerSeats() {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[0].color = 'enemy';
  seats[1].faction = 'player';
  seats[1].color = 'player';
  return seats;
}

test('英雄主动技 1：泰坦「电磁贯穿炮」直线贯穿多目标高伤并附加瘫痪，触发冷却与 railbeam 特效', () => {
  const w = createSkirmish(60601, 'plains', GAME_MODES.classic);
  const titan = w.addUnit('player', 'titan', 40.5, 48.5);
  const foe1 = w.addUnit('enemy', 'tyrant', 44.5, 48.5);
  const foe2 = w.addUnit('enemy', 'tyrant', 49.5, 48.5);
  const sideFoe = w.addUnit('enemy', 'tyrant', 45.5, 56.5); // 线外不受伤
  const hp1 = foe1.hp, hp2 = foe2.hp, hpSide = sideFoe.hp;

  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [titan.id], x: 52, y: 48.5 }), true);
  assert.ok(foe1.hp < hp1 && foe2.hp < hp2, '直线沿途两辆敌坦都应吃到电磁贯穿伤害');
  assert.equal(sideFoe.hp, hpSide, '光束线外单位不应受伤');
  assert.ok(foe1.stun >= HERO_SKILLS.titan.stun && foe2.stun >= HERO_SKILLS.titan.stun, '命中目标应附加 EMP 瘫痪');
  assert.equal(titan.skillCd, HERO_SKILLS.titan.cooldown);
  assert.ok(w.fx.some(f => f.type === 'railbeam'), '应产出 railbeam 3D 光束特效');
  // 冷却中再次释放应拒绝
  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [titan.id], x: 52, y: 48.5 }), false);
});

test('英雄主动技 2：天启「聚变冲锋」获得 55% 减伤、75% 提速并对周身持续碾压撞击', () => {
  const w = createSkirmish(60602, 'plains', GAME_MODES.classic, redPlayerSeats());
  const apoc = w.addUnit('player', 'apoc', 46.5, 48.5);
  const victim = w.addUnit('enemy', 'cheetah', 48.0, 48.5);
  const attacker = w.addUnit('enemy', 'cheetah', 52.5, 48.5);
  const victimHp0 = victim.hp;

  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [apoc.id] }), true);
  assert.equal(apoc.juggernaut, HERO_SKILLS.apoc.duration);
  assert.ok(victim.hp < victimHp0, '启动聚变冲锋应立即造成周身震荡伤害');

  // 减伤验证（×0.45）
  const apocHp0 = apoc.hp;
  applyDamage(w, apoc, 200, 'shell', attacker);
  const taken = apocHp0 - apoc.hp;
  assert.ok(taken > 0 && taken <= 105, `聚变冲锋减伤后受击应约 90，实际 ${taken}`);

  // 持续 12 tick 再次触发碾压伤害
  const vHpMid = victim.hp;
  for (let i = 0; i < 15; i++) w.tick();
  assert.ok(victim.dead || victim.hp < vHpMid, '聚变冲锋持续期间应周期碾压附近敌军');
});

test('英雄主动技 3：空天航母「蜂群突袭」瞬间 6 连集中俯冲打击，产出 swarmBeam 特效', () => {
  const w = createSkirmish(60603, 'plains', GAME_MODES.classic, redPlayerSeats());
  const carrier = w.addUnit('player', 'carrier', 46.5, 48.5);
  const foeA = w.addUnit('enemy', 'titan', 51.5, 48.5);
  const foeB = w.addUnit('enemy', 'cheetah', 52.5, 49.5);
  const sum0 = foeA.hp + foeA.shield + foeB.hp;

  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [carrier.id] }), true);
  const sum1 = foeA.hp + foeA.shield + foeB.hp;
  assert.ok(sum1 < sum0 - 300, `6 连蜂群齐射应造成高额总伤，实际削减 ${sum0 - sum1}`);
  const beams = w.fx.filter(f => f.type === 'swarmBeam');
  assert.equal(beams.length, HERO_SKILLS.carrier.strikes);
  assert.equal(carrier.skillCd, HERO_SKILLS.carrier.cooldown);
});

test('双阵营超级武器分化：蓝军「天基离子炮」EMP 瘫痪 + ionHit；红军「战术核导弹」蘑菇云 nukeHit + 辐射区持续掉血', () => {
  // 蓝军天基离子炮
  const wb = createSkirmish(60604, 'plains', GAME_MODES.classic);
  wb.upgrades.player.owned.add('super');
  wb.superCd.player = 0;
  const tank = wb.addUnit('enemy', 'apoc', 52.5, 48.5); // 厚血可在 4.0 格边缘存活
  tank.hp = 2000;
  assert.equal(wb.issueCommand('player', { type: 'superstrike', x: 50, y: 48.5 }), true);
  assert.ok(wb.fx.some(f => f.type === 'ionAim'), '蓝军超武应发射 ionAim');
  for (let i = 0; i < ECON.super.delay + 2; i++) wb.tick();
  assert.ok(wb.fx.some(f => f.type === 'ionHit'), '蓝军超武落点应产生 ionHit 巨型离子柱');
  assert.ok(tank.stun > 0, '天基离子炮幸存单位应被 EMP 瘫痪');

  // 红军战术核导弹 + 辐射区持续掉血
  const wr = createSkirmish(60605, 'plains', GAME_MODES.classic, redPlayerSeats());
  wr.upgrades.player.owned.add('super');
  wr.superCd.player = 0;
  assert.equal(wr.issueCommand('player', { type: 'superstrike', x: 50, y: 48.5 }), true);
  assert.ok(wr.fx.some(f => f.type === 'nukeAim'), '红军超武应发射 nukeAim 核弹头');
  for (let i = 0; i < ECON.super.delay + 1; i++) wr.tick();
  assert.ok(wr.fx.some(f => f.type === 'nukeHit'), '红军超武落点应产生 3D 蘑菇云 nukeHit');
  assert.equal(wr.fallouts.length, 1, '核爆后应留下持久辐射区');
  const lateUnit = wr.addUnit('enemy', 'titan', 50.5, 48.5);
  lateUnit.shield = 0;
  const hpBefore = lateUnit.hp;
  for (let i = 0; i < 32; i++) wr.tick();
  assert.ok(lateUnit.hp < hpBefore, '进入核辐射沾染区的敌军应持续受到辐射灼伤');
});

test('基洛夫坠毁巨爆与重坦殉爆炮塔飞天：击毁基洛夫触发 kirovCrash + 360 范围毁伤', () => {
  const w = createSkirmish(60606, 'plains', GAME_MODES.classic);
  const kirov = w.addUnit('enemy', 'kirov', 48.5, 48.5);
  const nearPlayer = w.addUnit('player', 'cheetah', 49.5, 48.5);
  const hp0 = nearPlayer.hp;
  w.killEntity(kirov);
  assert.ok(w.fx.some(f => f.type === 'kirovCrash'), '基洛夫被击落应触发 kirovCrash 坠毁演出');
  assert.ok(nearPlayer.dead || nearPlayer.hp < hp0 - 150, `基洛夫坠毁应重创周边敌军 (crashDmg=${UNIT_SKILLS.kirov.crashDmg})`);

  // 重坦阵亡触发炮塔殉爆飞天
  const heavyTank = w.addUnit('enemy', 'tyrant', 42.5, 42.5);
  w.killEntity(heavyTank);
  assert.ok(w.fx.some(f => f.type === 'turretPop'), '重型战车击毁应产出 turretPop 炮塔飞天特效');
});

test('英雄主动技 4：基洛夫「地狱毯式轰炸」沿航向 5 连爆破与燃烧残焰，老兵英雄大招冷却缩减 25%', () => {
  const w = createSkirmish(60607, 'plains', GAME_MODES.classic, redPlayerSeats());
  const kirov = w.addUnit('player', 'kirov', 42.5, 48.5);
  kirov.level = 1; // 老兵解锁 -25% 终极冷却
  const foeA = w.addUnit('enemy', 'cheetah', 44.0, 48.5);
  const foeB = w.addUnit('enemy', 'cheetah', 47.0, 48.5);
  const hpA0 = foeA.hp, hpB0 = foeB.hp;

  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [kirov.id], x: 52, y: 48.5 }), true);
  assert.ok(foeA.hp < hpA0 && foeB.hp < hpB0, '毯式轰炸带沿途两辆敌坦都应受到高爆轰炸伤害');
  assert.equal(w.fx.filter(f => f.type === 'carpetFlame').length, HERO_SKILLS.kirov.bombs);
  assert.equal(kirov.skillCd, Math.round(HERO_SKILLS.kirov.cooldown * 0.75), '老兵英雄主动技冷却应缩减 25%');
});

test('玩法模式「机甲决战 · APEX」：全科技就位、旗舰轨道空投落地、45s 超武解禁且 AI 对战确定性可复现', () => {
  const runApex = () => {
    const m = createMatch({ seed: 60699, map: 'plains', mode: GAME_MODES.apex, seats: presetSeats(2, false, 'normal', true) });
    const w = m.world;
    assert.ok(w.credits.player >= 10000 && w.credits.enemy >= 10000);
    assert.ok(w.upgrades.player.owned.has('super') && w.upgrades.enemy.owned.has('super'));
    assert.equal(w.superCd.player, 45 * TICK_RATE);
    assert.ok(w.unitsOf('player').some(u => u.type === 'titan' && u.dropPod > 0), '蓝军开局应轨道空投泰坦机甲');
    assert.ok(w.unitsOf('enemy').some(u => u.type === 'apoc' && u.dropPod > 0), '红军开局应轨道空投天启重坦');
    assert.ok(w.unitsOf('enemy').some(u => u.type === 'carrier'), '红军开局应配置空天航母');
    for (let i = 0; i < 60; i++) m.tick();
    assert.ok(w.fx.some(f => f.type === 'podLand') || w.unitsOf('player').every(u => !(u.dropPod > 0)), '轨道空投舱应在 2s 内全部触地');
    return `${w.tickCount}:${w.entities.size}:${Math.round(w.credits.player)}:${Math.round(w.credits.enemy)}`;
  };
  assert.equal(runApex(), runApex(), '同种子 APEX 机甲决战应完全确定性可复现');
});
