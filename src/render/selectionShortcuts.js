// Red Alert L4 Tactical Selection Queries, Control Groups & Camera Focus Shortcuts
// Modular subsystem operating on the InputHost contract.

import { T, UNITS, BUILDINGS, WEAPONS, HERO_SKILLS, UNIT_SKILLS } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { pickGroupVoiceClass } from '../voiceCatalog.js';
import { isEn } from '../i18n.js';
import { RED_ALERT_CAPABILITIES, isHarvester, isCommandHub, isDeployer, isEngineer, isGarrisonBunker, isTransportUnit, isGarrisonClearer } from '../data/entityTraits.js';

export function collectDistinctAlerts(alerts, pred = () => true, mergeDist = 10, maxSpots = 5) {
  const spots = [];
  if (!Array.isArray(alerts)) return spots;
  for (let i = alerts.length - 1; i >= 0 && spots.length < maxSpots; i--) {
    const a = alerts[i];
    if (!a || !pred(a)) continue;
    if (spots.some(s => Math.hypot(s.x - a.x, s.y - a.y) <= mergeDist)) continue;
    spots.push(a);
  }
  return spots;
}

export const DEFENSE_TURRET_TYPES = new Set(RED_ALERT_CAPABILITIES.typesWithRole('defense_turret', 'building'));
export const STRATEGIC_LANDMARK_TYPES = new Set([
  ...RED_ALERT_CAPABILITIES.typesWithRole('capturable_landmark', 'building'),
  ...RED_ALERT_CAPABILITIES.typesWithRole('bridge_hut', 'building'),
]);
export const HERO_FLAGSHIP_TYPES = new Set(RED_ALERT_CAPABILITIES.typesWithRole('hero_ult', 'unit'));
export const APEX_STRIKE_TYPES = new Set(['vanguard', 'volkov', 'titan', 'apoc', 'kirov', 'carrier', 'prism', 'mirage', 'aurora', 'longsword', 'gunship']);

export function selectWoundedCombatUnits(inp, autoRetreat = false, panCamera = true) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const wounded = w.unitsOf(me)
    .filter(u => !u.dead && !isHarvester(u) && !isDeployer(u) && u.hp < u.maxHp * 0.55)
    .sort((a, b) => {
      const va = (UNITS[a.type]?.uniqueHero || (a.level || 0) >= 2) ? 0 : 1;
      const vb = (UNITS[b.type]?.uniqueHero || (b.level || 0) >= 2) ? 0 : 1;
      return va - vb
        || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp))
        || (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0)
        || (a.id - b.id);
    });
  if (!wounded.length) {
    inp.game.ui?.toast?.(isEn() ? 'No critical wounded combat units (<55% HP)' : '全军无重伤作战单位（<55% HP）');
    return [];
  }
  inp.clearTabPool?.();
  inp.game.selection = new Set(wounded.map(u => u.id));
  inp.game.userPlay = true;
  const lead = wounded[0];
  if (panCamera && inp.cam) {
    inp.cam.x = lead.x;
    inp.cam.y = lead.y;
    inp.game.userCam = true;
  }
  inp.game.minimap?.pingFocus?.(lead.x, lead.y, '#5effb8');
  if (autoRetreat) {
    w.issueCommand(me, { type: 'retreatRepair', ids: wounded.map(u => u.id) });
    inp.game.ui?.toast?.(isEn()
      ? `Emergency Retreat-Repair ordered for ${wounded.length} wounded unit${wounded.length > 1 ? 's' : ''}`
      : `已命令全图 ${wounded.length} 支重伤单位立即撤修`);
  }
  inp.sound?.play?.({ type: 'select', heavy: true });
  return wounded;
}

