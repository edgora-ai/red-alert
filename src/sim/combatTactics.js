// V47 战斗核深度战术系统（纯模拟层，零 DOM、零 Math.random、100% 确定性）
// 1. 兵种克制权重智能索敌（按 DAMAGE_MULT + 破甲层数 + 蓄力打断优先级，显式点名集火仍拥有最高权）
// 2. 步兵火力压制伏低 (suppressed) & 重甲熔甲破防层数 (shred 1..3 -> +10%..+30% 易伤窗口)
// 3. 旗舰 / Boss 可躲避/可打断地面蓄力预警大招 (telegraph) & 50% 血量二阶段过载觉醒 (bossPhase)
// 4. 一键残血倒车撤修指令 (retreatDamagedUnits -> 护前甲退回最近修理厂/医院/工程师/主基地)

import { UNITS, BUILDINGS, DAMAGE_MULT, TICK_RATE } from '../config.js';
import { dist } from './util.js';
import { forEachInRadius } from './spatial.js';
import { isInSmoke, reverseMoveUnits } from './teamplay.js';
import { CRATER_RULES, unitInCraterCover } from './terrainOps.js';

export const TACTIC_RULES = {
  suppressThreshold: 100,
  suppressDuration: 90,   // 3.0s 火力压制伏低
  suppressDecay: 0.75,    // 每 tick 衰减
  suppressSpeedMul: 0.52, // 移速 -48%
  suppressCdMul: 1.40,    // 射速减慢 40%
  suppressCoverDmgMul: 0.85, // 伏地隐蔽降低 15% 子弹伤害
  rallyRadius: 5.2,       // 英雄/Lv3 王牌 5.2 格内鼓舞步兵快速解除压制
  shredMaxStacks: 3,
  shredDuration: 135,     // 4.5s 熔甲易伤窗口
  shredDmgPerStack: 0.10, // 每层 +10% 承伤（满 3 层 +30%）
  shatterMul: 1.18,       // V48 满层破甲遇精准穿透武器触发「破甲爆裂」额外 +18% 处决爆伤
  bossPhaseHpRatio: 0.50,
  bossPhaseShield: 180,
  bossSkillCooldown: 16 * TICK_RATE,
  telegraphTicks: 54,     // 1.8s 地面红色蓄力预警（足够微操散兵躲避或 EMP/磁暴打断）
  interruptBonusDmg: 120,
  retreatPrimaryHp: 0.45,
  retreatFallbackHp: 0.75,
};

// V48 精准穿甲处决武器：命中满 3 层破甲重甲时引爆「破甲爆裂」并消耗 1 层续期
export const SHATTER_WEAPONS = new Set(['sniperW', 'prismW', 'railW', 'titanW', 'vanguardW']);

// V211 Lv3 精英王牌战地指挥光环：4.5 格内友军获得 +10% 火力与 +8% 移速鼓舞（零 O(N²) 复用空间索引，纯确定性）
export const ACE_AURA_RULES = {
  radius: 4.5,
  dmgMul: 1.10,
  speedMul: 1.08,
};

// 步坦协同光环：地面步兵与地面武装载具 4.0 格内互为掩护（步兵火力 +12%，载具承伤 -10%，空间索引 O(1) 查询）
export const COMBINED_ARMS_RULES = {
  radius: 4.0,
  infDmgMul: 1.12,
  vehDmgTakenMul: 0.90,
};

export function hasCombinedArmsSupport(world, unit) {
  if (!world || !unit || unit.dead || unit.kind !== 'unit' || !unit.weapon) return false;
  const def = world.unitDef(unit);
  if (!def || def.fly) return false;
  const wantInf = !def.inf;
  let found = false;
  forEachInRadius(world, unit.x, unit.y, COMBINED_ARMS_RULES.radius, ally => {
    if (found || ally.dead || ally.kind !== 'unit' || ally.id === unit.id || !ally.weapon) return;
    if (!world.allied(ally.side, unit.side)) return;
    const ad = world.unitDef(ally);
    if (!ad || ad.fly || !!ad.inf !== wantInf) return;
    if (dist(unit.x, unit.y, ally.x, ally.y) <= COMBINED_ARMS_RULES.radius) found = true;
  });
  return found;
}

