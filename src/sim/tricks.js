// V52 红警灵魂骚套路与上瘾小巧思核心模拟模块
// 涵盖：
// 1. 工程师破门劫车（EMP/磁暴瘫痪、残血 ≤35% 重甲或敌方采矿车可直接劫持策反！）
// 2. 敌营渗透三大红警彩蛋（占敌矿厂窃库 25% / 占电厂令敌营短路断电 8s / 占兵营重工窃取 3 次天生 Lv1 老兵蓝图）
// 3. GLA 式战地废料吞噬改装（地面战车/机甲碾压回收敌我燃烧残骸：返现 + 回血 12% + 最高 2 层 ⚙×2 武器改装）
// 4. 英雄高压超频充能防御塔（沃尔科夫充能磁暴线圈 / 林澈上校充能激光塔与光棱塔：停电照样开火 + 射程 +2 + 伤害 +35% + 额外电弧）
// 5. 敌方王牌/Boss 猎头通缉赏金（击杀 Lv2+ 王牌或 Boss 爆金币雨 + 狂热充能）
// 纯模拟层：零 DOM、零 Math.random、零 Date.now（100% 确定性锁步兼容）。

import { BUILDINGS, TICK_RATE, UNITS, VET } from '../config.js';
import { clamp, dist } from './util.js';
import { addSurge } from './rewards.js';
import { unloadTransport, isNearLandShore } from './garrison.js';
import { isStealthDetectedBySide } from './visibility.js';
import { recordChronicle, recordUnitMemory } from './chronicle.js';
import { isHeroUltUnit } from '../data/entityTraits.js';

export const TRICK_RULES = {
  hijackHpRatio: 0.35,
  hijackRestoreRatio: 0.48,
  hijackReach: 1.85,
  scrapMaxLevel: 2,
  scrapDmgPerLvl: 0.10,
  scrapFireRatePerLvl: 0.08,
  scrapHealRatio: 0.12,
  overchargeRadius: 3.8,
  overchargeDmgMul: 1.35,
  overchargeRangeBonus: 2.0,
  sabotagePowerTicks: 8 * TICK_RATE,
  sabotageVetCharges: 3,
  mapRevealTicks: 18 * TICK_RATE,
};

// ---------- 1. 工程师破门劫车（EMP 瘫痪 / 残血重甲 / 敌方采矿车） ----------

export function canHijackTarget(world, side, target) {
  if (!world || !target || target.dead || target.kind !== 'unit') return false;
  if (!world.hostile(side, target.side)) return false;
  const def = UNITS[target.type];
  if (!def || def.inf || def.fly || target.type === 'mcv' || target.isBoss) return false;
  return (target.stun || 0) > 0 || target.hp <= target.maxHp * TRICK_RULES.hijackHpRatio || target.type === 'harvester';
}

export function isHijackableChassis(world, side, target) {
  if (!world || !target || target.dead || target.kind !== 'unit') return false;
  if (!world.hostile(side, target.side)) return false;
  const def = UNITS[target.type];
  return !!(def && !def.inf && !def.fly && target.type !== 'mcv' && !target.isBoss);
}

export function cmdHijack(world, side, ids = [], targetId, queued = false) {
  if (!Array.isArray(ids) || !ids.length) return false;
  const target = world.entities.get(targetId);
  if (!isHijackableChassis(world, side, target)) return false;
  if (UNITS[target.type]?.stealth && !isStealthDetectedBySide(world, target, side)) return false;
  let issued = false;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || u.dead || !UNITS[u.type]?.capture) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'hijack', targetId });
      issued = true;
      continue;
    }
    u.oq = [];
    u.path = null;
    u.targetId = null;
    u.repathCd = 0;
    u.order = { type: 'hijack', targetId };
    issued = true;
  }
  if (issued && side === world.humanSide) {
    world.events.push({ type: 'move', heavy: false, unitClass: 'eng' });
  }
  return issued;
}

