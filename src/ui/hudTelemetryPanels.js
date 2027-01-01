// Red Alert L4 HUD Theater Telemetry & Strip Panels (Alerts, Advisor, Hover Card, Super Timers, Caster, Ticker, Prod Strip, Aim Banner)
// Acyclic sibling module re-exported by hudPanels.js.

import { computeCounterAdvisor } from '../sim/tacticalUx.js';
import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import { collectTacticalAlerts } from '../data/alertRules.js';
import {
  buildHoverCardData,
  collectSuperTimers,
  resolveSuperTimerTarget,
  collectBattleTicker,
  collectCasterSummary,
  collectProductionQueues,
  buildAimBannerData,
  collectTheaterEventPill,
} from './hudSelectors.js';

// V47 顶栏动态实时战区反制建议一键胶囊（严守迷雾，零 DOM 抖动）
export function updateCounterAdvisor(ui) {
  const el = ui.el.advisorPill;
  if (!el) return;
  const adv = computeCounterAdvisor(ui.world, ui.world.localSide, { en: isEn() });
  el.hidden = !adv;
  if (!adv) { ui._advSig = ''; return; }
  const actKey = adv.action ? `${adv.action.type || ''}:${adv.action.item || ''}:${adv.action.id ?? ''}` : '';
  const sig = `${adv.id}:${adv.text}:${adv.cta}:${adv.canAfford}:${actKey}`;
  if (sig === ui._advSig) return;
  ui._advSig = sig;
  el.className = `tone-${adv.tone || 'amber'}${adv.canAfford ? '' : ' cant-afford'}`;
  el.innerHTML = `<span>${adv.icon} ${adv.text}</span><em>${adv.cta}</em>`;
  ui._lastAdv = adv;
  el.onmouseover = () => {
    const cur = ui._lastAdv;
    if (!cur) return;
    if (cur.focusPt) ui.game.hoverCoordBeacon = cur.focusPt;
    if (cur.highlightIds?.length) ui.game.hoverHudIds = new Set(cur.highlightIds);
  };
  el.onmouseleave = () => {
    ui.game.hoverCoordBeacon = null;
    if (ui._lastAdv?.highlightIds?.length) ui.game.hoverHudIds = null;
  };
  el.onclick = () => {
    ui.game.userPlay = true;
    ui.game.hoverCoordBeacon = null;
    if (adv.highlightIds?.length) ui.game.hoverHudIds = null;
    const ok = ui.world.issueCommand(ui.world.localSide, adv.action);
    if (ok) ui.sound?.play?.({ type: 'select' });
    else ui.sound?.play?.({ type: 'error' });
    ui._advSig = '';
    ui.update();
  };
}

// V47/V51 0.25x 战术子弹时间 & 智能后勤副官顶栏按钮同步
export function updateSlowMoHud(ui) {
  const en = isEn();
  const on = !!ui.game.tacticalSlow && !ui.game.isLan && !ui.world.observing && !ui.world.replaying && !ui.world.winner;
  if (ui.el.slowMoBtn) {
    ui.el.slowMoBtn.hidden = !!ui.game.isLan || !!ui.world.observing || !!ui.world.replaying;
    ui.el.slowMoBtn.classList.toggle('active', on);
    ui.el.slowMoBtn.setAttribute('aria-pressed', String(on));
  }
  if (ui.el.autoMacroBtn) {
    const hideMacro = !!ui.world.rift || !!ui.world.observing || !!ui.world.replaying;
    ui.el.autoMacroBtn.hidden = hideMacro;
    if (!hideMacro) {
      const autoOn = !!ui.world.autoMacro?.[ui.world.localSide];
      ui.el.autoMacroBtn.classList.toggle('active', autoOn);
      ui.el.autoMacroBtn.setAttribute('aria-pressed', String(autoOn));
      ui.el.autoMacroBtn.textContent = en ? (autoOn ? '⚙ AUTO' : 'AUTO') : (autoOn ? '⚙ 副官' : '副官');
      if (!ui._autoMacroBound) {
        ui._autoMacroBound = true;
        ui.el.autoMacroBtn.onclick = () => {
          if (ui.world.winner || ui.world.observing || ui.world.replaying) return;
          const cur = !!ui.world.autoMacro?.[ui.world.localSide];
          ui.world.issueCommand(ui.world.localSide, { type: 'setAutoMacro', enabled: !cur });
          ui.updateSlowMoHud();
        };
      }
    }
  }
  if (ui.el.slowMoBanner) ui.el.slowMoBanner.hidden = !on;
  if (typeof document !== 'undefined') document.body?.classList?.toggle('tactical-slow', on);
}

