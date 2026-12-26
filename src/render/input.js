// 输入：框选、命令下发、相机控制（平移/旋转/缩放）、快捷键、编队

import { T, UNITS, BUILDINGS, WEAPONS, RIFT, POWERS, HERO_SKILLS, UNIT_SKILLS, TICK_RATE } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { bridgeAt } from '../sim/terrainOps.js';
import { computeFormationSlots } from '../sim/formation.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { isHijackableChassis, canHijackTarget } from '../sim/tricks.js';
import { classifyUnitVoice, pickGroupVoiceClass } from '../voiceCatalog.js';
import { DEFAULT_KEYBINDS, resolveKeyAction } from '../keybinds.js';
import { resolveSmartIntent } from './tacticalUx.js';
import { isEn } from '../i18n.js';

// V121: 空间聚类去重警报热点（最新优先，合并 10 格内同一战区重复告警，最多保留 5 个独立热点供空格快速巡检）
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

export const DEFENSE_TURRET_TYPES = new Set(['laser', 'prism_tower', 'tesla', 'railgun', 'sam']);
export const STRATEGIC_LANDMARK_TYPES = new Set(['derrick', 'uplink', 'hospital', 'bridge_hut', 'outpost']);
export const HERO_FLAGSHIP_TYPES = new Set(['vanguard', 'volkov', 'titan', 'apoc', 'kirov', 'carrier']);
export const APEX_STRIKE_TYPES = new Set(['vanguard', 'volkov', 'titan', 'apoc', 'kirov', 'carrier', 'prism', 'mirage', 'aurora', 'longsword', 'gunship']);

