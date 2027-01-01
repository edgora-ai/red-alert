// Red Alert L4 Phone-Native Mobile & Android Shell Controller
// Commercial mobile RTS HUD layer:
// - Collapsible slide-over Build Drawer (#sidebar) with x1/x5 batch toggle, per-card cancel chip & long-press spec sheet
// - Bottom-right Build FAB with live SVG radial production progress ring + Auto-Place Near Base pill
// - Floating corner Mini Radar (#minimapWrap) + pulsing Hotspot Alert Jump button
// - Streamlined 4-button left-thumb Multi-Select Rail + 3-slot quick thumb Control Groups (1/2/3)
// - Contextual bottom Command Pill Bar + Idle Army pill + Unit-Type Quick Filter Chips + Ready Power Pills
// - 100% Touch-Native Copy & Message Sanitizer (zero mouse/keyboard jargon on phones)
// - Native Android Back navigation, wake-lock, safe-area insets & tactile combat haptics

import { BUILDINGS, UNITS, UPGRADES, WEAPONS, HERO_SKILLS, UNIT_SKILLS, TICK_RATE, ECON, buildTicks } from '../config.js';
import { detectPlatform, triggerHaptic, setKeepScreenOn } from '../platform/runtime.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { isHarvester, isCommandHub, isEngineer, isTransportUnit, isGarrisonClearer } from '../data/entityTraits.js';
import { collectDistinctAlerts } from '../input/input.js';
import { formatDockSingleStatus, buildHoverCardData } from '../ui/hudSelectors.js';
import { isEn, locArmor, locItemName, locPower, locUpgradeDesc } from '../i18n/i18n.js';

const SHORT_EN_UNIT = {
  rifle: 'Rifle', rocket: 'Rocket', flamer: 'Flamer', engineer: 'Eng', sniper: 'Sniper',
  tesla_trooper: 'Tesla', cheetah: 'Cheetah', tyrant: 'Tyrant', hunter: 'Hunter',
  hovercraft: 'Hover', harvester: 'Harv', mcv: 'MCV', prism: 'Prism', mirage: 'Mirage',
  aurora: 'Aurora', mlrs: 'MLRS', longsword: 'Missile', terror_drone: 'Spider',
  ghost: 'Drone', reaper: 'Reaper', vanguard: 'PrismCmd', volkov: 'Volkov',
  titan: 'Titan', apoc: 'Apoc', gunship: 'Gunship', kirov: 'Kirov', carrier: 'Carrier',
};

const SHORT_EN_POWER = {
  scan: 'Scan', emp: 'EMP', airstrike: 'Strike', paradrop: 'Drop', ironcurtain: 'Iron', barrage: 'Barrage',
};