// PR #36 右上角可交互战场态势警报胶囊刷新（签名缓存防 DOM 抖动，点击可靠）
export function updateAlertStrip(ui) {
  const el = ui.el.alertStrip;
  if (!el) return;
  const alerts = collectTacticalAlerts(ui.world, isEn());
  el.hidden = !alerts.length;
  if (!alerts.length) {
    if (ui._alertSig !== '') { ui._alertSig = ''; el.innerHTML = ''; }
    else if (el.innerHTML) { el.innerHTML = ''; }
    return;
  }
  const sig = alerts.map(a => `${a.kind}:${a.label}:${a.count ?? ''}:${a.canShed ? 1 : 0}:${a.id ?? ''}:${a.item ?? ''}:${a.x != null ? Math.round(a.x) : ''}:${a.y != null ? Math.round(a.y) : ''}`).join('|');
  if (ui._alertSig === sig) return;
  ui._alertSig = sig;
  const en = isEn();
  const ICONS = {
    incomingStrike: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/><path stroke="currentColor" stroke-width="1.5" d="M8 0.5v2.5M8 13v2.5M0.5 8H3M13 8h2.5"/></svg>',
    airThreat: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.5 14.5 13H1.5L8 1.5zm-.8 4v3.8h1.6V5.5H7.2zm0 4.8v1.6h1.6v-1.6H7.2z"/></svg>',
    harvDanger: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.5 14.5 8 8 14.5 1.5 8 8 1.5zm-.8 3.2v4.1h1.6V4.7H7.2zm0 5.1v1.6h1.6V9.8H7.2z"/></svg>',
    superReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.2a6.8 6.8 0 1 0 0 13.6A6.8 6.8 0 0 0 8 1.2zm0 2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zm0 2.3L5.6 8.6h2L6.8 11l3.6-3.3h-2L9.2 5.5z"/></svg>',
    surgeReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1.2C6.4 3.4 4.8 6 4.8 8.8c0 2.7 1.8 5 4.4 5.7-1.1-1.3-1.2-2.9-.2-4.2.9 1.2 1.8 2 1.8 3.6 1.7-1.1 2.7-3 2.7-5.2 0-2.8-1.6-5.3-4.1-7.5z"/></svg>',
    protocolReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1 10.6 5.4 15 8l-4.4 2.6L8 15l-2.6-4.4L1 8l4.4-2.6L8 1z"/></svg>',
    lowPower: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3 9h4.2L6.6 15 13 7H8.8L9.4 1z"/></svg>',
    idleHarv: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 2 13.5 8 8 14 2.5 8 8 2zm0 3.2L5.2 8 8 10.8 10.8 8 8 5.2z"/></svg>',
    supplyCrate: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2.5 4.2 8 1.5l5.5 2.7v7.6L8 14.5l-5.5-2.7V4.2zm1.5.9v5.6L7.3 12.4V6.8L4 5.1zm8 0L8.7 6.8v5.6l3.3-1.7V5.1z"/></svg>',
    readyBuild: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 13V6l6-4 6 4v7H9.8V9.2H6.2V13H2z"/></svg>',
    prodOnHold: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3.4" height="11" rx="0.8" fill="currentColor"/><rect x="9.1" y="2.5" width="3.4" height="11" rx="0.8" fill="currentColor"/></svg>',
    idleProd: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M7 1h2l.5 2a5.2 5.2 0 0 1 1.5.6l1.7-1.1 1.4 1.4-1.1 1.7c.3.5.5 1 .6 1.5l2 .5v2l-2 .5a5.2 5.2 0 0 1-.6 1.5l1.1 1.7-1.4 1.4-1.7-1.1c-.5.3-1 .5-1.5.6L9 15H7l-.5-2a5.2 5.2 0 0 1-1.5-.6l-1.7 1.1-1.4-1.4 1.1-1.7a5.2 5.2 0 0 1-.6-1.5L.5 9V7l2-.5c.1-.5.3-1 .6-1.5L2 3.3l1.4-1.4L5 3c.5-.3 1-.5 1.5-.6L7 1zm1 4.5A2.5 2.5 0 1 0 8 10.5 2.5 2.5 0 0 0 8 5.5z"/></svg>',
  };
  el.innerHTML = alerts.map(a => {
    const actPill = a.kind === 'lowPower' && a.canShed
      ? `<span class="t-alert-act" data-al-act="shedPower" title="${en ? 'Emergency load-shed non-defense buildings to restore turrets [Alt+U]' : '紧急关停非防御耗电建筑，立即恢复前线防御塔电力 [Alt+U]'}">${en ? '⚡ SHED' : '⚡ 减载'}</span>`
      : a.kind === 'harvDanger' && a.id != null
        ? `<span class="t-alert-act" data-al-act="escortHarv" data-hid="${a.id}" title="${en ? 'Dispatch nearest 2 idle combat units to escort this Harvester' : '立即派遣最近 2 支空闲战力护航遇袭采矿车'}">${en ? '🛡 ESCORT' : '🛡 护航'}</span>`
        : a.kind === 'prodOnHold'
          ? `<span class="t-alert-act" data-al-act="resumeHold" title="${en ? 'Resume all ON HOLD production queues immediately' : '一键恢复所有暂挂生产线的排队进度'}">${en ? '▶ RESUME' : '▶ 恢复'}</span>`
          : a.kind === 'idleHarv'
            ? `<span class="t-alert-act" data-al-act="resumeMine" title="${en ? 'Dispatch all idle Harvesters to nearest safe ore veins without leaving combat' : '不切离前线视角，一键派所有闲置采矿车恢复安全采矿'}">${en ? '⛏ MINE' : '⛏ 采矿'}</span>`
            : a.kind === 'superReady'
              ? `<span class="t-alert-act" data-al-act="armSuper" title="${en ? 'Enter Superweapon targeting mode immediately' : '立即进入超级武器瞄准发射模式'}">${a.isNuke ? (en ? '☢ ARM' : '☢ 瞄准') : (en ? '⚡ ARM' : '⚡ 瞄准')}</span>`
              : a.kind === 'surgeReady'
                ? `<span class="t-alert-act" data-al-act="triggerSurge" title="${en ? 'Trigger Tactical Surge army-wide overclock immediately [T]' : '立即触发全军战术狂热超频爆发 [T]'}">${en ? '🔥 SURGE' : '🔥 爆发'}</span>`
                : a.kind === 'protocolReady'
                  ? `<span class="t-alert-act" data-al-act="castProtocol" title="${en ? 'Cast Sub-Faction Field Protocol immediately [Alt+Q]' : '立即释放子阵营王牌战术协议 [Alt+Q]'}">${a.icon || '⚡'} ${en ? 'CAST' : '释放'}</span>`
                  : a.kind === 'incomingStrike' && a.atRisk > 0
                ? `<span class="t-alert-act" data-al-act="evadeStrike" data-sx="${a.x.toFixed(1)}" data-sy="${a.y.toFixed(1)}" data-sr="${a.r.toFixed(1)}" title="${en ? 'Radially scatter all friendly units out of superweapon blast zone immediately' : '立即将爆心半径内全部友军向外径向紧急疏散'}">${en ? '💨 EVADE' : '💨 疏散'}</span>`
                : '';
    return `<button type="button" class="t-alert ${a.tone}" data-kind="${a.kind}"${a.id != null ? ` data-id="${a.id}"` : ''}${a.tab ? ` data-tab="${a.tab}"` : ''}${a.x != null ? ` data-x="${a.x.toFixed(1)}" data-y="${a.y.toFixed(1)}"` : ''}><span class="t-alert-ico">${ICONS[a.kind] || ''}</span><b>${a.label}</b><small>${a.sub}</small>${actPill}</button>`;
  }).join('');
}

