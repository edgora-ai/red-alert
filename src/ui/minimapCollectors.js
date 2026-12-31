// Red Alert L4 Minimap Pure Tactical Collectors & Hover Intelligence Resolvers (Zero DOM/Canvas)
// Extracted from `src/ui/minimap.js` so pure headless radar/intel logic stays decoupled from 2D canvas drawing.

import { T, ECON, BUILDINGS, UNITS, UPGRADES, TICK_RATE, buildTicks } from '../config.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { collectSuperChargeSpireSpecs } from '../sim/tacticalUx.js';
import { isEn, locItemName } from '../i18n/i18n.js';

export const AIR_FLAGSHIPS = new Set(['kirov', 'carrier', 'gunship']);
export const HERO_BLIPS = new Set(['vanguard', 'volkov', 'titan', 'apoc']);

// V223: 雷达站供电与在线状态评估器（决定战术小地图磷光扇扫 / 断电干扰徽章）
export function evaluateMinimapRadarState(world) {
  if (!world) return { status: 'none', sabSec: 0 };
  if (world.observing || world.replaying) return { status: 'spectator', sabSec: 0 };
  const me = world.localSide;
  const radars = (world.buildingsOf?.(me) || []).filter(b => !b.dead && b.type === 'radar');
  if (!radars.length) return { status: 'none', sabSec: 0 };
  const sabTicks = world.powerSabotage?.[me] || 0;
  const lowPower = !!world.power?.[me]?.low;
  const anyOnline = radars.some(b => !b.poweredOff && !(b.stun > 0));
  if (lowPower || sabTicks > 0) return { status: 'low_power', sabSec: Math.ceil(sabTicks / TICK_RATE) };
  if (!anyOnline) return { status: 'offline', sabSec: 0 };
  return { status: 'online', sabSec: 0 };
}

// V125+V174 选中编队小地图作战航线与 Shift 排队路点/两栖抢滩向量收集器（纯函数、零 DOM、严守战争迷雾，上限 24 条保持雷达清晰）
function resolveMinimapOrderTarget(world, o) {
  if (!o) return null;
  if (o.type === 'attack') {
    const tgt = o.targetId != null ? world.entities.get(o.targetId) : null;
    if (!tgt || tgt.dead || !visibleToPlayer(world, tgt)) return null;
    return { x: tgt.x, y: tgt.y, color: '#ff6248' };
  }
  if (o.type === 'escort') {
    const vip = o.targetId != null ? world.entities.get(o.targetId) : null;
    if (vip && !vip.dead && visibleToPlayer(world, vip)) return { x: vip.x, y: vip.y, color: '#46f0ff' };
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) return { x: o.x, y: o.y, color: '#46f0ff' };
    return null;
  }
  if (o.type === 'attackmove') {
    return (Number.isFinite(o.x) && Number.isFinite(o.y)) ? { x: o.x, y: o.y, color: '#ff7c45' } : null;
  }
  if (o.type === 'forceFire') {
    return (Number.isFinite(o.x) && Number.isFinite(o.y)) ? { x: o.x, y: o.y, color: '#ff9e3b' } : null;
  }
  if (o.type === 'patrol') {
    return (Number.isFinite(o.x) && Number.isFinite(o.y)) ? { x: o.x, y: o.y, color: '#5ce8ff' } : null;
  }
  if (o.type === 'unloadAt') {
    return (Number.isFinite(o.x) && Number.isFinite(o.y)) ? { x: o.x, y: o.y, color: '#ffd166' } : null;
  }
  if (['move', 'reverseMove', 'fieldRepair', 'garrison', 'embark', 'capture', 'hijack'].includes(o.type)) {
    const tgt = o.targetId != null ? world.entities.get(o.targetId) : null;
    const color = o.type === 'reverseMove' ? '#ffd85e' : '#5ef29e';
    if (tgt && !tgt.dead && visibleToPlayer(world, tgt)) return { x: tgt.x, y: tgt.y, color };
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) return { x: o.x, y: o.y, color };
  }
  return null;
}

