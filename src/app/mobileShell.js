// Red Alert L4 Phone-Native Mobile & Android Shell Controller
// Transforms the desktop RTS interface into a true 80%+ viewport mobile strategy experience:
// - Collapsible slide-over Build Drawer (#sidebar) + floating Build FAB with ready/queue badges
// - Floating corner Mini Radar (#minimapWrap reparented into #canvasWrap with collapse toggle)
// - Streamlined 4-button left-thumb Multi-Select Rail (Screen All / Army All / Box / +Add)
// - Contextual bottom Command Pill Bar + Unit-Type Quick Filter Chips + Ready Power Pills
// - 100% Touch-Native Copy & Message Sanitizer (zero mouse/keyboard jargon on phones)
// - Native Android Back navigation, wake-lock, safe-area insets & tactile combat haptics

import { BUILDINGS, UNITS, HERO_SKILLS, TICK_RATE } from '../config.js';
import { detectPlatform, triggerHaptic, setKeepScreenOn } from '../platform/runtime.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { isHarvester } from '../data/entityTraits.js';
import { isEn, locItemName } from '../i18n/i18n.js';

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
      .replace(/（右键\/?Esc\s*取消）/g, '（点顶部「退出」取消）')
      .replace(/（右键取消）/g, '（点顶部「退出」取消）')
      .replace(/（可按右键取消）/g, '（点顶部「退出」取消）')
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
      • <b>1-Finger Swipe</b>: Smoothly pan the battlefield<br>
      • <b>2-Finger Pinch</b>: Smooth zoom in / out &amp; pan<br>
      • <b>Tap Friendly</b>: Select unit (<b>Double-Tap</b> selects all same-type on screen)<br>
      • <b>Tap Enemy / Ground</b>: Instant Attack / Move / Harvest (zero delay!)<br>
      • <b>Hold 0.5s</b>: Force Attack-Move at that location</div>
      <div class="help-tips"><b>2. Effortless Multi-Unit Selection</b><br>
      • <b>Hold 0.2s &amp; Drag</b> anywhere: Freehand box-select without pressing any button!<br>
      • <b>Left Rail [Screen]</b>: 1-tap select all combat units currently on screen<br>
      • <b>Left Rail [Army]</b>: 1-tap select entire army (double-tap to jump to squad)<br>
      • <b>Left Rail [+Add]</b>: Keep tapping or boxing to add multiple squads together<br>
      • <b>Unit Type Chips</b>: Tap chips above the bottom bar to filter tanks/prism/infantry</div>
      <div class="help-tips"><b>3. Build Drawer &amp; Placement</b><br>
      • Tap bottom-right <b>Build</b> to slide open buildings &amp; factories.<br>
      • When a building finishes, the drawer auto-closes so you have a full screen to tap green terrain and place it.</div>`;
  }
  return `<div class="help-title">手机触控指挥手册 <button id="closeHelp" class="help-key">关闭 ×</button></div>
    <div class="help-tips"><b>一、滑屏与一触即攻</b><br>
    • <b>单指拖动</b>：顺滑平移战场视角<br>
    • <b>双指捏合</b>：流畅缩放远近并同时拖屏<br>
    • <b>轻点友军</b>：选中单位（<b>双击</b>全选同屏同兵种）<br>
    • <b>轻点敌军 / 空地</b>：零延迟立刻集火进攻 / 移动 / 采矿<br>
    • <b>原地长按 0.5 秒</b>：直接下达攻击移动指令</div>
    <div class="help-tips"><b>二、轻松选中多支部队</b><br>
    • <b>长按 0.2 秒亮青环后拖动</b>：任意位置直接拉框群选，无需先点按钮！<br>
    • <b>左侧「屏内」</b>：一键全选当前画面里所有作战部队<br>
    • <b>左侧「全军」</b>：一键统帅全图主力（双击镜头直跳前线）<br>
    • <b>左侧「+加选」</b>：开启后连续点选或多次拉框都会累加兵力<br>
    • <b>底部兵种标签</b>：混选时一键筛选坦克 / 光棱 / 步兵</div>
    <div class="help-tips"><b>三、大视野建造与技能</b><br>
    • 点右下角<b>「建造」</b>展开悬浮建造抽屉；建筑完工后抽屉自动收起，全屏自由轻点绿地放置。<br>
    • 顶部 <b>⚙ 菜单</b> 可随时查看战况、科技树、开启「副官」自动补电补矿或切换 0.25× 慢动作微操。</div>`;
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
  const sidebar = $('sidebar');
  const minimapWrap = $('minimapWrap');
  const tacBar = $('mobileTacBar');
  const screenBtn = $('mtScreenBtn');
  const screenCountEl = $('mtScreenCount');
  const armyBtn = $('mtArmyBtn');
  const armyCountEl = $('mtArmyCount');
  const boxBtn = $('mtBoxBtn');
  const addBtn = $('mtAddBtn');
  const filtersEl = $('mobileUnitFilters');
  const cmdBarEl = $('mobileCmdBar');
  const modeBannerEl = $('mobileModeBanner');
  const modeTextEl = $('mobileModeText');
  const modeCancelBtn = $('mobileModeCancelBtn');
  const fabWrapEl = $('mobileFabWrap');
  const fabBuildBtn = $('mobileFabBuild');
  const fabBuildLbl = $('mobileFabBuildLbl');
  const fabBadgeEl = $('mobileFabBadge');
  const fabBaseBtn = $('mobileFabBase');
  const fabSuperBtn = $('mobileFabSuper');
  const drawerScrim = $('mobileDrawerScrim');
  const drawerHead = $('mobileDrawerHead');
  const drawerTitle = $('mobileDrawerTitle');
  const drawerCloseBtn = $('mobileDrawerClose');
  const quickMenuEl = $('mobileQuickMenu');

  let drawerOpen = false;
  let minimapCollapsed = false;
  let lastBoxTap = 0;
  let lastArmyTap = 0;
  let wakeActive = false;
  let lastAlertHaptic = 0;
  let lastWinner = null;
  let lastPlacing = null;
  let lastStarted = false;
  let lastCmdSig = '';
  let lastFilterSig = '';

  // Mobile-only DOM layout setup: float Mini Radar in top-right of #canvasWrap so #sidebar can slide away cleanly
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

  // Replace lobby 3D mouse drag hint with touch hint
  if (isTouchUi && typeof document !== 'undefined') {
    const dragHint = document.querySelector('.craft-drag-hint');
    if (dragHint) dragHint.textContent = isEn() ? '↻ Swipe 360°' : '↻ 单指旋转 360°';
  }

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('mobile-drawer-open', drawerOpen);
    }
    if (drawerScrim) drawerScrim.hidden = !drawerOpen;
    if (fabBuildBtn) fabBuildBtn.classList.toggle('open', drawerOpen);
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

  // Wire slide-over Build Drawer & FABs
  fabBuildBtn?.addEventListener('click', e => {
    e.stopPropagation();
    app.sound?.unlock?.();
    const w = app.world;
    const me = w?.localSide;
    if (w && me && w.sides?.[me]?.placing && !drawerOpen) {
      // Ready building already waiting: jump camera near base if off-base so user can place immediately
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

  // Wire Settings Quick Menu (gives 1-tap access to hidden topbar desktop buttons)
  const closeSettings = () => { const s = $('settings'); if (s) s.classList.add('hidden'); };
  $('mqRosterBtn')?.addEventListener('click', () => { closeSettings(); setDrawerOpen(true); $('scoreBtn')?.click(); triggerHaptic('tap'); });
  $('mqTechBtn')?.addEventListener('click', () => { closeSettings(); $('techTreeBtn')?.click(); triggerHaptic('tap'); });
  $('mqMacroBtn')?.addEventListener('click', () => { $('autoMacroBtn')?.click(); triggerHaptic('tap'); syncUi(); });
  $('mqSlowBtn')?.addEventListener('click', () => { closeSettings(); $('slowMoBtn')?.click(); triggerHaptic('tap'); syncUi(); });
  $('mqHelpBtn')?.addEventListener('click', () => { closeSettings(); openMobileHelp(); triggerHaptic('tap'); });

  // Override Lobby manual button on mobile to open Touch Commander Guide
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

  // Contextual bottom command pill handler (event delegation — zero per-tick allocations)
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
    const w = app.world;
    if (!input || !w) return;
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

  function renderUnitFilters(selUnits, en) {
    if (!filtersEl) return;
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

  function renderContextualCmdBar(w, input, selUnits, selBlds, en) {
    if (!cmdBarEl) return;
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
    } else if (!w.rift) {
      // Nothing selected: keep bottom completely clean EXCEPT ready Commander Powers / Surge!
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

  function syncUi() {
    const world = app.world;
    const game = app.game;
    const input = app.input;
    const en = isEn();
    const activeMatch = !!(game?.started && world && !world.winner && !world.observing && !world.replaying);

    // On fresh match start on mobile, zoom camera out slightly for a wider battlefield view & collapse drawer
    if (isTouchUi && activeMatch && !lastStarted) {
      lastStarted = true;
      setDrawerOpen(false);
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

    // Keep lobby 3D preview hint strictly touch-native even after language toggles
    if (!game?.started && typeof document !== 'undefined') {
      const dragHint = document.querySelector('.craft-drag-hint');
      const wantHint = en ? '↻ Swipe 360°' : '↻ 单指旋转 360°';
      if (dragHint && dragHint.textContent !== wantHint) dragHint.textContent = wantHint;
    }

    // Truthful Android GPU quality telemetry inside Settings
    const qNote = $('qualityDesc');
    if (qNote && app.renderer?.quality?.mobileOptimized) {
      const q = app.renderer.quality;
      const shLabel = q.shadows ? `${q.shadowSize} 隔帧阴影` : '关闭阴影';
      const shLabelEn = q.shadows ? `${q.shadowSize} half-rate shadow` : 'no shadows';
      qNote.textContent = en
        ? `Android Tile-GPU · ${q.dprCap}× DPR · ${shLabelEn} · Thermal 60 FPS`
        : `安卓高性能 · ${q.dprCap}× 分辨率 · ${shLabel} · 温控稳帧`;
    }

    // Scrub desktop mouse/keyboard hints out of live #msg & #aimBanner on mobile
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

    // Sync Settings quick-menu labels & active state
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
      mqSlow.textContent = en ? '⏱ 0.25×' : '⏱ 0.25×';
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
      lastPlacing = null;
      return;
    }

    const me = world.localSide;
    const placing = world.sides?.[me]?.placing || null;
    // Auto-close slide-over Build Drawer the moment a structure is ready to place!
    if (placing && placing !== lastPlacing && drawerOpen) {
      setDrawerOpen(false);
    }
    lastPlacing = placing;

    // Mode Banner: clear touch prompt for Building Placement / Box-Select / Attack-Move / Power Targeting
    if (modeBannerEl && modeTextEl) {
      let bannerTxt = '';
      if (placing) {
        const bName = locItemName(placing, BUILDINGS[placing]?.name || placing, en);
        bannerTxt = en ? `📍 Tap green terrain to place [${bName}]` : `📍 轻点绿地放置「${bName}」`;
      } else if (input?.superTarget) {
        bannerTxt = en ? '☢ Tap battlefield to launch Superweapon' : '☢ 轻点目标区域发射超级武器';
      } else if (game.powerTarget) {
        bannerTxt = en ? '⚡ Tap target zone to cast Commander Power' : '⚡ 轻点目标区域释放支援技能';
      } else if (input?.attackMove) {
        bannerTxt = en ? '🎯 Tap destination to Attack-Move' : '🎯 轻点目标位置发起攻击移动';
      } else if (input?.touchMode === 'box') {
        bannerTxt = input.touchBoxLocked
          ? (en ? '▢ Box-Select LOCKED · Swipe to select squads' : '▢ 连续框选已锁定 · 单指拖动圈兵')
          : (en ? '▢ Swipe across units to Box-Select' : '▢ 单指拖动拉框选中多支部队');
      }
      modeBannerEl.hidden = !bannerTxt;
      if (bannerTxt) {
        modeTextEl.textContent = bannerTxt;
        if (modeCancelBtn) modeCancelBtn.textContent = en ? '✕ Cancel' : '✕ 取消';
      }
    }

    // Keep top-center spotless: yield onboarding card cleanly while a live mode banner or EVA comms toast is up
    const evaEl = $('evaComms');
    const evaShowing = !!(evaEl && !evaEl.hidden);
    const bannerShowing = !!(modeBannerEl && !modeBannerEl.hidden);
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('mobile-top-busy', evaShowing || bannerShowing);
    }

    // Left-thumb 4-button Multi-Select Rail live badges & states
    const myUnits = world.unitsOf(me).filter(u => !u.dead);
    const combatUnits = myUnits.filter(u => u.weapon && !isHarvester(u));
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

    // Bottom-right Build FAB live ready/queue badge + Superweapon ready FAB
    const totalQueued = world.buildingsOf(me).reduce((s, b) => s + (b.queue?.length || 0), 0);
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

    // Contextual bottom command bar + Unit-type filter chips
    const selUnits = input ? input.selectedUnits() : [];
    const selBlds = input ? input.selectedBuildings() : [];
    renderUnitFilters(selUnits, en);
    renderContextualCmdBar(world, input, selUnits, selBlds, en);
  }

  // Hardware Android Back button navigation stack
  function handleAndroidBack() {
    if (typeof document === 'undefined') return false;
    const openDialogs = [...document.querySelectorAll('dialog[open]')];
    if (openDialogs.length) {
      openDialogs[openDialogs.length - 1].close();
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
  }

  const timer = typeof setInterval === 'function' ? setInterval(syncUi, 220) : null;
  syncUi();

  return {
    platform,
    isTouchUi,
    syncUi,
    setDrawerOpen,
    handleAndroidBack,
    destroy() {
      if (timer) clearInterval(timer);
      if (typeof window !== 'undefined') window.removeEventListener('fw:touchmode', syncUi);
      setKeepScreenOn(false);
    },
  };
}
