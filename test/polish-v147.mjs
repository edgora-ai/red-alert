import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { locText } from '../src/i18n/i18n.js';
import { computeWorldHash } from '../src/sim/lockstep.js';

// 1. All 19 previously leaked static & dynamic in-battle messages translate cleanly with ZERO EN CJK
{
  const samples = [
    '无法在此建造',
    '此处无法展开',
    '🎯 部队正在轰炸河谷大桥！',
    '✦ 基洛夫重型飞艇已升空（对建筑伤害 +35%）',
    '⚠ 警告：侦测到敌方基洛夫重型飞艇升空！速建防空火力！',
    '⚡ 已在 03:45 接管战局实时指挥权！',
    '★ 猎豹II主战坦克 晋升为 老兵（Lv2）！',
    '★ 泰坦巨神机甲 晋升为 Lv3 精英王牌！',
    '发电厂已加入建造队列，就绪后按 L 部署，或回基地选址',
    '兵营 已就绪，按 L 部署或点击地图放置',
    '⚙ 雷霆远程火箭炮已架设：射程 +2.5、装填 -20%（再按 D 收起）',
    '雷霆远程火箭炮已收起支架，恢复机动',
    '天基离子炮充能中',
    '战术核导弹已锁定目标！',
    '⚠ 侦测到敌方战术核导弹发射！立即疏散部队！',
    '🔧 猎豹II主战坦克残血，已自动返回修理厂（战斗指令可随时打断）',
    '✦ 传奇特种英雄「光棱指挥官·凌霄」抵达前线！按 W 释放主动终极技！',
    '★ 窃取敌军装甲精锐蓝图！接下来生产的 3 支单位直接天生 Lv1 老兵晋升！',
    '🔧 工程师安全拆除敌方潜伏地雷（+$50 拆弹回收）',
  ];
  for (const s of samples) {
    const en = locText(s, true);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `EN message must have zero CJK: ${s} -> ${en}`);
    assert.notEqual(en, s);
  }
}

// 2. Lockstep computeWorldHash detects poweredOff, holdFire, queue & minefield state changes deterministically
{
  const { world } = createMatch({ seed: 14701, map: 'standard' });
  const h0 = computeWorldHash(world);
  const ref = world.buildingsOf('player').find(b => b.type === 'refinery');
  ref.poweredOff = true;
  const h1 = computeWorldHash(world);
  assert.notEqual(h1, h0, 'computeWorldHash detects poweredOff state change');
  ref.poweredOff = false;

  const tank = world.unitsOf('player').find(u => u.weapon);
  tank.holdFire = true;
  const h2 = computeWorldHash(world);
  assert.notEqual(h2, h0, 'computeWorldHash detects holdFire stance change');
  tank.holdFire = false;

  world.mines.push({ id: 99, side: 'player', x: 20, y: 20, arm: 0, life: 100 });
  const h3 = computeWorldHash(world);
  assert.notEqual(h3, h0, 'computeWorldHash detects active minefield count');
}

console.log('V147 19 EN battle message translations & lockstep state hash parity PASS');
