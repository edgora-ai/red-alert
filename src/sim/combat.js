// 武器、弹道与伤害结算（含开火来源追踪 → 老兵经验/战报统计）

import { BUILDINGS, UNITS, WEAPONS, DAMAGE_MULT, ECON, RIFT, CRATES, POWERS, UNIT_SKILLS, HERO_SKILLS, TERRAIN_RULES } from '../config.js';
import { dist } from './util.js';
import { addNovaCharge, hasRiftModule } from './riftState.js';
import { PAINTS } from './roster.js';
import { entityOnHighGround, damageBridgesInRadius, CRATER_RULES, stampCrater, unitInCraterCover } from './terrainOps.js';
import { clearGarrisonOccupants } from './garrison.js';
import { COMBO_RULES, SMOKE_RULES, isInSmoke, findPrismSupporters, findPrismTowerSupporters } from './teamplay.js';
import { igniteForestAround } from './environment.js';
import { TACTIC_RULES, ACE_AURA_RULES, COMBINED_ARMS_RULES, hasCombinedArmsSupport, isInspiredByAce, scoreTargetPriority, applyCombatStatuses, tryArmorShatter } from './combatTactics.js';
import { forEachInRadius } from './spatial.js';
import { TRICK_RULES } from './tricks.js';
import { isStealthDetectedBySide } from './visibility.js';

const AIR_ALT = { ghost: 1.05, reaper: 1.45, gunship: 1.6, kirov: 2.2, carrier: 2.8 };
export function unitAirAlt(e) {
  return (e?.kind === 'unit' && AIR_ALT[e.type]) || 0;
}

export function effectiveRange(e, w, world = null) {
  const base = w.range + (e.sieged ? UNIT_SKILLS.siege.rangeBonus : 0) + ((e.overcharged || 0) > 0 ? TRICK_RULES.overchargeRangeBonus : 0);
  return entityOnHighGround(world, e) ? +(base * TERRAIN_RULES.highGround.rangeMul).toFixed(2) : base;
}

export function effectiveCooldown(world, e, w) {
  let mul = 1;
  if (e.sieged) mul *= UNIT_SKILLS.siege.cdMul;
  if (e.suppressed > 0) mul *= TACTIC_RULES.suppressCdMul;
  if (e.overclock > 0) mul *= CRATES.overclockCdMul;
  if ((e.level || 0) >= 1) mul *= e.level >= 2 ? 0.84 : 0.92; // 经典红警老兵攻速加成（Lv1 +8% / Lv2 王牌 +16%）
  if ((e.scrapLevel || 0) > 0) mul *= 1 / (1 + e.scrapLevel * TRICK_RULES.scrapFireRatePerLvl);
  if (world.rift && e.kind === 'unit') {
    for (const side of world.sideIds) {
      if (!world.allied(side, e.side) || !hasRiftModule(world, side, 'fireAura')) continue;
      const hero = world.rift.pilots[side]?.unit;
      if (hero && !hero.dead && dist(e.x, e.y, hero.x, hero.y) <= 5) {
        mul *= 1 / 1.2;
        break;
      }
    }
  }
  if (e.kind === 'unit') {
    // PR #24+P1-B 蓝军光棱指挥官被动战术光环：5.5 格内友军攻速 +15%（O(1) 空间索引查询）
    const vSpec = UNITS.vanguard;
    const vanguards = (world._spatial?.tick === world.tickCount) ? world._spatial.vanguards : null;
    if (vanguards) {
      for (let i = 0; i < vanguards.length; i++) {
        const ally = vanguards[i];
        if (ally.dead || !world.allied(ally.side, e.side)) continue;
        if (dist(e.x, e.y, ally.x, ally.y) <= vSpec.auraRadius) {
          mul *= 1 / vSpec.auraFireRate;
          break;
        }
      }
    } else {
      for (const ally of world.entities.values()) {
        if (ally.kind !== 'unit' || ally.dead || ally.type !== 'vanguard') continue;
        if (!world.allied(ally.side, e.side)) continue;
        if (dist(e.x, e.y, ally.x, ally.y) <= vSpec.auraRadius) {
          mul *= 1 / vSpec.auraFireRate;
          break;
        }
      }
    }
  }
  return Math.max(4, Math.round(w.cooldown * mul));
}