// V253 Alt+I / Shift+Alt+I 采矿车经济应急宏操（Alt+I 全选矿车、连按居中；Shift+Alt+I 精准锁定受袭/残血/空闲矿车并立刻跳转最危急矿车急救经济）
export function selectHarvesters(inp, urgentOnly = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const all = w.unitsOf(me)
    .filter(u => !u.dead && isHarvester(u))
    .sort((a, b) => a.id - b.id);
  if (!all.length) return [];
  const isHit = (h) => (h.flash || 0) > 0 || (Number.isFinite(h.lastHitTick) && (w.tickCount - h.lastHitTick) <= 80);
  const isIdle = (h) => !h.path && (!h.order || h.order.type === 'idle')
    && h.harvest?.state !== 'loading' && h.harvest?.state !== 'toRefinery' && h.harvest?.state !== 'toOre';
  let picked = all;
  let hasUnderFire = false;
  if (urgentOnly) {
    const urgent = all
      .filter(h => isHit(h) || h.hp < h.maxHp * 0.85 || isIdle(h))
      .sort((a, b) => {
        const pa = isHit(a) ? 0 : (a.hp < a.maxHp * 0.85 ? 1 : 2);
        const pb = isHit(b) ? 0 : (b.hp < b.maxHp * 0.85 ? 1 : 2);
        return pa - pb || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)) || (a.id - b.id);
      });
    if (!urgent.length) {
      inp.game.ui?.toast?.(isEn() ? 'All Harvesters safe & actively mining' : '全部采矿车状态安全且正常作业中');
      return [];
    }
    picked = urgent;
    hasUnderFire = isHit(picked[0]);
  }
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(u => u.id));
  inp.game.userPlay = true;
  const lead = picked[0];
  if ((panCamera || urgentOnly) && inp.cam) {
    inp.cam.x = lead.x;
    inp.cam.y = lead.y;
    inp.game.userCam = true;
  }
  if (panCamera || urgentOnly) {
    inp.game.minimap?.pingFocus?.(lead.x, lead.y, hasUnderFire ? '#ff5a48' : '#ffd85e');
  }
  inp.sound?.play?.({ type: 'select', heavy: true });
  return picked;
}

// V249 Alt+V 工程兵军团专选宏操（全选全部己方工程兵，与主力炮火彻底分离；Shift+Alt+V 优先仅选空闲工程兵避免打断占楼/修桥；连按聚焦重心并点亮全队 2.6 格排雷光环）
export function selectEngineers(inp, idleOnly = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const all = w.unitsOf(me)
    .filter(u => !u.dead && !!UNITS[u.type]?.capture)
    .sort((a, b) => a.id - b.id);
  if (!all.length) return [];
  let picked = all;
  if (idleOnly) {
    const idle = all.filter(u => (!u.order || u.order.type === 'idle') && !u.path);
    picked = idle.length ? idle : all;
  }
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(u => u.id));
  inp.game.userPlay = true;
  const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
  const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = cx;
    inp.cam.y = cy;
  }
  inp.game.minimap?.pingFocus?.(cx, cy, '#4effb4');
  inp.sound?.play?.({ type: 'select', heavy: false });
  return picked;
}

// V243 Alt+N 紧急防空升空/集火宏操（全选全部可对空机动战力；Shift+Alt+N 连同在线防空炮塔 SAM/激光塔一并选中以右键齐射集火；连按聚焦来袭敌方空中旗舰或防空重心）
export function selectAntiAirForce(inp, includeTurrets = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const mobileAA = w.unitsOf(me)
    .filter(u => !u.dead && u.weapon && WEAPONS[u.weapon]?.canAir)
    .sort((a, b) => a.id - b.id);
  const lowPwr = !!w.power[me]?.low;
  const turretAA = w.buildingsOf(me)
    .filter(b => !b.dead && b.weapon && WEAPONS[b.weapon]?.canAir && !b.poweredOff && !(b.stun > 0) && (!lowPwr || b.overcharged > 0))
    .sort((a, b) => a.id - b.id);
  const picked = includeTurrets ? [...mobileAA, ...turretAA] : (mobileAA.length ? mobileAA : turretAA);
  if (!picked.length) return [];
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(e => e.id));
  inp.game.userPlay = true;
  // 若场上存在可见敌方空中威胁（优先基洛夫/空天航母 > 炮艇 > 无人机），连按直接切镜锁定敌机并亮红警信标！
  const airRank = (t) => (t === 'kirov' || t === 'carrier' ? 0 : t === 'gunship' ? 1 : 2);
  const airThreats = [];
  for (const e of w.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !UNITS[e.type]?.fly || !w.hostile(me, e.side)) continue;
    if (!visibleToPlayer(w, e)) continue;
    airThreats.push(e);
  }
  airThreats.sort((a, b) => airRank(a.type) - airRank(b.type) || (a.id - b.id));
  const focusX = airThreats.length ? airThreats[0].x : (picked.reduce((s, e) => s + e.x, 0) / picked.length);
  const focusY = airThreats.length ? airThreats[0].y : (picked.reduce((s, e) => s + e.y, 0) / picked.length);
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = focusX;
    inp.cam.y = focusY;
  }
  inp.game.minimap?.pingFocus?.(focusX, focusY, airThreats.length ? '#ff5a52' : '#62f2ff');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return picked;
}

