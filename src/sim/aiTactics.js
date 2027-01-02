// Red Alert L4 AI Tactical Micro Behaviors
// Pure deterministic simulation routines operating on a Commander host instance.

import { T, BUILDINGS, UNITS, WEAPONS, DAMAGE_MULT, ECON, TERRAIN_RULES, TICK_RATE } from '../config.js';
import { canCastPower, castPower } from './powers.js';
import { canUseSmoke } from './teamplay.js';
import { nearestOpen } from './pathfind.js';
import { isNearLandShore, canUnitEmbark } from './garrison.js';
import { isEntitySeenBySide } from './visibility.js';
import {
  isHarvester,
  isCommandHub,
  isDeployer,
  isEngineer,
  isEcoVip,
  isVehicleProducer,
  isRepairBay,
  isGarrisonBunker,
  isTransportUnit,
  isGarrisonClearer,
  isCoilTurret,
} from '../data/entityTraits.js';
import {
  DECISION_INTERVAL,
  HEAVY_SMOKE_UNITS,
  recentlyHit,
  pickShatterFocusTarget,
  pickCombatScrapWreck,
} from './aiTacticalScorers.js';

// 远程梯队保持：火箭炮/导弹车跟随近战梯队质心己方一侧 5 格架设
export function escortRanged(ai) {
  if ((ai.escortN ?? 0) > 0) { ai.escortN--; return; }
  ai.escortN = 4;
  const w = ai.world, s = ai.side;
  const isRanged = t => t.type === 'mlrs' || t.type === 'longsword';
  const ranged = w.unitsOf(s).filter(u => isRanged(u) && (
    u.order?.type === 'attackmove' || (u.sieged && (!u.order || u.order.type === 'hold'))
  ));
  if (!ranged.length) return;
  const melee = w.unitsOf(s).filter(u => u.order?.type === 'attackmove' && !isRanged(u) && !UNITS[u.type]?.fly);
  if (!melee.length) return;
  const cx = melee.reduce((sum, u) => sum + u.x, 0) / melee.length;
  const cy = melee.reduce((sum, u) => sum + u.y, 0) / melee.length;
  const base = w.buildingsOf(s)[0];
  if (!base) return;
  const dx = base.x - cx, dy = base.y - cy;
  const len = Math.hypot(dx, dy) || 1;
  const px = cx + (dx / len) * 5, py = cy + (dy / len) * 5;
  const foes = w.opponents(s, 'unit').concat(w.opponents(s, 'building'));
  for (const u of ranged) {
    const dPos = Math.hypot(u.x - px, u.y - py);
    if (dPos < 3) {
      if (!u.sieged) w.issueCommand(s, { type: 'deploy', ids: [u.id] });
      continue;
    }
    // Keep sieged artillery firing if a hostile target is still in sieged range; otherwise undeploy & advance!
    if (u.sieged) {
      const wep = WEAPONS[u.weapon];
      const maxR = (wep?.range || 10) + 3.5;
      if (dPos < 9 && foes.some(f => Math.hypot(f.x - u.x, f.y - u.y) <= maxR)) continue;
      w.issueCommand(s, { type: 'deploy', ids: [u.id] });
    }
    w.issueCommand(s, { type: 'attackmove', ids: [u.id], x: px, y: py });
  }
}

// PR #31 智能引爆战地油料堆（普通/困难 AI 发现 ≥2 敌军扎堆油料堆旁且无友军误伤风险时主动集火点爆）
export function tryDetonateFuelTrap(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9 || ai.decisionN % 4 !== 0) return;
  const w = ai.world, s = ai.side;
  const traps = [...w.entities.values()].filter(b =>
    b.kind === 'building' && !b.dead && BUILDINGS[b.type]?.explosiveTrap && !(b._chainFuse > 0));
  if (!traps.length) return;
  const fairFog = (ai.diff.incomeMul ?? 1) <= 1.05;
  const foes = w.opponents(s, 'unit').filter(u => !UNITS[u.type]?.fly && (!fairFog || isEntitySeenBySide(w, s, u)));
  const friends = w.unitsOf(s);
  if (foes.length < 2 || !friends.length) return;
  for (const trap of traps) {
    let foeCount = 0;
    for (const f of foes) if (Math.hypot(f.x - trap.x, f.y - trap.y) <= 3.8) foeCount++;
    if (foeCount < 2) continue;
    if (friends.some(u => Math.hypot(u.x - trap.x, u.y - trap.y) <= 3.6)) continue;
    const shooter = friends
      .filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly && !isHarvester(u)
        && (!u.order || u.order.type === 'idle' || u.order.type === 'attackmove')
        && Math.hypot(u.x - trap.x, u.y - trap.y) <= 10.5)
      .sort((a, b) => Math.hypot(a.x - trap.x, a.y - trap.y) - Math.hypot(b.x - trap.x, b.y - trap.y))[0];
    if (!shooter) continue;
    w.issueCommand(s, { type: 'attack', ids: [shooter.id], targetId: trap.id });
    return;
  }
}

