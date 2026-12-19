// 启动与主循环：固定步长 tick + 每帧渲染；开始界面选难度、P 暂停、+/- 变速
// 健壮性：开始按钮最先接线；子系统/帧循环异常全部可见化，绝不静默冻结

import { TICK_RATE, GAME_MODES } from './config.js';
import { createMatch, matchMinutes } from './sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from './sim/campaign.js';
import { deserializeMatch, saveSnapshotToStorage, loadSnapshotFromStorage, clearSavedSnapshot } from './sim/snapshot.js';
import { loadCareer, CAREER_MEDALS } from './progression.js';
import { presetSeats } from './sim/roster.js';
import { setupLobby, describeSeats } from './render/lobby.js';
import { Renderer } from './render/renderer.js';
import { DramaHUD } from './render/drama.js';
import { OnboardingCoach } from './render/onboarding.js';
import { Minimap } from './render/minimap.js';
import { Input } from './render/input.js';
import { UI, describeMode } from './render/ui.js';
import { showDeployment } from './render/deployment.js';
import { waitTerrainAssets } from './render/terrain.js';
import { preloadModels } from './render/assetLoader.js';
import { getQualityPreset, resolveQualityTier, loadUserSettings, saveUserSettings, toggleFullscreen } from './platform.js';
import { applyDomLanguage, dict, getLang, isEn, locModeName, locText, refreshHelpManual, setLang } from './i18n.js';
import { DEFAULT_KEYBINDS, KEYBIND_META, KEYBIND_PRESETS, isValidBindKey, loadKeybinds, rebindAction, saveKeybinds } from './keybinds.js';
import { Sound } from './audio.js';

const params = new URLSearchParams(location.search);
const isDemo = params.has('demo');
const isHeadless = params.has('ff') || params.has('lowfx');

const canvas = document.getElementById('game');
// 地图种子：?seed=N 可复现同一张图（默认每局时间种子随机）
const seedParam = parseInt(params.get('seed') || '0', 10);

let world = null, match = null;

// 相机（3D 轨道相机：目标点 + 距离 + 方位角）——开局时对准玩家基地
const camera = { x: 48, y: 48, dist: 24, yaw: 0.45 };

const game = {
  world: null, selection: new Set(), markers: [], selectBox: null, mouseTile: null,
  started: false, paused: false,
  SPEEDS: [0.5, 1, 2, 4], speedIdx: 1,
  diff: params.get('diff') || 'normal',
  userCam: false, // 用户手动操作过相机（演示模式据此停止自动跟随）
  userPlay: false, // 用户亲自下过命令（演示模式据此停止接管玩家侧）
  alertTtl: 0, vignette: 0,
};

// 开始界面最先接线：即使后续子系统初始化失败，入口也永远可点
function showFatal(msg) {
  const tip = document.getElementById('fatalTip');
  if (!tip) return;
  // WebGL 缺失是环境问题（无头/禁用 GPU），非脚本 bug：文案区分，避免用户误会游戏坏了
  if (/webgl/i.test(msg)) {
    tip.textContent = '⚠ 当前环境无 GPU 加速：3D 画面不可用，逻辑对局照常运行（换有 GPU 的浏览器即恢复）';
  } else {
    tip.textContent = `⚠ 脚本异常：${msg}（已拦截，游戏继续运行）`;
  }
  tip.style.display = 'block';
}
let renderer = null, input = null, ui = null, sound = null, minimap = null, drama = null, onboarding = null;
let lastAutoSaveTick = 0;

try {
  sound = new Sound();
  const prefs = loadUserSettings();
  const langParam = params.get('lang');
  const initLang = (langParam === 'en' || langParam === 'zh') ? langParam : (prefs.lang || 'zh');
  setLang(initLang);
  sound.setLang(initLang);
  sound.voiceEnabled = prefs.voice !== false;
  game.edgeScroll = prefs.edgeScroll !== false;
  game.camSpeed = prefs.camSpeed ?? 1.0;
  game.keybinds = loadKeybinds();
} catch (e) { showFatal(e.message); console.error(e); }

function quickSaveMatch(silent = false) {
  if (!match || !world || world.winner || world.observing) return false;
  const snap = saveSnapshotToStorage(match, camera);
  if (!snap) return false;
  if (!silent) {
    world.messages.push({ side: 'player', text: `💾 战局已保存（${snap.meta.label} · ${snap.meta.clock}，按 F9 随时快存）`, ttl: 160 });
    sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
  }
  return true;
}

