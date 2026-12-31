// Red Alert L4 Phone-Native Mobile & Android Shell Controller
// Commercial mobile RTS HUD layer:
// - Collapsible slide-over Build Drawer (#sidebar) with x1/x5 batch toggle, per-card cancel chip & long-press spec sheet
// - Bottom-right Build FAB with live SVG radial production progress ring + Auto-Place Near Base pill
// - Floating corner Mini Radar (#minimapWrap) + pulsing Hotspot Alert Jump button
// - Streamlined 4-button left-thumb Multi-Select Rail + 3-slot quick thumb Control Groups (1/2/3)
// - Contextual bottom Command Pill Bar + Idle Army pill + Unit-Type Quick Filter Chips + Ready Power Pills
// - 100% Touch-Native Copy & Message Sanitizer (zero mouse/keyboard jargon on phones)
// - Native Android Back navigation, wake-lock, safe-area insets & tactile combat haptics

import { BUILDINGS, UNITS, UPGRADES, WEAPONS, HERO_SKILLS, TICK_RATE } from '../config.js';
import { detectPlatform, triggerHaptic, setKeepScreenOn } from '../platform/runtime.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { isHarvester } from '../data/entityTraits.js';
import { collectDistinctAlerts } from '../input/input.js';
import { isEn, locArmor, locItemName, locUpgradeDesc } from '../i18n/i18n.js';