// 单个武装实体（单位/防御塔）的索敌与开火
export function updateCombat(world, e) {
  const w = WEAPONS[e.weapon];
  if (!w) return;
  if (e.cooldown > 0) e.cooldown--;
  if (e.cloak > 0) e.cloak--; // 迷彩现形倒计时（狙击手开火/受击后短暂显形）

  // 防御塔低电、手动断电待机或 EMP 瘫痪停摆（V52 英雄高压超频充能可无视全基地低电照常开火，但尊重玩家主动断电）
  if (e.kind === 'building' && (e.poweredOff || (world.power[e.side]?.low && !(e.overcharged > 0)) || e.stun > 0)) return;

  // 火箭炮齐射进行中：按 burstCd 逐发发射，期间不索敌（同步支持 V128 强制炮击地面坐标）
  if (e.burst) {
    if (e.burst.ground) {
      const g = e.burst.ground;
      if (--e.burst.cd <= 0) {
        e.burst.cd = w.burstCd ?? w.burstDelay ?? 6;
        e.dir = Math.atan2(g.y - e.y, g.x - e.x);
        fireOneGround(world, e, w, g.x, g.y, (world.rng() - 0.5) * 0.45);
        if (--e.burst.left <= 0) e.burst = null;
      }
      return;
    }
    const t = world.entities.get(e.burst.targetId);
    const trap = t?.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
    const outOfRange = t && dist(e.x, e.y, t.x, t.y) > effectiveRange(e, w, world) * 1.18 + (t.kind === 'building' ? Math.max(t.w || 1, t.h || 1) * 0.5 : 0);
    if (!t || t.dead || outOfRange || (!world.hostile(e.side, t.side) && !trap)) { e.burst = null; }
    else if (--e.burst.cd <= 0) {
      e.burst.cd = w.burstCd ?? w.burstDelay ?? 6;
      e.dir = Math.atan2(t.y - e.y, t.x - e.x);
      fireOne(world, e, w, t, (world.rng() - 0.5) * 0.3);
      if (--e.burst.left <= 0) e.burst = null;
    }
    return;
  }

  // V128 经典红警强制炮击地面坐标（盲炸烟雾/隐身伏兵/雷场/森林/桥梁，不受战争迷雾阻拦）
  if (e.kind === 'unit' && e.order?.type === 'forceFire') {
    if (w.airOnly || !Number.isFinite(e.order.x) || !Number.isFinite(e.order.y)) return;
    const effRange = effectiveRange(e, w, world);
    const gx = e.order.x, gy = e.order.y;
    const gd = dist(e.x, e.y, gx, gy);
    if (gd > effRange) {
      if (!e.sieged && (e.repathCd = (e.repathCd || 0) - 1) <= 0) {
        e.repathCd = 15;
        world.setPath(e, gx, gy);
      }
      return;
    }
    if (e.path) e.path = null;
    if (w.minRange && gd < w.minRange) return;
    e.dir = Math.atan2(gy - e.y, gx - e.x);
    if (e.cooldown > 0) return;
    e.cooldown = effectiveCooldown(world, e, w);
    fireGround(world, e, w, gx, gy);
    return;
  }

  // 校验当前目标；目标死亡/脱离后若有排队指令则推进（attack 队列逐个点名）
  // 注意：attack/guard 是"点名追杀"指令——目标只是暂时超出射程时绝不丢弃（chase 分支负责接近），
  // 否则右键点远处敌人会被射程校验吞掉指令，部队原地罚站。
  // 非追击姿态（hold/idle/patrol/attackmove）用 1.05 倍紧口径：目标一出射程立刻丢弃重扫，
  // 不在 1.4 倍的"打不着又不转火"死区里耗着
  let target = e.targetId != null ? world.entities.get(e.targetId) : null;
  // 残留目标清理：killEntity 会把实体从 map 删除（get→undefined），此前的校验只处理了
  // target 非空的情况——指向已消失实体的残留 id 永远不清零，attackmove 的重寻路分支
  // （world.tick 要求 !targetId）被 truthy 残留永久阻塞，部队在开阔地挂机（E2E 复现）
  if (e.targetId != null && (!target || target.dead)) {
    target = null; e.targetId = null;
    if (e.order?.type === 'attack' && e.kind === 'unit') {
      if (!world.popQueued(e)) { e.order = { type: 'idle' }; e.path = null; e._deferredPath = null; }
      else if (e.order?.type === 'move' || e.order?.type === 'attackmove') return;
    }
  }
  const chaseOrder = e.order?.type === 'attack' || e.order?.type === 'guard' || e.order?.type === 'escort';
  if (target && (target.dead || !canEngage(world, e, w, target, chaseOrder ? Infinity : 1.05))) {
    target = null; e.targetId = null;
    if (e.order?.type === 'attack' && e.kind === 'unit') {
      if (!world.popQueued(e)) { e.order = { type: 'idle' }; e.path = null; e._deferredPath = null; }
      else if (e.order?.type === 'move' || e.order?.type === 'attackmove') return; // 切到移动指令：本帧先走路
    }
    // 巡逻/警戒/护航被打断后恢复走路（由 updatePatrol/updateStance/updateEscort 接管）
    if ((e.order?.type === 'patrol' || e.order?.type === 'guard' || e.order?.type === 'escort' || e.order?.type === 'attackmove') && !e.path) {
      target = null;
    }
  }

  // 索敌：防御塔扫武器射程；单位按姿态扫（攻击移动/巡逻用视野，固守只看射程，警戒看锚点 8 格）
  const effRange = effectiveRange(e, w, world);

  // V112 防御塔手动集火锁定：优先级高于自动索敌；目标死亡/转阵营/逃出射程+4.5格时自动解绑
  if (e.kind === 'building' && e.focusTargetId != null) {
    const ft = world.entities.get(e.focusTargetId);
    const ftTrap = ft?.kind === 'building' && !!BUILDINGS[ft.type]?.explosiveTrap;
    const ftDef = ft ? world.unitDef(ft) : null;
    const ftAir = !!ftDef?.fly;
    const ftDist = ft ? dist(e.x, e.y, ft.x, ft.y) : Infinity;
    if (!ft || ft.dead || (!world.hostile(e.side, ft.side) && !ftTrap) || !canTargetLayer(w, ftAir) || ftDist > effRange + 4.5) {
      e.focusTargetId = null;
    } else if (ftDist <= effRange) {
      let ftHidden = !!(ftDef?.stealth && !isStealthDetectedBySide(world, ft, e.side));
      if (!ftHidden && ft.kind === 'unit' && !ftAir && ftDist > SMOKE_RULES.visionDist && isInSmoke(world, ft.x, ft.y)) {
        ftHidden = !(world.scans || []).some(sc => world.allied(sc.side, e.side) && dist(ft.x, ft.y, sc.x, sc.y) <= sc.r);
      }
      if (!ftHidden) {
        target = ft;
        e.targetId = ft.id;
      }
    }
  }

  // V141 静默停火：未下达手动点名(attack)或强制炮击(forceFire)时禁止自动索敌开火，保护幻影/狙击伏击破隐时机
  if (e.kind === 'unit' && e.holdFire && e.order?.type !== 'attack' && e.order?.type !== 'forceFire') {
    if (e.targetId != null) e.targetId = null;
    return;
  }
  // P1-B 纯 move 赶路/撤退时压制隐身单位（防赶路自动开火破隐）与最小射程火炮（防撤退扭头露菊花吃侧背暴击）
  if (e.kind === 'unit' && e.order?.type === 'move' && (UNITS[e.type]?.stealth || w.minRange > 0)) {
    if (e.targetId != null) e.targetId = null;
    return;
  }

  if (!target && --e.scanCd <= 0) {
    e.scanCd = 10;
    const o = e.order?.type;
    const range = (o === 'attackmove' || o === 'patrol' || o === 'escort') && e.sight ? Math.max(e.sight, effRange) : effRange;
    const leash = e.kind === 'unit' && (o === 'guard' || o === 'hold' || o === 'escort') ? (o === 'hold' ? effRange : o === 'escort' ? 8.5 : 8) : null;
    target = acquireTarget(world, e, w, range, leash);
    if (target) e.targetId = target.id;
  }

  if (!target) return;

  const o = e.order?.type;
  const d = dist(e.x, e.y, target.x, target.y);
  if (d > effRange) {
    // 固守(hold)/idle/架设态绝不追击；只有 attack/attackmove/guard/escort（拴绳内）追击
    const chase = !e.sieged && (o === 'attack' || o === 'attackmove' || o === 'guard' || o === 'escort');
    if (e.kind === 'unit' && chase) {
      if ((e.repathCd = (e.repathCd || 0) - 1) <= 0) {
        e.repathCd = 15;
        world.setPath(e, target.x, target.y);
      }
    }
    return;
  }
  // V195: 长手风筝优先于停步清路执行（有最小射程的火炮/导弹车被贴脸时顺畅后撤拉开，不再每帧清空自己刚规划的后撤路径）
  if (w.minRange && d < w.minRange) {
    if (!e.sieged && e.kind === 'unit' && (e.order?.type === 'attack' || e.order?.type === 'attackmove' || e.order?.type === 'guard')) {
      if ((e.repathCd = (e.repathCd || 0) - 1) <= 0) {
        e.repathCd = 20;
        const dx = e.x - target.x, dy = e.y - target.y;
        const len = Math.hypot(dx, dy) || 1;
        world.setPath(e, e.x + (dx / len) * (w.minRange + 1.5), e.y + (dy / len) * (w.minRange + 1.5));
      }
    }
    return; // 贴脸盲区内打不了
  }
  // 巡逻/攻击移动/警戒/护航：进入有效射程后停下来开火（经典 RTS 行为），打完继续走
  if ((o === 'patrol' || o === 'attackmove' || o === 'guard' || o === 'escort') && e.path) e.path = null;

  e.dir = Math.atan2(target.y - e.y, target.x - e.x);
  if (e.cooldown > 0) return;
  // V75 自动防溢出集火：非手动点名(attack/turretFocus)时，若当前目标已被在途炮弹/导弹锁定必杀，立即转火射程内其他存活敌军，杜绝 10 炮齐射残血杂兵
  if (e.order?.type !== 'attack' && e.focusTargetId == null && w.projSpeed > 0) {
    const inDmg = getIncomingDamageMap(world);
    const effHp = target.hp + (target.shield || 0);
    if ((inDmg.get(target.id) || 0) >= effHp) {
      const alt = acquireTarget(world, e, w, effRange, null);
      if (alt && alt.id !== target.id && (inDmg.get(alt.id) || 0) < alt.hp + (alt.shield || 0)) {
        target = alt;
        e.targetId = alt.id;
        e.dir = Math.atan2(target.y - e.y, target.x - e.x);
      }
    }
  }
  e.cooldown = effectiveCooldown(world, e, w);
  fire(world, e, w, target);
}

// V75 按 tick 缓存各目标已锁定在途弹道预期伤害（纯确定性，O(P) 零多余开销）
export function getIncomingDamageMap(world) {
  if (world._inDmgTick === world.tickCount && world._inDmgMap) return world._inDmgMap;
  const map = new Map();
  for (const p of world.projectiles || []) {
    if (!p.homing || p.targetId == null) continue;
    const t = world.entities.get(p.targetId);
    if (!t || t.dead) continue;
    const pw = WEAPONS[p.weapon];
    if (!pw) continue;
    const armor = t.kind === 'building' ? 'building' : (world.unitDef(t)?.armor || 'light');
    const mult = DAMAGE_MULT[pw.dtype]?.[armor] ?? 1;
    const est = pw.dmg * (p.dmgMul || 1) * mult;
    map.set(t.id, (map.get(t.id) || 0) + est);
  }
  world._inDmgTick = world.tickCount;
  world._inDmgMap = map;
  return map;
}