// PR #37 悬停目标即时战术侦察卡片刷新（单选已展示同实体或三选一浮层展开时自动避让隐藏，签名缓存零抖动）
export function updateHoverCard(ui) {
  const el = ui.el.hoverCard;
  if (!el) return;
  const pickerOpen = !!(ui.el.tacticalPicker && !ui.el.tacticalPicker.hidden)
    || !!(ui.el.modulePicker && !ui.el.modulePicker.hidden);
  if (pickerOpen) {
    el.hidden = true;
    ui._hoverSig = '';
    return;
  }
  const hid = ui.game.hoverId;
  const redundant = hid != null && ui.game.selection.size === 1 && ui.game.selection.has(hid);
  const ent = (hid != null && !redundant && !ui.world.winner) ? ui.world.entities.get(hid) : null;
  const selUnits = ent && ui.game.selection.size
    ? [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(u => u && !u.dead && u.kind === 'unit')
    : null;
  const data = ent ? buildHoverCardData(ui.world, ent, isEn(), selUnits) : null;
  el.hidden = !data;
  if (!data) { ui._hoverSig = ''; return; }
  // V87 新手特训卡 (#onboardCard) 可见时自动停靠画布右下角，杜绝左下角层级遮挡
  const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
  el.classList.toggle('dock-right', !!(obEl && !obEl.hidden));
  const sig = `${isEn() ? 'e' : 'z'}:${ent.id}:${data.name}:${data.relLabel}:${data.hpText}:${data.shieldPct ?? ''}:${data.tags.map(t => t.text).join(',')}:${data.matchup?.label ?? ''}:${data.note}`;
  if (ui._hoverSig === sig) return;
  ui._hoverSig = sig;
  el.style.setProperty('--hc-col', data.color);
  const barCol = data.hpPct > 55 ? '#65e69a' : data.hpPct > 28 ? '#ffd866' : '#ff6b62';
  const shdHtml = data.shieldPct != null ? `<div class="hc-shd"><i style="width:${data.shieldPct}%"></i></div>` : '';
  const matchHtml = data.matchup
    ? `<div class="hc-matchup tone-${data.matchup.tone}">${data.matchup.label}</div>`
    : '';
  const tagsHtml = data.tags.length
    ? `<div class="hc-tags">${data.tags.map(t => `<span class="hc-tag${t.warn ? ' warn' : ''}">${t.text}</span>`).join('')}</div>`
    : '';
  const noteHtml = data.note ? `<div class="hc-note">${data.note}</div>` : '';
  el.innerHTML = `<div class="hc-head"><span class="hc-name">${data.name}</span><span class="hc-rel">${data.relLabel}</span></div>`
    + `<div class="hc-bar-row"><div class="hc-bar"><i style="width:${data.hpPct}%;background:${barCol}"></i></div><span class="hc-hp">${data.hpText}</span></div>`
    + shdHtml + matchHtml + tagsHtml + noteHtml;
}

// PR #38 经典红警全局超级武器倒计时条刷新（签名缓存防抖，己方就绪可点击开火）
export function updateSuperTimers(ui) {
  const el = ui.el.swTimers;
  if (!el) return;
  const timers = collectSuperTimers(ui.world, isEn(), ui.game.keybinds || DEFAULT_KEYBINDS);
  el.hidden = !timers.length;
  if (!timers.length) { ui._swSig = ''; return; }
  const en = isEn();
  const swK = keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'superweapon');
  const sig = timers.map(t => {
    const nav = resolveSuperTimerTarget(ui.world, t.side);
    return `${t.side}:${t.label}:${t.clock}:${t.urgent ? 1 : 0}:${nav ? nav.action : 'none'}`;
  }).join('|') + `|${en ? 1 : 0}|${swK}`;
  if (ui._swSig === sig) return;
  ui._swSig = sig;
  const ION_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3 9h4.2L6.6 15 13 7H8.8L9.4 1z"/></svg>';
  const NUKE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.1" fill="currentColor"/><path fill="currentColor" d="M8 1.4a6.6 6.6 0 0 1 5.7 3.3l-2.6 1.5A3.6 3.6 0 0 0 8 4.4V1.4zm5.7 9.9A6.6 6.6 0 0 1 8 14.6v-3a3.6 3.6 0 0 0 3.1-1.8l2.6 1.5zM2.3 4.7A6.6 6.6 0 0 0 2.3 11.3l2.6-1.5a3.6 3.6 0 0 1 0-3.6L2.3 4.7z"/></svg>';
  el.innerHTML = timers.map(t => {
    const nav = resolveSuperTimerTarget(ui.world, t.side);
    const clickable = !!nav;
    const cls = `sw-row${t.hostile ? ' hostile' : ''}${t.urgent ? ' urgent' : ''}${t.ready ? ' ready' : ''}${clickable ? ' clickable' : ''}`;
    const tip = nav?.action === 'aim'
      ? (en ? `Click to aim & fire Superweapon [${swK}]` : `点击立即瞄准发射超级武器 [${swK}]`)
      : nav?.action === 'focus'
        ? (en ? 'Click to center camera on Superweapon command base' : '点击跳转视角定位该超级武器指挥基地')
        : '';
    const tag = clickable ? `button type="button" data-sw-side="${t.side}" title="${tip}"` : 'div';
    const close = clickable ? 'button' : 'div';
    return `<${tag} class="${cls}" style="--sw-col:${t.color}"><span class="sw-ico">${t.isNuke ? NUKE_SVG : ION_SVG}</span><span class="sw-name">${t.label}</span><span class="sw-clock">${t.clock}</span></${close}>`;
  }).join('');
}

