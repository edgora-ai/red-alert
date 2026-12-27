// PR #21 物理打击手感与建筑机械展开特效（重坦碾压、1.45× 侧背暴击、爆炸击退、0.8s 建筑展开与旗舰解体）验证测试

import test from 'node:test';
import assert from 'node:assert/strict';
import { T, WEAPONS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { applyDamage, splashDamage } from '../src/sim/combat.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { locText, setLang } from '../src/i18n/i18n.js';

function clearArena(w, cx = 48, cy = 48, r = 7) {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const i = w.idx(x, y);
      w.tiles[i] = T.GRASS;
      w.ore[i] = 0;
      w.bgrid[i] = -1;
    }
  }
}

test('重型履带战车行进中直接碾压敌方步兵，且绝不误碾友军步兵', () => {
  const w = createSkirmish(2333, 'plains');
  clearArena(w, 48, 48);
  const tank = w.addUnit('player', 'cheetah', 44.5, 48.5);
  const allyInf = w.addUnit('player', 'rifle', 46.5, 48.5);
  const foeInf = w.addUnit('enemy', 'rifle', 48.5, 48.5);
  allyInf.order = { type: 'hold', x: allyInf.x, y: allyInf.y };
  foeInf.order = { type: 'hold', x: foeInf.x, y: foeInf.y };

  const kills0 = w.stats.player.kills;
  w.issueCommand('player', { type: 'move', ids: [tank.id], x: 52.5, y: 48.5 });
  let sawCrushFx = false;
  let sawCrushEv = false;
  for (let i = 0; i < 120; i++) {
    w.tick();
    if (w.fx.some(f => f.type === 'crush')) sawCrushFx = true;
    if (w.events.some(e => e.type === 'crush')) sawCrushEv = true;
  }

  assert.ok(!allyInf.dead, '绝不可碾压己方/友军步兵');
  assert.equal(foeInf.dead, true, '猎豹坦克驶过敌方步兵时应直接碾压击杀');
  assert.ok(w.stats.player.kills > kills0, '碾压击杀必须计入击杀战报');
  assert.equal(sawCrushFx, true, '碾压应生成 crush 视觉特效');
  assert.equal(sawCrushEv, true, '碾压应发射 crush 音效事件');
});

test('侧背暴击：绕后 >125° 打击重型装甲载具造成精确 1.45× 伤害，正面不触发', () => {
  const w = createSkirmish(2333, 'plains');
  clearArena(w, 48, 48);

  const frontSrc = w.addUnit('player', 'cheetah', 51.5, 48.5);
  const rearSrc = w.addUnit('player', 'cheetah', 45.5, 48.5);
  const targetA = w.addUnit('enemy', 'tyrant', 48.5, 48.5);
  const targetB = w.addUnit('enemy', 'tyrant', 48.5, 45.5);
  targetA.dir = 0; // 面朝正东 (+x)
  targetB.dir = 0;

  // 正面射击（targetA 在 48.5，frontSrc 在 51.5 → 夹角 0°）
  const hpFront0 = targetA.hp;
  applyDamage(w, targetA, 100, 'shell', frontSrc);
  const dmgFront = hpFront0 - targetA.hp;

  // 绕后打击（targetB 在 48.5, 45.5，rearSrc 在 45.5, 48.5 → 偏后 135° > 125°）
  rearSrc.x = 45.5; rearSrc.y = 45.5;
  const hpRear0 = targetB.hp;
  applyDamage(w, targetB, 100, 'shell', rearSrc);
  const dmgRear = hpRear0 - targetB.hp;

  assert.ok(Math.abs(dmgRear / dmgFront - 1.45) < 0.01, `侧背伤害应为正面 1.45×，实际 ${(dmgRear / dmgFront).toFixed(3)}`);
  assert.ok(w.fx.some(f => f.type === 'flankCrit'), '侧背暴击应触发 flankCrit 橙金火花特效');
  assert.ok(w.events.some(e => e.type === 'flankCrit'), '侧背暴击应触发 flankCrit 破甲音效');

  setLang('en');
  try {
    assert.equal(locText('⚡ 侧背暴击!'), '⚡ FLANK CRIT!');
    assert.equal(locText('碾压!'), 'CRUSH!');
  } finally {
    setLang('zh');
  }
});

test('重型爆炸物理冲击波击退存活地面单位，且绝不推入水域/岩石阻挡格', () => {
  const w = createSkirmish(2333, 'plains');
  clearArena(w, 48, 48);
  const inf = w.addUnit('enemy', 'rifle', 49.0, 48.5);
  inf.hp = inf.maxHp = 500; // 确保存活以观测击退位移
  const x0 = inf.x;

  splashDamage(w, 48.0, 48.5, { dmg: 20, dtype: 'shell', splash: 2.5 }, null, 'player');
  assert.ok(inf.x > x0 + 0.3, `存活步兵应被冲击波沿外向推开，原 ${x0.toFixed(2)} -> 现 ${inf.x.toFixed(2)}`);

  // 紧贴水域边缘爆炸时不可将单位推入水格
  w.tiles[w.idx(50, 48)] = T.WATER;
  inf.x = 49.8; inf.y = 48.5;
  splashDamage(w, 48.5, 48.5, { dmg: 10, dtype: 'shell', splash: 2.5 }, null, 'player');
  assert.equal(w.isBlocked(Math.floor(inf.x), Math.floor(inf.y)), false, '击退绝不可把地面单位推入水域/障碍');
});

test('建筑 0.8s 机械展开动画（buildAnim）与旗舰击毁解体碎片（shatter + epic boom）及确定性校验', () => {
  const runOnce = () => {
    const w = createSkirmish(7070, 'standard');
    const yard = w.buildingsOf('player').find(b => b.type === 'yard');
    assert.equal(yard.buildAnim, 20, '开局建造厂带有展开动画');
    for (let i = 0; i < 20; i++) w.tick();
    assert.equal(yard.buildAnim, 0, '20 tick 后开局建筑展开完毕');

    // 放置新电厂触发 24 tick 展开动画 + buildUnfold 特效
    w.sides.player.placing = 'power';
    const placed = w.cmdPlaceNearBase('player');
    assert.equal(placed, true);
    const newPower = w.buildingsOf('player').find(b => b.type === 'power' && b.buildAnim === 24);
    assert.ok(newPower, '新放置建筑应设置 24 tick (0.8s) 展开动画');
    assert.ok(w.fx.some(f => f.type === 'buildUnfold'), '新放置建筑应生成 buildUnfold 激光展开特效');

    // 击毁敌方天启旗舰触发 shatter 3D 金属残片与 epic boom 事件（供单人 Hit-stop 消费）
    const apoc = w.addUnit('enemy', 'apoc', 40.5, 40.5);
    w.events.length = 0;
    w.killEntity(apoc, w.unitsOf('player')[0]);
    assert.ok(w.fx.some(f => f.type === 'shatter'), '击毁旗舰必须触发 3D 残片解体特效');
    assert.ok(w.events.some(e => e.type === 'boom' && e.epic === true), '击毁旗舰必须标记 epic boom');
    return computeWorldHash(w);
  };

  assert.equal(runOnce(), runOnce(), '全部新物理手感特性必须保持 100% 比特级确定性');
});
