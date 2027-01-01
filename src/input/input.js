// Red Alert L4 Input Controller — Pointer, Drag Box, Formation Drag, Touch, Minimap & Camera
// Delegates tactical selection shortcuts to selectionShortcuts.js and keyboard routing to hotkeyRouter.js.

import { T, UNITS, BUILDINGS, WEAPONS, RIFT, HERO_SKILLS, TICK_RATE } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { bridgeAt } from '../sim/terrainOps.js';
import { computeFormationSlots } from '../sim/formation.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { isHijackableChassis, canHijackTarget } from '../sim/tricks.js';
import { resolveSmartIntent } from '../sim/tacticalUx.js';
import { isEn } from '../i18n/i18n.js';
import { isHarvester, isCommandHub, isEngineer, isVehicleProducer, isRefinery, canOverchargeTarget, classifyUnitVoice, pickGroupVoiceClass, UNIT_FLY_Y, BUILDING_TOP_Y } from '../data/entityTraits.js';
import * as sel from "./selectionShortcuts.js";
import { onKey as routeHotkey } from "./hotkeyRouter.js";
import { createControlGroupManager, computeCameraPanWorldDelta } from "../engine/rtsSelectionInput.js";
import { triggerHaptic } from '../platform/runtime.js';
import * as touch from "./touchController.js";

