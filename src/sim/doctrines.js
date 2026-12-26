// V51 战前六大战术师 / 子阵营特化系统（蓝军 3 派 + 红军 3 派；纯模拟层，零 DOM、零 Math.random、100% 确定性）
// 灵感融合《风暴崛起》《断箭》《绝命时刻》战前流派构筑：每局更换子阵营即改变开局配置、核心兵种特技与战术打法！
// 注意：每日同种子战区挑战严格禁用以保证全球公平冲榜。

import { UNITS, BUILDINGS, TICK_RATE } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { dist, clamp } from './util.js';
import { stampCrater, hasTechUplink } from './terrainOps.js';
import { igniteForestAround } from './environment.js';
import { clearGarrisonOccupants } from './garrison.js';
import { splashDamage } from './combat.js';
import { TACTIC_RULES } from './combatTactics.js';

export const SUB_FACTIONS = {
  // ===== 蓝军三大战术师 =====
  prism_div: {
    id: 'prism_div',
    faction: 'player',
    icon: '💎',
    showcase: 'prism',
    tone: 'cyan',
    nameZh: '极光棱镜师',
    nameEn: 'Prism Division',
    tagZh: '折射光束 · 破甲处决',
    tagEn: 'Refracted Beam · Shatter',
    perkZh: '光棱/激光火力 +14% · 串联折射半径 +1.2 · 开局增配 1 台老兵光棱',
    perkEn: '+14% Prism/Laser DMG · +1.2 Link Range · Bonus Veteran Prism',
    prismFireMul: 1.14,
    prismLinkBonusRange: 1.2,
    bonusUnits: [{ type: 'prism', xp: 140 }],
    tauntZh: '「光棱阵列已完成相位校准——在折射死光蒸发你的防线前，好好欣赏这场极光秀吧！」',
    tauntEn: '"Prism arrays phase-locked. Enjoy the aurora before our refracted beams erase your line!"',
  },
  aegis_armor: {
    id: 'aegis_armor',
    faction: 'player',
    icon: '🛡',
    showcase: 'titan',
    tone: 'gold',
    nameZh: '铁壁装甲旅',
    nameEn: 'Aegis Armored',
    tagZh: '钢铁防御 · 快速抢修',
    tagEn: 'Heavy Armor · Rapid Repair',
    perkZh: '全军与建筑承伤 -10% · 修理厂速度 +40% · 开局 +$600 & 猎豹坦克',
    perkEn: '-10% DMG Taken · +40% Repair Bay Speed · +$600 & Bonus Cheetah',
    armorMul: 0.90,
    repairMul: 1.40,
    bonusCredits: 600,
    bonusUnits: [{ type: 'cheetah', xp: 0 }],
    tauntZh: '「铁壁装甲旅绝不后退半步！尽管把你所有的火力砸在我的泰坦盾牌上吧！」',
    tauntEn: '"Aegis Armored never yields an inch. Throw everything you have against our Titan shields!"',
  },
  skyborne: {
    id: 'skyborne',
    faction: 'player',
    icon: '✈',
    showcase: 'falcon',
    tone: 'cyan',
    nameZh: '空天奇袭团',
    nameEn: 'Skyborne Wing',
    tagZh: '高速制空 · 轨道高频',
    tagEn: 'Air Dominance · Rapid Ops',
    perkZh: '空军移速 +14% · 指挥官支援冷却 -20% · 开局 +$350 & 幽灵武装无人机',
    perkEn: '+14% Air Speed · -20% Commander Power CD · +$350 & Bonus Ghost Drone',
    airSpeedMul: 1.14,
    cdMul: 0.80,
    bonusCredits: 350,
    bonusUnits: [{ type: 'ghost', xp: 0 }],
    tauntZh: '「提醒你记得修防空——空天奇袭团的机群已经锁定你的每一座采矿厂！」',
    tauntEn: '"Hope you built anti-air—Skyborne Wing already has a lock on every refinery you own!"',
  },

  // ===== 红军三大战术师 =====
  iron_tide: {
    id: 'iron_tide',
    faction: 'enemy',
    icon: '⚙',
    showcase: 'apoc',
    tone: 'amber',
    nameZh: '铁幕钢铁洪流',
    nameEn: 'Iron Tide',
    tagZh: '重甲耐久 · 铁幕连发',
    tagEn: 'Heavy Steel · Rapid Curtain',
    perkZh: '重型装甲耐久 +14% · 支援技冷却 -18% · 开局增配 1 台暴君重坦',
    perkEn: '+14% Heavy Armor HP · -18% Power CD · Bonus Tyrant Tank',
    heavyHpMul: 1.14,
    cdMul: 0.82,
    bonusUnits: [{ type: 'tyrant', xp: 0 }],
    tauntZh: '「钢铁洪流已经开动！在我四履带天启的碾压面前，你的花哨科技毫无意义！」',
    tauntEn: '"The Iron Tide rolls forward! Your fancy gadgets mean nothing beneath Apocalypse treads!"',
  },
  scorched_nuke: {
    id: 'scorched_nuke',
    faction: 'enemy',
    icon: '☢',
    showcase: 'kirov',
    tone: 'danger',
    nameZh: '焦土核爆纵队',
    nameEn: 'Scorched Earth',
    tagZh: '延长破甲 · 核武提速',
    tagEn: 'Prolonged Shred · Nuke Rush',
    perkZh: '重甲破甲持续 +35% · 超武冷却 -18% · 开局增配双烈焰喷火兵',
    perkEn: '+35% Armor Shred Duration · -18% Superweapon CD · Bonus 2 Flamers',
    shredDurMul: 1.35,
    superCdMul: 0.82,
    bonusUnits: [{ type: 'flamer', xp: 0 }, { type: 'flamer', xp: 0 }],
    tauntZh: '「焦土核爆纵队向你致意——倒数核弹发射的时间，顺便感受一下烈焰焚城的温度！」',
    tauntEn: '"Scorched Earth salutes you—count down to our nuclear launch while your base burns!"',
  },
  shadow_raider: {
    id: 'shadow_raider',
    faction: 'enemy',
    icon: '⚡',
    showcase: 'apoc',
    tone: 'amber',
    nameZh: '幽灵游击营',
    nameEn: 'Shadow Raiders',
    tagZh: '极速绕后 · 侧背暴击',
    tagEn: 'High Speed · Lethal Flank',
    perkZh: '地面机动 +10% · 侧背引擎暴击 +0.20× · 开局 +$500 & 恐怖自爆蜘蛛',
    perkEn: '+10% Ground Speed · +0.20× Flank Crit · +$500 & Bonus Terror Drone',
    speedMul: 1.10,
    flankBonus: 0.20,
    bonusCredits: 500,
    bonusUnits: [{ type: 'terror_drone', xp: 0 }],
    tauntZh: '「看紧你的矿车和侧翼吧——幽灵游击营从不在正面和你讲规矩！」',
    tauntEn: '"Watch your harvesters and flanks—Shadow Raiders never play fair on the front line!"',
  },
};

