// Red Alert L4 HUD DOM Event Bindings, Keybind Labels, Dock Dispatcher & Stack Layout
// Modular subsystem operating on the HudHost contract.

import { UNITS, BUILDINGS, WEAPONS, DIFFS, UNIT_SKILLS, HERO_SKILLS } from '../config.js';
import { applyColorblindPalette } from './models.js';
import { factionPowers } from '../sim/powers.js';
import { resultTable } from './scoreboard.js';
import { getQualityPreset, loadUserSettings, resolveQualityTier, saveUserSettings } from '../platform.js';
import { createStorageAdapter } from '../platform/storage.js';
import { isEn } from '../i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../keybinds.js';
import { resolveSuperTimerTarget, resolveHudHoverSpotlightIds, computeTabSubgroupState, collectCasterSummary, collectWoundedUnitIds } from "./hudSelectors.js";
import { buildPowerTooltipHtml, buildEconomyTooltipHtml, buildControlGroupTooltipHtml, buildDoctrineTooltipHtml, buildSurgeTooltipHtml, buildSuperweaponTooltipHtml, buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml } from "./hudTooltips.js";

export function initUiDomBindings(ui) {
  const { game, sound, renderer } = ui;
  if (ui.el.powerWrap) {
    // PR #45 顶栏电力条悬停实时军工电网遥测卡片（发电/耗电/产速/炮塔在线状态一目了然）
    ui.el.powerWrap.removeAttribute?.('title');
    const showPower = e => {
      if (ui.world.observing) return;
      ui.el.tooltip.innerHTML = buildPowerTooltipHtml(ui.world, isEn());
      ui.el.tooltip.classList.remove('hidden');
      ui.moveTip(e);
    };
    ui.el.powerWrap.onmouseenter = showPower;
    ui.el.powerWrap.onmousemove = e => ui.moveTip(e);
    ui.el.powerWrap.onmouseleave = () => ui.el.tooltip.classList.add('hidden');
  }
  const resCluster = ui.el.credits?.parentElement;
  if (resCluster) {
    // PR #45 顶栏资金区悬停实时战区经济遥测卡片（矿车/精炼厂/油井被动产出/闲置告警）
    ui.el.incomeRate?.removeAttribute?.('title');
    const showEcon = e => {
      if (ui.world.observing) return;
      ui.el.tooltip.innerHTML = buildEconomyTooltipHtml(ui.world, isEn());
      ui.el.tooltip.classList.remove('hidden');
      ui.moveTip(e);
    };
    resCluster.onmouseenter = showEcon;
    resCluster.onmousemove = e => ui.moveTip(e);
    resCluster.onmouseleave = () => ui.el.tooltip.classList.add('hidden');
  }

  if (ui.el.aimBanner) {
    // PR #44 点击火控瞄准条关闭按钮 → 精准退出当前最高优先级瞄准态（绝不误取消其他待放建筑）
    ui.el.aimBanner.onclick = e => {
      if (!e.target?.closest?.('.ab-cancel')) return;
      if (ui.game.superTargeting) {
        ui.input?._clearSuperTarget?.();
        ui.game.superTargeting = false;
      } else if (ui.game.powerTarget) {
        ui.input?.setPowerTarget?.(null);
      } else if (ui.input?.attackMove || ui.input?.patrolMode || ui.input?.reverseMode || ui.input?.forceFireMode) {
        ui.input.attackMove = false;
        ui.input.patrolMode = false;
        ui.input.reverseMode = false;
        ui.input.forceFireMode = false;
      } else if (ui.world.sides?.[ui.world.localSide]?.placing) {
        ui.world.issueCommand(ui.world.localSide, { type: 'cancelPlace' });
      }
      ui.input?.updateCursorState?.();
      ui.sound?.play?.({ type: 'click' });
      ui._aimSig = '';
      ui.updateAimBanner();
    };
  }

  if (ui.el.prodStrip) {
    // PR #42 侧栏全局在产产线胶囊交互：左键切页并选中/定位产线（Shift+左键加排 +1；就绪建筑自动拉回基地或快建），右键直接取消一个
    ui.el.prodStrip.onclick = e => {
      const holdEl = e.target?.closest?.('.ps-hold-btn[data-hold-id]');
      if (holdEl) {
        if (ui.world.observing || ui.world.replaying || ui.world.winner) return;
        e.stopPropagation();
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'toggleHoldProd', id: Number(holdEl.dataset.holdId) });
        ui._prodStripSig = '';
        ui._selSingleHtml = '';
        ui.updateProdStrip();
        ui.updateSelInfo();
        return;
      }
      const btn = e.target?.closest?.('.ps-pill[data-id]');
      if (!btn || ui.world.observing || ui.world.replaying || ui.world.winner) return;
      const id = Number(btn.dataset.id);
      const tab = btn.dataset.tab;
      const item = btn.dataset.item;
      const ready = btn.dataset.ready === '1';
      ui.game.userPlay = true;
      if (e.shiftKey && item && !ready) {
        ui.world.issueCommand(ui.world.localSide, { type: 'produce', item, n: 1 });
        ui.sound?.play?.({ type: 'click' });
      } else if (ready) {
        if (tab) ui.setTab(tab);
        const bld = ui.world.entities.get(id);
        if (bld && !bld.dead) {
          ui.camera.x = bld.x;
          ui.camera.y = bld.y;
          ui.game.userCam = true;
        }
        ui.sound?.play?.({ type: 'select', heavy: true });
      } else {
        if (tab) ui.setTab(tab);
        const bld = ui.world.entities.get(id);
        if (bld && !bld.dead) {
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const isDbl = ui._lastProdClickId === id && (now - (ui._lastProdClickT || 0)) < 380;
          ui._lastProdClickId = id;
          ui._lastProdClickT = now;
          ui.game.selection = new Set([bld.id]);
          if (isDbl && ui.camera) {
            ui.camera.x = bld.x;
            ui.camera.y = bld.y;
            ui.game.userCam = true;
            ui.game.minimap?.pingFocus?.(bld.x, bld.y, '#66f2ff');
          }
          ui.updateSelInfo();
          ui.updateDock();
        }
        ui.sound?.play?.({ type: 'select' });
      }
      ui._prodStripSig = '';
      ui.updateProdStrip();
    };
    ui.el.prodStrip.oncontextmenu = e => {
      const btn = e.target?.closest?.('.ps-pill[data-item]');
      if (!btn || ui.world.observing || ui.world.replaying || ui.world.winner) return;
      e.preventDefault();
      ui.game.userPlay = true;
      const buildingId = btn.dataset.id ? Number(btn.dataset.id) : null;
      ui.world.issueCommand(ui.world.localSide, { type: 'cancelProduce', item: btn.dataset.item, n: e.shiftKey ? 5 : 1, buildingId });
      ui.sound?.play?.({ type: 'click' });
      ui._prodStripSig = '';
      ui.updateProdStrip();
    };
    // V173 悬停侧栏产线监视胶囊：同步点亮对应生产建筑的 3D 金色定位环
    ui.el.prodStrip.onmouseover = e => {
      const btn = e.target?.closest?.('.ps-pill[data-id]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      if (Number.isFinite(id)) ui.game.hoverHudIds = new Set([id]);
    };
    ui.el.prodStrip.onmouseleave = () => {
      if (ui.game.hoverHudIds?.size) ui.game.hoverHudIds = new Set();
    };
  }

  if (ui.el.casterBar) {
    // PR #40+V80 观战/回放播报条：点击阵营定位基地；点击视野按钮在「全图 / T1 / T2」间切换纯只读战争迷雾视角
    ui.el.casterBar.onclick = e => {
      const visBtn = e.target?.closest?.('.cb-vis-btn');
      if (visBtn) {
        const data = collectCasterSummary(ui.world, isEn());
        if (!data) return;
        const order = [null, data.left.leadSide, data.right.leadSide];
        const curIdx = order.indexOf(ui.world.observerVision || null);
        ui.world.observerVision = order[(curIdx + 1) % order.length];
        ui._casterSig = '';
        ui.sound?.play?.({ type: 'click' });
        ui.updateCasterBar();
        return;
      }
      const btn = e.target?.closest?.('.cb-team[data-side]');
      if (!btn) return;
      const side = btn.dataset.side;
      const blds = ui.world.buildingsOf(side);
      const target = blds.find(b => b.type === 'yard') || blds[0] || ui.world.unitsOf(side)[0];
      if (target) {
        ui.camera.x = target.x;
        ui.camera.y = target.y;
        ui.game.userCam = true;
        ui.sound?.play?.({ type: 'select' });
      }
    };
  }

  if (ui.el.battleTicker) {
    // PR #39 点击实时战地简报条 → 镜头瞬移至事件坐标
    ui.el.battleTicker.onclick = e => {
      const btn = e.target?.closest?.('.bt-row.jump[data-x]');
      if (!btn) return;
      ui.camera.x = Number(btn.dataset.x);
      ui.camera.y = Number(btn.dataset.y);
      ui.game.userCam = true;
      ui.sound?.play?.({ type: 'select' });
    };
    // V178 悬停战报条时无需切走视角即可在小地图先看坐标定位靶
    ui.el.battleTicker.onmouseover = e => {
      const btn = e.target?.closest?.('.bt-row.jump[data-x]');
      if (!btn) return;
      const x = Number(btn.dataset.x), y = Number(btn.dataset.y);
      if (Number.isFinite(x) && Number.isFinite(y)) ui.game.hoverCoordBeacon = { x, y, color: '#ffd85e' };
    };
    ui.el.battleTicker.onmouseleave = () => { ui.game.hoverCoordBeacon = null; };
  }

  if (ui.el.swTimers) {
    // PR #38+V153 点击超级武器倒计时条：己方就绪直接开火选点；充能中/友军/观战/已侦察敌方超武基地可一键定位镜头（严守迷雾）
    ui.el.swTimers.onclick = e => {
      const btn = e.target?.closest?.('.sw-row.clickable');
      if (!btn || ui.world.winner) return;
      const side = btn.dataset.swSide || ui.world.localSide;
      const nav = resolveSuperTimerTarget(ui.world, side);
      if (!nav) return;
      if (nav.action === 'aim') {
        if (ui.world.observing || ui.world.replaying) return;
        ui.game.userPlay = true;
        ui.superCb?.();
      } else if (nav.action === 'focus') {
        ui.camera.x = nav.x;
        ui.camera.y = nav.y;
        ui.game.userCam = true;
        const hostile = !ui.world.observing && ui.world.hostile(ui.world.localSide, side);
        ui.game.minimap?.pingFocus?.(nav.x, nav.y, hostile ? '#ff6454' : '#66f2ff');
        ui.sound?.play?.({ type: 'select' });
      }
    };
    // V178 悬停超武倒计时条在小地图高亮其指挥基地（严守迷雾）
    ui.el.swTimers.onmouseover = e => {
      const btn = e.target?.closest?.('.sw-row.clickable');
      if (!btn || ui.world.winner) return;
      const side = btn.dataset.swSide || ui.world.localSide;
      const nav = resolveSuperTimerTarget(ui.world, side);
      if (nav?.action === 'focus') {
        const hostile = !ui.world.observing && ui.world.hostile(ui.world.localSide, side);
        ui.game.hoverCoordBeacon = { x: nav.x, y: nav.y, color: hostile ? '#ff5a4e' : '#58ecff' };
      }
    };
    ui.el.swTimers.onmouseleave = () => { ui.game.hoverCoordBeacon = null; };
  }

  if (ui.el.alertStrip) {
    // PR #36 右上角可交互战场态势警报胶囊点击响应
    ui.el.alertStrip.onclick = e => {
      const actEl = e.target?.closest?.('[data-al-act]');
      if (actEl) {
        e.stopPropagation();
        if (ui.world.observing || ui.world.winner || ui.world.replaying) return;
        const act = actEl.dataset.alAct;
        ui.game.userPlay = true;
        if (act === 'shedPower') {
          ui.world.issueCommand(ui.world.localSide, { type: 'shedPower' });
        } else if (act === 'escortHarv') {
          const hId = Number(actEl.dataset.hid);
          if (Number.isFinite(hId)) {
            ui.world.issueCommand(ui.world.localSide, { type: 'callEscort', targetId: hId, maxEscorts: 2 });
            ui.sound?.play?.({ type: 'select', heavy: true });
          }
        } else if (act === 'resumeHold') {
          const heldIds = ui.world.buildingsOf(ui.world.localSide)
            .filter(b => !b.dead && b.prodPaused && !b.poweredOff && (b.queue?.length || 0) > 0)
            .map(b => b.id);
          if (heldIds.length) {
            ui.world.issueCommand(ui.world.localSide, { type: 'toggleHoldProd', ids: heldIds });
            ui.sound?.play?.({ type: 'click' });
          }
        } else if (act === 'resumeMine') {
          const idleIds = ui.world.unitsOf(ui.world.localSide)
            .filter(u => u.type === 'harvester' && !u.dead
              && (!u.order || u.order.type === 'idle')
              && (!u.harvest || u.harvest.state === 'idle'))
            .map(u => u.id);
          if (idleIds.length) {
            ui.world.issueCommand(ui.world.localSide, { type: 'harvest', ids: idleIds });
            ui.sound?.play?.({ type: 'select', heavy: true });
          }
        } else if (act === 'armSuper') {
          if ((ui.world.superCd?.[ui.world.localSide] ?? 0) <= 0) {
            ui.superCb?.();
          }
        } else if (act === 'triggerSurge') {
          ui.world.issueCommand(ui.world.localSide, { type: 'surge' });
          ui.sound?.play?.({ type: 'select', heavy: true });
        } else if (act === 'castProtocol') {
          ui.world.issueCommand(ui.world.localSide, { type: 'doctrineProtocol' });
          ui.sound?.play?.({ type: 'select', heavy: true });
        } else if (act === 'evadeStrike') {
          const sx = Number(actEl.dataset.sx), sy = Number(actEl.dataset.sy), sr = Number(actEl.dataset.sr) || 5.0;
          if (Number.isFinite(sx) && Number.isFinite(sy)) {
            const me = ui.world.localSide;
            const atRisk = ui.world.unitsOf(me).filter(u => !u.dead && Math.hypot(u.x - sx, u.y - sy) <= sr + 1.2);
            const safeDist = sr + 3.4;
            for (const u of atRisk) {
              const dx = u.x - sx, dy = u.y - sy;
              const d = Math.hypot(dx, dy);
              const ang = d > 0.05 ? Math.atan2(dy, dx) : ((u.id % 8) * Math.PI * 0.25);
              const tx = Math.max(1.5, Math.min(ui.world.w - 1.5, sx + Math.cos(ang) * safeDist));
              const ty = Math.max(1.5, Math.min(ui.world.h - 1.5, sy + Math.sin(ang) * safeDist));
              ui.world.issueCommand(me, { type: 'move', ids: [u.id], x: tx, y: ty });
            }
            if (atRisk.length) {
              ui.game.selection = new Set(atRisk.map(u => u.id));
            }
            ui.camera.x = sx;
            ui.camera.y = sy;
            ui.game.userCam = true;
            ui.game.minimap?.pingFocus?.(sx, sy, '#ff453a');
            ui.sound?.play?.({ type: 'select', heavy: true });
            ui.updateDock();
          }
        }
        ui._alertSig = '';
        ui._prodStripSig = '';
        ui._selSingleHtml = '';
        ui._selIdleSig = '';
        ui.updateAlertStrip();
        ui.updateProdStrip();
        ui.updateSelInfo();
        return;
      }
      const btn = e.target?.closest?.('.t-alert[data-kind]');
      if (!btn || ui.world.observing || ui.world.winner || ui.world.replaying) return;
      const kind = btn.dataset.kind;
      ui.game.userPlay = true;
      if (kind === 'airThreat' || kind === 'supplyCrate' || kind === 'incomingStrike') {
        ui.camera.x = Number(btn.dataset.x);
        ui.camera.y = Number(btn.dataset.y);
        ui.game.userCam = true;
        ui.game.minimap?.pingFocus?.(Number(btn.dataset.x), Number(btn.dataset.y), kind === 'supplyCrate' ? '#ffd85e' : '#ff5a48');
        ui.sound?.play?.({ type: 'select', heavy: true });
      } else if (kind === 'harvDanger') {
        const id = Number(btn.dataset.id);
        const u = ui.world.entities.get(id);
        if (u && !u.dead) {
          ui.game.selection = new Set([u.id]);
          ui.camera.x = u.x;
          ui.camera.y = u.y;
          ui.game.userCam = true;
          ui.game.minimap?.pingFocus?.(u.x, u.y, '#ff5a48');
          ui.sound?.play?.({ type: 'select', heavy: true });
          ui.updateSelInfo();
          ui.updateDock();
        }
      } else if (kind === 'superReady') {
        if ((ui.world.superCd?.[ui.world.localSide] ?? 0) <= 0) {
          ui.superCb?.();
        }
      } else if (kind === 'surgeReady') {
        ui.world.issueCommand(ui.world.localSide, { type: 'surge' });
        ui.sound?.play?.({ type: 'select', heavy: true });
      } else if (kind === 'protocolReady') {
        ui.world.issueCommand(ui.world.localSide, { type: 'doctrineProtocol' });
        ui.sound?.play?.({ type: 'select', heavy: true });
      } else if (kind === 'lowPower') {
        ui.setTab('buildings');
        const pBtn = ui.buttons.get('power') || ui.buttons.get('npower');
        pBtn?.focus?.();
        ui.sound?.play?.({ type: 'click' });
      } else if (kind === 'idleHarv') {
        const id = Number(btn.dataset.id);
        const u = ui.world.entities.get(id);
        if (u && !u.dead) {
          ui.game.selection = new Set([u.id]);
          ui.camera.x = u.x;
          ui.camera.y = u.y;
          ui.game.userCam = true;
          ui.sound?.play?.({ type: 'select', heavy: true });
          ui.updateSelInfo();
          ui.updateDock();
        }
      } else if (kind === 'readyBuild') {
        if (!ui.world.issueCommand(ui.world.localSide, { type: 'placeNearBase' })) {
          const yard = ui.world.buildingsOf(ui.world.localSide)[0];
          if (yard) { ui.camera.x = yard.x; ui.camera.y = yard.y; ui.game.userCam = true; }
        }
        ui.sound?.play?.({ type: 'click' });
      } else if (kind === 'prodOnHold') {
        const tab = btn.dataset.tab;
        if (tab) ui.setTab(tab);
        const heldBlds = ui.world.buildingsOf(ui.world.localSide)
          .filter(b => !b.dead && b.prodPaused && !b.poweredOff && (b.queue?.length || 0) > 0);
        const first = ui.world.entities.get(Number(btn.dataset.id)) || heldBlds[0];
        if (heldBlds.length) {
          ui.game.selection = new Set(heldBlds.map(b => b.id));
          if (first && !first.dead) {
            ui.camera.x = first.x;
            ui.camera.y = first.y;
            ui.game.userCam = true;
            ui.game.minimap?.pingFocus?.(first.x, first.y, '#ffd166');
          }
          ui.updateSelInfo();
          ui.updateDock();
        }
        ui.sound?.play?.({ type: 'select' });
      } else if (kind === 'idleProd') {
        const tab = btn.dataset.tab;
        if (tab) ui.setTab(tab);
        const b = ui.world.entities.get(Number(btn.dataset.id));
        if (b && !b.dead) {
          ui.game.selection = new Set([b.id]);
          ui.updateSelInfo();
          ui.updateDock();
        }
        ui.sound?.play?.({ type: 'select' });
      }
      ui._alertSig = '';
      ui.updateAlertStrip();
    };
    ui.el.alertStrip.oncontextmenu = e => {
      const btn = e.target?.closest?.('.t-alert[data-kind="lowPower"]');
      if (!btn || ui.world.observing || ui.world.winner || ui.world.replaying) return;
      e.preventDefault();
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'shedPower' });
      ui._alertSig = '';
      ui._selIdleSig = '';
      ui.updateAlertStrip();
      ui.updateSelInfo();
    };
    // V178 悬停右上角带坐标态势警报（敌空袭旗舰 / 闲置矿车 / 暂挂产线）同步在小地图亮靶
    ui.el.alertStrip.onmouseover = e => {
      const btn = e.target?.closest?.('.t-alert[data-x]');
      if (!btn) return;
      const x = Number(btn.dataset.x), y = Number(btn.dataset.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const color = btn.classList.contains('danger') ? '#ff5642' : btn.classList.contains('warn') ? '#ffd166' : '#58ecff';
      ui.game.hoverCoordBeacon = { x, y, color };
    };
    ui.el.alertStrip.onmouseleave = () => { ui.game.hoverCoordBeacon = null; };
  }

  if (ui.el.selinfo) {
    // PR #33 多选兵种胶囊点击交互 + PR #35 循环造兵 + V116 未选中时宏观快选芯片点击
    ui.el.selinfo.onclick = e => {
      const macroBtn = e.target?.closest?.('.sel-macro-chip[data-macro]');
      if (macroBtn) {
        if (ui.world.observing || ui.world.replaying || ui.world.winner) return;
        const kind = macroBtn.dataset.macro;
        const me = ui.world.localSide;
        if (kind === 'repairAll') {
          ui.game.userPlay = true;
          ui.world.issueCommand(me, { type: 'repairAll' });
          ui._selIdleSig = '';
          ui.updateSelInfo();
          return;
        }
        if (kind === 'onhold' && e.shiftKey) {
          const heldIds = ui.world.buildingsOf(me).filter(b => b.prodPaused && !b.poweredOff).map(b => b.id);
          if (heldIds.length) {
            ui.game.userPlay = true;
            ui.world.issueCommand(me, { type: 'toggleHoldProd', ids: heldIds });
            ui._selIdleSig = '';
            ui._prodStripSig = '';
            ui.updateSelInfo();
            ui.updateProdStrip();
          }
          return;
        }
        const SIEGE_SPEC = new Set(['mlrs', 'longsword', 'sniper', 'mirage', 'engineer']);
        let picked = [];
        if (kind === 'harv') picked = ui.world.unitsOf(me).filter(u => u.type === 'harvester');
        else if (kind === 'army') picked = ui.world.unitsOf(me).filter(u => u.weapon);
        else if (kind === 'air') picked = ui.world.unitsOf(me).filter(u => u.weapon && UNITS[u.type]?.fly);
        else if (kind === 'siege') picked = ui.world.unitsOf(me).filter(u => SIEGE_SPEC.has(u.type));
        else if (kind === 'prod') picked = ui.world.buildingsOf(me).filter(b => BUILDINGS[b.type]?.produces?.some(it => !!UNITS[it]));
        else if (kind === 'turrets') picked = ui.world.buildingsOf(me).filter(b => b.weapon);
        else if (kind === 'wounded') picked = ui.world.unitsOf(me).filter(u => u.weapon && u.hp <= u.maxHp * 0.6);
        else if (kind === 'offline') picked = ui.world.buildingsOf(me).filter(b => b.poweredOff);
        else if (kind === 'onhold') picked = ui.world.buildingsOf(me).filter(b => b.prodPaused && !b.poweredOff);
        if (picked.length) {
          ui.game.userPlay = true;
          ui.game.selection = new Set(picked.map(x => x.id));
          if (e.shiftKey && ui.renderer?.focusTarget) {
            ui.renderer.focusTarget(picked[0].x, picked[0].y, 0.9);
            ui.game.userCam = true;
          }
          ui.sound?.play?.({ type: 'select', heavy: kind !== 'harv' });
          ui._selIdleSig = '';
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const loopBtn = e.target?.closest?.('.sel-loop-btn[data-loop-id]');
      if (loopBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(loopBtn.dataset.loopId);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'toggleLoop', id });
        ui.sound?.play?.({ type: 'click' });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const pwrBtn = e.target?.closest?.('.sel-pwr-btn[data-pwr-id]');
      if (pwrBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(pwrBtn.dataset.pwrId);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'togglePower', ids: [id] });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const holdProdBtn = e.target?.closest?.('.sel-loop-btn[data-hold-prod]');
      if (holdProdBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(holdProdBtn.dataset.holdProd);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'toggleHoldProd', id });
        ui._selSingleHtml = '';
        ui._prodStripSig = '';
        ui.updateSelInfo();
        ui.updateProdStrip();
        return;
      }
      const retOreBtn = e.target?.closest?.('.sel-loop-btn[data-return-id]');
      if (retOreBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(retOreBtn.dataset.returnId);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'returnOre', ids: [id] });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const escortBtn = e.target?.closest?.('.sel-loop-btn[data-escort-vip]');
      if (escortBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(escortBtn.dataset.escortVip);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'callEscort', targetId: id, maxEscorts: 2 });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        return;
      }
      const clearRallyBtn = e.target?.closest?.('[data-clear-rally]');
      if (clearRallyBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(clearRallyBtn.dataset.clearRally);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'clearRally', id });
        ui.sound?.play?.({ type: 'click' });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        return;
      }
      const cancelChip = e.target?.closest?.('.sel-q-chip[data-cancel-item]');
      if (cancelChip) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const item = cancelChip.dataset.cancelItem;
        const buildingId = cancelChip.dataset.cancelBld ? Number(cancelChip.dataset.cancelBld) : null;
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'cancelProduce', item, n: e.shiftKey ? 5 : 1, buildingId });
        ui.sound?.play?.({ type: 'click' });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const unloadOneChip = e.target?.closest?.('.sel-pax-chip[data-unload-entity]');
      if (unloadOneChip) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(unloadOneChip.dataset.unloadEntity);
        const index = Number(unloadOneChip.dataset.unloadIdx);
        if (Number.isFinite(id) && Number.isFinite(index)) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'unloadOne', id, index });
          ui.sound?.play?.({ type: 'click' });
          ui._selSingleHtml = '';
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const deployBtn = e.target?.closest?.('.sel-loop-btn[data-deploy-id]');
      if (deployBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const id = Number(deployBtn.dataset.deployId);
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'deploy', ids: [id] });
        ui.sound?.play?.({ type: 'click' });
        ui._selSingleHtml = '';
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const bulkBtn = e.target?.closest?.('.sel-loop-btn[data-bulk-act]');
      if (bulkBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const act = bulkBtn.dataset.bulkAct;
        const ids = (bulkBtn.dataset.bulkIds || '').split(',').map(Number).filter(Number.isFinite);
        if (ids.length) {
          ui.game.userPlay = true;
          const me = ui.world.localSide;
          if (act === 'hold') ui.world.issueCommand(me, { type: 'toggleHoldProd', ids });
          else if (act === 'loop') ui.world.issueCommand(me, { type: 'toggleLoop', ids });
          else if (act === 'power') ui.world.issueCommand(me, { type: 'togglePower', ids });
          else if (act === 'repair') {
            for (const id of ids) ui.world.issueCommand(me, { type: 'repairBuilding', id });
          }
          ui.sound?.play?.({ type: 'click' });
          ui._selMultiSig = '';
          ui._prodStripSig = '';
          ui._alertSig = '';
          ui.updateSelInfo();
          ui.updateProdStrip();
          ui.updateAlertStrip();
          ui.updateDock();
        }
        return;
      }
      const holdFireBtn = e.target?.closest?.('.sel-loop-btn[data-holdfire-ids]');
      if (holdFireBtn) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const ids = holdFireBtn.dataset.holdfireIds.split(',').map(Number).filter(Number.isFinite);
        if (ids.length) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'toggleHoldFire', ids });
          ui.sound?.play?.({ type: 'click' });
          ui._selSingleHtml = '';
          ui._selMultiSig = '';
          ui.updateSelInfo();
        }
        return;
      }
      const retreatWoundBtn = e.target?.closest?.('[data-retreat-wounded]');
      if (retreatWoundBtn && ui.game.selection.size) {
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const ids = collectWoundedUnitIds(ui.world, ui.game.selection, 0.5);
        if (ids.length) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids });
          if (ui.game.selection.size > ids.length) {
            for (const id of ids) ui.game.selection.delete(id);
          }
          ui.sound?.play?.({ type: 'order' });
          ui._selMultiSig = '';
          ui.input?.updateCursorState?.();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const woundBtn = e.target?.closest?.('.sel-wounded-btn');
      if (woundBtn && ui.game.selection.size) {
        const sel = [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(Boolean);
        const next = e.shiftKey
          ? sel.filter(u => u.hp > u.maxHp * 0.5)
          : sel.filter(u => u.hp <= u.maxHp * 0.5);
        if (next.length) {
          if (ui.input && !ui.input._tabPool?.length) ui.input._tabPool = sel.map(u => u.id);
          ui.game.selection = new Set(next.map(u => u.id));
          ui.sound?.play?.({ type: 'select', heavy: next.some(u => u.kind === 'unit' && !UNITS[u.type]?.inf) });
          ui.input?.updateCursorState?.();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const tabRestore = e.target?.closest?.('.sel-tab-all[data-tab-restore]');
      if (tabRestore && ui.input?._tabPool?.length) {
        const me = ui.world.localSide;
        const live = ui.input._tabPool.filter(id => {
          const u = ui.world.entities.get(id);
          return u && !u.dead && u.kind === 'unit' && u.side === me;
        });
        if (live.length) {
          ui.game.selection = new Set(live);
          ui.input._tabTypeIdx = -1;
          ui.game.hoverHudIds = null;
          ui.sound?.play?.({ type: 'select', heavy: true });
          ui.input?.updateCursorState?.();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const tabBtn = e.target?.closest?.('.sel-tab-btn[data-tab-type]');
      if (tabBtn && ui.input?._tabPool?.length) {
        const me = ui.world.localSide;
        const targetType = tabBtn.dataset.tabType;
        const st = computeTabSubgroupState(ui.world, ui.game.selection, ui.input._tabPool, isEn());
        const live = ui.input._tabPool.filter(id => {
          const u = ui.world.entities.get(id);
          return u && !u.dead && u.kind === 'unit' && u.side === me && u.type === targetType;
        });
        if (live.length) {
          ui.game.selection = new Set(live);
          if (st) ui.input._tabTypeIdx = st.types.findIndex(t => t.type === targetType);
          ui.game.hoverHudIds = null;
          ui.sound?.play?.({ type: 'select', heavy: !UNITS[targetType]?.inf });
          ui.input?.updateCursorState?.();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const microTile = e.target?.closest?.('.sel-micro-tile[data-uid]');
      if (microTile && ui.game.selection.size) {
        const uid = Number(microTile.dataset.uid);
        const ent = ui.world.entities.get(uid);
        if (!ent || ent.dead) return;
        if (e.shiftKey && ui.game.selection.size > 1) {
          ui.game.selection.delete(uid);
        } else {
          const now = performance.now();
          const isDbl = ui._lastMicroUid === uid && (now - (ui._lastMicroT || 0)) < 360;
          ui._lastMicroUid = uid;
          ui._lastMicroT = now;
          ui.game.selection = new Set([uid]);
          if (isDbl && ui.camera) {
            ui.camera.x = ent.x;
            ui.camera.y = ent.y;
            ui.game.userCam = true;
          }
        }
        ui.sound?.play?.({ type: 'select', heavy: !UNITS[ent.type]?.inf });
        ui.input?.updateCursorState?.();
        ui.updateSelInfo();
        ui.updateDock();
        return;
      }
      const pill = e.target?.closest?.('.sel-pill[data-utype]');
      if (!pill || !ui.game.selection.size) return;
      const utype = pill.dataset.utype;
      const sel = [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(Boolean);
      if (sel.length < 2) return;
      if (ui.input && !ui.input._tabPool?.length) ui.input._tabPool = sel.map(u => u.id);
      const next = e.shiftKey
        ? sel.filter(u => u.type !== utype)
        : sel.filter(u => u.type === utype);
      if (!next.length) return;
      ui.game.selection = new Set(next.map(u => u.id));
      ui.sound?.play?.({ type: 'select', heavy: next.some(u => u.kind === 'unit' && !UNITS[u.type]?.inf) });
      ui.input?.updateCursorState?.();
      ui.updateSelInfo();
      ui.updateDock();
    };
    // V109+V159 右键编队单兵血条格秒撤修 / 右键待产队列芯片紧急插队至下一顺位（不丢进度！）
    ui.el.selinfo.oncontextmenu = e => {
      const qChip = e.target?.closest?.('.sel-q-chip[data-q-idx]');
      if (qChip) {
        e.preventDefault();
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const bId = Number(qChip.dataset.cancelBld);
        const qIdx = Number(qChip.dataset.qIdx);
        if (qIdx >= 1) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'prioritizeQueue', buildingId: bId, index: qIdx });
          ui._selSingleHtml = '';
          ui._prodStripSig = '';
          ui.updateSelInfo();
          ui.updateProdStrip();
        }
        return;
      }
      const woundCtx = e.target?.closest?.('.sel-wounded-btn');
      if (woundCtx && ui.game.selection.size) {
        e.preventDefault();
        if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
        const ids = collectWoundedUnitIds(ui.world, ui.game.selection, 0.5);
        if (ids.length) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids });
          if (ui.game.selection.size > ids.length) {
            for (const id of ids) ui.game.selection.delete(id);
          }
          ui.sound?.play?.({ type: 'order' });
          ui._selMultiSig = '';
          ui.input?.updateCursorState?.();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const microTile = e.target?.closest?.('.sel-micro-tile[data-uid]');
      if (!microTile) return;
      e.preventDefault();
      if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      const uid = Number(microTile.dataset.uid);
      const ent = ui.world.entities.get(uid);
      if (!ent || ent.dead || ent.side !== ui.world.localSide) return;
      ui.game.userPlay = true;
      if (ent.kind === 'building') {
        if (ent.hp < ent.maxHp - 0.5) ui.world.issueCommand(ui.world.localSide, { type: 'repairBuilding', id: uid });
      } else {
        ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids: [uid] });
        if (ui.game.selection.size > 1) ui.game.selection.delete(uid);
      }
      ui.game.hoverHudIds = null;
      ui.sound?.play?.({ type: 'click' });
      ui._selMultiSig = '';
      ui.input?.updateCursorState?.();
      ui.updateSelInfo();
      ui.updateDock();
    };
    // V154+V156 悬停微操单兵血条格 / 兵种胶囊 / Tab 子群标签，在 3D 战场同步点亮金色聚焦环（所指即所撤）
    ui.el.selinfo.onmouseover = e => {
      const tile = e.target?.closest?.('.sel-micro-tile[data-uid]');
      const pill = !tile ? e.target?.closest?.('.sel-pill[data-utype]') : null;
      const tabBtn = (!tile && !pill) ? e.target?.closest?.('.sel-tab-btn[data-tab-type]') : null;
      const tabAll = (!tile && !pill && !tabBtn) ? e.target?.closest?.('.sel-tab-all[data-tab-restore]') : null;
      if (tile) {
        const ids = resolveHudHoverSpotlightIds(ui.world, ui.game.selection, ui.input?.groups, { uid: tile.dataset.uid });
        ui.game.hoverHudIds = ids.length ? new Set(ids) : null;
      } else if (pill) {
        const ids = resolveHudHoverSpotlightIds(ui.world, ui.game.selection, ui.input?.groups, { utype: pill.dataset.utype });
        ui.game.hoverHudIds = ids.length ? new Set(ids) : null;
      } else if (tabBtn && ui.input?._tabPool?.length) {
        const ids = resolveHudHoverSpotlightIds(ui.world, new Set(ui.input._tabPool), ui.input?.groups, { utype: tabBtn.dataset.tabType });
        ui.game.hoverHudIds = ids.length ? new Set(ids) : null;
      } else if (tabAll && ui.input?._tabPool?.length) {
        const me = ui.world.localSide;
        const ids = ui.input._tabPool.filter(id => { const u = ui.world.entities.get(id); return u && !u.dead && u.side === me; });
        ui.game.hoverHudIds = ids.length ? new Set(ids) : null;
      } else {
        ui.game.hoverHudIds = null;
      }
    };
    ui.el.selinfo.onmouseleave = () => { ui.game.hoverHudIds = null; };
  }
  if (ui.el.groupBar) {
    ui.el.groupBar.onmouseover = e => {
      const gp = e.target?.closest?.('.grp-pill[data-group]');
      if (gp) {
        const ids = resolveHudHoverSpotlightIds(ui.world, ui.game.selection, ui.input?.groups, { groupKey: gp.dataset.group });
        ui.game.hoverHudIds = ids.length ? new Set(ids) : null;
        const html = buildControlGroupTooltipHtml(ui.world, gp.dataset.group, ids, isEn());
        if (html && ui.el.tooltip) {
          ui.el.tooltip.innerHTML = html;
          ui.el.tooltip.classList.remove('hidden');
          ui.moveTip(e);
        }
      } else {
        ui.game.hoverHudIds = null;
        ui.hideTip();
      }
    };
    ui.el.groupBar.onmousemove = e => {
      if (e.target?.closest?.('.grp-pill[data-group]') && ui.el.tooltip && !ui.el.tooltip.classList.contains('hidden')) {
        ui.moveTip(e);
      }
    };
    ui.el.groupBar.onmouseleave = () => {
      ui.game.hoverHudIds = null;
      ui.hideTip();
    };
  }

  if (ui.el.surgeBtn) {
    ui.el.surgeBtn.removeAttribute?.('title');
    ui.el.surgeBtn.onclick = () => {
      if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'surge' });
    };
    ui.el.surgeBtn.onmouseenter = ev => {
      if (!ui.el.tooltip) return;
      ui.el.tooltip.innerHTML = buildSurgeTooltipHtml(ui.world, keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'surge'), isEn());
      ui.el.tooltip.classList.remove('hidden');
      ui.moveTip(ev);
    };
    ui.el.surgeBtn.onmousemove = ev => ui.moveTip(ev);
    ui.el.surgeBtn.onmouseleave = () => ui.hideTip();
  }
  if (ui.el.doctrineBtn) {
    ui.el.doctrineBtn.removeAttribute?.('title');
    ui.el.doctrineBtn.onclick = () => {
      if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'doctrineProtocol' });
    };
    ui.el.doctrineBtn.onmouseenter = ev => {
      if (!ui.el.tooltip) return;
      const html = buildDoctrineTooltipHtml(ui.world, ui.world.localSide, isEn());
      if (!html) return;
      ui.el.tooltip.innerHTML = html;
      ui.el.tooltip.classList.remove('hidden');
      ui.moveTip(ev);
    };
    ui.el.doctrineBtn.onmousemove = ev => ui.moveTip(ev);
    ui.el.doctrineBtn.onmouseleave = () => ui.hideTip();
  }
  if (ui.el.nextWaveBtn) {
    ui.el.nextWaveBtn.onclick = () => {
      if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'nextWave' });
    };
  }

  // 超级武器按钮（旧缓存页面可能没有该元素：缺失时跳过，不影响其他功能）
  if (ui.el.superBtn) {
    ui.el.superBtn.removeAttribute?.('title');
    ui.el.superBtn.onclick = () => {
      if ((ui.world.superCd[ui.world.localSide] ?? 0) > 0) return;
      ui.game.userPlay = true;
      ui.superCb?.();
    };
    ui.el.superBtn.onmouseenter = ev => {
      if (!ui.el.tooltip) return;
      ui.el.tooltip.innerHTML = buildSuperweaponTooltipHtml(ui.world, keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'superweapon'), isEn());
      ui.el.tooltip.classList.remove('hidden');
      ui.moveTip(ev);
    };
    ui.el.superBtn.onmousemove = ev => ui.moveTip(ev);
    ui.el.superBtn.onmouseleave = () => ui.hideTip();
  }

  document.querySelectorAll('.tab').forEach(btn => {
    btn.onclick = () => ui.setTab(btn.dataset.tab);
  });
  // P1-6 再来一局保留全部选单配置：直接用上次选择 startGame，不刷新页面
  document.getElementById('restartBtn').onclick = () => {
    ui.overlayShown = false;
    ui.debriefMetric = 'army';
    ui.el.overlay.classList.add('hidden');
    window.__restartGame?.();
  };
  // V90: 战后多维度曲线图交互切换（军力 / 经济 / 击毁）
  if (ui.el.statsGrid) {
    ui.el.statsGrid.onclick = e => {
      const tab = e.target?.closest?.('.dc-tab[data-metric]');
      if (!tab || !ui.world) return;
      const m = tab.dataset.metric;
      if (!m || m === ui.debriefMetric) return;
      ui.debriefMetric = m;
      ui.sound?.play?.({ type: 'click' });
      ui.el.statsGrid.innerHTML = resultTable(ui.world, ui.debriefMetric);
    };
  }

  // 设置面板
  const gear = document.getElementById('gearBtn');
  gear.onclick = () => ui.el.settings.classList.toggle('hidden');
  const sfx = document.getElementById('sfxVol');
  const mus = document.getElementById('musVol');
  const mute = document.getElementById('muteChk');
  sfx.value = Math.round(sound.settings.sfx * 100);
  mus.value = Math.round(sound.settings.music * 100);
  mute.checked = sound.settings.muted;
  sfx.oninput = () => { sound.unlock?.(); sound.setSetting('sfx', sfx.value / 100); sound.play({ type: 'select' }); }; // 拖动即试听
  mus.oninput = () => { sound.unlock?.(); sound.setSetting('music', mus.value / 100); };
  mute.onchange = () => { sound.unlock?.(); sound.setSetting('muted', mute.checked); };

  // M6/PR16 画质、操作手感、语音播报与局内存档设置
  const userPref = loadUserSettings();
  const voiceChk = document.getElementById('voiceChk');
  if (voiceChk) {
    voiceChk.checked = userPref.voice !== false;
    sound.voiceEnabled = voiceChk.checked;
    voiceChk.onchange = () => {
      sound.voiceEnabled = !!voiceChk.checked;
      sound.applyVolumes?.();
      saveUserSettings({ voice: sound.voiceEnabled });
      if (sound.voiceEnabled) { sound.unlock?.(); sound.playVoice?.('building_ready', { urgent: true }); }
    };
  }
  const setLangBtn = document.getElementById('setLangBtn');
  if (setLangBtn) {
    setLangBtn.onclick = () => game.onToggleLang?.(true);
  }
  const edgeScrollChk = document.getElementById('edgeScrollChk');
  if (edgeScrollChk) {
    edgeScrollChk.checked = userPref.edgeScroll !== false;
    game.edgeScroll = edgeScrollChk.checked;
    edgeScrollChk.onchange = () => {
      game.edgeScroll = !!edgeScrollChk.checked;
      saveUserSettings({ edgeScroll: game.edgeScroll });
    };
  }
  const camSpeedRng = document.getElementById('camSpeedRng');
  if (camSpeedRng) {
    camSpeedRng.value = String(Math.round((userPref.camSpeed ?? 1.0) * 100));
    game.camSpeed = Number(camSpeedRng.value) / 100;
    camSpeedRng.oninput = () => {
      game.camSpeed = Number(camSpeedRng.value) / 100;
      saveUserSettings({ camSpeed: game.camSpeed });
    };
  }
  const saveGameBtn = document.getElementById('saveGameBtn');
  const loadGameBtn = document.getElementById('loadGameBtn');
  if (saveGameBtn) {
    saveGameBtn.onclick = () => {
      game.onQuickSave?.();
      ui.el.settings.classList.add('hidden');
    };
  }
  if (loadGameBtn) {
    loadGameBtn.onclick = () => {
      if (!game.onQuickLoad?.()) {
        ui.world.messages.push({ side: ui.world.localSide, text: '暂无可读取的本地战局存档', ttl: 90 });
        sound.play({ type: 'error' });
      }
      ui.el.settings.classList.add('hidden');
    };
  }
  const reopenOnboardBtn = document.getElementById('reopenOnboardBtn');
  if (reopenOnboardBtn) {
    reopenOnboardBtn.onclick = () => {
      game.onReopenOnboarding?.();
      ui.el.settings.classList.add('hidden');
    };
  }
  const keybindsBtn = document.getElementById('keybindsBtn');
  if (keybindsBtn) {
    keybindsBtn.onclick = () => {
      ui.el.settings.classList.add('hidden');
      game.onOpenKeybinds?.();
    };
  }
  const activeTier = renderer?.qualityTier ?? resolveQualityTier();
  const qBtns = [...document.querySelectorAll('.q-btn[data-quality]')];
  const syncQualityUi = tier => {
    const preset = getQualityPreset(tier);
    for (const b of qBtns) {
      const on = b.dataset.quality === preset.id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    if (ui.el.qualityDesc) ui.el.qualityDesc.textContent = isEn() ? (preset.descEn || preset.desc) : preset.desc;
  };
  ui._syncQualityUi = syncQualityUi;
  syncQualityUi(activeTier);
  for (const b of qBtns) {
    b.onclick = () => {
      const tier = b.dataset.quality;
      saveUserSettings({ quality: tier });
      renderer?.setQuality?.(tier);
      syncQualityUi(tier);
      sound.play({ type: 'select' });
    };
  }
  ui.showFps = !!userPref.showFps;
  if (ui.el.fpsChk) {
    ui.el.fpsChk.checked = ui.showFps;
    ui.el.fpsChk.onchange = () => {
      ui.showFps = !!ui.el.fpsChk.checked;
      saveUserSettings({ showFps: ui.showFps });
      ui.el.fpsBadge?.classList.toggle('hidden', !ui.showFps);
    };
  }
  ui.el.fpsBadge?.classList.toggle('hidden', !ui.showFps);

  // V82 无障碍高对比 / 色弱友好战术配色（Okabe-Ito 蓝橙色板，纯表现层即时刷新）
  const colorblindChk = document.getElementById('colorblindChk');
  const initCb = !!userPref.colorblind;
  if (renderer?.setColorblindMode) renderer.setColorblindMode(initCb);
  else applyColorblindPalette(initCb);
  if (colorblindChk) {
    colorblindChk.checked = initCb;
    colorblindChk.onchange = () => {
      const on = !!colorblindChk.checked;
      saveUserSettings({ colorblind: on });
      if (renderer?.setColorblindMode) renderer.setColorblindMode(on);
      else applyColorblindPalette(on);
      ui.updateSelInfo();
      sound.play({ type: 'select' });
    };
  }

  // 实时天时光线与战场天气切换（默认随地图生态自动匹配，亦可手动切换）
  const todBtns = [...document.querySelectorAll('.q-btn[data-tod]')];
  const weatherBtns = [...document.querySelectorAll('.q-btn[data-weather]')];
  const syncEnvBtns = () => {
    const curTod = renderer?.scenic?.tod || 'day';
    const curW = renderer?.scenic?.weather || 'clear';
    for (const b of todBtns) {
      const on = b.dataset.tod === curTod;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const b of weatherBtns) {
      const on = b.dataset.weather === curW;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  syncEnvBtns();
  for (const b of todBtns) {
    b.onclick = () => {
      sound.unlock?.();
      renderer?.setTimeOfDay?.(b.dataset.tod);
      syncEnvBtns();
      sound.play({ type: 'select' });
    };
  }
  for (const b of weatherBtns) {
    b.onclick = () => {
      sound.unlock?.();
      const wasRain = renderer?.scenic?.weather === 'rain';
      renderer?.setWeather?.(b.dataset.weather);
      if (b.dataset.weather === 'rain' && !wasRain) renderer?.scenic?.triggerLightning?.();
      syncEnvBtns();
      sound.play({ type: 'select' });
    };
  }

  // 难度徽章
  const diff = DIFFS[game.diff] || DIFFS.normal;
  ui.el.diffBadge.textContent = `AI · ${diff.name}`;
  ui.el.diffBadge.classList.add('show');

  ui.setTab('buildings');
  ui.el.overlay.classList.add('hidden');
  ui.el.msg.textContent = '';
  ui.el.settings.classList.add('hidden');
  ui.el.tooltip.classList.add('hidden');
  const hud = document.getElementById('riftHUD');
  hud.hidden = !ui.world.rift;
  document.getElementById('riftHelp').hidden = !ui.world.rift;
  const pause = document.getElementById('pauseBtn');
  pause.onclick = () => ui.input?.onKey({ key: 'p', _action: 'pause' }, true);
  ui.el.pause = pause;
  document.getElementById('homeBtn').onclick = () => ui.input?.onKey({ key: 'h', _action: 'home' }, true);
  ui.actions = {};
  for (const button of hud.querySelectorAll('button')) {
    const action = button.dataset.action;
    if (!action) continue;
    ui.actions[action] = button;
    button.onclick = () => ui.input?.riftAction(action);
  }
  for (const el of hud.querySelectorAll('[id]')) ui.el[el.id] = el;
  ui.el.killFeed?.classList.add('hidden');
  ui.lastModuleOfferKey = '';
  ui.lastModuleBadgesKey = '';
  ui.shownCredits = Math.floor(ui.world.credits[ui.world.localSide]);
  ui.minedHist = [{ tick: ui.world.tickCount, mined: ui.world.stats[ui.world.localSide]?.mined || 0 }];
  ui.dockBtns = {};
  const hudStore = createStorageAdapter();
  ui.proHud = hudStore.get('mra-hud-pro', '0') === '1';
  if (ui.el.cmdDock) {
    ui.el.cmdDock.hidden = !!ui.world.rift || !!ui.world.observing;
    ui.el.cmdDock.classList.toggle('pro-open', ui.proHud);
    if (ui.el.dockProToggle) {
      ui.el.dockProToggle.setAttribute('aria-expanded', String(ui.proHud));
      ui.el.dockProToggle.onclick = () => {
        ui.proHud = !ui.proHud;
        hudStore.set('mra-hud-pro', ui.proHud ? '1' : '0');
        ui.el.cmdDock.classList.toggle('pro-open', ui.proHud);
        ui.el.dockProToggle.setAttribute('aria-expanded', String(ui.proHud));
        ui.syncKeybindLabels();
      };
    }
    for (const btn of ui.el.cmdDock.querySelectorAll('button[data-cmd]')) {
      const cmd = btn.dataset.cmd;
      ui.dockBtns[cmd] = btn;
      btn.onclick = () => ui.triggerDockCommand(cmd);
    }
    ui.el.powerBtns.forEach((btn, idx) => {
      if (!btn) return;
      btn.onclick = () => { ui.game.userPlay = true; ui.input.startPowerTarget(idx); ui.updateDock(); };
      const showPowerTip = ev => {
        const me = ui.world.localSide;
        const raw = factionPowers(ui.world.sides[me]?.faction)?.[idx];
        const html = raw ? buildCmdPowerTooltipHtml(ui.world, raw, isEn()) : '';
        if (!html || !ui.el.tooltip) return;
        ui.el.tooltip.innerHTML = html;
        ui.el.tooltip.classList.remove('hidden');
        ui.moveTip(ev);
      };
      btn.onmouseenter = showPowerTip;
      btn.onmousemove = ev => ui.moveTip(ev);
      btn.onmouseleave = () => ui.hideTip();
    });
    if (ui.el.unitSkillBtn) {
      ui.el.unitSkillBtn.onclick = () => { ui.input.castSelectedHeroSkill(); ui.updateDock(); };
      const showHeroTip = ev => {
        ui.game.hoverHeroSkill = true;
        const me = ui.world.localSide;
        const units = [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'unit' && e.side === me && HERO_SKILLS[e.type]);
        const hero = units.find(u => !(u.skillCd > 0) && !(u.stun > 0)) || units[0];
        const html = hero ? buildHeroSkillTooltipHtml(ui.world, hero, keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'heroSkill'), isEn()) : '';
        if (!html || !ui.el.tooltip) return;
        ui.el.tooltip.innerHTML = html;
        ui.el.tooltip.classList.remove('hidden');
        ui.moveTip(ev);
      };
      ui.el.unitSkillBtn.onmouseenter = showHeroTip;
      ui.el.unitSkillBtn.onmousemove = ev => ui.moveTip(ev);
      ui.el.unitSkillBtn.onmouseleave = () => { ui.game.hoverHeroSkill = false; ui.hideTip(); };
    }
  }

  // Return clean teardown disposer covering all direct DOM handlers bound above (prevents stale UI closures)
  ui._disposeDomBindings = () => {
    const clearNode = n => {
      if (!n) return;
      n.onclick = n.oncontextmenu = n.onmouseenter = n.onmousemove = n.onmouseleave = n.onchange = n.oninput = null;
    };
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.tab, .q-btn[data-quality], .q-btn[data-tod], .q-btn[data-weather]').forEach(clearNode);
      for (const id of [
        'restartBtn', 'gearBtn', 'sfxVol', 'musVol', 'muteChk', 'voiceChk',
        'setLangBtn', 'edgeScrollChk', 'camSpeedRng', 'saveGameBtn', 'loadGameBtn',
        'reopenOnboardBtn', 'keybindsBtn', 'colorblindChk', 'pauseBtn', 'homeBtn',
      ]) {
        clearNode(document.getElementById(id));
      }
    }
  };
  return ui._disposeDomBindings;
}