export {
  collectDistinctAlerts,
  DEFENSE_TURRET_TYPES,
  STRATEGIC_LANDMARK_TYPES,
  HERO_FLAGSHIP_TYPES,
  APEX_STRIKE_TYPES,
} from "./selectionShortcuts.js";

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
    this.groupMgr = createControlGroupManager({ groups: this.groups, doubleTapMs: 350 });
    this.camBookmarks = {};
    if (game) game.camBookmarks = this.camBookmarks;
    this.dragStart = null;
    this.rightDrag = null;
    this.pingDrag = null;
    this.touchMode = 'pan';       // 触控默认单指滑屏 + 轻点直攻/直移；长按 220ms 拖动即自由拉框，或切 'box' 模式
    this.touchBoxLocked = false;
    this.touchAddMode = false;    // 移动端「+加选」模式：连续点选或多次拉框自动累加部队不清空已选
    this._touchInertia = null;    // 单指滑屏松手惯性速度 {vx, vy}（tiles/s）
    this.onTouchModeChange = null;
    this.mouse = game.blinkPointer = { x: 0, y: 0, inside: false };
    this.selboxEl = document.getElementById('selbox');
    this.pingWheelEl = document.getElementById('pingWheel');
    this.smartIntentEl = document.getElementById('smartIntent');

    canvas.addEventListener('contextmenu', this._ctxMenu = e => e.preventDefault());
    // 中键拖拽或 Space+左键拖拽平移视角（适配无中键的 Mac 触控板，右键保持战术命令）
    canvas.addEventListener('mousedown', this._onMd = e => {
      if (e.button === 1 || (e.button === 0 && this.keys.has(' '))) {
        if (!this.renderer) return;
        e.preventDefault();
        if (e.button === 0) this._spacePanned = true;
        this.panDrag = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, btn: e.button };
        this.renderer?.cancelCameraFocus?.();
        this.game.userCam = true;
        return;
      }
      this.onDown(e);
    });
    window.addEventListener('mousemove', this._onPanMove = e => {
      if (this.panDrag) {
        const delta = computeCameraPanWorldDelta(
          e.clientX - this.panDrag.x,
          e.clientY - this.panDrag.y,
          this.cam.yaw,
          this.cam.dist,
          this.renderer.vw,
          1.1,
        );
        this.clampCam(this.panDrag.cx + delta.dx, this.panDrag.cy + delta.dy);
        this.renderer?.snapCamera?.();
      }
    });
    window.addEventListener('mouseup', this._onPanUp = e => {
      if (this.panDrag && (e.button === this.panDrag.btn || e.button === 1)) this.panDrag = null;
    });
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
      this.keys.clear(); this._spacePanned = false; this.panDrag = this.rightDrag = null;
      this.cancelTouch({ keepAim: true });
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
    this.cancelTouch();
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
    const combatUnits = this.selectedUnits().filter(u => !isHarvester(u));
    if (!combatUnits.length) return false;
    const ids = combatUnits.map(u => u.id);
    w.issueCommand(w.localSide, { type: 'attackmove', ids, x: wx, y: wy, queued: !!queued, matchSpeed: !!matchSpeed });
    this.game.markers?.push?.({ x: wx, y: wy, type: 'attack', ttl: 30, max: 30 });
    this.sound?.play?.({ type: 'order' });
    return true;
  }

  // V257 Alt+J / Shift+Alt+J 全图重伤作战单位急救宏操（跨战线秒选全图 <55% HP 伤兵，优先王牌/英雄与最低血线锁镜；Shift+Alt+J 一键全军伤兵倒车撤修）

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

  // 拾取：优先最近的单位，其次建筑（radiusMul > 1 用于触控防误触扩圈）
  pickAt(wx, wy, radiusMul = 1) {
    let unit = null, bestD = Infinity;
    const w = this.world;
    for (const u of w.entities.values()) {
      if (u.kind !== 'unit' || !visibleToPlayer(w, u)) continue;
      const d = Math.hypot(u.x - wx, u.y - wy);
      const baseR = ['falcon', 'titan', 'apoc', 'kirov', 'carrier'].includes(u.type) ? 1.15 : .65;
      const pickR = baseR * radiusMul;
      if (d < bestD && d < pickR) { bestD = d; unit = u; }
    }
    if (unit) return unit;
    const building = w.buildingAt(Math.floor(wx), Math.floor(wy));
    return visibleToPlayer(w, building) ? building : null;
  }

  // 移动端真 3D 屏幕空间触控拾取（精准命中高空飞艇/航母与 1×1 炮塔，远焦防误吸敌，混战优先锁敌防误清编队）
  pickAtScreen(px, py, { minPx = 28, preferHostile = false } = {}) {
    const w = this.world;
    if (!w) return null;
    const probe = this.projectEntityToScreen({ x: this.cam?.x ?? 0, y: this.cam?.y ?? 0, kind: 'unit', type: 'rifle' });
    if (!probe) { const t = this.s2t(px, py); return this.pickAt(t.x, t.y, 1.85); }
    const me = w.localSide;
    const vw = this.renderer?.vw || this.cv?.clientWidth || 800;
    const pxPerTile = Math.max(8, vw / Math.max(10, (this.cam?.dist || 28) * 1.15));
    const effMin = Math.min(minPx, Math.max(14, pxPerTile * 1.35));
    let bestHostile = null, bestHostileScore = Infinity;
    let bestAny = null, bestAnyScore = Infinity;
    for (const e of w.entities.values()) {
      if (e.dead || !visibleToPlayer(w, e)) continue;
      const p = this.projectEntityToScreen(e);
      if (!p || !p.visible) continue;
      const d = Math.hypot(p.x - px, p.y - py);
      let r;
      if (e.kind === 'unit') {
        const big = ['falcon', 'titan', 'apoc', 'kirov', 'carrier', 'gunship'].includes(e.type);
        r = Math.max(big ? effMin + 6 : effMin, (big ? 1.15 : 0.72) * pxPerTile);
      } else {
        const def = BUILDINGS[e.type];
        const span = def ? Math.max(def.w || 1, def.h || 1) : 1;
        r = Math.max(effMin + 3, span * 0.58 * pxPerTile);
      }
      if (d > r) continue;
      const score = d + (e.kind === 'building' ? 6 : 0);
      const isHostile = w.hostile(me, e.side) || (e.kind === 'building' && BUILDINGS[e.type]?.explosiveTrap);
      if (isHostile && score < bestHostileScore) { bestHostileScore = score; bestHostile = e; }
      if (score < bestAnyScore) { bestAnyScore = score; bestAny = e; }
    }
    if (preferHostile && bestHostile && bestHostileScore <= bestAnyScore + 14) return bestHostile;
    return bestAny;
  }

  // 3D 透视世界坐标 → 画布像素投影（真实采用 UNIT_FLY_Y / BUILDING_TOP_Y 修复斜视角框选漏兵与高空单位点选错位）
  projectEntityToScreen(entity) {
    const ren = this.renderer;
    if (!ren || !entity) return null;
    const vw = ren.vw || this.cv?.clientWidth || 0;
    const vh = ren.vh || this.cv?.clientHeight || 0;
    if (!(vw > 0 && vh > 0)) return null;
    const gY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(entity.x, entity.y)) : 0;
    let altY = gY + 0.35;
    if (entity.kind === 'unit' && UNITS[entity.type]?.fly) {
      altY = gY + (UNIT_FLY_Y[entity.type] ?? 2.0);
    } else if (entity.kind === 'building') {
      altY = gY + Math.min(1.6, (BUILDING_TOP_Y[entity.type] ?? 1.0) * 0.42);
    }
    if (typeof ren.worldToScreen === 'function') {
      return ren.worldToScreen(entity.x, altY, entity.y);
    }
    const camCtrl = ren.camCtrl || ren._ensureCamCtrl?.();
    if (camCtrl && typeof camCtrl.worldToScreen === 'function' && ren.cam3) {
      return camCtrl.worldToScreen(entity.x, altY, entity.y, vw, vh, ren.cam3);
    }
    return null;
  }

  deploySelected(explicitIds = null) {
    const w = this.world;
    if (!w || w.observing || w.replaying || w.winner) return false;
    const me = w.localSide;
    const ids = Array.isArray(explicitIds) && explicitIds.length
      ? explicitIds
      : [...this.selectedUnits().map(u => u.id), ...this.selectedBuildings().map(b => b.id)];
    if (!ids.length) return false;
    const ok = w.issueCommand(me, { type: 'deploy', ids });
    // MCV ↔ 建造厂展开/收车自动无缝接管选区（cmdDeploy 返回 undefined，按 ok !== false 触发）
    if (ok !== false) {
      const nextSel = new Set();
      for (const id of this.game.selection) {
        const e = w.entities.get(id);
        if (e && !e.dead) { nextSel.add(id); continue; }
        for (const cand of w.entities.values()) {
          if (!cand.dead && cand.side === me && (cand._unpackedFrom === id || cand._repackedFrom === id)) nextSel.add(cand.id);
        }
      }
      if (nextSel.size) this.game.selection = nextSel;
    }
    return ok !== false;
  }

  setTouchMode(mode, { lock = false } = {}) {
    const next = mode === 'box' ? 'box' : 'pan';
    this.touchMode = next;
    this.touchBoxLocked = next === 'box' ? !!lock : false;
    this.onTouchModeChange?.(this.touchMode, this.touchBoxLocked, this.touchAddMode);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fw:touchmode', { detail: { mode: this.touchMode, locked: this.touchBoxLocked, addMode: this.touchAddMode } }));
    }
    return this.touchMode;
  }

  setTouchAddMode(on) {
    this.touchAddMode = !!on;
    this.onTouchModeChange?.(this.touchMode, this.touchBoxLocked, this.touchAddMode);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fw:touchmode', { detail: { mode: this.touchMode, locked: this.touchBoxLocked, addMode: this.touchAddMode } }));
    }
    return this.touchAddMode;
  }

  // 移动端 1 键选中当前屏幕内全部可见作战部队（无作战兵时选屏内己方单位）
  selectScreenCombatUnits({ additive = false } = {}) {
    const w = this.world;
    if (!w || w.observing || w.replaying) return 0;
    const me = w.localSide;
    const visible = w.unitsOf(me).filter(u => !u.dead && this.onScreen(u));
    const combat = visible.filter(u => u.weapon && !isHarvester(u));
    const list = combat.length ? combat : visible;
    if (!list.length) return 0;
    if (!additive && !this.touchAddMode) this.game.selection.clear();
    this.clearTabPool();
    for (const u of list) this.game.selection.add(u.id);
    this.game.userPlay = true;
    this.sound?.play?.({
      type: 'select',
      heavy: list.some(u => !w.unitDef(u)?.inf),
      unitClass: pickGroupVoiceClass(list, u => w.unitDef(u)),
    });
    return list.length;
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
      if (this.selboxEl) this.selboxEl.style.display = 'none';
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
      if (this.selboxEl) this.selboxEl.style.display = 'none';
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
      if (this.selboxEl) this.selboxEl.style.display = 'none';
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
      this._touchInertia = null; this.renderer?.cancelCameraFocus?.();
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
          if (game.novaTarget && Math.hypot(u.x - this.cam.x, u.y - this.cam.y) > this.cam.dist * .5) { this.cam.x = u.x; this.cam.y = u.y; this.renderer?.cancelCameraFocus?.(); game.userCam = true; }
        } else this.sound.play({ type: 'error' });
      } else if (action === 'blink' && !u.anchor && w.tickCount >= u.blinkReady) {
        this.setBlink(!game.blinkTarget);
        if (game.blinkTarget && Math.hypot(u.x - this.cam.x, u.y - this.cam.y) > this.cam.dist * .5) { this.cam.x = u.x; this.cam.y = u.y; this.renderer?.cancelCameraFocus?.(); game.userCam = true; }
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
      // A 攻击移动模式（Shift=排队追加，不退出模式）；点到具体敌人=点名攻击；点完整桥=炸桥；选中生产建筑=设攻移集结点
      if (this.attackMove) {
        const units = this.selectedUnits();
        const ids = units.map(u => u.id);
        if (ids.length) {
          const foe = e._touch ? this.pickAtScreen(px, py, { preferHostile: true }) : this.pickAt(t.x, t.y);
          const br = !foe ? bridgeAt(w, t.x, t.y, 0.7) : null;
          if (foe && !w.allied(me, foe.side)) {
            w.issueCommand(me, { type: 'attack', ids, targetId: foe.id, queued: e.shiftKey });
          } else if (br && br.destructible && !br.broken && units.some(u => u.weapon)) {
            w.issueCommand(me, { type: 'attackBridge', ids, bridgeId: br.id, queued: e.shiftKey });
          } else {
            w.issueCommand(me, { type: 'attackmove', ids, x: t.x, y: t.y, queued: e.shiftKey });
          }
          this.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
        } else {
          this.rightCommand(t.x, t.y, e.shiftKey);
        }
        if (!e.shiftKey) { this.attackMove = false; this.updateCursorState(); }
        return;
      }
      // R 巡逻模式：左键定第二点（Shift=排队追加）
      if (this.patrolMode) {
        const ids = this.selectedUnits().filter(u => !isHarvester(u)).map(u => u.id);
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
    if (this.game.paused || w.observing || w.replaying || w.winner) return false;
    if (mods.alt) {
      const foeNear = [...w.entities.values()].some(e => !e.dead && w.hostile(me, e.side) && Math.hypot(e.x - wx, e.y - wy) < 6);
      w.issueCommand(me, { type: 'ping', kind: foeNear ? 'attack' : 'rally', x: wx, y: wy });
      this.game.userPlay = true;
      return true;
    }
    if (this.game.blinkTarget || this.game.novaTarget) {
      const isNova = !!this.game.novaTarget;
      this.game.userPlay = true;
      const ok = w.issueCommand(me, { type: isNova ? 'nova' : 'blink', x: wx, y: wy });
      if (ok !== false) { this.game.markers.push({ x: wx, y: wy, type: isNova ? 'attack' : 'move', ttl: 34, max: 34 }); this.game.minimap?.pingFocus?.(wx, wy, '#66f2ff'); triggerHaptic(isNova ? 'heavy' : 'command'); isNova ? this.setNova(false) : this.setBlink(false); this.updateCursorState(); } else triggerHaptic('warning');
      return true;
    }
    if (this.game.superTargeting) {
      this.game.userPlay = true;
      const ok = w.issueCommand(me, { type: 'superstrike', x: wx, y: wy });
      if (ok !== false) { this.game.markers.push({ x: wx, y: wy, type: 'attack', ttl: 40, max: 40 }); this.game.minimap?.pingFocus?.(wx, wy, '#ff6852'); triggerHaptic('heavy'); this._clearSuperTarget(); this.updateCursorState(); } else triggerHaptic('warning');
      return true;
    }
    if (this.game.powerTarget) {
      const pid = this.game.powerTarget;
      this.game.userPlay = true;
      const ok = w.issueCommand(me, { type: 'power', power: pid, x: wx, y: wy });
      if (ok !== false) {
        this.game.markers.push({ x: wx, y: wy, type: 'attack', ttl: 36, max: 36 });
        this.game.minimap?.pingFocus?.(wx, wy, '#66f2ff');
        triggerHaptic('command');
        this.setPowerTarget(null);
        this.updateCursorState();
      } else triggerHaptic('warning');
      return true;
    }
    if (this.reverseMode) {
      const uIds = this.selectedUnits().map(u => u.id);
      if (uIds.length) {
        this.game.userPlay = true;
        w.issueCommand(me, { type: 'reverse', ids: uIds, x: wx, y: wy, queued: !!mods.shift });
        this.game.markers.push({ x: wx, y: wy, type: 'move', ttl: 30, max: 30 });
        this.game.minimap?.pingFocus?.(wx, wy, '#66f2ff');
        triggerHaptic('command');
        if (!mods.shift) { this.reverseMode = false; this.updateCursorState(); }
        return true;
      }
      this.reverseMode = false; this.updateCursorState();
    }
    if (this.forceFireMode) {
      const uIds = this.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly).map(u => u.id);
      if (uIds.length) {
        this.game.userPlay = true;
        w.issueCommand(me, { type: 'forceFire', ids: uIds, x: wx, y: wy, queued: !!mods.shift });
        this.game.markers.push({ x: wx, y: wy, type: 'attack', ttl: 30, max: 30 });
        this.game.minimap?.pingFocus?.(wx, wy, '#ff7d52');
        triggerHaptic('command');
        if (!mods.shift) { this.forceFireMode = false; this.updateCursorState(); }
        return true;
      }
      this.forceFireMode = false; this.updateCursorState();
    }
    if (this.attackMove || this.patrolMode) {
      this.game.userPlay = true;
      const ok = this.rightCommand(wx, wy, !!mods.shift, !!mods.ctrl);
      if (ok !== false) { this.game.minimap?.pingFocus?.(wx, wy, '#ff7d52'); triggerHaptic('command'); return true; }
      this.attackMove = this.patrolMode = false; this.updateCursorState();
      return false;
    }
    return false;
  }

  rightCommand(wx, wy, queued = false, matchSpeed = false, explicitTarget = null) {
    const w = this.world, me = w.localSide;
    if (w.observing || w.replaying) return false;
    const units = this.selectedUnits();
    const buildings = this.selectedBuildings();
    if (!units.length && !buildings.length) return false;

    // 只选中建筑：V112 防御塔右键敌军/易爆油罐手动锁定集火；兵营/车厂/机场设集结点（排除建造厂）
    if (!units.length && buildings.length) {
      let set = 0;
      const rallyTarget = explicitTarget || this.pickAt(wx, wy);
      const turrets = buildings.filter(b => b.weapon);
      const isHostileTarget = rallyTarget && !rallyTarget.dead
        && (w.hostile(me, rallyTarget.side) || (rallyTarget.kind === 'building' && BUILDINGS[rallyTarget.type]?.explosiveTrap));
      if (turrets.length && isHostileTarget) {
        const locked = w.issueCommand(me, { type: 'turretFocus', ids: turrets.map(b => b.id), targetId: rallyTarget.id });
        if (locked) {
          this.game.markers.push({ x: rallyTarget.x, y: rallyTarget.y, type: 'attack', ttl: 30, max: 30 });
          if (this.attackMove) { this.attackMove = false; this.updateCursorState(); }
          return true;
        }
      }
      const followUnit = rallyTarget && rallyTarget.kind === 'unit' && !rallyTarget.dead && w.allied(me, rallyTarget.side) ? rallyTarget : null;
      const isOreRally = !followUnit && w.tileAt(Math.floor(wx), Math.floor(wy)) === T.ORE;
      const isAssault = !!(queued || this.attackMove || followUnit);
      for (const b of buildings) {
        if (BUILDINGS[b.type]?.produces && !isCommandHub(b)) {
          w.issueCommand(me, {
            type: 'rally',
            id: b.id,
            x: followUnit ? followUnit.x : wx,
            y: followUnit ? followUnit.y : wy,
            attackMove: isAssault,
            followId: followUnit ? followUnit.id : null,
            oreRally: isOreRally && isVehicleProducer(b),
          });
          set++;
        }
      }
      if (set) {
        const markerType = (followUnit || isOreRally) ? 'special' : (isAssault ? 'attack' : 'move');
        this.game.markers.push({ x: followUnit ? followUnit.x : wx, y: followUnit ? followUnit.y : wy, type: markerType, ttl: 30, max: 30 });
        if (this.attackMove) { this.attackMove = false; this.updateCursorState(); }
        return true;
      }
      return false;
    }
    if (!units.length) return false;
    const ids = units.map(u => u.id);
    const target = explicitTarget || this.pickAt(wx, wy);

    // 巡逻模式：右键定第二点
    if (this.patrolMode && units.some(u => !isHarvester(u))) {
      const cids = units.filter(u => !isHarvester(u)).map(u => u.id);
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

    // V74+V203 英雄/磁暴步兵右键友方激光塔/光棱塔/磁暴线圈 → 自动靠拢进入超频充能范围（林澈上校→激光塔/光棱塔；沃尔科夫/磁暴步兵→磁暴线圈）
    if (target && target.kind === 'building' && w.allied(me, target.side)) {
      const heroIds = units.filter(u => canOverchargeTarget(u, target)).map(u => u.id);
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
    if (target && target.kind === 'building' && !target.dead && target.side === me && !target.poweredOff && isRefinery(target)) {
      const loadedHarvs = units.filter(u => isHarvester(u) && (u.load || 0) > 0).map(u => u.id);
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
      const engIds = units.filter(u => isEngineer(u)).map(u => u.id);
      if (br.broken && engIds.length && br.hutIds?.length) {
        const huts = br.hutIds.map(id => w.entities.get(id)).filter(h => h && !h.dead);
        const lead = units.find(u => isEngineer(u));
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
    if (tile === T.ORE && units.some(u => isHarvester(u))) {
      // 点到矿区：矿车去采矿并记住分矿坐标，其余选中单位移动到同一点（经典红警行为）
      const harvIds = units.filter(u => isHarvester(u)).map(u => u.id);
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
        const filtered = mode === 'attackmove' ? units.filter(u => !isHarvester(u)) : units;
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
    if (this.selboxEl) if (this.selboxEl) this.selboxEl.style.display = 'none';

    if (box) { // 框选玩家单位（优先真 3D 屏幕投影精确命中，兼容任意相机偏航与飞行单位；无 3D 相机时退化四角地面包络）
      const bx0 = Math.min(box.x0, box.x1), bx1 = Math.max(box.x0, box.x1);
      const by0 = Math.min(box.y0, box.y1), by1 = Math.max(box.y0, box.y1);
      const pad = 8;
      const me = this.world.localSide;
      const probe = this.projectEntityToScreen({ x: this.cam?.x ?? 0, y: this.cam?.y ?? 0, kind: 'unit', type: 'rifle' });
      let inBox;
      if (probe) {
        inBox = entity => {
          const p = this.projectEntityToScreen(entity);
          return !!(p && p.visible && p.x >= bx0 - pad && p.x <= bx1 + pad && p.y >= by0 - pad && p.y <= by1 + pad);
        };
      } else {
        const c00 = this.s2t(bx0, by0), c10 = this.s2t(bx1, by0), c01 = this.s2t(bx0, by1), c11 = this.s2t(bx1, by1);
        const x0 = Math.min(c00.x, c10.x, c01.x, c11.x), x1 = Math.max(c00.x, c10.x, c01.x, c11.x);
        const y0 = Math.min(c00.y, c10.y, c01.y, c11.y), y1 = Math.max(c00.y, c10.y, c01.y, c11.y);
        inBox = entity => entity.x >= x0 && entity.x <= x1 && entity.y >= y0 && entity.y <= y1;
      }
      let units = this.world.unitsOf(me).filter(inBox);
      // 框到混合部队：保留战斗单位与工程师（仅滤除矿车/MCV，避免一波 A 把经济送掉又不丢工程师）
      const combat = units.filter(u => u.weapon || isEngineer(u));
      if (combat.length && combat.length < units.length) units = combat;
      let ids = units.map(u => u.id);
      // V116: 若框内无己方单位但包含己方防御炮塔，自动框选防御塔集群以便快速右键集火！
      if (!ids.length) {
        const turrets = this.world.buildingsOf(me).filter(b => b.weapon && inBox(b));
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

  // 单位是否在当前视口内（优先 3D 屏幕投影，退化四角世界包络）
  onScreen(u) {
    if (!this.renderer) return false;
    const p = this.projectEntityToScreen(u);
    if (p) {
      return !!(p.visible && p.x >= -12 && p.x <= this.renderer.vw + 12 && p.y >= -12 && p.y <= this.renderer.vh + 12);
    }
    const a = this.s2t(0, 0), b = this.s2t(this.renderer.vw, this.renderer.vh);
    if (!this._viewBox || this._viewBoxT !== performance.now()) {
      this._viewBox = { x0: Math.min(a.x, b.x) - 1, x1: Math.max(a.x, b.x) + 1, y0: Math.min(a.y, b.y) - 1, y1: Math.max(a.y, b.y) + 1 };
      this._viewBoxT = performance.now();
    }
    const v = this._viewBox;
    return u.x >= v.x0 && u.x <= v.x1 && u.y >= v.y0 && u.y <= v.y1;
  }

  // ---------- 移动端原生触控 RTS（委托给 touchController.js） ----------
  cancelTouch() { return touch.cancelTouch(this); }
  pinchPoints(touches) { return touch.pinchPoints(this, touches); }
  onTouchStart(e) { return touch.onTouchStart(this, e); }
  onTouchMove(e) { return touch.onTouchMove(this, e); }
  onTouchEnd(e) { return touch.onTouchEnd(this, e); }

  onWheel(e) {
    e.preventDefault();
    this.renderer?.cancelCameraFocus?.();
    this.game.userCam = true;
    this.game._lastWheelZoomT = performance.now();
    const oldDist = this.cam.dist;
    // P1-B: 连续指数缩放（兼容 Mac 触控板细粒度 deltaY / 捏合 ctrlKey 及机械滚轮，彻底消除 0.2s 飞极值）
    const modeMul = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 120 : 1;
    const rawDy = (Number(e.deltaY) || 0) * modeMul;
    const clampedDy = Math.max(-160, Math.min(160, rawDy));
    const sens = e.ctrlKey ? 0.0042 : 0.0014;
    const factor = Math.exp(clampedDy * sens);
    const newDist = Math.min(70, Math.max(10, oldDist * factor));
    if (Math.abs(newDist - oldDist) < 1e-4) return;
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
    const target = buildings.find(building => isCommandHub(building)) ?? buildings[0] ?? world.unitsOf(side)[0];
    if (!target) return;
    this.cam.x = target.x; this.cam.y = target.y;
    this.renderer?.cancelCameraFocus?.();
    this.game.userCam = true;
    this.game.minimap?.pingFocus?.(target.x, target.y, '#66f2ff');
  }

  // V73 职业 RTS 编队绑定：有单位优先编单位，纯选建筑（兵营/战车工厂/基地/雷达）亦可绑入 1..9 热键！
  // steal=true（Ctrl+Shift+1..9）：SC2 风格「夺取编队」，将所选单位从其它编队自动剥离再归入目标编队

  // ---------- 编队 / 战术选兵 / 快捷键路由委托（selectionShortcuts / hotkeyRouter） ----------
  selectWoundedCombatUnits(autoRetreat = false, panCamera = true) { return sel.selectWoundedCombatUnits(this, autoRetreat, panCamera); }
  selectHarvesters(urgentOnly = false, panCamera = false) { return sel.selectHarvesters(this, urgentOnly, panCamera); }
  selectEngineers(idleOnly = false, panCamera = false) { return sel.selectEngineers(this, idleOnly, panCamera); }
  selectAntiAirForce(includeTurrets = false, panCamera = false) { return sel.selectAntiAirForce(this, includeTurrets, panCamera); }
  selectApexStrikeForce(heroesOnly = false, panCamera = false) { return sel.selectApexStrikeForce(this, heroesOnly, panCamera); }
  selectLoadedTransportsAndBunkers(includeAll = false, panCamera = false) { return sel.selectLoadedTransportsAndBunkers(this, includeAll, panCamera); }
  cycleStrategicLandmarks(uncapturedOnly = false) { return sel.cycleStrategicLandmarks(this, uncapturedOnly); }
  selectDefenseTurrets(issuesOnly = false, panCamera = false) { return sel.selectDefenseTurrets(this, issuesOnly, panCamera); }
  cycleBaseYards(panCamera = true, selectAll = false) { return sel.cycleBaseYards(this, panCamera, selectAll); }
  cycleDamagedBuilding(autoRepair = false) { return sel.cycleDamagedBuilding(this, autoRepair); }
  peelWoundedRetreat(ratio = 0.55, opts) { return sel.peelWoundedRetreat(this, ratio, opts); }
  bindControlGroup(digit, opts = {}) { return sel.bindControlGroup(this, digit, opts); }
  autoAssignReinforcement(unitId, followId) { return sel.autoAssignReinforcement(this, unitId, followId); }
  selectControlGroup(k, forceFocus = false) { return sel.selectControlGroup(this, k, forceFocus); }
  onKey(e, down) { return routeHotkey(this, e, down); }
  selectArmyUnits(opts = {}) { return sel.selectArmyUnits(this, opts); }
  cycleSubgroup(dir = 1) { return sel.cycleSubgroup(this, dir); }
  cycleIdleProducer(panCamera = false) { return sel.cycleIdleProducer(this, panCamera); }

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
      this._touchInertia = null;
      this.renderer?.cancelCameraFocus?.();
      this.game.userCam = true; // 用户接管相机（演示模式停止自动跟随）
      const len = Math.hypot(mx, my) || 1;
      this.clampCam(this.cam.x + (mx / len) * speed, this.cam.y + (my / len) * speed);
    } else if (this._touchInertia && dt > 0) {
      const clampedDt = Math.min(0.05, dt);
      this.clampCam(this.cam.x + this._touchInertia.vx * clampedDt, this.cam.y + this._touchInertia.vy * clampedDt);
      const decay = Math.exp(-8.5 * clampedDt);
      this._touchInertia.vx *= decay;
      this._touchInertia.vy *= decay;
      if (Math.hypot(this._touchInertia.vx, this._touchInertia.vy) < 0.18) {
        this._touchInertia = null;
      }
    }
  }
}