export function updateHijackOrder(world, u) {
  const t = world.entities.get(u.order.targetId);
  if (!t || t.dead || !isHijackableChassis(world, u.side, t) || (UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, u.side))) {
    u.path = null;
    u.targetId = null;
    world.arriveAdvance(u);
    return;
  }
  if (dist(u.x, u.y, t.x, t.y) > TRICK_RULES.hijackReach) {
    if (!u.path || u.pathi >= u.path.length || (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 14;
      world.setPath(u, t.x, t.y);
    }
    return;
  }
  u.path = null;
  if (!canHijackTarget(world, u.side, t)) {
    if (u.side === world.humanSide) {
      world.messages.push({ side: u.side, text: '⚡ 载具装甲完好无法强行劫车：先用 EMP/磁暴瘫痪或打残至 35% 以下！', ttl: 120 });
      world.events.push({ type: 'error' });
    }
    u.order = { type: 'idle' };
    return;
  }

  const prevSide = t.side;
  // V196: 劫持载有敌军的气垫登陆艇前先驱逐敌方乘员（靠岸迫降，深水弃艇），杜绝己方登陆艇卸载出敌兵
  if (t.cargo?.length) {
    if (isNearLandShore(world, t.x, t.y, 2)) unloadTransport(world, prevSide, t, false);
    else t.cargo.length = 0;
  }
  t.side = u.side;
  t.stun = 0;
  t.hp = Math.min(t.maxHp, Math.max(t.hp, Math.round(t.maxHp * TRICK_RULES.hijackRestoreRatio)));
  t.targetId = null;
  t.burst = null;
  t.path = null;
  t.order = t.type === 'harvester' ? { type: 'harvest' } : { type: 'idle' };
  t.hijacked = true;

  // 取消己方友军继续误伤刚劫过来的载具
  for (const other of world.entities.values()) {
    if (other === u || !world.allied(other.side, t.side)) continue;
    if (other.targetId === t.id) other.targetId = null;
    if (other.burst?.targetId === t.id) other.burst = null;
    if (other.order?.type === 'hijack' && other.order.targetId === t.id) {
      other.path = null;
      world.arriveAdvance(other);
    }
  }

  const def = UNITS[t.type];
  world.fx.push({ type: 'pulse', side: u.side, x: t.x, y: t.y, r: 2.6, ttl: 24, max: 24 });
  if (world.stats?.[u.side]) world.stats[u.side].hijacks = (world.stats[u.side].hijacks || 0) + 1;
  addSurge(world, 28, t.x, t.y, u.side);

  if (u.side === world.humanSide) {
    world.fx.push({ type: 'text', text: `⚡ 劫车成功 · ${def.name}!`, color: '#ffe066', x: t.x, y: t.y - 1.1, ttl: 105, max: 105 });
    world.messages.push({ side: u.side, text: `⚡ 工程师破门劫车！已策反接管敌方「${def.name}」并紧急修复至 48% 耐久！`, ttl: 185 });
    world.events.push({ type: 'hijack', x: t.x, y: t.y, unitType: t.type });
    world.events.push({
      type: 'dramaBanner', level: 'gold',
      title: `⚡ 破门劫车 · 策反「${def.name}」!`,
      sub: '经典红警骚操作达成！新接管重甲已就位，立刻掉转炮口反击！',
    });
    recordUnitMemory(world, t, `在战场上被我方工程师破门劫车策反`, `Hijacked mid-battle by allied Engineer`);
    recordChronicle(world, 'hijack', {
      zh: `工程师在火线下强行破门劫车，成功策反敌方「${def.name}」！`,
      en: `Engineer hijacked an enemy ${def.nameEn || t.type} right off the battlefield!`,
      x: t.x, y: t.y,
    });
  } else if (!world.observing && prevSide === world.localSide) {
    world.messages.push({ side: world.localSide, text: `⚠ 警报：我方「${def.name}」遭到敌军工程师劫持策反！`, ttl: 160 });
    world.alerts.push({ x: t.x, y: t.y, ttl: 120, max: 120, side: world.localSide });
    world.events.push({ type: 'underAttack', x: t.x, y: t.y });
  }

  world.entities.delete(u.id);
}

