// M5 指挥官支援技能与中场战术补给箱系统（纯模拟层，全部随机走 world.rng()，确定性可复现）

import { CRATES, ECON, HERO_SKILLS, POWERS, TERRAIN_RULES, TICK_RATE, UNITS, UNIT_SKILLS, BUILDINGS, WEAPONS } from '../config.js';
import { isCommandHub } from '../data/entityTraits.js';
import { clamp, dist } from './util.js';
import { isEntitySeenBySide, isStealthDetectedBySide } from './visibility.js';
import { nearestOpen } from './pathfind.js';
import { applyDamage, splashDamage } from './combat.js';
import { igniteForestAround } from './environment.js';
import { addSurge } from './rewards.js';
import { hasTechUplink } from './terrainOps.js';
import { recordChronicle } from './chronicle.js';
import { TRICK_RULES } from './tricks.js';

export function factionPowers(faction) {
  return faction === 'enemy'
    ? [POWERS.paradrop, POWERS.ironcurtain, POWERS.barrage]
    : [POWERS.scan, POWERS.emp, POWERS.airstrike];
}

export function initPowers(world) {
  world.powerCd = world.perSide(side => {
    const map = {};
    for (const p of factionPowers(world.sides[side].faction)) map[p.id] = p.startCd;
    return map;
  });
  world.scans = [];
  world.airStrikes = [];
  world.crates = [];
  world.nextCrateId = 1;
  world.nextCrateAt = world.hasFeature?.('crates') === false ? Infinity : CRATES.firstAt;
}

const PVP_POWER_PREREQ = {
  scan: 'barracks',
  paradrop: 'factory',
  emp: 'factory',
  ironcurtain: 'factory',
  airstrike: 'radar',
  barrage: 'radar',
};

export function canCastPower(world, side, powerId) {
  const power = POWERS[powerId];
  if (!power || world.winner || !world.sides[side] || world.eliminated.has(side)) return { ok: false, reason: '不可用' };
  if (power.side !== world.sides[side].faction) return { ok: false, reason: '阵营限定' };
  const blds = world.buildingsOf(side);
  if (!blds.length) return { ok: false, reason: '缺少基地建筑' };
  if (world.multiHuman) {
    const req = PVP_POWER_PREREQ[powerId];
    if (req && !blds.some(b => b.type === req && !b.poweredOff)) {
      const reqName = BUILDINGS[req]?.name || req;
      return { ok: false, reason: `需先建造${reqName}`, missing: req };
    }
  }
  const cd = world.powerCd?.[side]?.[powerId] ?? 0;
  if (cd > 0) return { ok: false, reason: '充能中', cd };
  return { ok: true, power };
}

