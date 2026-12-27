// 小地图：地形预渲染 + 实体点 + 迷雾 + 视口框 + 雷达扫描 + 受击警报 ping，点击/拖动跳转视角

import { T, ECON, POWERS, BUILDINGS, UNITS, UPGRADES, TICK_RATE, buildTicks } from '../config.js';
import { visibleToPlayer, computeSideVisionGrid, hasFullVision } from '../sim/visibility.js';
import { collectSuperChargeSpireSpecs } from './tacticalUx.js';
import { isMineVisibleTo } from '../sim/mines.js';
import { isEn, locItemName } from '../i18n.js';
import { SIDE_COLORS } from './models.js';
import { PING_KINDS } from '../sim/teamplay.js';
import { getBiome } from './terrain.js';

const AIR_FLAGSHIPS = new Set(['kirov', 'carrier', 'gunship']);
const HERO_BLIPS = new Set(['vanguard', 'volkov', 'titan', 'apoc']);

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

// 未探索区保留 58% 半透深蓝暗幕，地图山河轮廓在战术小地图上依然可读
const FOG_COLORS = ['rgba(6,13,22,0.58)', 'rgba(6,13,22,0.28)', null];

function paintLayer(canvas, world, tiles, colors) {
  const context = canvas.getContext('2d');
  const scale = canvas.width / world.w;
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < world.h; row++) {
    const start = row * world.w;
    let left = 0;
    while (left < world.w) {
      const tile = tiles[start + left];
      let right = left + 1;
      while (right < world.w && tiles[start + right] === tile) right++;
      if (colors[tile]) {
        context.fillStyle = colors[tile];
        context.fillRect(left * scale, row * scale, (right - left) * scale, scale);
      }
      left = right;
    }
  }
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