export function canTargetLayer(weapon, airborne) {
  return airborne ? weapon.canAir : !weapon.airOnly;
}

function canEngage(world, e, w, target, slack = 1) {
  const isTrap = target.kind === 'building' && !!BUILDINGS[target.type]?.explosiveTrap;
  const manualTrap = isTrap && ((e.targetId === target.id && e.order?.type === 'attack') || (e.kind === 'building' && e.focusTargetId === target.id));
  if (!world.hostile(e.side, target.side) && !manualTrap) return false;
  const targetDef = world.unitDef(target);
  const isAir = !!targetDef?.fly;
  if (!canTargetLayer(w, isAir)) return false;
  if (target.kind === 'unit' && UNITS[target.type]?.stealth && !isStealthDetectedBySide(world, target, e.side)) return false;
  const d = dist(e.x, e.y, target.x, target.y);
  // V195: 战术烟幕同样阻断已有目标锁定（> 2.6 格地面单位被烟雾遮蔽时即刻脱锁，除非己方卫星扫描照射）
  if (target.kind === 'unit' && !isAir && d > SMOKE_RULES.visionDist && isInSmoke(world, target.x, target.y)) {
    const scanned = (world.scans || []).some(sc => world.allied(sc.side, e.side) && dist(target.x, target.y, sc.x, sc.y) <= sc.r);
    if (!scanned) return false;
  }
  return d <= effectiveRange(e, w, world) * slack;
}

function acquireTarget(world, e, w, range, leash) {
  let best = null, bestD = Infinity;
  const anchorX = e.order?.x ?? e.x, anchorY = e.order?.y ?? e.y;
  const inDmg = w.projSpeed > 0 ? getIncomingDamageMap(world) : null;
  // 防空单位优先打空（距离打 5 折参与最近比较），避免被地面肉盾吸火力
  const aaBias = leash === null && w.canAir && (e.type === 'hunter' || e.kind === 'building') ? 0.5 : 1;
  forEachInRadius(world, e.x, e.y, range, t => {
    if (t.dead || t.side === e.side) return;
    if (Math.abs(e.x - t.x) > range || Math.abs(e.y - t.y) > range) return;
    if (!world.hostile(e.side, t.side)) return;
    const distance = dist(e.x, e.y, t.x, t.y);
    if (distance > range || (leash !== null && dist(anchorX, anchorY, t.x, t.y) > leash)) return;
    const def = world.unitDef(t);
    const isAir = !!def?.fly;
    if (!canTargetLayer(w, isAir)) return;
    // 光学迷彩：走全阵营反隐判定（近身 / 卫星扫描 / 雷达 / 防空车 / 磁暴塔 / 光棱塔点亮即可全队集火）
    if (def?.stealth && !isStealthDetectedBySide(world, t, e.side)) return;
    // PR #26 战术烟雾弹遮蔽：烟雾内地面目标需近身 <= 2.6 格才能锁定（被卫星扫描照射则显形）
    if (t.kind === 'unit' && !isAir && distance > SMOKE_RULES.visionDist && isInSmoke(world, t.x, t.y)) {
      const scanned = (world.scans || []).some(sc => world.allied(sc.side, e.side) && dist(t.x, t.y, sc.x, sc.y) <= sc.r);
      if (!scanned) return;
    }
    // V47+V75 兵种克制权重 + 破甲易伤集火 + Boss 蓄力打断 + 在途弹道必杀防溢出分火
    const doomedMul = (inDmg && (inDmg.get(t.id) || 0) >= t.hp + (t.shield || 0)) ? 2.65 : 1;
    const score = scoreTargetPriority(world, e, w, t, distance, aaBias) * doomedMul;
    if (score < bestD) { bestD = score; best = t; }
  });
  return best;
}

export function fire(world, e, w, target) {
  const ups = world.upgrades?.[e.side];
  const vet = e.level || 0;
  const techBoost = (ups?.owned?.has('lens') && (e.weapon === 'prismW' || e.weapon === 'prismTowerW' || e.weapon === 'beam' || e.weapon === 'mirageW')) ? 'lens'
    : (ups?.owned?.has('overload') && e.weapon === 'teslaW') ? 'overload'
    : ups?.owned?.has('ap') ? 'ap' : null;
  world.events.push({ type: 'shot', w: e.weapon, side: e.side, x: e.x, y: e.y, vet, techBoost });
  // 齐射武器：先发第一枚，剩余进入连发队列
  if (w.burst) {
    e.burst = { left: w.burst - 1, targetId: target.id, cd: w.burstCd ?? w.burstDelay ?? 6 };
    fireOne(world, e, w, target, 0);
    return;
  }
  fireOne(world, e, w, target, 0);
}

// V128 强制炮击地面坐标开火（支持抛物线炮弹/多联火箭齐射/光棱/烈焰瞬时照射）
function fireGround(world, e, w, tx, ty) {
  const ups = world.upgrades?.[e.side];
  const vet = e.level || 0;
  const techBoost = (ups?.owned?.has('lens') && (e.weapon === 'prismW' || e.weapon === 'prismTowerW' || e.weapon === 'beam' || e.weapon === 'mirageW')) ? 'lens'
    : (ups?.owned?.has('overload') && e.weapon === 'teslaW') ? 'overload'
    : ups?.owned?.has('ap') ? 'ap' : null;
  world.events.push({ type: 'shot', w: e.weapon, side: e.side, x: e.x, y: e.y, vet, techBoost });
  if (w.burst) {
    e.burst = { left: w.burst - 1, ground: { x: tx, y: ty }, cd: w.burstCd ?? w.burstDelay ?? 6 };
    fireOneGround(world, e, w, tx, ty, 0);
    return;
  }
  fireOneGround(world, e, w, tx, ty, 0);
}

function fireOneGround(world, e, w, tx, ty, off = 0) {
  if (w.projSpeed > 0) e.recoil = 5;
  if (world.unitDef(e)?.stealth) e.cloak = ECON.cloak.reveal;
  const ups = world.upgrades?.[e.side];
  const vet = e.level || 0;
  const techBoost = (ups?.owned?.has('lens') && (e.weapon === 'prismW' || e.weapon === 'prismTowerW' || e.weapon === 'beam' || e.weapon === 'mirageW')) ? 'lens'
    : (ups?.owned?.has('overload') && e.weapon === 'teslaW') ? 'overload'
    : ups?.owned?.has('ap') ? 'ap' : null;
  const mo = world.unitDef(e)?.inf ? 0.3 : 0.55;
  world.fx.push({
    type: 'muzzle',
    weapon: e.weapon, vet, techBoost,
    x: e.x + Math.cos(e.dir) * mo, y: e.y + Math.sin(e.dir) * mo,
    dir: e.dir, big: w.dmg >= 60 || vet >= 2, ttl: 4, max: 4,
    alt: world.unitDef(e)?.fly ? 2.2 : 0,
  });
  const scrapMul = 1 + (e.scrapLevel || 0) * TRICK_RULES.scrapDmgPerLvl;
  const overchargeMul = (e.overcharged || 0) > 0 ? TRICK_RULES.overchargeDmgMul : 1;
  const ionEnergyMul = (w.dtype === 'energy' && (world.ionStormTicks || 0) > 0) ? 1.15 : 1;
  const mutDmgMul = world.mutatorDmgMul || 1;
  const aceAuraMul = (e.kind === 'unit' && isInspiredByAce(world, e)) ? ACE_AURA_RULES.dmgMul : 1;
  const dmgMul = (e.dmgMul || 1) * (ups?.fire || 1) * (ups?.wf?.[e.weapon] || 1) * scrapMul * overchargeMul * ionEnergyMul * mutDmgMul * aceAuraMul;
  const gx = Math.max(0.5, Math.min(world.w - 0.5, tx + off));
  const gy = Math.max(0.5, Math.min(world.h - 0.5, ty + off));

  if (w.projSpeed > 0) {
    world.projectiles.push({
      x: e.x, y: e.y, sx: e.x, sy: e.y, tx: gx, ty: gy, targetId: null,
      speed: w.projSpeed, weapon: e.weapon, side: e.side, srcId: e.id, vet, techBoost,
      dmgMul, homing: false, groundFire: true,
      alt0: unitAirAlt(e) || 0.35, alt1: 0.15,
      dir: Math.atan2(gy - e.y, gx - e.x),
      totalDist: Math.max(0.001, dist(e.x, e.y, gx, gy)),
    });
  } else {
    const dmg = w.dmg * dmgMul;
    const rad = (w.splash || 0) > 0 ? w.splash : 0.65;
    world.fx.push({
      type: 'beam', weapon: e.weapon, x1: e.x, y1: e.y, x2: gx, y2: gy,
      color: w.color ?? '#9fd8ff', ttl: 9, max: 9, jag: w.jag,
    });
    splashDamage(world, gx, gy, { ...w, dmg, splash: rad }, e, e.side, null);
    if (w.dtype === 'flame') igniteForestAround(world, gx, gy, Math.max(2.2, rad));
  }
}