export function castPower(world, side, powerId, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const check = canCastPower(world, side, powerId);
  if (!check.ok) {
    if (side === world.humanSide) {
      world.messages.push({ side, text: check.cd ? `${POWERS[powerId].name}充能中（${Math.ceil(check.cd / TICK_RATE)}s）` : check.reason, ttl: 75 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  const { power } = check;
  const tx = clamp(x, 1.5, world.w - 1.5);
  const ty = clamp(y, 1.5, world.h - 1.5);

  if (powerId === 'scan') {
    world.scans.push({ side, x: tx, y: ty, r: power.radius, ttl: power.duration, max: power.duration });
    for (const u of world.entities.values()) {
      if (u.kind !== 'unit' || u.dead || !world.hostile(side, u.side)) continue;
      if (UNITS[u.type]?.stealth && dist(u.x, u.y, tx, ty) <= power.radius) {
        u.cloak = Math.max(u.cloak || 0, 60);
      }
    }
    world.fx.push({ type: 'scan', side, x: tx, y: ty, r: power.radius, ttl: 60, max: 60 });
    world.events.push({ type: 'scan', x: tx, y: ty });
    if (world.allied(world.localSide, side)) world.updateFog();
    if (side === world.humanSide) {
      world.messages.push({ side, text: '🛰 卫星扫描展开：目标区域视野揭开、反隐形且敌军易伤 +15%（12s）', ttl: 120 });
    }
  } else if (powerId === 'emp') {
    let hits = 0;
    for (const e of world.entities.values()) {
      if (e.dead || !world.hostile(side, e.side)) continue;
      if (dist(e.x, e.y, tx, ty) > power.radius) continue;
      const eDef = e.kind === 'unit' ? UNITS[e.type] : null;
      const isVehicleOrAir = e.kind === 'unit' && (!eDef?.inf || eDef?.armor === 'heavy');
      const isTurret = e.kind === 'building' && !!e.weapon;
      if (!isVehicleOrAir && !isTurret) continue;
      e.stun = Math.max(e.stun || 0, power.stun);
      e._stunAttackerId = -1;
      e._stunAttackerSide = side;
      if (e.shield > 0) e.shield = 0;
      e.flash = 6;
      hits++;
    }
    world.fx.push({ type: 'emp', side, x: tx, y: ty, r: power.radius, ttl: 28, max: 28 });
    world.events.push({ type: 'emp', x: tx, y: ty });
    if (side === world.humanSide) {
      world.fx.push({ type: 'text', text: hits ? `EMP 瘫痪 ×${hits}` : 'EMP 冲击', color: '#7ef7ff', x: tx, y: ty - 0.6, ttl: 65, max: 65 });
      world.messages.push({ side, text: hits ? `⚡ 电磁脉冲命中 ${hits} 个机械/炮塔目标（瘫痪 3.5s）` : '⚡ 电磁脉冲已引爆', ttl: 120 });
    } else if (!world.observing && world.hostile(world.localSide, side) && hits > 0) {
      world.messages.push({ side: world.localSide, text: '⚠ 我方部队遭到敌方电磁脉冲瘫痪！', ttl: 120 });
      world.alerts.push({ x: tx, y: ty, ttl: 90, max: 90, side: world.localSide });
    }
  } else if (powerId === 'paradrop') {
    if (world.multiHuman) {
      for (const b of world.entities.values()) {
        if (b.dead || b.kind !== 'building' || !world.hostile(side, b.side) || !isCommandHub(b)) continue;
        if (dist(tx, ty, b.x, b.y) < 12) {
          if (side === world.humanSide) {
            world.messages.push({ side, text: '⚠ 敌方基地防空禁区：不可在敌主基地 12 格内直接空降', ttl: 95 });
            world.events.push({ type: 'error' });
          }
          return false;
        }
      }
    }
    const base = nearestOpen(world, Math.floor(tx), Math.floor(ty), 5);
    if (!base) {
      if (side === world.humanSide) {
        world.messages.push({ side, text: '该区域地形受阻，无法空降', ttl: 80 });
        world.events.push({ type: 'error' });
      }
      return false;
    }
    // 竞技模式下若落点 10 格内有敌方在线防空阵地（SAM），击落一半伞兵！
    let intercepted = false;
    if (world.multiHuman) {
      for (const b of world.entities.values()) {
        if (b.dead || b.kind !== 'building' || b.poweredOff || !world.hostile(side, b.side)) continue;
        if (b.weapon && WEAPONS[b.weapon]?.airOnly && dist(base.x + 0.5, base.y + 0.5, b.x, b.y) <= 10) {
          intercepted = true;
          break;
        }
      }
    }
    const dropUnits = intercepted ? power.units.slice(0, Math.ceil(power.units.length / 2)) : power.units;
    const offsets = [[-1, -1], [0, -1], [1, -1], [-1, 1], [0, 1], [1, 1]];
    let spawned = 0;
    for (let i = 0; i < dropUnits.length; i++) {
      const [ox, oy] = offsets[i % offsets.length];
      let sx = clamp(base.x + 0.5 + ox * 0.75, 1, world.w - 1);
      let sy = clamp(base.y + 0.5 + oy * 0.75, 1, world.h - 1);
      if (world.isBlocked(Math.floor(sx), Math.floor(sy))) {
        const alt = nearestOpen(world, base.x, base.y, 4);
        if (alt) { sx = alt.x + 0.5; sy = alt.y + 0.5; }
      }
      const u = world.addUnit(side, dropUnits[i], sx, sy);
      u.drop = 32; // 渲染层降落伞空降演出
      u.maxDrop = 32;
      world.stats[side].built++;
      spawned++;
    }
    world.fx.push({ type: 'paradrop', side, x: base.x + 0.5, y: base.y + 0.5, r: power.radius, ttl: 36, max: 36 });
    world.events.push({ type: 'paradrop', x: base.x + 0.5, y: base.y + 0.5 });
    world.recordCombatEvent?.({ kind: 'power', side, power: powerId, x: Math.round((base.x + 0.5) * 10) / 10, y: Math.round((base.y + 0.5) * 10) / 10, spawned, intercepted });
    if (side === world.humanSide) {
      world.fx.push({ type: 'text', text: `前沿空降 ×${spawned}`, color: '#ffad5c', x: base.x + 0.5, y: base.y - 0.5, ttl: 70, max: 70 });
      world.messages.push({ side, text: `🪂 前沿空降已部署 ${spawned} 名步兵！`, ttl: 120 });
    } else if (!world.observing && world.hostile(world.localSide, side) && world.fog[world.idx(base.x, base.y)] === 2) {
      world.messages.push({ side: world.localSide, text: '⚠ 侦测到敌方伞兵空降！', ttl: 120 });
      world.alerts.push({ x: base.x + 0.5, y: base.y + 0.5, ttl: 100, max: 100, side: world.localSide });
    }
  } else if (powerId === 'airstrike') {
    const dir = -0.55;
    const dx = Math.cos(dir), dy = Math.sin(dir);
    world.airStrikes ??= [];
    for (let i = 0; i < (power.bombs || 4); i++) {
      const off = (i - 1.5) * 1.15;
      const delay = 12 + i * 4;
      world.airStrikes.push({
        kind: 'airstrike',
        side,
        x: clamp(tx + dx * off, 1.5, world.w - 1.5),
        y: clamp(ty + dy * off, 1.5, world.h - 1.5),
        delay,
        maxDelay: delay,
        dmg: power.dmg,
        splash: power.splash,
      });
    }
    world.fx.push({ type: 'airstrikeJet', side, x: tx, y: ty, dir, ttl: 52, max: 52 });
    world.events.push({ type: 'airstrike', x: tx, y: ty, side });
    if (side === world.humanSide) {
      world.messages.push({ side, text: '✈ 双机超音速精导空袭已切入航线！', ttl: 125 });
    } else if (!world.observing && world.hostile(world.localSide, side)) {
      world.messages.push({ side: world.localSide, text: '⚠ 警告：侦测到敌方超音速精导空袭俯冲！', ttl: 135 });
      world.alerts.push({ x: tx, y: ty, ttl: 95, max: 95, side: world.localSide });
    }
  } else if (powerId === 'barrage') {
    world.airStrikes ??= [];
    for (let i = 0; i < (power.rockets || 8); i++) {
      const ang = (i / 8) * Math.PI * 2 + world.rng() * 0.55;
      const rad = Math.sqrt(world.rng()) * (power.radius * 0.88);
      const delay = 16 + i * 6;
      world.airStrikes.push({
        kind: 'barrage',
        side,
        x: clamp(tx + Math.cos(ang) * rad, 1.5, world.w - 1.5),
        y: clamp(ty + Math.sin(ang) * rad, 1.5, world.h - 1.5),
        delay,
        maxDelay: delay,
        dmg: power.dmg,
        splash: power.splash,
      });
    }
    world.fx.push({ type: 'barrageFlare', side, x: tx, y: ty, r: power.radius, ttl: 58, max: 58 });
    world.events.push({ type: 'barrage', x: tx, y: ty, side });
    if (side === world.humanSide) {
      world.messages.push({ side, text: '🚀 喀秋莎饱和火箭炮击齐射已锁定目标区！', ttl: 125 });
    } else if (!world.observing && world.hostile(world.localSide, side)) {
      world.messages.push({ side: world.localSide, text: '⚠ 警告：敌方喀秋莎饱和炮击来袭！立即散开！', ttl: 135 });
      world.alerts.push({ x: tx, y: ty, ttl: 95, max: 95, side: world.localSide });
    }
  } else if (powerId === 'ironcurtain') {
    let buffed = 0;
    for (const u of world.entities.values()) {
      if (u.kind !== 'unit' || u.dead || !world.allied(side, u.side)) continue;
      const def = UNITS[u.type];
      if (def.inf || def.fly) continue;
      if (dist(u.x, u.y, tx, ty) > power.radius) continue;
      u.ironCurtain = Math.max(u.ironCurtain || 0, power.duration);
      u.flash = 6;
      buffed++;
    }
    world.fx.push({ type: 'ironCurtain', side, x: tx, y: ty, r: power.radius, ttl: 28, max: 28 });
    world.events.push({ type: 'ironCurtain', x: tx, y: ty });
    if (side === world.humanSide) {
      world.fx.push({ type: 'text', text: buffed ? `战术铁幕 ×${buffed}` : '战术铁幕', color: '#ff667e', x: tx, y: ty - 0.6, ttl: 65, max: 65 });
      world.messages.push({ side, text: buffed ? `🛡 战术铁幕已覆盖 ${buffed} 辆载具（4s 减伤 70%）` : '🛡 战术铁幕已展开（范围内无友方载具）', ttl: 120 });
    }
  }

  if (powerId !== 'paradrop') {
    world.recordCombatEvent?.({ kind: 'power', side, power: powerId, x: Math.round(tx * 10) / 10, y: Math.round(ty * 10) / 10 });
  }
  const cdScale = (world.cdMul?.[side] ?? 1) * (hasTechUplink(world, side) ? TERRAIN_RULES.uplink.cdMul : 1);
  world.powerCd[side][powerId] = Math.max(90, Math.round(power.cooldown * cdScale));
  if (world.stats[side]) world.stats[side].powersUsed = (world.stats[side].powersUsed || 0) + 1;
  return true;
}

function spawnSymmetricCrates(world) {
  const maxActive = world.crateMaxActive || CRATES.maxActive;
  const slotsNeeded = maxActive - world.crates.length;
  if (slotsNeeded <= 0) return;
  const cx = world.w / 2, cy = world.h / 2;
  let spot = null;
  for (let tries = 0; tries < 24; tries++) {
    const angle = world.rng() * Math.PI * 2;
    const rad = 7 + world.rng() * 14;
    const tx = clamp(Math.floor(cx + Math.cos(angle) * rad), 12, world.w - 13);
    const ty = clamp(Math.floor(cy + Math.sin(angle) * rad), 12, world.h - 13);
    const openA = world.isBlocked(tx, ty) ? nearestOpen(world, tx, ty, 3) : { x: tx, y: ty };
    if (!openA) continue;
    const mx = world.w - 1 - openA.x, my = world.h - 1 - openA.y;
    const openB = world.isBlocked(mx, my) ? nearestOpen(world, mx, my, 3) : { x: mx, y: my };
    if (!openB) continue;
    if (world.crates.some(c => dist(c.x, c.y, openA.x + 0.5, openA.y + 0.5) < 6)) continue;
    let occupied = false;
    for (const e of world.entities.values()) {
      if (e.dead) continue;
      if (dist(e.x, e.y, openA.x + 0.5, openA.y + 0.5) < 4.5 || dist(e.x, e.y, openB.x + 0.5, openB.y + 0.5) < 4.5) {
        occupied = true;
        break;
      }
    }
    if (occupied) continue;
    spot = [openA, openB];
    break;
  }
  if (!spot) return;
  const count = Math.min(slotsNeeded, 2);
  for (let i = 0; i < count; i++) {
    const p = spot[i];
    const crate = {
      id: world.nextCrateId++,
      x: p.x + 0.5,
      y: p.y + 0.5,
      drop: CRATES.dropTicks,
      maxDrop: CRATES.dropTicks,
      ttl: CRATES.lifeTicks,
      spawnTick: world.tickCount,
    };
    world.crates.push(crate);
    world.fx.push({ type: 'crateDrop', x: crate.x, y: crate.y, ttl: CRATES.dropTicks, max: CRATES.dropTicks });
    if (!world.observing) {
      world.alerts.push({ x: crate.x, y: crate.y, ttl: 120, max: 120, side: world.localSide, kind: 'crate' });
    }
  }
  world.events.push({ type: 'crateDrop', x: spot[0].x + 0.5, y: spot[0].y + 0.5 });
  if (!world.observing) {
    world.messages.push({ side: world.localSide, text: `📦 战术补给箱已空投至中场（×${count}）！派部队抢夺获取强化`, ttl: 160 });
  }
  recordChronicle(world, 'crate', {
    zh: `战术补给箱空投至中场（×${count}），速派部队抢夺！`,
    en: `Tactical supply crate drop inbound (×${count}) — race to secure it!`,
    x: spot[0].x + 0.5, y: spot[0].y + 0.5,
  });
}

export function applyCrateReward(world, picker, crate, forcedRoll = null) {
  const side = picker.side;
  let roll = forcedRoll;
  if (roll === null && crate?.kind === 'credits' && (crate.amount || 0) > 0) {
    // V203: 7:00 决战破局空投的定向高额资金箱必中资金奖励，避免被随机骰子吞掉
    roll = 0;
  }
  if (roll === null) {
    const r = world.rng();
    if (r < 0.07) roll = 4;       // 7% 经典红警彩蛋：全图卫星透视 18s
    else if (r < 0.14) roll = 5;  // 7% 经典红警彩蛋：机密敌阵原型机空投（跨阵营绝密装备！）
    else if (r < 0.21) roll = 6;  // 7% 战术铁幕护盾箱：周边友军 5s 铁幕 + 满护盾
    else if (r < 0.27) roll = 7;  // 6% 精英晋升演训箱：周边友军全员 +240 经验晋升
    else if (r < 0.34) roll = 8;  // 7% 轨道充能箱：刷新全部英雄大招 + 支援/超武/协议冷却 -50% + 狂热 +35%
    else roll = Math.floor(((r - 0.34) / 0.66) * 4);
  }
  let label = '', msg = '';
  if (roll === 0) {
    const amt = crate.amount || CRATES.credits;
    world.credits[side] += amt;
    label = `补给 +$${amt}`;
    msg = `📦 抢获战术资金箱：+$${amt}`;
  } else if (roll === 1) {
    world.addXp(picker, 260);
    for (const ally of world.entities.values()) {
      if (ally.kind !== 'unit' || ally.dead || !world.allied(ally.side, side) || UNITS[ally.type]?.fly) continue;
      if (dist(ally.x, ally.y, crate.x, crate.y) > CRATES.healRadius) continue;
      const heal = Math.min(ally.maxHp - ally.hp, ally.maxHp * 0.5);
      if (heal > 0) {
        ally.hp += heal;
        world.fx.push({ type: 'repair', side, x: ally.x, y: ally.y, ttl: 10, max: 10 });
      }
      if (ally.maxShield > 0) ally.shield = ally.maxShield;
    }
    label = '老兵晋升 · 战地急救';
    msg = `📦 抢获精锐医疗箱：${UNITS[picker.type].name}获得晋升并修复周边友军`;
  } else if (roll === 2) {
    const unitType = world.sides[side].faction === 'player' ? 'cheetah' : 'tyrant';
    const alt = nearestOpen(world, Math.floor(crate.x), Math.floor(crate.y), 4) || { x: Math.floor(crate.x), y: Math.floor(crate.y) };
    const bonus = world.addUnit(side, unitType, alt.x + 0.5, alt.y + 0.5);
    bonus.dropPod = 26;
    bonus.maxDropPod = 26;
    world.stats[side].built++;
    label = `轨道空投：${UNITS[unitType].name}`;
    msg = `📦 抢获装甲空投箱：轨道空投舱携 1 辆${UNITS[unitType].name}砸落战场！`;
  } else if (roll === 4) {
    world.mapReveal ??= {};
    world.mapReveal[side] = Math.max(world.mapReveal[side] || 0, TRICK_RULES.mapRevealTicks);
    if (world.allied(world.localSide, side)) world.updateFog();
    label = '🛰 全图卫星透视 18s!';
    msg = '📦 传说彩蛋！抢获轨道情报核心：全图战争迷雾揭开 18 秒！';
  } else if (roll === 5) {
    const isBlue = world.sides[side].faction === 'player';
    const protoPool = isBlue ? ['apoc', 'tyrant', 'flamer'] : ['prism', 'mirage', 'titan'];
    const protoType = protoPool[Math.floor(world.rng() * protoPool.length) % protoPool.length];
    const alt = nearestOpen(world, Math.floor(crate.x), Math.floor(crate.y), 4) || { x: Math.floor(crate.x), y: Math.floor(crate.y) };
    const proto = world.addUnit(side, protoType, alt.x + 0.5, alt.y + 0.5);
    proto.dropPod = 26;
    proto.maxDropPod = 26;
    proto.stolenPrototype = true;
    world.addXp(proto, 160);
    world.stats[side].built++;
    label = `☢ 机密原型机：${UNITS[protoType].name}!`;
    msg = `📦 传说彩蛋！截获敌方绝密原型空投舱，获得跨阵营「${UNITS[protoType].name}」1 台！`;
    if (side === world.humanSide) {
      world.events.push({
        type: 'dramaBanner', level: 'gold',
        title: `☢ 机密原型空投 · ${UNITS[protoType].name}`,
        sub: '截获敌军绝密试验兵器！已归入我方序列，尽情让对手尝尝自家王牌的滋味！',
      });
    }
  } else if (roll === 6) {
    let shielded = 0;
    for (const ally of world.entities.values()) {
      if (ally.kind !== 'unit' || ally.dead || !world.allied(ally.side, side)) continue;
      if (UNITS[ally.type]?.fly || dist(ally.x, ally.y, crate.x, crate.y) > 4.5) continue;
      ally.ironCurtain = Math.max(ally.ironCurtain || 0, 5 * TICK_RATE);
      if (ally.maxShield > 0) ally.shield = ally.maxShield;
      ally.flash = 6;
      shielded++;
    }
    world.fx.push({ type: 'ironCurtain', side, x: crate.x, y: crate.y, r: 4.5, ttl: 26, max: 26 });
    label = `🛡 铁幕护盾 ×${Math.max(1, shielded)}`;
    msg = '📦 抢获战术铁幕箱：周边友军获得 5 秒铁幕减伤与护盾充能！';
  } else if (roll === 7) {
    let promoted = 0;
    for (const ally of world.entities.values()) {
      if (ally.kind !== 'unit' || ally.dead || !world.allied(ally.side, side) || !ally.weapon) continue;
      if (dist(ally.x, ally.y, crate.x, crate.y) > 4.5) continue;
      world.addXp(ally, 240);
      promoted++;
    }
    label = `★ 全队晋升 ×${Math.max(1, promoted)}`;
    msg = '📦 抢获王牌演训箱：周边友军全员获得老兵晋升经验！';
  } else if (roll === 8) {
    for (const u of world.unitsOf(side)) {
      if (!u.dead && HERO_SKILLS[u.type]) u.skillCd = 0;
    }
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.5);
    if (world.superCd?.[side] > 0) world.superCd[side] = Math.floor(world.superCd[side] * 0.5);
    if (world.doctrineCd?.[side] > 0) world.doctrineCd[side] = Math.floor(world.doctrineCd[side] * 0.5);
    addSurge(world, 35, crate.x, crate.y, side);
    world.fx.push({ type: 'pulse', side, x: crate.x, y: crate.y, r: 3.6, ttl: 24, max: 24 });
    label = '⚡ 轨道充能 · 冷却 -50%!';
    msg = '📦 抢获轨道充能核心：全部英雄大招立刻刷新，支援/超武/子阵营协议冷却减半！';
  } else {
    for (const ally of world.entities.values()) {
      if (ally.kind !== 'unit' || ally.dead || !world.allied(ally.side, side) || !ally.weapon) continue;
      if (dist(ally.x, ally.y, crate.x, crate.y) > CRATES.overclockRadius) continue;
      ally.overclock = Math.max(ally.overclock || 0, CRATES.overclockTicks);
    }
    label = '武器超频 15s！';
    msg = '📦 抢获超频核心：周边友军射速与机动飙升 15 秒！';
  }
  world.fx.push({ type: 'pulse', side, x: crate.x, y: crate.y, r: 2.6, ttl: 18, max: 18 });
  addSurge(world, 18, crate.x, crate.y, side);
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: label, color: '#ffd866', x: crate.x, y: crate.y - 0.6, ttl: 80, max: 80 });
    world.messages.push({ side, text: msg, ttl: 150 });
  }
  world.events.push({ type: 'cratePickup', side, x: crate.x, y: crate.y });
  return roll;
}