// 经济骚扰：抽 2 个空闲恐怖蜘蛛或猎手猎杀视野内已发现的敌方矿车（严守战争迷雾，绝不穿雾直锁黑雾矿车）
export function harassEconomy(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.8) return;
  if (ai.harassCd > 0) { ai.harassCd--; return; }
  const w = ai.world, s = ai.side;
  const harvs = w.opponents(s, 'unit').filter(u => isHarvester(u) && isEntitySeenBySide(w, s, u));
  if (!harvs.length) return;
  const raiders = w.unitsOf(s)
    .filter(u => (u.type === 'terror_drone' || u.type === 'hunter') && (!u.order || u.order.type === 'idle'))
    .sort((a, b) => (a.type === 'terror_drone' ? 0 : 1) - (b.type === 'terror_drone' ? 0 : 1));
  if (raiders.length < 2) return;
  const target = harvs[Math.floor(w.rng() * harvs.length)];
  w.issueCommand(s, { type: 'attack', ids: raiders.slice(0, 2).map(u => u.id), targetId: target.id });
  ai.harassCd = ai.personality.id === 'guerrilla' ? 80 : 120;
}

// V94 反隐战术：遭隐身狙击手/幻影坦克偷袭后，主动呼叫卫星扫描显形并派快反部队清剿伏兵（纯确定性，无透视作弊）
export function counterStealth(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9) return;
  const w = ai.world, s = ai.side;
  const alert = w.lastStealthAlert?.[s];
  if (!alert || alert.tick === ai._handledStealthTick) return;
  if (w.tickCount - alert.tick > 6 * TICK_RATE) return;
  ai._handledStealthTick = alert.tick;
  if (ai.blue && canCastPower(w, s, 'scan').ok) {
    castPower(w, s, 'scan', alert.x, alert.y);
  }
  const flushers = w.unitsOf(s)
    .filter(u => u.weapon && !UNITS[u.type]?.fly && !isHarvester(u)
      && (!u.order || u.order.type === 'idle')
      && ['terror_drone', 'hunter', 'flamer', 'cheetah', 'tyrant', 'tesla_trooper'].includes(u.type))
    .sort((a, b) => Math.hypot(a.x - alert.x, a.y - alert.y) - Math.hypot(b.x - alert.x, b.y - alert.y))
    .slice(0, 2);
  if (flushers.length) {
    w.issueCommand(s, { type: 'attackmove', ids: flushers.map(u => u.id), x: alert.x, y: alert.y });
  }
}

// V94 红军 T2 协同：派 1 名空闲磁暴步兵常驻友军磁暴线圈旁触发高压超频充能（+35% 火力、+2 射程、断电不熄火）
export function escortTeslaCoils(ai) {
  if (ai.blue || (ai.diff.incomeMul ?? 1) < 0.9 || ai.decisionN % 6 !== 0) return;
  const w = ai.world, s = ai.side;
  const coils = w.buildingsOf(s).filter(b => isCoilTurret(b));
  if (!coils.length) return;
  const troopers = w.unitsOf(s).filter(u => u.type === 'tesla_trooper');
  if (!troopers.length) return;
  const uncharged = coils.find(c => !troopers.some(t => Math.hypot(t.x - c.x, t.y - c.y) <= 2.8));
  if (!uncharged) return;
  const idle = troopers.find(t => !t.order || t.order.type === 'idle');
  if (idle) {
    w.issueCommand(s, { type: 'move', ids: [idle.id], x: uncharged.x + 1.2, y: uncharged.y + 1.2 });
  }
}