export function factionDoctrines(faction = 'player') {
  const f = faction === 'enemy' ? 'enemy' : 'player';
  return Object.values(SUB_FACTIONS).filter(d => d.faction === f);
}

export function getDoctrine(id) {
  return (id && SUB_FACTIONS[id]) || null;
}

export function defaultDoctrineForFaction(faction = 'player') {
  return faction === 'enemy' ? 'iron_tide' : 'prism_div';
}

// 将子阵营特化增益与开局增援确定性应用到目标席位
export function applySubFactionDoctrine(world, side, doctrineId) {
  const spec = getDoctrine(doctrineId);
  if (!world || !spec || !world.sides?.[side]) return null;
  if (world.sides[side].faction !== spec.faction) return null;

  world.subFaction ??= {};
  world.subFaction[side] = { ...spec };
  world.doctrineCd ??= {};
  world.doctrineActive ??= {};
  const proto = DOCTRINE_PROTOCOLS[spec.id];
  if (proto) {
    const cdScale = world.cdMul?.[side] ?? 1;
    world.doctrineCd[side] = Math.max(90, Math.round(proto.startCd * cdScale));
    world.doctrineActive[side] = 0;
  }

  const ups = world.upgrades?.[side];
  if (ups) {
    if (spec.armorMul) {
      ups.armor = +(ups.armor * spec.armorMul).toFixed(4);
      ups.barmor = +((ups.barmor ?? 1) * spec.armorMul).toFixed(4);
    }
    if (spec.speedMul) ups.speed = +(ups.speed * spec.speedMul).toFixed(4);
  }
  if (spec.cdMul) {
    world.cdMul ??= {};
    world.cdMul[side] = +((world.cdMul[side] ?? 1) * spec.cdMul).toFixed(4);
  }
  if (spec.flankBonus) {
    world.flankBonus ??= {};
    world.flankBonus[side] = +((world.flankBonus[side] ?? 0) + spec.flankBonus).toFixed(3);
  }
  if (spec.bonusCredits && !world.rift) {
    world.credits[side] = (world.credits[side] || 0) + spec.bonusCredits;
  }
  // 已有初始重甲也同步获得铁幕钢铁洪流耐久加成
  if (spec.heavyHpMul) {
    for (const u of world.unitsOf(side)) {
      if (UNITS[u.type]?.armor === 'heavy' && !UNITS[u.type]?.fly) {
        const nextMax = Math.round(u.maxHp * spec.heavyHpMul);
        u.hp += (nextMax - u.maxHp);
        u.maxHp = nextMax;
      }
    }
  }
  // 非星核争夺、非战役模式下于主基地旁空投子阵营特色先遣增援
  if (!world.rift && !world.mode?.campaign && Array.isArray(spec.bonusUnits) && spec.bonusUnits.length) {
    const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
    if (yard) {
      const dir = yard.x < world.w / 2 ? 1 : -1;
      spec.bonusUnits.forEach((bu, idx) => {
        const def = UNITS[bu.type];
        if (!def) return;
        const tx = Math.max(2, Math.min(world.w - 3, Math.floor(yard.x + dir * (4 + idx * 1.5))));
        const ty = Math.max(2, Math.min(world.h - 3, Math.floor(yard.y - dir * (3 - idx * 1.5))));
        const open = def.fly ? { x: tx, y: ty } : (world.isBlocked(tx, ty) ? nearestOpen(world, tx, ty, 5) : { x: tx, y: ty });
        if (!open) return;
        const u = world.addUnit(side, bu.type, open.x + 0.5, open.y + 0.5);
        if (u && bu.xp > 0) world.addXp(u, bu.xp);
      });
    }
  }
  return spec;
}

