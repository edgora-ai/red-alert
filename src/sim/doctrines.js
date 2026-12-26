// V51 战前六大战术师 / 子阵营特化系统（蓝军 3 派 + 红军 3 派；纯模拟层，零 DOM、零 Math.random、100% 确定性）
// 灵感融合《风暴崛起》《断箭》《绝命时刻》战前流派构筑：每局更换子阵营即改变开局配置、核心兵种特技与战术打法！
// 注意：每日同种子战区挑战严格禁用以保证全球公平冲榜。

import { UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';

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