// V94 大师级 AI 自然分矿扩张：主矿趋枯或中后期资金充裕时，生产 MCV 开赴次级富矿区展开分基地与分矿厂
export function findExpansionSite(ai, mainYard) {
  const w = ai.world, s = ai.side;
  const foeBlds = w.opponents(s, 'building').filter(b => b.side !== 'neutral');
  let best = null, bestScore = -Infinity;
  for (let ty = 6; ty < w.h - 8; ty += 5) {
    for (let tx = 6; tx < w.w - 8; tx += 5) {
      const dHome = Math.hypot(tx - mainYard.x, ty - mainYard.y);
      if (dHome < 16 || dHome > 64) continue;
      if (foeBlds.some(b => Math.hypot(b.x - tx, b.y - ty) < 16)) continue;
      let ore = 0;
      for (let oy = -5; oy <= 5; oy++) {
        for (let ox = -5; ox <= 5; ox++) {
          if (w.inBounds(tx + ox, ty + oy) && w.tileAt(tx + ox, ty + oy) === T.ORE) ore++;
        }
      }
      if (ore < 5) continue;
      // 查找该矿区旁可展开 3×3 建造厂的平地落点（避开矿格本身以免压矿）
      let spot = null;
      for (let r = 3; r <= 9 && !spot; r++) {
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
          const sx = tx + dx, sy = ty + dy;
          if (sx < 3 || sy < 3 || sx > w.w - 6 || sy > w.h - 6) continue;
          let clear = true;
          for (let by = 0; by < 3 && clear; by++) {
            for (let bx = 0; bx < 3 && clear; bx++) {
              const t = w.tileAt(sx + bx, sy + by);
              if (w.isBlocked(sx + bx, sy + by) || t === T.ORE || w.bgrid[w.idx(sx + bx, sy + by)] >= 0) clear = false;
            }
          }
          if (clear) spot = { x: sx + 1.5, y: sy + 1.5 };
        }
      }
      if (!spot) continue;
      const score = ore * 8 - dHome * 0.65;
      if (score > bestScore) { bestScore = score; best = spot; }
    }
  }
  return best;
}

export function manageExpansion(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9 || ai.riftRush || ai.world.mode?.survival) return;
  if (ai.decisionN % 8 !== 0) return;
  const w = ai.world, s = ai.side;
  const yards = w.buildingsOf(s).filter(b => isCommandHub(b));
  if (yards.length >= 2 || !yards.length) return;
  const mainYard = yards[0];

  // 若已有在途 MCV：引导前往目标分矿点并原地展开！
  const mcv = w.unitsOf(s).find(u => isDeployer(u));
  if (mcv) {
    if (!ai.expandTarget) ai.expandTarget = findExpansionSite(ai, mainYard);
    if (!ai.expandTarget) return;
    const d = Math.hypot(mcv.x - ai.expandTarget.x, mcv.y - ai.expandTarget.y);
    if (d <= 2.4) {
      if (w.issueCommand(s, { type: 'deploy', ids: [mcv.id] })) {
        ai.expandTarget = null;
        ai.emitRivalComms(
          '自然分矿 · 敌军已展开前线采矿基地', 'NATURAL EXPANSION · FORWARD BASE',
          '“主矿枯竭就想拖死我？我的机动基地车已经占领外围富矿区——有本事过来拆！”',
          '"Thought you could starve me out? My MCV just deployed on the rich outer ore fields—come and take it!"',
        );
      } else {
        // 落点临时被占，重新寻址
        ai.expandTarget = findExpansionSite(ai, mainYard);
      }
    } else if (!mcv.path) {
      w.issueCommand(s, { type: 'move', ids: [mcv.id], x: ai.expandTarget.x, y: ai.expandTarget.y });
    }
    return;
  }

  // 触发扩张条件：主矿周边矿格 < 8 或对局满 3.5 分钟且经济/重工完备
  const factory = w.buildingsOf(s).find(b => isVehicleProducer(b));
  if (!factory || factory.queue.length || (w.credits[s] || 0) < 2300) return;
  let homeOre = 0;
  const x0 = Math.max(0, Math.floor(mainYard.x) - 16), x1 = Math.min(w.w - 1, Math.floor(mainYard.x) + 16);
  const y0 = Math.max(0, Math.floor(mainYard.y) - 16), y1 = Math.min(w.h - 1, Math.floor(mainYard.y) + 16);
  for (let ty = y0; ty <= y1; ty += 2) {
    for (let tx = x0; tx <= x1; tx += 2) {
      if (w.tileAt(tx, ty) === T.ORE) homeOre++;
    }
  }
  const wantExpand = homeOre < 8 || w.tickCount >= 210 * TICK_RATE;
  if (!wantExpand) return;
  const site = findExpansionSite(ai, mainYard);
  if (!site) return;
  ai.expandTarget = site;
  w.issueCommand(s, { type: 'produce', item: 'mcv' });
}

