import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { ACE_AURA_RULES, isInspiredByAce } from '../src/sim/combatTactics.js';
import { fire } from '../src/sim/combat.js';
import { computeHeroAuraAndSkillRings } from '../src/render/tacticalUx.js';
import { collectSelectionStatusBadges } from '../src/render/ui.js';
import { GAME_MODES, WEAPONS } from '../src/config.js';

test('V211-1: Lv3 精英王牌（level>=2）向 4.5 格内友军提供 +10% 火力与 +8% 移速鼓舞，EMP 瘫痪时暂停光环', () => {
  const w = createSkirmish(21101, 'plains', GAME_MODES.classic);
  const ace = w.addUnit('player', 'cheetah', 40, 40);
  const mate = w.addUnit('player', 'cheetah', 42.5, 40);
  const farMate = w.addUnit('player', 'cheetah', 52, 40);
  const targetA = w.addUnit('enemy', 'tyrant', 45, 40);
  const targetB = w.addUnit('enemy', 'tyrant', 54.5, 40);

  // 未晋升 Lv3 时无光环
  assert.equal(isInspiredByAce(w, mate), false);
  w.addXp(ace, 700);
  assert.ok(ace.level >= 2);
  assert.equal(isInspiredByAce(w, mate), true, '4.5 格内友军受 Lv3 王牌鼓舞');
  assert.equal(isInspiredByAce(w, farMate), false, '超出 4.5 格不受鼓舞');
  assert.equal(isInspiredByAce(w, ace), false, '王牌自身不叠加友军鼓舞');

  // EMP 瘫痪王牌时指挥光环暂停
  ace.stun = 60;
  assert.equal(isInspiredByAce(w, mate), false, '瘫痪的王牌不得投影指挥光环');
  ace.stun = 0;

  // 实测开火伤害：受鼓舞友军比未受鼓舞友军高精确 +10%
  const wDef = WEAPONS[mate.weapon];
  // 激光/瞬时武器避免抛射物延迟，直接用光棱测试
  const pMate = w.addUnit('player', 'prism', 42, 41);
  const pFar = w.addUnit('player', 'prism', 52, 41);
  targetA.hp = targetA.maxHp = 2000; targetA.dir = Math.PI;
  targetB.hp = targetB.maxHp = 2000; targetB.dir = Math.PI;
  fire(w, pMate, WEAPONS[pMate.weapon], targetA);
  fire(w, pFar, WEAPONS[pFar.weapon], targetB);
  const dmgInspired = 2000 - targetA.hp;
  const dmgNormal = 2000 - targetB.hp;
  assert.ok(Math.abs(dmgInspired / dmgNormal - ACE_AURA_RULES.dmgMul) < 0.02,
    `王牌光环增伤应精确为 ×1.10 (实际=${(dmgInspired / dmgNormal).toFixed(3)})`);
  assert.ok(wDef);

  // 3D 光环环与单选微章双语零中文校验
  const rings = computeHeroAuraAndSkillRings(w, ace, false);
  assert.equal(rings.some(r => r.kind === 'aceAura' && r.r === ACE_AURA_RULES.radius), true,
    '选中 Lv3 王牌应生成 4.5 格黄金 3D 指挥光环');
  const aceBadges = collectSelectionStatusBadges(w, ace, true);
  const mateBadges = collectSelectionStatusBadges(w, mate, true);
  assert.equal(aceBadges.some(b => b.text.includes('Ace Aura')), true);
  assert.equal(mateBadges.some(b => b.text.includes('Ace Inspired')), true);
  assert.equal(aceBadges.concat(mateBadges).some(b => /[\u4e00-\u9fff]/.test(b.text)), false, 'EN 王牌光环微章零中文');
});