export function syncKeybindLabels(ui) {
  const binds = ui.game.keybinds || DEFAULT_KEYBINDS;
  const K = action => keyLabel(binds, action);
  const tabMap = { buildings: 'tabBuildings', infantry: 'tabInfantry', vehicles: 'tabVehicles', tech: 'tabTech' };
  for (const tab of document.querySelectorAll('#tabs .tab[data-tab]')) {
    const kbd = tab.querySelector('kbd');
    if (kbd && tabMap[tab.dataset.tab]) kbd.textContent = K(tabMap[tab.dataset.tab]);
  }
  const en = isEn();
  const setCmdLabel = (cmd, zh, enTxt, act) => {
    const sp = ui.dockBtns?.[cmd]?.querySelector('span');
    if (sp) sp.innerHTML = `${en ? enTxt : zh}<kbd>${K(act)}</kbd>`;
  };
  setCmdLabel('attackmove', '攻移', 'ATK', 'attackmove');
  setCmdLabel('patrol', '巡逻', 'PATROL', 'patrol');
  setCmdLabel('stop', '停止', 'STOP', 'stop');
  setCmdLabel('idle', '闲兵', 'IDLE', 'idle');
  if (ui.el.dockRevLabel) ui.el.dockRevLabel.innerHTML = `${en ? 'REV' : '倒车'}<kbd>U</kbd>`;
  if (ui.el.dockSmokeLabel) ui.el.dockSmokeLabel.innerHTML = `${en ? 'SMOKE' : '烟幕'}<kbd>Z</kbd>`;
  if (ui.el.dockScatterLabel) ui.el.dockScatterLabel.innerHTML = `${en ? 'SCAT' : '散兵'}<kbd>${K('sell')}</kbd>`;
  if (ui.el.dockForceFireLabel) ui.el.dockForceFireLabel.innerHTML = `${en ? 'BOMB' : '炮击'}<kbd>Alt+G</kbd>`;
  if (ui.el.dockRetreatLabel) ui.el.dockRetreatLabel.innerHTML = `${en ? 'REPAIR' : '伤撤'}<kbd>Alt+R</kbd>`;
  if (ui.el.slowMoBanner) {
    ui.el.slowMoBanner.textContent = en
      ? '⏱ 0.25× TACTICAL SLOW-MO (PRESS ` TO EXIT)'
      : '⏱ 0.25× 战术子弹时间（按 ` 退出）';
  }
  if (ui.el.dockProLabel) ui.el.dockProLabel.textContent = en ? (ui.proHud ? 'MICRO ◂' : 'MICRO ▸') : (ui.proHud ? '微操 ◂' : '微操 ▸');
  const pwMap = en
    ? { pwAttack: 'ATTACK', pwRally: 'RALLY', pwDefend: 'DEFEND', pwDanger: 'DANGER' }
    : { pwAttack: '进攻集火', pwRally: '集结合流', pwDefend: '紧急协防', pwDanger: '敌情警告' };
  for (const [id, txt] of Object.entries(pwMap)) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  }
  const heroKbd = ui.el.unitSkillBtn?.querySelector('kbd');
  if (heroKbd) heroKbd.textContent = K('heroSkill');
  const surgeKbd = ui.el.surgeBtn?.querySelector('kbd');
  if (surgeKbd) surgeKbd.textContent = K('surge');
  // V199: 同步顶栏与指挥坞按钮原生 title 悬停提示，确保切换经典预设或自定义键位后无硬编码旧键
  const homeBtn = document.getElementById('homeBtn');
  if (homeBtn) homeBtn.title = en ? `Center on Base (${K('home')})` : `定位到主基地 (${K('home')})`;
  const pauseBtn = document.getElementById('pauseBtn');
  if (pauseBtn) pauseBtn.title = en ? `Pause / Resume (${K('pause')})` : `暂停 / 继续 (${K('pause')})`;
  const dockTitles = {
    attackmove: en ? `Attack-Move (${K('attackmove')})` : `攻击移动 (${K('attackmove')})`,
    patrol: en ? `Patrol / Repair Building (${K('patrol')})` : `巡逻 / 建筑维修 (${K('patrol')})`,
    hold: en ? `Hold / Guard Stance (${K('hold')})` : `固守 / 警戒 (${K('hold')})`,
    stop: en ? `Stop & Clear Queue (${K('stop')})` : `停止当前指令 (${K('stop')})`,
    idle: en ? `Cycle Idle Combat Unit (${K('idle')})` : `定位空闲战斗单位 (${K('idle')})`,
    scatter: en ? `Smart Scatter (${K('sell')})` : `智能散兵规避 (${K('sell')})`,
  };
  for (const [cmd, tip] of Object.entries(dockTitles)) {
    if (ui.dockBtns?.[cmd]) ui.dockBtns[cmd].title = tip;
  }
  ui._swSig = '';
  ui._prodStripSig = '';
  ui._bossSig = '';
}