export function updatePowersAndCrates(world) {
  // 1. 指挥官技能冷却递减
  if (world.powerCd) {
    for (const side of world.sideIds) {
      const cds = world.powerCd[side];
      if (!cds) continue;
      for (const id of Object.keys(cds)) {
        if (cds[id] > 0) {
          cds[id]--;
          if (cds[id] === 0 && side === world.humanSide && world.tickCount > POWERS[id].startCd + 30) {
            world.messages.push({ side, text: `✦ 指挥官支援「${POWERS[id].name}」充能就绪（${POWERS[id].hotkey}）`, ttl: 110 });
            world.events.push({ type: 'ready' });
          }
        }
      }
    }
  }

  // 2. 卫星扫描视野与持续反隐
  if (world.scans?.length) {
    let expiredPlayerScan = false;
    for (let i = world.scans.length - 1; i >= 0; i--) {
      const sc = world.scans[i];
      if (world.tickCount % 6 === 0) {
        for (const u of world.entities.values()) {
          if (u.kind !== 'unit' || u.dead || !world.hostile(sc.side, u.side)) continue;
          if (UNITS[u.type]?.stealth && dist(u.x, u.y, sc.x, sc.y) <= sc.r) {
            u.cloak = Math.max(u.cloak || 0, 18);
          }
        }
      }
      if (--sc.ttl <= 0) {
        if (world.allied(world.localSide, sc.side)) expiredPlayerScan = true;
        world.scans.splice(i, 1);
      }
    }
    if (expiredPlayerScan) world.updateFog();
  }

  // 3. 单位状态计时（铁幕 / 超频 / 空降 / 泰坦能量护盾脱战回充）
  const regenStep = UNIT_SKILLS.titan.regenRate / TICK_RATE;
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    if (e.overclock > 0) e.overclock--;
    if (e.kind === 'building' && e.stun > 0) e.stun--;
    if (e.kind !== 'unit') continue;
    if (e.ironCurtain > 0) e.ironCurtain--;
    if (e.drop > 0) e.drop--;
    if (e.dropPod > 0) {
      e.dropPod--;
      if (e.dropPod === 0) {
        world.fx.push({ type: 'podLand', x: e.x, y: e.y, r: 2.2, ttl: 22, max: 22 });
        world.events.push({ type: 'podLand', x: e.x, y: e.y });
      }
    }
    if (e.skillCd > 0) e.skillCd--;
    if (e.juggernaut > 0) {
      e.juggernaut--;
      if (e.juggernaut % 12 === 0) {
        let rammed = 0;
        for (const t of [...world.entities.values()]) {
          if (t.dead || !world.hostile(e.side, t.side)) continue;
          if (t.kind === 'unit' && UNITS[t.type]?.fly) continue;
          if (dist(e.x, e.y, t.x, t.y) > HERO_SKILLS.apoc.ramRadius) continue;
          applyDamage(world, t, HERO_SKILLS.apoc.ramDmg, 'shell', e);
          rammed++;
        }
        if (rammed > 0) {
          world.fx.push({ type: 'boom', x: e.x, y: e.y, r: 1.8, ttl: 14, max: 14, shake: 0.25 });
          world.events.push({ type: 'boom', big: true, x: e.x, y: e.y });
        }
      }
    }
    if (e.maxShield > 0 && e.shield < e.maxShield && !(e.stun > 0)
      && world.tickCount - (e.lastHitTick ?? -999) >= UNIT_SKILLS.titan.regenDelay) {
      e.shield = Math.min(e.maxShield, e.shield + regenStep);
    }
    // 经典红警 Lv2 精英王牌脱战自动缓慢自修（脱战 4s 后每秒恢复 2.5% 最大耐久）
    if ((e.level || 0) >= 2 && e.hp < e.maxHp && !(e.stun > 0)
      && world.tickCount - (e.lastHitTick ?? -999) >= 4 * TICK_RATE) {
      e.hp = Math.min(e.maxHp, e.hp + (e.maxHp * 0.025) / TICK_RATE);
      if (world.tickCount % 30 === (e.id % 30)) {
        world.fx.push({ type: 'repair', side: e.side, x: e.x, y: e.y, ttl: 10, max: 10 });
      }
    }
  }

  // 3.5 红军战术核导弹残留辐射区（每 0.5s 对敌军造成持续辐射灼伤）
  for (let i = (world.fallouts?.length ?? 0) - 1; i >= 0; i--) {
    const f = world.fallouts[i];
    if (f.ttl % 15 === 0) {
      for (const t of [...world.entities.values()]) {
        if (t.dead || t.kind !== 'unit' || !world.hostile(f.side, t.side)) continue;
        if (dist(t.x, t.y, f.x, f.y) <= f.r) {
          const dps = f.fire ? (f.dps || 28) : ECON.nukeFallout.dps;
          applyDamage(world, t, dps * 0.5, 'energy', { side: f.side, dead: false, id: -1 }, { noFlank: true });
        }
      }
    }
    if (--f.ttl <= 0) world.fallouts.splice(i, 1);
  }

  // 3.6 PR #34 精导空袭 & 喀秋莎饱和炮击延迟弹着点结算
  for (let i = (world.airStrikes?.length ?? 0) - 1; i >= 0; i--) {
    const s = world.airStrikes[i];
    if (--s.delay > 0) continue;
    world.airStrikes.splice(i, 1);
    splashDamage(world, s.x, s.y, { dmg: s.dmg, dtype: 'shell', splash: s.splash }, { side: s.side, dead: false, id: -1 }, s.side);
    igniteForestAround(world, s.x, s.y, s.splash + 0.45, s.side);
    world.fx.push({ type: 'boom', x: s.x, y: s.y, r: s.splash, ttl: 16, max: 16, shake: 0.34 });
    world.events.push({ type: 'boom', big: true, x: s.x, y: s.y });
  }

  // 4. 非星核模式：对称中场战术补给箱
  if (world.hasFeature?.('crates') !== false && world.crates) {
    if (world.tickCount >= world.nextCrateAt) {
      const maxActive = world.crateMaxActive || CRATES.maxActive;
      if (world.crates.length < maxActive) spawnSymmetricCrates(world);
      const interval = Math.max(300, Math.round(CRATES.interval * (world.crateIntervalMul || 1)));
      world.nextCrateAt = world.tickCount + interval;
    }
    for (let i = world.crates.length - 1; i >= 0; i--) {
      const crate = world.crates[i];
      if (crate.drop > 0) { crate.drop--; continue; }
      if (--crate.ttl <= 0) { world.crates.splice(i, 1); continue; }
      let picker = null;
      for (const u of world.entities.values()) {
        if (u.kind !== 'unit' || u.dead || !u.weapon || UNITS[u.type]?.fly || u.side === 'neutral') continue;
        if (dist(u.x, u.y, crate.x, crate.y) <= CRATES.pickupRadius) { picker = u; break; }
      }
      if (picker) {
        world.crates.splice(i, 1);
        applyCrateReward(world, picker, crate);
      }
    }
  }
}