// V241 Alt+K 一键选中全部 T3 高科精锐与英雄打击群（与前排廉价兵分离精控；无 T3 时自动退选 Lv3 王牌；Shift+Alt+K 仅选英雄与决战旗舰，连按聚焦）
export function selectApexStrikeForce(inp, heroesOnly = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const units = w.unitsOf(me).filter(u => !u.dead).sort((a, b) => a.id - b.id);
  let picked;
  if (heroesOnly) {
    picked = units.filter(u => HERO_FLAGSHIP_TYPES.has(u.type));
  } else {
    picked = units.filter(u => APEX_STRIKE_TYPES.has(u.type));
    if (!picked.length) picked = units.filter(u => (u.level || 0) >= 2 && !!u.weapon);
  }
  if (!picked.length) return [];
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(u => u.id));
  inp.game.userPlay = true;
  const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
  const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = cx;
    inp.cam.y = cy;
  }
  inp.game.minimap?.pingFocus?.(cx, cy, '#ffd866');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return picked;
}

// V237 Alt+M 选中载兵气垫登陆艇或驻军战术堡垒（默认优先满载两栖登陆艇，无艇时退选驻军堡垒；Shift+Alt+M 全选两者，连按聚焦重心便于一键按 D 抢滩/撤离）
export function selectLoadedTransportsAndBunkers(inp, includeAll = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const transports = w.unitsOf(me)
    .filter(u => !u.dead && (UNITS[u.type]?.transportCap || 0) > 0 && (u.cargo?.length || 0) > 0)
    .sort((a, b) => a.id - b.id);
  const bunkers = w.buildingsOf(me)
    .filter(b => !b.dead && (BUILDINGS[b.type]?.garrisonCap || 0) > 0 && (b.garrison?.length || 0) > 0)
    .sort((a, b) => a.id - b.id);
  const picked = includeAll ? [...transports, ...bunkers] : (transports.length ? transports : bunkers);
  if (!picked.length) return [];
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(e => e.id));
  inp.game.userPlay = true;
  const cx = picked.reduce((s, e) => s + e.x, 0) / picked.length;
  const cy = picked.reduce((s, e) => s + e.y, 0) / picked.length;
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = cx;
    inp.cam.y = cy;
  }
  inp.game.minimap?.pingFocus?.(cx, cy, '#57e8ff');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return picked;
}

// V233 Alt+L 战略地标巡检宏操（油井/科技卫星站/野战医院/桥梁维修屋/前沿补给站）：优先定位未占领的中立或敌控可见地标，Shift+Alt+L 仅筛选未占领地标
export function cycleStrategicLandmarks(inp, uncapturedOnly = false) {
  const w = inp.world;
  if (!w || w.winner) return null;
  const me = w.localSide;
  const list = [];
  for (const e of w.entities.values()) {
    if (!e || e.dead || e.kind !== 'building' || !STRATEGIC_LANDMARK_TYPES.has(e.type)) continue;
    if (!visibleToPlayer(w, e)) continue;
    if (uncapturedOnly && e.side !== 'neutral' && !w.hostile(me, e.side)) continue;
    list.push(e);
  }
  if (!list.length) return null;
  const rank = (b) => (b.side === 'neutral' ? 0 : w.hostile(me, b.side) ? 1 : 2);
  list.sort((a, b) => rank(a) - rank(b) || (a.id - b.id));
  const curIdx = list.findIndex(b => b.id === inp._lastLandmarkId);
  const target = list[(curIdx + 1) % list.length];
  inp._lastLandmarkId = target.id;
  if (inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = target.x;
    inp.cam.y = target.y;
  }
  const pingColor = target.side === 'neutral' ? '#ffe066' : w.hostile(me, target.side) ? '#ff6b52' : '#58f7b2';
  inp.game.minimap?.pingFocus?.(target.x, target.y, pingColor);
  inp.sound?.play?.({ type: 'select', heavy: false });
  return target;
}