// V97: 动态战区天象倒计时胶囊（暴风雪/离子风暴存续期间常驻可读）
export function updateEventPill(ui) {
  const el = ui.el.eventPill;
  if (!el) return;
  const data = collectTheaterEventPill(ui.world, isEn());
  if (!data) {
    if (!el.hidden) el.hidden = true;
    ui._eventPillSig = '';
    return;
  }
  el.hidden = false;
  const en = isEn();
  const sig = `${data.kind}:${data.clock}:${data.effect}:${en ? 'e' : 'z'}`;
  if (ui._eventPillSig === sig) return;
  ui._eventPillSig = sig;
  el.className = `ev-pill tone-${data.kind}`;
  el.innerHTML = `<span class="ev-ico">${data.icon}</span><b>${data.title}</b><span class="ev-clk">${data.clock}</span><small>${data.effect}</small>`;
  if (Number.isFinite(data.x) && Number.isFinite(data.y)) {
    el.title = en ? 'Click to jump camera to active Drop Zone' : '点击立即跳转镜头至战略空投热点';
    el.onclick = () => {
      if (ui.camera) {
        ui.camera.x = data.x;
        ui.camera.y = data.y;
        if (ui.game) ui.game.userCam = true;
        ui.game?.minimap?.pingFocus?.(data.x, data.y, '#ffd866');
      }
    };
  } else {
    el.title = '';
    el.onclick = null;
  }
}