// PR #26 AI 队友实时响应人类盟友战术信号
export function respondToAllyPing(ai) {
  const w = ai.world, s = ai.side;
  const ping = w.lastTeamPing?.[w.teamOf(s)];
  if (!ping || ping.side === s || ping.id === ai._ackedPingId) return;
  if (w.tickCount - ping.tick > 240) return;
  const squad = w.unitsOf(s).filter(u => u.weapon && !isHarvester(u));
  if (!squad.length) return;
  ai._ackedPingId = ping.id;
  const ids = squad.map(u => u.id);
  w.issueCommand(s, { type: 'attackmove', ids, x: ping.x, y: ping.y });
  if (w.allied(w.localSide, s)) {
    const label = (ping.kind === 'defend' || ping.kind === 'danger') ? '正调兵驰援协防！' : '装甲纵队正赶往信号点合流进攻！';
    w.messages.push({ side: w.localSide, text: `🤝 [${w.sides[s]?.name || 'AI 盟友'}] 收到，${ids.length} 支部队${label}`, ttl: 140 });
  }
}

// PR #29 升级来袭规避：同时规避敌方超级武器落点与来袭高爆巡航导弹/基洛夫航弹（进攻中的部队也会主动散开！）
export function dodgeSuper(ai) {
  if (ai.dodgeCd > 0) { ai.dodgeCd--; return; }
  const w = ai.world, s = ai.side;
  const threats = [];
  for (const st of w.strikes || []) {
    if (!w.allied(st.side, s)) threats.push({ x: st.x, y: st.y, r: ECON.super.radius + 2.2 });
  }
  if ((ai.diff.incomeMul ?? 1) >= 0.9) {
    for (const p of w.projectiles || []) {
      if (!w.allied(p.side, s) && (p.weapon === 'cruise' || p.weapon === 'kirovW')) {
        threats.push({ x: p.tx, y: p.ty, r: 3.4 });
      }
    }
    // V49 普通/困难 AI 主动躲避敌方 Boss 地面红圈蓄力与精导空袭/喀秋莎预警圈
    for (const e of w.entities.values()) {
      if (!e.dead && e.kind === 'unit' && e.telegraph && !w.allied(e.side, s)) {
        threats.push({ x: e.telegraph.x, y: e.telegraph.y, r: Math.max(3.2, (e.telegraph.r || 3.0) + 0.8) });
      }
    }
    for (const st of w.airStrikes || []) {
      if (!w.allied(st.side, s)) {
        threats.push({ x: st.x, y: st.y, r: Math.max(2.8, (st.splash || 2.4) + 0.8) });
      }
    }
  }
  const saveEco = (ai.diff.incomeMul ?? 1) >= 0.9;
  for (const th of threats) {
    const doomed = w.unitsOf(s).filter(u => !UNITS[u.type]?.fly
      && (u.weapon || (saveEco && isEcoVip(u)))
      && Math.hypot(u.x - th.x, u.y - th.y) < th.r);
    if (!doomed.length) continue;
    for (const u of doomed) {
      let dx = u.x - th.x, dy = u.y - th.y;
      let len = Math.hypot(dx, dy);
      if (len < 0.1) { const a = w.rng() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); len = 1; }
      const tx = Math.max(1.5, Math.min(w.w - 1.5, u.x + (dx / len) * 6));
      const ty = Math.max(1.5, Math.min(w.h - 1.5, u.y + (dy / len) * 6));
      w.issueCommand(s, { type: 'move', ids: [u.id], x: tx, y: ty });
    }
    ai.dodgeCd = 2;
    return;
  }
}

// PR #29 重甲战术烟幕微操：普通/困难 AI 受损重坦在挨打时主动释放烟幕掩护编队（简单难度禁用）
export function manageTacticalSmoke(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.85) return;
  if ((ai.smokeCheckCd ?? 0) > 0) { ai.smokeCheckCd--; return; }
  ai.smokeCheckCd = 3;
  const w = ai.world, s = ai.side;
  for (const u of w.unitsOf(s)) {
    if (u.dead || !HEAVY_SMOKE_UNITS.has(u.type)) continue;
    if (u.hp >= u.maxHp * 0.58) continue;
    const underFire = (u.flash || 0) > 0 || w.opponents(s, 'unit').some(e => Math.hypot(e.x - u.x, e.y - u.y) <= 7.5);
    if (!underFire) continue;
    if (canUseSmoke(u) && (u.smokeCd || 0) <= 0) {
      if (w.issueCommand(s, { type: 'smoke', ids: [u.id] })) {
        ai.smokeCheckCd = 10;
        return;
      }
    }
  }
}