// V229 Alt+T 全选防线炮塔（默认优选在线塔点亮全防线 3D 覆盖圈并支持右键集火；Shift+Alt+T 筛选受损或断电/瘫痪塔）
export function selectDefenseTurrets(inp, issuesOnly = false, panCamera = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return [];
  const me = w.localSide;
  const all = w.buildingsOf(me)
    .filter(b => !b.dead && DEFENSE_TURRET_TYPES.has(b.type))
    .sort((a, b) => a.id - b.id);
  if (!all.length) return [];
  const lowPwr = !!w.power[me]?.low;
  const isOffline = (b) => !!b.poweredOff || (lowPwr && !(b.overcharged > 0)) || (b.stun || 0) > 0;
  const isDamaged = (b) => b.maxHp > 0 && b.hp < b.maxHp - 0.5;
  let picked;
  if (issuesOnly) {
    picked = all.filter(b => isDamaged(b) || isOffline(b));
    if (!picked.length) return [];
  } else {
    const online = all.filter(b => !isOffline(b));
    picked = online.length ? online : all;
  }
  inp.clearTabPool?.();
  inp.game.selection = new Set(picked.map(b => b.id));
  inp.game.userPlay = true;
  const cx = picked.reduce((s, b) => s + b.x, 0) / picked.length;
  const cy = picked.reduce((s, b) => s + b.y, 0) / picked.length;
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = cx;
    inp.cam.y = cy;
  }
  inp.game.minimap?.pingFocus?.(cx, cy, issuesOnly ? '#ffaa3b' : '#5ce8ff');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return picked;
}

// V225+V279 Alt+B 多基地建造厂 / MCV 轮询快切（Shift+Alt+B 全选所有己方建造厂与 MCV 便于统一检查/打包/维护）
export function cycleBaseYards(inp, panCamera = true, selectAll = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return null;
  const me = w.localSide;
  const yards = w.buildingsOf(me).filter(b => !b.dead && isCommandHub(b)).sort((a, b) => a.id - b.id);
  const mcvs = w.unitsOf(me).filter(u => !u.dead && isDeployer(u)).sort((a, b) => a.id - b.id);
  const all = [...yards, ...mcvs];
  if (!all.length) return null;
  inp.clearTabPool?.();
  let target;
  if (selectAll) {
    inp.game.selection = new Set(all.map(x => x.id));
    target = all[0];
    w.messages.push({
      side: me,
      text: isEn()
        ? `🏗 Selected all ${all.length} base hub(s) (${yards.length} Yard · ${mcvs.length} MCV)`
        : `🏗 已全选全部 ${all.length} 座基地核心（${yards.length} 建造厂 · ${mcvs.length} 基地车）`,
      ttl: 85,
    });
  } else {
    const curSingle = inp.game.selection.size === 1 ? [...inp.game.selection][0] : null;
    const curIdx = all.findIndex(x => x.id === curSingle);
    target = all[(curIdx + 1) % all.length];
    inp.game.selection = new Set([target.id]);
  }
  inp.game.userPlay = true;
  if (typeof document !== 'undefined') {
    document.querySelector('.tab[data-tab="buildings"]')?.click();
  }
  if (panCamera && inp.cam) {
    inp.game.userCam = true;
    inp.cam.x = target.x;
    inp.cam.y = target.y;
  }
  inp.game.minimap?.pingFocus?.(target.x, target.y, '#66f2ff');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return selectAll ? all : target;
}