export function sanitizeMobilePrompt(text, en = false) {
  if (!text || typeof text !== 'string') return text;
  let s = text;
  if (en) {
    s = s
      .replace(/\s*·\s*press\s+F9[^)]*/gi, '')
      .replace(/press\s+F9[^)]*/gi, '')
      .replace(/\s*\(B\/N\/C\/K[^)]*\)/gi, '')
      .replace(/\s*\(right-click[^)]*\)/gi, ' (tap Cancel to exit)')
      .replace(/\s*\(PRESS\s*`[^)]*\)/gi, ' · Tap to Resume')
      .replace(/Click a seat to focus base,\s*Space for combat/gi, 'Tap Roster for base · Combat to jump')
      .replace(/double-press/gi, 'double-tap')
      .replace(/right-click/gi, 'tap')
      .replace(/left-click/gi, 'tap')
      .replace(/\bpress\s+\[T\]|\bpress\s+T\b/g, 'tap Surge')
      .replace(/\bpress\s+\[D\]|\bpress\s+D\b/g, 'tap Deploy')
      .replace(/\bpress\s+\[L\]|\bpress\s+L\b/g, 'tap Auto-Place')
      .replace(/\bpress\s+\[U\]|\bpress\s+U\b/g, 'tap Rally')
      .replace(/\bpress\s+\[W\]|\bpress\s+W\b/g, 'tap Ult')
      .replace(/\bpress\s+\[V\]|\bpress\s+V\b/g, 'tap Superweapon')
      .replace(/\bpress\s+\[?Tab\]?\b/gi, 'tap Nova')
      .replace(/\bpress\s+\[I\]|\bpress\s+I\b/g, 'tap Base')
      .replace(/\bpress\s+\[?`\]?/gi, 'tap 0.25×')
      .replace(/\s*\[(?:Shift\+)?(?:Alt\+)?(?:F[1-9]|Tab|Esc|Space|[A-Z`])\]/g, '')
      .replace(/\s{2,}/g, ' ');
  } else {
    s = s
      .replace(/，按\s*F9\s*随时快存/g, '')
      .replace(/按\s*F9\s*随时快存/g, '')
      .replace(/（B\/N\/C\/K[^）]*）/g, '')
      .replace(/（右键\/?Esc\s*取消）/g, '（点顶部「取消」退出）')
      .replace(/（右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（可按右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（V\s*键发射）/g, '（点右下角超武发射）')
      .replace(/（I\s*键定位矿车）/g, '')
      .replace(/（[PM]\s*继续）/g, '（轻点继续）')
      .replace(/（按\s*`?\s*退出）/g, ' · 轻点恢复')
      .replace(/按\s*`?\s*退出/g, '轻点横幅退出')
      .replace(/按\s*T\s*键?/g, '点右侧「狂热」')
      .replace(/按\s*L\s*键?/g, '点顶部「自动放」')
      .replace(/按\s*\[?D\]?\s*键?/g, '点底部「展开/架设」')
      .replace(/按\s*W\s*释放/g, '选中后点底部「大招」释放')
      .replace(/按\s*\[?W\]?\s*/g, '点底部「大招」')
      .replace(/按\s*U\s*集结进圈/g, '点底部「集结」进圈')
      .replace(/按\s*U\s*集结部队/g, '点底部「集结」部队')
      .replace(/按\s*U\s*键?/g, '点底部「倒车」')
      .replace(/按\s*S\s*键?/g, '点底部「停止」')
      .replace(/按\s*Tab\s*选点释放/g, '点底部「裂变」选点释放')
      .replace(/点席位定位基地，空格跳转交战区/g, '点底部「战况」看席位，「激战」跳交战区')
      .replace(/空格跳转交战区/g, '点右侧「战况」跳转交战区')
      .replace(/空格/g, '点右侧「战况」')
      .replace(/右键/g, '轻点')
      .replace(/左键/g, '轻点')
      .replace(/鼠标/g, '手指');
  }
  return s.trim();
}

function buildMobileHelpHtml(en) {
  if (en) {
    return `<div class="help-title">Touch Commander Guide <button id="closeHelp" class="help-key">Close ×</button></div>
      <div class="help-tips"><b>1. Camera &amp; Instant Orders</b><br>
      • <b>1-Finger Swipe</b>: Smooth pan with inertia glide (tap to brake)<br>
      • <b>2-Finger Pinch / Twist</b>: Smooth zoom, pan &amp; camera rotation<br>
      • <b>Tap Friendly</b>: Select unit (<b>Double-Tap</b> selects all same-type on screen)<br>
      • <b>Tap Enemy / Ground</b>: Instant Attack / Move / Harvest (zero delay!)<br>
      • <b>Hold 0.5s</b>: Force Attack-Move · Tap Minimap while aiming to cast anywhere</div>
      <div class="help-tips"><b>2. Effortless Multi-Unit Selection &amp; Groups</b><br>
      • <b>Hold 0.2s &amp; Drag</b> anywhere: Freehand box-select with live unit count!<br>
      • <b>Left Rail [VIEW / ARMY / BOX / +ADD]</b>: 1-tap screen/army select or additive multi-tap<br>
      • <b>Thumb Groups [1 / 2 / 3]</b>: Long-press to bind squad · Tap to select · Double-tap to jump<br>
      • <b>Unit Type Chips</b>: Tap chips above the bottom bar to filter tanks/prism/infantry</div>
      <div class="help-tips"><b>3. Build Drawer &amp; Smart Placement</b><br>
      • Tap bottom-right <b>Build</b> (ring shows live progress); toggle <b>×1 / ×5</b> for fast unit batching; tap <b>−</b> on queued cards to cancel; <b>Long-press</b> any card for stats.<br>
      • When a building is ready, drag terrain (footprint offsets above your finger!) or tap <b>⚡ Auto-Place</b>.</div>`;
  }
  return `<div class="help-title">手机触控指挥手册 <button id="closeHelp" class="help-key">关闭 ×</button></div>
    <div class="help-tips"><b>一、丝滑镜头与一触即攻</b><br>
    • <b>单指拖动</b>：带阻尼惯性滑屏，轻触立刻刹停<br>
    • <b>双指捏合 / 扭转</b>：流畅缩放、拖屏与旋转视角<br>
    • <b>轻点友军</b>：选中单位（<b>双击</b>全选同屏同兵种）<br>
    • <b>轻点敌军 / 空地</b>：零延迟立刻集火进攻 / 移动 / 采矿<br>
    • <b>原地长按 0.5 秒</b>：攻击移动 · 瞄准技能/超武时可直接点右上角小地图施放</div>
    <div class="help-tips"><b>二、轻松群选与 3 槽拇指编队</b><br>
    • <b>长按 0.2 秒亮青环后拖动</b>：任意位置自由拉框，框顶实时显示已框人数！<br>
    • <b>左侧「屏内 / 全军 / 框选 / +加选」</b>：一键统帅屏内或全图部队，+加选支持累加点选<br>
    • <b>拇指编队 ① ② ③</b>：选好兵后<b>长按绑定</b>、<b>轻点选中</b>、<b>双击直跳前线</b><br>
    • <b>底部兵种标签</b>：混选时一指筛选坦克 / 光棱 / 步兵</div>
    <div class="help-tips"><b>三、抽屉建造与防遮挡放置</b><br>
    • 右下角<b>「建造」</b>外圈实时显示建造进度；抽屉内可切 <b>×1 / ×5</b> 批量造兵、点卡片 <b>−</b> 撤单、<b>长按卡片</b>看兵种属性克制。<br>
    • 建筑完工自动收起抽屉：支持<b>顶部「⚡ 就近自动放」</b>或手指拖动绿地放置（虚影自动上移防手指遮挡）。</div>`;
}

function buildItemInfoHtml(item, w, en, readOnly = false) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return '';
  const name = locItemName(item, def.name || item, en);
  const wep = def.weapon ? WEAPONS[def.weapon] : null;
  const stats = [];
  if (def.cost != null) stats.push(`<span>${en ? 'Cost' : '造价'} <b>$${def.cost}</b></span>`);
  if (def.hp) stats.push(`<span>${en ? 'HP' : '耐久'} <b>${def.hp}</b></span>`);
  if (def.armor) stats.push(`<span>${en ? 'Armor' : '护甲'} <b>${locArmor(def.armor, en)}</b></span>`);
  if (def.power) stats.push(`<span>${en ? 'Power' : '电力'} <b>${def.power > 0 ? `+${def.power}` : def.power}⚡</b></span>`);
  if (wep) {
    const burst = wep.burst || 1;
    const dps = Math.round(((wep.dmg * burst) / Math.max(1, wep.cooldown || 20)) * TICK_RATE);
    stats.push(`<span>${en ? 'DPS / Range' : '火力 / 射程'} <b>${dps} / ${wep.range}</b></span>`);
    if (wep.canAir || wep.airOnly) stats.push(`<span>${en ? 'Anti-Air' : '对空'} <b>★ ${en ? 'YES' : '强对空'}</b></span>`);
  }
  if (def.buildTime) stats.push(`<span>${en ? 'Time' : '耗时'} <b>${def.buildTime.toFixed(1)}s</b></span>`);
  const desc = UPGRADES[item]
    ? locUpgradeDesc(item, def.desc || '', en)
    : (def.fly ? (en ? 'Air unit — bypasses terrain & cliffs' : '空中单位 · 无视地形与悬崖')
      : def.stealth ? (en ? 'Stealth unit — invisible until close or scanned' : '隐形突袭 · 远距隐身伏击')
      : def.capture ? (en ? 'Captures structures, repairs vehicles & hijacks disabled armor' : '可占领建筑、前线焊修、排雷与劫持残血敌坦')
      : def.harvester ? (en ? 'Auto-mines ore veins and returns to Refinery' : '自动开采矿脉并回精炼厂变现')
      : (BUILDINGS[item]?.produces ? (en ? 'Production structure — expands build speed' : '生产设施 · 多座并联加速造兵') : ''));
  const me = w?.localSide;
  const queued = !readOnly && me ? (w.buildingsOf(me).reduce((s, b) => s + (b.queue || []).filter(q => q === item).length, 0)) : 0;
  const actsHtml = readOnly
    ? `<div class="mui-acts"><button type="button" class="mui-cancel" data-mui="close">${en ? 'Close' : '关闭'}</button></div>`
    : `<div class="mui-acts">
      <button type="button" class="mui-build" data-mui="build" data-item="${item}">${en ? '+ Queue' : '+ 立即建造'}</button>
      ${queued > 0 ? `<button type="button" class="mui-cancel" data-mui="cancel" data-item="${item}">${en ? `− Cancel (${queued})` : `− 取消排队 (${queued})`}</button>` : ''}
    </div>`;
  return `<div class="mui-head"><b>${name}</b><button type="button" data-mui="close">✕</button></div>
    <div class="mui-stats">${stats.join('')}</div>
    ${desc ? `<p class="mui-desc">${desc}</p>` : ''}
    ${actsHtml}`;
}

export function createMobileShell(app) {
  const platform = detectPlatform();
  const isTouchUi = !!(platform.isMobile || platform.isAndroid || platform.isNativeAndroid || app.params?.has('mobile'));

  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('is-mobile', isTouchUi);
    document.body.classList.toggle('is-android', !!platform.isAndroid);
    document.body.classList.toggle('is-native-android', !!platform.isNativeAndroid);
    const prof = platform.deviceProfile;
    if (prof && document.documentElement?.style) {
      const root = document.documentElement.style;
      if (Number.isFinite(prof.safeTop)) root.setProperty('--sat', `${Math.max(0, Math.round(prof.safeTop))}px`);
      if (Number.isFinite(prof.safeBottom)) root.setProperty('--sab', `${Math.max(0, Math.round(prof.safeBottom))}px`);
      if (Number.isFinite(prof.safeLeft)) root.setProperty('--sal', `${Math.max(0, Math.round(prof.safeLeft))}px`);
      if (Number.isFinite(prof.safeRight)) root.setProperty('--sar', `${Math.max(0, Math.round(prof.safeRight))}px`);
    }
  }

  const $ = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
  const canvasWrap = $('canvasWrap');
  const minimapWrap = $('minimapWrap');
  const tacBar = $('mobileTacBar');
  const screenBtn = $('mtScreenBtn');
  const screenCountEl = $('mtScreenCount');
  const armyBtn = $('mtArmyBtn');
  const armyCountEl = $('mtArmyCount');
  const boxBtn = $('mtBoxBtn');
  const addBtn = $('mtAddBtn');
  const groupsBar = $('mobileGroupsBar');
  const filtersEl = $('mobileUnitFilters');
  const selCardEl = $('mobileSelCard');
  const cmdBarEl = $('mobileCmdBar');
  const modeBannerEl = $('mobileModeBanner');
  const modeTextEl = $('mobileModeText');
  const modeAutoBtn = $('mobileModeAutoBtn');
  const modeCancelBtn = $('mobileModeCancelBtn');
  const alertJumpBtn = $('mobileAlertJumpBtn');
  const camResetBtn = $('mobileCamResetBtn');
  const zoomBtn = $('mobileZoomBtn');
  const engBtn = $('mobileEngBtn');
  const powerDockEl = $('mobilePowerDock');
  const specSpeedBtn = $('mobileSpecSpeedBtn');
  const specBarEl = $('mobileSpecBar');
  const msRosterBtn = $('msRosterBtn');
  const msCombatBtn = $('msCombatBtn');
  const msVisionBtn = $('msVisionBtn');
  const msSpeedBtn = $('msSpeedBtn');
  const unitInfoPop = $('mobileUnitInfoPop');
  const portraitGuard = $('mobilePortraitGuard');
  const mpgContinueBtn = $('mpgContinueBtn');
  const settingsHead = $('mobileSettingsHead');
  const settingsCloseBtn = $('mobileSettingsClose');
  const fabWrapEl = $('mobileFabWrap');
  const fabBuildBtn = $('mobileFabBuild');
  const fabBuildLbl = $('mobileFabBuildLbl');
  const fabBadgeEl = $('mobileFabBadge');
  const fabProgRect = $('mobileFabProgRect');
  const fabBaseBtn = $('mobileFabBase');
  const fabSuperBtn = $('mobileFabSuper');
  const drawerScrim = $('mobileDrawerScrim');
  const drawerHead = $('mobileDrawerHead');
  const drawerTitle = $('mobileDrawerTitle');
  const drawerModeBtn = $('mobileDrawerModeBtn');
  const batchToggleBtn = $('mobileBatchToggle');
  const drawerCloseBtn = $('mobileDrawerClose');
  const quickMenuEl = $('mobileQuickMenu');
  const mgSlots = groupsBar
    ? [...groupsBar.querySelectorAll('.mg-slot[data-mgrp]')].map(btn => ({ btn, k: btn.dataset.mgrp, badge: btn.querySelector('i') }))
    : [];

  let drawerOpen = false;
  let minimapCollapsed = false;
  let lastBoxTap = 0;
  let lastArmyTap = 0;
  let alertCursor = 0;
  let wakeActive = false;
  let lastAlertHaptic = 0;
  let lastSimBoomMs = 0;
  let lastSimHeavyMs = 0;
  let lastSimSelectMs = 0;
  let zoomTierIdx = 0;
  const ZOOM_TIERS = [26, 36, 48];
  let lastWinner = null;
  let lastPlacing = null;
  let lastStarted = false;
  let lastCmdSig = '';
  let lastCmdIdsKey = '';
  let lastSelCardSig = '';
  let inspectTarget = null; // { id, until }
  let lastPowerSig = '';
  let lastFilterSig = '';
  let batchQty = 1;
  let sellArmedUntil = 0;
  let pausedByBackSettings = false;
  let portraitDismissed = false;
  const lastGrpTap = {};

  // Mobile-only DOM setup: float Mini Radar in top-right of #canvasWrap so #sidebar slides away cleanly
  let miniToggleBtn = null;
  if (isTouchUi && canvasWrap && minimapWrap) {
    minimapWrap.classList.add('mobile-minimap-float');
    canvasWrap.appendChild(minimapWrap);
    miniToggleBtn = document.createElement('button');
    miniToggleBtn.id = 'mobileMiniToggle';
    miniToggleBtn.type = 'button';
    miniToggleBtn.textContent = '−';
    miniToggleBtn.setAttribute('aria-label', 'Toggle radar');
    miniToggleBtn.addEventListener('click', e => {
      e.stopPropagation();
      minimapCollapsed = !minimapCollapsed;
      minimapWrap.classList.toggle('collapsed', minimapCollapsed);
      document.body?.classList?.toggle('mobile-minimap-collapsed', minimapCollapsed);
      miniToggleBtn.textContent = minimapCollapsed ? '🗺' : '−';
      triggerHaptic('tap');
    });
    minimapWrap.appendChild(miniToggleBtn);
  }
  if (isTouchUi && drawerHead) drawerHead.hidden = false;
  if (isTouchUi && quickMenuEl) quickMenuEl.hidden = false;
  if (isTouchUi && settingsHead) settingsHead.hidden = false;

  // Suppress native Android WebView long-press context menus across HUD cards & slots (keep <input> paste working)
  const onDocContextMenu = e => {
    if (!e?.target?.closest?.('input, textarea')) e.preventDefault();
  };
  const onFirstLandscapeLock = () => {
    try { window.screen?.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch { /* noop */ }
  };
  if (isTouchUi && typeof document !== 'undefined') {
    document.addEventListener('contextmenu', onDocContextMenu);
    if (!platform.isNativeAndroid) {
      document.addEventListener('pointerdown', onFirstLandscapeLock, { once: true, passive: true });
    }
  }
  mpgContinueBtn?.addEventListener('click', () => {
    portraitDismissed = true;
    if (portraitGuard) portraitGuard.hidden = true;
    triggerHaptic('tap');
  });

  // Backdrop-tap-to-close on secondary mobile <dialog> modals
  if (isTouchUi && typeof document !== 'undefined') {
    for (const dlgId of ['careerDialog', 'replayDialog', 'lanDialog', 'rosterDialog']) {
      const dlg = $(dlgId);
      dlg?.addEventListener('click', e => {
        if (e.target === dlg) dlg.close?.();
      });
    }
  }

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    const isWatch = !!(app.world?.observing || app.world?.replaying);
    if (!drawerOpen && !isWatch) app.ui?.scoreboard?.setOpen?.(false);
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('mobile-drawer-open', drawerOpen);
    }
    if (drawerScrim) drawerScrim.hidden = !drawerOpen;
    if (fabBuildBtn) fabBuildBtn.classList.toggle('open', drawerOpen);
    if (drawerOpen && !isWatch) {
      app.ui?.updateBuildGrid?.();
      app.ui?.updateProdStrip?.();
    }
    if (!drawerOpen && unitInfoPop) unitInfoPop.hidden = true;
  }

  drawerModeBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const sb = app.ui?.scoreboard;
    if (!sb) return;
    const nextOpen = !!sb.board?.hidden;
    sb.setOpen(nextOpen);
    if (nextOpen) sb.update?.();
    else {
      app.ui?.updateBuildGrid?.();
      app.ui?.updateProdStrip?.();
    }
    triggerHaptic('tap');
    syncUi();
  });

  function setBtnLabel(btn, zh, en) {
    const span = btn?.querySelector?.('.mt-lbl');
    if (span) span.textContent = isEn() ? en : zh;
  }

  function openMobileHelp() {
    const panel = $('helpPanel');
    const card = panel?.querySelector?.('.help-card');
    if (!panel || !card) return;
    card.innerHTML = buildMobileHelpHtml(isEn());
    panel.classList.remove('hidden');
    panel.hidden = false;
    const closeBtn = $('closeHelp');
    if (closeBtn) closeBtn.onclick = () => { panel.classList.add('hidden'); panel.hidden = true; };
  }

  // Build Drawer ×1 / ×5 batch switch & Long-press Item Spec Popup
  batchToggleBtn?.addEventListener('click', e => {
    e.stopPropagation();
    batchQty = batchQty === 1 ? 5 : 1;
    if (app.ui) app.ui.mobileBatchQty = batchQty;
    batchToggleBtn.textContent = `×${batchQty}`;
    batchToggleBtn.classList.toggle('active', batchQty === 5);
    triggerHaptic('tap');
  });

  const onItemInfoEv = e => {
    const item = e?.detail?.item;
    if (!item || !unitInfoPop || !app.world) return;
    unitInfoPop.innerHTML = buildItemInfoHtml(item, app.world, isEn(), !!e?.detail?.readOnly);
    unitInfoPop.hidden = false;
    triggerHaptic('select');
  };
  const onInspectEv = e => {
    const id = e?.detail?.entityId;
    if (id == null) return;
    inspectTarget = { id, until: performance.now() + 3600 };
    syncUi();
  };

  // Delegated long-press (380ms) on #buildgrid cards -> open touch Unit/Building Spec Sheet
  const buildGridEl = $('buildgrid');
  if (isTouchUi && buildGridEl) {
    let lpTimer = null;
    let lpBtn = null;
    let lpStart = null;
    const cancelGridLp = () => { clearTimeout(lpTimer); lpTimer = null; lpBtn = null; lpStart = null; };
    buildGridEl.addEventListener('touchstart', e => {
      const btn = e.target?.closest?.('.bbtn[data-item]');
      if (!btn || e.target?.closest?.('.bcancel')) return;
      cancelGridLp();
      const t = e.touches[0];
      lpBtn = btn;
      lpStart = t ? { x: t.clientX, y: t.clientY } : null;
      lpTimer = setTimeout(() => {
        const target = lpBtn;
        cancelGridLp();
        if (!target?.dataset?.item) return;
        target._lpFired = true;
        onItemInfoEv({ detail: { item: target.dataset.item } });
      }, 380);
    }, { passive: true });
    buildGridEl.addEventListener('touchmove', e => {
      if (!lpTimer || !lpStart) return;
      const t = e.touches[0];
      if (t && Math.hypot(t.clientX - lpStart.x, t.clientY - lpStart.y) > 10) cancelGridLp();
    }, { passive: true });
    buildGridEl.addEventListener('touchend', cancelGridLp, { passive: true });
    buildGridEl.addEventListener('touchcancel', cancelGridLp, { passive: true });
  }

  unitInfoPop?.addEventListener('click', e => {
    const btn = e.target?.closest?.('button[data-mui]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.mui;
    const item = btn.dataset.item;
    const w = app.world;
    if (act === 'close') {
      unitInfoPop.hidden = true;
      return;
    }
    if (!w || !item) return;
    const me = w.localSide;
    const qty = (UNITS[item] && batchQty === 5) ? 5 : 1;
    if (act === 'build') {
      w.issueCommand(me, { type: 'produce', item, n: qty });
      triggerHaptic('command');
    } else if (act === 'cancel') {
      w.issueCommand(me, { type: 'cancelProduce', item, n: qty });
      triggerHaptic('tap');
    }
    unitInfoPop.innerHTML = buildItemInfoHtml(item, w, isEn());
  });

  // Wire slide-over Build Drawer & FABs (never locked out when placing or trapped in #battleRoster!)
  fabBuildBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    if (!drawerOpen) app.ui?.scoreboard?.setOpen?.(false);
    setDrawerOpen(!drawerOpen);
    triggerHaptic('tap');
  });
  drawerCloseBtn?.addEventListener('click', e => { e.stopPropagation(); setDrawerOpen(false); triggerHaptic('tap'); });
  drawerScrim?.addEventListener('click', e => { e.stopPropagation(); setDrawerOpen(false); });
  fabBaseBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    app.input?.cycleBaseYards?.(true, false);
    triggerHaptic('tap');
  });
  fabSuperBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    const w = app.world;
    const me = w?.localSide;
    if (!w || !me || (w.superCd?.[me] ?? 0) > 0) {
      app.input?.cycleBaseYards?.(true, false);
      triggerHaptic('tap');
      return;
    }
    setDrawerOpen(false);
    app.input?.startSuperTarget?.();
    triggerHaptic('heavy');
  });

  // Tap low-power topbar badge to jump straight to Buildings tab (or shed non-essential load if already open)
  $('powerWrap')?.addEventListener('click', () => {
    if (!isTouchUi || !app.game?.started || !app.world || app.world.winner || app.world.observing) return;
    app.ui?.scoreboard?.setOpen?.(false);
    app.ui?.setTab?.('buildings');
    setDrawerOpen(true);
    triggerHaptic('tap');
  });

  // Tappable slow-mo banner & paused badge on mobile
  $('slowMoBanner')?.addEventListener('click', e => {
    if (!isTouchUi) return;
    e.stopPropagation();
    $('slowMoBtn')?.click();
    triggerHaptic('tap');
  });
  $('gameState')?.addEventListener('click', e => {
    if (!isTouchUi || !app.game?.paused) return;
    e.stopPropagation();
    $('pauseBtn')?.click();
    triggerHaptic('tap');
  });

  // Mobile Spectator bottom toolbar (Roster / Combat Hotspot / Vision Cycle / Speed)
  msRosterBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.ui?.scoreboard?.setOpen?.(true);
    app.ui?.scoreboard?.update?.();
    setDrawerOpen(true);
    triggerHaptic('tap');
    syncUi();
  });
  msCombatBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = app.world;
    if (!w || !app.camera) return;
    const hot = [...w.entities.values()].find(ent => !ent.dead && ent.targetId != null)
      || [...w.entities.values()].find(ent => !ent.dead && ent.kind === 'unit' && ent.weapon);
    if (hot) {
      app.camera.x = hot.x;
      app.camera.y = hot.y;
      app.renderer?.cancelCameraFocus?.();
      app.renderer?.snapCamera?.();
      app.game.userCam = true;
      app.minimap?.pingFocus?.(hot.x, hot.y, '#ff6852');
    }
    triggerHaptic('tap');
  });
  msVisionBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = app.world;
    if (!w) return;
    const sides = (w.seats || []).map(s => s.side);
    const cur = w.observerVision || null;
    const idx = cur ? sides.indexOf(cur) : -1;
    w.observerVision = idx + 1 < sides.length ? sides[idx + 1] : null;
    triggerHaptic('tap');
    syncUi();
  });
  msSpeedBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (app.game) app.game.speedIdx = (app.game.speedIdx + 1) % app.game.SPEEDS.length;
    triggerHaptic('tap');
    syncUi();
  });
  // Auto-close mobile drawer when tapping a seat row inside #battleRoster so camera jump is visible
  if (isTouchUi) {
    $('battleRoster')?.addEventListener('click', e => {
      if (e.target?.closest?.('button[data-side], tr[data-side], .sb-row[data-side]')) {
        setDrawerOpen(false);
        triggerHaptic('tap');
      }
    });
  }

  // Legacy spectator speed button fallback
  specSpeedBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (app.replayPlayer && app.replay?.cycleSpeed) {
      app.replay.cycleSpeed();
    } else if (app.game) {
      app.game.speedIdx = (app.game.speedIdx + 1) % app.game.SPEEDS.length;
    }
    triggerHaptic('tap');
    syncUi();
  });

  // Auto-Place Near Base (1-tap commercial placement shortcut!)
  modeAutoBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = app.world;
    if (!w) return;
    const me = w.localSide;
    const ok = w.issueCommand(me, { type: 'placeNearBase' });
    triggerHaptic(ok ? 'command' : 'warning');
    if (!ok) {
      w.messages.push({ side: me, text: isEn() ? 'No clear pad near base — drag terrain to place manually' : '主基地旁暂无空位，请手指拖动到绿地手动放置', ttl: 95 });
    }
    syncUi();
  });

  // 1-tap Camera Yaw Reset (🧭), Zoom Cycle (🔭) & Engineer Quick-Select (🔧)
  camResetBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (!app.camera) return;
    app.camera.yaw = 0.45;
    app.camera.dist = Math.min(48, Math.max(24, app.camera.dist || 28));
    app.renderer?.cancelCameraFocus?.();
    app.renderer?.snapCamera?.();
    triggerHaptic('tap');
    syncUi();
  });
  zoomBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (!app.camera) return;
    zoomTierIdx = (zoomTierIdx + 1) % ZOOM_TIERS.length;
    app.camera.dist = ZOOM_TIERS[zoomTierIdx];
    app.renderer?.cancelCameraFocus?.();
    app.renderer?.snapCamera?.();
    triggerHaptic('tap');
    syncUi();
  });
  engBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    app.input?.selectEngineers?.(false, true);
    triggerHaptic('select');
    syncUi();
  });

  // Hotspot Alert Jump / Incoming Superweapon EVADE / Harvester SOS Priority Button
  alertJumpBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = app.world;
    if (!w || !app.camera) return;
    const me = w.localSide;
    const hostileStrike = (w.strikes || []).find(s => w.hostile(me, s.side) && (s.t || 0) > 0);
    if (hostileStrike) {
      const blastR = (hostileStrike.radius || ECON.super?.radius || 7) + 3;
      const endangered = w.unitsOf(me)
        .filter(u => !u.dead && Math.hypot(u.x - hostileStrike.x, u.y - hostileStrike.y) <= blastR)
        .map(u => u.id);
      if (endangered.length) w.issueCommand(me, { type: 'scatter', ids: endangered });
      app.camera.x = hostileStrike.x;
      app.camera.y = hostileStrike.y;
      app.renderer?.cancelCameraFocus?.();
      app.renderer?.snapCamera?.();
      app.game.userCam = true;
      app.minimap?.pingFocus?.(hostileStrike.x, hostileStrike.y, '#ff4838');
      triggerHaptic('alert');
      return;
    }
    const harvs = w.unitsOf(me).filter(u => !u.dead && isHarvester(u));
    const harvSos = harvs.find(h => (h.flash || 0) > 0 || (Number.isFinite(h.lastHitTick) && (w.tickCount - h.lastHitTick) <= 90));
    if (harvSos) {
      app.input?.selectHarvesters?.(true, true);
      triggerHaptic('warning');
      return;
    }
    const alerts = collectDistinctAlerts(w.alerts, a => !a.side || a.side === me);
    let target = null;
    if (alerts.length) {
      target = alerts[alertCursor % alerts.length];
      alertCursor = (alertCursor + 1) % alerts.length;
    } else {
      const harvIdle = harvs.find(h => (!h.order || h.order.type === 'idle') && !h.path && h.harvest?.state !== 'loading' && h.harvest?.state !== 'toRefinery' && h.harvest?.state !== 'toOre');
      if (harvIdle) {
        app.input?.selectHarvesters?.(true, true);
        triggerHaptic('tap');
        return;
      }
      if (w.crates?.length) target = w.crates[0];
    }
    if (!target) return;
    app.camera.x = target.x;
    app.camera.y = target.y;
    app.renderer?.cancelCameraFocus?.();
    app.renderer?.snapCamera?.();
    app.game.userCam = true;
    app.minimap?.pingFocus?.(target.x, target.y, '#ff6852');
    triggerHaptic('tap');
  });

  // Always-accessible Floating Commander Powers / Surge / Doctrine Dock
  powerDockEl?.addEventListener('click', e => {
    const btn = e.target?.closest?.('button[data-mpow]');
    if (!btn) return;
    e.stopPropagation();
    const cmd = btn.dataset.mpow;
    const w = app.world;
    const input = app.input;
    if (!w || !input) return;
    app.sound?.unlock?.();
    const me = w.localSide;
    if (cmd.startsWith('power:')) {
      const idx = parseInt(cmd.slice(6), 10);
      input.startPowerTarget?.(idx);
      triggerHaptic('command');
    } else if (cmd === 'surge') {
      w.issueCommand(me, { type: 'surge' });
      triggerHaptic('heavy');
    } else if (cmd === 'doctrine') {
      w.issueCommand(me, { type: 'doctrineProtocol' });
      triggerHaptic('heavy');
    }
    syncUi();
  });

  // 3-Slot Compact Thumb Control Groups (Pointer events eliminate ghost mousedown + dead-ID pruning!)
  if (groupsBar) {
    for (const btn of groupsBar.querySelectorAll('.mg-slot[data-mgrp]')) {
      const k = btn.dataset.mgrp;
      let holdT = null;
      let boundNow = false;
      const onStart = e => {
        e.stopPropagation();
        boundNow = false;
        clearTimeout(holdT);
        holdT = setTimeout(() => {
          holdT = null;
          boundNow = true;
          if (!app.input || !app.game?.selection?.size) return;
          app.input.bindControlGroup(k);
          btn.classList.add('just-bound');
          setTimeout(() => btn.classList.remove('just-bound'), 420);
          triggerHaptic('command');
          syncUi();
        }, 360);
      };
      const onEnd = () => { clearTimeout(holdT); holdT = null; };
      btn.addEventListener('pointerdown', onStart, { passive: true });
      btn.addEventListener('pointerup', onEnd, { passive: true });
      btn.addEventListener('pointercancel', onEnd, { passive: true });
      btn.addEventListener('pointerleave', onEnd, { passive: true });
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (boundNow) { boundNow = false; return; }
        if (!app.input || !app.world) return;
        app.sound?.unlock?.();
        const me = app.world.localSide;
        const alive = (app.input.groups?.[k] || []).filter(id => {
          const ent = app.world.entities.get(id);
          return ent && !ent.dead && ent.side === me;
        });
        if (!alive.length && app.game?.selection?.size) {
          app.input.bindControlGroup(k);
          btn.classList.add('just-bound');
          setTimeout(() => btn.classList.remove('just-bound'), 420);
          triggerHaptic('command');
          syncUi();
          return;
        }
        const now = performance.now();
        const jump = (now - (lastGrpTap[k] || 0)) < 380;
        lastGrpTap[k] = now;
        app.input.selectControlGroup(k, jump);
        triggerHaptic('select');
        syncUi();
      });
    }
  }

  // Wire Settings Quick Menu, close X & backdrop dismiss
  const closeSettings = () => {
    const s = $('settings');
    if (s) s.classList.add('hidden');
    if (pausedByBackSettings) {
      pausedByBackSettings = false;
      if (app.game && !app.renderer?.contextLost) app.game.paused = false;
    }
  };
  settingsCloseBtn?.addEventListener('click', e => { e.stopPropagation(); closeSettings(); triggerHaptic('tap'); });
  if (isTouchUi) {
    $('canvasWrap')?.addEventListener('pointerdown', () => {
      const s = $('settings');
      if (s && !s.classList.contains('hidden')) closeSettings();
    }, { passive: true });
    $('helpPanel')?.addEventListener('click', e => {
      if (e.target === $('helpPanel')) {
        $('helpPanel').classList.add('hidden');
        $('helpPanel').hidden = true;
      }
    });
  }
  $('mqRosterBtn')?.addEventListener('click', () => {
    closeSettings();
    app.ui?.scoreboard?.setOpen?.(true);
    app.ui?.scoreboard?.update?.();
    setDrawerOpen(true);
    triggerHaptic('tap');
    syncUi();
  });
  $('mqTechBtn')?.addEventListener('click', () => { closeSettings(); $('techTreeBtn')?.click(); triggerHaptic('tap'); });
  $('mqMacroBtn')?.addEventListener('click', () => { $('autoMacroBtn')?.click(); triggerHaptic('tap'); syncUi(); });
  $('mqSlowBtn')?.addEventListener('click', () => { closeSettings(); $('slowMoBtn')?.click(); triggerHaptic('tap'); syncUi(); });
  $('mqHelpBtn')?.addEventListener('click', () => { closeSettings(); openMobileHelp(); triggerHaptic('tap'); });

  if (isTouchUi) {
    $('manualBtn')?.addEventListener('click', () => {
      setTimeout(() => {
        const panel = $('helpPanel');
        if (panel && !panel.classList.contains('hidden')) openMobileHelp();
      }, 0);
    });
  }

  // Wire 4-button Left-Thumb Multi-Select Rail
  screenBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    const count = app.input?.selectScreenCombatUnits?.() || 0;
    triggerHaptic(count > 0 ? 'select' : 'tap');
    syncUi();
  });

  armyBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    const now = performance.now();
    const pan = (now - lastArmyTap) < 420;
    lastArmyTap = now;
    input.selectArmyUnits({ panCamera: pan });
    triggerHaptic('select');
    syncUi();
  });

  boxBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    const now = performance.now();
    if (now - lastBoxTap < 360) {
      input.setTouchMode('box', { lock: !input.touchBoxLocked });
      lastBoxTap = 0;
    } else {
      lastBoxTap = now;
      input.setTouchMode(input.touchMode === 'box' ? 'pan' : 'box', { lock: false });
    }
    triggerHaptic('tap');
    syncUi();
  });

  addBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    input.setTouchAddMode(!input.touchAddMode);
    triggerHaptic('tap');
    syncUi();
  });

  modeCancelBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    const w = app.world;
    if (!input || !w) return;
    const me = w.localSide;
    if (w.sides?.[me]?.placing) {
      w.issueCommand(me, { type: 'cancelPlace' });
    } else if (input.attackMove || input.patrolMode || input.reverseMode || input.forceFireMode || input.superTarget || app.game?.powerTarget || app.game?.blinkTarget || app.game?.novaTarget) {
      input.clearAimModes();
      input.updateCursorState?.();
    } else if (input.touchMode === 'box') {
      input.setTouchMode('pan');
    }
    triggerHaptic('tap');
    syncUi();
  });

  // Contextual bottom command pill handler (ALL sim commands verified against commandHandlers.js!)
  cmdBarEl?.addEventListener('click', e => {
    const btn = e.target?.closest?.('button[data-mcmd]');
    if (!btn) return;
    e.stopPropagation();
    const cmd = btn.dataset.mcmd;
    const input = app.input;
    const w = app.world;
    if (!input || !w) return;
    app.sound?.unlock?.();
    const me = w.localSide;
    if (cmd !== 'sell') sellArmedUntil = 0;

    if (cmd === 'attackmove') {
      if (input.attackMove) input.clearAimModes();
      else { input.clearAimModes(); input.attackMove = true; }
      input.updateCursorState?.();
      triggerHaptic('tap');
    } else if (cmd === 'patrol') {
      if (input.patrolMode) input.clearAimModes();
      else { input.clearAimModes(); input.patrolMode = true; }
      input.updateCursorState?.();
      triggerHaptic('tap');
    } else if (cmd === 'reverse') {
      if (input.reverseMode) input.clearAimModes();
      else { input.clearAimModes(); input.reverseMode = true; }
      input.updateCursorState?.();
      triggerHaptic('tap');
    } else if (cmd === 'hold') {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) w.issueCommand(me, { type: 'hold', ids });
      triggerHaptic('tap');
    } else if (cmd === 'smoke') {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) w.issueCommand(me, { type: 'smoke', ids });
      triggerHaptic('command');
    } else if (cmd === 'idle') {
      input.selectArmyUnits({ idleOnly: true, panCamera: true });
      triggerHaptic('select');
    } else if (cmd === 'hero') {
      const fired = input.castSelectedHeroSkill?.();
      triggerHaptic(fired ? 'heavy' : 'warning');
    } else if (cmd === 'deploy') {
      input.deploySelected?.(input.selectedUnits().map(u => u.id));
      triggerHaptic('command');
    } else if (cmd === 'evacuate') {
      const gIds = input.selectedBuildings().filter(b => (b.garrison?.length || 0) > 0).map(b => b.id);
      if (gIds.length) w.issueCommand(me, { type: 'evacuate', ids: gIds });
      triggerHaptic('command');
    } else if (cmd === 'pack') {
      const yIds = input.selectedBuildings().filter(b => isCommandHub(b)).map(b => b.id);
      if (yIds.length) input.deploySelected?.(yIds);
      triggerHaptic('command');
    } else if (cmd === 'arally') {
      input.clearAimModes();
      input.attackMove = true;
      input.updateCursorState?.();
      triggerHaptic('tap');
    } else if (cmd === 'clearrally') {
      for (const b of input.selectedBuildings()) {
        if (b.rally) w.issueCommand(me, { type: 'clearRally', id: b.id });
      }
      triggerHaptic('tap');
    } else if (cmd === 'retreat') {
      // Strictly retreat selected damaged units (selectionOnly: true prevents hijacking offscreen troops!)
      const peeled = input.peelWoundedRetreat?.(0.6, { selectionOnly: true });
      if (!peeled) {
        const damagedIds = input.selectedUnits().filter(u => u.hp < u.maxHp - 0.5).map(u => u.id);
        if (damagedIds.length) w.issueCommand(me, { type: 'retreatRepair', ids: damagedIds });
      }
      triggerHaptic('command');
    } else if (cmd === 'scatter') {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) w.issueCommand(me, { type: 'scatter', ids });
      triggerHaptic('command');
    } else if (cmd === 'stop') {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) w.issueCommand(me, { type: 'stop', ids });
      triggerHaptic('tap');
    } else if (cmd === 'clear') {
      app.game.selection.clear();
      input.clearTabPool?.();
      input.setTouchAddMode?.(false);
      triggerHaptic('tap');
    } else if (cmd === 'repair') {
      const ids = input.selectedBuildings().map(b => b.id);
      for (const id of ids) w.issueCommand(me, { type: 'repairBuilding', id });
      triggerHaptic('command');
    } else if (cmd === 'holdprod') {
      const ids = input.selectedBuildings().map(b => b.id);
      if (ids.length) w.issueCommand(me, { type: 'toggleHoldProd', ids });
      triggerHaptic('tap');
    } else if (cmd === 'loop') {
      const ids = input.selectedBuildings().map(b => b.id);
      if (ids.length) w.issueCommand(me, { type: 'toggleLoop', ids });
      triggerHaptic('tap');
    } else if (cmd === 'power') {
      const ids = input.selectedBuildings().map(b => b.id);
      if (ids.length) w.issueCommand(me, { type: 'togglePower', ids });
      triggerHaptic('tap');
    } else if (cmd === 'sell') {
      const sellable = input.selectedBuildings().filter(b => !BUILDINGS[b.type]?.neutral);
      if (!sellable.length) return;
      const now = performance.now();
      if (now > sellArmedUntil) {
        sellArmedUntil = now + 2600;
        triggerHaptic('warning');
      } else {
        sellArmedUntil = 0;
        // Multi-select yard protection (matches desktop cmdSellMany)
        const nonYard = sellable.filter(b => !isCommandHub(b));
        const targets = (sellable.length > 1 && nonYard.length) ? nonYard : sellable;
        w.issueCommand(me, { type: 'sell', ids: targets.map(b => b.id) });
        triggerHaptic('heavy');
      }
    }
    syncUi();
  });

  // Non-Destructive Unit-Type Quick Filter Chips (backed by input._tabPool so All N restores the squad!)
  filtersEl?.addEventListener('click', e => {
    const chip = e.target?.closest?.('button[data-utype]');
    if (!chip) return;
    e.stopPropagation();
    const type = chip.dataset.utype;
    const input = app.input;
    const w = app.world;
    if (!input || !w) return;
    const me = w.localSide;
    const curUnits = input.selectedUnits();
    if (!input._tabPool?.length && curUnits.length >= 2) {
      input._tabPool = curUnits.map(u => u.id);
    }
    const pool = (input._tabPool?.length ? input._tabPool : curUnits.map(u => u.id))
      .map(id => w.entities.get(id))
      .filter(u => u && !u.dead && u.kind === 'unit' && u.side === me);
    if (!pool.length) return;
    if (type === '__all') {
      app.game.selection.clear();
      for (const u of pool) app.game.selection.add(u.id);
    } else {
      const keep = pool.filter(u => u.type === type).map(u => u.id);
      if (keep.length) {
        app.game.selection.clear();
        for (const id of keep) app.game.selection.add(id);
      }
    }
    triggerHaptic('select');
    syncUi();
  });

  const unitChipPrio = type => {
    if (UNITS[type]?.uniqueHero) return 0;
    if (HERO_SKILLS[type]) return 1;
    if (UNIT_SKILLS.siege.units.includes(type)) return 2;
    if (isEngineer(type) || isTransportUnit(type) || isGarrisonClearer(type)) return 3;
    if (!UNITS[type]?.inf) return 4;
    return 5;
  };

  function renderUnitFilters(w, input, selUnits, en, isRift) {
    if (!filtersEl) return;
    const me = w.localSide;
    let poolUnits = selUnits;
    if (input?._tabPool?.length >= 2) {
      const livePool = input._tabPool
        .map(id => w.entities.get(id))
        .filter(u => u && !u.dead && u.kind === 'unit' && u.side === me);
      const poolIds = new Set(livePool.map(u => u.id));
      if (livePool.length >= 2 && selUnits.length > 0 && selUnits.every(u => poolIds.has(u.id))) {
        poolUnits = livePool;
      } else if (selUnits.length > 0) {
        input._tabPool = null;
      }
    }
    const counts = new Map();
    for (const u of poolUnits) counts.set(u.type, (counts.get(u.type) || 0) + 1);
    if (counts.size < 2 || selUnits.length === 0) {
      filtersEl.hidden = true;
      lastFilterSig = '';
      return;
    }
    const selTypes = new Set(selUnits.map(u => u.type));
    const activeType = selUnits.length < poolUnits.length && selTypes.size === 1 ? [...selTypes][0] : '__all';
    const entries = [...counts.entries()]
      .sort((a, b) => unitChipPrio(a[0]) - unitChipPrio(b[0]) || b[1] - a[1])
      .slice(0, isRift ? 4 : 6);
    const sig = `${en ? 'e' : 'z'}:${activeType}:${poolUnits.length}:${entries.map(([t, c]) => `${t}=${c}`).join(',')}`;
    filtersEl.hidden = false;
    if (sig === lastFilterSig) return;
    lastFilterSig = sig;
    const allLbl = en ? `All ${poolUnits.length}` : `全部 ${poolUnits.length}`;
    const chips = [`<button type="button" class="muf-chip${activeType === '__all' ? ' active' : ''}" data-utype="__all">${allLbl}</button>`];
    for (const [type, count] of entries) {
      const def = UNITS[type];
      const name = en
        ? (SHORT_EN_UNIT[type] || (locItemName(type, def?.name || type, true) || type).split(/\s+/)[0].slice(0, 8))
        : (locItemName(type, def?.name || type, false) || type).slice(0, 4);
      chips.push(`<button type="button" class="muf-chip${activeType === type ? ' active' : ''}" data-utype="${type}">${name} <b>${count}</b></button>`);
    }
    filtersEl.innerHTML = chips.join('');
  }

  function renderPowerDock(w, me, en) {
    if (!powerDockEl) return;
    if (w.rift) {
      powerDockEl.hidden = true;
      lastPowerSig = '';
      return;
    }
    const pills = [];
    const rw = w.rewardsBySide?.[me] || w.rewards;
    const surgePct = rw?.surge ?? 0;
    const surgeActive = (rw?.surgeActiveUntil || 0) > w.tickCount;
    if (surgePct >= 100 && !surgeActive) {
      pills.push({ id: 'surge', icon: '🔥', lbl: en ? 'SURGE!' : '战术狂热!', cls: 'ready pulse surge' });
    }
    const docSt = (!w.observing && !w.replaying && !w.rift) ? getDoctrineProtocol(w, me) : null;
    if (docSt && docSt.ready && docSt.activeTicks <= 0 && !app.game?.paused) {
      const dLbl = en ? docSt.spec.shortEn.split(/\s+/)[0].slice(0, 8) : docSt.spec.shortZh.slice(0, 4);
      pills.push({ id: 'doctrine', icon: docSt.spec.icon || '💎', lbl: dLbl, cls: 'ready doctrine' });
    }
    const powers = factionPowers(w.sides?.[me]?.faction || 'player') || [];
    powers.forEach((p, idx) => {
      const st = canCastPower(w, me, p.id);
      if (st?.ok) {
        const shortName = en
          ? (SHORT_EN_POWER[p.id] || locPower(p, true).name.split(/\s+/)[0].slice(0, 7))
          : p.name.slice(0, 4);
        pills.push({ id: `power:${idx}`, icon: '⚡', lbl: shortName, cls: 'ready' });
      }
    });
    if (!pills.length) {
      powerDockEl.hidden = true;
      lastPowerSig = '';
      return;
    }
    const sig = pills.map(p => `${p.id}:${p.lbl}`).join('|');
    powerDockEl.hidden = false;
    if (sig === lastPowerSig) return;
    lastPowerSig = sig;
    powerDockEl.innerHTML = pills
      .map(p => `<button type="button" class="mpow-btn ${p.cls}" data-mpow="${p.id}"><span>${p.icon}</span><b>${p.lbl}</b></button>`)
      .join('');
  }

  function syncCmdBarScrollAffordance() {
    if (!cmdBarEl || cmdBarEl.hidden) return;
    const maxScroll = Math.max(0, cmdBarEl.scrollWidth - cmdBarEl.clientWidth);
    cmdBarEl.classList.toggle('can-scroll-left', cmdBarEl.scrollLeft > 4);
    cmdBarEl.classList.toggle('can-scroll-right', maxScroll - cmdBarEl.scrollLeft > 4);
  }
  cmdBarEl?.addEventListener('scroll', syncCmdBarScrollAffordance, { passive: true });

  function renderSelCard(w, selUnits, selBlds, en) {
    if (!selCardEl) return;
    const totalSel = selUnits.length + selBlds.length;
    if (totalSel > 0) inspectTarget = null;
    let html = '';
    let tone = 'ally';
    let hpPct = 100;
    if (totalSel === 1) {
      const e = selUnits[0] || selBlds[0];
      const st = formatDockSingleStatus(w, e, en);
      hpPct = Math.max(0, Math.min(100, Math.round((e.hp / Math.max(1, e.maxHp)) * 100)));
      const extras = [];
      if (e.kind === 'unit' && UNITS[e.type]?.transportCap) {
        extras.push(`🚤 ${e.cargo?.length || 0}/${UNITS[e.type].transportCap}`);
      }
      if (e.kind === 'building' && BUILDINGS[e.type]?.garrisonCap) {
        extras.push(`🏰 ${e.garrison?.length || 0}/${BUILDINGS[e.type].garrisonCap}`);
      }
      if (e.kind === 'building' && e.queue?.length) {
        const qItem = e.queue[0];
        const qDef = UNITS[qItem] || BUILDINGS[qItem] || UPGRADES[qItem];
        const qTot = qDef ? buildTicks(qDef) : 0;
        const qPct = qTot > 0 ? Math.min(99, Math.round(((e.progress || 0) / qTot) * 100)) : 0;
        const qName = locItemName(qItem, qDef?.name || qItem, en);
        extras.push(`⚙ ${qName} ${qPct}%${e.queue.length > 1 ? ` ×${e.queue.length}` : ''}`);
      } else if (e.kind === 'building' && (e.type === 'barracks' || e.type === 'factory')) {
        extras.push(en ? '⚑ Tap map: Rally' : '⚑ 点地图设集结');
      }
      const meta = [st.meta, ...extras].filter(Boolean).join(' · ');
      html = `<div class="msc-top"><b>${st.title}</b><span>${meta}</span></div><div class="msc-bar"><i style="width:${hpPct}%"></i></div>`;
    } else if (totalSel === 0 && inspectTarget && performance.now() < inspectTarget.until) {
      const ent = w.entities.get(inspectTarget.id);
      if (ent && !ent.dead) {
        const hc = buildHoverCardData(w, ent, en);
        if (hc) {
          tone = hc.tone || 'neutral';
          hpPct = hc.hpPct ?? 100;
          const meta = [hc.hpText, hc.roleText || hc.sub, hc.tip].filter(Boolean).join(' · ');
          html = `<div class="msc-top"><b>${hc.title}</b><span>${meta}</span></div><div class="msc-bar"><i style="width:${hpPct}%"></i></div>`;
        }
      } else {
        inspectTarget = null;
      }
    }
    if (!html) {
      selCardEl.hidden = true;
      lastSelCardSig = '';
      return;
    }
    const sig = `${tone}:${hpPct}:${html}`;
    selCardEl.hidden = false;
    if (sig === lastSelCardSig) return;
    lastSelCardSig = sig;
    selCardEl.className = `tone-${tone}${hpPct <= 35 ? ' low-hp' : ''}`;
    selCardEl.innerHTML = html;
  }

  function renderContextualCmdBar(w, input, selUnits, selBlds, idleCombatCount, en) {
    if (!cmdBarEl) return;
    const isRift = !!w.rift;
    const buttons = [];

    if (selUnits.length > 0) {
      const hasWeapon = selUnits.some(u => !!u.weapon);
      const hasArmor = selUnits.some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
      const hasSmoke = selUnits.some(u => UNIT_SKILLS.smoke?.units?.includes(u.type));
      const heroes = selUnits.filter(u => HERO_SKILLS[u.type]);
      const loadedTransports = selUnits.filter(u => UNITS[u.type]?.transportCap && (u.cargo?.length || 0) > 0);
      const siegeUnits = selUnits.filter(u => UNIT_SKILLS.siege.units.includes(u.type));
      const engUnits = selUnits.filter(u => isEngineer(u));
      const deployable = selUnits.some(u => u.type === 'mcv' || (isHarvester(u) && (u.load || 0) > 0))
        || loadedTransports.length > 0 || siegeUnits.length > 0 || engUnits.length > 0;
      let deployLbl = en ? 'Deploy' : '展开';
      let deployCls = 'ready';
      if (loadedTransports.length > 0 && !selUnits.some(u => u.type === 'mcv')) {
        const cargoN = loadedTransports.reduce((s, u) => s + (u.cargo?.length || 0), 0);
        deployLbl = en ? `Unload ${cargoN}` : `卸员 ${cargoN}`;
      } else if (siegeUnits.length > 0 && !selUnits.some(u => u.type === 'mcv')) {
        const allSieged = siegeUnits.every(u => u.sieged);
        deployLbl = allSieged ? (en ? 'Pack' : '收起') : (en ? 'Siege' : '架设');
      } else if (engUnits.length > 0 && !selUnits.some(u => u.type === 'mcv')) {
        const minMineCd = Math.min(...engUnits.map(u => u.mineCd || 0));
        if (minMineCd > 0) {
          deployLbl = `${Math.ceil(minMineCd / TICK_RATE)}s`;
          deployCls = 'dim';
        } else {
          deployLbl = en ? 'Mine' : '埋雷';
        }
      } else if (selUnits.every(u => isHarvester(u))) {
        deployLbl = en ? 'Return' : '返矿';
      }
      const hasWounded = selUnits.some(u => u.hp < u.maxHp * 0.65);
      const isHolding = selUnits.some(u => u.order?.type === 'hold');

      if (hasWeapon) {
        buttons.push({ id: 'attackmove', icon: '🎯', lbl: en ? 'A-Move' : '攻移', cls: input.attackMove ? 'active danger' : '' });
      }
      if (heroes.length) {
        const minCd = Math.min(...heroes.map(u => u.skillCd || 0));
        const cdStr = minCd > 0 ? `${Math.ceil(minCd / TICK_RATE)}s` : (en ? 'ULT' : '大招');
        buttons.push({ id: 'hero', icon: '⚡', lbl: cdStr, cls: minCd <= 0 ? 'ready' : 'dim' });
      }
      if (deployable) {
        buttons.push({ id: 'deploy', icon: '⚙', lbl: deployLbl, cls: deployCls });
      }
      if (hasSmoke) {
        const cd = Math.min(...selUnits.filter(u => UNIT_SKILLS.smoke?.units?.includes(u.type)).map(u => u.smokeCd || 0));
        buttons.push({ id: 'smoke', icon: '🌫', lbl: cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : (en ? 'Smoke' : '烟幕'), cls: cd <= 0 ? 'ready' : 'dim' });
      }
      if (hasWounded || hasWeapon) {
        buttons.push({ id: 'retreat', icon: '🩹', lbl: en ? 'Heal' : '撤修', cls: hasWounded ? 'pulse' : '' });
      }
      buttons.push({ id: 'scatter', icon: '💨', lbl: en ? 'Scatter' : '散兵', cls: '' });
      buttons.push({ id: 'stop', icon: '⏹', lbl: en ? 'Stop' : '停', cls: '' });
      if (hasWeapon && !isRift) {
        buttons.push({ id: 'hold', icon: '🛡', lbl: isHolding ? (en ? 'Guard' : '警戒') : (en ? 'Hold' : '固守'), cls: isHolding ? 'active' : '' });
        buttons.push({ id: 'patrol', icon: '🔄', lbl: en ? 'Patrol' : '巡逻', cls: input.patrolMode ? 'active' : '' });
      }
      if (hasArmor && !isRift) {
        buttons.push({ id: 'reverse', icon: '↩', lbl: en ? 'Rev' : '倒车', cls: input.reverseMode ? 'active' : '' });
      }
      buttons.push({ id: 'clear', icon: '✕', lbl: String(selUnits.length), cls: 'clear' });
    } else if (selBlds.length > 0) {
      const damaged = selBlds.some(b => b.hp < b.maxHp - 0.5);
      const hasGarrison = selBlds.some(b => (b.garrison?.length || 0) > 0);
      const canPackYard = !isRift && selBlds.some(b => isCommandHub(b));
      const hasProd = selBlds.some(b => (BUILDINGS[b.type]?.produces || isCommandHub(b)) && ((b.queue?.length || 0) > 0 || !!b.prodPaused));
      const isUnitProd = selBlds.some(b => b.type === 'barracks' || b.type === 'factory');
      const hasRally = selBlds.some(b => !!b.rally);
      const canPower = selBlds.some(b => !isCommandHub(b) && (BUILDINGS[b.type]?.power || 0) < 0);
      const sellable = selBlds.some(b => !BUILDINGS[b.type]?.neutral);
      const sellArmed = performance.now() <= sellArmedUntil;

      if (hasGarrison) buttons.push({ id: 'evacuate', icon: '🚪', lbl: en ? 'Evac' : '撤兵', cls: 'ready' });
      if (canPackYard) buttons.push({ id: 'pack', icon: '🚛', lbl: en ? 'Pack' : '收车', cls: 'ready' });
      if (!selBlds.every(b => BUILDINGS[b.type]?.neutral)) {
        buttons.push({ id: 'repair', icon: '🔧', lbl: en ? 'Repair' : '维修', cls: selBlds.some(b => b.repairSelf) ? 'active' : (damaged ? 'pulse' : '') });
      }
      if (isUnitProd) {
        buttons.push({ id: 'arally', icon: '⚔', lbl: en ? 'A-Rally' : '攻集结', cls: input.attackMove ? 'active danger' : '' });
        if (hasRally) buttons.push({ id: 'clearrally', icon: '⚑', lbl: en ? 'ClrRally' : '清集结', cls: '' });
      }
      if (hasProd) buttons.push({ id: 'holdprod', icon: '⏸', lbl: en ? 'Hold' : '暂挂', cls: selBlds.some(b => b.prodPaused) ? 'active' : '' });
      if (isUnitProd) buttons.push({ id: 'loop', icon: '🔁', lbl: en ? 'Loop' : '循环', cls: selBlds.some(b => b.repeatLoop) ? 'active' : '' });
      if (canPower) buttons.push({ id: 'power', icon: '⚡', lbl: selBlds.some(b => b.poweredOff) ? (en ? 'Power ON' : '通电') : (en ? 'Power' : '断电'), cls: selBlds.some(b => b.poweredOff) ? 'pulse' : '' });
      if (sellable) buttons.push({ id: 'sell', icon: '💰', lbl: sellArmed ? (en ? 'Confirm!' : '确认变卖!') : (en ? 'Sell' : '变卖'), cls: sellArmed ? 'danger pulse' : 'danger' });
      buttons.push({ id: 'clear', icon: '✕', lbl: en ? 'Done' : '取消', cls: 'clear' });
    } else if (!isRift && idleCombatCount > 0) {
      buttons.push({ id: 'idle', icon: '⭐', lbl: en ? `Idle ${idleCombatCount}` : `闲兵 ${idleCombatCount}`, cls: 'idle-pill' });
    }

    if (!buttons.length) {
      cmdBarEl.hidden = true;
      lastCmdSig = '';
      lastCmdIdsKey = '';
      return;
    }
    const sig = buttons.map(b => `${b.id}:${b.lbl}:${b.cls}`).join('|');
    cmdBarEl.hidden = false;
    if (sig === lastCmdSig) { syncCmdBarScrollAffordance(); return; }
    lastCmdSig = sig;
    const idsKey = buttons.map(b => b.id).join(',');
    if (idsKey === lastCmdIdsKey && cmdBarEl.children.length === buttons.length) {
      // Patch labels & classes in-place so live 1s cooldown ticks never cancel active taps or reset scrollLeft
      for (let i = 0; i < buttons.length; i++) {
        const b = buttons[i];
        const el = cmdBarEl.children[i];
        el.className = `mcmd-btn ${b.cls}`.trim();
        const lblEl = el.querySelector('.mcmd-lbl');
        if (lblEl && lblEl.textContent !== b.lbl) lblEl.textContent = b.lbl;
      }
      syncCmdBarScrollAffordance();
      return;
    }
    const prevScroll = cmdBarEl.scrollLeft;
    lastCmdIdsKey = idsKey;
    cmdBarEl.innerHTML = buttons
      .map(b => `<button type="button" class="mcmd-btn ${b.cls}" data-mcmd="${b.id}"><span class="mcmd-ico">${b.icon}</span><span class="mcmd-lbl">${b.lbl}</span></button>`)
      .join('');
    cmdBarEl.scrollLeft = Math.min(prevScroll, Math.max(0, cmdBarEl.scrollWidth - cmdBarEl.clientWidth));
    syncCmdBarScrollAffordance();
  }

  function syncThumbGroups(world, input, selection) {
    if (!mgSlots.length) return;
    const groups = input?.groups || {};
    for (const { btn, k, badge } of mgSlots) {
      const ids = (groups[k] || []).filter(id => {
        const e = world.entities.get(id);
        return e && !e.dead && e.side === world.localSide;
      });
      const count = ids.length;
      const allSel = count > 0 && ids.every(id => selection?.has(id));
      const underFire = ids.some(id => {
        const e = world.entities.get(id);
        return e && (world.tickCount - (e.lastHitTick || -999)) < 75;
      });
      btn.classList.toggle('populated', count > 0);
      btn.classList.toggle('active', allSel);
      btn.classList.toggle('alert', underFire);
      if (badge) {
        const txt = count > 0 ? String(count) : '';
        if (badge.textContent !== txt) badge.textContent = txt;
      }
    }
  }

  function computeBestProdProgress(world, me) {
    let best = 0;
    for (const b of world.buildingsOf(me)) {
      const item = b.queue?.[0];
      if (!item) continue;
      const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
      const total = def ? buildTicks(def) : 0;
      if (!total) continue;
      const pct = Math.max(0, Math.min(100, ((b.progress || 0) / total) * 100));
      if (pct > best) best = pct;
    }
    return best;
  }

  function syncUi() {
    if (typeof document !== 'undefined' && document.hidden) return;
    const world = app.world;
    const game = app.game;
    const input = app.input;
    const en = isEn();
    const activeMatch = !!(game?.started && world && !world.winner && !world.observing && !world.replaying);

    if (isTouchUi && activeMatch && !lastStarted) {
      lastStarted = true;
      setDrawerOpen(false);
      if (app.ui) app.ui.mobileBatchQty = batchQty;
      if (!world.rift && !world.campaignCamera && app.camera && app.camera.dist < 28) {
        app.camera.dist = 28;
        app.renderer?.snapCamera?.();
      }
    } else if (!activeMatch && lastStarted) {
      lastStarted = false;
      setDrawerOpen(false);
    }

    const wantWake = !!(game?.started && world && !world.winner && !game?.paused);
    if (wantWake !== wakeActive) {
      wakeActive = wantWake;
      setKeepScreenOn(wantWake);
    }

    if (world?.winner && world.winner !== lastWinner) {
      lastWinner = world.winner;
      const won = world.winner === world.sides?.[world.localSide]?.team;
      triggerHaptic(won ? 'victory' : 'heavy');
    } else if (!world?.winner) {
      lastWinner = null;
    }

    if (game?.alertTtl > 1.8) {
      const now = performance.now();
      if (now - lastAlertHaptic > 2600) {
        lastAlertHaptic = now;
        triggerHaptic('warning');
      }
    }

    if (!isTouchUi) return;

    if (!game?.started && typeof document !== 'undefined') {
      const dragHint = document.querySelector('.craft-drag-hint');
      const wantHint = en ? '↻ Swipe 360°' : '↻ 单指旋转 360°';
      if (dragHint && dragHint.textContent !== wantHint) dragHint.textContent = wantHint;
    }

    const qNote = $('qualityDesc');
    if (qNote && app.renderer?.quality?.mobileOptimized) {
      const q = app.renderer.quality;
      const shLabel = q.shadows ? `${q.shadowSize} 隔帧阴影` : '关闭阴影';
      const shLabelEn = q.shadows ? `${q.shadowSize} half-rate shadow` : 'no shadows';
      qNote.textContent = en
        ? `Android Tile-GPU · ${q.dprCap}× DPR · ${shLabelEn} · Thermal 60 FPS`
        : `安卓高性能 · ${q.dprCap}× 分辨率 · ${shLabel} · 温控稳帧`;
    }

    const msgEl = $('msg');
    if (msgEl && msgEl.textContent) {
      const clean = sanitizeMobilePrompt(msgEl.textContent, en);
      if (clean !== msgEl.textContent) msgEl.textContent = clean;
    }
    const aimEl = $('aimBanner');
    if (aimEl && !aimEl.hidden && aimEl.textContent) {
      const clean = sanitizeMobilePrompt(aimEl.textContent, en);
      if (clean !== aimEl.textContent) aimEl.textContent = clean;
    }

    const isWatching = !!(game?.started && world && !world.winner && (world.observing || world.replaying));
    const isPureSpectate = !!(game?.started && world && !world.winner && world.observing && !world.replaying);
    const mqMacro = $('mqMacroBtn');
    if (mqMacro) {
      mqMacro.hidden = isWatching;
      const on = $('autoMacroBtn')?.classList?.contains('active');
      mqMacro.classList.toggle('active', !!on);
      mqMacro.textContent = en ? (on ? '🤖 Auto ON' : '🤖 Auto') : (on ? '🤖 副官 开' : '🤖 副官');
    }
    const mqSlow = $('mqSlowBtn');
    if (mqSlow) {
      mqSlow.hidden = isWatching;
      const on = $('slowMoBtn')?.classList?.contains('active');
      mqSlow.classList.toggle('active', !!on);
    }
    // Portrait orientation guard (Web/PWA only; native APK locks sensorLandscape)
    if (portraitGuard) {
      const isPortrait = !platform.isNativeAndroid && typeof window !== 'undefined' && window.innerHeight > window.innerWidth + 40;
      portraitGuard.hidden = !(isPortrait && !portraitDismissed);
      if (!portraitGuard.hidden) {
        const pt = $('mpgTitle'), pd = $('mpgDesc');
        if (pt) pt.textContent = en ? 'Rotate to Landscape for Full Command' : '请横屏体验最佳指挥视野';
        if (pd) pd.textContent = en ? 'Landscape unlocks the 85% widescreen battlefield & dual-thumb RTS controls.' : '旋转手机至横屏即可获得 85% 宽屏战场与完整双拇指微操。';
        if (mpgContinueBtn) mpgContinueBtn.textContent = en ? 'Continue in Portrait' : '继续竖屏体验';
      }
    }

    // Strip remaining desktop hotkey hints inside Settings / LAN chat on phones
    const muteLbl = $('muteChk')?.parentElement;
    if (muteLbl && muteLbl.lastChild?.nodeType === 3) {
      const wantMute = en ? ' Mute Audio' : ' 静音';
      if (muteLbl.lastChild.textContent !== wantMute) muteLbl.lastChild.textContent = wantMute;
    }
    const lanChatInp = $('lanChatInput');
    if (lanChatInp && /(Enter|回车)/i.test(lanChatInp.placeholder || '')) {
      lanChatInp.placeholder = en ? 'Pre-match tactics chat' : '战前战术沟通';
    }

    const rosterVisible = !!(app.ui?.scoreboard?.board && !app.ui.scoreboard.board.hidden);
    if (drawerTitle) {
      const t = rosterVisible ? (en ? '📊 Battle Status' : '📊 战场战况') : (en ? '🏗 Build & Train' : '🏗 建造与生产');
      if (drawerTitle.textContent !== t) drawerTitle.textContent = t;
    }
    if (drawerModeBtn) {
      drawerModeBtn.hidden = isWatching;
      const mt = rosterVisible ? (en ? '🏗 Build' : '🏗 建造') : (en ? '📊 Status' : '📊 战况');
      if (drawerModeBtn.textContent !== mt) drawerModeBtn.textContent = mt;
    }
    if (drawerCloseBtn) {
      const ct = en ? '✕ Hide' : '✕ 收起';
      if (drawerCloseBtn.textContent !== ct) drawerCloseBtn.textContent = ct;
    }
    const setTitle = $('mobileSettingsTitle');
    if (setTitle) {
      const st = en ? '⚙ Settings' : '⚙ 战术设置';
      if (setTitle.textContent !== st) setTitle.textContent = st;
    }

    // Spectator bottom bar (replaces buried #mobileSpecSpeedBtn; Replay uses #replayBar's own controls)
    if (specSpeedBtn) specSpeedBtn.hidden = true;
    if (specBarEl) {
      specBarEl.hidden = !isPureSpectate;
      if (isPureSpectate) {
        const spd = game.SPEEDS?.[game.speedIdx] || 1;
        const obs = world.observerVision;
        const visTxt = obs ? (en ? `👁 ${obs}` : `👁 视野`) : (en ? '👁 Full' : '👁 全图');
        if (msRosterBtn) msRosterBtn.textContent = en ? '📊 Roster' : '📊 战况';
        if (msCombatBtn) msCombatBtn.textContent = en ? '⚔ Action' : '⚔ 激战';
        if (msVisionBtn) msVisionBtn.textContent = visTxt;
        if (msSpeedBtn) msSpeedBtn.textContent = `⏩ ${spd}×`;
      }
    }

    if (tacBar) tacBar.hidden = !activeMatch;
    if (fabWrapEl) fabWrapEl.hidden = !activeMatch;
    if (zoomBtn) zoomBtn.hidden = !game?.started;
    if (camResetBtn) camResetBtn.hidden = !(game?.started && app.camera && Math.abs((app.camera.yaw ?? 0.45) - 0.45) > 0.08);
    if (minimapWrap) minimapWrap.hidden = !game?.started;
    if (!activeMatch) {
      if (selCardEl) selCardEl.hidden = true;
      if (cmdBarEl) cmdBarEl.hidden = true;
      if (powerDockEl) powerDockEl.hidden = true;
      if (filtersEl) filtersEl.hidden = true;
      if (modeBannerEl) modeBannerEl.hidden = true;
      if (alertJumpBtn) alertJumpBtn.hidden = true;
      if (engBtn) engBtn.hidden = true;
      if (unitInfoPop) unitInfoPop.hidden = true;
      lastPlacing = null;
      return;
    }

    const me = world.localSide;
    if (app.ui) app.ui.mobileBatchQty = batchQty;
    const placing = world.sides?.[me]?.placing || null;
    if (placing && placing !== lastPlacing && drawerOpen) {
      setDrawerOpen(false);
    }
    lastPlacing = placing;

    // Mode Banner + 1-Tap Auto-Place Near Base
    if (modeBannerEl && modeTextEl) {
      let bannerTxt = '';
      if (placing) {
        const bName = locItemName(placing, BUILDINGS[placing]?.name || placing, en);
        bannerTxt = en ? `📍 Place [${bName}]` : `📍 拖动绿地放置「${bName}」`;
      } else if (input?.superTarget) {
        bannerTxt = en ? '☢ Tap map or radar to launch' : '☢ 轻点战场或小地图发射超武';
      } else if (game.powerTarget) {
        bannerTxt = en ? '⚡ Tap map or radar to cast' : '⚡ 轻点战场或小地图施放支援';
      } else if (game.blinkTarget) {
        bannerTxt = en ? '✦ Tap map to Blink' : '✦ 轻点目标位置折跃';
      } else if (game.novaTarget) {
        bannerTxt = en ? '✧ Tap map for Star Nova' : '✧ 轻点目标位置释放星穹裂变';
      } else if (input?.attackMove) {
        const selHasProd = !input.selectedUnits().length && input.selectedBuildings().some(b => b.type === 'barracks' || b.type === 'factory');
        bannerTxt = selHasProd
          ? (en ? '⚔ Tap map to set Assault Rally' : '⚔ 轻点地图设置攻移集结点')
          : (en ? '🎯 Tap map or radar to A-Move' : '🎯 轻点目标位置发起攻移');
      } else if (input?.patrolMode) {
        bannerTxt = en ? '🔄 Tap waypoint to Patrol' : '🔄 轻点目标位置设置巡逻';
      } else if (input?.reverseMode) {
        bannerTxt = en ? '↩ Tap behind to Reverse' : '↩ 轻点后方位置装甲倒车';
      } else if (input?.forceFireMode) {
        bannerTxt = en ? '💣 Tap ground to Force-Fire' : '💣 轻点地面区域强制炮击';
      } else if (input?.touchMode === 'box') {
        bannerTxt = input.touchBoxLocked
          ? (en ? '▢ Box LOCKED · Swipe to select' : '▢ 连续框选已锁定 · 单指拖动圈兵')
          : (en ? '▢ Swipe across units to Box-Select' : '▢ 单指拖动拉框选中多支部队');
      }
      modeBannerEl.hidden = !bannerTxt;
      if (modeAutoBtn) {
        modeAutoBtn.hidden = !placing;
        modeAutoBtn.textContent = en ? '⚡ Auto-Place' : '⚡ 就近自动放';
      }
      if (bannerTxt) {
        modeTextEl.textContent = bannerTxt;
        if (modeCancelBtn) modeCancelBtn.textContent = en ? '✕ Cancel' : '✕ 取消';
      }
    }

    // Single-pass unit telemetry scan (harvesters, engineers, combat, idle, on-screen)
    const harvs = [];
    let engCount = 0;
    let combatCount = 0;
    let idleCombatCount = 0;
    let onScreenCount = 0;
    for (const u of world.unitsOf(me)) {
      if (u.dead) continue;
      if (isHarvester(u)) {
        harvs.push(u);
        continue;
      }
      if (isEngineer(u)) engCount++;
      if (u.weapon) {
        combatCount++;
        if (!u.order || u.order.type === 'idle') idleCombatCount++;
        if (input?.onScreen(u)) onScreenCount++;
      }
    }
    if (engBtn) {
      engBtn.hidden = engCount === 0;
      if (engCount) {
        const et = en ? `🔧 Eng ${engCount}` : `🔧 工兵 ${engCount}`;
        if (engBtn.textContent !== et) engBtn.textContent = et;
      }
    }
    if (alertJumpBtn) {
      const hostileStrike = (world.strikes || []).find(s => world.hostile(me, s.side) && (s.t || 0) > 0);
      const harvSos = harvs.find(h => (h.flash || 0) > 0 || (Number.isFinite(h.lastHitTick) && (world.tickCount - h.lastHitTick) <= 90));
      const harvIdle = !harvSos && harvs.find(h => (!h.order || h.order.type === 'idle') && !h.path && h.harvest?.state !== 'loading' && h.harvest?.state !== 'toRefinery' && h.harvest?.state !== 'toOre');
      const alerts = collectDistinctAlerts(world.alerts, a => !a.side || a.side === me);
      const hasCrate = (world.crates?.length || 0) > 0;
      const showAlert = !!hostileStrike || !!harvSos || alerts.length > 0 || !!harvIdle || hasCrate;
      alertJumpBtn.hidden = !showAlert;
      if (showAlert) {
        alertJumpBtn.classList.toggle('urgent', !!hostileStrike || !!harvSos || alerts.length > 0);
        alertJumpBtn.textContent = hostileStrike
          ? (en ? '💨 EVADE!' : '💨 紧急疏散!')
          : harvSos
            ? (en ? '⛏ Harv SOS!' : '⛏ 矿车遇袭!')
            : alerts.length > 0
              ? (en ? `⚠ Alert${alerts.length > 1 ? ` ${alerts.length}` : ''}` : `⚠ 战况${alerts.length > 1 ? ` ${alerts.length}` : ''}`)
              : harvIdle
                ? (en ? '⛏ Idle Harv' : '⛏ 矿车空闲')
                : (en ? '📦 Crate' : '📦 补给箱');
      }
    }

    const evaEl = $('evaComms');
    const evaShowing = !!(evaEl && !evaEl.hidden && !evaEl.classList.contains('hidden'));
    const bannerShowing = !!(modeBannerEl && !modeBannerEl.hidden);
    const dramaShowing = !!['dramaBanner', 'bossBar'].some(id => {
      const el = $(id);
      return el && !el.hidden && !el.classList.contains('hidden');
    });
    const pickerShowing = !!['tacticalPicker', 'modulePicker'].some(id => {
      const el = $(id);
      return el && !el.hidden && !el.classList.contains('hidden');
    });
    const topOccupiedByMode = !!['survivalHUD', 'bossBar', 'campaignObj'].some(id => {
      const el = $(id);
      return el && !el.hidden && !el.classList.contains('hidden');
    }) || !!world.rift;
    if (typeof document !== 'undefined' && document.body) {
      // Only hide Onboarding during transient EVA/Drama/Boss/ModeBanner/Picker; keep it readable below mode HUD otherwise
      document.body.classList.toggle('mobile-top-busy', evaShowing || bannerShowing || pickerShowing || dramaShowing);
      document.body.classList.toggle('mobile-onboard-bottom', topOccupiedByMode);
      document.body.classList.toggle('mobile-banner-active', bannerShowing);
      document.body.classList.toggle('mobile-rift-mode', !!world.rift);
      document.body.classList.toggle('mobile-campaign-mode', !!world.campaignState);
    }

    // Left-thumb 4-button Multi-Select Rail + 3-slot Thumb Control Groups
    if (screenCountEl) {
      const sc = onScreenCount ? String(onScreenCount) : '';
      if (screenCountEl.textContent !== sc) screenCountEl.textContent = sc;
    }
    if (armyCountEl) {
      const ac = combatCount ? String(combatCount) : '';
      if (armyCountEl.textContent !== ac) armyCountEl.textContent = ac;
    }
    setBtnLabel(screenBtn, '屏内', 'VIEW');
    setBtnLabel(armyBtn, '全军', 'ARMY');

    const mode = input?.touchMode || 'pan';
    const locked = !!input?.touchBoxLocked;
    if (boxBtn) {
      boxBtn.classList.toggle('active', mode === 'box');
      boxBtn.classList.toggle('locked', locked);
      setBtnLabel(boxBtn, locked ? '锁框' : '框选', locked ? 'LOCK' : 'BOX');
    }
    if (addBtn) {
      addBtn.classList.toggle('active', !!input?.touchAddMode);
      setBtnLabel(addBtn, '加选', '+ADD');
    }
    syncThumbGroups(world, input, game.selection);

    // Bottom-right Build FAB live ready/queue badge + SVG radial progress ring
    const totalQueued = world.buildingsOf(me).reduce((s, b) => s + (b.queue?.length || 0), 0);
    const progPct = placing ? 100 : computeBestProdProgress(world, me);
    if (fabProgRect) {
      fabProgRect.style.strokeDashoffset = String(Math.max(0, 100 - progPct));
      fabProgRect.style.opacity = progPct > 0 ? '1' : '0';
    }
    if (fabBuildBtn) {
      const needEarlyBuild = !placing && totalQueued === 0 && !drawerOpen && world.tickCount < 600 && (world.sides?.[me]?.credits || 0) >= 600 && !world.rift;
      fabBuildBtn.classList.toggle('has-ready', !!placing);
      fabBuildBtn.classList.toggle('need-build', needEarlyBuild);
      if (fabBuildLbl) fabBuildLbl.textContent = placing ? (en ? 'Place!' : '去放置') : (en ? 'Build' : '建造');
      if (fabBadgeEl) fabBadgeEl.textContent = placing ? '!' : (totalQueued > 0 ? String(totalQueued) : '');
    }
    if (fabBaseBtn) fabBaseBtn.textContent = en ? '🏠 Base' : '🏠 基地';
    if (fabSuperBtn) {
      const swOwned = !!world.upgrades?.[me]?.owned?.has('super');
      const swCd = world.superCd?.[me] ?? 0;
      const swReady = swOwned && swCd <= 0;
      fabSuperBtn.hidden = !swOwned;
      if (swOwned) {
        const isNuke = world.sides?.[me]?.faction === 'enemy';
        fabSuperBtn.classList.toggle('recharging', !swReady);
        if (swReady) {
          fabSuperBtn.textContent = isNuke ? (en ? '☢ NUKE!' : '☢ 核弹就绪') : (en ? '⚡ ION!' : '⚡ 离子炮就绪');
        } else {
          const sec = Math.ceil(swCd / TICK_RATE);
          const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, '0');
          fabSuperBtn.textContent = `${isNuke ? '☢' : '⚡'} ${mm}:${ss}`;
        }
      }
    }

    const selUnits = input ? input.selectedUnits() : [];
    const selBlds = input ? input.selectedBuildings() : [];
    renderPowerDock(world, me, en);
    renderUnitFilters(world, input, selUnits, en, !!world.rift);
    renderSelCard(world, selUnits, selBlds, en);
    renderContextualCmdBar(world, input, selUnits, selBlds, idleCombatCount, en);
  }

  function onSimEvents(events, world) {
    if (!isTouchUi || !Array.isArray(events) || !events.length || !world || world.observing) return;
    const now = performance.now();
    const me = world.localSide;
    for (const ev of events) {
      if (!ev?.type) continue;
      if (ev.type === 'superHit' || (ev.type === 'boom' && ev.epic) || (ev.type === 'fuelBlast' && ev.chain)) {
        if (now - lastSimBoomMs > 450) { lastSimBoomMs = now; triggerHaptic('boom'); }
      } else if ((ev.type === 'superLaunch' && ev.side && world.hostile(me, ev.side)) || ev.type === 'siren' || ev.type === 'harvDistress') {
        if (now - lastAlertHaptic > 1500) { lastAlertHaptic = now; triggerHaptic('alert'); }
      } else if (ev.type === 'place' || ev.type === 'surge' || ev.type === 'doctrineProtocol'
        || (ev.type === 'superLaunch' && ev.side === me)
        || ['railbeam', 'juggernaut', 'swarm', 'plasmaburst', 'carpet', 'prismnova', 'teslastorm'].includes(ev.type)) {
        if (now - lastSimHeavyMs > 320) { lastSimHeavyMs = now; triggerHaptic('heavy'); }
      } else if (ev.type === 'promote' || (ev.type === 'ready' && ev.kind === 'building') || ev.type === 'cratePickup') {
        if (now - lastSimSelectMs > 400) { lastSimSelectMs = now; triggerHaptic('select'); }
      }
    }
  }

  function handleAndroidBack() {
    if (typeof document === 'undefined') return false;
    if (portraitGuard && !portraitGuard.hidden) {
      portraitDismissed = true;
      portraitGuard.hidden = true;
      return true;
    }
    const openDialogs = [...document.querySelectorAll('dialog[open]')];
    if (openDialogs.length) {
      openDialogs[openDialogs.length - 1].close();
      return true;
    }
    if (unitInfoPop && !unitInfoPop.hidden) {
      unitInfoPop.hidden = true;
      return true;
    }
    for (const id of ['helpPanel', 'techTreePanel', 'audienceConsoleDrawer']) {
      const el = $(id);
      if (el && !el.hidden && !el.classList.contains('hidden')) {
        el.hidden = true;
        el.classList.add('hidden');
        return true;
      }
    }
    if (drawerOpen) {
      setDrawerOpen(false);
      return true;
    }
    const settings = $('settings');
    if (settings && !settings.classList.contains('hidden')) {
      closeSettings();
      return true;
    }
    const input = app.input;
    const world = app.world;
    if (app.game?.started && world?.winner) {
      app.returnToLobby?.();
      return true;
    }
    if (app.game?.started && world && !world.winner) {
      const me = world.localSide;
      if (world.sides?.[me]?.placing) {
        world.issueCommand(me, { type: 'cancelPlace' });
        return true;
      }
      if (input && (input.attackMove || input.patrolMode || input.reverseMode || input.forceFireMode || input.superTarget || app.game.powerTarget || app.game.blinkTarget || app.game.novaTarget)) {
        input.clearAimModes();
        input.updateCursorState?.();
        return true;
      }
      if (input && (input.touchMode === 'box' || input.touchAddMode)) {
        input.setTouchMode('pan');
        input.setTouchAddMode(false);
        return true;
      }
      if (settings) {
        settings.classList.remove('hidden');
        if (!app.lockstep && !app.arena?.active && !app.game.paused) {
          app.game.paused = true;
          pausedByBackSettings = true;
        }
        return true;
      }
    }
    return false;
  }

  if (typeof window !== 'undefined') {
    window.__onAndroidBack = handleAndroidBack;
    window.addEventListener('fw:touchmode', syncUi);
    window.addEventListener('fw:mobile-item-info', onItemInfoEv);
    window.addEventListener('fw:mobile-inspect', onInspectEv);
  }

  let evaObs = null;
  let settingsObs = null;
  if (isTouchUi && typeof MutationObserver !== 'undefined') {
    const evaEl = $('evaComms');
    if (evaEl) {
      evaObs = new MutationObserver(() => syncUi());
      evaObs.observe(evaEl, { attributes: true, attributeFilter: ['hidden', 'class'] });
    }
    const setEl = $('settings');
    if (setEl) {
      settingsObs = new MutationObserver(() => {
        if (setEl.classList.contains('hidden') && pausedByBackSettings) {
          pausedByBackSettings = false;
          if (app.game && !app.renderer?.contextLost) app.game.paused = false;
        }
      });
      settingsObs.observe(setEl, { attributes: true, attributeFilter: ['class'] });
    }
  }

  const timer = typeof setInterval === 'function' ? setInterval(syncUi, 200) : null;
  syncUi();

  return {
    platform,
    isTouchUi,
    syncUi,
    onSimEvents,
    setDrawerOpen,
    openMobileHelp,
    handleAndroidBack,
    destroy() {
      if (timer) clearInterval(timer);
      if (evaObs) evaObs.disconnect();
      if (settingsObs) settingsObs.disconnect();
      if (typeof document !== 'undefined') {
        document.removeEventListener('contextmenu', onDocContextMenu);
        document.removeEventListener('pointerdown', onFirstLandscapeLock);
      }
      if (typeof window !== 'undefined') {
        if (window.__onAndroidBack === handleAndroidBack) window.__onAndroidBack = null;
        window.removeEventListener('fw:touchmode', syncUi);
        window.removeEventListener('fw:mobile-item-info', onItemInfoEv);
        window.removeEventListener('fw:mobile-inspect', onInspectEv);
      }
      setKeepScreenOn(false);
    },
  };
}