// V49+V260 AI 高价值老兵伤车倒车撤修（普通/困难 AI 建有修理厂时，Lv2+ 王牌/英雄 <=45% HP 提前保命，普通精锐 <=32% HP 撤修，绝不撤回 Boss）
export function retreatDamagedElites(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9) return;
  if ((ai.retreatCd ?? 0) > 0) { ai.retreatCd--; return; }
  const w = ai.world, s = ai.side;
  const hasRepair = w.buildingsOf(s).some(b => isRepairBay(b) && !b.dead);
  if (!hasRepair) return;
  const isAce = (u) => (u.level || 0) >= 2 || !!UNITS[u.type]?.uniqueHero;
  const critical = w.unitsOf(s)
    .filter(u => !u.dead && !u.isBoss && u.weapon && !UNITS[u.type]?.inf && !UNITS[u.type]?.fly
      && !u.order?.reverse
      && ((u.level || 0) >= 1 || (UNITS[u.type]?.cost || 0) >= 1100 || !!UNITS[u.type]?.uniqueHero)
      && u.hp <= u.maxHp * (isAce(u) ? 0.45 : 0.32)
      && (recentlyHit(w, u, 45) || (u.shred || 0) >= 2))
    .sort((a, b) => (isAce(a) ? 0 : 1) - (isAce(b) ? 0 : 1) || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)) || (a.id - b.id));
  if (!critical.length) return;
  const pick = critical[0];
  if (w.issueCommand(s, { type: 'retreatRepair', ids: [pick.id] })) {
    ai.retreatCd = 16;
  }
}

// V182 普通/困难 AI 经济与基地生存微操：受袭残血矿车紧急回厂卸矿/撤修 + 核心建筑与前线炮塔受损自动挂机抢修（100% 确定性）
export function manageHarvesterAndBaseSurvival(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.85) return;
  const w = ai.world, s = ai.side;
  if ((ai.harvEvadeCd ?? 0) > 0) ai.harvEvadeCd--;
  else {
    const endangered = w.unitsOf(s).find(h =>
      !h.dead && isHarvester(h)
      && h.hp <= h.maxHp * 0.58
      && recentlyHit(w, h, 45)
      && !h.order?.reverse
      && h.harvest?.state !== 'toRefinery');
    if (endangered) {
      const ok = (endangered.load || 0) >= 80
        ? w.issueCommand(s, { type: 'returnOre', ids: [endangered.id] })
        : w.issueCommand(s, { type: 'retreatRepair', ids: [endangered.id] });
      if (ok) ai.harvEvadeCd = 14;
    }
  }
  if ((ai.baseRepairCd ?? 0) > 0) ai.baseRepairCd--;
  else if ((w.credits[s] || 0) >= 850) {
    const PRIO = { yard: 4, factory: 3, radar: 2, npower: 2 };
    const damaged = w.buildingsOf(s)
      .filter(b => !b.dead && !b.repairSelf && b.hp < b.maxHp * 0.65 && (PRIO[b.type] || b.weapon))
      .sort((a, b) => (PRIO[b.type] || 1) - (PRIO[a.type] || 1) || (a.hp / a.maxHp) - (b.hp / b.maxHp));
    if (damaged.length && w.issueCommand(s, { type: 'repairBuilding', id: damaged[0].id })) {
      ai.baseRepairCd = 8;
    }
  }
}