// V221 Alt+C 按伤势严重度轮询受损建筑并跳转镜头（Shift+Alt+C 或对已选建筑再按立即开启自修）
export function cycleDamagedBuilding(inp, autoRepair = false) {
  const w = inp.world;
  if (!w || w.observing || w.replaying || w.winner) return null;
  const damaged = w.buildingsOf(w.localSide)
    .filter(b => !b.dead && b.maxHp > 0 && b.hp < b.maxHp - 0.5 && !isGarrisonBunker(b))
    .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp) || (a.id - b.id));
  if (!damaged.length) return null;
  const curSingle = inp.game.selection.size === 1 ? [...inp.game.selection][0] : null;
  const curIdx = damaged.findIndex(b => b.id === curSingle);
  let target;
  if (curIdx >= 0 && !damaged[curIdx].repairSelf && (autoRepair || damaged.length === 1)) {
    target = damaged[curIdx];
    w.issueCommand(w.localSide, { type: 'repairBuilding', id: target.id });
  } else {
    target = damaged[(curIdx + 1) % damaged.length];
    inp.clearTabPool?.();
    inp.game.selection = new Set([target.id]);
    if (autoRepair && !target.repairSelf) {
      w.issueCommand(w.localSide, { type: 'repairBuilding', id: target.id });
    }
  }
  inp.game.userPlay = true;
  inp.game.userCam = true;
  if (inp.cam) { inp.cam.x = target.x; inp.cam.y = target.y; }
  inp.game.minimap?.pingFocus?.(target.x, target.y, '#ffaa3b');
  inp.sound?.play?.({ type: 'select', heavy: true });
  return target;
}

// V217 一键剥离伤兵撤修（优先剥离当前选区残血单位并保留健康主力；若当前选区无伤兵则召回全图残血部队）
export function peelWoundedRetreat(inp, ratio = 0.55) {
  if (!inp.world || inp.world.observing || inp.world.replaying || inp.world.winner) return 0;
  const selUnits = inp.selectedUnits();
  let wounded = selUnits.filter(u => u.maxHp > 0 && u.hp <= u.maxHp * ratio);
  const fromSelection = wounded.length > 0;
  if (!fromSelection) {
    wounded = inp.world.unitsOf(inp.world.localSide)
      .filter(u => !u.dead && u.maxHp > 0 && u.hp <= u.maxHp * ratio);
  }
  if (!wounded.length) return 0;
  const ids = wounded.map(u => u.id);
  inp.game.userPlay = true;
  inp.world.issueCommand(inp.world.localSide, { type: 'retreatRepair', ids });
  if (fromSelection && selUnits.length > ids.length) {
    for (const id of ids) inp.game.selection.delete(id);
  }
  inp.sound?.play?.({ type: 'select' });
  inp.updateCursorState?.();
  return ids.length;
}


export function bindControlGroup(inp, digit, { append = false, steal = false } = {}) {
  const w = inp.world, me = w.localSide;
  const uIds = inp.selectedUnits().map(u => u.id);
  const bIds = uIds.length ? [] : inp.selectedBuildings().map(b => b.id);
  const pickIds = uIds.length ? uIds : bIds;
  if (!pickIds.length) {
    if (!append) delete inp.groups[digit];
    return false;
  }
  if (steal) {
    const stolen = new Set(pickIds);
    for (const k of Object.keys(inp.groups)) {
      if (k === digit || !inp.groups[k]?.length) continue;
      const left = inp.groups[k].filter(id => !stolen.has(id));
      if (left.length) inp.groups[k] = left;
      else delete inp.groups[k];
    }
  }
  if (append) {
    const prev = (inp.groups[digit] || []).filter(id => {
      const e = w.entities.get(id);
      return e && !e.dead && e.side === me;
    });
    const merged = [...new Set([...prev, ...pickIds])];
    inp.groups[digit] = merged;
    inp.game.selection = new Set(merged);
  } else {
    inp.groups[digit] = [...pickIds];
  }
  inp.sound?.play?.({ type: 'select', heavy: bIds.length > 0 });
  if (steal) {
    w.messages.push({ side: me, text: `✦ 已夺取编入第 ${digit} 编队（已从原编队剥离）`, ttl: 95 });
  }
  return true;
}