export function triggerDockCommand(ui, cmd) {
  if (ui.world.observing || ui.world.winner) return;
  if (['attackmove', 'patrol', 'hold', 'stop', 'idle'].includes(cmd)) {
    ui.input.onKey({ key: '', _action: cmd }, true);
    ui.updateDock();
    return;
  }
  if (cmd === 'reverse') {
    if (ui.world.rift) {
      ui.input?.riftAction?.('rally');
    } else {
      const hasArmor = ui.input.selectedUnits().some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
      if (hasArmor) {
        const next = !ui.input.reverseMode;
        ui.input.clearAimModes?.();
        ui.input.reverseMode = next;
        ui.input.updateCursorState?.();
      }
    }
    ui.updateDock();
    return;
  }
  if (cmd === 'smoke') {
    if (ui.world.rift) {
      ui.input?.riftAction?.('blink');
    } else {
      const ids = ui.input.selectedUnits().map(u => u.id);
      if (ids.length) ui.world.issueCommand(ui.world.localSide, { type: 'smoke', ids });
    }
    ui.updateDock();
    return;
  }
  if (cmd === 'scatter') {
    const ids = ui.input.selectedUnits().map(u => u.id);
    if (ids.length) ui.world.issueCommand(ui.world.localSide, { type: 'scatter', ids });
    ui.updateDock();
    return;
  }
  if (cmd === 'forceFire') {
    const shooters = ui.input.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
    if (shooters.length) {
      const next = !ui.input.forceFireMode;
      ui.input.clearAimModes?.();
      ui.input.forceFireMode = next;
      ui.input.updateCursorState?.();
    }
    ui.updateDock();
    return;
  }
  if (cmd === 'retreatRepair') {
    const ids = ui.input.selectedUnits().map(u => u.id);
    if (ids.length) ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids });
    ui.updateDock();
    return;
  }
  if (cmd === 'context') {
    const me = ui.world.localSide;
    const sel = [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(Boolean);
    const b = sel.find(e => e.kind === 'building' && e.side === me);
    const mcv = sel.find(e => e.type === 'mcv' && e.side === me);
    const siegeUnit = sel.find(e => UNIT_SKILLS.siege.units.includes(e.type) && e.side === me);
    const loadedTransport = sel.find(e => e.kind === 'unit' && e.side === me && e.cargo?.length > 0);
    const occupiedBunker = sel.find(e => e.kind === 'building' && e.side === me && e.garrison?.length > 0);
    const mineEng = sel.find(e => e.kind === 'unit' && e.side === me && UNITS[e.type]?.capture);
    const loadedHarv = sel.find(e => e.kind === 'unit' && e.side === me && e.type === 'harvester' && (e.load || 0) > 0);
    const offlineBlds = sel.filter(e => e.kind === 'building' && e.side === me && e.poweredOff);
    const heldBlds = sel.filter(e => e.kind === 'building' && e.side === me && e.prodPaused && !e.poweredOff && (e.queue?.length || 0) > 0);
    const loopBld = b && (b.type === 'barracks' || b.type === 'factory') ? b : null;
    const packYard = b && b.type === 'yard' && !ui.world.rift ? b : null;
    if (mcv || siegeUnit || loadedTransport || occupiedBunker || mineEng || loadedHarv) ui.input.onKey({ key: '', _action: 'deploy' }, true);
    else if (b && b.hp < b.maxHp) ui.input.onKey({ key: '', _action: 'patrol' }, true);
    else if (offlineBlds.length) ui.world.issueCommand(me, { type: 'togglePower', ids: offlineBlds.map(x => x.id) });
    else if (heldBlds.length) ui.world.issueCommand(me, { type: 'toggleHoldProd', ids: heldBlds.map(x => x.id) });
    else if (loopBld || packYard) ui.input.onKey({ key: '', _action: 'deploy' }, true);
    else if (b && !BUILDINGS[b.type]?.neutral) ui.input.onKey({ key: '', _action: 'sell' }, true);
    else ui.input.onKey({ key: '', _action: 'home' }, true);
    ui.updateDock();
  }
}