// V208: 六大子阵营专属战地主动王牌协议（[Alt+Q] 一键瞬发，100% 确定性无 DOM，支持 AI 对称施放与存档往返）
export const DOCTRINE_PROTOCOLS = {
  prism_div: {
    id: 'prism_overdrive',
    doctrineId: 'prism_div',
    icon: '💎',
    color: '#6df6ff',
    nameZh: '光棱谐振过载',
    nameEn: 'Prism Overdrive',
    shortZh: '光棱过载',
    shortEn: 'Prism Boost',
    descZh: '8s 内全军光棱/激光单位与光棱/激光塔攻速 +28% 且炮塔停电照常超频开火（射程 +2）',
    descEn: '8s: +28% ROF for all Prism/Laser units & towers, plus blackout-immune +2 range turret overcharge',
    cooldown: 75 * TICK_RATE,
    startCd: 40 * TICK_RATE,
    duration: 8 * TICK_RATE,
    radius: 6.0,
  },
  aegis_armor: {
    id: 'nanite_dome',
    doctrineId: 'aegis_armor',
    icon: '🛡',
    color: '#65f5b8',
    nameZh: '纳米战地抢修罩',
    nameEn: 'Nanite Repair Dome',
    shortZh: '纳米抢修',
    shortEn: 'Nanite Dome',
    descZh: '在前线集群 7 格内瞬间恢复 +220 耐久、充满护盾并净化破甲与压制状态',
    descEn: 'Instantly restores +220 HP, refills shields & cleanses Shred/Suppression within 7 tiles of your frontline',
    cooldown: 75 * TICK_RATE,
    startCd: 40 * TICK_RATE,
    duration: 3 * TICK_RATE,
    radius: 7.0,
  },
  skyborne: {
    id: 'orbital_wing',
    doctrineId: 'skyborne',
    icon: '✈',
    color: '#57d8ff',
    nameZh: '空天侦察增援',
    nameEn: 'Skyborne Wing Drop',
    shortZh: '空天增援',
    shortEn: 'Wing Drop',
    descZh: '揭开 12 格反隐扫描视野 10s，全军空军 8s 超频提速，并空降 2 架幽灵武装无人机！',
    descEn: 'Reveals 12-tile anti-stealth scan (10s), overclocks all aircraft (8s) & drops 2 Ghost Drones!',
    cooldown: 80 * TICK_RATE,
    startCd: 45 * TICK_RATE,
    duration: 8 * TICK_RATE,
    radius: 12.0,
  },
  iron_tide: {
    id: 'steel_curtain',
    doctrineId: 'iron_tide',
    icon: '⚙',
    color: '#ff6678',
    nameZh: '钢铁洪流冲锋',
    nameEn: 'Red Steel Rush',
    shortZh: '钢铁洪流',
    shortEn: 'Steel Rush',
    descZh: '4.5s 内全军重型装甲与矿车获得铁幕减伤（-70%）+ 25% 移速与攻速超频冲锋！',
    descEn: '4.5s: all heavy armor & harvesters gain Iron Curtain (-70% DMG taken) + 25% overclock rush!',
    cooldown: 75 * TICK_RATE,
    startCd: 42 * TICK_RATE,
    duration: Math.round(4.5 * TICK_RATE),
    radius: 6.2,
  },
  scorched_nuke: {
    id: 'thermobaric',
    doctrineId: 'scorched_nuke',
    icon: '☢',
    color: '#ff8a38',
    nameZh: '温压燃烧齐射',
    nameEn: 'Thermobaric Salvo',
    shortZh: '温压齐射',
    shortEn: 'Thermobaric',
    descZh: '向敌阵核心倾泻 4.6 格温压燃爆（135 伤 + 破甲×2 + 清楼 2 人 + 留弹坑焚林）',
    descEn: '4.6-tile thermobaric blast (135 DMG, Shred ×2, clears 2 bunker troops, craters & ignites forests)',
    cooldown: 80 * TICK_RATE,
    startCd: 48 * TICK_RATE,
    duration: 3 * TICK_RATE,
    radius: 4.6,
  },
  shadow_raider: {
    id: 'phantom_smoke',
    doctrineId: 'shadow_raider',
    icon: '⚡',
    color: '#c294ff',
    nameZh: '幽灵烟幕突袭',
    nameEn: 'Phantom Smoke Raid',
    shortZh: '幽灵突袭',
    shortEn: 'Smoke Raid',
    descZh: '展开双联战术遮蔽烟幕，并赋予全军地面战力 6.5s 超频机动与首击 +35% 伏击暴击！',
    descEn: 'Deploys twin tactical smoke screens & empowers ground forces with 6.5s overclock + +35% ambush strike!',
    cooldown: 70 * TICK_RATE,
    startCd: 38 * TICK_RATE,
    duration: Math.round(6.5 * TICK_RATE),
    radius: 4.4,
  },
};