// V74 BAR 风格增援自动归队：当产线集结点跟随某编队内前线单位时，新出厂增援自动并入对应数字编队
export function autoAssignReinforcement(inp, unitId, followId) {
  if (unitId == null || followId == null) return false;
  const u = inp.world?.entities.get(unitId);
  if (!u || u.dead || u.side !== inp.world.localSide) return false;
  let joined = false;
  for (const k of Object.keys(inp.groups)) {
    const arr = inp.groups[k];
    if (!arr?.length || !arr.includes(followId) || arr.includes(unitId)) continue;
    arr.push(unitId);
    joined = true;
  }
  return joined;
}

export function selectControlGroup(inp, k, forceFocus = false) {
  const w = inp.world, me = w.localSide;
  if (!inp.groups[k]?.length) return false;
  inp.groups[k] = inp.groups[k].filter(id => {
    const e = w.entities.get(id);
    return e && !e.dead && e.side === me;
  });
  if (!inp.groups[k].length) { delete inp.groups[k]; return false; }
  inp.clearTabPool();
  inp.game.selection = new Set(inp.groups[k]);
  const entities = inp.groups[k].map(id => w.entities.get(id)).filter(Boolean);
  const grpUnits = entities.filter(e => e.kind === 'unit');
  const grpBlds = entities.filter(e => e.kind === 'building');
  inp.sound?.play?.({
    type: 'select',
    heavy: grpBlds.length > 0 || grpUnits.some(u => !w.unitDef(u)?.inf),
    unitClass: grpUnits.length ? pickGroupVoiceClass(grpUnits, u => w.unitDef(u)) : undefined,
  });
  // 纯建筑生产热键：自动切到对应建造页签（4=兵营→步兵，5=车厂→载具，6=基地→建筑，7=雷达→科技）
  if (!grpUnits.length && grpBlds.length && typeof document !== 'undefined') {
    const leadType = grpBlds[0].type;
    const tab = leadType === 'barracks' ? 'infantry'
      : leadType === 'factory' ? 'vehicles'
      : leadType === 'radar' ? 'tech'
      : leadType === 'yard' ? 'buildings' : null;
    if (tab) document.querySelector(`.tab[data-tab="${tab}"]`)?.click();
  }
  const now2 = performance.now();
  if (forceFocus || (inp.lastGroup === k && now2 - inp.lastGroupT < 350)) {
    const sel2 = [...inp.game.selection].map(id => w.entities.get(id)).filter(Boolean);
    if (sel2.length) {
      inp.cam.x = sel2.reduce((s, u) => s + u.x, 0) / sel2.length;
      inp.cam.y = sel2.reduce((s, u) => s + u.y, 0) / sel2.length;
      inp.game.userCam = true;
      inp.game.minimap?.pingFocus?.(inp.cam.x, inp.cam.y, '#66f2ff');
    }
  }
  inp.lastGroup = k;
  inp.lastGroupT = now2;
  inp.updateCursorState();
  return true;
}