export function isInspiredByAce(world, unit) {
  if (!world || !unit || unit.dead || unit.kind !== 'unit') return false;
  const pool = world._spatial?.tick === world.tickCount ? world._spatial.officers : world.entities.values();
  for (const ally of pool) {
    if (ally.dead || ally.kind !== 'unit' || ally.id === unit.id) continue;
    if ((ally.level || 0) < 2 || (ally.stun || 0) > 0) continue;
    if (!world.allied(ally.side, unit.side)) continue;
    if (dist(unit.x, unit.y, ally.x, ally.y) <= ACE_AURA_RULES.radius) return true;
  }
  return false;
}

// V48/V51 英雄或 Lv3 精英王牌鼓舞光环：半径 5.2 格内友军步兵压制积累 -65% 且快速振作（复用空间索引零 O(N²) 遍历）
export function isRalliedByOfficer(world, unit) {
  if (!world || !unit || unit.dead || unit.kind !== 'unit') return false;
  const pool = world._spatial?.tick === world.tickCount ? world._spatial.officers : world.entities.values();
  for (const ally of pool) {
    if (ally.dead || ally.kind !== 'unit' || ally.id === unit.id) continue;
    if (!world.allied(ally.side, unit.side)) continue;
    const aDef = world.unitDef(ally);
    if (!aDef?.uniqueHero && (ally.level || 0) < 2) continue;
    if (dist(unit.x, unit.y, ally.x, ally.y) <= TACTIC_RULES.rallyRadius) return true;
  }
  return false;
}

// V48 破甲爆裂连携：满 3 层破甲重甲遭精准高穿武器（狙击/光棱/轨炮/泰坦/光棱指挥官）命中时触发 +18% 爆裂处决
export function tryArmorShatter(world, target, src) {
  if (!world || !target || target.dead || target.kind !== 'unit' || !src) return 1;
  if ((target.shred || 0) < TACTIC_RULES.shredMaxStacks) return 1;
  if (!SHATTER_WEAPONS.has(src.weapon)) return 1;
  target.shred = TACTIC_RULES.shredMaxStacks - 1;
  target.shredT = TACTIC_RULES.shredDuration;
  if (world.stats?.[src.side]) world.stats[src.side].shatters = (world.stats[src.side].shatters || 0) + 1;
  if (world.tickCount - (target._lastShatterTick ?? -999) >= 18) {
    target._lastShatterTick = world.tickCount;
    world.fx.push({
      type: 'shatterCrit',
      x: target.x, y: target.y,
      dir: Math.atan2(target.y - src.y, target.x - src.x),
      ttl: 16, max: 16,
    });
    if (src.side === world.humanSide || target.side === world.humanSide) {
      world.events.push({ type: 'shatterCrit', x: target.x, y: target.y, side: src.side });
    }
  }
  return TACTIC_RULES.shatterMul;
}

const BOSS_TELEGRAPH_SPECS = {
  apoc:    { kind: 'apocSalvo',    r: 3.1, dmg: 95,  dtype: 'shell',  minRange: 1.4, maxRange: 8.4, labelZh: '聚变齐射蓄力', labelEn: 'FUSION SALVO' },
  titan:   { kind: 'titanPulse',   r: 3.0, dmg: 105, dtype: 'energy', minRange: 1.4, maxRange: 9.0, labelZh: '电磁裂解蓄力', labelEn: 'RAIL SURGE' },
  volkov:  { kind: 'volkovNova',   r: 3.3, dmg: 100, dtype: 'energy', minRange: 0.4, maxRange: 7.5, stun: 30, labelZh: '高压磁暴过载', labelEn: 'TESLA OVERLOAD' },
  kirov:   { kind: 'kirovDrop',    r: 3.4, dmg: 120, dtype: 'shell',  minRange: 0.0, maxRange: 6.2, labelZh: '重磅地毯轰炸', labelEn: 'CARPET BOMB' },
  carrier: { kind: 'swarmBarrage', r: 3.4, dmg: 105, dtype: 'energy', minRange: 1.5, maxRange: 9.2, labelZh: '蜂群饱和齐射', labelEn: 'SWARM BARRAGE' },
};