function fireOne(world, e, w, target, off = 0) {
  if (w.projSpeed > 0) e.recoil = 5; // 炮管后坐（渲染动画用）
  // M5 幻影坦克首击伏击暴击：须在开火破隐前判定
  const isAmbush = e.type === 'mirage' && !(e.cloak > 0);
  if (world.unitDef(e)?.stealth) e.cloak = ECON.cloak.reveal; // 开火即现形
  // 枪口焰：磁暴线圈/激光塔等建筑即时能量武器从塔顶出弧，不再喷塔脚枪口焰；
  // 飞行单位（基洛夫/无人机）携带高度，枪口焰跟着挂载点走而不是喷在地面；
  // 步兵枪短，焰口贴身（0.3）而非按载具的 0.55 悬在半格外
  const ups = world.upgrades?.[e.side];
  const vet = e.level || 0;
  const techBoost = (ups?.owned?.has('lens') && (e.weapon === 'prismW' || e.weapon === 'prismTowerW' || e.weapon === 'beam' || e.weapon === 'mirageW')) ? 'lens'
    : (ups?.owned?.has('overload') && e.weapon === 'teslaW') ? 'overload'
    : ups?.owned?.has('ap') ? 'ap' : null;
  if (!(e.kind === 'building' && w.projSpeed <= 0)) {
    const mo = world.unitDef(e)?.inf ? 0.3 : 0.55;
    world.fx.push({
      type: 'muzzle',
      weapon: e.weapon, vet, techBoost,
      x: e.x + Math.cos(e.dir) * mo, y: e.y + Math.sin(e.dir) * mo,
      dir: e.dir, big: w.dmg >= 60 || isAmbush || vet >= 2, ttl: 4, max: 4,
      alt: world.unitDef(e)?.fly ? 2.2 : 0,
    });
  }
  const scrapMul = 1 + (e.scrapLevel || 0) * TRICK_RULES.scrapDmgPerLvl;
  const overchargeMul = (e.overcharged || 0) > 0 ? TRICK_RULES.overchargeDmgMul : 1;
  const ionEnergyMul = (w.dtype === 'energy' && (world.ionStormTicks || 0) > 0) ? 1.15 : 1;
  const mutDmgMul = world.mutatorDmgMul || 1;
  const aceAuraMul = (e.kind === 'unit' && isInspiredByAce(world, e)) ? ACE_AURA_RULES.dmgMul : 1;
  let dmg = w.dmg * (e.dmgMul || 1) * (ups?.fire || 1) * (ups?.wf?.[e.weapon] || 1) * scrapMul * overchargeMul * ionEnergyMul * mutDmgMul * aceAuraMul; // 老兵 + 全军火力 + 武器专属 + 废料改装 + 超频充能 + 离子风暴增幅 + 变异规则 + 王牌光环
  // PR #26 + P0-B 经典红警「光棱充能折射」：附近最多 3 台友方光棱汇聚增伤（+25%/台），同步消耗支援台 18t 充能冷却（杜绝零成本无限全速串联）
  if (e.type === 'prism' && e.weapon === 'prismW') {
    const supporters = findPrismSupporters(world, e);
    if (supporters.length > 0) {
      dmg *= 1 + supporters.length * COMBO_RULES.prismLinkBonus;
      for (const sup of supporters) {
        sup.cooldown = Math.max(sup.cooldown || 0, 18);
        world.fx.push({
          type: 'prismLink', side: e.side,
          x1: sup.x, y1: sup.y, x2: e.x, y2: e.y,
          ttl: 11, max: 11,
        });
      }
      if (e.side === world.humanSide && world.tickCount - (e._lastPrismLinkTxt ?? -999) >= 45) {
        e._lastPrismLinkTxt = world.tickCount;
        world.fx.push({ type: 'text', text: `✦ 光棱充能 ×${supporters.length + 1}!`, color: '#7ef9ff', x: e.x, y: e.y - 1.1, ttl: 52, max: 52 });
      }
    }
  }
  // V93 蓝军专属「光棱塔串联折射防御网」：附近最多 3 座友方光棱塔汇聚激光束，每座增伤 +40%（最高 +120%）
  if (e.type === 'prism_tower' && e.weapon === 'prismTowerW') {
    const relays = findPrismTowerSupporters(world, e);
    if (relays.length > 0) {
      dmg *= 1 + relays.length * 0.40;
      for (const sup of relays) {
        sup.cooldown = Math.max(sup.cooldown || 0, 12);
        world.fx.push({
          type: 'prismLink', side: e.side,
          x1: sup.x, y1: sup.y, x2: e.x, y2: e.y,
          ttl: 13, max: 13,
        });
      }
      if (e.side === world.humanSide && world.tickCount - (e._lastPrismLinkTxt ?? -999) >= 45) {
        e._lastPrismLinkTxt = world.tickCount;
        world.fx.push({ type: 'text', text: `✦ 光棱塔串联 ×${relays.length + 1}!`, color: '#88f8ff', x: e.x, y: e.y - 1.25, ttl: 56, max: 56 });
      }
    }
  }
  if (isAmbush) {
    dmg *= UNIT_SKILLS.mirage.ambushMul;
    if (e.side === world.humanSide) {
      world.fx.push({ type: 'text', text: `🌲 伏击暴击 ×${UNIT_SKILLS.mirage.ambushMul}!`, color: '#ffe066', x: target.x, y: target.y - 0.75, ttl: 64, max: 64 });
      world.events.push({ type: 'shatterCrit', x: target.x, y: target.y });
    }
  } else if ((e.ambushBoost || 0) > 0) {
    // V208 幽灵游击营「幽灵烟幕突袭」首击伏击强化 (+35%)
    dmg *= 1.35;
    e.ambushBoost = 0;
    if (e.side === world.humanSide) {
      world.fx.push({ type: 'text', text: '⚡ 烟幕突袭 ×1.35!', color: '#d4a6ff', x: target.x, y: target.y - 0.75, ttl: 58, max: 58 });
    }
  }
  // 白隼「弧光」升级为高能双联束标记（渲染层绘双核心 + 星爆）
  if (w.projSpeed <= 0) {
    // 即时命中：火焰喷射 / 激光 / 粒子光束 / 子弹
    const energy = w.dtype === 'energy';
    const isFlame = w.dtype === 'flame';
    if (isFlame) {
      world.fx.push({
        type: 'flameJet',
        weapon: e.weapon, side: e.side,
        x1: e.x, y1: e.y, x2: target.x, y2: target.y,
        ttl: 12, max: 12,
      });
      igniteForestAround(world, target.x, target.y, 2.2, e.side);
    } else {
      world.fx.push({
        type: energy ? 'beam' : 'tracer',
        weapon: e.weapon, vet, techBoost,
        side: e.side,
        x1: e.x, y1: e.y, x2: target.x, y2: target.y,
        alt1: e.kind === 'building' ? 1.0 : e.type === 'falcon' ? 0.65 : undefined, // 磁暴线圈从塔顶/白隼从机腹出束
        alt2: target.kind === 'building' ? 0.9 : target.type === 'falcon' ? 0.65 : undefined,
        color: isAmbush ? '#ffffff' : (w.color ?? (energy ? PAINTS[world.paint(e.side)].color : '#ffe9a8')),
        ttl: energy ? (isAmbush || vet >= 2 ? 12 : 9) : 4, max: energy ? (isAmbush || vet >= 2 ? 12 : 9) : 4,
        jag: w.jag, // 磁暴锯齿电弧
        twin: e.type === 'falcon' || isAmbush || vet >= 2,
      });
    }
    if (w.stun && target.kind === 'unit') {
      // 轻型便携磁暴微晕（<=20t）对同一目标有 2.5s 抗控窗口，杜绝 3 磁暴步兵无限硬控锁死重甲/泰坦
      const microStun = w.stun <= 20;
      if (!microStun || world.tickCount >= (target._microStunImmUntil || 0)) {
        target.stun = Math.max(target.stun || 0, w.stun); // V195: 磁暴麻痹取最大值，绝不缩短长 EMP 瘫痪
        target._stunAttackerId = e?.id ?? null;
        target._stunAttackerSide = e?.side ?? null;
        if (microStun) target._microStunImmUntil = world.tickCount + 75;
      }
    }
    if (w.clearGarrison > 0 && target.kind === 'building' && target.garrison?.length > 0 && world.hostile(e.side, target.side)) {
      clearGarrisonOccupants(world, target, w.clearGarrison, e, isFlame ? 'flame' : 'sniper');
    }
    if (isFlame && w.splash > 0) {
      splashDamage(world, target.x, target.y, { ...w, dmg }, e, e.side);
    } else {
      applyDamage(world, target, dmg, w.dtype, e);
    }
    if (isAmbush && target.kind === 'unit' && !target.dead) {
      target.cripple = Math.max(target.cripple || 0, 36);
    }
    const extraChain = ((energy && e.side === 'player' && world.survivalMods?.prismChain) ? world.survivalMods.prismChain : 0)
      + ((e.overcharged || 0) > 0 && e.type === 'tesla' ? 1 : 0);
    const totalChain = (w.chain || 0) + (w.refract || 0) + extraChain;
    if (totalChain > 0) {
      chainArcs(world, e, {
        ...w,
        chain: totalChain,
        chainFall: w.chainFall ?? w.refractFall ?? 0.65,
        chainRange: w.refractRange ?? 3.6,
      }, target, dmg); // 链式跳跃（磁暴电弧/光棱折射/光棱塔二次折射/肉鸽全军连锁流）
    }
  } else {
    // V75 即刻累加至本 tick 在途伤害缓存，保证同一 tick 内同帧开火的其余单位立即识别必杀并分火！
    if (w.homing ?? w.dtype === 'missile') {
      const inDmg = getIncomingDamageMap(world);
      const armor = target.kind === 'building' ? 'building' : (world.unitDef(target)?.armor || 'light');
      const mult = DAMAGE_MULT[w.dtype]?.[armor] ?? 1;
      inDmg.set(target.id, (inDmg.get(target.id) || 0) + dmg * mult);
    }
    world.projectiles.push({
      x: e.x, y: e.y + off, targetId: target.id, tx: target.x, ty: target.y,
      speed: w.projSpeed, weapon: e.weapon, side: e.side, srcId: e.id, vet, techBoost,
      dmgMul: (e.dmgMul || 1) * (ups?.fire || 1) * (ups?.wf?.[e.weapon] || 1) * scrapMul * overchargeMul * ionEnergyMul * mutDmgMul * aceAuraMul,
      // 轮49：homing 与 dtype 解耦（此前只有导弹追踪；泰坦电磁炮弹末端制导，设定自洽，
      // 否则高速炮打移动靶全脱靶，$3200 终极被 $2800 碾压）
      homing: w.homing ?? w.dtype === 'missile',
      // 空投弹道 / 高空防空拦截：精准记录发射高度 alt0 与目标飞行高度 alt1，供 3D 弹道曲线与高空防空爆闪渲染
      alt0: unitAirAlt(e) || (e.kind === 'building' ? 0.95 : 0.35),
      alt1: unitAirAlt(target) || (target.kind === 'building' ? 0.65 : 0.35),
      dir: Math.atan2(target.y - e.y, target.x - e.x),
      totalDist: Math.max(0.001, dist(e.x, e.y, target.x, target.y)),
    });
  }
}