export function sanitizeMobilePrompt(text, en = false) {
  if (!text || typeof text !== 'string') return text;
  let s = text;
  if (en) {
    s = s
      .replace(/\s*\(B\/N\/C\/K[^)]*\)/gi, '')
      .replace(/\s*\(right-click[^)]*\)/gi, ' (tap Cancel to exit)')
      .replace(/right-click/gi, 'tap')
      .replace(/left-click/gi, 'tap')
      .replace(/press\s*\[?U\]?/gi, 'tap Rally')
      .replace(/press\s*\[?W\]?/gi, 'tap Ult')
      .replace(/press\s*\[?V\]?/gi, 'tap Superweapon')
      .replace(/press\s*\[?Tab\]?/gi, 'tap Nova')
      .replace(/press\s*\[?I\]?/gi, 'tap Base')
      .replace(/press\s*\[?`\]?/gi, 'tap 0.25×');
  } else {
    s = s
      .replace(/（B\/N\/C\/K[^）]*）/g, '')
      .replace(/（右键\/?Esc\s*取消）/g, '（点顶部「取消」退出）')
      .replace(/（右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（可按右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（V\s*键发射）/g, '（点右下角超武发射）')
      .replace(/（I\s*键定位矿车）/g, '')
      .replace(/按\s*`?\s*退出/g, '点菜单退出')
      .replace(/按\s*W\s*释放/g, '选中后点底部「大招」释放')
      .replace(/按\s*U\s*集结进圈/g, '点底部「集结」进圈')
      .replace(/按\s*U\s*集结部队/g, '点底部「集结」部队')
      .replace(/按\s*Tab\s*选点释放/g, '点底部「裂变」选点释放')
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

function buildItemInfoHtml(item, w, en) {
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
    const dps = Math.round((wep.dmg / Math.max(1, wep.cd || 20)) * TICK_RATE);
    stats.push(`<span>${en ? 'DPS / Range' : '火力 / 射程'} <b>${dps} / ${wep.range}</b></span>`);
    if (wep.antiAir || wep.airOnly) stats.push(`<span>${en ? 'Anti-Air' : '对空'} <b>★ ${en ? 'YES' : '强对空'}</b></span>`);
  }
  if (def.time) stats.push(`<span>${en ? 'Time' : '耗时'} <b>${(def.time / TICK_RATE).toFixed(1)}s</b></span>`);
  const desc = UPGRADES[item]
    ? locUpgradeDesc(item, def.desc || '', en)
    : (def.fly ? (en ? 'Air unit — bypasses terrain & cliffs' : '空中单位 · 无视地形与悬崖')
      : def.stealth ? (en ? 'Stealth unit — invisible until close or scanned' : '隐形突袭 · 远距隐身伏击')
      : def.capture ? (en ? 'Captures structures, repairs vehicles & hijacks disabled armor' : '可占领建筑、前线焊修与劫持瘫痪/残血敌坦')
      : def.harvest ? (en ? 'Auto-mines ore veins and returns to Refinery' : '自动开采矿脉并回精炼厂变现')
      : (BUILDINGS[item]?.produces ? (en ? 'Production structure — expands build speed' : '生产设施 · 多座并联加速造兵') : ''));
  const me = w?.localSide;
  const queued = me ? (w.buildingsOf(me).reduce((s, b) => s + (b.queue || []).filter(q => q.item === item).length, 0)) : 0;
  return `<div class="mui-head"><b>${name}</b><button type="button" data-mui="close">✕</button></div>
    <div class="mui-stats">${stats.join('')}</div>
    ${desc ? `<p class="mui-desc">${desc}</p>` : ''}
    <div class="mui-acts">
      <button type="button" class="mui-build" data-mui="build" data-item="${item}">${en ? '+ Queue' : '+ 立即建造'}</button>
      ${queued > 0 ? `<button type="button" class="mui-cancel" data-mui="cancel" data-item="${item}">${en ? `− Cancel (${queued})` : `− 取消排队 (${queued})`}</button>` : ''}
    </div>`;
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
  const cmdBarEl = $('mobileCmdBar');
  const modeBannerEl = $('mobileModeBanner');
  const modeTextEl = $('mobileModeText');
  const modeAutoBtn = $('mobileModeAutoBtn');
  const modeCancelBtn = $('mobileModeCancelBtn');
  const alertJumpBtn = $('mobileAlertJumpBtn');
  const unitInfoPop = $('mobileUnitInfoPop');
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
  const batchToggleBtn = $('mobileBatchToggle');
  const drawerCloseBtn = $('mobileDrawerClose');
  const quickMenuEl = $('mobileQuickMenu');

  let drawerOpen = false;
  let minimapCollapsed = false;
  let lastBoxTap = 0;
  let lastArmyTap = 0;
  let alertCursor = 0;
  let wakeActive = false;
  let lastAlertHaptic = 0;
  let lastWinner = null;
  let lastPlacing = null;
  let lastStarted = false;
  let lastCmdSig = '';
  let lastFilterSig = '';
  let batchQty = 1;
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
      miniToggleBtn.textContent = minimapCollapsed ? '🗺' : '−';
      triggerHaptic('tap');
    });
    minimapWrap.appendChild(miniToggleBtn);
  }
  if (isTouchUi && drawerHead) drawerHead.hidden = false;
  if (isTouchUi && quickMenuEl) quickMenuEl.hidden = false;

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('mobile-drawer-open', drawerOpen);
    }
    if (drawerScrim) drawerScrim.hidden = !drawerOpen;
    if (fabBuildBtn) fabBuildBtn.classList.toggle('open', drawerOpen);
    if (!drawerOpen && unitInfoPop) unitInfoPop.hidden = true;
  }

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
    unitInfoPop.innerHTML = buildItemInfoHtml(item, app.world, isEn());
    unitInfoPop.hidden = false;
    triggerHaptic('select');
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

  // Wire slide-over Build Drawer & FABs
  fabBuildBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    const w = app.world;
    const me = w?.localSide;
    if (w && me && w.sides?.[me]?.placing && !drawerOpen) {
      app.input?.cycleBaseYards?.(true, false);
      triggerHaptic('tap');
      return;
    }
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
    setDrawerOpen(false);
    app.input?.startSuperTarget?.();
    triggerHaptic('heavy');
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

  // Hotspot Alert Jump Button (mobile equivalent of Space bar)
  alertJumpBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = app.world;
    if (!w || !app.camera) return;
    const alerts = collectDistinctAlerts(w.alerts, a => !a.side || a.side === w.localSide);
    let target = null;
    if (alerts.length) {
      target = alerts[alertCursor % alerts.length];
      alertCursor = (alertCursor + 1) % alerts.length;
    } else if (w.crates?.length) {
      target = w.crates[0];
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

  // 3-Slot Compact Thumb Control Groups (Long-press bind / Tap select / Double-tap jump!)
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
      btn.addEventListener('touchstart', onStart, { passive: true });
      btn.addEventListener('touchend', onEnd, { passive: true });
      btn.addEventListener('touchcancel', onEnd, { passive: true });
      btn.addEventListener('mousedown', onStart);
      btn.addEventListener('mouseup', onEnd);
      btn.addEventListener('mouseleave', onEnd);
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (boundNow) { boundNow = false; return; }
        if (!app.input) return;
        app.sound?.unlock?.();
        const existing = app.input.groups?.[k];
        if (!existing?.length && app.game?.selection?.size) {
          // Empty slot + units selected: 1-tap convenient auto-bind so players discover it instantly!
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

  // Wire Settings Quick Menu
  const closeSettings = () => { const s = $('settings'); if (s) s.classList.add('hidden'); };
  $('mqRosterBtn')?.addEventListener('click', () => { closeSettings(); setDrawerOpen(true); $('scoreBtn')?.click(); triggerHaptic('tap'); });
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

  // Contextual bottom command pill handler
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
    if (cmd === 'attackmove') {
      if (input.attackMove) input.clearAimModes();
      else { input.clearAimModes(); input.attackMove = true; }
      input.updateCursorState?.();
      triggerHaptic('tap');
    } else if (cmd === 'idle') {
      input.selectArmyUnits({ idleOnly: true, panCamera: true });
      triggerHaptic('select');
    } else if (cmd === 'hero') {
      input.castSelectedHeroSkill?.();
      triggerHaptic('heavy');
    } else if (cmd === 'deploy') {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) w.issueCommand(me, { type: 'deploy', ids });
      triggerHaptic('command');
    } else if (cmd === 'retreat') {
      const peeled = input.peelWoundedRetreat?.(0.6);
      if (!peeled) input.selectWoundedCombatUnits?.(true, false);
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
      for (const b of input.selectedBuildings()) w.issueCommand(me, { type: 'repair', id: b.id });
      triggerHaptic('command');
    } else if (cmd === 'holdprod') {
      for (const b of input.selectedBuildings()) w.issueCommand(me, { type: 'toggleHold', id: b.id });
      triggerHaptic('tap');
    } else if (cmd === 'sell') {
      for (const b of input.selectedBuildings()) w.issueCommand(me, { type: 'sell', id: b.id });
      triggerHaptic('heavy');
    } else if (cmd.startsWith('power:')) {
      const idx = parseInt(cmd.slice(6), 10);
      input.startPowerTarget?.(idx);
      triggerHaptic('command');
    } else if (cmd === 'surge') {
      w.issueCommand(me, { type: 'activateSurge' });
      triggerHaptic('heavy');
    } else if (cmd === 'doctrine') {
      $('doctrineBtn')?.click();
      triggerHaptic('heavy');
    }
    syncUi();
  });

  // Unit-Type Quick Filter Chips handler
  filtersEl?.addEventListener('click', e => {
    const chip = e.target?.closest?.('button[data-utype]');
    if (!chip) return;
    e.stopPropagation();
    const type = chip.dataset.utype;
    const input = app.input;
    if (!input || !app.world) return;
    const selUnits = input.selectedUnits();
    if (type !== '__all') {
      const keep = selUnits.filter(u => u.type === type).map(u => u.id);
      if (keep.length) {
        app.game.selection.clear();
        for (const id of keep) app.game.selection.add(id);
        input.clearTabPool?.();
      }
    }
    triggerHaptic('select');
    syncUi();
  });

  function renderUnitFilters(selUnits, en, isRift) {
    if (!filtersEl) return;
    if (isRift) { filtersEl.hidden = true; lastFilterSig = ''; return; }
    const counts = new Map();
    for (const u of selUnits) counts.set(u.type, (counts.get(u.type) || 0) + 1);
    if (counts.size < 2) {
      filtersEl.hidden = true;
      lastFilterSig = '';
      return;
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const sig = `${en ? 'e' : 'z'}:${selUnits.length}:${entries.map(([t, c]) => `${t}=${c}`).join(',')}`;
    filtersEl.hidden = false;
    if (sig === lastFilterSig) return;
    lastFilterSig = sig;
    const allLbl = en ? `All ${selUnits.length}` : `全部 ${selUnits.length}`;
    const chips = [`<button type="button" class="muf-chip active" data-utype="__all">${allLbl}</button>`];
    for (const [type, count] of entries) {
      const def = UNITS[type];
      const name = (locItemName(type, def?.name || type, en) || type).slice(0, en ? 8 : 4);
      chips.push(`<button type="button" class="muf-chip" data-utype="${type}">${name} <b>${count}</b></button>`);
    }
    filtersEl.innerHTML = chips.join('');
  }

  function renderContextualCmdBar(w, input, selUnits, selBlds, idleCombatCount, en) {
    if (!cmdBarEl) return;
    // Star Rift already owns the bottom #deck — avoid colliding with it!
    if (w.rift) {
      cmdBarEl.hidden = true;
      lastCmdSig = '';
      return;
    }
    const me = w.localSide;
    const buttons = [];

    if (selUnits.length > 0) {
      const heroes = selUnits.filter(u => HERO_SKILLS[u.type]);
      const deployable = selUnits.some(u => u.type === 'mcv' || u.type === 'mlrs' || u.type === 'longsword' || (UNITS[u.type]?.transportCap && (u.cargo?.length || 0) > 0));
      const hasWounded = selUnits.some(u => u.weapon && u.hp < u.maxHp * 0.6);

      buttons.push({ id: 'attackmove', icon: '🎯', lbl: en ? 'A-Move' : '攻移', cls: input.attackMove ? 'active danger' : '' });
      if (heroes.length) {
        const minCd = Math.min(...heroes.map(u => u.skillCd || 0));
        const cdStr = minCd > 0 ? `${Math.ceil(minCd / TICK_RATE)}s` : (en ? 'ULT' : '大招');
        buttons.push({ id: 'hero', icon: '⚡', lbl: cdStr, cls: minCd <= 0 ? 'ready' : 'dim' });
      }
      if (deployable) {
        buttons.push({ id: 'deploy', icon: '⚙', lbl: en ? 'Deploy' : '展开', cls: 'ready' });
      }
      buttons.push({ id: 'retreat', icon: '🛡', lbl: en ? 'Heal' : '撤修', cls: hasWounded ? 'pulse' : '' });
      buttons.push({ id: 'scatter', icon: '💨', lbl: en ? 'Scatter' : '散兵', cls: '' });
      buttons.push({ id: 'stop', icon: '⏹', lbl: en ? 'Stop' : '停', cls: '' });
      buttons.push({ id: 'clear', icon: '✕', lbl: String(selUnits.length), cls: 'clear' });
    } else if (selBlds.length > 0) {
      const damaged = selBlds.some(b => b.hp < b.maxHp - 0.5);
      const hasProd = selBlds.some(b => BUILDINGS[b.type]?.produces || b.type === 'yard');
      buttons.push({ id: 'repair', icon: '🔧', lbl: en ? 'Repair' : '维修', cls: damaged ? 'pulse' : '' });
      if (hasProd) buttons.push({ id: 'holdprod', icon: '⏸', lbl: en ? 'Hold' : '暂挂', cls: '' });
      buttons.push({ id: 'sell', icon: '💰', lbl: en ? 'Sell' : '变卖', cls: 'danger' });
      buttons.push({ id: 'clear', icon: '✕', lbl: en ? 'Done' : '取消', cls: 'clear' });
    } else {
      if (idleCombatCount > 0) {
        buttons.push({ id: 'idle', icon: '⭐', lbl: en ? `Idle ${idleCombatCount}` : `闲兵 ${idleCombatCount}`, cls: 'idle-pill' });
      }
      const powers = factionPowers(w.sides?.[me]?.faction || 'player') || [];
      powers.forEach((p, idx) => {
        const st = canCastPower(w, me, p.id);
        if (st?.ok) {
          const shortName = (en ? (p.enName || p.name) : p.name).slice(0, en ? 7 : 4);
          buttons.push({ id: `power:${idx}`, icon: '⚡', lbl: shortName, cls: 'ready power-pill' });
        }
      });
      const surgePct = w.rewards?.surgePct?.[me] ?? 0;
      const surgeActive = (w.rewards?.surgeActiveUntil || 0) > w.tickCount;
      if (surgePct >= 100 && !surgeActive) {
        buttons.push({ id: 'surge', icon: '🔥', lbl: en ? 'SURGE!' : '狂热!', cls: 'ready pulse' });
      }
      const docBtn = $('doctrineBtn');
      const docWrap = $('doctrineWrap');
      if (docWrap && !docWrap.hidden && docBtn && docBtn.classList.contains('ready')) {
        const dLbl = ($('doctrineLabel')?.textContent || (en ? 'Protocol' : '协议')).slice(0, en ? 8 : 4);
        buttons.push({ id: 'doctrine', icon: $('doctrineIcon')?.textContent || '💎', lbl: dLbl, cls: 'ready power-pill' });
      }
    }

    if (!buttons.length) {
      cmdBarEl.hidden = true;
      lastCmdSig = '';
      return;
    }
    const sig = buttons.map(b => `${b.id}:${b.lbl}:${b.cls}`).join('|');
    cmdBarEl.hidden = false;
    if (sig === lastCmdSig) return;
    lastCmdSig = sig;
    cmdBarEl.innerHTML = buttons
      .map(b => `<button type="button" class="mcmd-btn ${b.cls}" data-mcmd="${b.id}"><span class="mcmd-ico">${b.icon}</span><span class="mcmd-lbl">${b.lbl}</span></button>`)
      .join('');
  }

  function syncThumbGroups(world, input, selection) {
    if (!groupsBar) return;
    const groups = input?.groups || {};
    for (const btn of groupsBar.querySelectorAll('.mg-slot[data-mgrp]')) {
      const k = btn.dataset.mgrp;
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
      const badge = btn.querySelector('i');
      if (badge) badge.textContent = count > 0 ? String(count) : '';
    }
  }

  function computeBestProdProgress(world, me) {
    let best = 0;
    for (const b of world.buildingsOf(me)) {
      const cur = b.queue?.[0];
      if (!cur || !cur.total) continue;
      const pct = Math.max(0, Math.min(100, ((cur.total - cur.rem) / cur.total) * 100));
      if (pct > best) best = pct;
    }
    return best;
  }

  function syncUi() {
    const world = app.world;
    const game = app.game;
    const input = app.input;
    const en = isEn();
    const activeMatch = !!(game?.started && world && !world.winner && !world.observing && !world.replaying);

    if (isTouchUi && activeMatch && !lastStarted) {
      lastStarted = true;
      setDrawerOpen(false);
      if (app.ui) app.ui.mobileBatchQty = batchQty;
      if (app.camera && app.camera.dist < 28) {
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

    const mqMacro = $('mqMacroBtn');
    if (mqMacro) {
      const on = $('autoMacroBtn')?.classList?.contains('active');
      mqMacro.classList.toggle('active', !!on);
      mqMacro.textContent = en ? (on ? '🤖 Auto ON' : '🤖 Auto') : (on ? '🤖 副官 开' : '🤖 副官');
    }
    const mqSlow = $('mqSlowBtn');
    if (mqSlow) {
      const on = $('slowMoBtn')?.classList?.contains('active');
      mqSlow.classList.toggle('active', !!on);
    }
    if (drawerTitle) drawerTitle.textContent = en ? '🏗 Build & Train' : '🏗 建造与生产';
    if (drawerCloseBtn) drawerCloseBtn.textContent = en ? '✕ Hide' : '✕ 收起';

    if (tacBar) tacBar.hidden = !activeMatch;
    if (fabWrapEl) fabWrapEl.hidden = !activeMatch;
    if (minimapWrap) minimapWrap.hidden = !game?.started;
    if (!activeMatch) {
      if (cmdBarEl) cmdBarEl.hidden = true;
      if (filtersEl) filtersEl.hidden = true;
      if (modeBannerEl) modeBannerEl.hidden = true;
      if (alertJumpBtn) alertJumpBtn.hidden = true;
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
        bannerTxt = en ? `📍 Drag green land for [${bName}]` : `📍 拖动绿地放置「${bName}」`;
      } else if (input?.superTarget) {
        bannerTxt = en ? '☢ Tap map or radar to launch' : '☢ 轻点战场或小地图发射超武';
      } else if (game.powerTarget) {
        bannerTxt = en ? '⚡ Tap map or radar to cast' : '⚡ 轻点战场或小地图施放支援';
      } else if (input?.attackMove) {
        bannerTxt = en ? '🎯 Tap map or radar to A-Move' : '🎯 轻点目标位置发起攻移';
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

    // Hotspot Alert Jump Button (below top-right radar)
    if (alertJumpBtn) {
      const alerts = collectDistinctAlerts(world.alerts, a => !a.side || a.side === me);
      const hasCrate = (world.crates?.length || 0) > 0;
      const showAlert = alerts.length > 0 || hasCrate;
      alertJumpBtn.hidden = !showAlert;
      if (showAlert) {
        alertJumpBtn.classList.toggle('urgent', alerts.length > 0);
        alertJumpBtn.textContent = alerts.length > 0
          ? (en ? `⚠ Alert${alerts.length > 1 ? ` ${alerts.length}` : ''}` : `⚠ 战况${alerts.length > 1 ? ` ${alerts.length}` : ''}`)
          : (en ? '📦 Crate' : '📦 补给箱');
      }
    }

    const evaEl = $('evaComms');
    const evaShowing = !!(evaEl && !evaEl.hidden && !evaEl.classList.contains('hidden'));
    const bannerShowing = !!(modeBannerEl && !modeBannerEl.hidden);
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('mobile-top-busy', evaShowing || bannerShowing);
      document.body.classList.toggle('mobile-banner-active', bannerShowing);
      document.body.classList.toggle('mobile-rift-mode', !!world.rift);
    }

    // Left-thumb 4-button Multi-Select Rail + 3-slot Thumb Control Groups
    const myUnits = world.unitsOf(me).filter(u => !u.dead);
    const combatUnits = myUnits.filter(u => u.weapon && !isHarvester(u));
    const idleCombatCount = combatUnits.filter(u => !u.order || u.order.type === 'idle').length;
    const onScreenCount = input ? combatUnits.filter(u => input.onScreen(u)).length : 0;
    if (screenCountEl) screenCountEl.textContent = onScreenCount ? String(onScreenCount) : '';
    if (armyCountEl) armyCountEl.textContent = combatUnits.length ? String(combatUnits.length) : '';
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
      fabBuildBtn.classList.toggle('has-ready', !!placing);
      if (fabBuildLbl) fabBuildLbl.textContent = placing ? (en ? 'Place!' : '去放置') : (en ? 'Build' : '建造');
      if (fabBadgeEl) fabBadgeEl.textContent = placing ? '!' : (totalQueued > 0 ? String(totalQueued) : '');
    }
    if (fabBaseBtn) fabBaseBtn.textContent = en ? '🏠 Base' : '🏠 基地';
    if (fabSuperBtn) {
      const swReady = world.upgrades?.[me]?.owned?.has('super') && (world.superCd?.[me] ?? 0) <= 0;
      fabSuperBtn.hidden = !swReady;
      if (swReady) {
        const isNuke = world.sides?.[me]?.faction === 'enemy';
        fabSuperBtn.textContent = isNuke ? (en ? '☢ NUKE!' : '☢ 核弹就绪') : (en ? '⚡ ION!' : '⚡ 离子炮就绪');
      }
    }

    const selUnits = input ? input.selectedUnits() : [];
    const selBlds = input ? input.selectedBuildings() : [];
    renderUnitFilters(selUnits, en, !!world.rift);
    renderContextualCmdBar(world, input, selUnits, selBlds, idleCombatCount, en);
  }

  function handleAndroidBack() {
    if (typeof document === 'undefined') return false;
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
      settings.classList.add('hidden');
      return true;
    }
    const input = app.input;
    const world = app.world;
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
        if (!app.lockstep && !app.arena?.active) app.game.paused = true;
        return true;
      }
    }
    return false;
  }

  if (typeof window !== 'undefined') {
    window.__onAndroidBack = handleAndroidBack;
    window.addEventListener('fw:touchmode', syncUi);
    window.addEventListener('fw:mobile-item-info', onItemInfoEv);
  }

  let evaObs = null;
  if (isTouchUi && typeof MutationObserver !== 'undefined') {
    const evaEl = $('evaComms');
    if (evaEl) {
      evaObs = new MutationObserver(() => syncUi());
      evaObs.observe(evaEl, { attributes: true, attributeFilter: ['hidden', 'class'] });
    }
  }

  const timer = typeof setInterval === 'function' ? setInterval(syncUi, 200) : null;
  syncUi();

  return {
    platform,
    isTouchUi,
    syncUi,
    setDrawerOpen,
    handleAndroidBack,
    destroy() {
      if (timer) clearInterval(timer);
      if (evaObs) evaObs.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('fw:touchmode', syncUi);
        window.removeEventListener('fw:mobile-item-info', onItemInfoEv);
      }
      setKeepScreenOn(false);
    },
  };
}