export function selectArmyUnits(inp, { idleOnly = false, airOnly = false, siegeOnly = false, artilleryOnly = false } = {}) {
  const w = inp.world, me = w.localSide;
  const SPECIALIST_TYPES = new Set(['mlrs', 'longsword', 'sniper', 'mirage', 'engineer']);
  const ARTILLERY_TYPES = new Set(['mlrs', 'longsword']);
  const picked = w.unitsOf(me).filter(u => {
    if (artilleryOnly) return ARTILLERY_TYPES.has(u.type);
    if (siegeOnly) return SPECIALIST_TYPES.has(u.type);
    if (!u.weapon) return false;
    if (airOnly && !UNITS[u.type]?.fly) return false;
    if (!idleOnly) return true;
    return (!u.order || u.order.type === 'idle') && !(u.oq?.length);
  });
  if (!picked.length) {
    if (artilleryOnly) {
      w.messages.push({ side: me, text: isEn() ? 'ℹ No siege artillery (MLRS / Longsword) deployed' : 'ℹ 当前暂无远程架设火炮（雷霆/长剑）', ttl: 75 });
    } else if (siegeOnly) {
      w.messages.push({ side: me, text: isEn() ? 'ℹ No siege artillery or specialists deployed' : 'ℹ 当前暂无远程火炮或特种部队', ttl: 75 });
    } else if (airOnly) {
      w.messages.push({ side: me, text: isEn() ? (idleOnly ? 'ℹ No idle air wing units standing by' : 'ℹ No air wing units deployed') : (idleOnly ? 'ℹ 当前无空闲待命空天机群' : 'ℹ 当前暂无空天作战单位'), ttl: 75 });
    } else if (idleOnly) {
      w.messages.push({ side: me, text: isEn() ? 'ℹ No idle combat units standing by' : 'ℹ 当前无空闲作战部队待命', ttl: 75 });
    }
    return false;
  }
  inp.clearTabPool();
  inp.game.selection = new Set(picked.map(u => u.id));
  inp.game.userPlay = true;
  inp.sound?.play?.({
    type: 'select',
    heavy: picked.some(u => !w.unitDef(u)?.inf),
    unitClass: pickGroupVoiceClass(picked, u => w.unitDef(u)),
  });
  const now = performance.now();
  const key = artilleryOnly ? 'artillery' : (siegeOnly ? 'siege' : (airOnly ? (idleOnly ? 'airIdle' : 'air') : (idleOnly ? 'idle' : 'all')));
  if (inp._lastArmyKey === key && now - (inp._lastArmyKeyT || 0) < 420) {
    const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
    const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
    inp.cam.x = cx; inp.cam.y = cy;
    inp.game.userCam = true;
    inp.game.minimap?.pingFocus?.(cx, cy, (siegeOnly || artilleryOnly) ? '#ffd858' : airOnly ? '#70f4ff' : '#66f2ff');
  } else if (isEn()) {
    w.messages.push({
      side: me,
      text: artilleryOnly
        ? `🎯 Selected ${picked.length} siege artillery unit(s) — press [D] to Siege`
        : siegeOnly
          ? `🎯 Selected ${picked.length} siege/specialist unit(s) (double-press to focus)`
          : airOnly
            ? `✈ Selected ${picked.length} ${idleOnly ? 'idle ' : ''}air wing unit(s) (double-press to focus)`
            : idleOnly
              ? `⚔ Selected ${picked.length} idle combat unit(s)`
              : `⚔ Selected all ${picked.length} combat units (double-press to focus)`,
      ttl: 85,
    });
  } else {
    w.messages.push({
      side: me,
      text: artilleryOnly
        ? `🎯 已专选 ${picked.length} 辆远程架设火炮 — 按 [D] 一键架设`
        : siegeOnly
          ? `🎯 已全选 ${picked.length} 支火炮与特种单位（再按聚焦定位）`
          : airOnly
            ? `✈ 已全选 ${picked.length} 架${idleOnly ? '空闲' : ''}空天作战机群（再按聚焦机群）`
            : idleOnly
              ? `⚔ 已全选 ${picked.length} 支空闲待命作战单位`
              : `⚔ 已全选全部 ${picked.length} 支作战单位（再按聚焦主力）`,
      ttl: 85,
    });
  }
  inp._lastArmyKey = key;
  inp._lastArmyKeyT = now;
  inp.updateCursorState();
  return true;
}