// 链式跳跃伤害（磁暴线圈电弧 / 光棱坦克折射束）：
// 从主目标向 3.6 格内最近的敌方地面单位逐级跳，伤害按 chainFall 衰减
function chainArcs(world, e, w, first, dmg) {
  let from = first;
  const hit = new Set([first.id]);
  for (let i = 0; i < w.chain; i++) {
    let best = null, bd = Infinity;
    for (const t of world.entities.values()) {
      if (t.dead || hit.has(t.id) || t.kind !== 'unit' || !world.hostile(e.side, t.side)) continue;
      const def = world.unitDef(t);
      if (def?.fly) continue; // 电弧/折射贴地跳跃，不打空中
      if (def?.stealth && !isStealthDetectedBySide(world, t, e.side)) continue;
      const d = dist(from.x, from.y, t.x, t.y);
      const maxJump = w.chainRange ?? 3.6;
      if (d < maxJump && d < bd) { bd = d; best = t; }
    }
    if (!best) break;
    hit.add(best.id);
    world.fx.push({
      type: 'beam', weapon: e.weapon, x1: from.x, y1: from.y, x2: best.x, y2: best.y,
      alt1: e.kind === 'building' && i === 0 ? 1.0 : undefined,
      color: w.color ?? '#9fd8ff', ttl: 8, max: 8, jag: w.jag,
    });
    const d2 = dmg * Math.pow(w.chainFall ?? 0.6, i + 1);
    if (w.stun) {
      const microStun = w.stun <= 20;
      if (!microStun || world.tickCount >= (best._microStunImmUntil || 0)) {
        best.stun = Math.max(best.stun || 0, w.stun); // V195: 链式磁暴取最大值，绝不覆盖长 EMP 瘫痪
        best._stunAttackerId = e?.id ?? null;
        best._stunAttackerSide = e?.side ?? null;
        if (microStun) best._microStunImmUntil = world.tickCount + 75;
      }
    }
    applyDamage(world, best, d2, w.dtype, e);
    from = best;
  }
}