// ---------- 2. 工程师占领敌方建筑三大渗透红利（偷库 / 断电 8s / 偷老兵蓝图 ×3） ----------

export function applyCaptureSabotageBonus(world, capturerSide, prevSide, building) {
  if (!world || !building || prevSide === 'neutral' || world.allied(capturerSide, prevSide)) return null;
  const type = building.type;

  if (type === 'refinery') {
    const victimBank = Math.max(0, world.credits?.[prevSide] || 0);
    const stolen = Math.min(victimBank, clamp(Math.round(victimBank * 0.25), 400, 1500));
    const payout = Math.max(400, stolen);
    if (victimBank > 0) world.credits[prevSide] = Math.max(0, victimBank - stolen);
    world.credits[capturerSide] = (world.credits[capturerSide] || 0) + payout;
    if (world.stats?.[capturerSide]) world.stats[capturerSide].mined += payout;
    if (capturerSide === world.humanSide) {
      world.fx.push({ type: 'text', text: `💰 窃取敌库 +$${payout}!`, color: '#ffd866', x: building.x, y: building.y - 1.5, ttl: 105, max: 105 });
      world.messages.push({ side: capturerSide, text: `💰 渗透精炼厂成功！从敌方金库直接窃走 +$${payout} 军费！`, ttl: 175 });
      world.events.push({ type: 'aceBounty', amount: payout, x: building.x, y: building.y });
    }
    return { kind: 'credits', amount: payout };
  }

  if (type === 'power' || type === 'npower') {
    world.powerSabotage ??= {};
    world.powerSabotage[prevSide] = Math.max(world.powerSabotage[prevSide] || 0, TRICK_RULES.sabotagePowerTicks);
    if (world.power?.[prevSide]) world.power[prevSide].low = true;
    if (capturerSide === world.humanSide) {
      world.fx.push({ type: 'text', text: '⚡ 敌营短路断电 8s!', color: '#7ef7ff', x: building.x, y: building.y - 1.5, ttl: 105, max: 105 });
      world.messages.push({ side: capturerSide, text: '⚡ 破坏电网成功！敌方全基地强制短路断电 8 秒，防御炮塔全部停摆！', ttl: 175 });
      world.events.push({ type: 'emp', x: building.x, y: building.y });
    }
    return { kind: 'blackout', ticks: TRICK_RULES.sabotagePowerTicks };
  }

  if (type === 'barracks' || type === 'factory') {
    const lane = type === 'barracks' ? 'inf' : 'veh';
    world.stolenVet ??= {};
    world.stolenVet[capturerSide] ??= { inf: 0, veh: 0 };
    world.stolenVet[capturerSide][lane] += TRICK_RULES.sabotageVetCharges;
    if (capturerSide === world.humanSide) {
      world.fx.push({ type: 'text', text: `★ 窃取老兵蓝图 ×${TRICK_RULES.sabotageVetCharges}!`, color: '#ffe066', x: building.x, y: building.y - 1.5, ttl: 105, max: 105 });
      world.messages.push({
        side: capturerSide,
        text: `★ 窃取敌军${lane === 'inf' ? '步兵' : '装甲'}精锐蓝图！接下来生产的 ${TRICK_RULES.sabotageVetCharges} 支单位直接天生 Lv1 老兵晋升！`,
        ttl: 175,
      });
      world.events.push({ type: 'promote', level: 1 });
    }
    return { kind: 'veteran', lane, charges: TRICK_RULES.sabotageVetCharges };
  }

  return null;
}