export function collectMinimapOrderVectors(world, selection, maxLines = 24) {
  if (!world || !selection?.size) return [];
  const me = world.localSide;
  const out = [];
  for (const sid of selection) {
    if (out.length >= maxLines) break;
    const u = world.entities.get(sid);
    if (!u || u.dead || u.kind !== 'unit' || !u.order) continue;
    if (!world.spectating && !world.replaying && u.side !== me) continue;
    if (!visibleToPlayer(world, u)) continue;
    const chain = [u.order, ...(u.oq || [])];
    let px = u.x, py = u.y;
    for (let idx = 0; idx < chain.length && out.length < maxLines; idx++) {
      const o = chain[idx];
      const pt = resolveMinimapOrderTarget(world, o);
      if (!pt) continue;
      if (Math.hypot(pt.x - px, pt.y - py) >= 1.2) {
        out.push({ x0: px, y0: py, x1: pt.x, y1: pt.y, color: pt.color, type: o.type, queued: idx > 0 });
      }
      px = pt.x;
      py = pt.y;
    }
  }
  return out;
}

// V178 纯函数：校验 HUD 悬停事件/警报/超武倒计时条投射的小地图坐标标靶信标（零 DOM 依赖）
export function resolveMinimapCoordBeacon(world, beacon) {
  if (!world || !beacon || !Number.isFinite(beacon.x) || !Number.isFinite(beacon.y)) return null;
  if (beacon.x < 0 || beacon.y < 0 || beacon.x > world.w || beacon.y > world.h) return null;
  return { x: beacon.x, y: beacon.y, color: beacon.color || '#ffe066' };
}

// V174 纯函数：悬停 HUD 编队/王牌/产线/微操格时同步在小地图投射金色雷达信标（严守战争迷雾，零 DOM 依赖）
export function collectMinimapHoverBeacons(world, hoverHudIds, maxBeacons = 16) {
  if (!world || !hoverHudIds?.size) return [];
  const out = [];
  for (const id of hoverHudIds) {
    if (out.length >= maxBeacons) break;
    const e = world.entities.get(id);
    if (!e || e.dead || !visibleToPlayer(world, e)) continue;
    out.push({ id: e.id, x: e.x, y: e.y, isBuilding: e.kind === 'building' });
  }
  return out;
}