export function updateProjectiles(world) {  const list = world.projectiles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    const w = WEAPONS[p.weapon];
    const target = p.targetId != null ? world.entities.get(p.targetId) : null;
    const tracking = p.homing && target && !target.dead && world.hostile(p.side, target.side);
    if (tracking) { p.tx = target.x; p.ty = target.y; }

    const d = dist(p.x, p.y, p.tx, p.ty);
    if (d <= Math.max(p.speed, 0.35)) {
      // 命中
      const source = world.entities.get(p.srcId);
      const src = source?.side === p.side ? source : null;
      const scaledW = { ...w, dmg: w.dmg * (p.dmgMul || 1) };
      let directHitId = null;
      if (tracking) {
        applyDamage(world, target, scaledW.dmg, w.dtype, src);
        directHitId = target.id;
      } else if (target && !target.dead && world.hostile(p.side, target.side)
        && dist(target.x, target.y, p.tx, p.ty) <= Math.max(0.95, (w.splash || 0) * 0.75)) {
        applyDamage(world, target, scaledW.dmg, w.dtype, src);
        directHitId = target.id;
      }
      const effSplash = p.groundFire ? ((w.splash || 0) > 0 ? w.splash : 0.72) : (w.splash || 0);
      if (effSplash > 0) splashDamage(world, p.tx, p.ty, { ...scaledW, splash: effSplash }, src, p.side, directHitId);
      if (p.groundFire && (w.dtype === 'flame' || w.dtype === 'shell' || w.dtype === 'missile')) {
        igniteForestAround(world, p.tx, p.ty, Math.max(1.8, effSplash));
      }
      // PR #22+P1 焦土铝热燃烧弹流派：重型炮弹/导弹落地点燃 4.5s 烈焰火海（焦土 2 件套范围 +25%）
      if (p.side === 'player' && world.survivalMods?.napalm && (w.dtype === 'shell' || w.dtype === 'missile') && w.dmg >= 40) {
        if ((world.fallouts?.length ?? 0) < 10) {
          const napalmR = world.survivalMods.pyroSet >= 1 ? 2.65 : 2.1;
          const napalmDps = world.survivalMods.pyroSet >= 1 ? 34 : 28;
          world.fallouts.push({ side: p.side, x: p.tx, y: p.ty, r: napalmR, ttl: 135, max: 135, fire: true, dps: napalmDps });
        }
      }
      const airAlt = (tracking && unitAirAlt(target)) || (p.alt1 > 0.9 ? p.alt1 : 0);
      world.fx.push({
        type: 'boom', weapon: p.weapon, vet: p.vet || 0, techBoost: p.techBoost, dir: p.dir,
        x: p.tx, y: p.ty, r: w.splash > 0 ? w.splash : 0.5, ttl: 12, max: 12,
        ...(airAlt > 0 ? { alt: airAlt } : {}),
      });
      world.events.push({ type: 'boom', big: w.splash >= 1, weapon: p.weapon, vet: p.vet || 0, x: p.tx, y: p.ty });
      list.splice(i, 1);
      continue;
    }
    p.x += ((p.tx - p.x) / d) * p.speed;
    p.y += ((p.ty - p.y) / d) * p.speed;
  }
}

export function splashDamage(world, x, y, w, src = null, side = src?.side, excludeId = null) {
  const isOrdnance = w.dtype !== 'bullet' && ((w.splash || 0) >= 1.2 || w.dtype === 'shell' || w.dtype === 'missile');
  // PR #23+V195 可破坏桥梁：仅真实重火炮/导弹/高爆溅射对跨河大桥造成毁伤，杜绝轻武器打地板磨桥
  if (isOrdnance) damageBridgesInRadius(world, x, y, w.splash, w.dmg, src);
  // V81+V195 重型炮击/航弹/油料/超武落地留下持久弹坑掩体（步枪机枪与烈焰不炸坑）
  if (isOrdnance && w.dtype !== 'flame' && (w.splash || 0) >= CRATER_RULES.minSplash) {
    stampCrater(world, x, y, w.splash);
  }
  // V128+V195 高爆火力炮击可就地扫雷排爆（清扫敌方潜伏反装甲雷场）
  if (isOrdnance && world.mines?.length && (w.splash || 0) >= 1.2) {
    for (let mi = world.mines.length - 1; mi >= 0; mi--) {
      const m = world.mines[mi];
      if (side && !world.hostile(side, m.side)) continue;
      if (dist(x, y, m.x, m.y) <= w.splash) {
        world.mines.splice(mi, 1);
        world.fx.push({ type: 'boom', x: m.x, y: m.y, r: 1.2, ttl: 12, max: 12 });
      }
    }
  }
  const friendlyFire = side === null;
  for (const t of [...world.entities.values()]) {
    if (excludeId != null && t.id === excludeId) continue;
    const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
    if (t.dead || (side && !world.hostile(side, t.side) && !isTrap)) continue;
    // V195: 溅射严格校验对空层，纯对地武器（canAir === false）严禁误炸头顶空中旗舰/战机
    if (t.kind === 'unit' && world.unitDef(t)?.fly && w.canAir === false) continue;
    const d = dist(x, y, t.x, t.y);
    if (d > w.splash) continue;
    const falloff = d < w.splash * 0.5 ? 1 : 0.5;
    applyDamage(world, t, w.dmg * falloff, w.dtype, src, { noFlank: true, friendlyFire });
    // 重型爆炸物理冲击波击退（仅对存活地面单位生效，严格校验可通行格，绝不穿墙/落水）
    if (!t.dead && t.kind === 'unit' && w.splash >= 1.5) {
      const def = world.unitDef(t);
      if (def && !def.fly) {
        const push = (def.inf ? 0.65 : def.armor === 'light' ? 0.36 : 0.14) * falloff;
        const ux = d > 0.02 ? (t.x - x) / d : Math.cos(t.id * 1.1);
        const uy = d > 0.02 ? (t.y - y) / d : Math.sin(t.id * 1.1);
        const nx = Math.min(world.w - 0.5, Math.max(0.5, t.x + ux * push));
        const ny = Math.min(world.h - 0.5, Math.max(0.5, t.y + uy * push));
        if (!world.isBlocked(Math.floor(nx), Math.floor(ny))) {
          t.x = nx;
          t.y = ny;
        }
      }
    }
  }
}