function quickLoadMatch() {
  const raw = loadSnapshotFromStorage();
  if (!raw) return false;
  const restored = deserializeMatch(raw);
  if (!restored) return false;
  startGame(restored);
  world.messages.push({ side: 'player', text: `📂 已读取战局存档（${restored.meta.label} · ${restored.meta.clock}）`, ttl: 160 });
  sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
  return true;
}

game.onQuickSave = () => quickSaveMatch(false);
game.onQuickLoad = () => quickLoadMatch();
game.onReopenOnboarding = () => onboarding?.start();

function frameRift() {
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.dist = Math.max(15.5, Math.min(34, 15 / aspect));
  camera.yaw = aspect < .9 ? -.52 : .39;
}

// 开局（支持全新开局或从本地存档快照恢复）：构建/接管世界并换绑全部子系统
function startGame(restored = null) {
  const diffSel = document.querySelector('.diff-btn[data-diff].active')?.dataset.diff || 'normal';
  const modeKey = restored?.meta?.modeKey || document.querySelector('.mode-btn.active')?.dataset.mode || 'classic';
  const mode = GAME_MODES[modeKey] ?? GAME_MODES.classic;
  const missionKey = restored?.meta?.missionId || document.querySelector('.mission-btn.active')?.dataset.mission || 'bridge_hold';
  const mission = mode.campaign ? (CAMPAIGN_MISSIONS[missionKey] ?? CAMPAIGN_MISSIONS.bridge_hold) : null;
  const mapKey = mission ? mission.map : (document.querySelector('.map-btn.active')?.dataset.map || 'standard');
  const fund = mission ? mission.fund : parseInt(document.querySelector('.fund-btn.active')?.dataset.fund || '5000', 10);
  const graceMul = mission ? 0.6 : parseFloat(document.querySelector('.grace-btn.active')?.dataset.grace || '1');
  const seed = seedParam > 0 ? seedParam : (mission ? mission.seed : (Date.now() % 900000) + 10000);
  const seats = mission ? presetSeats(2, false, mission.difficulty, false) : lobby.seats;

  match = restored?.match ?? createMatch({ seed, map: mapKey, mode, fund, graceMul, seats, limit: mission ? 0 : lobby.limit, mission: mission?.id });
  world = match.world;
  lastAutoSaveTick = world.tickCount;
  const { commanders } = match;
  const ai = commanders[0];
  closeDeployment?.();
  closeDeployment = null;
  game.world = world;
  Object.assign(game, { paused: false, blinkTarget: false, novaTarget: false, superTargeting: false, powerTarget: null, mouseTile: null, selectBox: null,
    alertTtl: 0, vignette: 0, userCam: false, userPlay: false, speedIdx: 1 });
  game.diff = diffSel;
  game.selection.clear();
  game.markers.length = 0;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard') || world.buildingsOf('player')[0];
  document.body.classList.toggle('observing', world.observing);
  if (restored?.camera) {
    Object.assign(camera, restored.camera);
  } else if (world.rift) {
    const hero = world.rift.pilots.player.unit, site = world.rift.sites[0];
    if (!world.observing && hero) game.selection.add(hero.id);
    camera.x = world.observing || !hero ? site.x : (hero.x + site.x) / 2;
    camera.y = world.observing || !hero ? site.y : (hero.y + site.y) / 2;
    frameRift();
  } else if (yard) {
    camera.x = yard.x + (yard.x < 48 ? 4 : -4); camera.y = yard.y + (yard.y < 48 ? 3 : -3);
    camera.dist = world.observing ? 34 : 21; camera.yaw = 0.45;
  }

  try {
    if (renderer) renderer.setWorld(world); // 复用渲染器：重建地形层+清空实体网格
    else renderer = new Renderer(canvas, world, camera, game);
    const todParam = params.get('tod') || mission?.tod;
    if (todParam) renderer.setTimeOfDay(todParam);
    const weatherParam = params.get('weather') || mission?.weather;
    if (weatherParam) renderer.setWeather(weatherParam);
  } catch (e) { showFatal(e.message); console.error(e); }

  try {
    if (minimap) minimap.setWorld(world);
    else minimap = new Minimap(document.getElementById('minimap'), world, camera, game);
    input?.destroy(); // 旧监听不拆会跨局泄漏（幽灵命令作用于旧世界）
    ui?.destroy();
    input = new Input(game, canvas, world, camera, sound, renderer);
    ui = new UI(game, world, sound, renderer, input);
    if (!drama) drama = new DramaHUD(renderer);
    else { drama.setRenderer(renderer); drama.reset(); }
    onboarding?.hide();
    onboarding = new OnboardingCoach(game, world, {
      force: params.has('onboard'),
      enabled: (!isHeadless && !isDemo && !restored) || params.has('onboard'),
    });
    ui.bindSuper(() => input.startSuperTarget());
    minimap.bindCmd((x, y, queued) => {
      game.userPlay = true;
      input.rightCommand(x, y, queued);
    });
  } catch (e) {
    showFatal(e.message);
    console.error(e);
  }
  if (input) input.world = world;
  if (ui) ui.world = world;
  if (sound?.musicPaused) { sound.musicPaused = false; sound.applyVolumes(); }
  window.__dbg = { world, game, camera, renderer, input, sound, ui, drama, onboarding, ai, commanders, match };
  if (ui) {
    ui.el.diffBadge.textContent = mission
      ? `${locText(mission.act)} · ${locText(mission.name)}`
      : `${describeSeats(world.seats)} · ${locModeName(modeKey, mode.name)}`;
  }
  if (mission) {
    if (restored && world.campaignState) {
      const cs = world.campaignState;
      drama?.setObjective(cs.act, cs.name, cs.stage, cs.total, cs.objective, cs.bonus?.text, cs.bonus?.done);
    } else {
      drama?.consumeEvents(world.events, world);
    }
  }
  startEl.classList.add('hidden');
  // 关键：释放开始/选单按钮焦点——否则游戏中按空格（跳警报）会再次触发按钮点击重开整局
  document.activeElement?.blur?.();
  startBtn.blur?.();
  game.started = true;
  game.paused = false;
  if (world.observing) return;
  if (world.mode?.campaign && world.campaignState) {
    world.messages.push({
      side: 'player',
      text: isEn()
        ? `🎯 ${locText(world.campaignState.act)} · ${locText(world.campaignState.name)} — ${locText(world.campaignState.objective)}`
        : `🎯 ${world.campaignState.act}《${world.campaignState.name}》· ${world.campaignState.objective}`,
      ttl: 460,
    });
  } else if (world.mode?.apex) {
    const flagships = world.unitsOf('player').filter(u => ['titan', 'apoc', 'carrier', 'kirov', 'prism', 'gunship'].includes(u.type));
    if (flagships.length) game.selection = new Set([flagships[0].id]);
    world.messages.push({
      side: 'player',
      text: isEn()
        ? '⚔ APEX MECHS! Flagships dropped — press [W] for Hero Ultimates; Superweapons unlock in 45s!'
        : '⚔ 机甲决战！旗舰编队已轨道空降：按 W 释放泰坦/天启/航母大招，45s 后天基离子炮 / 战术核弹解禁！',
      ttl: 460,
    });
  } else {
    world.messages.push({
      side: 'player',
      text: world.rift
        ? (isEn() ? 'Press [U] to Rally to Rift · Hold solo for +1 pt/s, first to 75 wins!' : '按 U 集结进圈 · 独占每秒得 1 分，先到 75 分获胜')
        : (isEn() ? 'Commander: Build a Power Plant, Barracks & Harvesters to expand! (B/N/C/K switch tabs)' : '指挥官：建造发电厂，再建兵营与矿车，扩张采矿线！（B/N/C/K 切换建造页）'),
      ttl: 420,
    });
  }
  // 开局编组：初始坦克编 1 队、步兵编 2 队（双击数字键跳视角）
  try {
    const tanks = world.unitsOf('player').filter(u => u.type === 'cheetah' || u.type === 'tyrant').map(u => u.id);
    const infs = world.unitsOf('player').filter(u => u.type === 'rifle' || u.type === 'rocket').map(u => u.id);
    if (input) {
      input.groups = {};
      if (tanks.length) input.groups['1'] = tanks;
      if (infs.length) input.groups['2'] = infs;
    }
  } catch { /* 编组失败不挡开局 */ }
  if (isDemo) {
    import('./demo.js').then(m => m.startDemo({ world, game, camera, ai })).catch(e => showFatal(e.message));
  }
}
// P1-6 再来一局保留配置：复用上次选单直接开新局（难度/地图/玩法/资源原样，不刷新页面）
window.__restartGame = () => {
  try {
    startGame();
  } catch (e) { showFatal(e.message); console.error(e); }
};