// PR #39 左中侧实时可点击战地编年简报栏刷新（签名缓存零抖动；新手特训卡显示时自动避让防重叠）
export function updateBattleTicker(ui) {
  const el = ui.el.battleTicker;
  if (!el) return;
  const choiceOpen = !ui.world.winner && !ui.world.observing && !ui.world.replaying && !!ui.world.rewards?.pendingChoice;
  const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
  const obOpen = !!(obEl && !obEl.hidden);
  if (choiceOpen || obOpen) { el.hidden = true; return; }
  const rows = collectBattleTicker(ui.world, isEn());
  el.hidden = !rows.length;
  if (!rows.length) { ui._btSig = ''; return; }
  const sig = rows.map(r => `${r.tick}:${r.kind}:${r.text}`).join('|');
  if (ui._btSig === sig) return;
  ui._btSig = sig;
  el.innerHTML = rows.map(r => {
    const jump = r.x != null && r.y != null;
    const rx = Number(r.x) || 0, ry = Number(r.y) || 0;
    const tag = jump ? `button type="button" data-x="${rx}" data-y="${ry}"` : 'div';
    const close = jump ? 'button' : 'div';
    return `<${tag} class="bt-row${jump ? ' jump' : ''}" style="--bt-col:${esc(r.color)}"><span class="bt-time">${esc(r.clock)}</span><span class="bt-text">${esc(r.text)}</span>${jump ? '<span class="bt-pin">⌖</span>' : ''}</${close}>`;
  }).join('');
}