function setStyleIfChanged(el, prop, val) {
  if (el?.style && el.style[prop] !== val) el.style[prop] = val;
}

export function layoutTopLeftHud(doc) {
  if (!doc) return {};
  const specs = [
    { id: 'campaignObj', fallbackH: 28, gap: 4 },
    { id: 'campaignBonus', fallbackH: 23, gap: 8 },
    { id: 'swTimers', fallbackH: 58, gap: 8 },
    { id: 'evaComms', fallbackH: 108, gap: 8 },
    { id: 'aceSquadBar', fallbackH: 52, gap: 8 },
  ];
  // 2-Phase Read -> Write layout: batch ALL DOM geometry reads before ANY style mutation (zero forced reflow cascade)
  const wrap = doc.getElementById?.('canvasWrap');
  const wrapW = wrap?.clientWidth || 1180;
  const wrapH = wrap?.clientHeight || 674;
  const alertStripEl = doc.getElementById?.('alertStrip');
  const comboEl = doc.getElementById?.('comboToast');
  const hvFeedEl = doc.getElementById?.('hvFeed');
  const tickerEl = doc.getElementById?.('battleTicker');
  const onboardEl = doc.getElementById?.('onboardCard');
  const groupBarEl = doc.getElementById?.('groupBar');

  const alertW = (alertStripEl && alertStripEl.offsetWidth > 4) ? alertStripEl.offsetWidth : 240;
  const alertH = (alertStripEl && !alertStripEl.hidden)
    ? ((alertStripEl.offsetHeight && alertStripEl.offsetHeight > 4) ? alertStripEl.offsetHeight : 44) : 0;
  const comboH = (comboEl && !comboEl.hidden)
    ? ((comboEl.offsetHeight && comboEl.offsetHeight > 4) ? comboEl.offsetHeight : 44) : 0;
  const tickerH = (tickerEl && !tickerEl.hidden)
    ? ((tickerEl.offsetHeight && tickerEl.offsetHeight > 4) ? tickerEl.offsetHeight : 86) : 0;

  let leftBannerFloor = 0;
  let rightBannerFloor = 12;
  const centerFallbacks = {
    casterBar: { w: 740, top: 10, h: 86 },
    eventPill: { w: 380, top: 10, h: 28 },
    aimBanner: { w: 440, top: 12, h: 44 },
    survivalHUD: { w: 320, top: 10, h: 46 },
    dramaBanner: { w: 420, top: 64, h: 66 },
    bossBar: { w: 480, top: 56, h: 74 },
  };
  for (const cid of Object.keys(centerFallbacks)) {
    const cel = doc.getElementById?.(cid);
    if (!cel || cel.hidden || cel.classList?.contains?.('hidden')) continue;
    const fb = centerFallbacks[cid];
    const cw = (cel.offsetWidth && cel.offsetWidth > 4) ? cel.offsetWidth : fb.w;
    const leftEdge = (wrapW - cw) * 0.5;
    const rightEdge = (wrapW + cw) * 0.5;
    if (leftEdge < 392 || rightEdge > wrapW - alertW - 24) {
      const cTop = parseInt(cel.style?.top, 10) || fb.top;
      const ch = (cel.offsetHeight && cel.offsetHeight > 4) ? cel.offsetHeight : fb.h;
      if (leftEdge < 392) leftBannerFloor = Math.max(leftBannerFloor, cTop + ch + 8);
      if (rightEdge > wrapW - alertW - 24) rightBannerFloor = Math.max(rightBannerFloor, cTop + ch + 8);
    }
  }

  // Read all visible left-stack heights before writing any `top`
  const leftNodes = [];
  for (const s of specs) {
    const el = doc.getElementById?.(s.id);
    if (!el || el.hidden || el.classList?.contains?.('hidden')) continue;
    const h = (el.offsetHeight && el.offsetHeight > 4) ? el.offsetHeight : s.fallbackH;
    leftNodes.push({ s, el, h });
  }

  // Phase 2: Pure writes (dirty-checked so unchanged frames perform zero DOM mutations)
  let y = 12;
  const tops = {};
  for (const { s, el, h } of leftNodes) {
    if (s.id === 'evaComms' && leftBannerFloor > y) y = leftBannerFloor;
    setStyleIfChanged(el, 'top', `${y}px`);
    tops[s.id] = y;
    y += h + s.gap;
  }

  let rightY = rightBannerFloor;
  if (alertStripEl && !alertStripEl.hidden && alertStripEl.style) {
    setStyleIfChanged(alertStripEl, 'top', `${rightY}px`);
    tops.alertStrip = rightY;
    rightY += alertH + 8;
  }
  if (comboEl && !comboEl.hidden && comboEl.style) {
    const comboTop = Math.max(62, rightY);
    setStyleIfChanged(comboEl, 'top', `${comboTop}px`);
    tops.comboToast = comboTop;
    rightY = comboTop + comboH + 8;
  }
  if (hvFeedEl && !hvFeedEl.hidden && hvFeedEl.style) {
    const hvTop = Math.max(12, rightY);
    setStyleIfChanged(hvFeedEl, 'top', `${hvTop}px`);
    tops.hvFeed = hvTop;
  }
  if (tickerEl && !tickerEl.hidden && tickerEl.style) {
    const defaultBottom = 205;
    const minBottom = 88;
    const maxAllowedBottom = wrapH - y - tickerH - 8;
    if (maxAllowedBottom < minBottom) {
      setStyleIfChanged(tickerEl, 'visibility', 'hidden');
      setStyleIfChanged(tickerEl, 'pointerEvents', 'none');
      tops.battleTickerHidden = true;
    } else {
      setStyleIfChanged(tickerEl, 'visibility', '');
      setStyleIfChanged(tickerEl, 'pointerEvents', '');
      const clampedBottom = Math.min(defaultBottom, Math.max(minBottom, Math.floor(maxAllowedBottom)));
      setStyleIfChanged(tickerEl, 'bottom', clampedBottom < defaultBottom ? `${clampedBottom}px` : '');
      tops.battleTickerBottom = clampedBottom;
    }
  }
  if (onboardEl && !onboardEl.hidden && onboardEl.style) {
    const grpOpen = !!(groupBarEl && !groupBarEl.hidden);
    setStyleIfChanged(onboardEl, 'bottom', grpOpen ? '118px' : '');
    tops.onboardBottom = grpOpen ? 118 : 92;
  }
  return tops;
}