// V149+V188 纯函数：悬停战术小地图时解析可见战略地标/产线/英雄旗舰/矿车/大桥与富矿区情报标签（严格遵守战争迷雾与敌方隐私，零 DOM 依赖）
const LANDMARK_PRIO = {
  derrick: 1, hospital: 1, uplink: 1, bunker_civ: 2, fuel_depot: 2, bridge_hut: 2, outpost: 2,
  yard: 3, npower: 4, factory: 4, radar: 4, repair: 4,
  refinery: 5, barracks: 5, power: 6,
  railgun: 6, prism_tower: 6, tesla: 6, laser: 7, sam: 7,
};
export function resolveMinimapHoverLabel(world, wx, wy, en = isEn()) {
  if (!world || !Number.isFinite(wx) || !Number.isFinite(wy)) return null;
  const me = world.localSide;
  const isObs = hasFullVision(world);

  // 1. 战术补给箱（全图透视）
  for (const c of world.crates || []) {
    if (Math.hypot(c.x - wx, c.y - wy) <= 3.8) {
      return en ? '📦 Supply Crate (Claim for Bonus)' : '📦 战术补给箱（速派部队抢夺）';
    }
  }

  // 1.5 V188 可见英雄/空中旗舰/Boss 单位高优识别（2.8 格精确悬停，即使飞临我方建筑上空也可立即识别）
  let bestVip = null;
  let bestVipD = Infinity;
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit') continue;
    if (!e.isBoss && !HERO_BLIPS.has(e.type) && !AIR_FLAGSHIPS.has(e.type)) continue;
    if (!visibleToPlayer(world, e)) continue;
    const d = Math.hypot(e.x - wx, e.y - wy);
    if (d <= 2.8 && d < bestVipD) { bestVipD = d; bestVip = e; }
  }
  if (bestVip) {
    const nm = locItemName(bestVip.type, UNITS[bestVip.type]?.name || bestVip.type, en);
    const ownerTag = bestVip.side === me
      ? (en ? 'Friendly' : '我方')
      : world.allied(me, bestVip.side)
        ? (en ? 'Allied' : '友军')
        : (en ? 'Enemy' : '敌方');
    const hpPct = Math.max(1, Math.round(bestVip.hp * 100 / Math.max(1, bestVip.maxHp)));
    const icon = bestVip.isBoss ? '☠' : AIR_FLAGSHIPS.has(bestVip.type) ? '✈' : '★';
    const extra = (bestVip.stun || 0) > 0
      ? ` · ⚡ EMP ${Math.ceil(bestVip.stun / TICK_RATE)}s`
      : (bestVip.ironCurtain || 0) > 0
        ? (en ? ` · 🛡 Iron ${Math.ceil(bestVip.ironCurtain / TICK_RATE)}s` : ` · 🛡 铁幕 ${Math.ceil(bestVip.ironCurtain / TICK_RATE)}s`)
        : '';
    return `${icon} ${ownerTag} ${nm} · HP ${hpPct}%${extra}`;
  }

  // 2. 战略中立/己方/可见敌方关键建筑与防御塔（严守 visibleToPlayer 迷雾校验）
  let best = null;
  let bestScore = Infinity;
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'building') continue;
    const pri = LANDMARK_PRIO[e.type];
    if (!pri) continue;
    if (!visibleToPlayer(world, e)) continue;
    const d = Math.hypot(e.x - wx, e.y - wy);
    if (d > 4.4) continue;
    const score = pri * 10 + d;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  if (best) {
    const nm = locItemName(best.type, BUILDINGS[best.type]?.name || best.type, en);
    const ownerTag = best.side === 'neutral'
      ? (en ? 'Neutral' : '中立')
      : best.side === me
        ? (en ? 'Friendly' : '我方')
        : world.allied(me, best.side)
          ? (en ? 'Allied' : '友军')
          : (en ? 'Enemy' : '敌方');
    const showInternal = isObs || best.side === me || world.allied(me, best.side);
    const dmgSuffix = best.hp < best.maxHp * 0.8 ? ` · HP ${Math.max(1, Math.round(best.hp * 100 / Math.max(1, best.maxHp)))}%` : '';
    if (best.type === 'derrick') return `🛢 ${ownerTag} ${nm} (+$75/5s)${dmgSuffix}`;
    if (best.type === 'hospital') return `✚ ${ownerTag} ${nm} (+6 HP/s)${dmgSuffix}`;
    if (best.type === 'uplink') return `🛰 ${ownerTag} ${nm} (-20% CD)${dmgSuffix}`;
    if (best.type === 'bunker_civ') {
      const occ = best.garrison?.length || 0;
      return `🏰 ${ownerTag} ${nm}${occ ? ` (${occ}/${BUILDINGS.bunker_civ.garrisonCap})` : ''}${dmgSuffix}`;
    }
    if (best.type === 'fuel_depot') return `💥 ${nm}`;
    if (best.type === 'bridge_hut') return `🔧 ${nm}`;
    const bIcon = best.type === 'yard' ? '🏛'
      : best.type === 'repair' ? '🔧'
      : best.type === 'radar' ? '📡'
      : (best.type === 'power' || best.type === 'npower') ? '⚡'
      : BUILDINGS[best.type]?.defense ? '🗼' : '🏭';
    let stateSuffix = '';
    if ((best.stun || 0) > 0) {
      stateSuffix = ` · ⚡ EMP ${Math.ceil(best.stun / TICK_RATE)}s`;
    } else if (showInternal && best.poweredOff) {
      stateSuffix = en ? ' · ⏻ Powered Off' : ' · ⏻ 已断电';
    } else if (showInternal && best.prodPaused && (best.queue?.length || 0) > 0) {
      stateSuffix = en ? ' · ⏸ ON HOLD' : ' · ⏸ 暂挂中';
    } else if (showInternal && (best.queue?.length || 0) > 0) {
      const q0 = best.queue[0];
      const qDef = UNITS[q0] || BUILDINGS[q0] || UPGRADES[q0];
      const qName = locItemName(q0, qDef?.name || q0, en);
      const pct = Math.max(0, Math.min(99, Math.round(((best.progress || 0) * 100) / Math.max(1, buildTicks(qDef || { buildTime: 10 })))));
      stateSuffix = ` · ⚙ ${qName} ${pct}%${best.queue.length > 1 ? ` +${best.queue.length - 1}` : ''}`;
    }
    return `${bIcon} ${ownerTag} ${nm}${stateSuffix}${dmgSuffix}`;
  }

  // 2.5 V188 己方/友军/可见矿车实时采矿与载矿率识别
  let bestHarv = null;
  let bestHarvD = Infinity;
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || e.type !== 'harvester') continue;
    if (!visibleToPlayer(world, e)) continue;
    const d = Math.hypot(e.x - wx, e.y - wy);
    if (d <= 3.2 && d < bestHarvD) { bestHarvD = d; bestHarv = e; }
  }
  if (bestHarv) {
    const nm = locItemName('harvester', UNITS.harvester.name, en);
    const ownerTag = bestHarv.side === me
      ? (en ? 'Friendly' : '我方')
      : world.allied(me, bestHarv.side)
        ? (en ? 'Allied' : '友军')
        : (en ? 'Enemy' : '敌方');
    const pct = Math.max(0, Math.min(100, Math.round((bestHarv.load || 0) * 100 / Math.max(1, ECON.loadAmount))));
    const showCargo = isObs || bestHarv.side === me || world.allied(me, bestHarv.side);
    const cargoTxt = showCargo
      ? (bestHarv.harvest?.state === 'toRefinery'
        ? (en ? ` · Returning (${pct}%)` : ` · 回厂卸矿 (${pct}%)`)
        : (en ? ` · Ore ${pct}%` : ` · 载矿 ${pct}%`))
      : '';
    const dmgTxt = bestHarv.hp < bestHarv.maxHp * 0.8 ? ` · HP ${Math.max(1, Math.round(bestHarv.hp * 100 / Math.max(1, bestHarv.maxHp)))}%` : '';
    return `⛏ ${ownerTag} ${nm}${cargoTxt}${dmgTxt}`;
  }

  // 3. 河谷大桥（需已探索，V259 补充受损百分比与危桥警告）
  const tx = Math.floor(wx), ty = Math.floor(wy);
  const explored = world.inBounds(tx, ty) && (isObs || world.noFog || (world.fog?.[world.idx(tx, ty)] ?? 0) >= 1);
  if (explored && Array.isArray(world.bridges)) {
    for (const br of world.bridges) {
      const by = ((br.yStart ?? 44) + (br.yEnd ?? 51)) / 2;
      if (Math.abs(wx - br.x) <= Math.max(3, (br.width || 4) * 0.8) && Math.abs(wy - by) <= 4.5) {
        if (br.broken) {
          return en ? '🌉 River Bridge (Destroyed — Engineer Repairs)' : '🌉 跨河大桥（已炸毁 · 工程师可抢修）';
        }
        const hpPct = br.maxHp > 0 ? Math.max(1, Math.round((br.hp || br.maxHp) * 100 / br.maxHp)) : 100;
        if (br.destructible && hpPct < 55) {
          return en ? `🌉 River Bridge (⚠ Damaged ${hpPct}% HP)` : `🌉 跨河大桥（⚠ 危桥 ${hpPct}% HP）`;
        }
        if (hpPct < 99) {
          return en ? `🌉 River Bridge (Intact · ${hpPct}% HP)` : `🌉 跨河大桥（完好 · ${hpPct}% HP）`;
        }
        return en ? '🌉 River Bridge (Intact)' : '🌉 跨河大桥（完好通车）';
      }
    }
  }

  // 3.6 V259 可见战术烟幕掩体悬停提示
  for (const sc of collectMinimapSmokeClouds(world)) {
    if (Math.hypot(sc.x - wx, sc.y - wy) <= Math.max(2.6, sc.r)) {
      return en ? '💨 Tactical Smoke Cover (-25% DMG)' : '💨 战术烟幕掩体（减伤 25%）';
    }
  }

  // 3.5 V252 实时视野内可打捞战地残骸（严守迷雾：仅实时视野 fog===2 或上帝视角显示）
  if (Array.isArray(world.wrecks)) {
    for (const wk of world.wrecks) {
      const wtx = Math.floor(wk.x), wty = Math.floor(wk.y);
      const vis = isObs || world.noFog || (world.inBounds?.(wtx, wty) && (world.fog?.[world.idx(wtx, wty)] ?? 0) === 2);
      if (!vis) continue;
      if (Math.hypot(wk.x - wx, wk.y - wy) <= 3.0) {
        return en
          ? `⚙ Salvage Wreck ($${wk.value || 180} · Scrap Refit)`
          : `⚙ 战地残骸（$${wk.value || 180} · 废料改装）`;
      }
    }
  }

  // 4. 可见战略矿脉区
  if (explored && world.tileAt(tx, ty) === T.ORE) {
    return en ? '⛏ Rich Ore Field' : '⛏ 战略矿脉区';
  }
  return null;
}