// PR #40 电竞观战 / 录像回放顶部双边对比播报条刷新
export function updateCasterBar(ui) {
  const el = ui.el.casterBar;
  if (!el) return;
  const en = isEn();
  const data = collectCasterSummary(ui.world, en);
  el.hidden = !data;
  if (!data) { ui._casterSig = ''; return; }
  const { left, right, leftShare, modeTag } = data;
  const obsVis = ui.world.observerVision || null;
  const leftTech = ui.world.upgrades?.[left.leadSide]?.owned?.size || 0;
  const rightTech = ui.world.upgrades?.[right.leadSide]?.owned?.size || 0;
  const sig = `${en}|${obsVis || 'all'}|${modeTag}|${left.credits}:${left.armyValue}:${left.killsValue}:${leftTech}:${left.aces}:${left.landmarks}:${left.superStatus?.label || ''}:${left.queues.join(',')}|${right.credits}:${right.armyValue}:${right.killsValue}:${rightTech}:${right.aces}:${right.landmarks}:${right.superStatus?.label || ''}:${right.queues.join(',')}`;
  if (ui._casterSig === sig) return;
  ui._casterSig = sig;
  const renderSide = (tm, cls, techN) => {
    const qLine = tm.queues.length
      ? `<div class="cb-queue">${en ? 'Prod: ' : '在产：'}${tm.queues.join(' · ')}</div>`
      : `<div class="cb-queue" style="opacity:.55">${en ? 'Prod: Idle' : '产线空闲'}</div>`;
    const head = cls === 'left'
      ? `<div class="cb-head"><span class="cb-name">${tm.name}</span><span class="cb-funds">$${tm.credits.toLocaleString()}</span></div>`
      : `<div class="cb-head"><span class="cb-funds">$${tm.credits.toLocaleString()}</span><span class="cb-name">${tm.name}</span></div>`;
    const activeVis = obsVis === tm.leadSide ? ' vis-focus' : '';
    const lmChip = tm.landmarks > 0 ? `<span title="${en ? 'Captured Strategic Landmarks' : '已占战略地标'}">🚩${tm.landmarks}</span>` : '';
    const aceChip = tm.aces > 0 ? `<span style="color:#ffd85e" title="${en ? 'Lv2+ Veteran Aces' : 'Lv2+ 王牌精锐'}">★${tm.aces}</span>` : '';
    const swChip = tm.superStatus ? `<span style="color:${tm.superStatus.ready ? '#62f6ff' : '#ffb866'};font-weight:800">${tm.superStatus.label}</span>` : '';
    return `<button type="button" class="cb-team ${cls}${activeVis}" data-side="${tm.leadSide}" style="--cb-col:${tm.color}">${head}<div class="cb-stats"><span>${en ? 'ARMY' : '现役'} $${tm.armyValue.toLocaleString()}</span><span>${en ? 'KILLS' : '战果'} $${tm.killsValue.toLocaleString()}</span><span>${en ? 'HARV' : '矿车'} ×${tm.harvs}</span><span>🔬 ${techN}</span>${lmChip}${aceChip}${swChip}</div>${qLine}</button>`;
  };
  const visLabel = obsVis === left.leadSide
    ? (en ? '👁 T1 FOG' : '👁 1队视野')
    : obsVis === right.leadSide
      ? (en ? '👁 T2 FOG' : '👁 2队视野')
      : (en ? '👁 ALL' : '👁 全图');
  const visTip = en ? 'Switch Fog-of-War perspective (All / Team 1 / Team 2) · Hotkey [V] · [N] Jump to Hotspot' : '切换战争迷雾视野（全图 / 1队 / 2队）· 快捷键 [V] · [N] 跳转交火热点';
  el.innerHTML = `<div class="cb-row">${renderSide(left, 'left', leftTech)}<div class="cb-vs"><b>VS</b><small>${modeTag}</small><button type="button" class="cb-vis-btn${obsVis ? ' filtered' : ''}" title="${visTip}">${visLabel}</button></div>${renderSide(right, 'right', rightTech)}</div>`
    + `<div class="cb-bar"><i style="width:${leftShare}%;background:${left.color}"></i><i style="width:${100 - leftShare}%;background:${right.color}"></i></div>`;
}