// 1) 兵种克制权重 + 破甲集火 + Boss 蓄力打断智能索敌评分（分数越低越优先）
export function scoreTargetPriority(world, e, w, target, distance, aaBias = 1) {
  const def = target.kind === 'unit' ? world.unitDef(target) : null;
  const isAir = !!def?.fly;
  const armor = target.kind === 'building' ? 'building' : (def?.armor || 'light');
  const mult = DAMAGE_MULT[w.dtype]?.[armor] ?? 1;

  // 克制权重：强克制优先锁定，刮痧目标延后（含 shell 0.6 避步兵 / bullet 0.4 避重甲 / 反甲导弹与重炮优先高危重甲）
  let counterBias = 1;
  if (mult >= 1.2) counterBias = 0.64;
  else if (mult <= 0.62) counterBias = 1.46;
  else if (armor === 'heavy' && (w.dtype === 'shell' || (w.dtype === 'missile' && w.dmg >= 40))) {
    counterBias = 0.72;
  }
  // 喷火兵/狙击手优先针对敌方已驻防堡垒清楼
  if (w.clearGarrison > 0 && target.kind === 'building' && (target.garrison?.length || 0) > 0) {
    counterBias = 0.52;
  }

  // 残血补刀 + 熔甲破防易伤集火 + Boss 蓄力打断最高优先级
  const dmgBias = target.hp < target.maxHp * 0.35 ? 0.66 : 1;
  const shredBias = target.shred > 0 ? Math.max(0.65, 1 - target.shred * 0.11) : 1;
  const interruptBias = target.telegraph ? (w.stun ? 0.46 : 0.62) : 1;

  return (isAir ? distance * aaBias : distance) * counterBias * dmgBias * shredBias * interruptBias;
}

// 2) 步兵火力压制 & 重甲熔甲破防施加
export function applyCombatStatuses(world, target, raw, dtype, src, isFlankCrit = false, skipShred = false) {
  if (!target || target.dead || target.kind !== 'unit') return;
  const def = world.unitDef(target);
  if (!def) return;

  // A. 步兵火力压制（英雄免疫完全压制；烟雾内减半积累；弹坑掩体内 -35% 积累；身旁有英雄/Lv3王牌鼓舞减免 65%）
  if (def.inf && !def.uniqueHero && (dtype === 'bullet' || dtype === 'flame' || (dtype === 'shell' && raw >= 32))) {
    const inSmoke = isInSmoke(world, target.x, target.y);
    const inCrater = dtype !== 'flame' && unitInCraterCover(world, target);
    const rallied = isRalliedByOfficer(world, target);
    const gain = (dtype === 'flame' ? 54 : dtype === 'shell' ? 48 : 34)
      * (inSmoke ? 0.45 : 1)
      * (inCrater ? CRATER_RULES.suppressMul : 1)
      * (rallied ? 0.35 : 1);
    target.suppressionMeter = Math.min(140, (target.suppressionMeter || 0) + gain);
    if (target.suppressionMeter >= TACTIC_RULES.suppressThreshold) {
      const fresh = !(target.suppressed > 0);
      target.suppressed = Math.max(target.suppressed || 0, TACTIC_RULES.suppressDuration);
      if (fresh && src?.side && world.stats?.[src.side]) {
        world.stats[src.side].suppressions = (world.stats[src.side].suppressions || 0) + 1;
      }
      if (fresh && (target.side === world.humanSide || src?.side === world.humanSide)) {
        world.fx.push({ type: 'suppressedFx', x: target.x, y: target.y, ttl: 16, max: 16 });
        world.events.push({ type: 'suppressed', x: target.x, y: target.y, side: target.side });
      }
    }
  }

  // B. 重甲熔甲破防（具名穿甲重炮 / 天启反坦导弹 / 侧背暴击 / 烈焰 / 光棱 / 轨炮逐层叠加，最多 3 层 +30% 易伤）
  const isBreachWeapon = !!src && (dtype === 'shell' || dtype === 'flame' || src.weapon === 'prismW' || src.weapon === 'railW' || src.weapon === 'apocW');
  if (!skipShred && def.armor === 'heavy' && (isFlankCrit || (isBreachWeapon && raw >= 45))) {
    const prev = target.shred || 0;
    const add = isFlankCrit ? 2 : 1;
    const durMul = src?.side ? (world.subFaction?.[src.side]?.shredDurMul || 1) : 1;
    target.shred = Math.min(TACTIC_RULES.shredMaxStacks, prev + add);
    target.shredT = Math.round(TACTIC_RULES.shredDuration * durMul);
    if (target.shred > prev && (target.shred === 3 || isFlankCrit)
      && (target.side === world.humanSide || src?.side === world.humanSide)
      && world.tickCount - (target._lastShredFx ?? -999) >= 36) {
      target._lastShredFx = world.tickCount;
      world.fx.push({
        type: 'text',
        text: `🔥 破甲 ×${target.shred}!`,
        color: target.shred >= 3 ? '#ff6432' : '#ffaa44',
        x: target.x, y: target.y - 0.95, ttl: 50, max: 50,
      });
    }
  }
}

