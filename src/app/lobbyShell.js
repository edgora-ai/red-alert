// L4 App Shell — Lobby Rules, Doctrine/Showcase Picker, Seed Share, Prefs Hydration & Global Shortcuts

import { GAME_MODES } from '../config.js';
import { matchMinutes } from '../sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../sim/campaign.js';
import { factionDoctrines, getDoctrine, defaultDoctrineForFaction } from '../sim/doctrines.js';
import { parseMutatorsParam, formatMutatorIcons, buildSeedShareQuery } from '../sim/mutators.js';
import { setupLobby, describeSeats } from '../ui/lobby.js';
import { describeMode } from '../ui/ui.js';
import { toggleFullscreen } from '../data/platformSettings.js';
import { copyToClipboard, shareNative, nativeDeepLinkBase } from '../platform/runtime.js';
import { dict, getLang, isEn } from '../i18n/i18n.js';
import { loadLobbyPrefs } from './lobbyPrefs.js';

export function createLobbyShell(app) {
  const { game, params, isDemo, isHeadless, seedParam } = app;
  const startEl = document.getElementById('start');
  const manual = document.getElementById('helpPanel');
  const soundBtn = document.getElementById('soundBtn');
  let showcaseKind = 'falcon';
  let manualShowcase = false;
  let selectedDoctrine = defaultDoctrineForFaction('player');

  const lobby = setupLobby(() => updateRules());

  function syncSoundButton() {
    const muted = !!app.sound?.settings.muted;
    if (soundBtn) {
      soundBtn.setAttribute('aria-pressed', String(muted));
      const label = isEn() ? (muted ? 'Unmute Audio' : 'Mute Audio') : (muted ? '开启声音' : '静音');
      soundBtn.title = label;
      soundBtn.setAttribute('aria-label', label);
    }
    const muteChk = document.getElementById('muteChk');
    if (muteChk) muteChk.checked = muted;
  }
  game.syncSoundButton = syncSoundButton;
  syncSoundButton();
  if (soundBtn) {
    soundBtn.onclick = () => {
      app.sound?.unlock?.();
      app.sound?.setSetting?.('muted', !app.sound.settings.muted);
      syncSoundButton();
    };
  }
  const manualBtn = document.getElementById('manualBtn');
  const closeHelp = document.getElementById('closeHelp');
  if (manualBtn) manualBtn.onclick = () => { if (manual) { manual.hidden = false; manual.classList.remove('hidden'); } };
  if (closeHelp) closeHelp.onclick = () => manual?.classList.add('hidden');

  const lobbyFsBtn = document.getElementById('lobbyFsBtn');
  const fsBtn = document.getElementById('fsBtn');
  if (lobbyFsBtn) lobbyFsBtn.onclick = () => toggleFullscreen();
  if (fsBtn) fsBtn.onclick = () => toggleFullscreen();
  const backBtn = document.getElementById('backBtn');
  const leaveBtn = document.getElementById('leaveBtn');
  // P1: 零刷新平滑返回大厅（直接释放活跃对局/录像/联机状态并唤回 3D 机库展台，消除硬刷新卡顿）
  function returnToLobby() {
    try {
      app.arena?.stop?.();
      if (app.lockstep || game.isLan) app.lanLobby?.client?.sendMatchEnd?.(!app.world?.winner);
      app.lockstep?.destroy?.();
      app.lockstep = null;
      app.clearLanPending?.();
      app.lanRoomCode = null;
      app.lanLobby?.resetMatchFlag?.();
      app.replayPlayer = null;
      app.replayRecorder = null;
      app.stopDemo?.();
      app.stopDemo = null;
      app.onboarding?.destroy?.();
      app.onboarding = null;
      app.input?.destroy?.();
      app.input = null;
      app.ui?.destroy?.();
      app.ui = null;
      app.minimap?.destroy?.();
      app.minimap = null;
      game.minimap = null;
      app.renderer?.destroy?.();
      app.renderer = null;
      game.renderer = null;
      delete game._pausedBeforeGlLoss;
      game._bgAutoPaused = false;
      app.drama?.setRenderer?.(null);
      app.drama?.reset?.();
      app.techTree?.close?.();
      app.match = null;
      app.world = null;
      game.world = null;
      game.started = false;
      game.paused = true;
      game.tacticalSlow = false;
      game.isLan = false;
      game.selection.clear();
      game.markers.length = 0;
      document.body?.classList?.remove(
        'observing', 'survival-mode', 'tactical-slow', 'arena-broadcast',
        'mobile-rift-mode', 'mobile-campaign-mode', 'mobile-top-busy',
        'mobile-onboard-bottom', 'mobile-banner-active', 'mobile-drawer-open',
      );
      app.mobileShell?.resetMatchState?.();
      game._musicTheme = null;
      game._musicThemeHold = 0;
      app.sound?.setTacticalSlow?.(false, true);
      if (app.sound) {
        app.sound.musicPaused = true;
        app.sound.applyVolumes?.();
        app.sound._stopActiveVoice?.();
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          app.sound.setSuspended?.(true);
        }
      }
      for (const id of ['overlay', 'helpPanel', 'techTreePanel', 'settings', 'superWrap', 'tooltip']) {
        document.getElementById(id)?.classList?.add('hidden');
      }
      for (const id of [
        'replayBar', 'survivalHUD', 'tacticalPicker', 'modulePicker', 'cmdDock', 'riftHUD',
        'swTimers', 'bossBar', 'aceSquadBar', 'battleTicker', 'casterBar', 'alertStrip',
        'eventPill', 'groupBar', 'hoverCard', 'aimBanner', 'alertBanner', 'slowMoBanner', 'advisorPill',
        'lanHudBadge', 'doctrineWrap', 'battleRoster', 'pingWheel', 'arenaHud', 'arenaLiveCaption', 'glContextBanner',
        'anchorStudioCard', 'audienceConsoleDrawer', 'audiencePollCard', 'audienceShowRecap',
        'audienceTauntBubble', 'audienceVipToast', 'broadcastChannelTicker', 'broadcastDanmakuLayer',
        'broadcastHypeVignette', 'broadcastSpotlight', 'broadcastVsIntro', 'broadcastWinBar',
        'arenaAudioPrompt', 'arenaPowerBar', 'comboToast', 'dramaBanner',
      ]) {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      }
      const abEl = document.getElementById('alertBanner');
      if (abEl) abEl.style.display = 'none';
      startEl?.classList?.remove('hidden');
      app.career?.syncCareerBadge?.();
      app.career?.renderDailyCard?.();
      app.career?.renderCampaignDossier?.();
      app.saves?.syncResumeMeta?.();
      updateRules();
      if (!app.closeDeployment && app.showDeployment) {
        try {
          app.closeDeployment = app.showDeployment();
          const humanSeat = lobby.seats.find(s => s.role === 'human') ?? lobby.seats[0];
          syncShowcaseUI(humanSeat?.faction === 'enemy' ? 'enemy' : 'player');
        } catch (e) { console.warn('机库预览恢复失败', e); }
      }
    } catch (err) {
      console.warn('平滑返回大厅异常，回退重载', err);
      location.assign(location.pathname);
    }
  }
  app.returnToLobby = returnToLobby;
  if (backBtn) backBtn.onclick = returnToLobby;
  if (leaveBtn) leaveBtn.onclick = returnToLobby;

  const nextMissionBtn = document.getElementById('nextMissionBtn');
  if (nextMissionBtn) {
    nextMissionBtn.onclick = () => {
      const curId = app.world?.campaignState?.missionId;
      const idx = CAMPAIGN_ORDER.indexOf(curId);
      const nextId = idx >= 0 ? CAMPAIGN_ORDER[idx + 1] : null;
      if (!nextId) return;
      document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
      document.querySelector(`.mission-btn[data-mission="${nextId}"]`)?.click();
      app.startGame();
    };
  }

  // V122: 大厅键盘快捷流（1–6 切换 3D 机库旗舰展台 / Enter 立即出击）
  window.addEventListener('keydown', e => {
    if (game.started || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { manual?.classList.add('hidden'); app.techTree?.close(); return; }
    if (e.key === 'F1') { e.preventDefault(); app.techTree?.close(); manual?.classList.toggle('hidden'); return; }
    if (e.key === 'F6') { e.preventDefault(); app.techTree?.toggle(); return; }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((manual && !manual.classList.contains('hidden')) || app.techTree?.isOpen()) return;
    if (/^[1-7]$/.test(e.key || '')) {
      const btns = document.querySelectorAll('#showcaseBar .sc-btn');
      const target = btns[Number(e.key) - 1];
      if (target) { e.preventDefault(); target.click(); }
    } else if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'SUMMARY' && tag !== 'A') {
      e.preventDefault();
      document.getElementById('startBtn')?.click();
    }
  });

  // V114: 战后结算键盘快捷流（Enter 再来一局 / R 回到转折点重战 / Esc 返回部署）
  window.addEventListener('keydown', e => {
    if (!game.started || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const ov = document.getElementById('overlay');
    if (!ov || ov.classList.contains('hidden')) return;
    const helpEl = document.getElementById('helpPanel');
    const treeEl = document.getElementById('techTreePanel');
    if ((helpEl && !helpEl.classList.contains('hidden')) || (treeEl && !treeEl.classList.contains('hidden'))) return;
    const key = (e.key || '').toLowerCase();
    if (key === 'enter') {
      e.preventDefault();
      e.stopImmediatePropagation();
      document.getElementById('restartBtn')?.click();
    } else if (key === 'r') {
      const rwBtn = document.getElementById('rewindTurnBtn');
      if (rwBtn && !rwBtn.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        rwBtn.click();
      }
    } else if (key === 'escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      document.getElementById('backBtn')?.click();
    }
  });
  document.getElementById('glReloadBtn')?.addEventListener('click', () => location.reload());

  function renderDoctrinePicker(faction, hidden = false) {
    const wrap = document.getElementById('doctrinePicker');
    const row = document.getElementById('doctrineRow');
    const perk = document.getElementById('doctrinePerk');
    if (!wrap || !row) return;
    wrap.hidden = !!hidden;
    if (hidden) return;
    const list = factionDoctrines(faction);
    if (!list.some(d => d.id === selectedDoctrine)) selectedDoctrine = defaultDoctrineForFaction(faction);
    const en = isEn();
    row.innerHTML = list.map(d => {
      const on = d.id === selectedDoctrine;
      return `<button type="button" class="diff-btn doc-btn${on ? ' active' : ''}" data-doctrine="${d.id}" aria-pressed="${on}">`
        + `<b>${d.icon} ${en ? d.nameEn : d.nameZh}</b>`
        + `<small>${en ? d.tagEn : d.tagZh}</small></button>`;
    }).join('');
    const cur = getDoctrine(selectedDoctrine) || list[0];
    if (perk && cur) perk.textContent = `${cur.icon} ${en ? cur.perkEn : cur.perkZh}`;
    for (const btn of row.querySelectorAll('.doc-btn[data-doctrine]')) {
      btn.onclick = () => {
        selectedDoctrine = btn.dataset.doctrine;
        const spec = getDoctrine(selectedDoctrine);
        if (spec?.showcase) {
          showcaseKind = spec.showcase;
          manualShowcase = true;
        }
        renderDoctrinePicker(faction, false);
        syncShowcaseUI(faction);
      };
    }
  }

  function syncShowcaseUI(faction) {
    const d = dict();
    const info = (d.showcase[showcaseKind] ?? d.showcase.falcon)(faction);
    const specEl = document.getElementById('craftSpec');
    const titleEl = document.getElementById('craftTitle');
    const metaEl = document.getElementById('craftMeta');
    const statsEl = document.getElementById('craftStats');
    if (specEl) specEl.textContent = info[0];
    if (titleEl) titleEl.textContent = info[1];
    if (metaEl) metaEl.textContent = info[2];
    if (statsEl && info[3]) {
      statsEl.innerHTML = info[3].map((val, i) =>
        `<div class="cs-item"><div class="cs-head"><span>${d.statLabels[i]}</span><strong>${val}</strong></div><div class="cs-bar"><i style="width:${val}%"></i></div></div>`
      ).join('');
    }
    for (const btn of document.querySelectorAll('.sc-btn[data-showcase]')) {
      const on = btn.dataset.showcase === showcaseKind;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    app.closeDeployment?.setShowcase?.(showcaseKind, faction);
  }

  for (const btn of document.querySelectorAll('.sc-btn[data-showcase]')) {
    btn.onclick = () => {
      showcaseKind = btn.dataset.showcase;
      manualShowcase = true;
      const humanSeat = lobby.seats.find(seat => seat.role === 'human') ?? lobby.seats[0];
      syncShowcaseUI(humanSeat?.faction === 'enemy' ? 'enemy' : 'player');
    };
  }

  function updateRules() {
    const mode = GAME_MODES[document.querySelector('.mode-btn.active').dataset.mode];
    startEl.classList.toggle('classic', !mode.rift);
    startEl.classList.toggle('is-campaign', !!mode.campaign);
    const riftHelpEl = document.getElementById('riftHelp');
    if (riftHelpEl) riftHelpEl.hidden = !mode.rift;
    if (document.getElementById('rosterDialog')?.open) lobby.refresh?.();
    const campPicker = document.getElementById('campaignPicker');
    if (campPicker) campPicker.hidden = !mode.campaign;
    if (mode.campaign) app.career?.renderCampaignDossier();
    const activeMission = mode.campaign ? CAMPAIGN_MISSIONS[document.querySelector('.mission-btn.active')?.dataset.mission || 'bridge_hold'] : null;
    if (activeMission) {
      for (const mBtn of document.querySelectorAll('.map-btn')) {
        const on = mBtn.dataset.map === activeMission.map;
        mBtn.classList.toggle('active', on);
        mBtn.setAttribute('aria-pressed', String(on));
      }
    }
    const computers = lobby.seats.filter(seat => seat.role === 'ai');
    const mixed = computers.length > 1 && computers.some(seat => seat.difficulty !== computers[0].difficulty);
    const difficulty = computers[0]?.difficulty || 'normal';
    const humanSeat = lobby.seats.find(seat => seat.role === 'human') ?? lobby.seats[0];
    const faction = humanSeat?.faction === 'enemy' ? 'enemy' : 'player';
    startEl.classList.toggle('faction-enemy', faction === 'enemy');
    for (const button of document.querySelectorAll('.faction-btn[data-faction]')) {
      const active = button.dataset.faction === faction;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    renderDoctrinePicker(faction, !!mode.campaign || !!mode.rift);
    if (!manualShowcase) {
      const missionCraft = {
        first_contact: 'titan', bridge_hold: 'prism', obsidian_core: 'titan',
        orbital_endgame: 'carrier', urban_purge: 'titan', arctic_citadel: 'carrier',
      };
      showcaseKind = activeMission ? (missionCraft[activeMission.id] || 'titan')
        : mode.rift ? 'falcon'
        : (mode.apex || mode.survival) ? (faction === 'enemy' ? 'apoc' : 'titan')
        : (faction === 'enemy' ? 'apoc' : 'prism');
    }
    syncShowcaseUI(faction);
    for (const button of document.querySelectorAll('.diff-btn[data-diff]')) {
      const active = !mixed && button.dataset.diff === difficulty;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const d = dict();
    document.getElementById('rosterSummary').textContent = describeSeats(lobby.seats);
    const actTag = activeMission ? (d.missions[activeMission.id]?.[0] || activeMission.act) : '';
    document.getElementById('startLabel').textContent = computers.length === lobby.seats.length ? d.startSpectate
      : activeMission ? d.startAct(actTag) : d.startDeploy;
    const money = document.querySelector('.fund-btn.active').textContent;
    const pace = document.querySelector('.grace-btn.active');
    const minutes = matchMinutes(lobby.seats, lobby.limit);
    const modeKeyCur = document.querySelector('.mode-btn.active')?.dataset.mode || 'classic';
    const moreBadge = document.getElementById('moreModesBadge');
    if (moreBadge) {
      const inMore = ['rift', 'apex', 'blitz', 'standoff', 'neutral'].includes(modeKeyCur);
      const entry = d.modes?.[modeKeyCur];
      moreBadge.textContent = inMore ? (Array.isArray(entry) ? entry[0] : (entry || modeKeyCur)) : '';
    }
    document.getElementById('modeDesc').textContent = getLang() === 'en'
      ? (activeMission ? `${d.missions[activeMission.id][0]} · ${d.missions[activeMission.id][1]} — ${d.missions[activeMission.id][3]}` : (d.modeDescs[modeKeyCur] || mode.desc))
      : activeMission ? `${activeMission.act}《${activeMission.name}》· ${activeMission.desc}`
      : mixed ? `${mode.desc} · 已分席设置难度，点击下方难度可统一设置`
      : describeMode(mode, difficulty, Number(pace.dataset.grace));
    const activeMuts = [...document.querySelectorAll('.mut-btn.active[data-mut]')].map(b => b.dataset.mut);
    const mutSuffix = (!activeMission && activeMuts.length) ? ` · ${formatMutatorIcons(activeMuts)}` : '';
    const diffLabel = getLang() === 'en'
      ? ({ easy: 'Easy', normal: 'Normal', hard: 'Hard' }[difficulty] || 'Normal')
      : ({ easy: '简单', normal: '标准', hard: '困难' }[difficulty] || '标准');
    document.getElementById('rulesValue').textContent = activeMission
      ? `$${activeMission.fund.toLocaleString()} / ${getLang() === 'en' ? 'Campaign' : '战役剧本'}`
      : mode.survival
      ? `${money} / ${getLang() === 'en' ? `Endless Waves · ${diffLabel}` : `无尽波次 · ${diffLabel}`}${mutSuffix}`
      : `${money} / ${getLang() === 'en' ? pace.textContent : `首波${pace.textContent}`}${minutes ? ` / ${minutes}${getLang() === 'en' ? 'm' : ' 分钟'}` : ''}${mutSuffix}`;
  }

  for (const selector of ['.diff-btn[data-diff]', '.faction-btn[data-faction]', '.grace-btn', '.fund-btn', '.map-btn', '.mode-btn', '.mission-btn']) {
    const group = document.querySelectorAll(selector);
    for (const btn of group) {
      btn.setAttribute('aria-pressed', btn.classList.contains('active'));
      btn.onclick = () => {
        if (btn.dataset.diff) lobby.setDifficulty(btn.dataset.diff);
        if (btn.dataset.faction) lobby.setFaction(btn.dataset.faction);
        if (btn.dataset.mode || btn.dataset.mission) manualShowcase = false;
        for (const b of group) {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', b === btn);
        }
        updateRules();
        app.career?.syncPrologueSpotlight();
      };
    }
  }
  for (const btn of document.querySelectorAll('.mut-btn[data-mut]')) {
    btn.onclick = () => {
      const next = !btn.classList.contains('active');
      btn.classList.toggle('active', next);
      btn.setAttribute('aria-pressed', String(next));
      updateRules();
    };
  }
  for (const btn of document.querySelectorAll('.rival-btn[data-rival]')) {
    btn.onclick = () => {
      for (const b of document.querySelectorAll('.rival-btn[data-rival]')) {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      lobby.setRivalPersonality(btn.dataset.rival);
      updateRules();
    };
  }

  const seedInputEl = document.getElementById('seedInput');
  if (seedInputEl && seedParam > 0) seedInputEl.value = String(seedParam);
  const rollSeedBtn = document.getElementById('rollSeedBtn');
  if (rollSeedBtn) {
    rollSeedBtn.onclick = () => {
      const prev = parseInt(seedInputEl?.value || '0', 10) || 0;
      let rolled = 100000 + Math.floor(Math.random() * 899999);
      if (rolled === prev) rolled = ((rolled + 7919) % 899999) + 100000;
      if (seedInputEl) seedInputEl.value = String(rolled);
      app.sound?.play?.({ type: 'select' });
    };
  }
  const copySeedBtn = document.getElementById('copySeedBtn');
  if (copySeedBtn) {
    copySeedBtn.onclick = async () => {
      const chosenSeed = parseInt(seedInputEl?.value || '0', 10) || ((Date.now() % 900000) + 10000);
      if (seedInputEl) seedInputEl.value = String(chosenSeed);
      const modeCur = document.querySelector('.mode-btn.active')?.dataset.mode || 'classic';
      const mapCur = document.querySelector('.map-btn.active')?.dataset.map || 'standard';
      const diffCur = document.querySelector('.diff-btn[data-diff].active')?.dataset.diff || 'normal';
      const fundCur = parseInt(document.querySelector('.fund-btn.active')?.dataset.fund || '5000', 10);
      const graceCur = parseFloat(document.querySelector('.grace-btn.active')?.dataset.grace || '1');
      const facCur = document.querySelector('.faction-btn.active')?.dataset.faction || 'player';
      const mutCur = [...document.querySelectorAll('.mut-btn.active[data-mut]')].map(b => b.dataset.mut);
      const query = buildSeedShareQuery({
        mode: modeCur, map: mapCur, diff: diffCur, fund: fundCur, grace: graceCur,
        seed: chosenSeed, mutators: mutCur, doctrine: selectedDoctrine, faction: facCur,
      });
      const baseHref = location.host === 'appassets.androidplatform.net' ? nativeDeepLinkBase() : `${location.origin}${location.pathname}`;
      const url = `${baseHref}${query}`;
      await copyToClipboard(url);
      if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
        await shareNative(isEn() ? `Future War Seed #${chosenSeed}` : `未来战争 对局种子 #${chosenSeed}`, url);
      }
      copySeedBtn.textContent = isEn() ? `✓ COPIED (#${chosenSeed})` : `✓ 已复制 (#${chosenSeed})`;
      app.sound?.play?.({ type: 'select' });
      setTimeout(() => { copySeedBtn.textContent = dict().copySeedBtn; }, 2200);
    };
  }
  const chaosSkirmishBtn = document.getElementById('chaosSkirmishBtn');
  if (chaosSkirmishBtn) {
    chaosSkirmishBtn.onclick = () => {
      const pick = arr => arr[Math.floor(Math.random() * arr.length)];
      const maps = ['standard', 'river', 'maze', 'plains', 'urban', 'arctic'];
      const modes = ['classic', 'apex', 'blitz'];
      const mutPool = ['crate_rain', 'hero_brawl', 'sudden_tech', 'super_frenzy', 'proto_war', 'storm_front', 'ace_mania', 'fast_build', 'lethal'];
      const rivals = ['iron', 'guerrilla', 'tech', 'air'];
      document.querySelector(`.mode-btn[data-mode="${pick(modes)}"]`)?.click();
      document.querySelector(`.map-btn[data-map="${pick(maps)}"]`)?.click();
      document.querySelector(`.rival-btn[data-rival="${pick(rivals)}"]`)?.click();
      const shuffled = mutPool.slice().sort(() => Math.random() - 0.5);
      const chosen = new Set(shuffled.slice(0, 2 + (Math.random() < 0.5 ? 1 : 0)));
      for (const b of document.querySelectorAll('.mut-btn[data-mut]')) {
        const on = chosen.has(b.dataset.mut);
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      if (seedInputEl) seedInputEl.value = String(100000 + Math.floor(Math.random() * 899999));
      updateRules();
      app.sound?.play?.({ type: 'select' });
      document.getElementById('startBtn')?.click();
    };
  }

  function hydrateFromPrefsAndUrl() {
    const savedPrefs = (!isDemo && !params.has('ff') && !isHeadless) ? loadLobbyPrefs() : {};
    if (savedPrefs.mode && document.querySelector(`.mode-btn[data-mode="${savedPrefs.mode}"]`)) {
      document.querySelector(`.mode-btn[data-mode="${savedPrefs.mode}"]`).click();
    }
    if (savedPrefs.diff && document.querySelector(`.diff-btn[data-diff="${savedPrefs.diff}"]`)) {
      document.querySelector(`.diff-btn[data-diff="${savedPrefs.diff}"]`).click();
    }
    if (savedPrefs.map && document.querySelector(`.map-btn[data-map="${savedPrefs.map}"]`)) {
      document.querySelector(`.map-btn[data-map="${savedPrefs.map}"]`).click();
    }
    if (savedPrefs.fund && document.querySelector(`.fund-btn[data-fund="${savedPrefs.fund}"]`)) {
      document.querySelector(`.fund-btn[data-fund="${savedPrefs.fund}"]`).click();
    }
    if (savedPrefs.grace && document.querySelector(`.grace-btn[data-grace="${savedPrefs.grace}"]`)) {
      document.querySelector(`.grace-btn[data-grace="${savedPrefs.grace}"]`).click();
    }
    if (savedPrefs.faction && document.querySelector(`.faction-btn[data-faction="${savedPrefs.faction}"]`)) {
      document.querySelector(`.faction-btn[data-faction="${savedPrefs.faction}"]`).click();
    }
    if (savedPrefs.mutators?.length) {
      for (const id of savedPrefs.mutators) {
        const b = document.querySelector(`.mut-btn[data-mut="${id}"]`);
        if (b) { b.classList.add('active'); b.setAttribute('aria-pressed', 'true'); }
      }
      updateRules();
    }
    const findBtnByData = (selector, key, val) => {
      if (!val) return null;
      for (const el of document.querySelectorAll(selector)) {
        if (el.dataset?.[key] === val) return el;
      }
      return null;
    };
    const defaultModeBoot = typeof window !== 'undefined' ? window.__DEFAULT_GAME_MODE__ : null;
    const modeParam = params.get('mode') || defaultModeBoot;
    const missionParam = params.get('mission');
    const missionBtn = findBtnByData('.mission-btn[data-mission]', 'mission', missionParam);
    const modeBtn = findBtnByData('.mode-btn[data-mode]', 'mode', modeParam);
    if (missionBtn) {
      document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
      missionBtn.click();
    } else if (modeBtn) {
      if (modeBtn.closest('#moreModes')) document.getElementById('moreModes')?.setAttribute('open', '');
      modeBtn.click();
    } else if (isDemo || params.has('ff')) {
      document.querySelector('[data-mode="classic"]')?.click();
    }
    const diff = params.get('diff');
    if (['easy', 'normal', 'hard'].includes(diff)) findBtnByData('[data-diff]', 'diff', diff)?.click();
    findBtnByData('.map-btn[data-map]', 'map', params.get('map'))?.click();
    findBtnByData('.fund-btn[data-fund]', 'fund', params.get('fund'))?.click();
    findBtnByData('.grace-btn[data-grace]', 'grace', params.get('grace'))?.click();
    const factionParam = params.get('faction');
    findBtnByData('.faction-btn[data-faction]', 'faction', factionParam)?.click();
    const doctrineParam = params.get('doctrine');
    if (doctrineParam && getDoctrine(doctrineParam)) {
      const spec = getDoctrine(doctrineParam);
      if (!factionParam && spec.faction) {
        findBtnByData('.faction-btn[data-faction]', 'faction', spec.faction)?.click();
      }
      selectedDoctrine = doctrineParam;
      if (spec.showcase) { showcaseKind = spec.showcase; manualShowcase = true; }
      const curFac = (lobby.seats.find(s => s.role === 'human') ?? lobby.seats[0])?.faction === 'enemy' ? 'enemy' : 'player';
      const activeMode = document.querySelector('.mode-btn.active')?.dataset.mode || 'classic';
      renderDoctrinePicker(curFac, !!GAME_MODES[activeMode]?.campaign || !!GAME_MODES[activeMode]?.rift);
    }
    const mutParam = parseMutatorsParam(params.get('mut'));
    if (mutParam.length) {
      for (const id of mutParam) {
        const b = document.querySelector(`.mut-btn[data-mut="${id}"]`);
        if (b) { b.classList.add('active'); b.setAttribute('aria-pressed', 'true'); }
      }
      updateRules();
    }
    const rivalParam = params.get('rival') || savedPrefs.rival;
    findBtnByData('.rival-btn[data-rival]', 'rival', rivalParam)?.click();
  }

  return {
    lobby,
    getSelectedDoctrine: () => selectedDoctrine,
    syncSoundButton,
    syncShowcaseUI,
    updateRules,
    hydrateFromPrefsAndUrl,
  };
}