// PR #42 侧栏全局在产产线监视带刷新（跨页一屏掌握全部在产队列）
export function updateProdStrip(ui) {
  const el = ui.el.prodStrip;
  if (!el) return;
  if (!ui.scoreboard.board.hidden) { el.hidden = true; return; }
  const en = isEn();
  const rows = collectProductionQueues(ui.world, en, ui.game.keybinds || DEFAULT_KEYBINDS);
  el.hidden = !rows.length;
  if (!rows.length) { ui._prodStripSig = ''; return; }
  const sig = `${en}|${ui.tab}|` + rows.map(r => `${r.id}:${r.badge}:${r.item}:${r.count}:${Math.floor(r.pct / 2)}:${r.etaSec ?? ''}:${r.loop ? 1 : 0}:${r.ready ? 1 : 0}:${r.lowPower ? 1 : 0}:${r.paused ? 1 : 0}:${r.onHold ? 1 : 0}`).join('|');
  if (ui._prodStripSig === sig) return;
  ui._prodStripSig = sig;
  el.innerHTML = rows.map(r => {
    const cls = `ps-pill${r.ready ? ' ready' : ''}${r.paused && !r.ready ? ' paused' : ''}${r.loop ? ' loop' : ''}${r.lowPower && !r.ready && !r.paused ? ' low' : ''}${r.tab === ui.tab ? ' active-tab' : ''}`;
    const hc = r.headCount ?? r.count;
    const other = Math.max(0, r.count - hc);
    const countTag = other > 0
      ? (hc > 1 ? `×${hc}+${other}` : `+${other}`)
      : (r.count > 1 ? `×${r.count}` : '');
    const etaLabel = r.etaSec != null ? `${r.etaSec}s` : `${r.pct}%`;
    const stat = r.ready
      ? (en ? 'READY' : '就绪')
      : r.poweredOff
        ? (en ? '⏻ OFF' : '⏻ 断电')
        : r.onHold
          ? (en ? '⏸ HOLD' : '⏸ 暂挂')
          : (r.loop ? `∞${countTag || `×${r.count}`} ${etaLabel}` : (countTag ? `${countTag} ${etaLabel}` : etaLabel));
    const etaTip = r.etaSec != null ? ` · ~${r.etaSec}s` : '';
    const tip = r.ready
      ? (en ? `${r.name} ready · Click to focus base & place · Right-click cancel` : `${r.name} 已就绪 · 点击定位基地放置 · 右键取消`)
      : r.poweredOff
        ? (en ? `${r.name} paused (building powered off · click to select & press [U] or [Alt+U] to restore)` : `${r.name} 已暂停（建筑断电待机 · 点击选中后按 U 或 Alt+U 恢复供电）`)
        : r.onHold
          ? (en ? `${r.name} ON HOLD (${r.pct}% preserved) · Click ▶ to resume · Right-click cancel` : `${r.name} 生产暂挂中（保留 ${r.pct}% 进度）· 点 ▶ 恢复 · 右键取消`)
          : (en ? `${r.name} (${r.pct}%${etaTip}) · Click select · 2× focus · ⏸ Hold · Shift+Click +1 · Right-click cancel` : `${r.name}（${r.pct}%${etaTip}）· 左键选中 · 双击定位 · ⏸ 暂挂 · Shift+左键加排 · 右键取消`);
    const holdChip = (!r.ready && !r.poweredOff)
      ? `<span class="ps-hold-btn${r.onHold ? ' active' : ''}" data-hold-id="${r.id}" title="${r.onHold ? (en ? 'Resume production' : '恢复生产') : (en ? 'Put queue ON HOLD (preserves progress)' : '暂挂生产（保留当前进度）')}">${r.onHold ? '▶' : '⏸'}</span>`
      : '';
    const cancelChip = `<span class="ps-cancel-btn" data-cancel-item="${r.item}" data-cancel-bld="${r.id}" title="${en ? 'Cancel 1 queued item' : '取消 1 项排队'}">×</span>`;
    return `<button type="button" class="${cls}" data-id="${r.id}" data-tab="${r.tab}" data-item="${r.item}" data-ready="${r.ready ? 1 : 0}" title="${tip}">`
      + `<div class="ps-top"><kbd>${r.badge}</kbd><span class="ps-name">${r.name}</span><span class="ps-stat">${stat}</span>${holdChip}${cancelChip}</div>`
      + `<span class="ps-bar"><i style="width:${r.pct}%"></i></span></button>`;
  }).join('');
}

// PR #44 顶部中央火控瞄准态实时横幅刷新（签名缓存防抖，实时显示杀伤圈锁定敌军数量）
export function updateAimBanner(ui) {
  const el = ui.el.aimBanner;
  if (!el) return;
  const en = isEn();
  const data = buildAimBannerData(ui.world, ui.game, ui.input, en);
  el.hidden = !data;
  if (!data) { ui._aimSig = ''; return; }
  const sig = `${en}|${data.mode}|${data.tone}|${data.title}|${data.badge}|${data.hot ? 1 : 0}|${ui.world.rift ? 1 : 0}`;
  if (ui._aimSig === sig) return;
  ui._aimSig = sig;
  el.className = `tone-${data.tone}${ui.world.rift ? ' in-rift' : ''}`;
  el.innerHTML = `<span class="ab-ico">${data.icon}</span>`
    + `<div class="ab-main"><div class="ab-title">${data.title}</div><div class="ab-hint">${data.hint}</div></div>`
    + `<span class="ab-badge${data.hot ? ' hot' : ''}">${data.badge}</span>`
    + `<button type="button" class="ab-cancel" aria-label="${en ? 'Cancel targeting' : '取消瞄准'}">×</button>`;
}