// V259 纯函数：收集小地图已探索待占领战略中立地标（油井/卫星站/野战医院，严守迷雾，提示工程师抢占机会）
const NEUTRAL_LANDMARK_COLORS = { derrick: '#ffd85e', uplink: '#62f4ff', hospital: '#4effb4' };
export function collectMinimapNeutralLandmarks(w) {
  const out = [];
  if (!w?.entities) return out;
  const fullVis = hasFullVision(w);
  for (const b of w.entities.values()) {
    if (b.dead || b.kind !== 'building' || b.side !== 'neutral') continue;
    const color = NEUTRAL_LANDMARK_COLORS[b.type];
    if (!color) continue;
    const tx = Math.floor(b.x), ty = Math.floor(b.y);
    const explored = fullVis || (w.inBounds?.(tx, ty) && (w.fog?.[w.idx(tx, ty)] ?? 0) >= 1);
    if (!explored) continue;
    out.push({ id: b.id, type: b.type, x: b.x, y: b.y, color });
  }
  return out;
}

// V252 纯函数：收集小地图受袭/濒危友方矿车求救信标（严守阵营隔离，绝不泄露敌方采矿车状态）
export function collectMinimapHarvesterDistress(w) {
  const out = [];
  if (!w?.entities) return out;
  const fullVis = hasFullVision(w);
  const obsPov = (w.spectating || w.replaying) && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
  for (const h of w.entities.values()) {
    if (h.dead || h.kind !== 'unit' || h.type !== 'harvester') continue;
    if (!fullVis) {
      const pov = obsPov || w.localSide;
      if (!w.allied?.(pov, h.side)) continue;
    }
    const underAttack = (h.flash || 0) > 0 || (Number.isFinite(h.lastHitTick) && (w.tickCount - h.lastHitTick) <= 60);
    const critical = h.hp < h.maxHp * 0.65;
    if (!underAttack && !critical) continue;
    out.push({
      id: h.id,
      side: h.side,
      x: h.x,
      y: h.y,
      hpPct: Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp))),
      underAttack,
      critical,
    });
  }
  return out;
}