// AI 智能使用阵营指挥官支援技能（普通/困难启用，遵循开局首波保护期，每 ~3s 评估一次）
export function aiUsePowers(world, side, diff, waveNo = 0, decisionN = null) {
  if ((diff.incomeMul ?? 1) < 1) return;
  const slot = world.sides[side]?.slot ?? 1;
  if (decisionN != null) {
    if (decisionN % 6 !== (slot % 6)) return;
  } else if (world.tickCount % 90 !== (slot * 15) % 90) {
    return;
  }
  const faction = world.sides[side].faction;
  if (faction === 'player') {
    if (canCastPower(world, side, 'emp').ok && waveNo >= 1) {
      const foes = world.opponents(side, 'unit').filter(u => !UNITS[u.type]?.inf && !(u.stun > 0) && isEntitySeenBySide(world, side, u));
      let best = null, bestScore = 0;
      for (const f of foes) {
        let score = 0;
        for (const o of foes) if (dist(f.x, f.y, o.x, o.y) <= POWERS.emp.radius) score += UNITS[o.type].cost >= 2400 ? 3 : 1;
        if (score > bestScore) { bestScore = score; best = f; }
      }
      if (best && bestScore >= 3) {
        castPower(world, side, 'emp', best.x, best.y);
        return;
      }
    }
    if (canCastPower(world, side, 'airstrike').ok && waveNo >= 1) {
      const foes = world.opponents(side, 'unit').filter(u => !UNITS[u.type]?.fly && isEntitySeenBySide(world, side, u));
      let best = null, bestN = 0;
      for (const f of foes) {
        const n = foes.filter(o => dist(f.x, f.y, o.x, o.y) <= POWERS.airstrike.radius).length;
        if (n > bestN) { bestN = n; best = f; }
      }
      if (best && bestN >= 3) { castPower(world, side, 'airstrike', best.x, best.y); return; }
    }
    if (canCastPower(world, side, 'scan').ok && waveNo >= 1) {
      const fairFog = (diff.incomeMul ?? 1) <= 1.05;
      const seenBld = world.opponents(side, 'building').find(b => !fairFog || isEntitySeenBySide(world, side, b));
      const seenUnit = world.opponents(side, 'unit').find(u => fairFog ? isEntitySeenBySide(world, side, u) : isStealthDetectedBySide(world, u, side));
      const target = seenBld || seenUnit;
      if (target) castPower(world, side, 'scan', target.x, target.y);
    }
  } else {
    if (canCastPower(world, side, 'ironcurtain').ok) {
      const vehs = world.unitsOf(side).filter(u => u.weapon && !UNITS[u.type]?.inf && !UNITS[u.type]?.fly && (u.targetId != null || u.hp < u.maxHp * 0.85));
      let best = null, bestN = 0;
      for (const v of vehs) {
        const n = vehs.filter(o => dist(v.x, v.y, o.x, o.y) <= POWERS.ironcurtain.radius).length;
        if (n > bestN) { bestN = n; best = v; }
      }
      if (best && bestN >= 2) {
        castPower(world, side, 'ironcurtain', best.x, best.y);
        return;
      }
    }
    if (canCastPower(world, side, 'barrage').ok && waveNo >= 1) {
      const foes = world.opponents(side, 'unit').filter(u => !UNITS[u.type]?.fly && isEntitySeenBySide(world, side, u));
      let best = null, bestN = 0;
      for (const f of foes) {
        const n = foes.filter(o => dist(f.x, f.y, o.x, o.y) <= POWERS.barrage.radius).length;
        if (n > bestN) { bestN = n; best = f; }
      }
      if (best && bestN >= 3) { castPower(world, side, 'barrage', best.x, best.y); return; }
    }
    if (canCastPower(world, side, 'paradrop').ok && waveNo >= 1) {
      const fairFog = (diff.incomeMul ?? 1) <= 1.05;
      const foeBlds = world.opponents(side, 'building').filter(b => !fairFog || isEntitySeenBySide(world, side, b));
      const foeBase = foeBlds.find(b => b.type === 'refinery' || b.type === 'yard')
        || foeBlds[0]
        || (fairFog ? world.opponents(side, 'unit').find(u => isEntitySeenBySide(world, side, u)) : null);
      const ownBase = world.buildingsOf(side)[0];
      if (foeBase && ownBase) {
        const dx = ownBase.x - foeBase.x, dy = ownBase.y - foeBase.y;
        const len = Math.hypot(dx, dy) || 1;
        castPower(world, side, 'paradrop', foeBase.x + (dx / len) * 6, foeBase.y + (dy / len) * 6);
      }
    }
  }
}

