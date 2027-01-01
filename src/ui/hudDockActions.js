// Red Alert L4 HUD Keybind Labels, Command Dock Dispatcher & 2-Phase Stack Layout
// Acyclic sibling module re-exported by hudBindings.js.

import { UNITS, BUILDINGS, WEAPONS, UNIT_SKILLS } from '../config.js';
import { isEn } from '../i18n/i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';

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
    const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
    ui.el.slowMoBanner.textContent = isMob
      ? (en ? '⏱ 0.25× TACTICAL SLOW-MO · TAP TO RESUME' : '⏱ 0.25× 战术减速 · 轻点恢复')
      : (en ? '⏱ 0.25× TACTICAL SLOW-MO (PRESS ` TO EXIT)' : '⏱ 0.25× 战术子弹时间（按 ` 退出）');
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
  let swBannerFloor = 0;
  let rightBannerFloor = 12;
  const centerFallbacks = {
    casterBar: { w: 740, top: 10, h: 86 },
    eventPill: { w: 380, top: 10, h: 28 },
    aimBanner: { w: 440, top: 12, h: 44 },
    survivalHUD: { w: 320, top: 10, h: 46 },
    alertBanner: { w: 280, top: 12, h: 32 },
    dramaBanner: { w: 420, top: 64, h: 66 },
    bossBar: { w: 480, top: 56, h: 74 },
  };
  const isMob = !!doc.body?.classList?.contains?.('is-mobile');
  const swClearX = isMob ? 296 : 224;
  for (const cid of Object.keys(centerFallbacks)) {
    const cel = doc.getElementById?.(cid);
    if (!cel || cel.hidden || cel.classList?.contains?.('hidden') || cel.style?.display === 'none') continue;
    if (cid === 'alertBanner' && !String(cel.textContent || '').trim()) continue;
    const fb = centerFallbacks[cid];
    const cw = (cel.offsetWidth && cel.offsetWidth > 4) ? cel.offsetWidth : fb.w;
    const leftEdge = (wrapW - cw) * 0.5;
    const rightEdge = (wrapW + cw) * 0.5;
    if (leftEdge < 400 || rightEdge > wrapW - alertW - 24) {
      const cTop = parseInt(cel.style?.top, 10) || fb.top;
      const ch = (cel.offsetHeight && cel.offsetHeight > 4) ? cel.offsetHeight : fb.h;
      if (leftEdge < 400) leftBannerFloor = Math.max(leftBannerFloor, cTop + ch + 10);
      if (leftEdge < swClearX) swBannerFloor = Math.max(swBannerFloor, cTop + ch + 10);
      if (rightEdge > wrapW - alertW - 24) rightBannerFloor = Math.max(rightBannerFloor, cTop + ch + 8);
    }
  }

  // Read all visible left-stack & right-rail heights before writing any `top` (zero forced sync reflow)
  const leftNodes = [];
  for (const s of specs) {
    const el = doc.getElementById?.(s.id);
    if (!el || el.hidden || el.classList?.contains?.('hidden')) continue;
    const h = (el.offsetHeight && el.offsetHeight > 4) ? el.offsetHeight : s.fallbackH;
    leftNodes.push({ s, el, h });
  }
  const arenaHudEl = doc.getElementById?.('arenaHud');
  if (arenaHudEl && !arenaHudEl.hidden && !arenaHudEl.classList?.contains?.('hidden')) {
    const ahTop = parseInt(arenaHudEl.style?.top, 10) || arenaHudEl.offsetTop || 12;
    const ahH = (arenaHudEl.offsetHeight && arenaHudEl.offsetHeight > 4) ? arenaHudEl.offsetHeight : 220;
    rightBannerFloor = Math.max(rightBannerFloor, ahTop + ahH + 10);
  }

  // Phase 2: Pure writes (dirty-checked so unchanged frames perform zero DOM mutations)
  let y = 12;
  const tops = {};
  for (const { s, el, h } of leftNodes) {
    if (s.id === 'swTimers' && swBannerFloor > y) y = swBannerFloor;
    if (s.id === 'evaComms' && leftBannerFloor > y) y = leftBannerFloor;
    setStyleIfChanged(el, 'top', `${y}px`);
    tops[s.id] = y;
    y += h + s.gap;
  }

  const engBtnEl = isMob ? doc.getElementById?.('mobileEngBtn') : null;
  const mobRightBase = (engBtnEl && !engBtnEl.hidden) ? 172 : 144;
  let rightY = isMob ? Math.max(rightBannerFloor, mobRightBase) : rightBannerFloor;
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
  const isMob = !!doc.body?.classList?.contains?.('is-mobile');
  const riftHud = doc.getElementById?.('riftHUD');
  const objEl = (riftHud && !riftHud.hidden) ? doc.getElementById?.('objective') : null;
  const campObjEl = isMob ? doc.getElementById?.('campaignObj') : null;
  const campBonusEl = isMob ? doc.getElementById?.('campaignBonus') : null;
  const mobModeEl = isMob ? doc.getElementById?.('mobileModeBanner') : null;
  const casterEl = doc.getElementById?.('casterBar');
  const survEl = doc.getElementById?.('survivalHUD');
  const slowEl = doc.getElementById?.('slowMoBanner');
  const eventEl = doc.getElementById?.('eventPill');
  const bossEl = doc.getElementById?.('bossBar');
  const alertEl = doc.getElementById?.('alertBanner');
  const aimEl = doc.getElementById?.('aimBanner');
  const dramaEl = doc.getElementById?.('dramaBanner');

  const objOpen = !!(objEl && !objEl.hidden);
  const campObjOpen = !!(campObjEl && !campObjEl.hidden && !campObjEl.classList?.contains?.('hidden'));
  const campBonusOpen = !!(campBonusEl && !campBonusEl.hidden && !campBonusEl.classList?.contains?.('hidden'));
  const mobModeOpen = !!(mobModeEl && !mobModeEl.hidden);
  const casterOpen = !!(casterEl && !casterEl.hidden && !casterEl.classList?.contains?.('hidden'));
  const survOpen = !!(survEl && !survEl.hidden);
  const slowOpen = !!(slowEl && !slowEl.hidden);
  const eventOpen = !!(eventEl && !eventEl.hidden);
  const bossOpen = !!(bossEl && !bossEl.hidden);
  const alertOpen = !!(alertEl && !alertEl.hidden && alertEl.style?.display !== 'none' && String(alertEl.textContent || '').trim().length > 0);
  const aimOpen = !!(aimEl && !aimEl.hidden);
  const dramaOpen = !!(dramaEl && !dramaEl.hidden && (!isMob || !alertOpen));

  // Phase 1: Batch ALL offsetHeight reads before any style.top write
  const hObj = objOpen ? ((objEl.offsetHeight && objEl.offsetHeight > 4) ? objEl.offsetHeight : 54) : 0;
  const hCampObj = campObjOpen ? ((campObjEl.offsetHeight && campObjEl.offsetHeight > 4) ? campObjEl.offsetHeight : 28) : 0;
  const hCampBonus = (campBonusOpen && !bossOpen && !dramaOpen) ? ((campBonusEl.offsetHeight && campBonusEl.offsetHeight > 4) ? campBonusEl.offsetHeight : 24) : 0;
  const hMobMode = mobModeOpen ? ((mobModeEl.offsetHeight && mobModeEl.offsetHeight > 4) ? mobModeEl.offsetHeight : 32) : 0;
  const hCaster = casterOpen ? ((casterEl.offsetHeight && casterEl.offsetHeight > 4) ? casterEl.offsetHeight : 86) : 0;
  const hSurv = survOpen ? ((survEl.offsetHeight && survEl.offsetHeight > 4) ? survEl.offsetHeight : 46) : 0;
  const hSlow = slowOpen ? ((slowEl.offsetHeight && slowEl.offsetHeight > 4) ? slowEl.offsetHeight : 28) : 0;
  const hEvent = eventOpen ? ((eventEl.offsetHeight && eventEl.offsetHeight > 4) ? eventEl.offsetHeight : 28) : 0;
  const hBoss = bossOpen ? ((bossEl.offsetHeight && bossEl.offsetHeight > 4) ? bossEl.offsetHeight : 74) : 0;
  const hAlert = alertOpen ? ((alertEl.offsetHeight && alertEl.offsetHeight > 4) ? alertEl.offsetHeight : 32) : 0;
  const hAim = aimOpen ? ((aimEl.offsetHeight && aimEl.offsetHeight > 4) ? aimEl.offsetHeight : 44) : 0;

  // Phase 2: Apply dirty-checked style.top writes
  const tops = {};
  let y = isMob ? 6 : 10;
  if (objOpen) {
    tops.objective = 0;
    y = hObj + 6;
  }
  if (campObjOpen) {
    const cTop = parseInt(campObjEl.style?.top, 10) || 4;
    y = Math.max(y, cTop + hCampObj + 4);
    if (hCampBonus > 0) y += hCampBonus + 4;
  }
  if (casterOpen) {
    const cTop = Math.max(isMob ? 6 : 10, y);
    setStyleIfChanged(casterEl, 'top', `${cTop}px`);
    tops.casterBar = cTop;
    y = cTop + hCaster + 8;
  }
  if (survOpen) {
    const sTop = Math.max(isMob ? 4 : 10, y);
    setStyleIfChanged(survEl, 'top', `${sTop}px`);
    tops.survivalHUD = sTop;
    y = sTop + hSurv + (isMob ? 6 : 8);
  }
  if (mobModeOpen) {
    const mTop = Math.max(6, y);
    setStyleIfChanged(mobModeEl, 'top', `${mTop}px`);
    tops.mobileModeBanner = mTop;
    y = mTop + hMobMode + 6;
  }
  if (slowOpen) {
    const slowTop = Math.max(isMob ? 6 : 10, y);
    setStyleIfChanged(slowEl, 'top', `${slowTop}px`);
    tops.slowMoBanner = slowTop;
    y = slowTop + hSlow + 6;
  }
  if (eventOpen) {
    const evTop = Math.max(isMob ? 6 : 10, y);
    setStyleIfChanged(eventEl, 'top', `${evTop}px`);
    tops.eventPill = evTop;
    y = evTop + hEvent + 6;
  }
  if (bossOpen) {
    const bossTop = Math.max(isMob ? 6 : 10, y);
    setStyleIfChanged(bossEl, 'top', `${bossTop}px`);
    tops.bossBar = bossTop;
    y = bossTop + hBoss + 6;
  }
  if (alertOpen) {
    const alertTop = Math.max(isMob ? 6 : 10, y);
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
    const dTop = Math.max(isMob ? 6 : 12, y);
    setStyleIfChanged(dramaEl, 'top', `${dTop}px`);
    tops.dramaBanner = dTop;
  }
  return tops;
}