export function consumeStolenVetBlueprint(world, side, unit) {
  if (!world?.stolenVet?.[side] || !unit || unit.kind !== 'unit') return false;
  const def = UNITS[unit.type];
  if (!def || def.uniqueHero) return false;
  const lane = def.inf ? 'inf' : 'veh';
  if ((world.stolenVet[side][lane] || 0) <= 0) return false;
  world.stolenVet[side][lane]--;
  world.addXp(unit, VET.thresholds[0]);
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: '★ 偷星老兵出厂!', color: '#ffe066', x: unit.x, y: unit.y - 0.9, ttl: 68, max: 68 });
  }
  return true;
}

// ---------- 3. GLA 式战地废料吞噬改装（载具/机甲路过敌我残骸自动改装强化） ----------

export function canCombatUnitScrap(unit) {
  if (!unit || unit.dead || unit.kind !== 'unit' || !unit.weapon) return false;
  const def = UNITS[unit.type];
  if (!def || def.inf || def.fly) return false;
  return true;
}

export function applyScrapSalvage(world, salvager, wreck) {
  const isUtility = salvager.type === 'engineer' || salvager.type === 'harvester';
  const payout = isUtility ? wreck.value : Math.max(100, Math.round(wreck.value * 0.6));
  world.credits[salvager.side] = (world.credits[salvager.side] || 0) + payout;
  if (world.stats?.[salvager.side]) world.stats[salvager.side].mined += payout;

  let upgraded = false;
  if (!isUtility && canCombatUnitScrap(salvager)) {
    const heal = Math.min(salvager.maxHp - salvager.hp, Math.round(salvager.maxHp * TRICK_RULES.scrapHealRatio));
    if (heal > 0) salvager.hp += heal;
    if ((salvager.scrapLevel || 0) < TRICK_RULES.scrapMaxLevel) {
      salvager.scrapLevel = (salvager.scrapLevel || 0) + 1;
      upgraded = true;
    }
  }

  world.fx.push({ type: 'pulse', side: salvager.side, x: wreck.x, y: wreck.y, r: upgraded ? 2.0 : 1.5, ttl: 16, max: 16 });
  if (salvager.side === world.humanSide) {
    const txt = upgraded
      ? `⚙ 废料改装 Lv${salvager.scrapLevel} +$${payout}`
      : isUtility
        ? `+$${payout}`
        : `🔧 废料回收 +$${payout}`;
    world.fx.push({ type: 'text', text: txt, color: upgraded ? '#ffcb52' : '#ffd866', x: wreck.x, y: wreck.y - 1.0, ttl: 62, max: 62 });
    if (upgraded) {
      recordUnitMemory(world, salvager, `战地吞噬废料完成 Lv${salvager.scrapLevel} 武器改装`, `Scavenged battlefield scrap (Lv${salvager.scrapLevel} weapon refit)`);
      world.events.push({ type: 'scrapUpgrade', level: salvager.scrapLevel, x: salvager.x, y: salvager.y });
    } else {
      recordUnitMemory(world, salvager, `战地拆解残骸回收 +$${payout}`, `Salvaged battlefield wreckage (+$${payout})`);
      world.events.push({ type: 'ready', x: wreck.x, y: wreck.y });
    }
  }
  return { payout, upgraded, scrapLevel: salvager.scrapLevel || 0 };
}

// ---------- 4. 英雄高压超频充能防御塔（沃尔科夫 → 磁暴线圈 / 林澈上校 → 激光塔与光棱塔） ----------