export function layoutTopCenterHud(doc) {
  if (!doc) return {};
  const riftHud = doc.getElementById?.('riftHUD');
  const objEl = (riftHud && !riftHud.hidden) ? doc.getElementById?.('objective') : null;
  const casterEl = doc.getElementById?.('casterBar');
  const survEl = doc.getElementById?.('survivalHUD');
  const slowEl = doc.getElementById?.('slowMoBanner');
  const eventEl = doc.getElementById?.('eventPill');
  const bossEl = doc.getElementById?.('bossBar');
  const alertEl = doc.getElementById?.('alertBanner');
  const aimEl = doc.getElementById?.('aimBanner');
  const dramaEl = doc.getElementById?.('dramaBanner');

  const objOpen = !!(objEl && !objEl.hidden);
  const casterOpen = !!(casterEl && !casterEl.hidden && !casterEl.classList?.contains?.('hidden'));
  const survOpen = !!(survEl && !survEl.hidden);
  const slowOpen = !!(slowEl && !slowEl.hidden);
  const eventOpen = !!(eventEl && !eventEl.hidden);
  const bossOpen = !!(bossEl && !bossEl.hidden);
  const alertOpen = !!(alertEl && !alertEl.hidden && alertEl.style?.display !== 'none' && String(alertEl.textContent || '').trim().length > 0);
  const aimOpen = !!(aimEl && !aimEl.hidden);
  const dramaOpen = !!(dramaEl && !dramaEl.hidden);

  // Phase 1: Batch ALL offsetHeight reads before any style.top write
  const hObj = objOpen ? ((objEl.offsetHeight && objEl.offsetHeight > 4) ? objEl.offsetHeight : 54) : 0;
  const hCaster = casterOpen ? ((casterEl.offsetHeight && casterEl.offsetHeight > 4) ? casterEl.offsetHeight : 86) : 0;
  const hSurv = survOpen ? ((survEl.offsetHeight && survEl.offsetHeight > 4) ? survEl.offsetHeight : 46) : 0;
  const hSlow = slowOpen ? ((slowEl.offsetHeight && slowEl.offsetHeight > 4) ? slowEl.offsetHeight : 28) : 0;
  const hEvent = eventOpen ? ((eventEl.offsetHeight && eventEl.offsetHeight > 4) ? eventEl.offsetHeight : 28) : 0;
  const hBoss = bossOpen ? ((bossEl.offsetHeight && bossEl.offsetHeight > 4) ? bossEl.offsetHeight : 74) : 0;
  const hAlert = alertOpen ? ((alertEl.offsetHeight && alertEl.offsetHeight > 4) ? alertEl.offsetHeight : 32) : 0;
  const hAim = aimOpen ? ((aimEl.offsetHeight && aimEl.offsetHeight > 4) ? aimEl.offsetHeight : 44) : 0;

  // Phase 2: Apply dirty-checked style.top writes
  const tops = {};
  let y = 10;
  if (objOpen) {
    tops.objective = 0;
    y = hObj + 6;
  }
  if (casterOpen) {
    const cTop = Math.max(10, y);
    setStyleIfChanged(casterEl, 'top', `${cTop}px`);
    tops.casterBar = cTop;
    y = cTop + hCaster + 8;
  }
  if (survOpen) {
    const sTop = Math.max(10, y);
    setStyleIfChanged(survEl, 'top', `${sTop}px`);
    tops.survivalHUD = sTop;
    y = sTop + hSurv + 8;
  }
  if (slowOpen) {
    const slowTop = Math.max(10, y);
    setStyleIfChanged(slowEl, 'top', `${slowTop}px`);
    tops.slowMoBanner = slowTop;
    y = slowTop + hSlow + 6;
  }
  if (eventOpen) {
    const evTop = Math.max(10, y);
    setStyleIfChanged(eventEl, 'top', `${evTop}px`);
    tops.eventPill = evTop;
    y = evTop + hEvent + 6;
  }
  if (bossOpen) {
    const bossTop = Math.max(10, y);
    setStyleIfChanged(bossEl, 'top', `${bossTop}px`);
    tops.bossBar = bossTop;
    y = bossTop + hBoss + 6;
  }
  if (alertOpen) {
    const alertTop = Math.max(10, y);
    setStyleIfChanged(alertEl, 'top', `${alertTop}px`);
    tops.alertBanner = alertTop;
    y = alertTop + hAlert + 6;
  }
  if (aimOpen) {
    const aimTop = Math.max(12, y);
    setStyleIfChanged(aimEl, 'top', `${aimTop}px`);
    tops.aimBanner = aimTop;
    y = aimTop + hAim + 6;
  }
  if (dramaOpen) {
    const dTop = Math.max(12, y);
    setStyleIfChanged(dramaEl, 'top', `${dTop}px`);
    tops.dramaBanner = dTop;
  }
  return tops;
}