// V190 普通/困难 AI 反渗透与登陆艇保兵微操：高优集火逼近己方关键建筑的敌方工程师 + 陆地濒毁载兵气垫艇紧急抢滩卸载（100% 确定性）
export function interceptSaboteursAndSaveTransports(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.85) return;
  const w = ai.world, s = ai.side;

  // 1) 高优拦截敌方渗透工程师（防止空降/侧翼工程师偷走 25% 军费、引发 8s 基地断电或偷窃建造厂）
  if ((ai.saboteurCd ?? 0) > 0) ai.saboteurCd--;
  else {
    const HIGH_VALUE = new Set(['yard', 'refinery', 'npower', 'power', 'radar', 'factory', 'barracks', 'derrick', 'uplink', 'hospital']);
    const myBlds = w.buildingsOf(s).filter(b => !b.dead && HIGH_VALUE.has(b.type));
    if (myBlds.length) {
      const fairFog = (ai.diff.incomeMul ?? 1) <= 1.05;
      const saboteurs = w.opponents(s, 'unit').filter(u =>
        !u.dead && isEngineer(u)
        && (!fairFog || isEntitySeenBySide(w, s, u))
        && myBlds.some(b => Math.hypot(u.x - b.x, u.y - b.y) <= 11));
      if (saboteurs.length) {
        const eng = saboteurs[0];
        const defenders = w.unitsOf(s)
          .filter(u => !u.dead && u.weapon && !WEAPONS[u.weapon]?.airOnly && !isHarvester(u)
            && !u.order?.reverse
            && Math.hypot(u.x - eng.x, u.y - eng.y) <= 18
            && (u.order?.type !== 'attack' || u.targetId !== eng.id))
          .sort((a, b) => {
            const aAntiInf = (DAMAGE_MULT[WEAPONS[a.weapon]?.dtype]?.light || 1) >= 1.2 ? 0 : 1;
            const bAntiInf = (DAMAGE_MULT[WEAPONS[b.weapon]?.dtype]?.light || 1) >= 1.2 ? 0 : 1;
            return aAntiInf - bAntiInf || Math.hypot(a.x - eng.x, a.y - eng.y) - Math.hypot(b.x - eng.x, b.y - eng.y);
          });
        if (defenders.length && w.issueCommand(s, { type: 'attack', ids: defenders.slice(0, 3).map(u => u.id), targetId: eng.id })) {
          ai.saboteurCd = 6;
        }
      }
    }
  }

  // 2) 登陆艇陆地/浅岸濒毁紧急抢滩卸载（避免载员随艇全灭；V198: 使用 45-tick 受击窗口与 2 格浅岸判定）
  if ((ai.transportSaveCd ?? 0) > 0) ai.transportSaveCd--;
  else {
    const doomed = w.unitsOf(s).find(h => {
      if (h.dead || !isTransportUnit(h) || !(h.cargo?.length > 0)) return false;
      if (h.hp > h.maxHp * 0.45 || !recentlyHit(w, h, 45)) return false;
      return isNearLandShore(w, h.x, h.y, 2);
    });
    if (doomed && w.issueCommand(s, { type: 'deploy', ids: [doomed.id] })) {
      ai.transportSaveCd = 8;
    }
  }
}

// PR #29 城市巷战驻防与反制清楼：主动抢占路口堡垒卡点，并用喷火兵/狙击手定向清除敌方驻军堡垒！
export function manageUrbanGarrison(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.8) return;
  if ((ai.garrisonCd ?? 0) > 0) { ai.garrisonCd--; return; }
  ai.garrisonCd = 5;
  const w = ai.world, s = ai.side;
  const base = w.buildingsOf(s)[0];
  if (!base) return;
  const myUnits = w.unitsOf(s);

  // 0) V157 危急弃堡战术（普通/困难 AI）：若己方驻军堡垒遭遇敌军烈焰喷火兵抵近（≤5.5 格）或堡垒濒临坍塌（<28% 血），立即全员紧急撤离并集火喷火兵，绝不坐等活烧！
  const hostileFlamers = [...w.entities.values()].filter(u =>
    u.kind === 'unit' && !u.dead && u.type === 'flamer' && w.hostile(s, u.side));
  if ((ai.diff.incomeMul ?? 1) >= 0.85) {
    const ownOccupied = [...w.entities.values()].filter(b =>
      isGarrisonBunker(b) && !b.dead && b.side === s && (b.garrison?.length || 0) > 0);
    for (const b of ownOccupied) {
      const nearFlamer = hostileFlamers.find(f => Math.hypot(f.x - b.x, f.y - b.y) <= 5.5);
      const criticalHp = b.hp < b.maxHp * 0.28;
      if (nearFlamer || criticalHp) {
        w.issueCommand(s, { type: 'deploy', ids: [b.id] });
        if (nearFlamer) {
          const rescued = w.unitsOf(s)
            .filter(u => UNITS[u.type]?.inf && Math.hypot(u.x - b.x, u.y - b.y) <= 4.5)
            .map(u => u.id);
          if (rescued.length) w.issueCommand(s, { type: 'attack', ids: rescued, targetId: nearFlamer.id });
        }
      }
    }
  }

  // 1) 反制清楼：发现视野内敌方驻军堡垒 → 优先派喷火兵或狙击手集火清楼
  const fairFog = (ai.diff.incomeMul ?? 1) <= 1.05;
  const foeBunkers = [...w.entities.values()].filter(b =>
    isGarrisonBunker(b) && !b.dead && w.hostile(s, b.side) && b.garrison?.length > 0
    && (!fairFog || isEntitySeenBySide(w, s, b)));
  if (foeBunkers.length) {
    const clearers = myUnits.filter(u =>
      isGarrisonClearer(u) && u.order?.type !== 'attack');
    if (clearers.length) {
      const tgt = foeBunkers.sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
      w.issueCommand(s, { type: 'attack', ids: clearers.slice(0, 3).map(u => u.id), targetId: tgt.id });
    }
  }

  // 2) 抢占路口堡垒：派附近空闲步枪兵/火箭兵进驻中立或己方未满员堡垒（避开濒毁或有喷火兵封门的陷阱堡垒）
  const cap = TERRAIN_RULES.garrison.cap;
  const radius = ai.personality.garrisonRadius;
  const openBunker = [...w.entities.values()]
    .filter(b => isGarrisonBunker(b) && !b.dead
      && (b.side === 'neutral' || w.allied(b.side, s))
      && (b.garrison?.length || 0) < Math.min(cap, 4)
      && b.hp >= b.maxHp * 0.35
      && !hostileFlamers.some(f => Math.hypot(f.x - b.x, f.y - b.y) <= 6.5)
      && Math.hypot(b.x - base.x, b.y - base.y) <= radius)
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
  if (!openBunker) return;
  const slots = Math.min(cap, 4) - (openBunker.garrison?.length || 0);
  const inf = myUnits.filter(u =>
    (u.type === 'rifle' || u.type === 'rocket') && (!u.order || u.order.type === 'idle')
    && Math.hypot(u.x - openBunker.x, u.y - openBunker.y) <= 20);
  if (inf.length > 0 && slots > 0) {
    w.issueCommand(s, { type: 'garrison', ids: inf.slice(0, slots).map(u => u.id), targetId: openBunker.id });
    if (openBunker.side === 'neutral') {
      ai.emitRivalComms(
        '要道易主 · 敌军构筑巷战堡垒', 'CHOKEPOINT SEIZED · HOSTILE BUNKER',
        '“这座路口堡垒归我了！没有喷火兵或狙击手，你们的坦克别想轻松通过！”',
        '"That crossroads bunker is ours now—bring flamers or snipers if you want it back!"',
      );
    }
  }
}