// 开始界面：选难度 → 开战（同时解锁 WebAudio）
const startEl = document.getElementById('start');
const startBtn = document.getElementById('startBtn');
const lobby = setupLobby(updateRules);
const manual = document.getElementById('helpPanel');
const soundBtn = document.getElementById('soundBtn');
let closeDeployment = null;
function syncSoundButton() {
  soundBtn.setAttribute('aria-pressed', String(!!sound?.settings.muted));
  soundBtn.title = sound?.settings.muted ? '开启声音' : '静音';
}
syncSoundButton();
soundBtn.onclick = () => {
  sound.unlock();
  sound.setSetting('muted', !sound.settings.muted);
  syncSoundButton();
};
document.getElementById('manualBtn').onclick = () => manual.classList.remove('hidden');
document.getElementById('closeHelp').onclick = () => manual.classList.add('hidden');
const lobbyFsBtn = document.getElementById('lobbyFsBtn');
const fsBtn = document.getElementById('fsBtn');
if (lobbyFsBtn) lobbyFsBtn.onclick = () => toggleFullscreen();
if (fsBtn) fsBtn.onclick = () => toggleFullscreen();
document.getElementById('backBtn').onclick = () => location.assign(location.pathname);
document.getElementById('leaveBtn').onclick = () => location.assign(location.pathname);
const nextMissionBtn = document.getElementById('nextMissionBtn');
if (nextMissionBtn) {
  nextMissionBtn.onclick = () => {
    const curId = world?.campaignState?.missionId;
    const idx = CAMPAIGN_ORDER.indexOf(curId);
    const nextId = idx >= 0 ? CAMPAIGN_ORDER[idx + 1] : null;
    if (!nextId) return;
    document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
    document.querySelector(`.mission-btn[data-mission="${nextId}"]`)?.click();
    startGame();
  };
}
window.addEventListener('keydown', e => {
  if (game.started || document.getElementById('rosterDialog').open) return;
  if (e.key === 'Escape') manual.classList.add('hidden');
  if (e.key === 'F1') { e.preventDefault(); manual.classList.toggle('hidden'); }
});
let showcaseKind = 'falcon';
let manualShowcase = false;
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
  closeDeployment?.setShowcase?.(showcaseKind, faction);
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
  document.getElementById('riftHelp').hidden = !mode.rift;
  const campPicker = document.getElementById('campaignPicker');
  if (campPicker) campPicker.hidden = !mode.campaign;
  const activeMission = mode.campaign ? CAMPAIGN_MISSIONS[document.querySelector('.mission-btn.active')?.dataset.mission || 'bridge_hold'] : null;
  if (activeMission) {
    for (const mBtn of document.querySelectorAll('.map-btn')) {
      const on = mBtn.dataset.map === activeMission.map;
      mBtn.classList.toggle('active', on);
      mBtn.setAttribute('aria-pressed', String(on));
    }
  }
  const computers = lobby.seats.filter(seat => seat.role === 'ai');
  const mixed = computers.some(seat => seat.difficulty !== computers[0].difficulty);
  const difficulty = computers[0].difficulty;
  const humanSeat = lobby.seats.find(seat => seat.role === 'human') ?? lobby.seats[0];
  const faction = humanSeat?.faction === 'enemy' ? 'enemy' : 'player';
  startEl.classList.toggle('faction-enemy', faction === 'enemy');
  for (const button of document.querySelectorAll('.faction-btn[data-faction]')) {
    const active = button.dataset.faction === faction;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  if (!manualShowcase) {
    const missionCraft = { bridge_hold: 'prism', obsidian_core: 'titan', orbital_endgame: 'carrier' };
    showcaseKind = activeMission ? (missionCraft[activeMission.id] || 'titan')
      : mode.apex ? (faction === 'enemy' ? 'apoc' : 'titan') : 'falcon';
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
  document.getElementById('modeDesc').textContent = getLang() === 'en'
    ? (activeMission ? `${d.missions[activeMission.id][0]} · ${d.missions[activeMission.id][1]} — ${d.missions[activeMission.id][3]}` : (d.modeDescs[modeKeyCur] || mode.desc))
    : activeMission ? `${activeMission.act}《${activeMission.name}》· ${activeMission.desc}`
    : mixed ? `${mode.desc} · 已分席设置难度，点击下方难度可统一设置`
    : describeMode(mode, difficulty, Number(pace.dataset.grace));
  document.getElementById('rulesValue').textContent = activeMission
    ? `$${activeMission.fund.toLocaleString()} / ${getLang() === 'en' ? 'Campaign' : '战役剧本'}`
    : `${money} / ${getLang() === 'en' ? pace.textContent : `首波${pace.textContent}`}${minutes ? ` / ${minutes}${getLang() === 'en' ? 'm' : ' 分钟'}` : ''}`;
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
    };
  }
}
const modeParam = params.get('mode');
const missionParam = params.get('mission');
if (missionParam && document.querySelector(`.mission-btn[data-mission="${missionParam}"]`)) {
  document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
  document.querySelector(`.mission-btn[data-mission="${missionParam}"]`)?.click();
} else if (modeParam && document.querySelector(`.mode-btn[data-mode="${modeParam}"]`)) {
  document.querySelector(`.mode-btn[data-mode="${modeParam}"]`).click();
} else if (isDemo || params.has('ff')) {
  document.querySelector('[data-mode="classic"]').click();
}
const diff = params.get('diff');
if (['easy', 'normal', 'hard'].includes(diff)) document.querySelector(`[data-diff="${diff}"]`).click();
const mapParam = params.get('map');
if (mapParam && document.querySelector(`.map-btn[data-map="${mapParam}"]`)) {
  document.querySelector(`.map-btn[data-map="${mapParam}"]`).click();
}
const career = loadCareer();
const careerBadge = document.getElementById('careerBadge');
const careerDialog = document.getElementById('careerDialog');
function renderCareerDialog() {
  const c = loadCareer();
  const d = dict();
  const winRate = c.matches > 0 ? Math.round((c.wins / c.matches) * 100) : 0;
  const sumEl = document.getElementById('careerSummary');
  if (sumEl) {
    sumEl.innerHTML = [
      [d.careerStats[0], c.matches],
      [d.careerStats[1], c.wins],
      [d.careerStats[2], `${winRate}%`],
      [d.careerStats[3], `×${c.bestCombo || 0}`],
    ].map(([k, v]) => `<div class="ck-card"><span>${k}</span><strong>${v}</strong></div>`).join('');
  }
  const actsEl = document.getElementById('careerCampaigns');
  if (actsEl) {
    actsEl.innerHTML = CAMPAIGN_ORDER.map(id => {
      const m = CAMPAIGN_MISSIONS[id];
      const locM = d.missions[id];
      const g = c.missionRanks[id];
      return `<div class="ca-card${g ? ' cleared' : ''}"><div><b>${locM ? `${locM[0]} · ${locM[1]}` : `${m.act} · ${m.name}`}</b><small>${g ? d.careerCleared : d.careerPending}</small></div><span class="ca-grade">${g || '—'}</span></div>`;
    }).join('');
  }
  const gridEl = document.getElementById('careerMedalsGrid');
  if (gridEl) {
    gridEl.innerHTML = CAREER_MEDALS.map(m => {
      const on = c.medals.includes(m.id);
      const loc = d.medals[m.id];
      return `<div class="cm-card${on ? ' unlocked' : ''}"><div class="cm-icon">${on ? m.icon : '🔒'}</div><div class="cm-body"><b>${loc ? loc[0] : m.name}</b><small>${loc ? loc[1] : m.desc}</small></div></div>`;
    }).join('');
  }
}
function syncCareerBadge() {
  const c = loadCareer();
  if (careerBadge) careerBadge.textContent = dict().careerLabel(c.medals.length, CAREER_MEDALS.length, c.wins);
}
if (careerBadge) {
  syncCareerBadge();
  careerBadge.onclick = () => { renderCareerDialog(); careerDialog?.showModal?.(); };
}
function switchLanguage(nextLang = null, audition = false) {
  const lang = nextLang || (getLang() === 'zh' ? 'en' : 'zh');
  applyDomLanguage(lang);
  refreshHelpManual(lang, game.keybinds);
  saveUserSettings({ lang });
  sound?.setLang?.(lang);
  syncCareerBadge();
  if (careerDialog?.open) renderCareerDialog();
  if (keybindDialog?.open) renderKeybindGrid();
  updateRules();
  ui?.refreshLanguage?.();
  if (onboarding?.active) onboarding.renderStep();
  const preloadText = document.getElementById('preloadText');
  if (preloadText && document.getElementById('preloadStatus')?.classList.contains('ready')) {
    preloadText.textContent = dict().preloadReady;
  }
  const preloadQuality = document.getElementById('preloadQuality');
  if (preloadQuality) preloadQuality.textContent = dict().qualityBtns[resolveQualityTier()] || getQualityPreset(resolveQualityTier()).label;
  if (audition && sound) {
    sound.unlock();
    sound.playVoice('tank_sel', { urgent: true });
  }
}