export class Input {
  constructor(game, canvas, world, camera, sound, renderer) {
    this.game = game;
    this.cv = canvas;
    this.world = world;
    this.cam = camera;      // {x, y, dist, yaw}
    this.sound = sound;
    this.renderer = renderer;
    this.keys = new Set();
    this.attackMove = false;
    this.reverseMode = false;
    this.forceFireMode = false;
    this.groups = {};
    this.camBookmarks = {};
    if (game) game.camBookmarks = this.camBookmarks;
    this.dragStart = null;
    this.rightDrag = null;
    this.pingDrag = null;
    this.mouse = game.blinkPointer = { x: 0, y: 0, inside: false };
    this.selboxEl = document.getElementById('selbox');
    this.pingWheelEl = document.getElementById('pingWheel');
    this.smartIntentEl = document.getElementById('smartIntent');

    canvas.addEventListener('contextmenu', this._ctxMenu = e => e.preventDefault());
    // 中键拖拽平移视角（经典 RTS 右键拖屏的替代，右键已用于命令）
    canvas.addEventListener('mousedown', this._onMd = e => {
      if (e.button === 1) {
        if (!this.renderer) return;
        e.preventDefault();
        this.panDrag = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y };
        this.game.userCam = true;
        return;
      }
      this.onDown(e);
    });
    window.addEventListener('mousemove', this._onPanMove = e => {
      if (this.panDrag) {
        const dx = (e.clientX - this.panDrag.x) / Math.max(1, this.renderer.vw) * this.cam.dist * 1.1;
        const dy = (e.clientY - this.panDrag.y) / Math.max(1, this.renderer.vw) * this.cam.dist * 1.1;
        const fx = -Math.sin(this.cam.yaw), fy = -Math.cos(this.cam.yaw);
        const rx = -fy, ry = fx;
        this.clampCam(this.panDrag.cx - (rx * dx + fx * dy), this.panDrag.cy - (ry * dx + fy * dy));
        this.renderer?.snapCamera?.();
      }
    });
    window.addEventListener('mouseup', this._onPanUp = e => { if (e.button === 1) this.panDrag = null; });
    // 拖拽跟踪挂 window：拖出画布也能继续/完成框选
    window.addEventListener('mousemove', this._onMove = e => this.onMove(e));
    window.addEventListener('mouseup', this._onUp = e => this.onUp(e));
    canvas.addEventListener('mouseleave', this._onMl = () => {
      this.mouse.inside = false;
      this.game.hoverId = null;
      this.game.smartIntent = null;
      if (this.smartIntentEl) this.smartIntentEl.hidden = true;
      if (!this.dragStart) this.game.mouseTile = null;
    });
    canvas.addEventListener('wheel', this._onWh = e => this.onWheel(e), { passive: false });
    // —— 触控最小可用链路：点选=左键 / 拖拽=框选 / 长按=右键命令 / 双指=缩放+拖屏 ——
    canvas.addEventListener('touchstart', this._onTs = e => this.onTouchStart(e), { passive: false });
    canvas.addEventListener('touchmove', this._onTm = e => this.onTouchMove(e), { passive: false });
    canvas.addEventListener('touchend', this._onTe = e => this.onTouchEnd(e), { passive: false });
    canvas.addEventListener('touchcancel', this._onTc = e => this.onTouchEnd(e), { passive: false });
    window.addEventListener('keydown', this._onKeyDn = e => this.onKey(e, true));
    window.addEventListener('keyup', this._onKeyUp = e => this.onKey(e, false));
    // V199: 切屏/菜单失焦时清空按键与拖拽状态，防止 Alt+E / 方向键卡死镜头旋转平移
    window.addEventListener('blur', this._onBlur = () => {
      this.keys.clear();
      this.panDrag = null;
      this.rightDrag = null;
    });
  }

  // 开局重开：移除全部监听（否则旧 Input 幽灵命令作用于旧世界）
  destroy() {
    this.cv.removeEventListener('contextmenu', this._ctxMenu);
    this.cv.removeEventListener('mousedown', this._onMd);
    this.cv.removeEventListener('mouseleave', this._onMl);
    this.cv.removeEventListener('wheel', this._onWh);
    this.cv.removeEventListener('touchstart', this._onTs);
    this.cv.removeEventListener('touchmove', this._onTm);
    this.cv.removeEventListener('touchend', this._onTe);
    this.cv.removeEventListener('touchcancel', this._onTc);
    if (this.longTimer) { clearTimeout(this.longTimer); this.longTimer = null; }
    window.removeEventListener('mousemove', this._onPanMove);
    window.removeEventListener('mouseup', this._onPanUp);
    window.removeEventListener('mousemove', this._onMove);
    window.removeEventListener('mouseup', this._onUp);
    window.removeEventListener('keydown', this._onKeyDn);
    window.removeEventListener('keyup', this._onKeyUp);
    if (this._onBlur) window.removeEventListener('blur', this._onBlur);
    this.rightDrag = null;
    this.pingDrag = null;
    this.game.formationDrag = null;
    if (this.pingWheelEl) this.pingWheelEl.hidden = true;
    if (this.smartIntentEl) this.smartIntentEl.hidden = true;
  }

  // 相机边界软限制：配合 38 格地形外裙，角落基地可自然居中而绝不露出黑边虚空
  clampCam(x, y) {
    const mx = Math.min(2, this.world.w * 0.1), my = Math.min(2, this.world.h * 0.1);
    this.cam.x = Math.min(this.world.w - mx, Math.max(mx, x));
    this.cam.y = Math.min(this.world.h - my, Math.max(my, y));
  }

  // 画布内坐标（钳制到画布范围）
  canvasPos(e) {
    const rect = this.cv.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    return {
      px, py,
      inside: px >= 0 && py >= 0 && px <= rect.width && py <= rect.height,
      cx: Math.max(0, Math.min(rect.width, px)),
      cy: Math.max(0, Math.min(rect.height, py)),
    };
  }

  s2t(px, py) {
    // 真机兜底：渲染器缺失时返回零点（输入层不崩；有 GL 时正常反投影）
    if (!this.renderer) return { x: 0, y: 0 };
    return this.renderer.screenToTile(px, py);
  }

  // V221 小地图 Alt+右键快捷攻移（无需先按 A 切换光标，直接向目标点发攻移指令并滤除矿车）
  minimapQuickAttackMove(wx, wy, queued = false, matchSpeed = false) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return false;
    const combatUnits = this.selectedUnits().filter(u => u.type !== 'harvester');
    if (!combatUnits.length) return false;
    const ids = combatUnits.map(u => u.id);
    w.issueCommand(w.localSide, { type: 'attackmove', ids, x: wx, y: wy, queued: !!queued, matchSpeed: !!matchSpeed });
    this.game.markers?.push?.({ x: wx, y: wy, type: 'attack', ttl: 30, max: 30 });
    this.sound?.play?.({ type: 'order' });
    return true;
  }

  // V257 Alt+J / Shift+Alt+J 全图重伤作战单位急救宏操（跨战线秒选全图 <55% HP 伤兵，优先王牌/英雄与最低血线锁镜；Shift+Alt+J 一键全军伤兵倒车撤修）
  selectWoundedCombatUnits(autoRetreat = false, panCamera = true) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return [];
    const me = w.localSide;
    const wounded = w.unitsOf(me)
      .filter(u => !u.dead && u.type !== 'harvester' && u.type !== 'mcv' && u.hp < u.maxHp * 0.55)
      .sort((a, b) => {
        const va = (UNITS[a.type]?.uniqueHero || (a.level || 0) >= 2) ? 0 : 1;
        const vb = (UNITS[b.type]?.uniqueHero || (b.level || 0) >= 2) ? 0 : 1;
        return va - vb
          || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp))
          || (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0)
          || (a.id - b.id);
      });
    if (!wounded.length) {
      this.game.ui?.toast?.(isEn() ? 'No critical wounded combat units (<55% HP)' : '全军无重伤作战单位（<55% HP）');
      return [];
    }
    this.clearTabPool?.();
    this.game.selection = new Set(wounded.map(u => u.id));
    this.game.userPlay = true;
    const lead = wounded[0];
    if (panCamera && this.cam) {
      this.cam.x = lead.x;
      this.cam.y = lead.y;
      this.game.userCam = true;
    }
    this.game.minimap?.pingFocus?.(lead.x, lead.y, '#5effb8');
    if (autoRetreat) {
      w.issueCommand(me, { type: 'retreatRepair', ids: wounded.map(u => u.id) });
      this.game.ui?.toast?.(isEn()
        ? `Emergency Retreat-Repair ordered for ${wounded.length} wounded unit${wounded.length > 1 ? 's' : ''}`
        : `已命令全图 ${wounded.length} 支重伤单位立即撤修`);
    }
    this.sound?.play?.({ type: 'select', heavy: true });
    return wounded;
  }

  // V253 Alt+I / Shift+Alt+I 采矿车经济应急宏操（Alt+I 全选矿车、连按居中；Shift+Alt+I 精准锁定受袭/残血/空闲矿车并立刻跳转最危急矿车急救经济）
  selectHarvesters(urgentOnly = false, panCamera = false) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return [];
    const me = w.localSide;
    const all = w.unitsOf(me)
      .filter(u => !u.dead && u.type === 'harvester')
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
        this.game.ui?.toast?.(isEn() ? 'All Harvesters safe & actively mining' : '全部采矿车状态安全且正常作业中');
        return [];
      }
      picked = urgent;
      hasUnderFire = isHit(picked[0]);
    }
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(u => u.id));
    this.game.userPlay = true;
    const lead = picked[0];
    if ((panCamera || urgentOnly) && this.cam) {
      this.cam.x = lead.x;
      this.cam.y = lead.y;
      this.game.userCam = true;
    }
    if (panCamera || urgentOnly) {
      this.game.minimap?.pingFocus?.(lead.x, lead.y, hasUnderFire ? '#ff5a48' : '#ffd85e');
    }
    this.sound?.play?.({ type: 'select', heavy: true });
    return picked;
  }

  // V249 Alt+V 工程兵军团专选宏操（全选全部己方工程兵，与主力炮火彻底分离；Shift+Alt+V 优先仅选空闲工程兵避免打断占楼/修桥；连按聚焦重心并点亮全队 2.6 格排雷光环）
  selectEngineers(idleOnly = false, panCamera = false) {
    const w = this.world;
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
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(u => u.id));
    this.game.userPlay = true;
    const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
    const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = cx;
      this.cam.y = cy;
    }
    this.game.minimap?.pingFocus?.(cx, cy, '#4effb4');
    this.sound?.play?.({ type: 'select', heavy: false });
    return picked;
  }

  // V243 Alt+N 紧急防空升空/集火宏操（全选全部可对空机动战力；Shift+Alt+N 连同在线防空炮塔 SAM/激光塔一并选中以右键齐射集火；连按聚焦来袭敌方空中旗舰或防空重心）
  selectAntiAirForce(includeTurrets = false, panCamera = false) {
    const w = this.world;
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
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(e => e.id));
    this.game.userPlay = true;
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
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = focusX;
      this.cam.y = focusY;
    }
    this.game.minimap?.pingFocus?.(focusX, focusY, airThreats.length ? '#ff5a52' : '#62f2ff');
    this.sound?.play?.({ type: 'select', heavy: true });
    return picked;
  }

  // V241 Alt+K 一键选中全部 T3 高科精锐与英雄打击群（与前排廉价兵分离精控；无 T3 时自动退选 Lv3 王牌；Shift+Alt+K 仅选英雄与决战旗舰，连按聚焦）
  selectApexStrikeForce(heroesOnly = false, panCamera = false) {
    const w = this.world;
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
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(u => u.id));
    this.game.userPlay = true;
    const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
    const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = cx;
      this.cam.y = cy;
    }
    this.game.minimap?.pingFocus?.(cx, cy, '#ffd866');
    this.sound?.play?.({ type: 'select', heavy: true });
    return picked;
  }

  // V237 Alt+M 选中载兵气垫登陆艇或驻军战术堡垒（默认优先满载两栖登陆艇，无艇时退选驻军堡垒；Shift+Alt+M 全选两者，连按聚焦重心便于一键按 D 抢滩/撤离）
  selectLoadedTransportsAndBunkers(includeAll = false, panCamera = false) {
    const w = this.world;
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
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(e => e.id));
    this.game.userPlay = true;
    const cx = picked.reduce((s, e) => s + e.x, 0) / picked.length;
    const cy = picked.reduce((s, e) => s + e.y, 0) / picked.length;
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = cx;
      this.cam.y = cy;
    }
    this.game.minimap?.pingFocus?.(cx, cy, '#57e8ff');
    this.sound?.play?.({ type: 'select', heavy: true });
    return picked;
  }

  // V233 Alt+L 战略地标巡检宏操（油井/科技卫星站/野战医院/桥梁维修屋/前沿补给站）：优先定位未占领的中立或敌控可见地标，Shift+Alt+L 仅筛选未占领地标
  cycleStrategicLandmarks(uncapturedOnly = false) {
    const w = this.world;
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
    const curIdx = list.findIndex(b => b.id === this._lastLandmarkId);
    const target = list[(curIdx + 1) % list.length];
    this._lastLandmarkId = target.id;
    if (this.cam) {
      this.game.userCam = true;
      this.cam.x = target.x;
      this.cam.y = target.y;
    }
    const pingColor = target.side === 'neutral' ? '#ffe066' : w.hostile(me, target.side) ? '#ff6b52' : '#58f7b2';
    this.game.minimap?.pingFocus?.(target.x, target.y, pingColor);
    this.sound?.play?.({ type: 'select', heavy: false });
    return target;
  }

  // V229 Alt+T 全选防线炮塔（默认优选在线塔点亮全防线 3D 覆盖圈并支持右键集火；Shift+Alt+T 筛选受损或断电/瘫痪塔）
  selectDefenseTurrets(issuesOnly = false, panCamera = false) {
    const w = this.world;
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
    this.clearTabPool?.();
    this.game.selection = new Set(picked.map(b => b.id));
    this.game.userPlay = true;
    const cx = picked.reduce((s, b) => s + b.x, 0) / picked.length;
    const cy = picked.reduce((s, b) => s + b.y, 0) / picked.length;
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = cx;
      this.cam.y = cy;
    }
    this.game.minimap?.pingFocus?.(cx, cy, issuesOnly ? '#ffaa3b' : '#5ce8ff');
    this.sound?.play?.({ type: 'select', heavy: true });
    return picked;
  }

  // V225+V279 Alt+B 多基地建造厂 / MCV 轮询快切（Shift+Alt+B 全选所有己方建造厂与 MCV 便于统一检查/打包/维护）
  cycleBaseYards(panCamera = true, selectAll = false) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return null;
    const me = w.localSide;
    const yards = w.buildingsOf(me).filter(b => !b.dead && b.type === 'yard').sort((a, b) => a.id - b.id);
    const mcvs = w.unitsOf(me).filter(u => !u.dead && u.type === 'mcv').sort((a, b) => a.id - b.id);
    const all = [...yards, ...mcvs];
    if (!all.length) return null;
    this.clearTabPool?.();
    let target;
    if (selectAll) {
      this.game.selection = new Set(all.map(x => x.id));
      target = all[0];
      w.messages.push({
        side: me,
        text: isEn()
          ? `🏗 Selected all ${all.length} base hub(s) (${yards.length} Yard · ${mcvs.length} MCV)`
          : `🏗 已全选全部 ${all.length} 座基地核心（${yards.length} 建造厂 · ${mcvs.length} 基地车）`,
        ttl: 85,
      });
    } else {
      const curSingle = this.game.selection.size === 1 ? [...this.game.selection][0] : null;
      const curIdx = all.findIndex(x => x.id === curSingle);
      target = all[(curIdx + 1) % all.length];
      this.game.selection = new Set([target.id]);
    }
    this.game.userPlay = true;
    if (typeof document !== 'undefined') {
      document.querySelector('.tab[data-tab="buildings"]')?.click();
    }
    if (panCamera && this.cam) {
      this.game.userCam = true;
      this.cam.x = target.x;
      this.cam.y = target.y;
    }
    this.game.minimap?.pingFocus?.(target.x, target.y, '#66f2ff');
    this.sound?.play?.({ type: 'select', heavy: true });
    return selectAll ? all : target;
  }

  // V221 Alt+C 按伤势严重度轮询受损建筑并跳转镜头（Shift+Alt+C 或对已选建筑再按立即开启自修）
  cycleDamagedBuilding(autoRepair = false) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return null;
    const damaged = w.buildingsOf(w.localSide)
      .filter(b => !b.dead && b.maxHp > 0 && b.hp < b.maxHp - 0.5 && b.type !== 'bunker_civ')
      .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp) || (a.id - b.id));
    if (!damaged.length) return null;
    const curSingle = this.game.selection.size === 1 ? [...this.game.selection][0] : null;
    const curIdx = damaged.findIndex(b => b.id === curSingle);
    let target;
    if (curIdx >= 0 && !damaged[curIdx].repairSelf && (autoRepair || damaged.length === 1)) {
      target = damaged[curIdx];
      w.issueCommand(w.localSide, { type: 'repairBuilding', id: target.id });
    } else {
      target = damaged[(curIdx + 1) % damaged.length];
      this.clearTabPool?.();
      this.game.selection = new Set([target.id]);
      if (autoRepair && !target.repairSelf) {
        w.issueCommand(w.localSide, { type: 'repairBuilding', id: target.id });
      }
    }
    this.game.userPlay = true;
    this.game.userCam = true;
    if (this.cam) { this.cam.x = target.x; this.cam.y = target.y; }
    this.game.minimap?.pingFocus?.(target.x, target.y, '#ffaa3b');
    this.sound?.play?.({ type: 'select', heavy: true });
    return target;
  }

  // V217 一键剥离伤兵撤修（优先剥离当前选区残血单位并保留健康主力；若当前选区无伤兵则召回全图残血部队）
  peelWoundedRetreat(ratio = 0.55) {
    if (!this.world || this.world.observing || this.world.replaying || this.world.winner) return 0;
    const selUnits = this.selectedUnits();
    let wounded = selUnits.filter(u => u.maxHp > 0 && u.hp <= u.maxHp * ratio);
    const fromSelection = wounded.length > 0;
    if (!fromSelection) {
      wounded = this.world.unitsOf(this.world.localSide)
        .filter(u => !u.dead && u.maxHp > 0 && u.hp <= u.maxHp * ratio);
    }
    if (!wounded.length) return 0;
    const ids = wounded.map(u => u.id);
    this.game.userPlay = true;
    this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids });
    if (fromSelection && selUnits.length > ids.length) {
      for (const id of ids) this.game.selection.delete(id);
    }
    this.sound?.play?.({ type: 'select' });
    this.updateCursorState?.();
    return ids.length;
  }

  selectedUnits() {
    const me = this.world.localSide;
    return [...this.game.selection]
      .map(id => this.world.entities.get(id))
      .filter(e => e && e.kind === 'unit' && e.side === me && !e.dead);
  }
  selectedBuildings() {
    const me = this.world.localSide;
    return [...this.game.selection]
      .map(id => this.world.entities.get(id))
      .filter(e => e && e.kind === 'building' && e.side === me && !e.dead);
  }

  // 拾取：优先最近的单位，其次建筑
  pickAt(wx, wy) {
    let unit = null, bestD = Infinity;
    const w = this.world;
    for (const u of w.entities.values()) {
      if (u.kind !== 'unit' || !visibleToPlayer(w, u)) continue;
      const d = Math.hypot(u.x - wx, u.y - wy);
      const pickR = ['falcon', 'titan', 'apoc', 'kirov', 'carrier'].includes(u.type) ? 1.15 : .65;
      if (d < bestD && d < pickR) { bestD = d; unit = u; }
    }
    if (unit) return unit;
    const building = w.buildingAt(Math.floor(wx), Math.floor(wy));
    return visibleToPlayer(w, building) ? building : null;
  }

  // V199: 统一清空全部瞄准态，杜绝 A/R/U/Alt+G/V/F2–F4 叠加残留污染下一次左键点击
  clearAimModes() {
    this.attackMove = false;
    this.patrolMode = false;
    this.reverseMode = false;
    this.forceFireMode = false;
    this._clearSuperTarget();
    this.game.blinkTarget = false;
    this.game.novaTarget = false;
    this.game.powerTarget = null;
  }

  // V199: 非 Tab 主动切选时清空旧混编子群池，避免残留 _tabPool 劫持后续选中与 #selinfo
  clearTabPool() {
    this._tabPool = null;
    this._tabTypeIdx = -1;
  }

  setBlink(active) {
    if (active) {
      this.clearAimModes();
      this.game.blinkTarget = true;
      this.dragStart = null;
      this.game.selectBox = null;
      this.selboxEl.style.display = 'none';
    } else {
      this.game.blinkTarget = false;
    }
    this.updateCursorState();
  }

  setNova(active) {
    if (active) {
      this.clearAimModes();
      this.game.novaTarget = true;
      this.dragStart = null;
      this.game.selectBox = null;
      this.selboxEl.style.display = 'none';
    } else {
      this.game.novaTarget = false;
    }
    this.updateCursorState();
  }

  setPowerTarget(powerId) {
    if (powerId) {
      this.clearAimModes();
      this.game.powerTarget = powerId;
      this.dragStart = null;
      this.game.selectBox = null;
      this.selboxEl.style.display = 'none';
    } else {
      this.game.powerTarget = null;
    }
    this.updateCursorState();
  }

  startPowerTarget(index) {
    const w = this.world, me = w.localSide;
    if (w.observing || w.replaying || w.winner || w.rift || this.game.paused) return;
    this.sound.unlock();
    const list = factionPowers(w.sides[me].faction);
    const power = list[index];
    if (!power) return;
    if (this.game.powerTarget === power.id) {
      this.setPowerTarget(null);
      return;
    }
    const status = canCastPower(w, me, power.id);
    if (!status.ok) {
      w.messages.push({ side: me, text: status.cd ? `${power.name}充能中（${Math.ceil(status.cd / TICK_RATE)}s）` : status.reason, ttl: 70 });
      this.sound.play({ type: 'error' });
      return;
    }
    this.setPowerTarget(power.id);
    w.messages.push({ side: me, text: `选择「${power.name}」目标区域（右键/Esc 取消）`, ttl: 110 });
  }

  riftAction(action) {
    const w = this.world, me = w.localSide, r = w.rift, game = this.game;
    if (!r || w.winner || ((w.observing || w.replaying) && action !== 'site')) return;
    const u = r.pilots[me]?.unit, p = r.sites[r.index];
    this.sound.unlock();
    if (action === 'site' || action === 'pilot') {
      const focus = action === 'site' ? p : u;
      if (!focus) return;
      if (focus === u) game.selection = new Set([u.id]);
      this.cam.x = focus.x; this.cam.y = focus.y;
      game.userCam = true;
      return;
    }
    if (game.paused) return;
    game.userPlay = true;
    if (action === 'placeNearBase') {
      if (w.sides[me].placing && !w.issueCommand(me, { type: action })) {
        this.placeFailedUntil = w.tickCount + 90;
        this.sound.play({ type: 'error' });
        w.messages.push({ side: me, text: '基地周围无空位，请手动选址', ttl: 90 });
      }
    } else if (action === 'rally') {
      if (!w.issueCommand(me, { type: 'contest' })) return;
      this.setBlink(false);
      this.setNova(false);
      this._clearSuperTarget();
      this.attackMove = this.patrolMode = false;
      game.markers.push({ x: p.x, y: p.y, type: 'move', ttl: 30, max: 30 });
      this.riftAction('site');
    } else if (u && !u.stun) {
      if (action === 'nova') {
        if (r.charge[me] >= RIFT.nova.maxCharge) {
          this.setNova(!game.novaTarget);
          if (game.novaTarget && Math.hypot(u.x - this.cam.x, u.y - this.cam.y) > this.cam.dist * .5) this.riftAction('pilot');
        } else this.sound.play({ type: 'error' });
      } else if (action === 'blink' && !u.anchor && w.tickCount >= u.blinkReady) {
        this.setBlink(!game.blinkTarget);
        if (game.blinkTarget && Math.hypot(u.x - this.cam.x, u.y - this.cam.y) > this.cam.dist * .5) this.riftAction('pilot');
      } else if (!w.issueCommand(me, { type: action })) {
        this.sound.play({ type: 'error' });
      }
    }
    this.updateCursorState();
  }

  placingAt(t) {
    const w = this.world, me = w.localSide, item = w.sides[me]?.placing;
    // 星核前线仍可选兵下令，只有基地建造范围内的点击才交给放置操作。
    return !w.observing && item && (!w.rift || w.inBuildRange(me, item, Math.floor(t.x), Math.floor(t.y)));
  }

  onDown(e) {
    this.sound.unlock();
    if (this.world.observing || this.world.replaying) return;
    this.game.userPlay = true; // 玩家任何指令 = 接管玩家侧（演示模式停止自动化）
    const rect = this.cv.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const t = this.s2t(px, py);
    const w = this.world, me = w.localSide;

    if (this.game.novaTarget) {
      if (e.button === 2 || this.game.paused) this.setNova(false);
      else if (e.button === 0 && this.renderer) {
        if (w.issueCommand(me, { type: 'nova', x: t.x, y: t.y })) this.setNova(false);
        else this.sound.play({ type: 'error' });
      }
      return;
    }
    if (this.game.blinkTarget) {
      if (e.button === 2 || this.game.paused) this.setBlink(false);
      else if (e.button === 0 && this.renderer) {
        if (w.issueCommand(me, { type: 'blink', x: t.x, y: t.y })) this.setBlink(false);
        else this.sound.play({ type: 'error' });
      }
      return;
    }
    if (this.game.powerTarget) {
      if (e.button === 2 || this.game.paused) this.setPowerTarget(null);
      else if (e.button === 0 && this.renderer) {
        if (w.issueCommand(me, { type: 'power', power: this.game.powerTarget, x: t.x, y: t.y })) {
          this.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
          this.setPowerTarget(null);
        } else {
          this.sound.play({ type: 'error' });
        }
      }
      return;
    }
    if (e.button === 0) {
      // PR #26 Alt + 左键唤起 4 向战术信号轮盘（进攻 / 防守 / 集合 / 危险）
      if (e.altKey && !w.observing && !w.replaying) {
        const foe = this.pickAt(t.x, t.y);
        const defKind = (foe && w.hostile(me, foe.side)) ? 'attack' : 'rally';
        this.pingDrag = { px, py, x: t.x, y: t.y, kind: defKind };
        if (this.pingWheelEl) {
          this.pingWheelEl.hidden = false;
          this.pingWheelEl.style.left = `${px}px`;
          this.pingWheelEl.style.top = `${py}px`;
          this._syncPingWheelDom(defKind);
        }
        return;
      }
      // 超级武器落点瞄准
      if (this.superTarget) {
        const ok = w.issueCommand(me, { type: 'superstrike', x: t.x, y: t.y });
        if (ok) this.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
        this._clearSuperTarget();
        this.updateCursorState();
        return;
      }
      // 建筑放置模式
      if (this.placingAt(t)) {
        if (w.rift && (this.game.paused || w.winner)) return;
        w.issueCommand(me, { type: 'build', tx: t.x, ty: t.y });
        return;
      }
      // A 攻击移动模式（Shift=排队追加，不退出模式）；点到具体敌人=点名攻击（经典 RTS 手感）
      if (this.attackMove) {
        const ids = this.selectedUnits().map(u => u.id);
        if (ids.length) {
          const foe = this.pickAt(t.x, t.y);
          if (foe && !w.allied(me, foe.side)) {
            w.issueCommand(me, { type: 'attack', ids, targetId: foe.id, queued: e.shiftKey });
          } else {
            w.issueCommand(me, { type: 'attackmove', ids, x: t.x, y: t.y, queued: e.shiftKey });
          }
          this.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
        }
        if (!e.shiftKey) { this.attackMove = false; this.updateCursorState(); }
        return;
      }
      // R 巡逻模式：左键定第二点（Shift=排队追加）
      if (this.patrolMode) {
        const ids = this.selectedUnits().filter(u => u.type !== 'harvester').map(u => u.id);
        if (ids.length) {
          w.issueCommand(me, { type: 'patrol', ids, x: t.x, y: t.y, queued: e.shiftKey });
          this.game.markers.push({ x: t.x, y: t.y, type: 'patrol', ttl: 30, max: 30 });
        }
        if (!e.shiftKey) { this.patrolMode = false; this.updateCursorState(); }
        return;
      }
      // PR #26 U 倒车移动模式：左键指定退防点（装甲倒车保前甲免疫侧背暴击）
      if (this.reverseMode) {
        const ids = this.selectedUnits().map(u => u.id);
        if (ids.length) {
          w.issueCommand(me, { type: 'reverse', ids, x: t.x, y: t.y, queued: e.shiftKey });
          this.game.markers.push({ x: t.x, y: t.y, type: 'move', ttl: 30, max: 30 });
        }
        if (!e.shiftKey) { this.reverseMode = false; this.updateCursorState(); }
        return;
      }
      // V128 Alt+G 强制炮击地面模式：左键点击任意坐标持续轰炸（清雷/焚林/逼出隐身伏兵）
      if (this.forceFireMode) {
        const ids = this.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly).map(u => u.id);
        if (ids.length) {
          w.issueCommand(me, { type: 'forceFire', ids, x: t.x, y: t.y, queued: e.shiftKey });
          this.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
        }
        if (!e.shiftKey) { this.forceFireMode = false; this.updateCursorState(); }
        return;
      }
      this.dragStart = { x: px, y: py, shift: e.shiftKey };
    } else if (e.button === 2) {
      if (this.placingAt(t)) { w.issueCommand(me, { type: 'cancelPlace' }); return; }
      const anyAim = this.superTarget || this.attackMove || this.patrolMode || this.reverseMode
        || this.forceFireMode || this.game.blinkTarget || this.game.novaTarget || this.game.powerTarget;
      if (anyAim && !e.shiftKey) {
        this.clearAimModes();
        this.updateCursorState();
        return;
      }
      const units = this.selectedUnits();
      if (!units.length || w.observing || w.replaying) {
        this.rightCommand(t.x, t.y, e.shiftKey);
        return;
      }
      // PR #24 按住右键拖拽：拉开战线触发全息阵型预览，松手下发确定性阵型展开；短按直接回落经典右键命令
      this.rightDrag = {
        px, py, x0: t.x, y0: t.y,
        shift: !!e.shiftKey,
        mode: (e.ctrlKey || e.metaKey) ? 'attackmove' : 'move',
        arc: !!e.altKey,
      };
    }
  }

  // 超级武器瞄准模式（侧栏按钮 / V 键进入，左键落点，右键/ESC 取消）
  startSuperTarget() {
    const w = this.world, me = w.localSide;
    if (w.observing || w.replaying) return;
    if (!w.upgrades[me].owned.has('super')) return;
    const isNuke = w.sides[me].faction === 'enemy';
    const label = isNuke ? '战术核导弹' : '天基离子炮';
    if ((w.superCd[me] ?? 0) > 0) {
      w.messages.push({ side: me, text: `${label}充能中（${Math.ceil(w.superCd[me] / 30)}s）`, ttl: 70 });
      this.sound.play({ type: 'error' });
      return;
    }
    this.clearAimModes();
    this.superTarget = true;
    this.game.superTargeting = true; // 渲染层画落点预览圈
    w.messages.push({ side: me, text: `选择${label}落点（右键取消）`, ttl: 110 });
    this.updateCursorState();
  }

  // 终极英雄单位主动大招（W 键 / 指挥坞按钮）：泰坦朝光标或锁定目标发射电磁贯穿炮，天启冲锋，航母蜂群齐射
  castSelectedHeroSkill() {
    const w = this.world, me = w.localSide;
    if (w.observing || w.winner || this.game.paused) return false;
    this.sound.unlock();
    const heroUnits = this.selectedUnits().filter(u => HERO_SKILLS[u.type]);
    if (!heroUnits.length) return false;
    let tx = null, ty = null;
    if (this.mouse.inside && this.renderer) {
      const p = this.s2t(this.mouse.x, this.mouse.y);
      tx = p.x; ty = p.y;
    }
    this.game.userPlay = true;
    const ok = w.issueCommand(me, { type: 'unitSkill', ids: heroUnits.map(u => u.id), x: tx, y: ty });
    if (!ok) {
      const minCd = Math.min(...heroUnits.map(u => u.skillCd || 0));
      if (minCd > 0) {
        const spec = HERO_SKILLS[heroUnits[0].type];
        w.messages.push({ side: me, text: `${spec.name}冷却中（${Math.ceil(minCd / TICK_RATE)}s）`, ttl: 70 });
      }
      this.sound.play({ type: 'error' });
    }
    return ok;
  }

  _clearSuperTarget() {
    this.superTarget = false;
    this.game.superTargeting = false;
  }

  // V79 职业 RTS 小地图左键战术命令：支持超武/指挥官支援直打、攻移/巡逻/倒车直下与 Alt+点击团战打标
  minimapLeftCommand(wx, wy, mods = {}) {
    const w = this.world, me = w.localSide;
    if (w.observing || w.replaying || w.winner) return false;
    if (mods.alt) {
      const foeNear = [...w.entities.values()].some(e => !e.dead && w.hostile(me, e.side) && Math.hypot(e.x - wx, e.y - wy) < 6);
      w.issueCommand(me, { type: 'ping', kind: foeNear ? 'attack' : 'rally', x: wx, y: wy });
      this.game.userPlay = true;
      return true;
    }
    if (this.game.superTargeting) {
      this.game.userPlay = true;
      w.issueCommand(me, { type: 'superstrike', x: wx, y: wy });
      this._clearSuperTarget();
      this.updateCursorState();
      return true;
    }
    if (this.game.powerTarget) {
      const pid = this.game.powerTarget;
      this.game.userPlay = true;
      w.issueCommand(me, { type: 'power', power: pid, x: wx, y: wy });
      this.setPowerTarget(null);
      this.updateCursorState();
      return true;
    }
    if (this.reverseMode) {
      const uIds = this.selectedUnits().map(u => u.id);
      if (uIds.length) {
        this.game.userPlay = true;
        w.issueCommand(me, { type: 'reverse', ids: uIds, x: wx, y: wy, queued: !!mods.shift });
        this.game.markers.push({ x: wx, y: wy, type: 'move', ttl: 30, max: 30 });
        if (!mods.shift) { this.reverseMode = false; this.updateCursorState(); }
        return true;
      }
    }
    if (this.forceFireMode) {
      const uIds = this.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly).map(u => u.id);
      if (uIds.length) {
        this.game.userPlay = true;
        w.issueCommand(me, { type: 'forceFire', ids: uIds, x: wx, y: wy, queued: !!mods.shift });
        this.game.markers.push({ x: wx, y: wy, type: 'attack', ttl: 30, max: 30 });
        if (!mods.shift) { this.forceFireMode = false; this.updateCursorState(); }
        return true;
      }
    }
    if (this.attackMove || this.patrolMode) {
      this.game.userPlay = true;
      this.rightCommand(wx, wy, !!mods.shift, !!mods.ctrl);
      return true;
    }
    return false;
  }

  rightCommand(wx, wy, queued = false, matchSpeed = false) {
    const w = this.world, me = w.localSide;
    if (w.observing || w.replaying) return;
    const units = this.selectedUnits();
    const buildings = this.selectedBuildings();
    if (!units.length && !buildings.length) return;

    // 只选中建筑：V112 防御塔右键敌军/易爆油罐手动锁定集火；生产建筑右键批量设集结点
    if (!units.length && buildings.length) {
      let set = 0;
      const rallyTarget = this.pickAt(wx, wy);
      const turrets = buildings.filter(b => b.weapon);
      const isHostileTarget = rallyTarget && !rallyTarget.dead
        && (w.hostile(me, rallyTarget.side) || (rallyTarget.kind === 'building' && BUILDINGS[rallyTarget.type]?.explosiveTrap));
      if (turrets.length && isHostileTarget) {
        const locked = w.issueCommand(me, { type: 'turretFocus', ids: turrets.map(b => b.id), targetId: rallyTarget.id });
        if (locked) {
          this.game.markers.push({ x: rallyTarget.x, y: rallyTarget.y, type: 'attack', ttl: 30, max: 30 });
          if (this.attackMove) { this.attackMove = false; this.updateCursorState(); }
          return;
        }
      }
      const followUnit = rallyTarget && rallyTarget.kind === 'unit' && !rallyTarget.dead && w.allied(me, rallyTarget.side) ? rallyTarget : null;
      const isOreRally = !followUnit && w.tileAt(Math.floor(wx), Math.floor(wy)) === T.ORE;
      const isAssault = !!(queued || this.attackMove || followUnit);
      for (const b of buildings) {
        if (BUILDINGS[b.type]?.produces) {
          w.issueCommand(me, {
            type: 'rally',
            id: b.id,
            x: followUnit ? followUnit.x : wx,
            y: followUnit ? followUnit.y : wy,
            attackMove: isAssault,
            followId: followUnit ? followUnit.id : null,
            oreRally: isOreRally && b.type === 'factory',
          });
          set++;
        }
      }
      if (set) {
        const markerType = (followUnit || isOreRally) ? 'special' : (isAssault ? 'attack' : 'move');
        this.game.markers.push({ x: followUnit ? followUnit.x : wx, y: followUnit ? followUnit.y : wy, type: markerType, ttl: 30, max: 30 });
        if (this.attackMove) { this.attackMove = false; this.updateCursorState(); }
        return;
      }
    }
    if (!units.length) return;
    const ids = units.map(u => u.id);
    const target = this.pickAt(wx, wy);

    // 巡逻模式：右键定第二点
    if (this.patrolMode && units.some(u => u.type !== 'harvester')) {
      const cids = units.filter(u => u.type !== 'harvester').map(u => u.id);
      w.issueCommand(me, { type: 'patrol', ids: cids, x: wx, y: wy, queued });
      this.game.markers.push({ x: wx, y: wy, type: 'patrol', ttl: 30, max: 30 });
      if (!queued) { this.patrolMode = false; this.updateCursorState(); }
      return;
    }

    // PR #25 右键中立/己方城市战术堡垒 → 步兵自动进驻；右键己方气垫登陆艇 → 地面部队登乘
    if (target && target.kind === 'building' && (BUILDINGS[target.type]?.garrisonCap || 0) > 0
      && (target.side === 'neutral' || target.side === me)) {
      const gIds = units.filter(u => canUnitGarrison(u, target)).map(u => u.id);
      if (gIds.length) {
        w.issueCommand(me, { type: 'garrison', ids: gIds, targetId: target.id, queued });
        const others = ids.filter(id => !gIds.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: wx, y: wy, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        return;
      }
    }
    if (target && target.kind === 'unit' && target.side === me && (UNITS[target.type]?.transportCap || 0) > 0) {
      const eIds = units.filter(u => canUnitEmbark(u, target)).map(u => u.id);
      if (eIds.length) {
        w.issueCommand(me, { type: 'embark', ids: eIds, targetId: target.id, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        return;
      }
    }
    // PR #31 工程师战地焊修：右键受损友军地面载具/建筑 → 奔赴前线免费电弧焊修或紧急抢修
    if (target && w.allied(me, target.side) && target.hp < target.maxHp - 0.5) {
      const validRepair = (target.kind === 'unit' && !UNITS[target.type]?.inf && !UNITS[target.type]?.fly)
        || (target.kind === 'building' && !BUILDINGS[target.type]?.indestructible);
      const engIds = validRepair ? units.filter(u => UNITS[u.type]?.capture && u.id !== target.id).map(u => u.id) : [];
      if (engIds.length) {
        w.issueCommand(me, { type: 'fieldRepair', ids: engIds, targetId: target.id, queued });
        const others = ids.filter(id => !engIds.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: wx, y: wy, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        return;
      }
    }

    // V74+V203 英雄/磁暴步兵右键友方激光塔/光棱塔/磁暴线圈 → 自动靠拢进入超频充能范围（凌霄→激光塔/光棱塔；沃尔科夫/磁暴步兵→磁暴线圈）
    if (target && target.kind === 'building' && w.allied(me, target.side)
      && (target.type === 'laser' || target.type === 'prism_tower' || target.type === 'tesla')) {
      const heroIds = units.filter(u => target.type === 'tesla'
        ? (u.type === 'volkov' || u.type === 'tesla_trooper')
        : u.type === 'vanguard').map(u => u.id);
      if (heroIds.length) {
        w.issueCommand(me, { type: 'move', ids: heroIds, x: target.x, y: target.y, queued });
        const others = ids.filter(id => !heroIds.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: wx, y: wy, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
    }

    // V133 矿车右键己方在线精炼厂 → 立即返厂卸矿变现（无视 50% 载矿阈值）
    if (target && target.kind === 'building' && !target.dead && target.side === me && !target.poweredOff && BUILDINGS[target.type]?.refinery) {
      const loadedHarvs = units.filter(u => u.type === 'harvester' && (u.load || 0) > 0).map(u => u.id);
      if (loadedHarvs.length) {
        w.issueCommand(me, { type: 'returnOre', ids: loadedHarvs, refineryId: target.id });
        const others = ids.filter(id => !loadedHarvs.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: target.x, y: target.y, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
    }

    // V155 受损地面载具右键己方在线修理厂 → 直接驶入维修圈快速修甲（并给出清晰确认反馈）
    if (target && target.kind === 'building' && !target.dead && target.side === me && !target.poweredOff && BUILDINGS[target.type]?.repair) {
      const hurtVeh = units.filter(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly && u.hp < u.maxHp - 0.5).map(u => u.id);
      if (hurtVeh.length) {
        w.issueCommand(me, { type: 'move', ids: hurtVeh, x: target.x, y: target.y, queued });
        const others = ids.filter(id => !hurtVeh.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: target.x, y: target.y, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        this.sound?.play?.({ type: 'select', heavy: true });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
    }

    // V155 受损步兵右键友方野战医院 → 直奔 6 格三倍速急救圈 (+18 HP/s)
    if (target && target.kind === 'building' && !target.dead && w.allied(me, target.side) && BUILDINGS[target.type]?.fieldHospital) {
      const hurtInf = units.filter(u => UNITS[u.type]?.inf && u.hp < u.maxHp - 0.5).map(u => u.id);
      if (hurtInf.length) {
        w.issueCommand(me, { type: 'move', ids: hurtInf, x: target.x, y: target.y, queued });
        const others = ids.filter(id => !hurtInf.includes(id));
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: target.x, y: target.y, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'special', ttl: 30, max: 30 });
        this.sound?.play?.({ type: 'select' });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
    }

    // V119 作战单位右键友军单位（矿车/基地车/英雄/基洛夫/重坦）→ 绑定动态伴随护航与自动护卫！
    if (target && target.kind === 'unit' && !target.dead && w.allied(me, target.side)) {
      const escortIds = units.filter(u => u.weapon && u.id !== target.id).map(u => u.id);
      if (escortIds.length) {
        w.issueCommand(me, { type: 'escort', ids: escortIds, targetId: target.id, queued });
        const others = ids.filter(id => !escortIds.includes(id) && id !== target.id);
        if (others.length) w.issueCommand(me, { type: 'move', ids: others, x: target.x, y: target.y, queued });
        this.game.markers.push({ x: target.x, y: target.y, type: 'patrol', ttl: 30, max: 30 });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
    }

    if (target && !w.allied(me, target.side)) {
      // V60 混合编队智能破门劫车：若编队含工程师且右键可劫持敌方载具，工程师分流执行劫车；目标已瘫痪/残血时护航火力改为近距待命免误炸猎物！
      const engIds = isHijackableChassis(w, me, target) ? units.filter(u => UNITS[u.type]?.capture).map(u => u.id) : [];
      if (engIds.length) {
        w.issueCommand(me, { type: 'hijack', ids: engIds, targetId: target.id, queued });
        const others = ids.filter(id => !engIds.includes(id));
        if (others.length) {
          if (canHijackTarget(w, me, target)) {
            w.issueCommand(me, { type: 'move', ids: others, x: target.x, y: target.y, queued });
          } else {
            w.issueCommand(me, { type: 'attack', ids: others, targetId: target.id, queued });
          }
        }
        this.game.markers.push({ x: wx, y: wy, type: 'special', ttl: 30, max: 30 });
        this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
        return;
      }
      w.issueCommand(me, { type: 'attack', ids, targetId: target.id, queued });
      // V243 混选部队 + 防御塔（如 Shift+Alt+N 防空齐射）右键敌军时，同步令所选防御塔锁定同一目标集火！
      const selTurrets = buildings.filter(b => b.weapon);
      if (selTurrets.length) {
        w.issueCommand(me, { type: 'turretFocus', ids: selTurrets.map(b => b.id), targetId: target.id });
      }
      this.game.markers.push({ x: wx, y: wy, type: 'attack', ttl: 30, max: 30 });
      this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
      return;
    }
    // PR #23 可破坏跨河桥梁交互：
    // 1) 攻击移动 (A) 点选完整桥梁 → 火力轰炸炸毁大桥切断通路
    // 2) 选中工程师右键断桥 → 自动奔赴最近桥头「桥梁维修小屋」重建通车
    const br = bridgeAt(w, wx, wy, 0.5);
    if (br && br.destructible) {
      const engIds = units.filter(u => u.type === 'engineer').map(u => u.id);
      if (br.broken && engIds.length && br.hutIds?.length) {
        const huts = br.hutIds.map(id => w.entities.get(id)).filter(h => h && !h.dead);
        const lead = units.find(u => u.type === 'engineer');
        const bestHut = huts.sort((a, b) => Math.hypot(a.x - lead.x, a.y - lead.y) - Math.hypot(b.x - lead.x, b.y - lead.y))[0];
        if (bestHut) {
          w.issueCommand(me, { type: 'capture', ids: engIds, targetId: bestHut.id, queued });
          this.game.markers.push({ x: bestHut.x, y: bestHut.y, type: 'move', ttl: 30, max: 30 });
          return;
        }
      }
      if (!br.broken && this.attackMove && units.some(u => u.weapon)) {
        w.issueCommand(me, { type: 'attackBridge', ids, bridgeId: br.id, queued });
        this.game.markers.push({ x: br.x, y: 48, type: 'attack', ttl: 30, max: 30 });
        if (!queued) { this.attackMove = false; this.updateCursorState(); }
        return;
      }
    }
    const tile = w.tileAt(Math.floor(wx), Math.floor(wy));
    if (tile === T.ORE && units.some(u => u.type === 'harvester')) {
      // 点到矿区：矿车去采矿并记住分矿坐标，其余选中单位移动到同一点（经典红警行为）
      const harvIds = units.filter(u => u.type === 'harvester').map(u => u.id);
      const otherIds = ids.filter(id => !harvIds.includes(id));
      w.issueCommand(me, { type: 'harvest', ids: harvIds, x: wx, y: wy, queued });
      if (otherIds.length) w.issueCommand(me, { type: 'move', ids: otherIds, x: wx, y: wy, queued });
      this.game.markers.push({ x: wx, y: wy, type: 'move', ttl: 30, max: 30 });
      return;
    }
    const am = this.attackMove ? 'attackmove' : 'move';
    w.issueCommand(me, { type: am, ids, x: wx, y: wy, queued, matchSpeed: !!matchSpeed });
    this.game.markers.push({ x: wx, y: wy, type: am === 'attackmove' ? 'attack' : 'move', ttl: 30, max: 30 });
    this.renderer?.livingActors?.onEntitySpoke?.(units[0], this.renderer.livingContext?.(this.sound));
    if (!queued && this.attackMove) { this.attackMove = false; this.updateCursorState(); }
  }

  onMove(e) {
    const { px, py, inside, cx, cy } = this.canvasPos(e);
    const overMap = inside && (!e.target || e.target === this.cv);
    Object.assign(this.mouse, { x: px, y: py, inside: overMap });
    const t = this.s2t(cx, cy);
    this.game.mouseTile = overMap ? { tx: Math.floor(t.x), ty: Math.floor(t.y) } : null;

    // 悬停单位/建筑高亮 + 敌人攻击光标 + V47 上下文智能战术意图提示（节流）：让玩家一眼看懂右键会触发何种高光战术动作
    if ((this.hoverCd = (this.hoverCd || 0) - 1) <= 0) {
      this.hoverCd = 4;
      const selUnits = this.selectedUnits();
      const armed = selUnits.some(u => u.weapon);
      const picked = overMap ? this.pickAt(t.x, t.y) : null;
      this.game.hoverId = picked?.id ?? null;
      const pickedTrap = picked?.kind === 'building' && !!BUILDINGS[picked.type]?.explosiveTrap;
      this.hoverEnemy = !!(armed && picked?.side && (this.world.hostile(this.world.localSide, picked.side) || pickedTrap));
      const intent = (overMap && !this.dragStart && !this.rightDrag && !this.pingDrag && !this.world.winner && !this.world.observing)
        ? resolveSmartIntent(this.world, selUnits, picked, t.x, t.y, { attackMove: this.attackMove, en: isEn() })
        : null;
      this.game.smartIntent = intent;
      this._syncSmartIntentDom(intent, px, py);
      this.updateCursorState();
    } else if (this.smartIntentEl && !this.smartIntentEl.hidden) {
      this._positionSmartIntentDom(px, py);
    }

    if (this.pingDrag) {
      const dx = cx - this.pingDrag.px, dy = cy - this.pingDrag.py;
      if (Math.hypot(dx, dy) >= 18) {
        const kind = Math.abs(dy) >= Math.abs(dx)
          ? (dy < 0 ? 'attack' : 'defend')
          : (dx > 0 ? 'rally' : 'danger');
        if (this.pingDrag.kind !== kind) {
          this.pingDrag.kind = kind;
          this._syncPingWheelDom(kind);
        }
      }
      return;
    }

    if (this.rightDrag) {
      const units = this.selectedUnits();
      const dragDist = Math.hypot(t.x - this.rightDrag.x0, t.y - this.rightDrag.y0);
      const pxDist = Math.hypot(cx - this.rightDrag.px, cy - this.rightDrag.py);
      if (units.length && (dragDist >= 1.6 || pxDist >= 22)) {
        const mode = (e.ctrlKey || e.metaKey || this.rightDrag.mode === 'attackmove') ? 'attackmove' : 'move';
        const arc = !!(e.altKey || this.rightDrag.arc);
        const filtered = mode === 'attackmove' ? units.filter(u => u.type !== 'harvester') : units;
        const plan = computeFormationSlots(filtered, this.rightDrag.x0, this.rightDrag.y0, t.x, t.y, this.world, { arc });
        this.game.formationDrag = {
          x0: this.rightDrag.x0, y0: this.rightDrag.y0,
          x1: t.x, y1: t.y, mode, arc: plan.arc,
          facing: plan.facing, slots: plan.slots,
        };
      } else {
        this.game.formationDrag = null;
      }
    }

    if (this.dragStart) {
      const dx = cx - this.dragStart.x, dy = cy - this.dragStart.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) {
        this.game.selectBox = { x0: this.dragStart.x, y0: this.dragStart.y, x1: cx, y1: cy };
        // 显示框选矩形（HTML 覆盖层，屏幕坐标）
        const el = this.selboxEl;
        if (el) {
          el.style.display = 'block';
          el.style.left = Math.min(this.dragStart.x, cx) + 'px';
          el.style.top = Math.min(this.dragStart.y, cy) + 'px';
          el.style.width = Math.abs(dx) + 'px';
          el.style.height = Math.abs(dy) + 'px';
        }
      }
    }
  }

  _positionSmartIntentDom(px, py) {
    const el = this.smartIntentEl;
    if (!el || el.hidden) return;
    const rect = this.cv.getBoundingClientRect();
    const x = Math.min(Math.max(8, px + 18), Math.max(8, rect.width - 210));
    const y = Math.min(Math.max(8, py + 14), Math.max(8, rect.height - 54));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  _syncSmartIntentDom(intent, px, py) {
    const el = this.smartIntentEl;
    if (!el) return;
    if (!intent) {
      el.hidden = true;
      this._smartIntentKey = '';
      return;
    }
    const key = `${intent.kind}:${intent.label}:${intent.sub}`;
    if (key !== this._smartIntentKey) {
      this._smartIntentKey = key;
      el.className = `tone-${intent.tone || 'cyan'}`;
      el.innerHTML = `<span class="si-ico">${intent.icon}</span><div class="si-body"><b>${intent.label}</b><small>${intent.sub}</small></div>`;
    }
    el.hidden = false;
    this._positionSmartIntentDom(px, py);
  }

  _syncPingWheelDom(kind) {
    if (!this.pingWheelEl?.querySelectorAll) return;
    for (const seg of this.pingWheelEl.querySelectorAll('.pw-seg')) {
      seg.classList.toggle('active', seg.dataset.ping === kind);
    }
  }

  onUp(e) {
    if (e.button === 0 && this.pingDrag) {
      const pd = this.pingDrag;
      this.pingDrag = null;
      if (this.pingWheelEl) this.pingWheelEl.hidden = true;
      this.game.userPlay = true;
      this.world.issueCommand(this.world.localSide, { type: 'ping', kind: pd.kind, x: pd.x, y: pd.y });
      return;
    }
    if (e.button === 2 && this.rightDrag) {
      const rd = this.rightDrag;
      const preview = this.game.formationDrag;
      this.rightDrag = null;
      this.game.formationDrag = null;
      const { cx, cy } = this.canvasPos(e);
      const t = this.s2t(cx, cy);
      const dragDist = Math.hypot(t.x - rd.x0, t.y - rd.y0);
      const pxDist = Math.hypot(cx - rd.px, cy - rd.py);
      const units = this.selectedUnits();
      if (units.length && (preview || dragDist >= 1.6 || pxDist >= 22)) {
        const me = this.world.localSide;
        const matchSpeed = !!(e.ctrlKey || e.metaKey);
        const mode = (matchSpeed || rd.mode === 'attackmove') ? 'attackmove' : 'move';
        const arc = !!(e.altKey || rd.arc);
        const ids = units.map(u => u.id);
        this.game.userPlay = true;
        this.world.issueCommand(me, {
          type: 'formation', ids,
          x0: rd.x0, y0: rd.y0, x1: t.x, y1: t.y,
          mode, arc, queued: rd.shift, matchSpeed,
        });
        const slots = preview?.slots ?? computeFormationSlots(units, rd.x0, rd.y0, t.x, t.y, this.world, { arc }).slots;
        const step = Math.max(1, Math.ceil(slots.length / 8));
        for (let i = 0; i < slots.length; i += step) {
          this.game.markers.push({ x: slots[i].x, y: slots[i].y, type: mode === 'attackmove' ? 'attack' : 'move', ttl: 26, max: 26 });
        }
        return;
      }
      this.rightCommand(t.x, t.y, rd.shift, !!(e.ctrlKey || e.metaKey));
      return;
    }
    if (e.button !== 0 || !this.dragStart) { this.dragStart = null; return; }
    const { cx, cy } = this.canvasPos(e);
    const shift = this.dragStart.shift;
    const box = this.game.selectBox;
    this.game.selectBox = null;
    this.dragStart = null;
    if (this.selboxEl) this.selboxEl.style.display = 'none';

    if (box) { // 框选玩家单位（屏幕四角反投影到地面）
      const a = this.s2t(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1));
      const b = this.s2t(Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      const me = this.world.localSide;
      let units = this.world.unitsOf(me)
        .filter(u => u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1);
      // 框到混合部队：只留战斗单位（矿车/MCV 不参战，避免一波 A 把经济送掉）
      const combat = units.filter(u => u.weapon);
      if (combat.length && combat.length < units.length) units = combat;
      let ids = units.map(u => u.id);
      // V116: 若框内无己方单位但包含己方防御炮塔，自动框选防御塔集群以便快速右键集火！
      if (!ids.length) {
        const turrets = this.world.buildingsOf(me)
          .filter(b => b.weapon && b.x >= x0 && b.x <= x1 && b.y >= y0 && b.y <= y1);
        ids = turrets.map(b => b.id);
      }
      if (!shift) this.game.selection.clear();
      this.clearTabPool();
      ids.forEach(id => this.game.selection.add(id));
      if (ids.length) {
        this.sound.play({
          type: 'select',
          heavy: units.length ? units.some(u => !this.world.unitDef(u)?.inf) : true,
          unitClass: units.length ? pickGroupVoiceClass(units, u => this.world.unitDef(u)) : null,
        });
        this.game.userPlay = true;
      }
      return;
    }

    // 点选（双击同类 / Ctrl+点 = 全选屏内该型单位或同类建筑，支持一键全选光棱塔集火/全选工厂改集结）
    const t = this.s2t(cx, cy);
    const picked = this.pickAt(t.x, t.y);
    const ctrl = e.ctrlKey || e.metaKey;
    const me = this.world.localSide;
    const sameTypeOnScreen = entity => (entity.kind === 'unit'
      ? this.world.unitsOf(me)
      : this.world.buildingsOf(me)
    ).filter(x => x.type === entity.type && this.onScreen(x)).map(x => x.id);
    if (picked && picked.side === me && ctrl && (picked.kind === 'unit' || picked.kind === 'building')) {
      const ids = sameTypeOnScreen(picked);
      if (!shift) this.game.selection.clear();
      this.clearTabPool();
      ids.forEach(id => this.game.selection.add(id));
      this.game.userPlay = true;
      this.sound.play({
        type: 'select',
        heavy: picked.kind === 'unit' ? !this.world.unitDef(picked)?.inf : true,
        unitClass: picked.kind === 'unit' ? classifyUnitVoice(picked.type, this.world.unitDef(picked)) : null,
      });
      return;
    }
    if (!shift) this.game.selection.clear();
    this.clearTabPool();
    if (picked && picked.side === me) {
      this.game.selection.add(picked.id);
      this.game.userPlay = true;
      this.sound.play({
        type: 'select',
        heavy: picked.kind === 'unit' && !this.world.unitDef(picked)?.inf,
        unitClass: picked.kind === 'unit' ? classifyUnitVoice(picked.type, this.world.unitDef(picked)) : null,
      });
      // V53 活体实体点选反馈（建筑弹性回弹+工业白汽 / 单位连续点选 3/5/7 次触发经典红警彩蛋微语）
      this.renderer?.livingActors?.onEntitySelected?.(picked, this.renderer.livingContext?.(this.sound));
      const now = performance.now();
      if (this.lastClick && now - this.lastClick.t < 350 && this.lastClick.type === picked.type && this.lastClick.kind === picked.kind) {
        const ids = sameTypeOnScreen(picked);
        ids.forEach(id => this.game.selection.add(id));
        this.lastClick = null;
      } else {
        this.lastClick = { t: now, type: picked.type, kind: picked.kind };
      }
    } else if (!picked) {
      // V53 万物皆可互动（OOP LivingActors）：点击树/矿晶/鹿/天鹅/地勤/路灯/油桶皆有专属动作、声音与微特效
      const poked = this.renderer?.pokeWorldAt?.(t.x, t.y, this.sound);
      if (!poked) {
        const actor = this.renderer?.scenic?.pickActor?.(t.x, t.y);
        if (actor) {
          this.world.fx.push({ type: 'livingIcon', icon: 'cheer', color: '#78f2ff', label: '', x: actor.x, y: actor.y, yOffset: 1.15, ttl: 48, max: 48 });
          this.sound.playFoley?.('crewSalute', { x: actor.x, y: actor.y, gain: 0.85 });
        }
      }
    }
  }

  // 单位是否在当前视口内（世界坐标包围盒近似）
  onScreen(u) {
    if (!this.renderer) return false;
    const a = this.s2t(0, 0), b = this.s2t(this.renderer.vw, this.renderer.vh);
    if (!this._viewBox || this._viewBoxT !== performance.now()) {
      this._viewBox = { x0: Math.min(a.x, b.x) - 1, x1: Math.max(a.x, b.x) + 1, y0: Math.min(a.y, b.y) - 1, y1: Math.max(a.y, b.y) + 1 };
      this._viewBoxT = performance.now();
    }
    const v = this._viewBox;
    return u.x >= v.x0 && u.x <= v.x1 && u.y >= v.y0 && u.y <= v.y1;
  }

  // ---------- 触控：点选 / 拖拽框选 / 长按下令 / 双指缩放+拖屏 ----------
  cancelTouch() {
    clearTimeout(this.longTimer);
    this.touchTap = this.dragStart = this.pinch = null;
    this.game.selectBox = this.game.mouseTile = null;
    this.mouse.inside = false;
    this.selboxEl.style.display = 'none';
    if (this.game.blinkTarget) this.setBlink(false);
    if (this.game.novaTarget) this.setNova(false);
    if (this.game.powerTarget) this.setPowerTarget(null);
  }

  pinchPoints([a, b]) {
    const rect = this.cv.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - rect.left,
      y: (a.clientY + b.clientY) / 2 - rect.top,
      d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }

  onTouchStart(e) {
    e.preventDefault();
    this.sound.unlock();
    if (e.touches.length >= 2) {
      this.cancelTouch();
      if (!this.renderer) return;
      const { x, y, d } = this.pinchPoints(e.touches);
      this.pinch = {
        d0: d, dist0: this.cam.dist, cx: this.cam.x, cy: this.cam.y,
        anchor: this.s2t(x, y), camera: this.renderer.cam3.clone(),
      };
      return;
    }
    if (this.world.observing || this.world.replaying) return;
    this.game.userPlay = true;
    const finger = e.touches[0];
    const { clientX: x, clientY: y } = finger;
    // 第一指也可能是双指手势的开头，落点类命令只能在松手时执行。
    const targeting = this.game.blinkTarget || this.game.novaTarget || this.game.powerTarget || this.superTarget || this.attackMove || this.patrolMode || this.reverseMode || this.forceFireMode;
    let build = null;
    const me = this.world.localSide;
    if (!targeting && this.world.sides[me]?.placing) {
      const { px, py } = this.canvasPos(finger);
      if (this.placingAt(this.s2t(px, py))) build = this.world.sides[me].placing;
    }
    this.touchTap = { x, y, targeting: targeting || build, build, blink: this.game.blinkTarget, nova: this.game.novaTarget };
    if (this.touchTap.targeting) {
      this.onMove(finger);
      return;
    }
    this.onDown({ button: 0, clientX: x, clientY: y });
    this.longTimer = setTimeout(() => {
      this.longTimer = null;
      const { px, py } = this.canvasPos(finger);
      const t = this.s2t(px, py);
      this.cancelTouch();
      if (!this.world.winner && this.renderer) this.rightCommand(t.x, t.y, false);
    }, 500);
  }

  onTouchMove(e) {
    e.preventDefault();
    if (this.pinch && e.touches.length >= 2) {
      // 同一手势内始终用起始投影，避免连续 move 在两帧之间累积缩放和位移。
      const { x, y, d } = this.pinchPoints(e.touches);
      const { d0, dist0, cx, cy, anchor, camera } = this.pinch;
      const point = this.renderer.screenToTile(x, y, camera);
      this.cam.dist = Math.min(70, Math.max(10, dist0 * d0 / Math.max(1, d)));
      const k = this.cam.dist / dist0;
      this.clampCam(anchor.x - (point.x - cx) * k, anchor.y - (point.y - cy) * k);
      this.renderer?.snapCamera?.();
      this.game.userCam = true;
      return;
    }
    const tap = this.touchTap, finger = e.touches[0];
    if (!tap || e.touches.length !== 1) return;
    if (tap.targeting || this.game.selectBox || Math.abs(finger.clientX - tap.x) + Math.abs(finger.clientY - tap.y) > 10) {
      clearTimeout(this.longTimer);
      this.onMove(finger);
    }
  }

  onTouchEnd(e) {
    e.preventDefault();
    const tap = this.touchTap, finger = e.changedTouches[0];
    if (e.type === 'touchcancel' || !tap || !finger || this.world.winner) {
      this.cancelTouch();
      return;
    }
    clearTimeout(this.longTimer);
    this.touchTap = null;
    this.mouse.inside = false;
    this.game.mouseTile = null;
    const { clientX, clientY } = finger;
    const point = { button: 0, clientX, clientY };
    if (tap.targeting) {
      if (document.elementFromPoint(clientX, clientY) !== this.cv) this.cancelTouch();
      else if (tap.build) {
        const { px, py } = this.canvasPos(point);
        if (tap.build === this.world.sides[this.world.localSide]?.placing && this.placingAt(this.s2t(px, py))) this.onDown(point);
      } else if ((!tap.blink || this.game.blinkTarget) && (!tap.nova || this.game.novaTarget)) this.onDown(point);
    } else this.onUp(point);
  }

  onWheel(e) {
    e.preventDefault();
    this.game.userCam = true;
    const oldDist = this.cam.dist;
    const newDist = Math.min(70, Math.max(10, oldDist * (e.deltaY > 0 ? 1.12 : 0.9)));
    if (newDist === oldDist) return;
    // 缩放向光标聚拢：本相机全部参数随 dist 线性缩放，光标下地面点 = 视心 + 屏偏移×dist，
    // 视心按 (1 - 新旧比) 朝光标地面点平移即可让光标下的世界点保持不动
    const rect = this.cv.getBoundingClientRect();
    const before = this.s2t(e.clientX - rect.left, e.clientY - rect.top);
    this.cam.dist = newDist;
    const k = 1 - newDist / oldDist;
    this.clampCam(this.cam.x + (before.x - this.cam.x) * k, this.cam.y + (before.y - this.cam.y) * k);
  }

  focusSeat(side) {
    const world = this.world;
    if (!world.spectating && !world.allied(world.localSide, side)) return;
    const buildings = world.buildingsOf(side);
    const target = buildings.find(building => building.type === 'yard') ?? buildings[0] ?? world.unitsOf(side)[0];
    if (!target) return;
    this.cam.x = target.x; this.cam.y = target.y;
    this.game.userCam = true;
    this.game.minimap?.pingFocus?.(target.x, target.y, '#66f2ff');
  }

  // V73 职业 RTS 编队绑定：有单位优先编单位，纯选建筑（兵营/战车工厂/基地/雷达）亦可绑入 1..9 热键！
  // steal=true（Ctrl+Shift+1..9）：SC2 风格「夺取编队」，将所选单位从其它编队自动剥离再归入目标编队
  bindControlGroup(digit, { append = false, steal = false } = {}) {
    const w = this.world, me = w.localSide;
    const uIds = this.selectedUnits().map(u => u.id);
    const bIds = uIds.length ? [] : this.selectedBuildings().map(b => b.id);
    const pickIds = uIds.length ? uIds : bIds;
    if (!pickIds.length) {
      if (!append) delete this.groups[digit];
      return false;
    }
    if (steal) {
      const stolen = new Set(pickIds);
      for (const k of Object.keys(this.groups)) {
        if (k === digit || !this.groups[k]?.length) continue;
        const left = this.groups[k].filter(id => !stolen.has(id));
        if (left.length) this.groups[k] = left;
        else delete this.groups[k];
      }
    }
    if (append) {
      const prev = (this.groups[digit] || []).filter(id => {
        const e = w.entities.get(id);
        return e && !e.dead && e.side === me;
      });
      const merged = [...new Set([...prev, ...pickIds])];
      this.groups[digit] = merged;
      this.game.selection = new Set(merged);
    } else {
      this.groups[digit] = [...pickIds];
    }
    this.sound?.play?.({ type: 'select', heavy: bIds.length > 0 });
    if (steal) {
      w.messages.push({ side: me, text: `✦ 已夺取编入第 ${digit} 编队（已从原编队剥离）`, ttl: 95 });
    }
    return true;
  }

  // V74 BAR 风格增援自动归队：当产线集结点跟随某编队内前线单位时，新出厂增援自动并入对应数字编队
  autoAssignReinforcement(unitId, followId) {
    if (unitId == null || followId == null) return false;
    const u = this.world?.entities.get(unitId);
    if (!u || u.dead || u.side !== this.world.localSide) return false;
    let joined = false;
    for (const k of Object.keys(this.groups)) {
      const arr = this.groups[k];
      if (!arr?.length || !arr.includes(followId) || arr.includes(unitId)) continue;
      arr.push(unitId);
      joined = true;
    }
    return joined;
  }

  selectControlGroup(k, forceFocus = false) {
    const w = this.world, me = w.localSide;
    if (!this.groups[k]?.length) return false;
    this.groups[k] = this.groups[k].filter(id => {
      const e = w.entities.get(id);
      return e && !e.dead && e.side === me;
    });
    if (!this.groups[k].length) { delete this.groups[k]; return false; }
    this.clearTabPool();
    this.game.selection = new Set(this.groups[k]);
    const entities = this.groups[k].map(id => w.entities.get(id)).filter(Boolean);
    const grpUnits = entities.filter(e => e.kind === 'unit');
    const grpBlds = entities.filter(e => e.kind === 'building');
    this.sound?.play?.({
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
    if (forceFocus || (this.lastGroup === k && now2 - this.lastGroupT < 350)) {
      const sel2 = [...this.game.selection].map(id => w.entities.get(id)).filter(Boolean);
      if (sel2.length) {
        this.cam.x = sel2.reduce((s, u) => s + u.x, 0) / sel2.length;
        this.cam.y = sel2.reduce((s, u) => s + u.y, 0) / sel2.length;
        this.game.userCam = true;
        this.game.minimap?.pingFocus?.(this.cam.x, this.cam.y, '#66f2ff');
      }
    }
    this.lastGroup = k;
    this.lastGroupT = now2;
    this.updateCursorState();
    return true;
  }

  onKey(e, down) {
    if (typeof document !== 'undefined' && document.getElementById('keybindDialog')?.open && !e._action) return;
    const k = (e.key || '').toLowerCase();
    // 弹窗打开期间屏蔽战场热键（仅放行 Escape / F1 / F6，以及 keyup 释放防卡键）
    if (down && !e._action && typeof document !== 'undefined') {
      const modalOpen = ['techTreePanel', 'helpPanel', 'overlay'].some(id => {
        const el = document.getElementById(id);
        return !!(el && typeof el.classList?.contains === 'function' && !el.classList.contains('hidden'));
      });
      if (modalOpen && !['escape', 'f1', 'f6'].includes(k)) return;
    }
    const binds = this.game.keybinds || DEFAULT_KEYBINDS;
    const action = e._action || resolveKeyAction(binds, k);
    if (down) {
      if (e.repeat) return; // 按住不松的 keydown repeat 一律忽略：否则 G 疯狂切换固守/警戒、P 抖动暂停
      this.sound.unlock();
      if (!e.altKey && !e.ctrlKey && !e.metaKey && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k) && !action) {
        this.keys.add(k);
        this.renderer?.cancelCameraFocus?.();
        if (k.startsWith('arrow')) e.preventDefault?.();
      }
      // V145+V274 Alt+E 全选全部空天作战机群（+Shift 仅选空闲待命机群，避免打断正在轰炸的前线空军）
      if (e.altKey && (k === 'e' || e.code === 'KeyE') && !this.world.observing && !this.world.replaying) {
        this.selectArmyUnits({ airOnly: true, idleOnly: !!e.shiftKey });
        e.preventDefault?.();
        return;
      }
      // V148+V274 Alt+S 全选火炮/潜行/工兵特种部队（+Shift 专选可架设远程火炮 mlrs/longsword，无缝衔接 [D] 集体架炮）
      if (e.altKey && (k === 's' || e.code === 'KeyS') && !this.world.observing && !this.world.replaying) {
        this.selectArmyUnits({ siegeOnly: true, artilleryOnly: !!e.shiftKey });
        e.preventDefault?.();
        return;
      }
      // V126 Alt+A / Shift+Alt+A 全选全部作战部队 / 全部空闲后备战力；Alt+I 全选全部采矿车
      if (e.altKey && (k === 'a' || e.code === 'KeyA') && !this.world.observing && !this.world.replaying) {
        this.selectArmyUnits({ idleOnly: !!e.shiftKey });
        e.preventDefault?.();
        return;
      }
      if (e.altKey && (k === 'i' || e.code === 'KeyI') && !this.world.observing && !this.world.replaying) {
        const nowH = performance.now();
        const dblH = nowH - (this._lastHarvKeyT || 0) < 420;
        this._lastHarvKeyT = nowH;
        this.selectHarvesters(!!e.shiftKey, dblH || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V257 Alt+J / Shift+Alt+J 全图重伤作战单位急救宏操（+Shift 一键全军伤兵紧急撤修）
      if (e.altKey && (k === 'j' || e.code === 'KeyJ') && !this.world.observing && !this.world.replaying) {
        this.selectWoundedCombatUnits(!!e.shiftKey, true);
        e.preventDefault?.();
        return;
      }
      // V141 Alt+H 静默停火开关（潜行幻影/狙击手伏击控隐，仅响应手动右键点名与强制炮击）
      if (e.altKey && (k === 'h' || e.code === 'KeyH') && !this.world.observing && !this.world.replaying) {
        const uIds = this.selectedUnits().filter(u => u.weapon).map(u => u.id);
        if (uIds.length) {
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'toggleHoldFire', ids: uIds });
          this.sound?.play?.({ type: 'click' });
        }
        e.preventDefault?.();
        return;
      }
      // V128 Alt+G 强制炮击地面模式（经典红警盲炸树林/烟雾/雷场/桥梁）
      if (e.altKey && (k === 'g' || e.code === 'KeyG') && !this.world.observing && !this.world.replaying) {
        const groundShooters = this.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
        if (groundShooters.length) {
          const next = !this.forceFireMode;
          this.clearAimModes();
          this.forceFireMode = next;
          this.updateCursorState();
        }
        e.preventDefault?.();
        return;
      }
      // V123 Alt+U 紧急电网减载 / 自动恢复待机建筑（低电瞬间保防御塔，富余自动复电）
      if (e.altKey && (k === 'u' || e.code === 'KeyU') && !this.world.observing && !this.world.replaying) {
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'shedPower' });
        e.preventDefault?.();
        return;
      }
      // V158 Alt+P 经典红警键盘暂挂 / 恢复生产（优先作用于选中产线，未选产线时自动切控当前在产/暂挂产线，前线微操零切屏）
      if (e.altKey && (k === 'p' || e.code === 'KeyP') && !this.world.observing && !this.world.replaying) {
        const me = this.world.localSide;
        let targets = this.selectedBuildings().filter(b => BUILDINGS[b.type]?.produces?.length);
        if (!targets.length) {
          targets = this.world.buildingsOf(me).filter(b =>
            BUILDINGS[b.type]?.produces?.length && !b.poweredOff && ((b.queue?.length || 0) > 0 || b.prodPaused));
        }
        if (targets.length) {
          this.game.userPlay = true;
          this.world.issueCommand(me, { type: 'toggleHoldProd', ids: targets.map(b => b.id) });
          this.sound?.play?.({ type: 'click' });
        }
        e.preventDefault?.();
        return;
      }
      // V117 Alt+Shift+R 全基地受损建筑一键同步抢修；V47 Alt+R 一键残血倒车撤修（不干扰 R 巡逻键位）
      if (e.altKey && e.shiftKey && (k === 'r' || e.code === 'KeyR') && !this.world.observing && !this.world.replaying) {
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'repairAll' });
        e.preventDefault?.();
        return;
      }
      // V208 Alt+Q 一键瞬发子阵营专属战地主动王牌协议（优先定位当前鼠标格或选区前线）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'q' || e.code === 'KeyQ') && !this.world.observing && !this.world.replaying && !this.world.rift) {
        const pt = this.game.mouseTile;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, {
          type: 'doctrineProtocol',
          x: pt ? pt.x + 0.5 : null,
          y: pt ? pt.y + 0.5 : null,
        });
        e.preventDefault?.();
        return;
      }
      if (e.altKey && (k === 'r' || e.code === 'KeyR') && !this.world.observing && !this.world.replaying) {
        const uIds = this.selectedUnits().map(u => u.id);
        if (uIds.length) {
          this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids: uIds });
          this.sound?.play?.({ type: 'select' });
        }
        e.preventDefault?.();
        return;
      }
      // V217 Alt+W 一键剥离伤兵倒车撤修（混编中仅令残血 ≤55% 单位撤修并剔出选区，保留健康主力无缝继续微操；若未选则全图伤兵撤修）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'w' || e.code === 'KeyW') && !this.world.observing && !this.world.replaying) {
        this.peelWoundedRetreat(0.55);
        e.preventDefault?.();
        return;
      }
      // V221 Alt+C 按耐久从低到高轮询定位受损建筑（Shift+Alt+C 或连按自动开启该建筑自修）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'c' || e.code === 'KeyC') && !this.world.observing && !this.world.replaying) {
        this.cycleDamagedBuilding(!!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V225+V279 Alt+B 多基地宏操：轮询全部己方建造厂与 MCV（Shift+Alt+B 全选所有基地核心）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'b' || e.code === 'KeyB') && !this.world.observing && !this.world.replaying) {
        this.cycleBaseYards(true, !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V229 Alt+T 防线炮塔集群宏操：全选在线防线塔点亮全部 3D 射程圈（连按跳转防线重心，Shift+Alt+T 筛选受损/离线塔）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 't' || e.code === 'KeyT') && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastTurretKeyT || 0)) < 420;
        this._lastTurretKeyT = now;
        this.selectDefenseTurrets(!!e.shiftKey, dbl || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V233 Alt+L 战略地标巡检（中立油井/科技卫星站/野战医院/桥梁维修屋优先，Shift+Alt+L 专看未占领地标；支持观战/回放）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'l' || e.code === 'KeyL')) {
        this.cycleStrategicLandmarks(!!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V237 Alt+M 一键选中载兵登陆艇 / 驻军堡垒（连按聚焦，Shift+Alt+M 全选登陆艇+驻军堡垒，配合 D 瞬时抢滩/撤离）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'm' || e.code === 'KeyM') && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastCargoKeyT || 0)) < 420;
        this._lastCargoKeyT = now;
        this.selectLoadedTransportsAndBunkers(!!e.shiftKey, dbl || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V241 Alt+K 一键选中全部 T3 高科精锐/英雄打击群（Shift+Alt+K 仅选英雄与决战旗舰，连按聚焦重心）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'k' || e.code === 'KeyK') && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastApexKeyT || 0)) < 420;
        this._lastApexKeyT = now;
        this.selectApexStrikeForce(!!e.shiftKey, dbl || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V243 Alt+N 紧急防空升空宏操：全选可对空机动部队（Shift+Alt+N 连同在线 SAM/激光塔一并选中可右键联合集火，连按聚焦可见敌机）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'n' || e.code === 'KeyN') && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastAaKeyT || 0)) < 420;
        this._lastAaKeyT = now;
        this.selectAntiAirForce(!!e.shiftKey, dbl || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V249 Alt+V 工程兵专选宏操（Shift+Alt+V 优先仅选空闲工程兵，连按聚焦重心，自动点亮 2.6 格排雷光环）
      if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'v' || e.code === 'KeyV') && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastEngKeyT || 0)) < 420;
        this._lastEngKeyT = now;
        this.selectEngineers(!!e.shiftKey, dbl || !!e.shiftKey);
        e.preventDefault?.();
        return;
      }
      // V117 Shift+Alt+F 一键全选所有己方造兵产线（兵营/战车工厂，统一右键改集结点）；V99 Alt+F 或逗号 [,] 轮询空闲产线
      if (e.altKey && e.shiftKey && (k === 'f' || e.code === 'KeyF') && !this.world.observing && !this.world.replaying) {
        const prods = this.world.buildingsOf(this.world.localSide)
          .filter(b => BUILDINGS[b.type]?.produces?.some(item => !!UNITS[item]));
        if (prods.length) {
          this.clearTabPool();
          this.game.selection = new Set(prods.map(b => b.id));
          this.game.userPlay = true;
          this.sound?.play?.({ type: 'select', heavy: true });
        }
        e.preventDefault?.();
        return;
      }
      // V99 Alt+F 或逗号 [,] 职业微操：轮询选中空闲生产建筑并自动切换建造页（连按两次或 Shift+, 同步跳镜头）
      if (((e.altKey && (k === 'f' || e.code === 'KeyF')) || (!e.ctrlKey && !e.metaKey && !e.altKey && (k === ',' || e.code === 'Comma')))
        && !this.world.observing && !this.world.replaying) {
        const now = performance.now();
        const dbl = (now - (this._lastIdleProdKeyT || 0)) < 420;
        this._lastIdleProdKeyT = now;
        this.cycleIdleProducer(!!e.shiftKey || dbl);
        e.preventDefault?.();
        return;
      }
      // V47 反引号 ` 或 Shift+Space 切换 0.25x 战术子弹时间指挥模式（单人/战役/遭遇战生效）
      if ((k === '`' || e.code === 'Backquote' || (k === ' ' && e.shiftKey)) && !this.world.observing && !this.world.replaying) {
        this.game.onToggleSlowMo?.();
        e.preventDefault?.();
        return;
      }
      const w = this.world;
      const isCamBookmark = e.altKey && (/^[1-4]$/.test(k) || /^Digit[1-4]$/.test(e.code || ''));
      const obsAllowed = ['pause', 'home'].includes(action) || ['m', 'o', 'v', 'n', '[', ']', '=', '+', '-', '_', 'f1', 'f6', 'escape', ' '].includes(k) || isCamBookmark;
      if ((w.observing || w.replaying) && !obsAllowed) return;
      // V137 回放高光上下跳转快捷键 [ / ]
      if (w.replaying && (k === '[' || k === ']')) {
        this.game.onReplayJumpHighlight?.(k === ']' ? 1 : -1);
        e.preventDefault?.();
        return;
      }
      // V80 观战/回放模式专属快捷键 V（切换阵营视野）与 N（跳转战地交火热点），不与正常对局 V/N 键位冲突
      if ((w.spectating || w.replaying) && (k === 'v' || k === 'n')) {
        if (k === 'v') {
          const sides = [null, ...w.sideIds.slice(0, 2)];
          const idx = sides.indexOf(w.observerVision || null);
          w.observerVision = sides[(idx + 1) % sides.length];
          this.sound?.play?.({ type: 'select' });
        } else {
          const spots = [];
          for (const st of w.strikes || []) spots.push({ x: st.x, y: st.y, pri: 3 });
          for (const u of w.entities.values()) {
            if (!u.dead && u.kind === 'unit' && (u.telegraph || u.targetId != null)) {
              spots.push({ x: u.x, y: u.y, pri: u.telegraph ? 2 : 1 });
            }
          }
          for (const a of w.alerts || []) spots.push({ x: a.x, y: a.y, pri: 2 });
          if (spots.length) {
            spots.sort((a, b) => b.pri - a.pri);
            this._hotspotIdx = ((this._hotspotIdx ?? -1) + 1) % spots.length;
            const pick = spots[this._hotspotIdx];
            this.cam.x = pick.x; this.cam.y = pick.y;
            this.game.userCam = true;
            this.sound?.play?.({ type: 'select' });
          }
        }
        e.preventDefault?.();
        return;
      }
      const ids = this.selectedUnits().map(u => u.id);
      if ((this.game.blinkTarget || this.game.novaTarget || this.game.powerTarget)
        && (['attackmove', 'patrol', 'home', 'pause'].includes(action) || k === 'escape')) {
        this.setBlink(false);
        this.setNova(false);
        this.setPowerTarget(null);
        if (k === 'escape') return;
      }
      const noChordMod = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (action && (noChordMod || e._action)) {
        switch (action) {
          case 'heroSkill':
            if (w.rift) {
              // V199: 星核模式若当前选中了非白隼史诗英雄/旗舰（泰坦/天启/林澈/沃尔科夫等），优先释放其 [W] 大招而非吞入白隼相位力场
              const hasUnitHero = this.selectedUnits().some(u => u.type !== 'falcon' && HERO_SKILLS[u.type]);
              if (hasUnitHero) this.castSelectedHeroSkill();
              else this.riftAction('field');
            } else this.castSelectedHeroSkill();
            this.updateCursorState();
            return;
          case 'surge': if (!w.observing) w.issueCommand(w.localSide, { type: 'surge' }); this.updateCursorState(); return;
          case 'attackmove':
            if (ids.length || this.selectedBuildings().some(b => BUILDINGS[b.type]?.produces)) {
              this.clearAimModes();
              this.attackMove = true;
            }
            this.updateCursorState();
            return;
          case 'patrol':
            if (this.selectedUnits().some(u => u.type !== 'harvester')) {
              this.clearAimModes();
              this.patrolMode = true;
              this.updateCursorState();
              return;
            }
            {
              const bs = this.selectedBuildings().filter(b => b.hp < b.maxHp || b.repairSelf);
              if (bs.length) {
                const turningOn = bs.some(b => !b.repairSelf);
                for (const b of bs) w.issueCommand(w.localSide, { type: 'repairBuilding', id: b.id });
                w.messages.push({ side: w.localSide, text: turningOn ? '建筑开始挂机维修（$0.5/HP）' : '已停止维修', ttl: 90 });
                this.game.userPlay = true;
              }
            }
            this.updateCursorState();
            return;
          case 'hold': if (ids.length) w.issueCommand(w.localSide, { type: 'hold', ids }); this.updateCursorState(); return;
          case 'idle': {
            const idle = w.unitsOf(w.localSide).filter(u => u.weapon && (!u.order || u.order.type === 'idle') && (!u.oq || !u.oq.length));
            if (idle.length) {
              this.idleIdx = ((this.idleIdx ?? -1) + 1) % idle.length;
              const pick = idle[this.idleIdx % idle.length];
              this.clearTabPool();
              if (e.shiftKey) this.game.selection.add(pick.id);
              else this.game.selection = new Set([pick.id]);
              this.cam.x = pick.x; this.cam.y = pick.y; this.game.userCam = true;
              this.sound.play({
                type: 'select',
                heavy: !w.unitDef(pick)?.inf,
                unitClass: classifyUnitVoice(pick.type, w.unitDef(pick)),
              });
            }
            this.updateCursorState();
            return;
          }
          case 'superweapon': this.startSuperTarget(); this.updateCursorState(); return;
          case 'stop': w.issueCommand(w.localSide, { type: 'stop', ids: [...ids, ...this.selectedBuildings().map(b => b.id)] }); this.updateCursorState(); return;
          case 'deploy': {
            const allIds = [...ids, ...this.selectedBuildings().map(b => b.id)];
            w.issueCommand(w.localSide, { type: 'deploy', ids: allIds });
            // V111 基地车展开 / 建造厂打包后自动无缝切选新实体，避免玩家二次框选
            if (allIds.length) {
              const idSet = new Set(allIds);
              for (const ent of w.entities.values()) {
                if (ent.side !== w.localSide || ent.dead) continue;
                if ((ent._repackedFrom != null && idSet.has(ent._repackedFrom))
                  || (ent._unpackedFrom != null && idSet.has(ent._unpackedFrom))) {
                  this.game.selection.delete(ent._repackedFrom ?? ent._unpackedFrom);
                  this.game.selection.add(ent.id);
                  delete ent._repackedFrom;
                  delete ent._unpackedFrom;
                }
              }
            }
            this.updateCursorState();
            return;
          }
          case 'tabBuildings': document.querySelector('.tab[data-tab="buildings"]')?.click(); this.updateCursorState(); return;
          case 'tabInfantry': document.querySelector('.tab[data-tab="infantry"]')?.click(); this.updateCursorState(); return;
          case 'tabVehicles': document.querySelector('.tab[data-tab="vehicles"]')?.click(); this.updateCursorState(); return;
          case 'tabTech': document.querySelector('.tab[data-tab="tech"]')?.click(); this.updateCursorState(); return;
          case 'sell': {
            const selBlds = this.selectedBuildings().filter(b => !BUILDINGS[b.type]?.neutral);
            if (selBlds.length === 1) {
              const b = selBlds[0];
              const isLastYard = b.type === 'yard' && w.buildingsOf(w.localSide).filter(x => x.type === 'yard').length <= 1;
              if (isLastYard) {
                const now = performance.now();
                if (this._yardSellConfirmId !== b.id || now - (this._yardSellConfirmT || 0) >= 2500) {
                  this._yardSellConfirmId = b.id;
                  this._yardSellConfirmT = now;
                  w.messages.push({ side: w.localSide, text: '⚠ 确定变卖最后一座建造厂？2.5s 内再按一次变卖键确认（或按 D 打包为 MCV）', ttl: 95 });
                  this.sound?.play?.({ type: 'error' });
                  this.updateCursorState();
                  return;
                }
                this._yardSellConfirmId = null;
              }
              w.issueCommand(w.localSide, { type: 'sell', id: b.id });
              this.game.selection.delete(b.id);
            } else if (selBlds.length > 1) {
              const bulk = selBlds.filter(b => b.type !== 'yard');
              if (bulk.length) {
                w.issueCommand(w.localSide, { type: 'sell', ids: bulk.map(b => b.id) });
                for (const b of bulk) this.game.selection.delete(b.id);
              } else {
                const b = selBlds[0];
                w.issueCommand(w.localSide, { type: 'sell', id: b.id });
                this.game.selection.delete(b.id);
              }
            } else if (ids.length) { w.issueCommand(w.localSide, { type: 'scatter', ids }); }
            this.updateCursorState();
            return;
          }
          case 'pause':
            if (this.game.onTogglePause) this.game.onTogglePause();
            else this.game.paused = !this.game.paused;
            this.updateCursorState();
            return;
          case 'home': {
            if (w.observing) {
              const living = w.sideIds.filter(side => !w.eliminated.has(side) && (w.spectating || w.allied(w.localSide, side)));
              if (!living.length) break;
              this.baseIndex = ((this.baseIndex ?? -1) + 1) % living.length;
              this.focusSeat(living[this.baseIndex]);
            } else this.focusSeat(w.localSide);
            this.updateCursorState();
            return;
          }
        }
      }
      const isDigitKey = /^[1-9]$/.test(k) || /^Digit[1-9]$/.test(e.code || '');
      if (!noChordMod && !isDigitKey && !['escape', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f9'].includes(k)) return;
      switch (k) {
        case 'tab':
          if (w.rift) { e.preventDefault?.(); this.riftAction('nova'); }
          else if (!w.observing && !w.replaying) { e.preventDefault?.(); this.cycleSubgroup(e.shiftKey ? -1 : 1); }
          break;
        case 'z':
          if (w.rift) this.riftAction('blink');
          else if (!w.observing && !w.replaying && ids.length) w.issueCommand(w.localSide, { type: 'smoke', ids });
          break;
        case 'u':
          if (w.rift) this.riftAction('rally');
          else if (!w.observing && !w.replaying && ids.length) {
            const hasArmor = this.selectedUnits().some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
            if (hasArmor) {
              const next = !this.reverseMode;
              this.clearAimModes();
              this.reverseMode = next;
              this.updateCursorState();
            }
          } else if (!w.observing && !w.replaying) {
            const bIds = this.selectedBuildings().map(b => b.id);
            if (bIds.length) {
              this.game.userPlay = true;
              w.issueCommand(w.localSide, { type: 'togglePower', ids: bIds });
            }
          }
          break;
        case 'j': this.riftAction('pilot'); break;
        case 'l':
          if (w.rift) this.riftAction('placeNearBase');
          else if (!w.observing && !w.replaying && w.sides[w.localSide]?.placing) w.issueCommand(w.localSide, { type: 'placeNearBase' });
          break;
        case 'i': { // 选中空闲采矿车
          const harvs = w.unitsOf(w.localSide).filter(u => u.type === 'harvester' && u.harvest?.state === 'idle' && !u.path);
          if (harvs.length) {
            this.clearTabPool();
            if (e.shiftKey) harvs.forEach(u => this.game.selection.add(u.id));
            else this.game.selection = new Set(harvs.map(u => u.id));
            this.sound.play({ type: 'select' });
          }
          break;
        }
        case 'y': { // V126 Y 全选全部作战单位 / Shift+Y 仅选空闲待命战力（不拉走巡逻/护航/驻防部队；双击聚焦主力）
          this.selectArmyUnits({ idleOnly: !!e.shiftKey });
          break;
        }
        case 'o': { // V76 最高指挥官风格：O 键一键切换「战术近景 ↔ 高空战略全图图标视角」
          this.game.userCam = true;
          if (this.cam.dist >= 44) {
            this.cam.dist = this._savedCamDist || 22;
          } else {
            this._savedCamDist = this.cam.dist;
            this.cam.dist = 56;
          }
          this.sound?.play?.({ type: 'select' });
          break;
        }
        case 'm': {
          this.sound.unlock();
          const nextMuted = !this.sound.settings.muted;
          this.sound.setSetting('muted', nextMuted);
          const muteChk = typeof document !== 'undefined' ? document.getElementById('muteChk') : null;
          if (muteChk) muteChk.checked = nextMuted;
          this.game.syncSoundButton?.();
          w.messages.push({
            side: w.localSide,
            text: nextMuted ? '🔇 音频已静音（按 M 恢复）' : '🔊 音频已恢复',
            ttl: 75,
          });
          break;
        }
        case '=': case '+': if (!this.game.isLan) this.game.speedIdx = Math.min(this.game.SPEEDS.length - 1, this.game.speedIdx + 1); break;
        case '-': case '_': if (!this.game.isLan) this.game.speedIdx = Math.max(0, this.game.speedIdx - 1); break;
        case 'f1': // P2-10 游戏内帮助面板（进阶操作教学常驻游戏内）
          this.game.toggleTechTree?.(false);
          document.getElementById('helpPanel')?.classList.toggle('hidden');
          e.preventDefault();
          break;
        case 'f6': { // V95/V199 交互式阵营科技树面板：若科技树已打开则优先关闭，绝不隔着弹窗静默锁定战术抉择
          const techEl = typeof document !== 'undefined' ? document.getElementById('techTreePanel') : null;
          const techOpen = !!(techEl && !techEl.classList.contains('hidden'));
          if (techOpen) {
            e.preventDefault?.();
            this.game.toggleTechTree?.(false);
            break;
          }
          const opts = !w.observing && !w.replaying ? w.rewards?.pendingChoice?.options : null;
          if (opts?.[1]) {
            e.preventDefault?.();
            w.issueCommand(w.localSide, { type: 'pickChoice', id: opts[1].id });
            break;
          }
          document.getElementById('helpPanel')?.classList.add('hidden');
          this.game.toggleTechTree?.();
          e.preventDefault?.();
          break;
        }
        case 'f2': case 'f3': case 'f4': {
          e.preventDefault?.();
          const idx = Number(k.slice(1)) - 2;
          if (w.rift) {
            const pending = w.rift.pendingModule?.[w.localSide];
            if (pending?.choices?.[idx]) w.issueCommand(w.localSide, { type: 'pickModule', id: pending.choices[idx] });
          } else if (idx < 3) {
            this.startPowerTarget(idx);
          }
          break;
        }
        case 'f5': case 'f7': {
          const opts = w.rewards?.pendingChoice?.options;
          const idx = Number(k.slice(1)) - 5;
          if (opts?.[idx]) {
            e.preventDefault?.();
            w.issueCommand(w.localSide, { type: 'pickChoice', id: opts[idx].id });
          }
          break;
        }
        case 'f9':
          e.preventDefault?.();
          if (e.shiftKey) this.game.onQuickLoad?.();
          else this.game.onQuickSave?.();
          break;
        case 'escape':
          if (typeof document !== 'undefined' && !document.getElementById('techTreePanel')?.classList.contains('hidden')) {
            this.game.toggleTechTree?.(false);
            break;
          }
          if (typeof document !== 'undefined' && !document.getElementById('helpPanel')?.classList.contains('hidden')) {
            document.getElementById('helpPanel')?.classList.add('hidden');
            break;
          }
          if (!w.observing && w.sides[w.localSide]?.placing) w.issueCommand(w.localSide, { type: 'cancelPlace' });
          this.clearAimModes();
          this.updateCursorState();
          this.reverseMode = false;
          this.forceFireMode = false;
          if (typeof document !== 'undefined') document.getElementById('settings')?.classList.add('hidden'); // 顺手收起设置面板
          break;
        case ' ': { // V121+V193 空格：回放模式直接暂停/继续，实战模式智能空间去重巡检多线警报环
          if (w.replaying && !e.shiftKey) {
            this.game.paused = !this.game.paused;
            const rpBtn = typeof document !== 'undefined' ? document.getElementById('rpPlayBtn') : null;
            if (rpBtn) rpBtn.textContent = this.game.paused ? '▶' : '⏸';
            e.preventDefault();
            break;
          }
          const spots = collectDistinctAlerts(w.alerts, alert => w.spectating || w.allied(w.localSide, alert.side), 10, 5);
          if (spots.length) {
            const now = performance.now();
            const burst = (now - (this._lastAlertSpaceT || 0)) < 2200;
            this._lastAlertSpaceT = now;
            this.alertCycle = burst ? ((this.alertCycle ?? 0) + 1) % spots.length : 0;
            const a = spots[this.alertCycle];
            this.cam.x = a.x; this.cam.y = a.y;
            this.game.userCam = true;
            this.game.minimap?.pingFocus?.(a.x, a.y, '#ff6e52');
          }
          e.preventDefault();
          break;
        }
        default: {
          // 兼容真实键盘 Shift/Alt+1..9（e.key 为 '!'/'@'/'¡'... 而 e.code 恒为 'Digit1'..'Digit9'）
          const digit = /^[1-9]$/.test(k) ? k : (/^Digit([1-9])$/.test(e.code || '') ? e.code.slice(5) : '');
          if (digit) {
            if (e.altKey && ['1', '2', '3', '4'].includes(digit)) {
              // PR #42 职业 RTS 镜头位置书签（Shift/Ctrl+Alt+1..4 保存当前视角，Alt+1..4 瞬移回访，含观战/回放模式）
              if (e.shiftKey || e.ctrlKey || e.metaKey) {
                this.camBookmarks[digit] = { x: this.cam.x, y: this.cam.y };
                if (this.game) this.game.camBookmarks = this.camBookmarks;
                w.messages.push({ side: w.localSide, text: `📍 已保存镜头书签 #${digit}（按 Alt+${digit} 瞬移）`, ttl: 120 });
                this.sound?.play?.({ type: 'select' });
              } else if (this.camBookmarks[digit]) {
                const bm = this.camBookmarks[digit];
                this.cam.x = bm.x;
                this.cam.y = bm.y;
                this.game.userCam = true;
                this.game.minimap?.pingFocus?.(bm.x, bm.y, '#ffd85e');
                this.sound?.play?.({ type: 'select' });
              } else {
                w.messages.push({ side: w.localSide, text: `📍 镜头书签 #${digit} 未设（Shift+Alt+${digit} 保存当前视角）`, ttl: 110 });
              }
              e.preventDefault?.();
            } else if (e.ctrlKey || e.metaKey) {
              // V73: Ctrl+1..9 编队（支持建筑与部队）；Ctrl+Shift+1..9 夺取编队（从原编队剥离再归入新队）
              this.bindControlGroup(digit, { append: false, steal: !!e.shiftKey });
              e.preventDefault?.();
            } else if (e.shiftKey) {
              // PR #39+V73 职业 RTS Shift+1..9：将当前选中增援部队或生产建筑无损追加合并进编队
              this.bindControlGroup(digit, { append: true, steal: false });
              e.preventDefault?.();
            } else {
              this.selectControlGroup(digit, false);
            }
          }
        }
      }
      this.updateCursorState();
      // 命令类按键 = 玩家接管（演示模式停止自动化）
      if (['a', 'r', 'g', 'f', 'i', 's', 'd', 'x', 't', 'y', 'v', 'w'].includes(k) || /^[1-9]$/.test(k)) this.game.userPlay = true;
    } else {
      this.keys.delete(k);
    }
  }

  // V126+V145+V148+V274 全军 / 空闲兵 / 空天机群(+Shift 空闲机群) / 火炮特种(+Shift 专选火炮)一键集结
  selectArmyUnits({ idleOnly = false, airOnly = false, siegeOnly = false, artilleryOnly = false } = {}) {
    const w = this.world, me = w.localSide;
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
    this.clearTabPool();
    this.game.selection = new Set(picked.map(u => u.id));
    this.game.userPlay = true;
    this.sound?.play?.({
      type: 'select',
      heavy: picked.some(u => !w.unitDef(u)?.inf),
      unitClass: pickGroupVoiceClass(picked, u => w.unitDef(u)),
    });
    const now = performance.now();
    const key = artilleryOnly ? 'artillery' : (siegeOnly ? 'siege' : (airOnly ? (idleOnly ? 'airIdle' : 'air') : (idleOnly ? 'idle' : 'all')));
    if (this._lastArmyKey === key && now - (this._lastArmyKeyT || 0) < 420) {
      const cx = picked.reduce((s, u) => s + u.x, 0) / picked.length;
      const cy = picked.reduce((s, u) => s + u.y, 0) / picked.length;
      this.cam.x = cx; this.cam.y = cy;
      this.game.userCam = true;
      this.game.minimap?.pingFocus?.(cx, cy, (siegeOnly || artilleryOnly) ? '#ffd858' : airOnly ? '#70f4ff' : '#66f2ff');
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
    this._lastArmyKey = key;
    this._lastArmyKeyT = now;
    this.updateCursorState();
    return true;
  }

  // PR #33 职业 RTS Tab 混编兵种循环切换（按战术优先级：英雄 > 旗舰 > 架设火炮 > 工程/特种 > 主战装甲 > 步兵；循环末尾自动还原整编！）
  cycleSubgroup(dir = 1) {
    const w = this.world;
    const me = w.localSide;
    const cur = this.selectedUnits();
    if (!cur.length) return false;
    const livePool = (this._tabPool || [])
      .map(id => w.entities.get(id))
      .filter(u => u && !u.dead && u.kind === 'unit' && u.side === me);
    const poolIds = new Set(livePool.map(u => u.id));
    const curInPool = livePool.length > 0 && cur.every(u => poolIds.has(u.id));
    const pool = curInPool ? livePool : cur;
    const priority = u => {
      if (UNITS[u.type]?.uniqueHero) return 0;
      if (HERO_SKILLS[u.type]) return 1;
      if (UNIT_SKILLS.siege.units.includes(u.type)) return 2;
      if (u.type === 'engineer' || u.type === 'hovercraft' || u.type === 'sniper' || u.type === 'flamer') return 3;
      if (!UNITS[u.type]?.inf) return 4;
      return 5;
    };
    const types = [...new Set(pool.map(u => u.type))]
      .sort((a, b) => priority({ type: a }) - priority({ type: b }) || a.localeCompare(b));
    if (types.length < 2) return false;
    if (!curInPool) {
      this._tabPool = pool.map(u => u.id);
      this._tabTypeIdx = -1;
    }
    const curIdx = this._tabTypeIdx ?? -1;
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
      this._tabTypeIdx = -1;
      this.game.selection = new Set(pool.map(u => u.id));
    } else {
      this._tabTypeIdx = nextIdx;
      const pickedType = types[nextIdx];
      this.game.selection = new Set(pool.filter(u => u.type === pickedType).map(u => u.id));
    }
    const selNow = this.selectedUnits();
    if (selNow.length) {
      this.sound.play({
        type: 'select',
        heavy: selNow.some(u => !w.unitDef(u)?.inf),
        unitClass: pickGroupVoiceClass(selNow, u => w.unitDef(u)),
      });
    }
    this.updateCursorState();
    return true;
  }

  // V99 职业微操宏快捷键 [,] / [Alt+F]：不打断前线视野轮询空闲产线并切至对应建造页（连按两次或 Shift+, 跳镜定位）
  cycleIdleProducer(panCamera = false) {
    const w = this.world;
    if (!w || w.winner || w.observing || w.replaying) return null;
    const me = w.localSide;
    const PRIO = { factory: 0, barracks: 1, yard: 2, radar: 3 };
    const TAB_OF = { factory: 'vehicles', barracks: 'infantry', yard: 'buildings', radar: 'tech' };
    const idle = w.buildingsOf(me)
      .filter(b => !b.dead && !b.poweredOff && Object.hasOwn(PRIO, b.type) && !(b.queue?.length > 0) && !(b.type === 'yard' && w.sides[me]?.placing))
      .sort((a, b) => PRIO[a.type] - PRIO[b.type] || a.id - b.id);
    if (!idle.length) {
      w.messages.push({
        side: me,
        text: isEn() ? '✓ All production facilities active — macro on point!' : '✓ 全部产线满负荷运转中！',
        ttl: 90,
      });
      return null;
    }
    this._idleProdIdx = ((this._idleProdIdx ?? -1) + 1) % idle.length;
    const pick = idle[this._idleProdIdx];
    this.clearTabPool();
    this.game.selection = new Set([pick.id]);
    const tab = TAB_OF[pick.type];
    if (tab && typeof document !== 'undefined') {
      document.querySelector(`.tab[data-tab="${tab}"]`)?.click();
    }
    if (panCamera) {
      this.cam.x = pick.x;
      this.cam.y = pick.y;
      this.game.userCam = true;
    }
    this.sound?.play?.({ type: 'select', heavy: true });
    this.updateCursorState();
    return pick;
  }

  // 光标状态：攻击移动/巡逻/指向敌人时用红色攻击光标；超武/技能瞄准用十字光标
  updateCursorState() {
    const armed = this.selectedUnits().some(u => u.weapon);
    const intentCur = this.game.smartIntent?.cursor;
    const attacking = this.superTarget || this.attackMove || this.patrolMode || this.forceFireMode || (armed && this.hoverEnemy) || intentCur === 'attack';
    this.cv.classList.toggle('cursor-attack', !!attacking);
    this.cv.classList.toggle('cursor-super', !!this.superTarget || !!this.game.powerTarget || this.game.blinkTarget || this.game.novaTarget || intentCur === 'special');
    if (this.game) this.game.aimCursor = !!(this.attackMove || this.patrolMode || this.reverseMode || this.forceFireMode);
  }

  updateCamera(dt) {
    const me = this.world.localSide;
    if (this.game.blinkTarget && (this.game.paused || this.world.winner || !this.world.rift?.pilots[me]?.unit)) this.setBlink(false);
    if (this.game.novaTarget && (this.game.paused || this.world.winner || !this.world.rift?.pilots[me]?.unit || this.world.rift.charge[me] < RIFT.nova.maxCharge)) this.setNova(false);
    if (this.game.powerTarget && (this.game.paused || this.world.winner || !canCastPower(this.world, me, this.game.powerTarget).ok)) this.setPowerTarget(null);
    // Q/E 旋转视角
    if (this.keys.has('q')) { this.cam.yaw += dt * 1.8; this.game.userCam = true; }
    if (this.keys.has('e')) { this.cam.yaw -= dt * 1.8; this.game.userCam = true; }

    const speedMul = this.game.camSpeed ?? 1.0;
    const speed = 16 * speedMul * dt * (this.cam.dist / 26);
    // 屏幕方向 → 地面方向（随 yaw 旋转）
    const fx = -Math.sin(this.cam.yaw), fy = -Math.cos(this.cam.yaw); // 前
    const rx = -fy, ry = fx;                                          // 右
    let mx = 0, my = 0;
    if (this.keys.has('arrowup')) { mx += fx; my += fy; }
    if (this.keys.has('arrowdown')) { mx -= fx; my -= fy; }
    if (this.keys.has('arrowleft')) { mx -= rx; my -= ry; }
    if (this.keys.has('arrowright')) { mx += rx; my += ry; }
    // 边缘滚动（框选/中键拖屏中或玩家在设置中关闭时禁用）
    const edgeOn = this.game.edgeScroll !== false;
    if (edgeOn && this.renderer && this.mouse.inside && !this.dragStart && !this.panDrag && !this.game.blinkTarget && !this.game.novaTarget) {
      const m = 26;
      if (this.mouse.x < m) { mx -= rx; my -= ry; }
      if (this.mouse.x > this.renderer.vw - m) { mx += rx; my += ry; }
      if (this.mouse.y < m) { mx += fx; my += fy; }
      if (this.mouse.y > this.renderer.vh - m) { mx -= fx; my -= fy; }
    }
    if (mx || my) {
      this.game.userCam = true; // 用户接管相机（演示模式停止自动跟随）
      const len = Math.hypot(mx, my) || 1;
      this.clampCam(this.cam.x + (mx / len) * speed, this.cam.y + (my / len) * speed);
    }
  }
}