// V252 纯函数：收集小地图战术烟雾掩体（严守战争迷雾，敌方未侦察烟雾绝不透视）
export function collectMinimapSmokeClouds(w) {
  const out = [];
  if (!w || !Array.isArray(w.smokeClouds)) return out;
  const fullVis = hasFullVision(w);
  const obsPov = (w.spectating || w.replaying) && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
  const pov = obsPov || w.localSide;
  for (const sc of w.smokeClouds) {
    if ((sc.ttl || 0) <= 0) continue;
    const tx = Math.floor(sc.x), ty = Math.floor(sc.y);
    const allied = !!(sc.side && w.allied?.(pov, sc.side));
    const vis = fullVis || allied || (w.inBounds?.(tx, ty) && (w.fog?.[w.idx(tx, ty)] ?? 0) === 2);
    if (!vis) continue;
    out.push({ x: sc.x, y: sc.y, r: sc.r || 3.4, side: sc.side, ttl: sc.ttl });
  }
  return out;
}

// V252 纯函数：收集小地图实时视野内可打捞战地残骸（严守战争迷雾，仅实时视野 fog===2 或上帝视角显示）
export function collectMinimapWrecks(w) {
  const out = [];
  if (!w || !Array.isArray(w.wrecks)) return out;
  const fullVis = hasFullVision(w);
  for (const wk of w.wrecks) {
    if ((wk.ttl || 0) <= 0) continue;
    const tx = Math.floor(wk.x), ty = Math.floor(wk.y);
    const vis = fullVis || (w.inBounds?.(tx, ty) && (w.fog?.[w.idx(tx, ty)] ?? 0) === 2);
    if (!vis) continue;
    out.push({ id: wk.id, x: wk.x, y: wk.y, value: wk.value || 180, unitType: wk.unitType });
  }
  return out;
}