// PR #18 自定义快捷键弹窗控制器（支持点击改键、冲突自动对调、标准/经典预设与重置）
const keybindDialog = document.getElementById('keybindDialog');
const keybindGrid = document.getElementById('keybindGrid');
let listeningAction = null;
function applyKeybinds(next) {
  game.keybinds = saveKeybinds(next);
  ui?.syncKeybindLabels?.();
  refreshHelpManual(getLang(), game.keybinds);
  renderKeybindGrid();
}
function renderKeybindGrid() {
  if (!keybindGrid) return;
  const en = isEn();
  const binds = game.keybinds || DEFAULT_KEYBINDS;
  const pressLabel = dict().keybindPress;
  keybindGrid.innerHTML = KEYBIND_META.map(m => {
    const active = listeningAction === m.id;
    const label = active ? pressLabel : (binds[m.id] || '').toUpperCase();
    return `<div class="kb-row"><span>${en ? m.en : m.zh}</span><button type="button" class="kb-btn${active ? ' listening' : ''}" data-action="${m.id}">${label}</button></div>`;
  }).join('');
  for (const btn of keybindGrid.querySelectorAll('.kb-btn[data-action]')) {
    btn.onclick = () => {
      listeningAction = listeningAction === btn.dataset.action ? null : btn.dataset.action;
      renderKeybindGrid();
    };
  }
}
window.addEventListener('keydown', e => {
  if (!listeningAction || !keybindDialog?.open) return;
  if (e.key === 'Escape') { listeningAction = null; renderKeybindGrid(); e.preventDefault(); return; }
  if (isValidBindKey(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    const act = listeningAction;
    listeningAction = null;
    applyKeybinds(rebindAction(game.keybinds, act, e.key));
    sound?.play?.({ type: 'select' });
  }
}, true);
document.getElementById('closeKeybinds')?.addEventListener('click', () => { listeningAction = null; keybindDialog?.close?.(); });
document.getElementById('presetStdBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(KEYBIND_PRESETS.standard); sound?.play?.({ type: 'select' }); });
document.getElementById('presetClassicBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(KEYBIND_PRESETS.classic); sound?.play?.({ type: 'select' }); });
document.getElementById('resetKeybindsBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(DEFAULT_KEYBINDS); sound?.play?.({ type: 'select' }); });
game.onOpenKeybinds = () => {
  listeningAction = null;
  renderKeybindGrid();
  keybindDialog?.showModal?.();
};

game.onToggleLang = (audition = true) => switchLanguage(null, audition);
const langBtn = document.getElementById('langBtn');
if (langBtn) langBtn.onclick = () => switchLanguage(null, true);
applyDomLanguage(getLang());
refreshHelpManual(getLang(), game.keybinds);
document.getElementById('closeCareer')?.addEventListener('click', () => careerDialog?.close?.());
for (const btn of document.querySelectorAll('.mission-btn[data-mission]')) {
  const grade = career.missionRanks[btn.dataset.mission];
  if (grade) {
    const tag = document.createElement('em');
    tag.className = 'mission-rank';
    tag.textContent = `★ ${grade}`;
    btn.appendChild(tag);
  }
}
// 大厅检测未完成的本地存档：有则展示「继续上次战局」快捷入口
const savedSnap = loadSnapshotFromStorage();
const resumeBtn = document.getElementById('resumeBtn');
if (resumeBtn && savedSnap) {
  resumeBtn.hidden = false;
  const metaEl = document.getElementById('resumeMeta');
  if (metaEl) metaEl.textContent = `${savedSnap.meta?.label || '未完成战局'} · ${savedSnap.meta?.clock || '00:00'}`;
  resumeBtn.onclick = e => {
    try {
      if (e.isTrusted) sound?.unlock();
      if (!quickLoadMatch()) startGame();
    } catch (err) { showFatal(err.message); console.error(err); }
  };
}
updateRules();
startBtn.onclick = e => {
  try {
    if (e.isTrusted) sound?.unlock();
    startGame();
  } catch (e) { showFatal(e.message); console.error(e); }
};
if (isHeadless || isDemo) startBtn.click();
else {
  try {
    closeDeployment = showDeployment();
    const humanSeat = lobby.seats.find(seat => seat.role === 'human') ?? lobby.seats[0];
    syncShowcaseUI(humanSeat?.faction === 'enemy' ? 'enemy' : 'player');
  }
  catch (e) { console.warn('机库预览不可用', e); }

  // M6 首屏 PBR 纹理与资产预加载进度遥测（不阻塞选单交互，进战即热切换）
  const preloadStatus = document.getElementById('preloadStatus');
  const preloadText = document.getElementById('preloadText');
  const preloadFill = document.getElementById('preloadFill');
  const preloadQuality = document.getElementById('preloadQuality');
  const qTier = resolveQualityTier();
  if (preloadQuality) preloadQuality.textContent = dict().qualityBtns[qTier] || getQualityPreset(qTier).label;
  const setPreload = (done, total, ready = false) => {
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
    if (preloadFill) preloadFill.style.width = `${pct}%`;
    if (preloadText) preloadText.textContent = ready ? dict().preloadReady : dict().preloadLoading(done, total);
    preloadStatus?.classList.toggle('ready', ready);
  };
  Promise.all([
    waitTerrainAssets((done, total) => setPreload(done, total, done >= total)),
    preloadModels(),
  ]).then(() => setPreload(1, 1, true)).catch(() => setPreload(1, 1, true));

  // M6 PWA Service Worker 注册（静态资产缓存优先 + 代码网络优先，离线无缝运行）
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}
window.addEventListener('resize', () => {
  if (world?.rift && !game.userCam) frameRift();
  renderer?.resize();
});
boot();

function boot() {
  // 演示/自测模式在 startGame() 内挂接（世界按所选地图构建后启动）
  let last = performance.now();
  let acc = 0;
  let lastFrame = last;
  let autoPaused = false;

  let frameId;
  function frame(now) {
    frameId = requestAnimationFrame(frame);
    lastFrame = performance.now();
    try {
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.25) dt = 0.25; // 切后台回来不暴冲

      if (game.started && !game.paused) {
        acc += dt * game.SPEEDS[game.speedIdx];
        const step = 1 / TICK_RATE;
        let n = 0;
        while (acc >= step && n++ < 12) { match.tick(); acc -= step; }
        if (acc > step * 12) acc = 0;
      }

      input?.updateCamera(dt);

      // 清理已阵亡的选中实体
      for (const id of game.selection) {
        if (world.observing || world.entities.get(id)?.side !== 'player') game.selection.delete(id);
      }

      renderer?.render();
      minimap?.update(renderer);
      ui?.update();
      onboarding?.update();

      // 局内自动存盘（每 45 秒静默保存一次；分出胜负后自动清空旧存档避免误续局）
      if (world && !isHeadless && !isDemo && !world.observing) {
        if (world.winner) {
          if (lastAutoSaveTick >= 0) { clearSavedSnapshot(); lastAutoSaveTick = -1; }
        } else if (world.tickCount - lastAutoSaveTick >= 45 * TICK_RATE) {
          lastAutoSaveTick = world.tickCount;
          quickSaveMatch(true);
        }
      }

      // 音频与战场戏剧播报：消费事件（空间化）+ 场景声景/烈度/配乐驱动
      if (sound && world) {
        if (world.winner) sound.musicPaused = true; // 胜负已分：战斗配乐淡出，把舞台留给胜负 jingle
        drama?.consumeEvents(world.events, world);
        drama?.update(dt);
        if (renderer?.scenic?.pendingThunder) {
          world.events.push({ type: 'thunder', ...renderer.scenic.pendingThunder });
          renderer.scenic.pendingThunder = null;
        }
        const hasBossFoe = [...world.entities.values()].some(e =>
          !e.dead && e.kind === 'unit' && world.hostile('player', e.side) && ['kirov', 'apoc', 'carrier', 'titan'].includes(e.type));
        const riftClimax = !!(world.rift && Math.max(...Object.values(world.rift.score || { a: 0 })) >= world.rift.goal * 0.6);
        const musicTheme = (world.mode?.apex || world.campaignState?.missionId === 'orbital_endgame' || world.strikeAlarm || hasBossFoe || riftClimax)
          ? 'boss'
          : (world.sides.player.faction === 'enemy' ? 'soviet' : 'allied');
        sound.drain(world.events, camera);
        sound.update(dt, {
          mapType: world.mapType,
          tod: renderer?.scenic?.tod || 'day',
          weather: renderer?.scenic?.weather || 'clear',
          cam: camera,
          waterfalls: renderer?.scenic?.waterfalls,
          musicTheme,
        });
        for (const e of world.events) {
          if (e.type === 'streak') {
            ui?.showStreak(e.label, e.sub, e.tier);
          }
          if (e.type === 'underAttack') {
            game.alertTtl = 2.2;
            game.vignette = Math.min(1, game.vignette + 0.55);
          }
          if (e.type === 'superHit') {
            // 轨道打击落地：全屏白闪冲击（0.4s CSS 淡出）。
            // 恢复用 setTimeout 而非嵌套 rAF——rAF 被节流时（遮挡/后台）闪光会卡在峰值
            const flashEl = document.getElementById('superFlash');
            if (flashEl) {
              flashEl.style.transition = 'none';
              flashEl.style.opacity = 0.85;
              setTimeout(() => { flashEl.style.transition = ''; flashEl.style.opacity = 0; }, 60);
            }
          }
        }
        world.events.length = 0;
      }

      // 受击红晕 + 警报横幅衰减
      if (game.alertTtl > 0) game.alertTtl -= dt;
      if (game.vignette > 0) game.vignette = Math.max(0, game.vignette - dt * 1.6);
      const vigEl = document.getElementById('vignette');
      if (vigEl) vigEl.style.opacity = game.vignette.toFixed(2);

      // 全屏氛围：敌方超武充能红脉冲（伴随警报声浪）/ 低电力琥珀呼吸
      const alarmEl = document.getElementById('alarmGlow');
      if (alarmEl) {
        const on = !!world && !!world.strikeAlarm && game.started && !world.winner;
        alarmEl.style.opacity = on ? (0.38 + 0.24 * Math.sin(now / 85)).toFixed(2) : 0;
      }
      const powerGlowEl = document.getElementById('lowPowerGlow');
      if (powerGlowEl) {
        const low = !!world && !world.observing && !!world.power.player.low && game.started && !world.winner;
        powerGlowEl.style.opacity = low ? (0.3 + 0.18 * Math.sin(now / 240)).toFixed(2) : 0;
      }
    } catch (e) {
      // 帧循环永不静默冻结：拦截异常、可见提示、下一帧继续
      showFatal(e.message);
      console.error(e);
    }
  }

  frameId = requestAnimationFrame(frame);

  // rAF 饥饿兜底：窗口被其他窗口完全遮挡（visibilityState 仍为 visible）时，
  // Chromium 停发 requestAnimationFrame，游戏会整体假死（点按钮扣钱但一切无响应）。
  // 此时用定时器接力驱动同一帧函数，保证遮挡状态下也持续运行。
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (performance.now() - lastFrame < 400) return;
    // 接力时替换尚未执行的请求，防止窗口恢复后出现多条并发渲染循环。
    cancelAnimationFrame(frameId);
    frame(performance.now());
  }, 80);

  // 切到后台标签自动暂停（避免回来时基地被 AI 偷家），回来自动恢复
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (game.started && !game.paused) { game.paused = true; autoPaused = true; }
    } else if (autoPaused) {
      game.paused = false;
      autoPaused = false;
    }
  });
}

// 调试句柄（自动化测试/排查用）
if (!game.started) window.__dbg = { world, game, camera, renderer, input, sound, ui, ai: null, commanders: [], match };