// PR #29 两栖气垫登陆艇跨河侧翼偷袭（河谷图或断桥时自动装兵、避开桥头直渡河面、抢滩直扑敌后！）
export function manageAmphibiousRaid(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.85) return;
  const w = ai.world, s = ai.side;
  const hasWater = w.mapType === 'river' || w.mapType === 'arctic' || (w.bridges || []).some(b => b.broken);
  if (!hasWater) return;
  const hovers = w.unitsOf(s).filter(u => isTransportUnit(u) && !u.dead);
  if (!hovers.length) { ai.amphibState = null; return; }
  const hover = hovers[0];
  const target = ai.targetBase();
  if (!target) return;

  // 已经满载或载有至少 2 个单位（或 1 台主战坦克）→ 启航横渡直奔敌方后岸抢滩点！
  const loadedEnough = (hover.cargo?.length || 0) >= 2
    || (hover.cargo || []).some(c => (c.weight || 1) >= 2);
  if (!ai.amphibState || ai.amphibState.hoverId !== hover.id) {
    // 选择避开桥梁的中央抢滩点，并吸附到真实可通行陆地瓦片（杜绝雪原中央冰湖水面坐标导致气垫艇永久搁浅）
    const rawX = Math.max(12, Math.min(w.w - 12, Math.abs(target.x - 48) < 22 ? target.x : 48));
    const rawY = target.y >= 48 ? 53.5 : 42.2;
    const rx = Math.floor(rawX), ry = Math.floor(rawY);
    const alreadyLand = w.inBounds(rx, ry) && w.tileAt(rx, ry) !== T.WATER && !w.isBlocked(rx, ry, false);
    const landTile = alreadyLand ? null : nearestOpen(w, rx, ry, 16, false);
    const raidX = landTile ? landTile.x + 0.5 : rawX;
    const landY = landTile ? landTile.y + 0.5 : rawY;
    ai.amphibState = { hoverId: hover.id, phase: 'loading', landX: raidX, landY, since: w.tickCount };
  }

  if (ai.amphibState.phase === 'loading') {
    if (loadedEnough) {
      ai.amphibState.phase = 'crossing';
      ai.amphibState.since = w.tickCount;
      w.issueCommand(s, { type: 'move', ids: [hover.id], x: ai.amphibState.landX, y: ai.amphibState.landY });
      return;
    }
    // V198: 严格校验 canUnitEmbark，避免向重型超载/不可登船单位重复发无效登船指令
    const boarders = w.unitsOf(s)
      .filter(u => u.id !== hover.id && u.weapon && canUnitEmbark(u, hover)
        && (!u.order || u.order.type === 'idle')
        && Math.hypot(u.x - hover.x, u.y - hover.y) <= 18)
      .slice(0, 3);
    if (boarders.length) {
      w.issueCommand(s, { type: 'embark', ids: boarders.map(u => u.id), targetId: hover.id });
    } else if (!(hover.cargo?.length) && !hover.path) {
      const home = w.buildingsOf(s).find(b => isCommandHub(b)) || w.buildingsOf(s)[0];
      if (home && Math.hypot(hover.x - home.x, hover.y - home.y) > 18) {
        w.issueCommand(s, { type: 'move', ids: [hover.id], x: home.x, y: home.y });
      }
    }
    return;
  }

  // V198: 若渡河途中舱内兵员已清空（如遭遇紧急抢滩保兵），立即解除 crossing 死锁并返航接兵
  if (!hover.cargo?.length) {
    ai.amphibState = null;
    const home = w.buildingsOf(s).find(b => isCommandHub(b)) || w.buildingsOf(s)[0];
    if (home && !hover.path && Math.hypot(hover.x - home.x, hover.y - home.y) > 16) {
      w.issueCommand(s, { type: 'move', ids: [hover.id], x: home.x, y: home.y });
    }
    return;
  }

  // 渡河抢滩阶段：抵达对岸陆地/浅岸（兼容雪原冰湖岸线）→ 立即按 D 卸载并直插敌方基地/精炼厂！
  const distLand = Math.hypot(hover.x - ai.amphibState.landX, hover.y - ai.amphibState.landY);
  const nearLand = isNearLandShore(w, hover.x, hover.y, 2);
  if (hover.cargo?.length && ((distLand <= 4.5 && nearLand) || (w.tickCount - ai.amphibState.since > 900 && nearLand))) {
    const beforeIds = new Set(w.unitsOf(s).map(u => u.id));
    w.issueCommand(s, { type: 'deploy', ids: [hover.id] });
    const unloaded = w.unitsOf(s).filter(u => !beforeIds.has(u.id) && u.weapon);
    if (unloaded.length) {
      w.issueCommand(s, { type: 'attackmove', ids: unloaded.map(u => u.id), x: target.x, y: target.y });
      ai.emitRivalComms(
        '两栖奇袭 · 敌方气垫登陆艇绕后抢滩', 'AMPHIBIOUS FLANK · ENEMY BEACHHEAD',
        '“把重兵全堆在桥头？我的两栖气垫突击艇已经越过河湾、直插你们后方矿区了！”',
        '"Stacking everything on the bridges? My hovercraft just landed raiders right behind your lines!"',
      );
    }
    ai.amphibState = null;
  } else if (!hover.path && hover.cargo?.length) {
    w.issueCommand(s, { type: 'move', ids: [hover.id], x: ai.amphibState.landX, y: ai.amphibState.landY });
  }
}