export function applyDamage(world, target, raw, dtype, src = null, opts = null) {
  if (target.dead || (src && !opts?.friendlyFire && world.allied(src.side, target.side))) return;
  if (target.kind === 'building' && BUILDINGS[target.type]?.indestructible) return;
  if (target.kind === 'building' && BUILDINGS[target.type]?.explosiveTrap && (target._chainFuse || 0) > 0) return;
  const armor = target.kind === 'building' ? 'building' : world.unitDef(target).armor;
  const mult = DAMAGE_MULT[dtype][armor] ?? 1;
  if (mult <= 0) return;
  const ups = world.upgrades?.[target.side];
  // 复合装甲护单位、装甲工事护建筑（独立科技线）。
  // 承伤倍率按"乘法"生效（value=1/1.2 即 ×0.833=-17%）——写成除法会把减伤变成增伤
  const armorUp = target.kind === 'building' ? (ups?.barmor || 1) : (ups?.armor || 1);
  let damage = raw * mult * armorUp;
  // V51 极光棱镜师子阵营特化：光棱 / 激光 / 指挥官聚焦光束火力 +14%
  const prismMul = src?.side ? (world.subFaction?.[src.side]?.prismFireMul || 1) : 1;
  if (prismMul > 1 && src && (src.weapon === 'prismW' || src.weapon === 'prismTowerW' || src.weapon === 'laserT' || src.weapon === 'vanguardW' || src.weapon === 'beam')) {
    damage *= prismMul;
  }
  // 卫星扫描目标标记增伤：处于友军卫星扫描区内的敌军承受 +15% 精确打击伤害
  if (src?.side && world.scans?.length && world.hostile(src.side, target.side)) {
    if (world.scans.some(sc => world.allied(sc.side, src.side) && dist(target.x, target.y, sc.x, sc.y) <= sc.r)) {
      damage *= 1.15;
    }
  }
  // 步坦协同实战收益：步兵得装甲掩护 +12% 火力，地面载具得步兵伴随护卫 -10% 承伤
  if (!opts?.noFlank && !world.rift) {
    if (src?.kind === 'unit' && world.unitDef(src)?.inf && hasCombinedArmsSupport(world, src)) {
      damage *= COMBINED_ARMS_RULES.infDmgMul;
    }
    if (target.kind === 'unit' && !world.unitDef(target)?.inf && !world.unitDef(target)?.fly && hasCombinedArmsSupport(world, target)) {
      damage *= COMBINED_ARMS_RULES.vehDmgTakenMul;
    }
  }
  // PR #23 战略高地俯射优势：居高临下打击低地目标获得 +12% 伤害加成
  if (!opts?.noFlank && src && entityOnHighGround(world, src) && !entityOnHighGround(world, target)
    && !(target.kind === 'unit' && world.unitDef(target)?.fly)) {
    damage *= TERRAIN_RULES.highGround.dmgMul;
  }
  // PR #21 侧背薄弱装甲暴击（绕后 >125° 引擎舱定向射击重型地面载具：1.45× 穿甲暴击；不含范围震波/白隼冲击波）
  let isFlankCrit = false;
  if (!opts?.noFlank && src && src.kind === 'unit' && src.type !== 'falcon' && target.kind === 'unit'
    && armor === 'heavy' && !world.unitDef(target)?.fly
    && (!world.unitDef(src)?.inf || raw >= 25)
    && dist(src.x, src.y, target.x, target.y) >= 0.75) {
    const atkAngle = Math.atan2(src.y - target.y, src.x - target.x);
    const angleDiff = Math.abs(Math.atan2(Math.sin(atkAngle - (target.dir ?? 0)), Math.cos(atkAngle - (target.dir ?? 0))));
    if (angleDiff > 2.18) {
      isFlankCrit = true;
      if (world.stats?.[src.side]) world.stats[src.side].flankCrits = (world.stats[src.side].flankCrits || 0) + 1;
      damage *= 1.45 + (world.flankBonus?.[src.side] || 0);
      if (world.tickCount - (target.lastFlankFx ?? -999) >= 24) {
        target.lastFlankFx = world.tickCount;
        world.fx.push({ type: 'flankCrit', x: target.x, y: target.y, dir: atkAngle, ttl: 14, max: 14 });
        if (src.side === world.humanSide) {
          world.fx.push({ type: 'text', text: '⚡ 侧背暴击!', color: '#ffae38', x: target.x, y: target.y - 0.65, ttl: 48, max: 48 });
          world.events.push({ type: 'flankCrit', x: target.x, y: target.y });
        }
      }
    }
  }
  // PR #22+P1 肉鸽高压电磁过载塔（防御塔 +35% 伤害 + 0.8s EMP 瘫痪，带抗控递减窗口与 Boss 抗性，杜绝无限晕死 Boss）
  if (src?.kind === 'building' && src.side === 'player' && world.survivalMods?.towerEmp) {
    damage *= 1.35;
    if (target.kind === 'unit' && !target.dead && world.tickCount >= (target._empImmuneUntil || 0)) {
      const isBoss = !!target.isBoss;
      target.stun = Math.max(target.stun || 0, isBoss ? 12 : 24);
      target._empImmuneUntil = world.tickCount + (isBoss ? 180 : 90);
      target._stunAttackerId = src?.id ?? null;
      target._stunAttackerSide = src?.side ?? null;
    }
  }
  // P1 局外钢铁堡垒基石：己方防御塔伤害加成
  if (src?.kind === 'building' && world.turretDmgMul?.[src.side] > 1) {
    damage *= world.turretDmgMul[src.side];
  }
  // P1 无尽生存 4 流派套装协同（焦土 2 件套重炮/火焰 +15%；连锁 4 件套能量命中破甲）
  if (src?.side === 'player' && world.survivalMods) {
    if (world.survivalMods.pyroSet >= 1 && (dtype === 'shell' || dtype === 'flame' || dtype === 'missile')) {
      damage *= 1.15;
    }
    if (world.survivalMods.chainSet >= 2 && dtype === 'energy' && target.kind === 'unit' && !target.dead) {
      target.shred = Math.min(TACTIC_RULES.shredMaxStacks, (target.shred || 0) + 1);
      target.shredT = Math.max(target.shredT || 0, TACTIC_RULES.shredDuration);
    }
  }
  // M5 基洛夫与 V88 长剑巡航导弹车建筑克星（对建筑专属破阵倍率）
  const srcWep = src?.weapon ? WEAPONS[src.weapon] : null;
  if (target.kind === 'building') {
    if (src?.type === 'kirov') damage *= UNIT_SKILLS.kirov.buildingMul;
    else if (srcWep?.buildingMul > 1) damage *= srcWep.buildingMul;
  }
  // V88 空天航母「陨星」近防拦截网：对防空导弹伤害减免 28%
  const attackerAir = !!(src && src.kind === 'unit' && UNITS[src.type]?.fly);
  if (target.kind === 'unit' && target.type === 'carrier' && (dtype === 'missile' || (dtype === 'energy' && attackerAir)) && UNIT_SKILLS.carrier?.aaDmgMul) {
    damage *= UNIT_SKILLS.carrier.aaDmgMul;
  }
  // PR #26 战术烟雾内减伤 -25%（仅远程打击）
  if (!opts?.noFlank && target.kind === 'unit' && !world.unitDef(target)?.fly && isInSmoke(world, target.x, target.y)) {
    damage *= SMOKE_RULES.dmgMul;
  }
  // V81 英雄连风格弹坑掩体：步兵伏入重炮/空袭炸出的弹坑获得 -25% 伤害减免（喷火与清楼武器无视掩体）
  if (dtype !== 'flame' && !(src && WEAPONS[src.weapon]?.clearGarrison > 0) && unitInCraterCover(world, target)) {
    damage *= CRATER_RULES.dmgMul;
  }
  // V47/V48 步兵伏地压制轻掩体减伤（子弹 -15%）& 重甲熔甲破防易伤（每层 +10%，满 3 层 +30%）+ 精准穿甲「破甲爆裂」
  let didShatter = false;
  if (target.kind === 'unit') {
    if (target.suppressed > 0 && dtype === 'bullet') damage *= TACTIC_RULES.suppressCoverDmgMul;
    if (target.shred > 0) damage *= 1 + target.shred * TACTIC_RULES.shredDmgPerStack;
    if (!opts?.noCombo) {
      const shMul = tryArmorShatter(world, target, src);
      if (shMul > 1) {
        damage *= shMul;
        didShatter = true;
        if (world.events.length < 160) world.events.push({ type: 'armorShatter', x: target.x, y: target.y });
      }
    }
  }
  // PR #26 元素团战连携「⚡ 超导破甲」：目标处于 EMP/磁暴瘫痪态被重炮/导弹/光棱命中 → +35% 爆伤 + 感生电弧溅射！
  const canSuperconduct = !opts?.noCombo && src && target.stun > 0
    && ((dtype === 'shell' || dtype === 'missile') && raw >= 40
      || (src.weapon === 'prismW' || src.weapon === 'prismTowerW' || src.weapon === 'vanguardW'));
  if (canSuperconduct) {
    damage *= COMBO_RULES.superconductDmgMul;
    if (world.tickCount - (target.lastSuperconduct ?? -999) >= 24) {
      target.lastSuperconduct = world.tickCount;
      world.fx.push({ type: 'superconduct', side: src.side, x: target.x, y: target.y, r: 2.2, ttl: 16, max: 16 });
      if (src.side === world.humanSide || target.side === world.humanSide) {
        world.fx.push({ type: 'text', text: '⚡ 超导破甲!', color: '#74f7ff', x: target.x, y: target.y - 1.15, ttl: 54, max: 54 });
        world.events.push({ type: 'flankCrit', x: target.x, y: target.y });
      }
      // 向周围最多 2 名敌军跳出感生电弧
      let jumped = 0;
      for (const other of [...world.entities.values()]) {
        if (jumped >= COMBO_RULES.superconductMaxArcs) break;
        if (other.dead || other.id === target.id || !world.hostile(src.side, other.side)) continue;
        if (dist(target.x, target.y, other.x, other.y) > COMBO_RULES.superconductArcRange) continue;
        world.fx.push({
          type: 'beam', side: src.side, x1: target.x, y1: target.y, x2: other.x, y2: other.y,
          color: '#7ef9ff', ttl: 10, max: 10, jag: true,
        });
        applyDamage(world, other, COMBO_RULES.superconductArcDmg, 'energy', src, { noFlank: true, noCombo: true });
        jumped++;
      }
    }
  }
  // PR #25 城市战术堡垒驻防减伤（普通火力 -35% 伤害；烈焰喷火无视掩体且直接清楼）
  if (target.kind === 'building' && target.garrison?.length > 0 && dtype !== 'flame') {
    damage *= BUILDINGS[target.type]?.garrisonDmgMul ?? TERRAIN_RULES.garrison.dmgMul;
  }
  // M5 战术铁幕（4s 减伤 70%）与天启聚变冲锋（5s 减伤 55%）
  if (target.kind === 'unit' && target.ironCurtain > 0) {
    damage *= POWERS.ironcurtain.dmgMul;
  }
  if (target.kind === 'unit' && target.juggernaut > 0) {
    damage *= HERO_SKILLS.apoc.dmgMul;
  }
  // PR #24 红军磁暴突击英雄被动战术光环：5.5 格内友军承伤 -15%（V51 复用空间索引 volkovs 列表零全图遍历）
  if (target.kind === 'unit') {
    const volkSpec = UNITS.volkov;
    const volks = world._spatial?.tick === world.tickCount ? world._spatial.volkovs : null;
    const pool = volks ?? world.entities.values();
    for (const ally of pool) {
      if (ally.kind !== 'unit' || ally.dead || ally.type !== 'volkov') continue;
      if (!world.allied(ally.side, target.side)) continue;
      if (dist(target.x, target.y, ally.x, ally.y) <= volkSpec.auraRadius) {
        damage *= volkSpec.auraArmorMul;
        break;
      }
    }
  }
  if (world.rift && target.kind === 'unit') for (const side of world.sideIds) {
    const hero = world.rift.pilots[side].unit;
    if (!hero?.field || !world.allied(side, target.side) || dist(target.x, target.y, hero.x, hero.y) > RIFT.field.radius) continue;
    const absorbed = damage * RIFT.field.absorb;
    damage -= absorbed;
    hero.field.charge = Math.min(RIFT.field.cap, hero.field.charge + absorbed);
    addNovaCharge(world, side, absorbed * RIFT.nova.absorbRate);
    if (absorbed >= 4) {
      world.fx.push({ type: 'absorb', side, x1: target.x, y1: target.y, x2: hero.x, y2: hero.y, ttl: 10, max: 10 });
    }
    break;
  }
  if (world.rift && src?.type === 'falcon' && damage > 0 && src.side !== target.side) {
    addNovaCharge(world, src.side, damage * RIFT.nova.dmgRate);
  }
  if (damage > 0) {
    target.lastHitTick = world.tickCount;
    // V263 己方采矿车遇袭专属无线电双响告警（限频 8s，避免连续机炮扫射刷屏）
    if (target.kind === 'unit' && target.type === 'harvester' && target.side === world.humanSide
      && src && world.hostile(target.side, src.side)
      && (world.tickCount - (world._harvDistressTick ?? -999)) >= 160) {
      world._harvDistressTick = world.tickCount;
      world.events.push({ type: 'harvDistress', x: target.x, y: target.y });
    }
  }
  // M5+V88 偏导能量护盾（先于本体 HP 吸收伤害；极光粒子束等破盾武器对护盾造成 2× 穿透爆破！）
  let absorbedShield = 0;
  if (target.shield > 0 && damage > 0) {
    const shMul = srcWep?.shieldMul || 1;
    const shieldDmg = damage * shMul;
    absorbedShield = Math.min(target.shield, shieldDmg);
    target.shield -= absorbedShield;
    damage = Math.max(0, damage - absorbedShield / shMul);
    if (absorbedShield >= 4) {
      world.fx.push({ type: 'shieldHit', x: target.x, y: target.y, r: 1.0, ttl: 10, max: 10 });
      world.events.push({ type: 'shieldHit', x: target.x, y: target.y });
    }
  }
  // V88 极光粒子束 / 特种武器附带断履减速与即时破甲（护盾命中同样触发！）
  if ((damage > 0 || absorbedShield > 0) && target.kind === 'unit' && !target.dead && srcWep) {
    if (srcWep.cripple > 0 && !world.unitDef(target)?.fly) {
      target.cripple = Math.max(target.cripple || 0, srcWep.cripple);
    }
    if (srcWep.bonusShred > 0) {
      target.shred = Math.min(TACTIC_RULES.shredMaxStacks, (target.shred || 0) + srcWep.bonusShred);
      target.shredT = Math.max(target.shredT || 0, TACTIC_RULES.shredDuration);
    }
  }
  target.hp -= damage;
  // PR #22+P1 肉鸽战地纳米吸能（18%）+ 焦土 4 件套烈焰回能（+8%）
  if (damage > 0 && src?.kind === 'unit' && src.side === 'player' && !src.dead && world.survivalMods) {
    const leech = (world.survivalMods.vampiric ? 0.18 : 0) + (world.survivalMods.pyroSet >= 2 ? 0.08 : 0);
    if (leech > 0) {
      src.hp = Math.min(src.maxHp, src.hp + damage * leech);
      if (src.maxShield > 0) src.shield = Math.min(src.maxShield, (src.shield || 0) + damage * Math.min(0.2, leech * 0.67));
    }
  }
  target.flash = 4; // 受击闪白（渲染用）
  // PR #12/#13 分材质+分克制打击视觉与听觉反馈（跳弹刮痧 / 混凝土碎石粉尘 / 复合甲偏导 / 克制破甲星爆）
  const isCompHit = !!(ups?.owned?.has('composite') && armor === 'heavy');
  if (damage > 0 && world.fx.length < 180) {
    world.fx.push({
      type: 'hitMat',
      x: target.x, y: target.y,
      alt: target.kind === 'building' ? 0.65 : (world.unitDef(target)?.fly ? 1.8 : 0.42),
      armor, mult, dtype,
      dir: src ? Math.atan2(target.y - src.y, target.x - src.x) : 0,
      vet: src?.level || 0,
      comp: isCompHit,
      ttl: 8, max: 8,
    });
  }
  if (damage > 0 && world.events.length < 160
    && (isFlankCrit || (mult <= 0.5 && armor === 'heavy') || armor === 'building' || isCompHit || mult >= 1.2 || (src?.level || 0) >= 2)) {
    world.events.push({
      type: 'hitMat', x: target.x, y: target.y,
      armor, mult, dtype, vet: src?.level || 0, comp: isCompHit,
    });
  }
  // V81 重甲跳弹可读性飘字（轻武器打重甲 mult <= 0.5 时限频提示，让玩家一眼识别护甲克制）
  if (damage > 0 && mult <= 0.5 && armor === 'heavy'
    && (src?.side === world.humanSide || target.side === world.humanSide)
    && world.tickCount - (target._lastRicochetFx ?? -999) >= 48) {
    target._lastRicochetFx = world.tickCount;
    world.fx.push({
      type: 'ricochet',
      x: target.x, y: target.y,
      dir: src ? Math.atan2(target.y - src.y, target.x - src.x) : 0,
      ttl: 12, max: 12,
    });
  }
  if (world.unitDef(target)?.stealth) target.cloak = Math.max(target.cloak || 0, 45); // 受击显形 1.5s
  if (damage > 0) applyCombatStatuses(world, target, raw, dtype, src, isFlankCrit, didShatter);
  world.onDamaged(target, src);
  if (target.hp <= 0) world.killEntity(target, src);
}