// 清除单兵异常状态（修理厂/焊修清除破甲，烟雾/英雄光环解除压制）
export function cleanseRepairDebuffs(unit) {
  if (!unit) return;
  unit.shred = 0;
  unit.shredT = 0;
  unit.suppressed = 0;
  unit.suppressionMeter = 0;
}

// 3) 旗舰 / Boss 50% 血量二阶段觉醒 + 地面预警蓄力招式推进 + EMP/磁暴打断反制
export function updateTacticalStates(world, e, splashDamageFn, applyDamageFn) {
  if (!e || e.dead || e.kind !== 'unit') return;

  // 状态衰减：压制 & 破甲（烟雾与英雄/王牌光环显著加速步兵解除压制）
  if (e.suppressed > 0) {
    e.suppressed--;
    if (isInSmoke(world, e.x, e.y)) e.suppressed = Math.max(0, e.suppressed - 4);
    else if (isRalliedByOfficer(world, e)) e.suppressed = Math.max(0, e.suppressed - 3);
  }
  if (e.suppressionMeter > 0) {
    e.suppressionMeter = Math.max(0, e.suppressionMeter - TACTIC_RULES.suppressDecay);
  }
  if (e.shredT > 0) {
    if (--e.shredT <= 0) e.shred = 0;
  }

  // Boss / 旗舰蓄力被 EMP 或磁暴瘫痪打断！
  if (e.telegraph && e.stun > 0) {
    const tg = e.telegraph;
    e.telegraph = null;
    e.bossSkillCd = Math.max(e.bossSkillCd || 0, 10 * TICK_RATE);
    e.shred = Math.min(TACTIC_RULES.shredMaxStacks, (e.shred || 0) + 2);
    e.shredT = TACTIC_RULES.shredDuration;
    for (const sId of world.sideIds || []) {
      if (world.hostile(sId, e.side) && world.stats?.[sId]) {
        world.stats[sId].interrupts = (world.stats[sId].interrupts || 0) + 1;
      }
    }
    world.fx.push({ type: 'emp', side: world.localSide, x: e.x, y: e.y, r: 2.6, ttl: 20, max: 20 });
    world.fx.push({ type: 'bossInterruptFx', x: e.x, y: e.y, ttl: 20, max: 20 });
    world.events.push({ type: 'bossInterrupt', x: e.x, y: e.y, unitType: e.type, kind: tg.kind });
    if (applyDamageFn) {
      const stunSrc = (e._stunAttackerId != null && e._stunAttackerId >= 0 ? world.entities.get(e._stunAttackerId) : null)
        || (e._stunAttackerSide ? { side: e._stunAttackerSide, dead: false, id: -1 } : null);
      const intrKiller = stunSrc && world.hostile(stunSrc.side, e.side) ? stunSrc : null;
      applyDamageFn(world, e, TACTIC_RULES.interruptBonusDmg, 'energy', intrKiller, { noFlank: true, noCombo: true, friendlyFire: true });
    }
    return;
  }

  // 推进已激活的地面蓄力预警环
  if (e.telegraph) {
    const tg = e.telegraph;
    tg.ttl--;
    if (tg.ttl <= 0) {
      e.telegraph = null;
      const spec = BOSS_TELEGRAPH_SPECS[e.type];
      if (spec && splashDamageFn) {
        const wProxy = { dmg: tg.dmg, dtype: tg.dtype, splash: tg.r };
        splashDamageFn(world, tg.x, tg.y, wProxy, e, e.side);
        if (spec.stun) {
          for (const t of world.entities.values()) {
            if (t.dead || t.kind !== 'unit' || !world.hostile(e.side, t.side)) continue;
            if (dist(tg.x, tg.y, t.x, t.y) <= tg.r) t.stun = Math.max(t.stun || 0, spec.stun);
          }
        }
        world.fx.push({
          type: tg.dtype === 'shell' ? 'fuelBlast' : 'emp',
          side: e.side, x: tg.x, y: tg.y, r: tg.r, chain: e.bossPhase >= 2, ttl: 20, max: 20,
        });
        world.events.push({ type: 'boom', big: true, weapon: e.weapon, x: tg.x, y: tg.y });
      }
    }
    return;
  }

  // 旗舰 / Boss 机制（仅对敌对 AI 旗舰或战役 Boss 自动触发蓄力与二阶段，不抢夺玩家手操）
  const spec = BOSS_TELEGRAPH_SPECS[e.type];
  if (!spec) return;
  if (e.bossSkillCd === undefined) e.bossSkillCd = 9 * TICK_RATE;
  if (e.bossSkillCd > 0) e.bossSkillCd--;

  const isAiBoss = world.sides?.[e.side]?.role === 'ai' && (e.side !== world.humanSide);
  if (!isAiBoss && !e.isBoss) return;

  // 50% 血量二阶段觉醒（战役/生存 Boss 单位或高难旗舰：护盾激涌 + 震撼波 + 立刻触发过载蓄力打击）
  const allowPhase2 = !!e.isBoss || !!world.campaignState || !!world._survival;
  if (allowPhase2 && !e.bossPhase && e.hp > 0 && e.hp <= e.maxHp * TACTIC_RULES.bossPhaseHpRatio) {
    e.bossPhase = 2;
    e.maxShield = Math.max(e.maxShield || 0, TACTIC_RULES.bossPhaseShield);
    e.shield = Math.max(e.shield || 0, TACTIC_RULES.bossPhaseShield);
    e.cooldown = 0;
    e.bossSkillCd = 15; // 觉醒后 0.5s 立即蓄力反击
    world.fx.push({ type: 'pulse', side: e.side, x: e.x, y: e.y, r: 4.2, ttl: 18, max: 18 });
    world.fx.push({ type: 'bossPhaseFx', x: e.x, y: e.y, ttl: 22, max: 22 });
    world.events.push({
      type: 'bossPhase',
      unitId: e.id,
      unitType: e.type,
      side: e.side,
      x: e.x, y: e.y,
      phase: 2,
    });
  }

  // 冷却就绪且附近有敌军目标 → 锁定目标当前坐标发起 1.8s 地面红色蓄力预警
  if (e.bossSkillCd <= 0 && !(e.stun > 0)) {
    const target = e.targetId != null ? world.entities.get(e.targetId) : null;
    if (target && !target.dead && world.hostile(e.side, target.side)) {
      const d = dist(e.x, e.y, target.x, target.y);
      if (d >= spec.minRange && d <= spec.maxRange) {
        const phaseMul = e.bossPhase >= 2 ? 1.32 : 1.0;
        e.telegraph = {
          kind: spec.kind,
          x: target.x,
          y: target.y,
          r: spec.r * (e.bossPhase >= 2 ? 1.12 : 1.0),
          ttl: TACTIC_RULES.telegraphTicks,
          max: TACTIC_RULES.telegraphTicks,
          dmg: Math.round(spec.dmg * phaseMul),
          dtype: spec.dtype,
          labelZh: spec.labelZh,
          labelEn: spec.labelEn,
        };
        e.bossSkillCd = Math.round(TACTIC_RULES.bossSkillCooldown * (e.bossPhase >= 2 ? 0.78 : 1));
        world.events.push({ type: 'bossTelegraph', unitId: e.id, unitType: e.type, x: target.x, y: target.y, r: e.telegraph.r });
      }
    }
  }
}