// AI 抢夺中场补给箱：经典模式前中期由 2 辆空闲快车出击争夺，打破 0-3min 空白期
export function aiContestCrate(world, side, diff) {
  if (world.hasFeature?.('crates') === false || !world.crates?.length) return;
  if ((diff.incomeMul ?? 1) < 0.8) return; // 简单难度不主动抢箱子，留给新手
  const landed = world.crates.filter(c => c.drop <= 0);
  if (!landed.length) return;
  const origin = world.buildingsOf(side)[0];
  if (!origin) return;
  const nearest = landed.slice().sort((a, b) => dist(origin.x, origin.y, a.x, a.y) - dist(origin.x, origin.y, b.x, b.y))[0];
  if (!nearest) return;
  // 已有友军正在奔向该补给箱附近就不重复派兵
  const already = world.unitsOf(side).some(u => u.weapon && !UNITS[u.type]?.fly
    && (dist(u.x, u.y, nearest.x, nearest.y) < 10
      || (u.order?.type === 'attackmove' && dist(u.order.x, u.order.y, nearest.x, nearest.y) < 3)));
  if (already) return;
  const idle = world.unitsOf(side)
    .filter(u => u.weapon && !UNITS[u.type]?.fly && (!u.order || u.order.type === 'idle'))
    .sort((a, b) => dist(a.x, a.y, nearest.x, nearest.y) - dist(b.x, b.y, nearest.x, nearest.y));
  if (idle.length < 2) return;
  world.issueCommand(side, { type: 'attackmove', ids: idle.slice(0, 2).map(u => u.id), x: nearest.x, y: nearest.y });
}