export class Minimap {
  constructor(canvas, world, camera, game = null) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = camera;
    this.game = game;
    this.terrain = document.createElement('canvas');
    this.fogLayer = document.createElement('canvas');
    for (const layer of [this.terrain, this.fogLayer]) {
      layer.width = canvas.width;
      layer.height = canvas.height;
    }
    this.setWorld(world);
    const toWorld = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * this.world.w, y: (e.clientY - r.top) / r.height * this.world.h };
    };
    const jump = (e) => {
      const p = toWorld(e);
      this.cam.x = p.x;
      this.cam.y = p.y;
      this.game?.renderer?.cancelCameraFocus?.();
      if (this.game) this.game.userCam = true; // 小地图跳转 = 用户接管相机
    };
    canvas.addEventListener('contextmenu', this._ctx = e => e.preventDefault());
    canvas.addEventListener('mousedown', this._onMd = e => {
      const p = toWorld(e);
      if (e.button === 2) {
        // 右键小地图 = 直接下命令（移动/攻击/集结），Shift=排队，Ctrl=匀速协同，V221 Alt+右键=快捷攻移
        if (this.cmdCb) this.cmdCb(p.x, p.y, e.shiftKey, !!(e.ctrlKey || e.metaKey), !!e.altKey);
        else jump(e);
        return;
      }
      if (e.button !== 0) return;
      // V79 职业 RTS 小地图左键战术动作：攻移/巡逻/超武/指挥官技瞄准或 Alt+点击打标直接生效，不抢镜头！
      if (this.leftActionCb && this.leftActionCb(p.x, p.y, {
        shift: !!e.shiftKey,
        alt: !!e.altKey,
        ctrl: !!(e.ctrlKey || e.metaKey),
      })) {
        return;
      }
      jump(e); this.dragging = true;
    });
    canvas.addEventListener('mousemove', this._onMv = e => {
      if (this.dragging) { jump(e); return; }
      const p = toWorld(e);
      if (this.game && (this.game.superTargeting || this.game.powerTarget)) {
        this.game.mouseTile = { tx: Math.floor(p.x), ty: Math.floor(p.y) };
      }
      const tipEl = typeof document !== 'undefined' ? document.getElementById?.('minimapTip') : null;
      if (tipEl) {
        const lbl = resolveMinimapHoverLabel(this.world, p.x, p.y, isEn());
        if (lbl) {
          tipEl.textContent = lbl;
          tipEl.hidden = false;
        } else {
          tipEl.hidden = true;
        }
      }
    });
    canvas.addEventListener('mouseleave', this._onMl = () => {
      const tipEl = typeof document !== 'undefined' ? document.getElementById?.('minimapTip') : null;
      if (tipEl) tipEl.hidden = true;
    });
    window.addEventListener('mouseup', this._onMup = () => { this.dragging = false; });
  }

  // 开局重开：移除监听（旧页签地图的幽灵跳转/命令）
  destroy() {
    this.cv.removeEventListener('contextmenu', this._ctx);
    this.cv.removeEventListener('mousedown', this._onMd);
    this.cv.removeEventListener('mousemove', this._onMv);
    this.cv.removeEventListener('mouseleave', this._onMl);
    window.removeEventListener('mouseup', this._onMup);
    const tipEl = typeof document !== 'undefined' ? document.getElementById?.('minimapTip') : null;
    if (tipEl) tipEl.hidden = true;
  }

  // main 注入：右键小地图命令回调 (x, y, queued, matchSpeed) & 左键战术动作回调 (x, y, mods) -> boolean
  bindCmd(cb) { this.cmdCb = cb; }
  bindLeftAction(cb) { this.leftActionCb = cb; }

  // 开局重开换绑新世界（地形预渲染重建）
  setWorld(world) {
    this.world = world;
    this.scale = this.cv.width / world.w;
    this.frame = 0;
    this.dragging = false;
    this.focusPings = [];
    this.terrainVersion = this.fogVersion = -1;
  }

  // V125 跳转镜头时在小地图发射扩散定位光环（[Space] / [H] / Alt+1..4 / 双击编队）
  pingFocus(x, y, color = '#66f2ff') {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.focusPings = (this.focusPings || []).filter(p => now - p.t0 < 780).slice(-3);
    this.focusPings.push({ x, y, color, t0: now });
  }

  update(renderer) {
    this.frame++;
    const hasFocusPing = (this.focusPings?.length || 0) > 0;
    const cadence = hasFocusPing ? 2 : (this.world.rift ? 3 : 10);
    if (this.frame !== 1 && this.frame % cadence !== 0) return;
    if (this.cv?.classList) {
      this.cv.classList.toggle('aiming', !!(this.game?.superTargeting || this.game?.powerTarget || this.game?.aimCursor));
    }
    const { ctx, world: w, scale: s } = this;
    if (this.terrainVersion !== w.terrainVersion) {
      paintLayer(this.terrain, w, w.tiles, getBiome(w.mapType).mini);
      this.terrainVersion = w.terrainVersion;
    }
    const fullVis = hasFullVision(w);
    const obsSide = (w.spectating || w.replaying) && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
    const fogKey = fullVis ? 'full' : (obsSide ? `${obsSide}:${w.tickCount >> 3}` : String(w.fogVersion));
    if (this.fogVersion !== fogKey) {
      if (!fullVis) {
        const fogTiles = obsSide ? computeSideVisionGrid(w, obsSide, w._obsGrid) : w.fog;
        if (obsSide) { w._obsGrid = fogTiles; w._obsGridTick = w.tickCount; w._obsGridSide = obsSide; }
        paintLayer(this.fogLayer, w, fogTiles, FOG_COLORS);
      }
      this.fogVersion = fogKey;
    }
    ctx.drawImage(this.terrain, 0, 0);

    // V223: 经典红警磷光扇形雷达扫描波束（在线雷达站启用 38° 翠青余辉扇扫 + 同心距环；低电/断电显示琥珀红干扰条与离线微标）
    const radarState = evaluateMinimapRadarState(w);
    if (radarState.status === 'online') {
      const a = (performance.now() / 1350) % (Math.PI * 2);
      const cx = this.cv.width / 2, cy = this.cv.height / 2;
      const rad = Math.hypot(cx, cy);
      ctx.save();
      ctx.strokeStyle = 'rgba(110, 238, 180, 0.10)';
      ctx.lineWidth = 1;
      for (const frac of [0.35, 0.70]) {
        ctx.beginPath();
        ctx.arc(cx, cy, cx * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      const sweepSpan = 0.66;
      const slices = 6;
      for (let i = 0; i < slices; i++) {
        const t0 = i / slices, t1 = (i + 1) / slices;
        ctx.fillStyle = `rgba(102, 242, 168, ${(0.018 + t0 * 0.030).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, a - sweepSpan * (1 - t0), a - sweepSpan * (1 - t1));
        ctx.closePath();
        ctx.fill();
      }
      const grad = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      grad.addColorStop(0, 'rgba(148, 255, 204, 0.42)');
      grad.addColorStop(1, 'rgba(102, 242, 168, 0.02)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      ctx.stroke();
      ctx.restore();
    } else if (radarState.status === 'low_power' || radarState.status === 'offline') {
      const t = performance.now() * 0.004;
      const flick = 0.55 + 0.45 * Math.sin(t * 2.4);
      ctx.save();
      ctx.fillStyle = `rgba(255, 118, 64, ${(0.055 * flick).toFixed(3)})`;
      for (let y = (Math.floor(t * 14) % 8); y < this.cv.height; y += 8) {
        ctx.fillRect(0, y, this.cv.width, 1.2);
      }
      const lbl = isEn()
        ? (radarState.status === 'low_power' ? '⚡ LOW PWR' : '⚡ RADAR OFF')
        : (radarState.status === 'low_power' ? '⚡ 雷达低电' : '⚡ 雷达离线');
      ctx.font = 'bold 9.5px monospace';
      const tw = ctx.measureText?.(lbl)?.width || 62;
      const bx = this.cv.width - tw - 10, by = this.cv.height - 17;
      ctx.fillStyle = 'rgba(34, 12, 10, 0.86)';
      ctx.fillRect(bx, by, tw + 7, 13);
      ctx.strokeStyle = `rgba(255, 134, 72, ${(0.55 + 0.35 * flick).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, tw + 7, 13);
      ctx.fillStyle = '#ffd27a';
      ctx.textBaseline = 'top';
      ctx.fillText(lbl, bx + 3.5, by + 2);
      ctx.restore();
    }

    // V235: 战略跨河大桥小地图实时战损/断桥态势覆盖层（完好/危桥闪橙/断桥红✕，严格遵守战争迷雾）
    const mmBridges = collectMinimapBridgeStates(w);
    if (mmBridges.length) {
      const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.008);
      ctx.save();
      for (const b of mmBridges) {
        const bw = Math.max(4, b.width * s * 0.92);
        const bx = b.x * s - bw / 2;
        const by0 = b.yStart * s;
        const bh = Math.max(6, (b.yEnd - b.yStart) * s);
        const midX = b.x * s, midY = by0 + bh / 2;
        if (b.status === 'broken') {
          // 断桥：南北残端桥墩 + 鲜红 ✕ 路阻标记
          ctx.fillStyle = 'rgba(130, 62, 54, 0.85)';
          ctx.fillRect(bx, by0, bw, Math.max(2, bh * 0.22));
          ctx.fillRect(bx, by0 + bh - Math.max(2, bh * 0.22), bw, Math.max(2, bh * 0.22));
          ctx.strokeStyle = `rgba(255, 86, 78, ${(0.72 + 0.28 * pulse).toFixed(2)})`;
          ctx.lineWidth = 1.65;
          const xr = Math.max(3.2, bw * 0.55);
          ctx.beginPath();
          ctx.moveTo(midX - xr, midY - xr); ctx.lineTo(midX + xr, midY + xr);
          ctx.moveTo(midX + xr, midY - xr); ctx.lineTo(midX - xr, midY + xr);
          ctx.stroke();
        } else {
          ctx.fillStyle = b.status === 'damaged'
            ? `rgba(255, 174, 58, ${(0.72 + 0.28 * pulse).toFixed(2)})`
            : 'rgba(218, 200, 152, 0.92)';
          ctx.fillRect(bx, by0, bw, bh);
          ctx.strokeStyle = b.status === 'damaged' ? '#ff5e48' : 'rgba(18, 30, 42, 0.85)';
          ctx.lineWidth = 0.95;
          ctx.strokeRect(bx, by0, bw, bh);
        }
      }
      ctx.restore();
    }

    // V223: 友方/可见在线光棱塔串联光导网在小地图同步投射（严格遵守战争迷雾）
    const prismNodes = [];
    for (const e of w.entities.values()) {
      if (e.dead || e.kind !== 'building' || e.type !== 'prism_tower' || !visibleToPlayer(w, e)) continue;
      if (e.poweredOff || e.stun > 0 || (w.power?.[e.side]?.low && !(e.overcharged > 0))) continue;
      prismNodes.push(e);
    }
    if (prismNodes.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(104, 245, 255, 0.52)';
      ctx.lineWidth = 1.15;
      for (let i = 0; i < prismNodes.length; i++) {
        const a = prismNodes[i];
        const maxR = 7.8 + (w.subFaction?.[a.side]?.prismLinkBonusRange || 0);
        for (let j = i + 1; j < prismNodes.length; j++) {
          const b = prismNodes[j];
          if (!w.allied(a.side, b.side)) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) <= maxR) {
            ctx.beginPath();
            ctx.moveTo(a.x * s, a.y * s);
            ctx.lineTo(b.x * s, b.y * s);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    // PR #36 燃烧中的野火林带（严守战争迷雾，未侦察区域绝不透视敌方纵火点）
    for (const wf of w.wildfires ?? []) {
      if (!hasFullVision(w) && (!w.inBounds(wf.tx, wf.ty) || w.fog[w.idx(wf.tx, wf.ty)] !== 2)) continue;
      const fx = (wf.tx + 0.5) * s, fy = (wf.ty + 0.5) * s;
      ctx.fillStyle = '#ff7b24';
      ctx.fillRect(fx - 1.4, fy - 1.4, 2.8, 2.8);
      ctx.fillStyle = '#ffe580';
      ctx.fillRect(fx - 0.6, fy - 0.6, 1.2, 1.2);
    }

    // 实体点（建筑带外框，空中旗舰画定向翼标，英雄/泰坦画金边菱标，普通单位实心）
    const flagships = [];
    const bossTelegraphs = [];
    const carriedAces = [];
    for (const e of w.entities.values()) {
      if (!visibleToPlayer(w, e)) continue;
      if (e.kind === 'unit' && e.telegraph) bossTelegraphs.push(e);
      if (e.kind === 'unit' && !w.hostile(w.localSide, e.side) && (e.carriedVeteran || (e.level || 0) >= 2)) {
        carriedAces.push(e);
      }
      ctx.fillStyle = SIDE_COLORS[w.paint(e.side)];
      if (e.kind === 'building') {
        const glyph = classifyMinimapBuildingGlyph(w, e);
        if (glyph === 'fuel_depot') {
          ctx.fillStyle = '#ff6e2a';
          ctx.fillRect(e.x * s - 1.8, e.y * s - 1.8, 3.6, 3.6);
        } else if (glyph === 'hospital') {
          ctx.fillStyle = '#4effb4';
          ctx.fillRect(e.x * s - 2.6, e.y * s - 0.9, 5.2, 1.8);
          ctx.fillRect(e.x * s - 0.9, e.y * s - 2.6, 1.8, 5.2);
        } else if (glyph === 'derrick') {
          // PR #38 战略油井：金边菱标 + 所属阵营填色
          ctx.save();
          ctx.translate(e.x * s, e.y * s);
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-2.1, -2.1, 4.2, 4.2);
          ctx.strokeStyle = '#ffd85e';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(-2.1, -2.1, 4.2, 4.2);
          ctx.restore();
        } else if (glyph === 'uplink') {
          // PR #38 科技卫星站：青蓝遥测信标圆环 + 所属阵营填色
          ctx.beginPath();
          ctx.arc(e.x * s, e.y * s, 2.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#62f4ff';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (glyph === 'bunker_occupied' || glyph === 'bunker_empty') {
          // V160 城市战术堡垒：驻军实心阵营方堡 + 白芯，空置暗底金框，一眼辨识巷战卡点归属！
          const bx = e.x * s, by = e.y * s;
          ctx.fillStyle = glyph === 'bunker_occupied' ? SIDE_COLORS[w.paint(e.side)] : 'rgba(18, 30, 44, 0.88)';
          ctx.fillRect(bx - 2.6, by - 2.6, 5.2, 5.2);
          ctx.strokeStyle = glyph === 'bunker_occupied' ? '#fff2b2' : '#ffd85e';
          ctx.lineWidth = glyph === 'bunker_occupied' ? 1.25 : 1.05;
          ctx.strokeRect(bx - 2.6, by - 2.6, 5.2, 5.2);
          if (glyph === 'bunker_occupied') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(bx - 0.9, by - 0.9, 1.8, 1.8);
          }
        } else {
          ctx.fillRect(e.x * s - 2.2, e.y * s - 2.2, 4.4, 4.4);
          ctx.strokeStyle = glyph === 'powered_off' ? '#ffb347' : glyph === 'on_hold' ? '#ffd166' : 'rgba(255,255,255,0.55)';
          ctx.lineWidth = (glyph === 'powered_off' || glyph === 'on_hold') ? 1.2 : 0.8;
          ctx.strokeRect(e.x * s - 2.2, e.y * s - 2.2, 4.4, 4.4);
          if (glyph === 'powered_off') {
            ctx.beginPath();
            ctx.moveTo(e.x * s - 2.2, e.y * s + 2.2);
            ctx.lineTo(e.x * s + 2.2, e.y * s - 2.2);
            ctx.stroke();
          } else if (glyph === 'on_hold') {
            ctx.fillStyle = '#ffd166';
            ctx.fillRect(e.x * s - 1.3, e.y * s - 1.5, 0.9, 3.0);
            ctx.fillRect(e.x * s + 0.4, e.y * s - 1.5, 0.9, 3.0);
          }
        }
      } else if (AIR_FLAGSHIPS.has(e.type) || HERO_BLIPS.has(e.type)) {
        flagships.push(e);
      } else if (e.type === 'harvester') {
        // 矿车画方块：经济单位一眼与战斗单位（圆点）区分
        ctx.fillRect(e.x * s - 1.5, e.y * s - 1.5, 3, 3);
      } else {
        ctx.beginPath();
        ctx.arc(e.x * s, e.y * s, 1.6, 0, 7);
        ctx.fill();
      }
    }

    // 迷雾（上帝视角录像/观战/noFog 时不覆盖本地阵营暗幕）
    if (!fullVis) ctx.drawImage(this.fogLayer, 0, 0);

    // PR #36 高优先级空中旗舰定向翼标与传奇英雄/巨像菱标（浮于迷雾之上，一眼锁定战略核心）
    for (const e of flagships) {
      const ex = e.x * s, ey = e.y * s;
      const col = SIDE_COLORS[w.paint(e.side)];
      ctx.save();
      ctx.translate(ex, ey);
      if (AIR_FLAGSHIPS.has(e.type)) {
        ctx.rotate(e.dir || 0);
        const big = e.type === 'kirov' || e.type === 'carrier';
        const r = big ? 5.2 : 4.2;
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(-r * 0.68, r * 0.72);
        ctx.lineTo(-r * 0.28, 0);
        ctx.lineTo(-r * 0.68, -r * 0.72);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.strokeStyle = big ? '#fff0a8' : '#d6f8ff';
        ctx.lineWidth = big ? 1.35 : 1.05;
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#ffe878';
        ctx.lineWidth = 1.15;
        ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
        ctx.strokeRect(-2.4, -2.4, 4.8, 4.8);
      }
      if ((e.bossPhase || 0) >= 2) {
        // V49 Boss 二阶段过载猩红脉动外环
        ctx.rotate(0);
        ctx.beginPath();
        ctx.arc(0, 0, 6.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff4438';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // V49 己方跨幕王牌 / Lv3 精英雷达金菱高亮（多线混战一眼定位核心王牌）
    if (carriedAces.length) {
      ctx.save();
      for (const a of carriedAces) {
        const ax = a.x * s, ay = a.y * s;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = '#ffe470';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(-3.3, -3.3, 6.6, 6.6);
        ctx.restore();
      }
      ctx.restore();
    }

    // V49 敌方 Boss 地面蓄力红圈预警同步投射至小地图（严守战争迷雾，仅绘制可见 Boss 的蓄力落点）
    for (const b of bossTelegraphs) {
      const tg = b.telegraph;
      const tx = tg.x * s, ty = tg.y * s;
      const rad = Math.max(5.2, (tg.r || 3.1) * s);
      ctx.save();
      ctx.beginPath();
      ctx.arc(tx, ty, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 58, 44, 0.24)';
      ctx.fill();
      ctx.strokeStyle = '#ff4b3a';
      ctx.lineWidth = 1.65;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tx - 3.5, ty); ctx.lineTo(tx + 3.5, ty);
      ctx.moveTo(tx, ty - 3.5); ctx.lineTo(tx, ty + 3.5);
      ctx.strokeStyle = '#ffe57a';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }

    // PR #36 超级武器打击 & F4 空袭/饱和炮击小地图脉动预警准星圈
    for (const st of w.strikes ?? []) {
      const sx = st.x * s, sy = st.y * s;
      const rad = Math.max(7, (ECON.super.radius || 7) * s);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 62, 48, 0.20)';
      ctx.fill();
      ctx.strokeStyle = '#ff6248';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy); ctx.lineTo(sx + 5, sy);
      ctx.moveTo(sx, sy - 5); ctx.lineTo(sx, sy + 5);
      ctx.strokeStyle = '#ffe580';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      const eta = formatStrikeMinimapEta(st);
      if (eta) {
        const ly = Math.max(10, sy - rad - 5);
        const lx = Math.max(18, Math.min(this.cv.width - 18, sx));
        ctx.font = 'bold 9.5px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(18, 6, 8, 0.90)';
        ctx.fillRect(lx - 15, ly - 6, 30, 12);
        ctx.strokeStyle = eta.isNuke ? '#ff6b4a' : '#6df2ff';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(lx - 15, ly - 6, 30, 12);
        ctx.fillStyle = '#fff2a8';
        ctx.fillText(eta.label, lx, ly + 0.5);
      }
      ctx.restore();
    }
    if (w.airStrikes?.length) {
      // 按阵营与种类聚合成清晰的空袭/炮击打击标圈（避免 8 发火箭把小地图画糊）
      const groups = new Map();
      for (const st of w.airStrikes) {
        const hostileSt = !w.spectating && w.hostile(w.localSide, st.side);
        if (hostileSt && !hasFullVision(w)) {
          const sx = Math.floor(st.x), sy = Math.floor(st.y);
          if (!w.inBounds(sx, sy) || w.fog[w.idx(sx, sy)] !== 2) continue;
        }
        const key = `${st.side}:${st.kind || 'air'}`;
        const g = groups.get(key) || { side: st.side, kind: st.kind, x: 0, y: 0, n: 0, r: st.splash || 2.5 };
        g.x += st.x; g.y += st.y; g.n++;
        g.r = Math.max(g.r, st.splash || 2.5);
        groups.set(key, g);
      }
      for (const g of groups.values()) {
        const gx = (g.x / g.n) * s, gy = (g.y / g.n) * s;
        const rad = Math.max(5.5, (g.kind === 'barrage' ? 4.4 : g.r + 1.1) * s);
        const hostile = !w.spectating && w.hostile(w.localSide, g.side);
        ctx.save();
        ctx.beginPath();
        ctx.arc(gx, gy, rad, 0, Math.PI * 2);
        ctx.fillStyle = hostile ? 'rgba(255, 76, 52, 0.22)' : 'rgba(92, 232, 255, 0.18)';
        ctx.fill();
        ctx.strokeStyle = hostile ? '#ff6a42' : '#6af0ff';
        ctx.setLineDash([3, 2]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(gx - 3.5, gy); ctx.lineTo(gx + 3.5, gy);
        ctx.moveTo(gx, gy - 3.5); ctx.lineTo(gx, gy + 3.5);
        ctx.strokeStyle = hostile ? '#ffe16b' : '#ffffff';
        ctx.lineWidth = 1.0;
        ctx.stroke();
        ctx.restore();
      }
    }

    // M5+V139 卫星扫描范围（青色脉冲虚线圆；支持回放全图与 [V] 分阵营视角）
    for (const sc of w.scans ?? []) {
      const scanPov = obsSide || w.localSide;
      if (!(w.spectating || w.replaying) ? !w.allied(w.localSide, sc.side) : (obsSide && !w.allied(scanPov, sc.side))) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sc.x * s, sc.y * s, sc.r * s, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(90, 232, 255, 0.78)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // 红军战术核爆辐射沾染区（绿色放射性预警圈）
    for (const fl of w.fallouts ?? []) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(fl.x * s, fl.y * s, fl.r * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(88, 255, 106, 0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(96, 255, 118, 0.88)';
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // V239: 小地图超武充能/就绪设施脉冲信标（严守战争迷雾，<=25s 或 READY 投射 ⚡/☢ 雷达告警环）
    const superBeacons = collectMinimapSuperBeacons(w);
    if (superBeacons.length) {
      const now = performance.now() * 0.001;
      ctx.save();
      for (const sb of superBeacons) {
        const sx = sb.x * s, sy = sb.y * s;
        const speed = sb.ready ? 2.4 : 1.1;
        const phase = (now * speed) % 1;
        const maxR = sb.ready ? 12.5 : 8.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.8 + phase * maxR, 0, Math.PI * 2);
        ctx.strokeStyle = sb.color;
        ctx.globalAlpha = (1 - phase) * (sb.ready ? 0.92 : 0.65);
        ctx.lineWidth = sb.ready ? 1.8 : 1.25;
        ctx.stroke();
        if (sb.ready) {
          const phase2 = (phase + 0.5) % 1;
          ctx.beginPath();
          ctx.arc(sx, sy, 3.8 + phase2 * maxR, 0, Math.PI * 2);
          ctx.globalAlpha = (1 - phase2) * 0.72;
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
        // 高对比充能进度圆环 + 中心 ☢/⚡ 标章
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = sb.hostile ? 'rgba(42, 8, 10, 0.92)' : 'rgba(6, 22, 34, 0.92)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (sb.ready ? 1 : Math.max(0.12, sb.chargePct)));
        ctx.strokeStyle = sb.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = sb.ready ? '#ffffff' : sb.color;
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sb.glyph, sx, sy + 0.4);
      }
      ctx.restore();
    }

    // V259: 已探索待占领战略中立地标呼吸提示环（油井金 / 卫星站青 / 野战医院翠绿，一眼识别待抢经济科技点）
    const neutralLms = collectMinimapNeutralLandmarks(w);
    if (neutralLms.length) {
      const pulseL = 0.5 + 0.5 * Math.sin(performance.now() * 0.0042);
      ctx.save();
      ctx.setLineDash([2.5, 2]);
      for (const lm of neutralLms) {
        const lx = lm.x * s, ly = lm.y * s;
        ctx.beginPath();
        ctx.arc(lx, ly, 4.4 + pulseL * 2.1, 0, Math.PI * 2);
        ctx.strokeStyle = lm.color;
        ctx.globalAlpha = 0.42 + pulseL * 0.44;
        ctx.lineWidth = 1.15;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // V252: 战术烟雾掩体 + 实时视野可打捞战地残骸 + 受袭/濒危友方矿车求救菱标（严守战争迷雾）
    const smokeClouds = collectMinimapSmokeClouds(w);
    if (smokeClouds.length) {
      ctx.save();
      for (const sc of smokeClouds) {
        const sx = sc.x * s, sy = sc.y * s;
        const rad = Math.max(4.5, sc.r * s);
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(196, 224, 242, 0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(210, 238, 255, 0.78)';
        ctx.setLineDash([2.5, 2]);
        ctx.lineWidth = 1.15;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    const visWrecks = collectMinimapWrecks(w);
    if (visWrecks.length) {
      ctx.save();
      for (const wk of visWrecks) {
        const wx0 = wk.x * s, wy0 = wk.y * s;
        ctx.save();
        ctx.translate(wx0, wy0);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#ffb838';
        ctx.strokeStyle = '#241406';
        ctx.lineWidth = 0.9;
        ctx.fillRect(-2.1, -2.1, 4.2, 4.2);
        ctx.strokeRect(-2.1, -2.1, 4.2, 4.2);
        ctx.restore();
      }
      ctx.restore();
    }

    const harvSos = collectMinimapHarvesterDistress(w);
    if (harvSos.length) {
      const nowH = performance.now() * 0.001;
      ctx.save();
      for (const hs of harvSos) {
        const hx = hs.x * s, hy = hs.y * s;
        const phase = (nowH * (hs.underAttack ? 2.6 : 1.5)) % 1;
        ctx.beginPath();
        ctx.arc(hx, hy, 3.2 + phase * 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = hs.underAttack ? '#ff4a38' : '#ffb838';
        ctx.globalAlpha = (1 - phase) * 0.92;
        ctx.lineWidth = hs.underAttack ? 1.6 : 1.2;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = hs.underAttack ? '#ff4a38' : '#ffb838';
        ctx.strokeStyle = '#fff3b0';
        ctx.lineWidth = 1.15;
        ctx.fillRect(-2.7, -2.7, 5.4, 5.4);
        ctx.strokeRect(-2.7, -2.7, 5.4, 5.4);
        ctx.restore();
      }
      ctx.restore();
    }

    // M5 中场空投战术补给箱（金钻菱形标识，穿透迷雾全图可见）
    // PR #33 潜伏反装甲地雷小地图精微标点（己方及反隐侦测到的敌方雷场）
    for (const m of w.mines ?? []) {
      if (!isMineVisibleTo(w, m, w.localSide)) continue;
      ctx.fillStyle = w.allied(w.localSide, m.side) ? '#5ef6ff' : '#ff6b52';
      ctx.fillRect(m.x * s - 1.1, m.y * s - 1.1, 2.2, 2.2);
    }

    for (const c of w.crates ?? []) {
      const cx = c.x * s, cy = c.y * s;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd554';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }

    if (w.rift) {
      const r = w.rift;
      ctx.save();
      ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
      for (const [i, p] of r.sites.entries()) {
        const x = p.x * s, y = p.y * s;
        const active = i === r.index, next = i === (r.index + 1) % r.sites.length;
        ctx.beginPath(); ctx.arc(x, y, active ? 10 : 7, 0, Math.PI * 2);
        ctx.strokeStyle = active ? '#ffad52' : next ? '#d1f7ff' : '#687a8d';
        ctx.setLineDash(next ? [3, 2] : []);
        ctx.lineWidth = active ? 2.4 : 1.1; ctx.stroke();
        ctx.fillStyle = '#f4f8ff'; ctx.fillText('ABC'[i], x, y - 11);
      }
      ctx.setLineDash([]);
      if (r.orb) {
        const ox = r.orb.x * s, oy = r.orb.y * s;
        ctx.save(); ctx.translate(ox, oy); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#7df9ff'; ctx.strokeStyle = '#ffd56b'; ctx.lineWidth = 1.6;
        ctx.fillRect(-3.4, -3.4, 6.8, 6.8); ctx.strokeRect(-3.4, -3.4, 6.8, 6.8);
        ctx.restore();
      }
      for (const n of r.novas) {
        if (!w.allied(w.localSide, n.side) && w.fog[w.idx(Math.floor(n.x), Math.floor(n.y))] < 1) continue;
        ctx.beginPath(); ctx.arc(n.x * s, n.y * s, 7, 0, Math.PI * 2);
        ctx.strokeStyle = SIDE_COLORS[w.paint(n.side)];
        ctx.lineWidth = 2; ctx.stroke();
      }
      for (const [side, { unit }] of Object.entries(r.pilots)) {
        if (!visibleToPlayer(w, unit)) continue;
        ctx.save(); ctx.translate(unit.x * s, unit.y * s); ctx.rotate(unit.dir);
        ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, 4); ctx.lineTo(-2, 0); ctx.lineTo(-4, -4); ctx.closePath();
        ctx.lineWidth = 1.3; ctx.strokeStyle = '#fff'; ctx.fillStyle = SIDE_COLORS[w.paint(side)]; ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 受击警报 & 团战 4 向信号 ping（按信号种类显色双环扩散）
    for (const a of w.alerts) {
      if (!(w.spectating || w.replaying) ? !w.allied(w.localSide, a.side) : (obsSide && !w.allied(obsSide, a.side))) continue;
      const k = 1 - a.ttl / a.max;
      const pingColor = a.pingKind && PING_KINDS[a.pingKind]?.color;
      ctx.strokeStyle = pingColor
        ? pingColor
        : a.kind === 'crate'
          ? `rgba(255,212,84,${(1 - k) * 0.95})`
          : `rgba(255,90,80,${(1 - k) * 0.9})`;
      ctx.globalAlpha = pingColor ? Math.max(0.15, 1 - k * 0.85) : 1;
      ctx.lineWidth = pingColor ? 2.0 : 1.5;
      ctx.beginPath();
      ctx.arc(a.x * s, a.y * s, 2 + k * (pingColor ? 12 : 9), 0, 7);
      ctx.stroke();
      if (pingColor) {
        ctx.beginPath();
        ctx.arc(a.x * s, a.y * s, 2 + ((k + 0.45) % 1) * 10, 0, 7);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // PR #43+V79+V125 当前选中单位小地图亮白青环高亮 + 选中产线集结线 + 选中作战编队行军/攻移/护航航线
    const selSet = this.game?.selection;
    if (selSet?.size) {
      ctx.save();
      const orderVecs = collectMinimapOrderVectors(w, selSet, 24);
      if (orderVecs.length) {
        ctx.lineWidth = 1.05;
        ctx.setLineDash([2.5, 2]);
        for (const v of orderVecs) {
          ctx.strokeStyle = v.color;
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.moveTo(v.x0 * s, v.y0 * s);
          ctx.lineTo(v.x1 * s, v.y1 * s);
          ctx.stroke();
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = v.color;
          ctx.beginPath();
          ctx.arc(v.x1 * s, v.y1 * s, 1.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      for (const sid of selSet) {
        const e = w.entities.get(sid);
        if (!e || e.dead || !visibleToPlayer(w, e)) continue;
        const sx = e.x * s, sy = e.y * s;
        if (e.kind === 'building' && e.side === w.localSide && e.rally) {
          const followEnt = e.rally.followId != null ? w.entities.get(e.rally.followId) : null;
          const following = !!(followEnt && !followEnt.dead);
          const rx = (following ? followEnt.x : e.rally.x) * s;
          const ry = (following ? followEnt.y : e.rally.y) * s;
          const col = following ? '#46f0ff' : e.rally.oreRally ? '#ffd659' : e.rally.attackMove ? '#ff6e3a' : '#5ef29e';
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.25;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(rx, ry);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#5eeeff';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(sx, sy, e.kind === 'building' ? 3.2 : 2.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // V174 悬停 HUD 编队/王牌/产线/微操格时，在小地图同步闪烁金色雷达信标环（即使实体在屏外也能瞬间定位）
    const hoverBeacons = collectMinimapHoverBeacons(w, this.game?.hoverHudIds, 16);
    if (hoverBeacons.length) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 130);
      ctx.save();
      for (const b of hoverBeacons) {
        const bx = b.x * s, by = b.y * s;
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.72 + 0.28 * pulse;
        ctx.beginPath();
        ctx.arc(bx, by, (b.isBuilding ? 5.2 : 4.2) + pulse * 2.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fff5b8';
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(bx, by, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // V178 悬停战报条 (#battleTicker) / 态势警报 (#alertStrip) / 超武倒计时 (#swTimers)：在小地图实时投射脉冲十字定位标靶
    const coordBeacon = resolveMinimapCoordBeacon(w, this.game?.hoverCoordBeacon);
    if (coordBeacon) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 115);
      const bx = coordBeacon.x * s, by = coordBeacon.y * s;
      const r = 6.2 + pulse * 3.0;
      ctx.save();
      ctx.strokeStyle = coordBeacon.color;
      ctx.lineWidth = 1.65;
      ctx.globalAlpha = 0.78 + 0.22 * pulse;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.stroke();
      // 四向十字定位刻度
      ctx.beginPath();
      ctx.moveTo(bx - r - 3, by); ctx.lineTo(bx - r + 2, by);
      ctx.moveTo(bx + r - 2, by); ctx.lineTo(bx + r + 3, by);
      ctx.moveTo(bx, by - r - 3); ctx.lineTo(bx, by - r + 2);
      ctx.moveTo(bx, by + r - 2); ctx.lineTo(bx, by + r + 3);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(bx, by, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // PR #43 职业 RTS Alt+1..4 镜头书签小地图编号图钉（直观展示 1–4 书签落点，配合 Alt+1..4 瞬移）
    const bookmarks = this.game?.camBookmarks;
    if (bookmarks) {
      const activePins = ['1', '2', '3', '4'].filter(k => bookmarks[k] && Number.isFinite(bookmarks[k].x) && Number.isFinite(bookmarks[k].y));
      if (activePins.length) {
        ctx.save();
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const k of activePins) {
          const bm = bookmarks[k];
          const bx = Math.max(6, Math.min(this.cv.width - 6, bm.x * s));
          const by = Math.max(6, Math.min(this.cv.height - 6, bm.y * s));
          ctx.fillStyle = 'rgba(7, 20, 34, 0.90)';
          ctx.fillRect(bx - 5.2, by - 5.2, 10.4, 10.4);
          ctx.strokeStyle = '#ffd85e';
          ctx.lineWidth = 1.1;
          ctx.strokeRect(bx - 5.2, by - 5.2, 10.4, 10.4);
          ctx.fillStyle = '#ffe988';
          ctx.fillText(k, bx, by + 0.5);
        }
        ctx.restore();
      }
    }

    // PR #44 瞄准超武 / 指挥官支援技能时，在战术雷达同步映射精确杀伤/覆盖半径与十字准星
    if (!w.observing && this.game?.mouseTile && (this.game.superTargeting || (this.game.powerTarget && POWERS[this.game.powerTarget]))) {
      const mt = this.game.mouseTile;
      const ax = (mt.tx + 0.5) * s, ay = (mt.ty + 0.5) * s;
      const isSup = !!this.game.superTargeting;
      const pdef = !isSup ? POWERS[this.game.powerTarget] : null;
      const rad = Math.max(isSup ? 6 : 4.5, (isSup ? (ECON.super.radius || 7) : (pdef.radius || 4)) * s);
      const col = isSup
        ? (w.sides?.[w.localSide]?.faction === 'enemy' ? '#ff6242' : '#5ef2ff')
        : (pdef.color || '#59e9ff');
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, ay, rad, 0, Math.PI * 2);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = col;
      ctx.fill();
      ctx.globalAlpha = 0.94;
      ctx.strokeStyle = col;
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(ax - 4, ay); ctx.lineTo(ax + 4, ay);
      ctx.moveTo(ax, ay - 4); ctx.lineTo(ax, ay + 4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.0;
      ctx.stroke();
      ctx.restore();
    }

    // V125 镜头跳转定位光环（[Space] / [H] / Alt+1..4 / 双击编队）
    if (this.focusPings?.length) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.focusPings = this.focusPings.filter(p => now - p.t0 < 780);
      if (this.focusPings.length) {
        ctx.save();
        for (const p of this.focusPings) {
          const k = Math.max(0, Math.min(1, (now - p.t0) / 780));
          const px = p.x * s, py = p.y * s;
          ctx.strokeStyle = p.color || '#66f2ff';
          ctx.globalAlpha = (1 - k) * 0.92;
          ctx.lineWidth = 1.8 - k * 0.8;
          ctx.beginPath();
          ctx.arc(px, py, 3 + k * 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, py, 1.5 + k * 7, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 视口范围：屏幕四角反投影到地面，画四边形（支持旋转视角）
    // 真机兜底：渲染器缺失时跳过视口框（小地图地形/实体/警报照常画）
    if (renderer) {
      if (!(renderer.vw > 0 && renderer.vh > 0)) return;
      const pts = [[0, 0], [renderer.vw, 0], [renderer.vw, renderer.vh], [0, renderer.vh]]
        .map(([px, py]) => renderer.screenToTile(px, py));
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x * s, p.y * s) : ctx.moveTo(p.x * s, p.y * s)));
      ctx.closePath();
      ctx.stroke();
    }
  }
}
