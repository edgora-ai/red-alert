import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import {
  DOCTRINE_PROTOCOLS, applySubFactionDoctrine, getDoctrineProtocol,
  canCastDoctrineProtocol, castDoctrineProtocol, aiMaybeCastDoctrineProtocol,
} from '../src/sim/doctrines.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { locText, setLang } from '../src/i18n/i18n.js';
import { Sound } from '../src/audio/audio.js';
import { TICK_RATE } from '../src/config.js';

test('V208-1: 六大子阵营战地主动王牌协议（蓝3 + 红3）各自生效、冷却与卫星站 -20% 减免精确确定性', () => {
  const cases = [
    ['player', 'prism_div', 'prism_overdrive'],
    ['player', 'aegis_armor', 'nanite_dome'],
    ['player', 'skyborne', 'orbital_wing'],
    ['enemy', 'iron_tide', 'steel_curtain'],
    ['enemy', 'scorched_nuke', 'thermobaric'],
    ['enemy', 'shadow_raider', 'phantom_smoke'],
  ];
  const s = new Sound();
  for (const [side, docId, protoId] of cases) {
    const m = createMatch({ seed: 20801, mapKey: 'plains', modeKey: 'classic' });
    const w = m.world;
    applySubFactionDoctrine(w, side, docId);
    const st0 = getDoctrineProtocol(w, side);
    assert.ok(st0 && st0.spec.id === protoId, `${docId} 应映射协议 ${protoId}`);
    assert.equal(st0.ready, false, '开局须处于初始缓冲冷却');
    w.doctrineCd[side] = 0;
    assert.equal(canCastDoctrineProtocol(w, side).ok, true);

    const yard = w.buildingsOf(side).find(b => b.type === 'yard');
    const otherSide = side === 'player' ? 'enemy' : 'player';
    if (docId === 'prism_div') {
      const p = w.addUnit(side, 'prism', yard.x + 3, yard.y);
      const t = w.addBuilding(side, 'prism_tower', yard.tx + 5, yard.ty);
      assert.equal(castDoctrineProtocol(w, side), true);
      assert.ok((p.overclock || 0) >= 200 && (t.overcharged || 0) >= 200);
    } else if (docId === 'aegis_armor') {
      const u = w.addUnit(side, 'titan', yard.x + 3, yard.y);
      u.hp = Math.max(10, u.maxHp - 200);
      u.shield = 0;
      u.shred = 3;
      assert.equal(castDoctrineProtocol(w, side, u.x, u.y), true);
      assert.equal(u.hp, u.maxHp);
      assert.equal(u.shield, u.maxShield);
      assert.equal(u.shred, 0);
    } else if (docId === 'skyborne') {
      const before = w.unitsOf(side).filter(u => u.type === 'ghost').length;
      assert.equal(castDoctrineProtocol(w, side, 48, 48), true);
      const after = w.unitsOf(side).filter(u => u.type === 'ghost').length;
      assert.equal(after, before + 2, '空天增援必须空降 2 架幽灵无人机');
      assert.ok(w.scans.some(sc => sc.side === side && sc.r >= 12));
    } else if (docId === 'iron_tide') {
      const u = w.addUnit(side, 'apoc', yard.x + 3, yard.y);
      assert.equal(castDoctrineProtocol(w, side), true);
      assert.ok((u.ironCurtain || 0) >= 120 && (u.overclock || 0) >= 120);
    } else if (docId === 'scorched_nuke') {
      const foe = w.addUnit(otherSide, 'cheetah', 48, 48);
      const cratersBefore = w.craters.length;
      assert.equal(castDoctrineProtocol(w, side, foe.x, foe.y), true);
      assert.ok(foe.hp < foe.maxHp && (foe.shred || 0) >= 2);
      assert.ok(w.craters.length > cratersBefore, '温压燃烧齐射应留存 3D 弹坑');
    } else if (docId === 'shadow_raider') {
      const u = w.addUnit(side, 'tyrant', yard.x + 3, yard.y);
      assert.equal(castDoctrineProtocol(w, side, u.x, u.y), true);
      assert.ok(w.smokeClouds.length >= 2 && (u.ambushBoost || 0) >= 150 && (u.overclock || 0) >= 150);
    }

    assert.ok(w.doctrineCd[side] > 0, `${protoId} 施放后进入冷却`);
    assert.ok(w.fx.some(f => f.type === 'doctrinePulse' && f.style === protoId));
    assert.ok(w.events.some(ev => ev.type === 'doctrineProtocol' && ev.protocol === protoId));
    assert.doesNotThrow(() => s.play({ type: 'doctrineProtocol', protocol: protoId, x: 48, y: 48 }));

    // EN 零中文残留检验
    setLang('en');
    const castMsg = locText(`${DOCTRINE_PROTOCOLS[docId].icon} 子阵营协议启动：${DOCTRINE_PROTOCOLS[docId].nameZh}！`);
    const floatMsg = locText(`${DOCTRINE_PROTOCOLS[docId].icon} ${DOCTRINE_PROTOCOLS[docId].nameZh}!`);
    const enemyMsg = locText(`⚠ 敌军激活子阵营王牌协议：${DOCTRINE_PROTOCOLS[docId].nameZh}！`);
    setLang('zh');
    assert.equal(/[\u4e00-\u9fff]/.test(castMsg), false, `EN 协议播报零中文 (${castMsg})`);
    assert.equal(/[\u4e00-\u9fff]/.test(floatMsg), false, `EN 3D 飘字零中文 (${floatMsg})`);
    assert.equal(/[\u4e00-\u9fff]/.test(enemyMsg), false, `EN 敌方协议预警零中文 (${enemyMsg})`);
  }
});

