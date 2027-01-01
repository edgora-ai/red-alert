// Red Alert L4 HUD Settings Panel, Rift HUD & Command Dock DOM Bindings
// Acyclic sibling module for hudBindings.js. Returns a clean DOM disposer closure.

import { DIFFS, HERO_SKILLS } from '../config.js';
import { applyColorblindPalette } from '../data/sidePalette.js';
import { factionPowers } from '../sim/powers.js';
import { getQualityPreset, loadUserSettings, resolveQualityTier, saveUserSettings } from '../data/platformSettings.js';
import { createStorageAdapter } from '../platform/storage.js';
import { isEn } from '../i18n/i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import { buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml } from './hudTooltips.js';

export function initUiSettingsAndDockBindings(ui) {
  const { game, sound, renderer } = ui;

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
  mute.onchange = () => { sound.unlock?.(); sound.setSetting('muted', mute.checked); game.syncSoundButton?.(); };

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
        ui.world.messages.push({
          side: ui.world.localSide,
          text: isEn() ? 'No local match save found' : '暂无可读取的本地战局存档',
          ttl: 90,
        });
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
    if (ui.el.qualityDesc) {
      const q = renderer?.quality;
      if (q?.mobileOptimized) {
        const sh = isEn() ? (q.shadows ? `${q.shadowSize} half-rate shadow` : 'no shadows') : (q.shadows ? `${q.shadowSize} 隔帧阴影` : '关闭阴影');
        ui.el.qualityDesc.textContent = isEn()
          ? `Android Tile-GPU · ${q.dprCap}× DPR · ${sh} · Thermal 60 FPS`
          : `安卓高性能 · ${q.dprCap}× 分辨率 · ${sh} · 温控稳帧`;
      } else {
        ui.el.qualityDesc.textContent = isEn() ? (preset.descEn || preset.desc) : preset.desc;
      }
    }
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
  const riftHelpEl = document.getElementById('riftHelp');
  if (riftHelpEl) riftHelpEl.hidden = !ui.world.rift;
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
        'reopenOnboardBtn', 'keybindsBtn', 'colorblindChk', 'pauseBtn', 'homeBtn', 'extractWinBtn',
      ]) {
        clearNode(document.getElementById(id));
      }
    }
  };
  return ui._disposeDomBindings;
}