export function updateTurretOvercharge(world) {
  // 每帧递减既有超频倒计时
  for (const e of world.entities.values()) {
    if (e.kind === 'building' && !e.dead && (e.overcharged || 0) > 0) e.overcharged--;
  }
  if (world.tickCount % 6 !== 0) return;

  const chargers = [];
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || e.stun > 0) continue;
    if (e.type === 'volkov' || e.type === 'vanguard' || e.type === 'tesla_trooper') chargers.push(e);
  }
  if (!chargers.length) return;

  for (const b of world.entities.values()) {
    if (b.dead || b.kind !== 'building') continue;
    if (b.type !== 'tesla' && b.type !== 'laser' && b.type !== 'prism_tower') continue;
    for (const hero of chargers) {
      const okType = b.type === 'tesla'
        ? (hero.type === 'volkov' || hero.type === 'tesla_trooper')
        : hero.type === 'vanguard';
      if (!okType || !world.allied(hero.side, b.side)) continue;
      if (dist(hero.x, hero.y, b.x, b.y) <= TRICK_RULES.overchargeRadius) {
        const was = (b.overcharged || 0) > 0;
        b.overcharged = Math.max(b.overcharged || 0, 14);
        world.fx.push({
          type: 'prismLink', side: b.side,
          x1: hero.x, y1: hero.y, x2: b.x, y2: b.y,
          ttl: 8, max: 8,
        });
        if (!was && b.side === world.humanSide) {
          const bName = BUILDINGS[b.type]?.name || b.type;
          world.fx.push({ type: 'text', text: `⚡ ${bName}超频充能!`, color: '#7ef9ff', x: b.x, y: b.y - 1.3, ttl: 65, max: 65 });
          world.events.push({ type: 'overcharge', x: b.x, y: b.y, building: b.type });
        }
        break;
      }
    }
  }
}

// ---------- 5. 敌方王牌与 Boss 猎头通缉赏金 ----------

export function computeAceBounty(victim) {
  if (!victim || victim.kind !== 'unit') return 0;
  if (victim.isBoss) return 750;
  const base = (victim.level || 0) >= 2 ? 500 : (isHeroUltUnit(victim) ? 400 : 0);
  if (base <= 0) return 0;
  const kills = victim.kills || 0;
  const streakBonus = kills >= 5 ? Math.min(400, Math.floor((kills - 2) / 3) * 100) : 0;
  return base + streakBonus;
}

export function awardAceBounty(world, victim, killer) {
  if (!world || !victim || !killer || victim.kind !== 'unit') return 0;
  if (!world.hostile(killer.side, victim.side)) return 0;
  const isBoss = !!victim.isBoss;
  const isFlagship = !isBoss && isHeroUltUnit(victim);
  const bounty = computeAceBounty(victim);
  if (bounty <= 0) return 0;
  world.credits[killer.side] = (world.credits[killer.side] || 0) + bounty;
  if (world.stats?.[killer.side]) world.stats[killer.side].mined += bounty;
  addSurge(world, isBoss ? 30 : isFlagship ? 24 : 18, victim.x, victim.y, killer.side);
  if (isFlagship && killer.kind === 'unit' && !killer.dead) {
    world.addXp?.(killer, 160);
  }
  if (isBoss || isFlagship) {
    world.recordCombatEvent?.({
      kind: 'flagshipKill',
      killerSide: killer.side,
      victimSide: victim.side,
      victimType: victim.type,
      bounty,
      x: Math.round(victim.x * 10) / 10,
      y: Math.round(victim.y * 10) / 10,
    });
  }

  if (killer.side === world.humanSide) {
    const label = isBoss
      ? `👑 斩首 Boss 赏金 +$${bounty}!`
      : isFlagship
        ? `🏆 屠龙赏金 +$${bounty}!`
        : `💰 猎杀敌方王牌 +$${bounty}!`;
    world.fx.push({ type: 'text', text: label, color: '#ffe066', x: victim.x, y: victim.y - 1.25, ttl: 95, max: 95 });
    world.messages.push({ side: killer.side, text: `${label}（额外充能战术狂热）`, ttl: 150 });
    world.events.push({ type: 'aceBounty', amount: bounty, boss: isBoss, x: victim.x, y: victim.y });
  }
  return bounty;
}