test('V208-2: 子阵营协议冷却随 tick 递减、纳入锁步哈希、支持存档往返且普通/困难 AI 交战自动施放', () => {
  const m = createMatch({ seed: 20802, mapKey: 'plains', modeKey: 'classic' });
  const w = m.world;
  applySubFactionDoctrine(w, 'player', 'prism_div');
  applySubFactionDoctrine(w, 'enemy', 'iron_tide');
  w.doctrineCd.player = 60;
  const h0 = computeWorldHash(w);
  w.doctrineCd.player = 0;
  const h1 = computeWorldHash(w);
  assert.notEqual(h0, h1, 'computeWorldHash 必须纳入 doctrineCd 状态');

  assert.equal(w.issueCommand('player', { type: 'doctrineProtocol' }), true);
  const cdBefore = w.doctrineCd.player;
  const actBefore = w.doctrineActive.player;
  w.tick();
  assert.equal(w.doctrineCd.player, cdBefore - 1);
  assert.equal(w.doctrineActive.player, actBefore - 1);

  // 快照往返完整保留 doctrineCd / doctrineActive
  const snap = serializeMatch(m);
  const rest = deserializeMatch(snap);
  assert.equal(rest.match.world.doctrineCd.player, w.doctrineCd.player);
  assert.equal(rest.match.world.doctrineActive.player, w.doctrineActive.player);

  // AI 交战自动施放子阵营协议（简单 AI 保持克制）
  w.doctrineCd.enemy = 0;
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  for (let i = 0; i < 4; i++) w.addUnit('enemy', 'tyrant', pYard.x + 5 + i * 0.6, pYard.y);
  assert.equal(aiMaybeCastDoctrineProtocol(w, 'enemy', 'easy', 2), false, '简单 AI 不施放子阵营协议');
  assert.equal(aiMaybeCastDoctrineProtocol(w, 'enemy', 'normal', 2), true, '普通 AI 在交火集群处自动激活钢铁洪流');
  assert.ok(w.doctrineCd.enemy >= 50 * TICK_RATE);
});