export function getDoctrineProtocol(world, side) {
  if (!world || !side || world.rift) return null;
  const doc = world.subFaction?.[side];
  if (!doc?.id) return null;
  const spec = DOCTRINE_PROTOCOLS[doc.id];
  if (!spec) return null;
  const cdTicks = Math.max(0, world.doctrineCd?.[side] ?? 0);
  const activeTicks = Math.max(0, world.doctrineActive?.[side] ?? 0);
  return {
    spec,
    doctrine: doc,
    cdTicks,
    activeTicks,
    ready: cdTicks <= 0 && !world.winner,
  };
}

export function canCastDoctrineProtocol(world, side) {
  const st = getDoctrineProtocol(world, side);
  if (!st) return { ok: false, reason: '无子阵营战术协议' };
  if (world.winner) return { ok: false, reason: '战局已结束' };
  if (st.cdTicks > 0) return { ok: false, reason: '冷却中', cd: st.cdTicks };
  return { ok: true, spec: st.spec };
}

function resolveProtocolAnchor(world, side, tx, ty, preferEnemy = false) {
  if (Number.isFinite(tx) && Number.isFinite(ty)) {
    return { x: clamp(tx, 2, world.w - 2), y: clamp(ty, 2, world.h - 2) };
  }
  if (preferEnemy) {
    const foes = world.opponents(side, 'unit').concat(world.opponents(side, 'building'));
    let best = null;
    let bestScore = -1;
    for (const f of foes) {
      if (f.dead) continue;
      if (side === world.localSide && !world.noFog) {
        const fx = Math.floor(f.x), fy = Math.floor(f.y);
        if (!world.inBounds(fx, fy) || world.fog[world.idx(fx, fy)] !== 2) continue;
      }
      let score = f.kind === 'building' ? 2 : 1.5;
      for (const o of foes) {
        if (!o.dead && o.id !== f.id && dist(f.x, f.y, o.x, o.y) <= 4.6) score += 1;
      }
      if (score > bestScore) { bestScore = score; best = f; }
    }
    if (best) return { x: best.x, y: best.y };
  }
  const combat = world.unitsOf(side).filter(u => !u.dead && u.weapon);
  if (combat.length) {
    let sx = 0, sy = 0;
    for (const u of combat) { sx += u.x; sy += u.y; }
    return { x: clamp(sx / combat.length, 2, world.w - 2), y: clamp(sy / combat.length, 2, world.h - 2) };
  }
  const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
  if (yard) return { x: yard.x, y: yard.y };
  return { x: world.w / 2, y: world.h / 2 };
}