// 4) 一键残血倒车撤修指令（筛选 <45% 伤兵/伤车，无则回退 <75%，载具自动倒车护前甲退回最近修理厂/工程师/医院/主基地）
export function retreatDamagedUnits(world, side, ids = []) {
  if (!Array.isArray(ids) || !ids.length) return false;
  const units = ids
    .map(id => world.entities.get(id))
    .filter(u => u && !u.dead && u.kind === 'unit' && u.side === side && u.hp < u.maxHp);
  if (!units.length) return false;

  let damaged = units.filter(u => u.hp <= u.maxHp * TACTIC_RULES.retreatPrimaryHp);
  if (!damaged.length) damaged = units.filter(u => u.hp <= u.maxHp * TACTIC_RULES.retreatFallbackHp);
  if (!damaged.length) return false;

  const friendlyBuildings = world.buildingsOf(side).filter(b => !b.dead);
  const repairs = friendlyBuildings.filter(b => b.type === 'repair' && !b.poweredOff);
  const hospitals = friendlyBuildings.filter(b => b.type === 'hospital');
  const yards = friendlyBuildings.filter(b => b.type === 'yard');
  const homeBase = yards[0] || friendlyBuildings[0] || null;
  const engineers = world.unitsOf(side).filter(u => !u.dead && UNITS[u.type]?.capture);

  const pickRefuge = (u) => {
    const isInf = !!UNITS[u.type]?.inf;
    const uHomeDist = homeBase ? dist(u.x, u.y, homeBase.x, homeBase.y) : Infinity;
    // Do not lure retreating tanks forward toward a frontline engineer deeper in enemy territory
    const safeEngineers = homeBase
      ? engineers.filter(eng => dist(eng.x, eng.y, homeBase.x, homeBase.y) <= uHomeDist + 4)
      : engineers;
    const pools = isInf
      ? [hospitals, yards, friendlyBuildings]
      : [repairs, safeEngineers, yards, friendlyBuildings];
    for (const pool of pools) {
      if (!pool.length) continue;
      let best = null, bestD = Infinity;
      for (const p of pool) {
        if (p.id === u.id) continue;
        const d = dist(u.x, u.y, p.x, p.y);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) return best;
    }
    return null;
  };

  let moved = 0;
  const evStart = world.events.length;
  for (const u of damaged) {
    const refuge = pickRefuge(u);
    if (!refuge) continue;
    // 稍微停靠在设施周边 1.5 格处避免重叠加塞
    const ang = Math.atan2(u.y - refuge.y, u.x - refuge.x);
    const tx = Math.max(1, Math.min(world.w - 1, refuge.x + Math.cos(ang) * 1.6));
    const ty = Math.max(1, Math.min(world.h - 1, refuge.y + Math.sin(ang) * 1.6));
    const def = UNITS[u.type];
    if (u.sieged) u.sieged = false;
    if (!def?.inf && !def?.fly) {
      reverseMoveUnits(world, side, [u.id], tx, ty, false);
    } else {
      world.cmdMove(side, [u.id], tx, ty, 'move', false);
    }
    moved++;
  }
  // V194: 剔除内部倒车/移动调用产生的同帧 move 事件，防止其抢占 unit 语音冷却导致 retreat_repair 永久失声
  if (moved > 0 && side === world.humanSide) {
    for (let i = world.events.length - 1; i >= evStart; i--) {
      if (world.events[i]?.type === 'move') world.events.splice(i, 1);
    }
  }
  if (moved > 0 && world.stats?.[side]) {
    world.stats[side].retreats = (world.stats[side].retreats || 0) + 1;
  }
  if (moved > 0 && side === world.humanSide) {
    const first = damaged[0];
    world.fx.push({ type: 'retreatFx', count: moved, x: first.x, y: first.y, ttl: 18, max: 18 });
    world.events.push({ type: 'retreatRepair', side, count: moved, x: first.x, y: first.y });
  }
  return moved > 0;
}