// PR #33 职业 RTS Tab 混编兵种循环切换（按战术优先级：英雄 > 旗舰 > 架设火炮 > 工程/特种 > 主战装甲 > 步兵；循环末尾自动还原整编！）
export function cycleSubgroup(inp, dir = 1) {
  const w = inp.world;
  const me = w.localSide;
  const cur = inp.selectedUnits();
  if (!cur.length) return false;
  const livePool = (inp._tabPool || [])
    .map(id => w.entities.get(id))
    .filter(u => u && !u.dead && u.kind === 'unit' && u.side === me);
  const poolIds = new Set(livePool.map(u => u.id));
  const curInPool = livePool.length > 0 && cur.every(u => poolIds.has(u.id));
  const pool = curInPool ? livePool : cur;
  const priority = u => {
    if (UNITS[u.type]?.uniqueHero) return 0;
    if (HERO_SKILLS[u.type]) return 1;
    if (UNIT_SKILLS.siege.units.includes(u.type)) return 2;
    if (isEngineer(u) || isTransportUnit(u) || isGarrisonClearer(u)) return 3;
    if (!UNITS[u.type]?.inf) return 4;
    return 5;
  };
  const types = [...new Set(pool.map(u => u.type))]
    .sort((a, b) => priority({ type: a }) - priority({ type: b }) || a.localeCompare(b));
  if (types.length < 2) return false;
  if (!curInPool) {
    inp._tabPool = pool.map(u => u.id);
    inp._tabTypeIdx = -1;
  }
  const curIdx = inp._tabTypeIdx ?? -1;
  let nextIdx;
  if (dir < 0) {
    // V199: Shift+Tab 从完整混编 (-1) 反向回绕至末位子群 (types.length - 1)，步过 0 才回到完整混编
    nextIdx = curIdx === -1 ? (types.length - 1) : (curIdx - 1);
  } else {
    nextIdx = curIdx + 1;
    if (nextIdx >= types.length) nextIdx = -1;
  }
  if (nextIdx < 0 || nextIdx >= types.length) {
    // 回到完整混编部队
    inp._tabTypeIdx = -1;
    inp.game.selection = new Set(pool.map(u => u.id));
  } else {
    inp._tabTypeIdx = nextIdx;
    const pickedType = types[nextIdx];
    inp.game.selection = new Set(pool.filter(u => u.type === pickedType).map(u => u.id));
  }
  const selNow = inp.selectedUnits();
  if (selNow.length) {
    inp.sound.play({
      type: 'select',
      heavy: selNow.some(u => !w.unitDef(u)?.inf),
      unitClass: pickGroupVoiceClass(selNow, u => w.unitDef(u)),
    });
  }
  inp.updateCursorState();
  return true;
}

// V99 职业微操宏快捷键 [,] / [Alt+F]：不打断前线视野轮询空闲产线并切至对应建造页（连按两次或 Shift+, 跳镜定位）
export function cycleIdleProducer(inp, panCamera = false) {
  const w = inp.world;
  if (!w || w.winner || w.observing || w.replaying) return null;
  const me = w.localSide;
  const PRIO = { factory: 0, barracks: 1, yard: 2, radar: 3 };
  const TAB_OF = { factory: 'vehicles', barracks: 'infantry', yard: 'buildings', radar: 'tech' };
  const idle = w.buildingsOf(me)
    .filter(b => !b.dead && !b.poweredOff && Object.hasOwn(PRIO, b.type) && !(b.queue?.length > 0) && !(isCommandHub(b) && w.sides[me]?.placing))
    .sort((a, b) => PRIO[a.type] - PRIO[b.type] || a.id - b.id);
  if (!idle.length) {
    w.messages.push({
      side: me,
      text: isEn() ? '✓ All production facilities active — macro on point!' : '✓ 全部产线满负荷运转中！',
      ttl: 90,
    });
    return null;
  }
  inp._idleProdIdx = ((inp._idleProdIdx ?? -1) + 1) % idle.length;
  const pick = idle[inp._idleProdIdx];
  inp.clearTabPool();
  inp.game.selection = new Set([pick.id]);
  const tab = TAB_OF[pick.type];
  if (tab && typeof document !== 'undefined') {
    document.querySelector(`.tab[data-tab="${tab}"]`)?.click();
  }
  if (panCamera) {
    inp.cam.x = pick.x;
    inp.cam.y = pick.y;
    inp.game.userCam = true;
  }
  inp.sound?.play?.({ type: 'select', heavy: true });
  inp.updateCursorState();
  return pick;
}

// 光标状态：攻击移动/巡逻/指向敌人时用红色攻击光标；超武/技能瞄准用十字光标