export function castDoctrineProtocol(world, side, tx = null, ty = null) {
  const check = canCastDoctrineProtocol(world, side);
  if (!check.ok) {
    if (side === world.humanSide) {
      if (check.cd > 0) {
        world.messages.push({ side, text: `子阵营协议冷却中（${Math.ceil(check.cd / TICK_RATE)}s）`, ttl: 70 });
      }
      world.events.push({ type: 'error' });
    }
    return false;
  }
  const spec = check.spec;
  const anchor = resolveProtocolAnchor(world, side, tx, ty, spec.id === 'thermobaric');
  const ax = anchor.x, ay = anchor.y;
  const myUnits = world.unitsOf(side);
  const myBlds = world.buildingsOf(side);

  if (spec.id === 'prism_overdrive') {
    for (const u of myUnits) {
      if (u.dead) continue;
      if (['prism', 'aurora', 'vanguard', 'titan', 'falcon'].includes(u.type)) {
        u.overclock = Math.max(u.overclock || 0, spec.duration);
        u.flash = 6;
      }
    }
    for (const b of myBlds) {
      if (b.dead) continue;
      if (b.type === 'laser' || b.type === 'prism_tower' || b.type === 'rail_tower') {
        b.overcharged = Math.max(b.overcharged || 0, spec.duration);
        b.flash = 6;
      }
    }
  } else if (spec.id === 'nanite_dome') {
    for (const e of world.entities.values()) {
      if (e.dead || !world.allied(side, e.side)) continue;
      if (e.kind === 'unit' && UNITS[e.type]?.fly) continue;
      if (dist(e.x, e.y, ax, ay) > spec.radius) continue;
      e.hp = Math.min(e.maxHp, e.hp + 220);
      if ((e.maxShield || 0) > 0) e.shield = e.maxShield;
      e.shred = 0;
      e.shredT = 0;
      e.suppressed = 0;
      e.suppressionMeter = 0;
      world.fx.push({ type: 'repair', side, x: e.x, y: e.y, ttl: 12, max: 12 });
    }
  } else if (spec.id === 'orbital_wing') {
    world.scans ??= [];
    world.scans.push({ side, x: ax, y: ay, r: spec.radius, ttl: 10 * TICK_RATE });
    if (world.allied(world.localSide, side)) world.updateFog();
    for (const u of myUnits) {
      if (!u.dead && UNITS[u.type]?.fly) u.overclock = Math.max(u.overclock || 0, spec.duration);
    }
    for (let i = 0; i < 2; i++) {
      const gx = clamp(ax + (i === 0 ? -1.4 : 1.4), 2, world.w - 2);
      const gy = clamp(ay + (i === 0 ? -0.9 : 0.9), 2, world.h - 2);
      const drone = world.addUnit(side, 'ghost', gx, gy);
      if (drone) {
        drone.dropPod = 22;
        drone.maxDropPod = 22;
        drone.overclock = Math.max(drone.overclock || 0, spec.duration);
        if (world.stats?.[side]) world.stats[side].built++;
      }
    }
  } else if (spec.id === 'steel_curtain') {
    for (const u of myUnits) {
      if (u.dead || UNITS[u.type]?.fly || UNITS[u.type]?.inf) continue;
      u.ironCurtain = Math.max(u.ironCurtain || 0, spec.duration);
      u.overclock = Math.max(u.overclock || 0, spec.duration);
      u.flash = 6;
    }
  } else if (spec.id === 'thermobaric') {
    const proxy = { side, dead: false, id: -1 };
    splashDamage(world, ax, ay, { dmg: 135, dtype: 'flame', splash: spec.radius }, proxy, side);
    for (const e of [...world.entities.values()]) {
      if (e.dead || !world.hostile(side, e.side)) continue;
      if (dist(e.x, e.y, ax, ay) > spec.radius) continue;
      if (e.kind === 'unit') {
        e.shred = Math.min(TACTIC_RULES.shredMaxStacks, (e.shred || 0) + 2);
        e.shredT = TACTIC_RULES.shredDuration;
      } else if (e.kind === 'building' && e.garrison?.length) {
        clearGarrisonOccupants(world, e, 2, proxy, 'flame');
      }
    }
    stampCrater(world, ax, ay, spec.radius);
    igniteForestAround(world, ax, ay, spec.radius + 0.5, side);
    world.fx.push({ type: 'fuelBlast', x: ax, y: ay, r: spec.radius, chain: true, side, ttl: 28, max: 28 });
  } else if (spec.id === 'phantom_smoke') {
    world.smokeClouds ??= [];
    for (const ox of [-1.8, 1.8]) {
      world.smokeClouds.push({
        x: clamp(ax + ox, 2, world.w - 2),
        y: ay,
        r: 3.4,
        ttl: spec.duration,
        max: spec.duration,
        side,
      });
    }
    for (const u of myUnits) {
      if (u.dead || UNITS[u.type]?.fly || !u.weapon) continue;
      u.overclock = Math.max(u.overclock || 0, spec.duration);
      u.ambushBoost = Math.max(u.ambushBoost || 0, spec.duration);
    }
  }

  const cdScale = (world.cdMul?.[side] ?? 1) * (hasTechUplink(world, side) ? 0.80 : 1);
  world.doctrineCd ??= {};
  world.doctrineActive ??= {};
  world.doctrineCd[side] = Math.max(150, Math.round(spec.cooldown * cdScale));
  world.doctrineActive[side] = spec.duration || 0;

  world.fx.push({
    type: 'doctrinePulse',
    style: spec.id,
    side,
    x: ax,
    y: ay,
    r: Math.min(7.5, spec.radius || 5.2),
    color: spec.color,
    ttl: 34,
    max: 34,
  });
  world.events.push({ type: 'doctrineProtocol', protocol: spec.id, side, x: ax, y: ay });
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: `${spec.icon} ${spec.nameZh}!`, color: spec.color, x: ax, y: ay - 0.9, ttl: 74, max: 74 });
    world.messages.push({ side, text: `${spec.icon} 子阵营协议启动：${spec.nameZh}！`, ttl: 130 });
  } else if (!world.observing && world.hostile(world.localSide, side)) {
    world.messages.push({ side: world.localSide, text: `⚠ 敌军激活子阵营王牌协议：${spec.nameZh}！`, ttl: 120 });
  }
  return true;
}