// V253 普通/困难 AI 战地装甲废料吞噬：激战结束后派遣近距空闲战车顺路拾取 8 格内残骸完成 Scrap Lv1/Lv2 改装与回血（100% 确定性）
export function scavengeCombatWrecks(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9) return;
  if ((ai.scrapScavengeCd ?? 0) > 0) { ai.scrapScavengeCd -= DECISION_INTERVAL; return; }
  const pick = pickCombatScrapWreck(ai.world, ai.side, 8.0);
  if (!pick) return;
  if (ai.world.issueCommand(ai.side, { type: 'move', ids: [pick.unit.id], x: pick.wreck.x, y: pick.wreck.y })) {
    ai.scrapScavengeCd = 36;
  }
}

// V260 普通/困难 AI 熔甲破防引爆集火：遇到满层/多层熔甲敌方重甲时，优先调度射程内精准火力集中点杀触发 Armor Shatter（简单 AI 禁用）
export function focusShreddedTargets(ai) {
  if ((ai.diff.incomeMul ?? 1) < 0.9) return;
  if ((ai.shatterFocusCd ?? 0) > 0) { ai.shatterFocusCd -= DECISION_INTERVAL; return; }
  const fairFog = (ai.diff.incomeMul ?? 1) <= 1.05;
  const plan = pickShatterFocusTarget(ai.world, ai.side, 13, { fairFog });
  if (!plan) return;
  if (ai.world.issueCommand(ai.side, { type: 'attack', ids: plan.attackers.map(u => u.id), targetId: plan.target.id })) {
    ai.shatterFocusCd = 30;
  }
}