// 终极英雄单位主动大招（泰坦电磁贯穿炮 / 天启聚变冲锋 / 空天航母蜂群突袭 / 基洛夫地狱毯式轰炸；老兵冷却 -25%）
function heroSkillCd(u, spec) {
  return (u.level || 0) >= 1 ? Math.round(spec.cooldown * 0.75) : spec.cooldown;
}
export function castHeroSkill(world, side, ids = [], tx = null, ty = null) {
  if (world.winner || !world.sides[side] || world.eliminated.has(side)) return false;
  if (!Array.isArray(ids) || !ids.length) return false;
  let castAny = false;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.dead || u.side !== side || u.stun > 0) continue;
    const spec = HERO_SKILLS[u.type];
    if (!spec || (u.skillCd || 0) > 0) continue;

    if (u.type === 'titan') {
      let dir = u.dir;
      if (Number.isFinite(tx) && Number.isFinite(ty) && Math.hypot(tx - u.x, ty - u.y) > 0.2) {
        dir = Math.atan2(ty - u.y, tx - u.x);
      } else {
        const lock = u.targetId != null ? world.entities.get(u.targetId) : null;
        if (lock && !lock.dead && world.hostile(side, lock.side) && isEntitySeenBySide(world, side, lock)) {
          dir = Math.atan2(lock.y - u.y, lock.x - u.x);
        } else {
          const near = world.opponents(side, 'unit')
            .concat(world.opponents(side, 'building'))
            .filter(t => dist(u.x, u.y, t.x, t.y) <= spec.range + 2 && isEntitySeenBySide(world, side, t))
            .sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y))[0];
          if (near) dir = Math.atan2(near.y - u.y, near.x - u.x);
        }
      }
      u.dir = dir;
      const x2 = clamp(u.x + Math.cos(dir) * spec.range, 0.5, world.w - 0.5);
      const y2 = clamp(u.y + Math.sin(dir) * spec.range, 0.5, world.h - 0.5);
      const dx = x2 - u.x, dy = y2 - u.y, len2 = dx * dx + dy * dy || 1;
      let hits = 0;
      for (const t of [...world.entities.values()]) {
        if (t.dead || !world.hostile(side, t.side)) continue;
        const px = t.x - u.x, py = t.y - u.y;
        const k = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        if (Math.hypot(px - k * dx, py - k * dy) > spec.width) continue;
        if (t.kind === 'unit') { t.stun = Math.max(t.stun || 0, spec.stun); t._stunAttackerId = u.id; t._stunAttackerSide = u.side; }
        applyDamage(world, t, spec.dmg, 'energy', u);
        hits++;
      }
      u.skillCd = heroSkillCd(u, spec);
      u.recoil = 6;
      world.fx.push({ type: 'railbeam', side, x1: u.x, y1: u.y, x2, y2, ttl: 26, max: 26 });
      world.events.push({ type: 'railbeam', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({ type: 'text', text: hits ? `电磁贯穿 ×${hits}` : '电磁贯穿炮！', color: '#6ff6ff', x: u.x, y: u.y - 0.8, ttl: 65, max: 65 });
      }
      castAny = true;
    } else if (u.type === 'apoc') {
      u.juggernaut = spec.duration;
      u.skillCd = heroSkillCd(u, spec);
      splashDamage(world, u.x, u.y, { dmg: 100, dtype: 'shell', splash: 2.5 }, u, side);
      world.fx.push({ type: 'juggernautStart', side, x: u.x, y: u.y, r: 2.8, ttl: 24, max: 24 });
      world.events.push({ type: 'juggernaut', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({ type: 'text', text: '聚变冲锋！', color: '#ff7048', x: u.x, y: u.y - 0.8, ttl: 65, max: 65 });
      }
      castAny = true;
    } else if (u.type === 'carrier') {
      const foes = world.opponents(side, 'unit')
        .concat(world.opponents(side, 'building'))
        .filter(t => dist(u.x, u.y, t.x, t.y) <= spec.range && isEntitySeenBySide(world, side, t))
        .sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y));
      if (!foes.length) {
        if (side === world.humanSide) {
          world.messages.push({ side, text: '空天航母 10.5 格内无敌方目标', ttl: 70 });
          world.events.push({ type: 'error' });
        }
        continue;
      }
      for (let i = 0; i < spec.strikes; i++) {
        const t = foes[i % foes.length];
        if (!t || t.dead) continue;
        applyDamage(world, t, spec.dmg, 'energy', u);
        world.fx.push({
          type: 'swarmBeam', side,
          x1: u.x + Math.cos(i * 1.05) * 1.4, y1: u.y + Math.sin(i * 1.05) * 1.4,
          x2: t.x, y2: t.y, alt1: 2.6, alt2: t.kind === 'building' ? 0.8 : 0.45,
          ttl: 18, max: 18,
        });
      }
      u.skillCd = heroSkillCd(u, spec);
      world.events.push({ type: 'swarm', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({ type: 'text', text: '蜂群突袭 ×6！', color: '#ffaa54', x: u.x, y: u.y - 0.9, ttl: 65, max: 65 });
      }
      castAny = true;
    } else if (u.type === 'gunship') {
      const allFoes = world.opponents(side, 'unit')
        .concat(world.opponents(side, 'building'))
        .filter(t => dist(u.x, u.y, t.x, t.y) <= spec.range + 1.5 && isEntitySeenBySide(world, side, t));
      let cx = null, cy = null;
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        const d = dist(u.x, u.y, tx, ty);
        if (d <= spec.range) {
          cx = tx; cy = ty;
        } else {
          const ang = Math.atan2(ty - u.y, tx - u.x);
          cx = clamp(u.x + Math.cos(ang) * spec.range, 1, world.w - 1);
          cy = clamp(u.y + Math.sin(ang) * spec.range, 1, world.h - 1);
        }
      } else {
        const lock = u.targetId != null ? world.entities.get(u.targetId) : null;
        if (lock && !lock.dead && world.hostile(side, lock.side) && isEntitySeenBySide(world, side, lock) && dist(u.x, u.y, lock.x, lock.y) <= spec.range + 1.5) {
          cx = lock.x; cy = lock.y;
        } else if (allFoes.length) {
          allFoes.sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y));
          cx = allFoes[0].x; cy = allFoes[0].y;
        }
      }
      if (cx == null || cy == null) {
        if (side === world.humanSide) {
          world.messages.push({ side, text: '浮空炮艇 10 格内无敌方目标', ttl: 70 });
          world.events.push({ type: 'error' });
        }
        continue;
      }
      const dir = Math.atan2(cy - u.y, cx - u.x);
      u.dir = dir;
      const nearbyFoes = allFoes
        .filter(f => dist(cx, cy, f.x, f.y) <= 3.8)
        .sort((a, b) => dist(cx, cy, a.x, a.y) - dist(cx, cy, b.x, b.y));
      for (let i = 0; i < spec.salvos; i++) {
        let bx, by;
        if (nearbyFoes[i] && !nearbyFoes[i].dead) {
          bx = nearbyFoes[i].x;
          by = nearbyFoes[i].y;
        } else {
          const ang = dir + (i - 2) * 1.15;
          const rad = i === 0 ? 0 : 1.45;
          bx = clamp(cx + Math.cos(ang) * rad, 1, world.w - 1);
          by = clamp(cy + Math.sin(ang) * rad, 1, world.h - 1);
        }
        splashDamage(world, bx, by, { dmg: spec.dmg, dtype: 'energy', splash: spec.radius }, u, side);
        world.fx.push({
          type: 'beam', side,
          x1: u.x + Math.cos(dir + (i - 2) * 0.28) * 0.9,
          y1: u.y + Math.sin(dir + (i - 2) * 0.28) * 0.9,
          x2: bx, y2: by, alt1: 2.35, alt2: 0.45,
          color: '#58ecff', ttl: 18, max: 18, twin: true,
        });
        world.fx.push({ type: 'boom', x: bx, y: by, r: 1.45, ttl: 16, max: 16, shake: i === 0 ? 0.35 : 0.1 });
      }
      if (spec.shieldRestore && u.maxShield > 0) {
        u.shield = u.maxShield;
        world.fx.push({ type: 'pulse', side, x: u.x, y: u.y, r: 2.4, ttl: 18, max: 18 });
      }
      u.skillCd = heroSkillCd(u, spec);
      world.events.push({ type: 'railbeam', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({ type: 'text', text: '⚡ 等离子裂空齐射 ×5！', color: '#58ecff', x: u.x, y: u.y - 0.9, ttl: 68, max: 68 });
      }
      castAny = true;
    } else if (u.type === 'kirov') {
      let dir = u.dir;
      if (Number.isFinite(tx) && Number.isFinite(ty) && Math.hypot(tx - u.x, ty - u.y) > 0.2) {
        dir = Math.atan2(ty - u.y, tx - u.x);
      } else {
        const lock = u.targetId != null ? world.entities.get(u.targetId) : null;
        if (lock && !lock.dead && world.hostile(side, lock.side) && isEntitySeenBySide(world, side, lock)) dir = Math.atan2(lock.y - u.y, lock.x - u.x);
      }
      u.dir = dir;
      for (let i = 0; i < spec.bombs; i++) {
        const bx = clamp(u.x + Math.cos(dir) * (i * spec.step), 1, world.w - 1);
        const by = clamp(u.y + Math.sin(dir) * (i * spec.step), 1, world.h - 1);
        splashDamage(world, bx, by, { dmg: spec.dmg, dtype: 'shell', splash: spec.radius }, u, side);
        world.fx.push({ type: 'boom', x: bx, y: by, r: 1.65, ttl: 18, max: 18, shake: i === 0 ? 0.45 : 0.15 });
        world.fx.push({ type: 'carpetFlame', x: bx, y: by, r: 2.1, ttl: 54, max: 54 });
        igniteForestAround(world, bx, by, 2.6, side);
      }
      u.skillCd = heroSkillCd(u, spec);
      world.events.push({ type: 'boom', big: true, x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({ type: 'text', text: '地狱毯式轰炸 ×5！', color: '#ff6e38', x: u.x, y: u.y - 0.9, ttl: 70, max: 70 });
      }
      castAny = true;
    } else if (u.type === 'vanguard') {
      // PR #24 蓝军英雄「光棱指挥官」终极技：光棱超载新星（360° 爆发 + EMP 瘫痪 + 友军急救与超频）
      let hits = 0;
      for (const t of [...world.entities.values()]) {
        if (t.dead) continue;
        const d = dist(u.x, u.y, t.x, t.y);
        if (d > spec.radius) continue;
        if (world.hostile(side, t.side)) {
          if (t.kind === 'unit') { t.stun = Math.max(t.stun || 0, spec.stun); t._stunAttackerId = u.id; t._stunAttackerSide = u.side; }
          applyDamage(world, t, spec.dmg, 'energy', u, { noFlank: true, noCombo: true });
          world.fx.push({
            type: 'beam', side, x1: u.x, y1: u.y, x2: t.x, y2: t.y,
            alt1: 0.72, alt2: t.kind === 'building' ? 0.85 : 0.45,
            color: '#7ef9ff', ttl: 14, max: 14, twin: true,
          });
          hits++;
        } else if (t.kind === 'unit' && world.allied(side, t.side)) {
          t.hp = Math.min(t.maxHp, t.hp + spec.heal);
          t.overclock = Math.max(t.overclock || 0, spec.overclockTicks);
        }
      }
      u.skillCd = heroSkillCd(u, spec);
      world.fx.push({ type: 'prismNova', side, x: u.x, y: u.y, r: spec.radius, ttl: 26, max: 26, shake: 0.35 });
      world.events.push({ type: 'railbeam', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({
          type: 'text', text: hits ? `✦ 光棱超载新星 ×${hits}` : '✦ 光棱超载新星!',
          color: '#7ef9ff', x: u.x, y: u.y - 0.85, ttl: 68, max: 68,
        });
      }
      castAny = true;
    } else if (u.type === 'volkov') {
      // PR #24 红军英雄「磁暴突击英雄」终极技：高压磁暴风暴（连环高压落雷 + 1.8s 瘫痪 + 3s 个人铁幕）
      const foes = world.opponents(side, 'unit')
        .concat(world.opponents(side, 'building'))
        .filter(t => dist(u.x, u.y, t.x, t.y) <= spec.radius && isEntitySeenBySide(world, side, t))
        .sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y))
        .slice(0, spec.targets);
      for (const t of foes) {
        if (t.dead) continue;
        if (t.kind === 'unit') { t.stun = Math.max(t.stun || 0, spec.stun); t._stunAttackerId = u.id; t._stunAttackerSide = u.side; }
        applyDamage(world, t, spec.dmg, 'energy', u, { noFlank: true });
        world.fx.push({
          type: 'beam', side, x1: u.x, y1: u.y, x2: t.x, y2: t.y,
          alt1: 0.78, alt2: t.kind === 'building' ? 0.9 : 0.45,
          color: '#ff9044', ttl: 16, max: 16, jag: true,
        });
      }
      u.ironCurtain = Math.max(u.ironCurtain || 0, spec.shieldTicks);
      u.skillCd = heroSkillCd(u, spec);
      world.fx.push({ type: 'teslaStorm', side, x: u.x, y: u.y, r: spec.radius, ttl: 28, max: 28, shake: 0.4 });
      world.events.push({ type: 'emp', x: u.x, y: u.y });
      if (side === world.humanSide) {
        world.fx.push({
          type: 'text', text: foes.length ? `⚡ 高压磁暴风暴 ×${foes.length}` : '⚡ 高压磁暴风暴!',
          color: '#ff9a4a', x: u.x, y: u.y - 0.85, ttl: 68, max: 68,
        });
      }
      castAny = true;
    }
  }
  if (castAny && world.stats?.[side]) {
    world.stats[side].powersUsed = (world.stats[side].powersUsed || 0) + 1;
  }
  return castAny;
}