export function tickDoctrineProtocols(world) {
  if (!world || world.rift) return;
  for (const s of world.sideIds || []) {
    if ((world.doctrineCd?.[s] || 0) > 0) world.doctrineCd[s]--;
    if ((world.doctrineActive?.[s] || 0) > 0) world.doctrineActive[s]--;
  }
  for (const e of world.entities.values()) {
    if (!e.dead && (e.ambushBoost || 0) > 0) e.ambushBoost--;
  }
}

export function aiMaybeCastDoctrineProtocol(world, side, diff = 'normal', waveNo = 0) {
  if (diff === 'easy' || waveNo < 1) return false;
  const check = canCastDoctrineProtocol(world, side);
  if (!check.ok) return false;
  const combat = world.unitsOf(side).filter(u => !u.dead && u.weapon);
  if (combat.length < 4) return false;
  const foes = world.opponents(side, 'unit').concat(world.opponents(side, 'building'));
  const engaged = combat.find(u => foes.some(f => !f.dead && dist(u.x, u.y, f.x, f.y) <= 10));
  if (!engaged) return false;
  if (check.spec.id === 'thermobaric') {
    const target = foes.find(f => !f.dead && dist(engaged.x, engaged.y, f.x, f.y) <= 12);
    if (!target) return false;
    return castDoctrineProtocol(world, side, target.x, target.y);
  }
  return castDoctrineProtocol(world, side, engaged.x, engaged.y);
}
