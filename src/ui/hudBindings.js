// Red Alert L4 HUD DOM Event Bindings, Keybind Labels, Dock Dispatcher & Stack Layout
// Modular subsystem operating on the HudHost contract.

import { UNITS, BUILDINGS } from '../config.js';
import { resultTable } from './scoreboard.js';
import { isEn } from '../i18n/i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import { resolveSuperTimerTarget, resolveHudHoverSpotlightIds, computeTabSubgroupState, collectCasterSummary, collectWoundedUnitIds } from './hudSelectors.js';
import { buildPowerTooltipHtml, buildEconomyTooltipHtml, buildControlGroupTooltipHtml, buildDoctrineTooltipHtml, buildSurgeTooltipHtml, buildSuperweaponTooltipHtml } from './hudTooltips.js';
import { initUiSettingsAndDockBindings } from './hudSettingsBindings.js';
export { syncKeybindLabels, triggerDockCommand, layoutTopLeftHud, layoutTopCenterHud } from './hudDockActions.js';

export function initUiDomBindings(ui) {
  const { game } = ui;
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
      const cancelEl = e.target?.closest?.('.ps-cancel-btn[data-cancel-item]');
      if (cancelEl) {
        if (ui.world.observing || ui.world.replaying || ui.world.winner) return;
        e.stopPropagation();
        ui.game.userPlay = true;
        const bldId = cancelEl.dataset.cancelBld ? Number(cancelEl.dataset.cancelBld) : null;
        ui.world.issueCommand(ui.world.localSide, { type: 'cancelProduce', item: cancelEl.dataset.cancelItem, n: 1, buildingId: bldId });
        ui.sound?.play?.({ type: 'click' });
        ui._prodStripSig = '';
        ui.updateProdStrip();
        ui.updateBuildGrid();
        return;
      }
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
        if (typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile')) {
          window.dispatchEvent(new CustomEvent('fw:mobile-close-drawer'));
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
  const extractBtn = typeof document !== 'undefined' ? document.getElementById('extractWinBtn') : null;
  if (extractBtn) {
    extractBtn.onclick = () => {
      if (ui.game.paused || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'survivalExtract' });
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
      ui.el.statsGrid.innerHTML = resultTable(ui.world, ui.debriefMetric, { analyticsOpen: true });
    };
  }

  return initUiSettingsAndDockBindings(ui);
}