// V239 纯函数：收集小地图超级武器充能/就绪雷达信标（复用防穿雾 3D 光柱规则，<=25s 或 READY 标亮 ⚡/☢）
export function collectMinimapSuperBeacons(w) {
  const spires = collectSuperChargeSpireSpecs(w);
  return spires.map(sp => {
    const hostile = !!(w?.hostile && w.hostile(w.localSide, sp.side));
    const color = hostile ? (sp.isNuke ? '#ff5a52' : '#ff9848') : (sp.isNuke ? '#7cff52' : '#5ef6ff');
    return {
      id: sp.id,
      side: sp.side,
      x: sp.x,
      y: sp.y,
      isNuke: sp.isNuke,
      ready: sp.ready,
      chargePct: sp.chargePct,
      hostile,
      color,
      glyph: sp.isNuke ? '☢' : '⚡',
    };
  });
}

// V235 纯函数：收集小地图战略跨河大桥状态（完好 intact / 危桥 damaged <55% HP / 断桥 broken，严格遵守战争迷雾）
export function collectMinimapBridgeStates(w) {
  const out = [];
  if (!w || !Array.isArray(w.bridges)) return out;
  const fullVis = hasFullVision(w);
  for (const br of w.bridges) {
    const yStart = br.yStart ?? 44;
    const yEnd = br.yEnd ?? 51;
    const bx = Math.floor(br.x);
    const by = Math.floor((yStart + yEnd) / 2);
    const explored = fullVis || (w.inBounds?.(bx, by) && (w.fog?.[w.idx(bx, by)] ?? 0) >= 1);
    if (!explored) continue;
    const hpPct = br.broken ? 0 : (br.maxHp > 0 ? Math.max(0, Math.min(1, br.hp / br.maxHp)) : 1);
    const status = br.broken ? 'broken' : (br.destructible && hpPct < 0.55 ? 'damaged' : 'intact');
    out.push({ id: br.id, x: br.x, yStart, yEnd, width: br.width || 5, status, hpPct });
  }
  return out;
}

// V166 纯函数：格式化小地图超级武器打击剩余落点秒数标签（零 DOM 依赖）
export function formatStrikeMinimapEta(st) {
  if (!st) return null;
  const sec = Math.max(1, Math.ceil((st.t || 0) / TICK_RATE));
  const isNuke = st.kind === 'nuke';
  return { sec, isNuke, label: `${isNuke ? '☢' : '⚡'}${sec}s` };
}

// V160 纯函数：判定小地图战略建筑与状态图元类型（区分驻军/空置城市堡垒、断电斜杠与暂挂双竖，严守迷雾不泄露敌方停产态）
export function classifyMinimapBuildingGlyph(world, e) {
  if (!e || e.kind !== 'building') return 'standard';
  if (e.type === 'fuel_depot') return 'fuel_depot';
  if (e.type === 'hospital') return 'hospital';
  if (e.type === 'derrick') return 'derrick';
  if (e.type === 'uplink') return 'uplink';
  if (e.type === 'bunker_civ') return (e.garrison?.length || 0) > 0 ? 'bunker_occupied' : 'bunker_empty';
  const showState = !world || hasFullVision(world) || !world.hostile(world.localSide, e.side);
  if (showState && e.poweredOff) return 'powered_off';
  if (showState && e.prodPaused) return 'on_hold';
  return 'standard';
}