// AI 智能释放终极单位主动大招（普通/困难；通过 decisionN 对齐 Commander 15-tick 节拍，修复 1v1 与多人席位取模永不命中的死代码缺陷）
export function aiUseHeroSkills(world, side, diff, decisionN = null) {
  if ((diff.incomeMul ?? 1) < 1) return;
  const slot = world.sides[side]?.slot ?? 1;
  if (decisionN != null) {
    if (decisionN % 3 !== (slot % 3)) return;
  } else if (world.tickCount % 45 !== (slot * 9) % 45) {
    return;
  }
  const fairFog = (diff.incomeMul ?? 1) <= 1.05;
  const allFoes = world.opponents(side, 'unit').concat(world.opponents(side, 'building'))
    .filter(f => !f.dead && (fairFog ? isEntitySeenBySide(world, side, f) : isStealthDetectedBySide(world, f, side)));
  if (!allFoes.length) return;
  for (const u of world.unitsOf(side)) {
    if (!HERO_SKILLS[u.type] || (u.skillCd || 0) > 0 || u.stun > 0) continue;
    const foes = allFoes;
    if (u.type === 'titan') {
      const target = foes.find(f => dist(u.x, u.y, f.x, f.y) <= HERO_SKILLS.titan.range - 1);
      if (target) castHeroSkill(world, side, [u.id], target.x, target.y);
    } else if (u.type === 'apoc') {
      if (foes.some(f => dist(u.x, u.y, f.x, f.y) <= 5.5)) castHeroSkill(world, side, [u.id]);
    } else if (u.type === 'carrier') {
      if (foes.filter(f => dist(u.x, u.y, f.x, f.y) <= HERO_SKILLS.carrier.range).length >= 2) {
        castHeroSkill(world, side, [u.id]);
      }
    } else if (u.type === 'gunship') {
      const nearFoes = foes.filter(f => dist(u.x, u.y, f.x, f.y) <= HERO_SKILLS.gunship.range);
      if (nearFoes.length >= 2 || (nearFoes.length >= 1 && u.maxShield > 0 && (u.shield || 0) < u.maxShield * 0.45)) {
        castHeroSkill(world, side, [u.id], nearFoes[0].x, nearFoes[0].y);
      }
    } else if (u.type === 'kirov') {
      const target = foes.find(f => dist(u.x, u.y, f.x, f.y) <= 6);
      if (target) castHeroSkill(world, side, [u.id], target.x, target.y);
    } else if (u.type === 'vanguard') {
      const nearFoes = foes.filter(f => dist(u.x, u.y, f.x, f.y) <= HERO_SKILLS.vanguard.radius);
      if (nearFoes.length >= 2 || (nearFoes.length >= 1 && u.hp < u.maxHp * 0.65)) {
        castHeroSkill(world, side, [u.id]);
      }
    } else if (u.type === 'volkov') {
      const nearFoes = foes.filter(f => dist(u.x, u.y, f.x, f.y) <= HERO_SKILLS.volkov.radius);
      if (nearFoes.length >= 2 || (nearFoes.length >= 1 && u.hp < u.maxHp * 0.65)) {
        castHeroSkill(world, side, [u.id]);
      }
    }
  }
}
