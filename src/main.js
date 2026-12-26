// 启动与主循环：固定步长 tick + 每帧渲染；开始界面选难度、P 暂停、+/- 变速
// 健壮性：开始按钮最先接线；子系统/帧循环异常全部可见化，绝不静默冻结

import { TICK_RATE, GAME_MODES } from './config.js';
import { createMatch, matchMinutes } from './sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from './sim/campaign.js';
import { archiveMissionOutcome, summarizeCampaignDossier } from './sim/campaignCarry.js';
import {
  deserializeMatch, saveSnapshotToStorage, loadSnapshotFromStorage, clearSavedSnapshot,
  saveSnapshotToSlot, loadSnapshotFromSlot, deleteSnapshotSlot, listSnapshotSlots,
} from './sim/snapshot.js';
import {
  attachReplayRecorder, createReplayPlayer, encodeReplayCode, decodeReplayCode,
  loadReplayLibrary, saveReplayToLibrary, deleteReplayFromLibrary, extractReplayHighlights,
  findAdjacentReplayHighlight,
} from './sim/replay.js';
import { createLockstepController } from './sim/lockstep.js';
import { getDailyChallenge } from './sim/daily.js';
import { TALENT_BRANCHES, COMMANDER_TALENTS, talentUpgradeCost, totalSpentMerit, totalTalentPoints } from './sim/talents.js';
import { factionDoctrines, getDoctrine, defaultDoctrineForFaction } from './sim/doctrines.js';
import { parseMutatorsParam, formatMutatorIcons, formatMutatorLabels, buildSeedShareQuery } from './sim/mutators.js';
import {
  loadCareer, CAREER_MEDALS, upgradeTalent, resetTalents,
  loadCampaignProfile, saveCampaignProfile, resetCampaignProfile,
  exportCommanderProfile, importCommanderProfile,
} from './progression.js';
import { presetSeats } from './sim/roster.js';
import { visibleToPlayer, hasFullVision } from './sim/visibility.js';
import { escapeHtml } from './render/html.js';
import { setupLobby, describeSeats } from './render/lobby.js';
import { setupLanLobby, updateLanHudBadge } from './render/lanLobby.js';
import { Renderer } from './render/renderer.js';
import { DramaHUD, portraitSvg } from './render/drama.js';
import { OnboardingCoach } from './render/onboarding.js';
import { Minimap } from './render/minimap.js';
import { Input } from './render/input.js';
import { UI, describeMode, buildItemTooltipHtml, computeTooltipPosition } from './render/ui.js';
import { buildTechTreeHtml } from './render/techTree.js';
import { exportBattlePosterPng, computeTurningPointRewindTick } from './render/scoreboard.js';
import { showDeployment } from './render/deployment.js';
import { waitTerrainAssets } from './render/terrain.js';
import { preloadModels } from './render/assetLoader.js';
import { getQualityPreset, resolveQualityTier, loadUserSettings, saveUserSettings, toggleFullscreen } from './platform.js';
import { applyDomLanguage, dict, getLang, isEn, locMapName, locModeName, locText, refreshHelpManual, setLang } from './i18n.js';
import { DEFAULT_KEYBINDS, KEYBIND_META, KEYBIND_PRESETS, PRO_CHORD_SHORTCUTS, isValidBindKey, loadKeybinds, rebindAction, saveKeybinds } from './keybinds.js';
import { loadLobbyPrefs, saveLobbyPrefs } from './lobbyPrefs.js';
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
  const en = isEn();
  // WebGL 缺失是环境问题（无头/禁用 GPU），非脚本 bug：文案区分，避免用户误会游戏坏了
  if (/webgl/i.test(msg)) {
    tip.textContent = en
      ? '⚠ GPU acceleration unavailable: 3D renderer disabled while simulation continues (switch to a WebGL-enabled browser).'
      : '⚠ 当前环境无 GPU 加速：3D 画面不可用，逻辑对局照常运行（换有 GPU 的浏览器即恢复）';
  } else {
    tip.textContent = en
      ? `⚠ Runtime error intercepted: ${msg}`
      : `⚠ 脚本异常：${msg}（已拦截，游戏继续运行）`;
  }
  tip.style.display = 'block';
}
let renderer = null, input = null, ui = null, sound = null, minimap = null, drama = null, onboarding = null;
let lastAutoSaveTick = 0;
let replayRecorder = null, lastFinishedReplay = null, replayPlayer = null;
let lockstep = null, lanRoomCode = null, lanLobby = null;
let activeDailyChallenge = null;
const REPLAY_SPEEDS = [0.5, 1, 2, 4, 8];
let replaySpeedIdx = 1;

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

function quickSaveMatch(silent = false, slotId = 'quick') {
  if (!match || !world || world.winner || world.observing || world.replaying) return false;
  if (lockstep) {
    if (!silent) world.messages.push({ side: world.localSide, text: isEn() ? 'LAN match auto-saves replay on finish' : '局域网联机暂不支持本地快存，完局自动归档录像', ttl: 140 });
    return false;
  }
  const snap = saveSnapshotToSlot(slotId, match, camera, null, {
    groups: input?.groups || null,
    camBookmarks: input?.camBookmarks || null,
  });
  if (!snap) return false;
  renderSaveSlots();
  if (!silent) {
    const slotTag = slotId === 'quick' ? '' : ` [${slotId.toUpperCase()}]`;
    world.messages.push({
      side: world.localSide,
      text: isEn()
        ? `💾 Match saved${slotTag} (${snap.meta.clock} · press F9 anytime to quick-save)`
        : `💾 战局已保存${slotTag}（${snap.meta.label} · ${snap.meta.clock}，按 F9 随时快存）`,
      ttl: 160,
    });
    sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
  }
  return true;
}

function quickLoadMatch(slotId = 'quick') {
  if (lockstep) return false;
  const raw = loadSnapshotFromSlot(slotId);
  if (!raw) return false;
  const restored = deserializeMatch(raw);
  if (!restored) return false;
  startGame(restored);
  world.messages.push({
    side: world.localSide,
    text: isEn()
      ? `📂 Match snapshot restored (${restored.meta.clock})`
      : `📂 已读取战局存档（${restored.meta.label} · ${restored.meta.clock}）`,
    ttl: 160,
  });
  sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
  return true;
}

function renderSaveSlots() {
  const host = document.getElementById('saveSlotList');
  if (!host) return;
  const en = isEn();
  const canSaveNow = !!(match && world && !world.winner && !world.observing && !world.replaying && !lockstep);
  const slots = listSnapshotSlots().filter(s => s.slotId !== 'quick');
  host.innerHTML = slots.map((s, idx) => {
    const label = en ? `Slot ${idx + 1}` : `存档位 ${idx + 1}`;
    const mapTag = s.map ? ` · ${locMapName(s.map, s.map, en)}` : '';
    const info = s.exists
      ? `${en ? locModeName(s.modeKey, locText(s.meta?.label || '')) : (s.meta?.label || '')}${mapTag} · ${s.meta?.clock || '00:00'}`
      : (en ? 'Empty' : '空槽位');
    return `<div class="save-slot-row" data-slot="${escapeHtml(s.slotId)}">`
      + `<div class="save-slot-meta"><b>${escapeHtml(label)}</b><small>${escapeHtml(info)}</small></div>`
      + `<div class="save-slot-btns">`
      + `<button type="button" data-act="save"${canSaveNow ? '' : ' disabled'} title="${en ? 'Save to slot' : '保存到此槽位'}">💾</button>`
      + `<button type="button" data-act="load"${s.exists && !lockstep ? '' : ' disabled'} title="${en ? 'Load slot' : '读取此槽位'}">📂</button>`
      + `<button type="button" class="del" data-act="del"${s.exists ? '' : ' disabled'} title="${en ? 'Clear slot' : '清空槽位'}">×</button>`
      + `</div></div>`;
  }).join('');
  for (const row of host.querySelectorAll('.save-slot-row[data-slot]')) {
    const sid = row.dataset.slot;
    row.querySelector('[data-act="save"]').onclick = () => quickSaveMatch(false, sid);
    row.querySelector('[data-act="load"]').onclick = () => {
      if (quickLoadMatch(sid)) document.getElementById('settings')?.classList.add('hidden');
    };
    row.querySelector('[data-act="del"]').onclick = () => { deleteSnapshotSlot(sid); renderSaveSlots(); };
  }
}

game.onQuickSave = () => quickSaveMatch(false);
game.onQuickLoad = () => quickLoadMatch();
document.getElementById('gearBtn')?.addEventListener('click', () => renderSaveSlots());
game.onReopenOnboarding = () => onboarding?.start();
game.onToggleSlowMo = () => {
  if (!world || world.winner || world.observing || world.replaying || lockstep) return false;
  game.tacticalSlow = !game.tacticalSlow;
  document.body?.classList?.toggle('tactical-slow', game.tacticalSlow);
  sound?.setTacticalSlow?.(game.tacticalSlow);
  ui?.updateSlowMoHud?.();
  return game.tacticalSlow;
};
document.getElementById('slowMoBtn')?.addEventListener('click', () => game.onToggleSlowMo?.());
game.onMatchEnded = () => {
  game.tacticalSlow = false;
  document.body?.classList?.remove('tactical-slow');
  sound?.setTacticalSlow?.(false, true);
  // V47 战役结算自动持久化跨幕王牌老兵连队、指挥官路线与阵亡纪念碑
  if (world?.mode?.campaign && world.campaignState && !world.replaying && !isHeadless && !isDemo) {
    const won = world.winner === world.teamOf(world.humanSide || world.localSide);
    const archived = archiveMissionOutcome(world.campaignProfile || loadCampaignProfile(), world, world.campaignState.missionId, won);
    world.campaignProfile = archived;
    saveCampaignProfile(archived);
    renderCampaignDossier();
  }
  if (lockstep) {
    lanLobby?.client?.sendMatchEnd?.();
    lanLobby?.resetMatchFlag?.();
  }
  if (!replayRecorder || world?.replaying) return lastFinishedReplay;
  replayRecorder.stop();
  lastFinishedReplay = replayRecorder.finalize();
  if (!isHeadless && !isDemo) saveReplayToLibrary(lastFinishedReplay);
  replayRecorder = null;
  return lastFinishedReplay;
};

function frameRift() {
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.dist = Math.max(15.5, Math.min(34, 15 / aspect));
  camera.yaw = aspect < .9 ? -.52 : .39;
}

// V205: 联机锁步对局与公网生产环境自动屏蔽 window.__dbg，防止篡改 world/credits 或窥视战争迷雾；本地研发/单机测试保留调试句柄
function canExposeDebugHandle() {
  if (lockstep || game.isLan) return false;
  if (params.has('debug') || params.has('demo') || params.has('quality') || params.has('seed')) return true;
  const host = typeof location !== 'undefined' ? (location.hostname || '') : '';
  return host === '' || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function syncDebugHandle(payload) {
  if (!canExposeDebugHandle()) {
    try { delete window.__dbg; } catch { window.__dbg = undefined; }
    return;
  }
  window.__dbg = payload;
}

// 开局（支持全新开局、存档快照恢复或确定性录像回放）：构建/接管世界并换绑全部子系统
function bindWorldSubsystems(targetMatch, { restored = null, mission = null, modeKey = 'classic', isReplay = false, isLan = false, roomCode = null } = {}) {
  match = targetMatch;
  world = match.world;
  lastAutoSaveTick = world.tickCount;
  const { commanders } = match;
  const ai = commanders[0];
  closeDeployment?.();
  closeDeployment = null;
  game.world = world;
  game.isLan = !!isLan;
  game.onTogglePause = isLan ? () => lanLobby?.client?.sendPause(!game.paused) : null;
  Object.assign(game, {
    paused: false, tacticalSlow: false, blinkTarget: false, novaTarget: false, superTargeting: false, powerTarget: null, mouseTile: null, selectBox: null,
    smartIntent: null, alertTtl: 0, vignette: 0, userCam: false, userPlay: false, speedIdx: 1,
    // V203: 重开/读档/切回放时彻底清空上一局悬停聚光、坐标信标、英雄技能预览与微操拖拽残留
    hoverId: null, hoverHudIds: null, hoverCoordBeacon: null, hoverHeroSkill: false, aimCursor: false,
    hitStop: 0, slowMo: 0, formationDrag: null, attackMove: false, forceFire: false,
    rallyAim: false, beaconAim: false, unloadAim: false, abilityAim: null, unitSkillAim: null,
  });
  document.body?.classList?.remove('tactical-slow');
  sound?.setTacticalSlow?.(false, true);
  game.selection.clear();
  game.markers.length = 0;
  const me = world.localSide;
  const yard = world.buildingsOf(me).find(b => b.type === 'yard') || world.buildingsOf(me)[0];
  document.body.classList.toggle('observing', world.observing || !!isReplay);
  document.body.classList.toggle('survival-mode', !!world.mode?.survival);
  if (restored?.camera) {
    Object.assign(camera, restored.camera);
  } else if (world.rift) {
    const hero = world.rift.pilots[me]?.unit, site = world.rift.sites[0];
    if (!world.observing && !isReplay && hero) game.selection.add(hero.id);
    camera.x = world.observing || isReplay || !hero ? site.x : (hero.x + site.x) / 2;
    camera.y = world.observing || isReplay || !hero ? site.y : (hero.y + site.y) / 2;
    frameRift();
  } else if (world.campaignCamera) {
    camera.x = world.campaignCamera.x;
    camera.y = world.campaignCamera.y;
    camera.dist = (world.observing || isReplay) ? 28 : (world.campaignCamera.dist ?? 21);
    camera.yaw = 0.45;
    if (!world.observing && !isReplay && Array.isArray(world.campaignPreselectIds)) {
      for (const id of world.campaignPreselectIds) {
        if (world.entities.has(id)) game.selection.add(id);
      }
    }
  } else if (yard) {
    camera.x = yard.x + (yard.x < 48 ? 4 : -4); camera.y = yard.y + (yard.y < 48 ? 3 : -3);
    camera.dist = (world.observing || isReplay) ? 28 : 21; camera.yaw = 0.45;
  }

  try {
    if (renderer) renderer.setWorld(world);
    else renderer = new Renderer(canvas, world, camera, game);
    if (renderer) renderer.sound = sound;
    const todParam = params.get('tod') || world.dailyChallenge?.tod || mission?.tod;
    if (todParam) renderer.setTimeOfDay(todParam, !!params.get('tod'));
    const weatherParam = params.get('weather') || world.dailyChallenge?.weather || mission?.weather;
    if (weatherParam) renderer.setWeather(weatherParam, !!params.get('weather'));
  } catch (e) { showFatal(e.message); console.error(e); }

  try {
    if (minimap) minimap.setWorld(world);
    else minimap = new Minimap(document.getElementById('minimap'), world, camera, game);
    game.minimap = minimap;
    input?.destroy();
    ui?.destroy();
    input = new Input(game, canvas, world, camera, sound, renderer);
    ui = new UI(game, world, sound, renderer, input);
    if (!drama) drama = new DramaHUD(renderer);
    else { drama.setRenderer(renderer); drama.reset(); }
    drama.onFocus = (x, y) => {
      if (!world) return;
      camera.x = Math.max(2, Math.min(world.w - 2, x));
      camera.y = Math.max(2, Math.min(world.h - 2, y));
      game.userCam = true;
      minimap?.pingFocus?.(x, y, '#ffd866');
      sound?.play?.({ type: 'cameraFocus', x, y });
    };
    drama.onHoverCoord = coord => { game.hoverCoordBeacon = coord; };
    if (renderer) renderer.drama = drama;
    onboarding?.hide();
    onboarding = new OnboardingCoach(game, world, {
      force: !isReplay && params.has('onboard'),
      enabled: !isReplay && ((!isHeadless && !isDemo && !restored) || params.has('onboard')),
    });
    ui.bindSuper(() => input.startSuperTarget());
    minimap.bindCmd((x, y, queued, matchSpeed, forceAttackMove = false) => {
      if (world.replaying) return;
      game.userPlay = true;
      if (forceAttackMove) {
        input.minimapQuickAttackMove(x, y, queued, matchSpeed);
        minimap.pingFocus?.(x, y, '#ff6852');
      } else {
        input.rightCommand(x, y, queued, matchSpeed);
      }
    });
    minimap.bindLeftAction((x, y, mods) => input.minimapLeftCommand(x, y, mods));
  } catch (e) {
    showFatal(e.message);
    console.error(e);
  }
  if (input) input.world = world;
  if (ui) ui.world = world;
  if (sound?.musicPaused) { sound.musicPaused = false; sound.applyVolumes(); }
  syncDebugHandle({ world, game, camera, renderer, input, sound, ui, minimap, drama, onboarding, ai, commanders, match, replayPlayer, lockstep, lanLobby });
  const mode = GAME_MODES[modeKey] ?? world.mode ?? GAME_MODES.classic;
  if (ui) {
    ui.setDiffBadgeContext({
      modeKey,
      isReplay,
      isLan,
      roomCode,
      mission,
      seatsLabel: describeSeats(world.seats),
    });
  }
  updateLanHudBadge(document.getElementById('lanHudBadge'), {
    active: !!isLan, rttMs: lanLobby?.client?.rttMs, waiting: false, syncOk: true, roomCode,
  });
  if (mission) {
    if (restored && world.campaignState) {
      const cs = world.campaignState;
      drama?.setObjective(cs.act, cs.name, cs.stage, cs.total, cs.objective, cs.bonus?.text, cs.bonus?.done);
    } else {
      drama?.consumeEvents(world.events, world);
    }
  } else if (world.dailyChallenge && !restored) {
    drama?.consumeEvents(world.events, world);
  }
  renderSaveSlots();
  const rpBar = document.getElementById('replayBar');
  if (rpBar) rpBar.hidden = !isReplay;
  startEl.classList.add('hidden');
  document.activeElement?.blur?.();
  startBtn.blur?.();
  game.started = true;
  game.paused = false;
  return { ai };
}

function startLanMatch({ config = {}, seed, seats, localSide, roomCode }) {
  lockstep?.destroy?.();
  lockstep = null;
  replayPlayer = null;
  lastFinishedReplay = null;
  activeDailyChallenge = null;
  lanRoomCode = roomCode || '';
  const resolvedSeed = seed ?? config.seed;
  const resolvedSeats = seats ?? config.seats;
  const modeKey = config.modeKey || 'classic';
  const mode = GAME_MODES[modeKey] ?? GAME_MODES.classic;
  const builtMatch = createMatch({
    seed: resolvedSeed,
    map: config.map || 'standard',
    mode,
    seats: resolvedSeats,
    fund: config.fund ?? 5000,
    graceMul: config.graceMul ?? 1,
    limit: config.limit ?? 'auto',
    allowMultiHuman: true,
    localSide,
  });
  // 先挂录像再挂锁步：锁步执行各席权威指令时自动入录，完局可回放整局联机大战！
  // V203: deferInitialFlush 杜绝 P2P/同帧回环在 lockstep 尚未赋值前就回推 Turn 2 导致永久卡死
  replayRecorder = attachReplayRecorder(builtMatch, { ...config, seed: resolvedSeed, seats: resolvedSeats, modeKey, allowMultiHuman: true });
  lockstep = createLockstepController({
    match: builtMatch,
    localSide,
    deferInitialFlush: true,
    sendTurn: payload => lanLobby?.client?.sendTurn(payload),
    onTakeover: (side, seat) => {
      replayRecorder?.recordTakeover?.(side);
      builtMatch.world.messages.push({
        side: builtMatch.world.localSide,
        text: isEn()
          ? `🤖 ${seat.name || side} disconnected — AI Bot took over their base!`
          : `🤖 ${seat.name || side} 断线，AI 机器人已无缝接管其基地！`,
        ttl: 200,
      });
    },
  });
  if (pendingLanTurns.length) {
    for (const pkt of pendingLanTurns.splice(0)) lockstep.deliverTurn(pkt);
  }
  lockstep.flushInitial();
  bindWorldSubsystems(builtMatch, { modeKey, isReplay: false, isLan: true, roomCode });
  const me = builtMatch.world.localSide;
  builtMatch.world.messages.push({
    side: me,
    text: isEn()
      ? `🌐 LAN Match [${roomCode}] live! ${builtMatch.world.seats.length} seats synchronized.`
      : `🌐 局域网联机 [${roomCode}] 已开战！${builtMatch.world.seats.length} 席确定性帧同步就绪`,
    ttl: 360,
  });
  try {
    const tanks = builtMatch.world.unitsOf(me).filter(u => u.type === 'cheetah' || u.type === 'tyrant').map(u => u.id);
    const infs = builtMatch.world.unitsOf(me).filter(u => u.type === 'rifle' || u.type === 'rocket').map(u => u.id);
    if (input) {
      input.groups = {};
      if (tanks.length) input.groups['1'] = tanks;
      if (infs.length) input.groups['2'] = infs;
    }
  } catch { /* ignore */ }
}

function startGame(restored = null, { dailyChallenge = null } = {}) {
  if (lockstep || game.isLan) lanLobby?.client?.sendMatchEnd?.();
  lockstep?.destroy?.();
  lockstep = null;
  pendingLanTurns.length = 0;
  lanRoomCode = null;
  lanLobby?.resetMatchFlag?.();
  replayPlayer = null;
  lastFinishedReplay = null;
  activeDailyChallenge = dailyChallenge || restored?.match?.world?.dailyChallenge || null;
  const diffSel = document.querySelector('.diff-btn[data-diff].active')?.dataset.diff || 'normal';
  const modeKey = dailyChallenge ? 'survival'
    : (restored?.meta?.modeKey || document.querySelector('.mode-btn.active')?.dataset.mode || 'classic');
  const mode = GAME_MODES[modeKey] ?? GAME_MODES.classic;
  const missionKey = restored?.meta?.missionId || document.querySelector('.mission-btn.active')?.dataset.mission || 'bridge_hold';
  const mission = !dailyChallenge && mode.campaign ? (CAMPAIGN_MISSIONS[missionKey] ?? CAMPAIGN_MISSIONS.bridge_hold) : null;
  const mapKey = dailyChallenge ? dailyChallenge.map
    : mission ? mission.map : (document.querySelector('.map-btn.active')?.dataset.map || 'standard');
  const fund = dailyChallenge ? 6000
    : mission ? mission.fund : mode.survival ? Math.max(6000, parseInt(document.querySelector('.fund-btn.active')?.dataset.fund || '5000', 10))
    : parseInt(document.querySelector('.fund-btn.active')?.dataset.fund || '5000', 10);
  const graceMul = mission ? 0.6 : parseFloat(document.querySelector('.grace-btn.active')?.dataset.grace || '1');
  const seedInputVal = parseInt(document.getElementById('seedInput')?.value || '0', 10);
  const seed = dailyChallenge ? dailyChallenge.seed
    : seedInputVal > 0 ? seedInputVal
    : seedParam > 0 ? seedParam
    : (mission ? mission.seed : (Date.now() % 900000) + 10000);
  const selectedMutators = (!dailyChallenge && !mode.campaign)
    ? [...document.querySelectorAll('.mut-btn.active[data-mut]')].map(b => b.dataset.mut)
    : [];
  const humanSeat = lobby.seats.find(seat => seat.role === 'human') ?? lobby.seats[0];
  let seats = mission ? presetSeats(2, false, mission.difficulty, false) : lobby.seats;
  if (mode.survival) {
    seats = presetSeats(2, false, 'normal', false);
    const chosenFaction = dailyChallenge ? dailyChallenge.faction : humanSeat?.faction;
    if (chosenFaction === 'enemy') { seats[0].faction = 'enemy'; seats[1].faction = 'player'; }
  }
  const limitVal = (mission || mode.survival) ? 0 : lobby.limit;
  const careerTalents = dailyChallenge ? null : loadCareer().talents;
  const appliedTalents = careerTalents && totalTalentPoints(careerTalents) > 0 ? careerTalents : null;

  const campaignProfile = (mission && !dailyChallenge && !isHeadless && !isDemo) ? loadCampaignProfile() : null;
  const activeDoc = (!dailyChallenge && !mode.campaign && (!isHeadless || !!params.get('doctrine')) && !isDemo) ? selectedDoctrine : null;
  const builtMatch = restored?.match ?? createMatch({
    seed, map: mapKey, mode, fund, graceMul, seats, limit: limitVal, mission: mission?.id,
    dailyChallenge: dailyChallenge || null,
    talents: appliedTalents,
    campaignProfile,
    doctrine: activeDoc,
    mutators: selectedMutators,
  });
  replayRecorder = (!restored && !builtMatch.world.observing)
    ? attachReplayRecorder(builtMatch, {
      seed, map: mapKey, modeKey, fund, graceMul, limit: limitVal, mission: mission?.id,
      dailyChallenge: dailyChallenge || null,
      talents: appliedTalents,
      campaignProfile,
      doctrine: activeDoc,
      mutators: selectedMutators,
    })
    : null;
  game.diff = diffSel;
  if (!restored && !dailyChallenge && !isDemo && !isHeadless) {
    saveLobbyPrefs({
      mode: modeKey,
      map: mapKey,
      diff: diffSel,
      fund: String(fund),
      grace: String(graceMul),
      faction: humanSeat?.faction === 'enemy' ? 'enemy' : 'player',
      rival: document.querySelector('.rival-btn[data-rival].active')?.dataset.rival || 'auto',
      mutators: selectedMutators,
    });
  }
  const { ai } = bindWorldSubsystems(builtMatch, { restored, mission, modeKey, isReplay: false });
  if (world.observing) return;
  if (world.dailyChallenge) {
    const dc = world.dailyChallenge;
    world.messages.push({
      side: 'player',
      text: isEn()
        ? `📅 DAILY CHALLENGE (${dc.dateKey}): ${dc.mutators.map(m => `${m.badge} ${m.enName}`).join(' + ')} · Score ×${dc.scoreMul}`
        : `📅 每日战区挑战（${dc.dateKey}）：${dc.mutators.map(m => `${m.badge} ${m.name}`).join(' + ')} · 积分倍率 ×${dc.scoreMul}`,
      ttl: 460,
    });
  } else if (world.mode?.survival) {
    world.messages.push({
      side: 'player',
      text: isEn()
        ? '🛡 ENDLESS SURVIVAL: Hold the base! Wave 1 arrives in 15s — clear waves to draft roguelike perks!'
        : '🛡 无尽生存：守卫基地！第 1 波 15 秒后来袭，每清一波触发肉鸽三选一永久强化！',
      ttl: 440,
    });
  } else if (world.mode?.campaign && world.campaignState) {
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
  if (world.mutators?.length && !world.dailyChallenge) {
    const label = formatMutatorLabels(world.mutators, isEn());
    world.messages.push({
      side: world.localSide,
      text: isEn() ? `🧪 Active Mutators: ${label} · Seed #${world.seed}` : `🧪 已启用变异规则：${label} · 种子 #${world.seed}`,
      ttl: 420,
    });
  }
  // 开局编组：读档优先还原玩家存档时的 1–9 编队与镜头书签；新局默认坦克 1 队、步兵 2 队
  try {
    if (input) {
      if (restored?.groups) {
        input.groups = {};
        for (const [k, ids] of Object.entries(restored.groups)) {
          if (Array.isArray(ids) && ids.length) input.groups[k] = [...ids];
        }
      } else {
        const tanks = world.unitsOf('player').filter(u => u.type === 'cheetah' || u.type === 'tyrant').map(u => u.id);
        const infs = world.unitsOf('player').filter(u => u.type === 'rifle' || u.type === 'rocket').map(u => u.id);
        input.groups = {};
        if (tanks.length) input.groups['1'] = tanks;
        if (infs.length) input.groups['2'] = infs;
      }
      if (restored?.camBookmarks) {
        input.camBookmarks = {};
        for (const [k, bm] of Object.entries(restored.camBookmarks)) {
          if (bm && Number.isFinite(bm.x) && Number.isFinite(bm.y)) input.camBookmarks[k] = { x: bm.x, y: bm.y };
        }
        game.camBookmarks = input.camBookmarks;
      }
      if (ui) { ui.lastGroupKey = ''; ui.updateGroupBar?.(); }
    }
  } catch { /* 编组失败不挡开局 */ }
  if (isDemo) {
    import('./demo.js').then(m => m.startDemo({ world, game, camera, ai })).catch(e => showFatal(e.message));
  }
}
// P1-6 再来一局保留配置：复用上次选单直接开新局（难度/地图/玩法/资源原样，不刷新页面）
window.__restartGame = () => {
  try {
    startGame(null, { dailyChallenge: activeDailyChallenge });
  } catch (e) { showFatal(e.message); console.error(e); }
};

// 开始界面：选难度 → 开战（同时解锁 WebAudio）
const startEl = document.getElementById('start');
const startBtn = document.getElementById('startBtn');
const lobby = setupLobby(updateRules);
const manual = document.getElementById('helpPanel');
const techTreePanel = document.getElementById('techTreePanel');
let techTreeViewFaction = null;
const tooltipEl = document.getElementById('tooltip');
function showTechNodeTip(item, ev, faction) {
  if (ui) {
    ui.showTip(item, ev, faction);
    return;
  }
  if (!tooltipEl) return;
  const html = buildItemTooltipHtml(null, item, isEn(), faction);
  if (!html) return;
  tooltipEl.innerHTML = html;
  tooltipEl.classList.remove('hidden');
  const { x, y } = computeTooltipPosition(ev.clientX, ev.clientY, tooltipEl.offsetWidth || 244, tooltipEl.offsetHeight || 160, window.innerWidth, window.innerHeight);
  tooltipEl.style.left = x + 'px';
  tooltipEl.style.top = y + 'px';
}
function moveTechNodeTip(ev) {
  if (ui) { ui.moveTip(ev); return; }
  if (!tooltipEl || tooltipEl.classList.contains('hidden')) return;
  const { x, y } = computeTooltipPosition(ev.clientX, ev.clientY, tooltipEl.offsetWidth || 244, tooltipEl.offsetHeight || 160, window.innerWidth, window.innerHeight);
  tooltipEl.style.left = x + 'px';
  tooltipEl.style.top = y + 'px';
}
function hideTechNodeTip() {
  if (ui) ui.hideTip();
  else tooltipEl?.classList.add('hidden');
}
function closeTechTreePanel() {
  techTreePanel?.classList.add('hidden');
  hideTechNodeTip();
}
function renderTechTreePanel(factionOverride = null) {
  if (!techTreePanel) return;
  hideTechNodeTip();
  const activeSide = world?.localSide || 'player';
  const myFaction = world?.sides?.[activeSide]?.faction || (document.querySelector('.faction-btn.active')?.dataset.faction || 'player');
  techTreeViewFaction = factionOverride || techTreeViewFaction || myFaction;
  techTreePanel.innerHTML = buildTechTreeHtml({
    faction: techTreeViewFaction,
    world,
    side: activeSide,
    en: isEn(),
  });
  document.getElementById('closeTechTree')?.addEventListener('click', closeTechTreePanel);
  document.getElementById('ttOpenManualBtn')?.addEventListener('click', () => {
    closeTechTreePanel();
    manual?.classList.remove('hidden');
  });
  techTreePanel.querySelectorAll('.tt-ftab[data-tt-faction]').forEach(btn => {
    btn.onclick = () => {
      sound?.play?.({ type: 'click' });
      renderTechTreePanel(btn.dataset.ttFaction);
    };
  });
  techTreePanel.querySelectorAll('.tt-node[data-item]').forEach(btn => {
    btn.onmouseenter = ev => showTechNodeTip(btn.dataset.item, ev, techTreeViewFaction);
    btn.onmousemove = ev => moveTechNodeTip(ev);
    btn.onmouseleave = () => hideTechNodeTip();
    btn.onclick = ev => {
      const item = btn.dataset.item;
      const tab = btn.dataset.tab;
      const st = btn.dataset.state;
      if (!world || world.observing || world.replaying || world.winner) return;
      if (world.sides?.[activeSide]?.faction !== techTreeViewFaction) return;
      if (st === 'locked') {
        closeTechTreePanel();
        ui?.focusPrereqFor?.(item);
        return;
      }
      if (st === 'ready' || st === 'built') {
        const kind = btn.dataset.kind;
        if (tab) ui?.setTab?.(tab);
        const batchN = ev?.shiftKey && kind === 'unit' ? 5 : 1;
        if (item !== 'yard' && (st === 'ready' || (st === 'built' && kind === 'building'))) {
          game.userPlay = true;
          world.issueCommand(activeSide, { type: 'produce', item, n: batchN });
        }
        sound?.play?.({ type: 'click' });
        if (ev?.shiftKey && kind === 'unit') {
          renderTechTreePanel(techTreeViewFaction);
        } else {
          closeTechTreePanel();
        }
      }
    };
  });
}
function toggleTechTree(forceOpen = null) {
  if (!techTreePanel) return;
  const open = forceOpen !== null ? forceOpen : techTreePanel.classList.contains('hidden');
  if (open) {
    techTreeViewFaction = null;
    manual?.classList.add('hidden');
    renderTechTreePanel();
    techTreePanel.classList.remove('hidden');
  } else {
    closeTechTreePanel();
  }
}
game.toggleTechTree = toggleTechTree;
document.getElementById('techTreeBtn')?.addEventListener('click', () => {
  sound?.play?.({ type: 'click' });
  toggleTechTree();
});
techTreePanel?.addEventListener('click', e => {
  if (e.target === techTreePanel) closeTechTreePanel();
});
const soundBtn = document.getElementById('soundBtn');
let closeDeployment = null;
function syncSoundButton() {
  const muted = !!sound?.settings.muted;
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
  if (game.started || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') { manual.classList.add('hidden'); closeTechTreePanel(); return; }
  if (e.key === 'F1') { e.preventDefault(); closeTechTreePanel(); manual.classList.toggle('hidden'); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleTechTree(); return; }
  // V122: 大厅键盘快捷流（1–6 切换 3D 机库旗舰展台 / Enter 立即出击，避开输入框与已展开弹窗）
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!manual.classList.contains('hidden') || (techTreePanel && !techTreePanel.classList.contains('hidden'))) return;
  if (/^[1-6]$/.test(e.key || '')) {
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
let showcaseKind = 'falcon';
let manualShowcase = false;
let selectedDoctrine = defaultDoctrineForFaction('player');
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
  if (mode.campaign) renderCampaignDossier();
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
  renderDoctrinePicker(faction, !!mode.campaign);
  if (!manualShowcase) {
    const missionCraft = {
      first_contact: 'titan', bridge_hold: 'prism', obsidian_core: 'titan',
      orbital_endgame: 'carrier', urban_purge: 'titan', arctic_citadel: 'carrier',
    };
    showcaseKind = activeMission ? (missionCraft[activeMission.id] || 'titan')
      : (mode.apex || mode.survival) ? (faction === 'enemy' ? 'apoc' : 'titan') : 'falcon';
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
  const activeMuts = [...document.querySelectorAll('.mut-btn.active[data-mut]')].map(b => b.dataset.mut);
  const mutSuffix = (!activeMission && activeMuts.length) ? ` · ${formatMutatorIcons(activeMuts)}` : '';
  document.getElementById('rulesValue').textContent = activeMission
    ? `$${activeMission.fund.toLocaleString()} / ${getLang() === 'en' ? 'Campaign' : '战役剧本'}`
    : mode.survival
    ? `${money} / ${getLang() === 'en' ? 'Endless Waves' : '无尽波次'}${mutSuffix}`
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
      syncPrologueSpotlight();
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
const seedInputEl = document.getElementById('seedInput');
if (seedInputEl && seedParam > 0) seedInputEl.value = String(seedParam);
const rollSeedBtn = document.getElementById('rollSeedBtn');
if (rollSeedBtn) {
  rollSeedBtn.onclick = () => {
    const prev = parseInt(seedInputEl?.value || '0', 10) || 0;
    let rolled = 100000 + Math.floor(Math.random() * 899999);
    if (rolled === prev) rolled = ((rolled + 7919) % 899999) + 100000;
    if (seedInputEl) seedInputEl.value = String(rolled);
    sound?.play?.({ type: 'select' });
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
    const url = `${location.origin}${location.pathname}${query}`;
    try { await navigator.clipboard?.writeText?.(url); } catch { /* ignore */ }
    copySeedBtn.textContent = isEn() ? `✓ COPIED (#${chosenSeed})` : `✓ 已复制 (#${chosenSeed})`;
    sound?.play?.({ type: 'select' });
    setTimeout(() => { copySeedBtn.textContent = dict().copySeedBtn; }, 2200);
  };
}
// V161 恢复上次遭遇战大厅偏好（URL 分享参数拥有最高优先级，绝不干扰确定性种子链接或自动化实机测试）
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
const modeParam = params.get('mode');
const missionParam = params.get('mission');
const missionBtn = findBtnByData('.mission-btn[data-mission]', 'mission', missionParam);
const modeBtn = findBtnByData('.mode-btn[data-mode]', 'mode', modeParam);
if (missionBtn) {
  document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
  missionBtn.click();
} else if (modeBtn) {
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
  renderDoctrinePicker(curFac, !!GAME_MODES[activeMode]?.campaign);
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
const career = loadCareer();
const careerBadge = document.getElementById('careerBadge');
const careerDialog = document.getElementById('careerDialog');
function renderCampaignDossier() {
  const el = document.getElementById('campaignDossier');
  const profile = loadCampaignProfile();
  const en = isEn();
  const summary = summarizeCampaignDossier(profile, en);
  const completedSet = new Set(summary.completed);
  for (const btn of document.querySelectorAll('.mission-btn[data-mission]')) {
    btn.classList.toggle('is-cleared', completedSet.has(btn.dataset.mission));
  }
  if (!el) return;
  el.className = `campaign-dossier tone-${summary.tone}`;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const rosterHtml = summary.veterans.length
    ? `<div class="cd-roster">${summary.veterans.map(v => `
      <div class="cd-vet">
        <span class="cd-vet-ico">${portraitSvg(v.portrait)}</span>
        <div class="cd-vet-info">
          <strong>${esc(v.callsign)}</strong>
          <small>Lv${v.level} · ${en ? `${v.kills} Kills · Tour #${v.tours}` : `${v.kills} 击杀 · 第${v.tours}次出征`}</small>
        </div>
      </div>`).join('')}</div>`
    : `<div class="cd-empty">${en ? 'Surviving Lv2/Lv3 veterans carry over automatically into your next campaign mission.' : '战役存活的 Lv2/Lv3 老兵将自动携带姓名与军衔跨幕空降至下一关！'}</div>`;
  const memorialHtml = summary.memorialCount > 0
    ? `<span>🕯 ${en ? `Fallen ${summary.memorialCount}` : `纪念碑 ${summary.memorialCount}`}</span>`
    : '';
  const memorialWallHtml = summary.memorial?.length
    ? `<div class="cd-memorial"><span>🕯 ${en ? 'Fallen Honor:' : '英灵铭刻：'}</span>${summary.memorial.map(m => `<em>${esc(m.callsign)} · ${m.kills}K (${esc(m.missionName)})</em>`).join('')}</div>`
    : '';
  const resetHtml = summary.hasProgress
    ? `<button type="button" class="cd-reset" id="resetCampaignBtn">${en ? 'Reset Run' : '重置档案'}</button>`
    : '';
  el.innerHTML = `
    <div class="cd-head">
      <span class="cd-doctrine">${esc(summary.badge)}</span>
      <div class="cd-meta">
        <span>${en ? 'Acts' : '进度'} <strong>${summary.completedCount}/${summary.totalActs}</strong></span>
        ${memorialHtml}
        ${resetHtml}
      </div>
    </div>
    <div class="cd-perk">${esc(summary.perk)}</div>
    ${rosterHtml}${memorialWallHtml}`;
  const resetBtn = el.querySelector('#resetCampaignBtn');
  if (resetBtn) {
    resetBtn.onclick = () => {
      if (!resetBtn.classList.contains('confirming')) {
        resetBtn.classList.add('confirming');
        resetBtn.textContent = en ? 'Confirm?' : '确认重置?';
        clearTimeout(renderCampaignDossier._resetTimer);
        renderCampaignDossier._resetTimer = setTimeout(() => {
          resetBtn.classList.remove('confirming');
          resetBtn.textContent = en ? 'Reset Run' : '重置档案';
        }, 4000);
        return;
      }
      clearTimeout(renderCampaignDossier._resetTimer);
      resetCampaignProfile();
      renderCampaignDossier();
    };
  }
}
function renderDailyCard() {
  const dailyBtn = document.getElementById('dailyBtn');
  if (!dailyBtn) return;
  const en = isEn();
  const d = dict();
  const daily = getDailyChallenge();
  const c = loadCareer();
  const best = c.dailyRecords?.[daily.dateKey];
  const titleEl = document.getElementById('dailyTitle');
  const mutEl = document.getElementById('dailyMutators');
  const mulEl = document.getElementById('dailyMul');
  const goEl = document.getElementById('dailyGo');
  const mapName = d.maps[daily.map] || daily.map;
  const bestText = best
    ? (en ? ` · BEST W${best.wave} (${best.score.toLocaleString()})` : ` · 今日最佳 ${best.wave} 波 / ${best.score.toLocaleString()} 分`)
    : '';
  if (titleEl) titleEl.textContent = `${d.dailyBadge} · ${daily.dateKey}${bestText}`;
  if (mutEl) {
    const mutStr = daily.mutators.map(m => `${m.badge} ${en ? m.enName : m.name}`).join('  +  ');
    mutEl.textContent = `${mapName} · ${en ? daily.envEnName : daily.envName} · ${mutStr}`;
  }
  if (mulEl) mulEl.textContent = `×${daily.scoreMul}`;
  if (goEl) goEl.textContent = d.dailyLaunch;
  syncPrologueSpotlight();
}
function syncPrologueSpotlight() {
  const spot = document.getElementById('prologueSpotlight');
  const startEl = document.getElementById('start');
  if (!spot) return;
  const c = loadCareer();
  const isCamp = document.querySelector('.mode-btn.active')?.dataset.mode === 'campaign';
  const show = (c.matches || 0) === 0 && !isCamp;
  spot.hidden = !show;
  startEl?.classList.toggle('is-rookie', show);
}
function renderCareerDialog() {
  const c = loadCareer();
  const d = dict();
  const en = isEn();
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
  const meritEl = document.getElementById('careerMerit');
  if (meritEl) meritEl.textContent = en ? `⚡ ${c.merit || 0} MERIT` : `⚡ ${c.merit || 0} 军功点`;
  const resetBtn = document.getElementById('resetTalentsBtn');
  const spent = totalSpentMerit(c.talents);
  if (resetBtn) {
    resetBtn.disabled = spent <= 0;
    resetBtn.textContent = spent > 0
      ? (en ? `↺ FREE RESET (+${spent})` : `↺ 免费重置返还 (+${spent})`)
      : d.resetTalentsBtn;
  }
  const talEl = document.getElementById('careerTalents');
  if (talEl) {
    talEl.innerHTML = TALENT_BRANCHES.map(branch => {
      const nodes = COMMANDER_TALENTS.filter(t => t.branch === branch.id);
      const pts = nodes.reduce((s, t) => s + (c.talents[t.id] || 0), 0);
      const maxPts = nodes.reduce((s, t) => s + t.maxLevel, 0);
      return `<div class="ct-branch tone-${branch.tone}">` +
        `<div class="ct-branch-title"><span>${en ? branch.enName : branch.name}</span><small>${pts}/${maxPts}</small></div>` +
        nodes.map(t => {
          const lv = c.talents[t.id] || 0;
          const maxed = lv >= t.maxLevel;
          const cost = talentUpgradeCost(t.id, lv);
          const canBuy = !maxed && cost != null && (c.merit || 0) >= cost;
          const pips = Array.from({ length: t.maxLevel }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
          const cls = `ct-node${lv > 0 ? ' owned' : ''}${maxed ? ' maxed' : ''}${canBuy ? ' affordable' : ''}`;
          const costBadge = maxed
            ? `<span class="ct-cost max">MAX ✓</span>`
            : `<span class="ct-cost${canBuy ? '' : ' cant'}">⚡ ${cost}</span>`;
          return `<button type="button" class="${cls}" data-talent="${t.id}"${!canBuy ? ' disabled' : ''}>` +
            `<div class="ct-node-top"><span class="ct-node-name">${t.icon} ${en ? t.enName : t.name}</span><span class="ct-pips">${pips}</span></div>` +
            `<p class="ct-node-desc">${en ? t.enDesc : t.desc}</p>` +
            `<div class="ct-node-foot"><span class="ct-stat">${en ? t.enStat(lv) : t.stat(lv)}</span>${costBadge}</div>` +
            `</button>`;
        }).join('') +
        `</div>`;
    }).join('');
    for (const btn of talEl.querySelectorAll('.ct-node[data-talent]')) {
      btn.onclick = () => {
        const res = upgradeTalent(btn.dataset.talent);
        if (res.ok) {
          sound?.unlock?.();
          sound?.play?.({ type: 'techDone', silentVoice: true });
          renderCareerDialog();
          syncCareerBadge();
        }
      };
    }
  }
  const actsEl = document.getElementById('careerCampaigns');
  if (actsEl) {
    actsEl.innerHTML = CAMPAIGN_ORDER.map(id => {
      const m = CAMPAIGN_MISSIONS[id];
      const locM = d.missions[id];
      const g = c.missionRanks[id];
      return `<div class="ca-card${g ? ' cleared' : ''}"><div><b>${escapeHtml(locM ? `${locM[0]} · ${locM[1]}` : `${m.act} · ${m.name}`)}</b><small>${escapeHtml(g ? d.careerCleared : d.careerPending)}</small></div><span class="ca-grade">${escapeHtml(g || '—')}</span></div>`;
    }).join('');
  }
  const survEl = document.getElementById('careerSurvival');
  if (survEl) {
    const runs = c.survivalBoard || [];
    survEl.innerHTML = runs.length
      ? runs.slice(0, 3).map((r, i) =>
        `<div class="cs-run"><span>#${i + 1} · ${en ? `Wave ${Math.max(0, Number(r.wave) || 0)}` : `第 ${Math.max(0, Number(r.wave) || 0)} 波`}</span><b>${Math.max(0, Number(r.score) || 0).toLocaleString()} PTS</b><small>${Math.max(0, Number(r.kills) || 0)} ${en ? 'kills' : '击毁'}</small></div>`
      ).join('')
      : `<div class="cs-run"><span>${en ? 'No Survival runs yet — try Endless Survival!' : '暂无无尽生存纪录 · 立即挑战无尽波次！'}</span><b>${en ? 'BEST 0' : '最高 0 波'}</b></div>`;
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
  if (careerBadge) careerBadge.textContent = dict().careerLabel(c.medals.length, CAREER_MEDALS.length, c.wins, c.merit);
  syncPrologueSpotlight();
}
game.onCareerUpdated = () => {
  syncCareerBadge();
  renderDailyCard();
  renderCampaignDossier();
};
if (careerBadge) {
  syncCareerBadge();
  careerBadge.onclick = () => { renderCareerDialog(); careerDialog?.showModal?.(); };
}
document.getElementById('resetTalentsBtn')?.addEventListener('click', () => {
  const res = resetTalents();
  if (res.ok) {
    sound?.unlock?.();
    sound?.play?.({ type: 'select' });
    renderCareerDialog();
    syncCareerBadge();
  }
});
document.getElementById('exportProfileBtn')?.addEventListener('click', async () => {
  const code = exportCommanderProfile();
  const inp = document.getElementById('profileCodeInput');
  const msg = document.getElementById('profileBackupMsg');
  if (inp) { inp.value = code; inp.select?.(); }
  try { await navigator.clipboard?.writeText?.(code); } catch { /* ignore */ }
  if (msg) msg.textContent = isEn() ? `✓ Backup code copied (${code.length} chars) — save it safely!` : `✓ 档案备份码已复制（${code.length} 字符），请妥善保存！`;
  sound?.play?.({ type: 'select' });
});
document.getElementById('importProfileBtn')?.addEventListener('click', () => {
  const inp = document.getElementById('profileCodeInput');
  const msg = document.getElementById('profileBackupMsg');
  const res = importCommanderProfile(inp?.value || '');
  if (!res.ok) {
    if (msg) msg.textContent = isEn() ? '⚠ Invalid FWP_PROF1: backup code' : '⚠ 档案备份码无效（需以 FWP_PROF1: 开头）';
    sound?.play?.({ type: 'error' });
    return;
  }
  syncCareerBadge();
  renderDailyCard();
  renderCampaignDossier();
  renderCareerDialog();
  if (msg) msg.textContent = isEn() ? `✓ Commander archive restored (${res.career.medals.length} medals · ⚡${res.career.merit} merit)!` : `✓ 指挥官档案已成功恢复（${res.career.medals.length} 枚勋章 · ⚡${res.career.merit} 军功）！`;
  sound?.play?.({ type: 'ready', kind: 'building' });
});
const prologueSpotBtn = document.getElementById('prologueSpotlight');
if (prologueSpotBtn) {
  prologueSpotBtn.onclick = e => {
    try {
      if (e.isTrusted) sound?.unlock?.();
      document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
      document.querySelector('.mission-btn[data-mission="first_contact"]')?.click();
      startGame();
    } catch (err) { showFatal(err.message); console.error(err); }
  };
}
const dailyBtn = document.getElementById('dailyBtn');
if (dailyBtn) {
  renderDailyCard();
  dailyBtn.onclick = e => {
    try {
      if (e.isTrusted) sound?.unlock?.();
      startGame(null, { dailyChallenge: getDailyChallenge() });
    } catch (err) { showFatal(err.message); console.error(err); }
  };
}
function switchLanguage(nextLang = null, audition = false) {
  const lang = nextLang || (getLang() === 'zh' ? 'en' : 'zh');
  applyDomLanguage(lang);
  refreshHelpManual(lang, game.keybinds);
  saveUserSettings({ lang });
  sound?.setLang?.(lang);
  syncCareerBadge();
  syncSoundButton();
  syncResumeMeta();
  renderSaveSlots();
  renderDailyCard();
  renderCampaignDossier();
  if (careerDialog?.open) renderCareerDialog();
  if (keybindDialog?.open) renderKeybindGrid();
  if (document.getElementById('replayDialog')?.open) renderReplayDialog();
  if (replayPlayer) renderReplayMarkers(replayPlayer.replay);
  if (document.getElementById('lanDialog')?.open) lanLobby?.refresh?.();
  updateRules();
  ui?.refreshLanguage?.();
  drama?.refreshLanguage?.();
  if (techTreePanel && !techTreePanel.classList.contains('hidden')) renderTechTreePanel(techTreeViewFaction);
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
  const chordsHost = document.getElementById('keybindChords');
  if (chordsHost) {
    chordsHost.innerHTML = `<div class="kb-chords-head">${en ? 'PRO TACTICAL CHORDS & MACRO SHORTCUTS' : '职业进阶组合键与宏操速查'}</div>`
      + `<div class="kb-chords-grid">${PRO_CHORD_SHORTCUTS.map(c =>
        `<div class="kb-chord-row"><kbd>${c.keys}</kbd><span>${en ? c.en : c.zh}</span></div>`,
      ).join('')}</div>`;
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
  } else if (/^[a-z0-9]$/i.test(e.key || '')) {
    e.preventDefault();
    e.stopPropagation();
    const hint = document.getElementById('keybindHint');
    if (hint) {
      const kUp = String(e.key).toUpperCase();
      hint.textContent = isEn()
        ? `Key [${kUp}] is reserved for squad/camera/tactical controls — choose another letter.`
        : `键位 [${kUp}] 为编队/视角/微操保留键，请改按其他字母键。`;
    }
    sound?.play?.({ type: 'error' });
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

// PR #19 确定性录像回放播放器与录像库弹窗
const replayDialog = document.getElementById('replayDialog');
const replayList = document.getElementById('replayList');
const replayCodeInput = document.getElementById('replayCodeInput');
const replayImportMsg = document.getElementById('replayImportMsg');
const rpPlayBtn = document.getElementById('rpPlayBtn');
const rpSpeedBtn = document.getElementById('rpSpeedBtn');
const rpPrevMark = document.getElementById('rpPrevMark');
const rpNextMark = document.getElementById('rpNextMark');
const rpScrub = document.getElementById('rpScrub');
const rpClock = document.getElementById('rpClock');
let scrubbingReplay = false;
let currentReplayMarkers = [];

function seekReplayTo(targetTick, focusPos = null) {
  if (!replayPlayer) return false;
  const prevWorld = replayPlayer.world;
  replayPlayer.seekToTick(targetTick);
  if (replayPlayer.world !== prevWorld) {
    match = replayPlayer.match;
    world = replayPlayer.world;
    game.world = world;
    renderer?.setWorld(world);
    minimap?.setWorld(world);
    if (input) input.world = world;
    if (ui) ui.setWorld ? ui.setWorld(world) : (ui.world = world);
    if (onboarding) onboarding.world = world;
    if (window.__dbg) {
      window.__dbg.world = world;
      window.__dbg.match = match;
    }
  }
  if (focusPos && Number.isFinite(focusPos.x) && Number.isFinite(focusPos.y)) {
    camera.x = focusPos.x;
    camera.y = focusPos.y;
    game.userCam = true;
  }
  syncReplayBar();
  sound?.play?.({ type: 'select' });
  return true;
}

function jumpReplayHighlight(dir = 1) {
  if (!replayPlayer || !currentReplayMarkers.length) return false;
  const target = findAdjacentReplayHighlight(currentReplayMarkers, replayPlayer.world.tickCount, dir);
  if (!target) return false;
  seekReplayTo(target.tick, Number.isFinite(target.x) && Number.isFinite(target.y) ? { x: target.x, y: target.y } : null);
  if (world) {
    const en = isEn();
    world.messages.push({
      side: world.localSide,
      text: `${target.icon} ${en ? target.labelEn : target.labelZh} (${target.clock})`,
      ttl: 110,
    });
  }
  return true;
}
game.onReplayJumpHighlight = dir => jumpReplayHighlight(dir);

function fmtTickClock(ticks) {
  const s = Math.max(0, Math.floor(ticks / TICK_RATE));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

async function copyReplayShareCode(replay, feedbackEl = null) {
  const code = encodeReplayCode(replay);
  if (!code) return false;
  try { await navigator.clipboard?.writeText?.(code); } catch { /* 无剪贴板权限兜底 */ }
  const msg = isEn() ? `✓ Copied replay code (${code.length} chars)` : `✓ 已复制录像分享码（${code.length} 字符）`;
  if (feedbackEl) feedbackEl.textContent = msg;
  if (world) world.messages.push({ side: 'player', text: msg, ttl: 150 });
  return true;
}

function renderReplayMarkers(replay) {
  const host = document.getElementById('rpMarkers');
  if (!host) return;
  const markers = extractReplayHighlights(replay);
  currentReplayMarkers = markers;
  if (rpPrevMark) rpPrevMark.disabled = markers.length === 0;
  if (rpNextMark) rpNextMark.disabled = markers.length === 0;
  const en = isEn();
  host.innerHTML = markers.map((m, i) =>
    `<button type="button" class="rp-marker kind-${m.kind}" data-idx="${i}" data-tick="${m.tick}" style="left:${m.pct}%" title="${m.icon} ${en ? m.labelEn : m.labelZh} (${m.clock})"></button>`,
  ).join('');
  for (const btn of host.querySelectorAll('.rp-marker[data-tick]')) {
    btn.onclick = () => {
      const m = markers[Number(btn.dataset.idx)];
      seekReplayTo(Number(btn.dataset.tick), m && Number.isFinite(m.x) && Number.isFinite(m.y) ? { x: m.x, y: m.y } : null);
    };
  }
}

function syncReplayBar() {
  if (!replayPlayer) return;
  const cur = replayPlayer.world.tickCount;
  const end = replayPlayer.endTick;
  if (rpScrub && !scrubbingReplay) rpScrub.value = String(Math.round((cur / end) * 1000));
  if (rpClock) rpClock.textContent = `${fmtTickClock(cur)} / ${fmtTickClock(end)}`;
  if (rpPlayBtn) rpPlayBtn.textContent = game.paused ? '▶' : 'Ⅱ';
  if (rpSpeedBtn) rpSpeedBtn.textContent = `${REPLAY_SPEEDS[replaySpeedIdx]}×`;
  const tkBtn = document.getElementById('rpTakeoverBtn');
  if (tkBtn) tkBtn.disabled = !!replayPlayer.world.winner;
}

function startReplay(replay) {
  const player = createReplayPlayer(replay);
  if (!player) return false;
  lockstep?.destroy?.();
  lockstep = null;
  lanRoomCode = null;
  lanLobby?.resetMatchFlag?.();
  replayRecorder = null;
  replayPlayer = player;
  replaySpeedIdx = 1;
  game.selection = new Set();
  lastFinishedReplay = replay;
  const cfg = replay.config;
  const mission = cfg.mission ? CAMPAIGN_MISSIONS[cfg.mission] : null;
  replayDialog?.close?.();
  document.getElementById('overlay')?.classList.add('hidden');
  bindWorldSubsystems(player.match, { mission, modeKey: cfg.modeKey, isReplay: true });
  renderReplayMarkers(replay);
  syncReplayBar();
  return true;
}

function takeOverReplay(preferredSide = null) {
  if (!replayPlayer || !world || world.winner) return false;
  const pickedSide = preferredSide || world.observerVision || null;
  const res = replayPlayer.takeCommand(pickedSide);
  if (!res) return false;
  replayPlayer = null;
  lastFinishedReplay = null;
  match = res.match;
  world = res.world;
  game.world = world;
  game.paused = false;
  game.selection = new Set();
  game.userPlay = true;
  input?.clearTabPool?.();
  input?.clearAimModes?.();
  replayRecorder = attachReplayRecorder(match, res.replayConfig, {
    seedCommands: res.priorCommands,
    seedTakeovers: res.priorTakeovers,
  });
  renderSaveSlots();
  const rpBar = document.getElementById('replayBar');
  if (rpBar) rpBar.hidden = true;
  document.body.classList.remove('observing');
  if (renderer) renderer.lastFogTick = -1;
  minimap?.setWorld?.(world);
  ui?.setWorld?.(world);
  if (onboarding) onboarding.world = world;
  const modeKey = res.replayConfig?.modeKey || 'classic';
  const mission = res.replayConfig?.mission ? CAMPAIGN_MISSIONS[res.replayConfig.mission] : null;
  ui?.setDiffBadgeContext?.({
    modeKey,
    isReplay: false,
    isLan: false,
    roomCode: null,
    mission,
    seatsLabel: describeSeats(world.seats),
  });
  ui?.refreshLanguage?.();
  const home = world.buildingsOf(res.side)[0] || world.unitsOf(res.side)[0];
  if (home) { camera.x = home.x; camera.y = home.y; game.userCam = true; }
  drama?.consumeEvents?.(world.events, world);
  sound?.play?.({ type: 'ready', kind: 'building' });
  syncDebugHandle(window.__dbg ? { ...window.__dbg, world, match, replayPlayer: null } : { world, game, camera, renderer, input, sound, ui, minimap, drama, onboarding, match, replayPlayer: null, lockstep, lanLobby });
  return true;
}

// V113: 战后结算「⚡ 回到转折点重战」— 一键回溯至战局转折点前 10 秒并无缝接管实战
function getRewindTurningPointInfo() {
  if (!lastFinishedReplay || !world || world.observing || world.replaying || lockstep) return null;
  return computeTurningPointRewindTick(world, lastFinishedReplay, 10);
}

function rewindToTurningPoint() {
  const info = getRewindTurningPointInfo();
  if (!info || !lastFinishedReplay) return false;
  const rep = lastFinishedReplay;
  const mySide = world?.localSide || null;
  if (!startReplay(rep) || !replayPlayer) return false;
  const prevWorld = replayPlayer.world;
  replayPlayer.seekToTick(info.tick);
  if (replayPlayer.world !== prevWorld) {
    match = replayPlayer.match;
    world = replayPlayer.world;
    game.world = world;
    renderer?.setWorld(world);
    minimap?.setWorld(world);
    if (input) input.world = world;
    if (ui) ui.setWorld ? ui.setWorld(world) : (ui.world = world);
    if (onboarding) onboarding.world = world;
    if (window.__dbg) {
      window.__dbg.world = world;
      window.__dbg.match = match;
    }
  }
  const ok = takeOverReplay(mySide);
  if (ok && world) {
    world.messages.push({
      side: world.localSide,
      text: isEn()
        ? `⚡ Rewound to ${info.clock} — rewrite the turning point!`
        : `⚡ 已回溯至 ${info.clock} 转折点前 — 改写战局！`,
      ttl: 150,
    });
  }
  return ok;
}

function renderReplayDialog() {
  if (!replayList) return;
  const en = isEn();
  const list = loadReplayLibrary();
  if (replayImportMsg) replayImportMsg.textContent = '';
  if (!list.length) {
    replayList.innerHTML = `<div class="rp-empty">${en ? 'No saved replays yet. Finish any skirmish, campaign, or survival match to record automatically!' : '暂无本地录像。打完任意一局遭遇战、战役或无尽生存后将自动归档，也可上方粘贴分享码观看！'}</div>`;
    return;
  }
  replayList.innerHTML = list.map(r => {
    const m = r.meta || {};
    const title = escapeHtml(`${locText(m.label || '战区对抗')} · ${m.clock || '00:00'}`);
    const sub = escapeHtml(`${en ? 'Kills' : '击毁'} ${Math.max(0, Number(m.kills) || 0)}${Number(m.wave) > 0 ? ` · ${en ? `Wave ${Number(m.wave)}` : `第 ${Number(m.wave)} 波`}` : ''} · ${Math.max(0, Number(m.cmdCount) || 0)} ${en ? 'cmds' : '指令'}`);
    return `<div class="rp-item" data-id="${escapeHtml(r.id)}"><div class="rp-item-meta"><b>${title}</b><small>${sub}</small></div>` +
      `<div class="rp-item-btns"><button type="button" class="rp-watch" data-act="watch">${en ? '▶ Watch' : '▶ 播放'}</button>` +
      `<button type="button" data-act="copy">${en ? 'Copy Code' : '分享码'}</button>` +
      `<button type="button" data-act="del">×</button></div></div>`;
  }).join('');
  for (const row of replayList.querySelectorAll('.rp-item[data-id]')) {
    const id = row.dataset.id;
    const item = list.find(x => x.id === id);
    row.querySelector('[data-act="watch"]').onclick = () => { sound?.unlock?.(); startReplay(item); };
    row.querySelector('[data-act="copy"]').onclick = () => copyReplayShareCode(item, replayImportMsg);
    row.querySelector('[data-act="del"]').onclick = () => { deleteReplayFromLibrary(id); renderReplayDialog(); };
  }
}

document.getElementById('replayBtn')?.addEventListener('click', () => { renderReplayDialog(); replayDialog?.showModal?.(); });
document.getElementById('closeReplay')?.addEventListener('click', () => replayDialog?.close?.());
document.getElementById('importReplayBtn')?.addEventListener('click', () => {
  const parsed = decodeReplayCode(replayCodeInput?.value || '');
  if (!parsed) {
    if (replayImportMsg) replayImportMsg.textContent = isEn() ? '⚠ Invalid FW1: replay code' : '⚠ 录像分享码格式无效（需以 FW1: 开头）';
    sound?.play?.({ type: 'error' });
    return;
  }
  saveReplayToLibrary(parsed);
  sound?.unlock?.();
  startReplay(parsed);
});
document.getElementById('rewindTurnBtn')?.addEventListener('click', () => { sound?.unlock?.(); rewindToTurningPoint(); });
document.getElementById('watchReplayBtn')?.addEventListener('click', () => { if (lastFinishedReplay) startReplay(lastFinishedReplay); });
document.getElementById('copyReplayBtn')?.addEventListener('click', () => { if (lastFinishedReplay) copyReplayShareCode(lastFinishedReplay); });
document.getElementById('exportPosterBtn')?.addEventListener('click', () => {
  if (!world) return;
  const replayCode = lastFinishedReplay ? encodeReplayCode(lastFinishedReplay) : '';
  exportBattlePosterPng(world, { en: isEn(), replayCode });
  sound?.play?.({ type: 'select', heavy: true });
  const btn = document.getElementById('exportPosterBtn');
  if (btn) {
    const prev = btn.textContent;
    btn.textContent = isEn() ? '✓ PNG EXPORTED' : '✓ 已导出战报 PNG';
    setTimeout(() => { btn.textContent = isEn() ? dict('en').exportPosterBtn : dict('zh').exportPosterBtn || prev; }, 2200);
  }
});
if (rpPlayBtn) rpPlayBtn.onclick = () => { game.paused = !game.paused; syncReplayBar(); };
if (rpSpeedBtn) rpSpeedBtn.onclick = () => { replaySpeedIdx = (replaySpeedIdx + 1) % REPLAY_SPEEDS.length; syncReplayBar(); };
if (rpPrevMark) rpPrevMark.onclick = () => { jumpReplayHighlight(-1); };
if (rpNextMark) rpNextMark.onclick = () => { jumpReplayHighlight(1); };
if (rpScrub) {
  rpScrub.oninput = () => { scrubbingReplay = true; };
  rpScrub.onchange = () => {
    scrubbingReplay = false;
    if (!replayPlayer) return;
    const targetTick = Math.round((Number(rpScrub.value) / 1000) * replayPlayer.endTick);
    const prevWorld = replayPlayer.world;
    replayPlayer.seekToTick(targetTick);
    if (replayPlayer.world !== prevWorld) {
      match = replayPlayer.match;
      world = replayPlayer.world;
      game.world = world;
      renderer?.setWorld(world);
      minimap?.setWorld(world);
      if (input) input.world = world;
      if (ui) ui.world = world;
      window.__dbg.world = world;
      window.__dbg.match = match;
    }
    syncReplayBar();
  };
}
document.getElementById('rpActionBtn')?.addEventListener('click', () => {
  if (!world) return;
  const hot = [...world.entities.values()].filter(e => !e.dead && e.targetId != null);
  const pick = hot[0] || world.unitsOf('enemy')[0] || world.unitsOf('player')[0];
  if (pick) { camera.x = pick.x; camera.y = pick.y; game.userCam = true; }
});
document.getElementById('rpTakeoverBtn')?.addEventListener('click', () => { takeOverReplay(); });
document.getElementById('rpCopyBtn')?.addEventListener('click', () => { if (replayPlayer) copyReplayShareCode(replayPlayer.replay); });
document.getElementById('rpExitBtn')?.addEventListener('click', () => location.assign(location.pathname));
game.startReplay = startReplay;
game.takeOverReplay = takeOverReplay;
game.getRewindTurningPointInfo = getRewindTurningPointInfo;
game.rewindToTurningPoint = rewindToTurningPoint;

const pendingLanTurns = [];
lanLobby = setupLanLobby({
  onMatchStart: payload => { sound?.unlock?.(); startLanMatch(payload); },
  onTurn: pkt => {
    if (lockstep) lockstep.deliverTurn(pkt);
    else pendingLanTurns.push(pkt);
  },
  onSyncStatus: info => {
    if (!info.ok && world) {
      world.messages.push({
        side: world.localSide,
        text: isEn() ? `⚠ LAN sync drift at tick ${info.tick}` : `⚠ 检测到帧同步偏差（tick ${info.tick}）`,
        ttl: 240,
      });
    }
  },
  onPauseSync: info => {
    game.paused = !!info.paused;
    if (world) {
      world.messages.push({
        side: world.localSide,
        text: isEn()
          ? (info.paused ? `⏸ ${info.by} paused the LAN match` : `▶ ${info.by} resumed the match`)
          : (info.paused ? `⏸ ${info.by} 暂停了联机对战` : `▶ ${info.by} 恢复了联机对战`),
        ttl: 140,
      });
    }
  },
  onChatInGame: msg => {
    if (world) {
      world.messages.push({ side: world.localSide, text: `💬 ${msg.from}: ${msg.text}`, ttl: 180 });
    }
  },
  onDisconnect: () => {
    if (lockstep && world && !world.winner) {
      updateLanHudBadge(document.getElementById('lanHudBadge'), {
        active: true, rttMs: null, waiting: false, syncOk: false, roomCode: lanRoomCode,
      });
      world.messages.push({
        side: world.localSide,
        text: isEn() ? '⚠ LAN connection lost — match paused waiting for host' : '⚠ 局域网连接已断开！当前对局已中断同步，请返回大厅重连',
        ttl: 360,
      });
    }
  },
});
const lanCodeParam = params.get('lan');
const lanWsParam = params.get('ws');
const p2pParam = params.get('p2p');
if (p2pParam && !isHeadless && !isDemo) {
  setTimeout(() => lanLobby?.autoJoinP2p?.(p2pParam), 120);
} else if (lanCodeParam && !isHeadless && !isDemo) {
  setTimeout(() => lanLobby?.autoJoinCode(lanCodeParam, lanWsParam), 120);
}

game.onToggleLang = (audition = true) => switchLanguage(null, audition);
const langBtn = document.getElementById('langBtn');
if (langBtn) langBtn.onclick = () => switchLanguage(null, true);
applyDomLanguage(getLang());
syncSoundButton();
refreshHelpManual(getLang(), game.keybinds);
syncCareerBadge();
renderDailyCard();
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
function syncResumeMeta() {
  const metaEl = document.getElementById('resumeMeta');
  if (!metaEl || !savedSnap) return;
  const modeDef = GAME_MODES[savedSnap.modeKey];
  const modeLabel = isEn()
    ? locModeName(savedSnap.modeKey, modeDef?.name ? locText(modeDef.name) : 'SAVED MATCH')
    : (savedSnap.meta?.label || modeDef?.name || '未完成战局');
  metaEl.textContent = `${modeLabel} · ${savedSnap.meta?.clock || '00:00'}`;
}
if (resumeBtn && savedSnap) {
  resumeBtn.hidden = false;
  syncResumeMeta();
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

      if (game.hitStop > 0 && !lockstep && !replayPlayer) {
        game.hitStop = Math.max(0, game.hitStop - dt);
      } else if (game.started && !game.paused) {
        if (replayPlayer) {
          acc += dt * REPLAY_SPEEDS[replaySpeedIdx];
          const step = 1 / TICK_RATE;
          let n = 0;
          while (acc >= step && n++ < 24) {
            if (!replayPlayer.step()) { game.paused = true; acc = 0; break; }
            acc -= step;
          }
          if (acc > step * 24) acc = 0;
          syncReplayBar();
        } else if (lockstep) {
          acc += dt;
          const step = 1 / TICK_RATE;
          let n = 0;
          while (acc >= step && n++ < 6) {
            const st = lockstep.stepTick();
            if (!st.advanced) {
              if (st.waiting) acc = 0;
              break;
            }
            acc -= step;
          }
          if (acc > step * 6) acc = 0;
          updateLanHudBadge(document.getElementById('lanHudBadge'), {
            active: true,
            rttMs: lanLobby?.client?.rttMs,
            waiting: lockstep.waiting,
            syncOk: lanLobby?.client?.syncOk !== false,
            roomCode: lanRoomCode,
          });
        } else {
          // PR #32 / V47 离线单人史诗慢动作余韵 + 主动 0.25x 战术子弹时间指挥模式（严限单人离线，绝不触碰联机/回放确定性）
          let slowMul = game.tacticalSlow ? 0.25 : 1;
          if (!game.tacticalSlow && game.slowMo > 0) {
            game.slowMo = Math.max(0, game.slowMo - dt);
            slowMul = 0.42 + 0.58 * (1 - game.slowMo / 0.58);
          }
          acc += dt * game.SPEEDS[game.speedIdx] * slowMul;
          const step = 1 / TICK_RATE;
          let n = 0;
          while (acc >= step && n++ < 12) { match.tick(); acc -= step; }
          if (acc > step * 12) acc = 0;
        }
      }

      input?.updateCamera(dt);

      // 清理已阵亡的选中实体
      for (const id of game.selection) {
        if (world.observing || world.replaying || world.entities.get(id)?.side !== world.localSide) game.selection.delete(id);
      }

      renderer?.render();
      minimap?.update(renderer);
      ui?.update();
      onboarding?.update();

      // 局内自动存盘（每 45 秒静默保存一次；联机/回放不写本地覆盖；分出胜负后自动清空旧存档）
      if (world && !isHeadless && !isDemo && !world.observing && !world.replaying && !lockstep) {
        if (world.winner) {
          if (lastAutoSaveTick >= 0) { clearSavedSnapshot(); lastAutoSaveTick = -1; }
        } else if (world.tickCount - lastAutoSaveTick >= 45 * TICK_RATE) {
          lastAutoSaveTick = world.tickCount;
          quickSaveMatch(true);
        }
      }

      // 音频与战场戏剧播报：先按战争迷雾过滤敌方空间事件，杜绝听声辩位透视黑雾！
      if (sound && world) {
        sound.setSuspended(game.paused || document.visibilityState === 'hidden');
        if (world.winner) sound.musicPaused = true; // 胜负已分：战斗配乐淡出，把舞台留给胜负 jingle
        drama?.consumeEvents(world.events, world);
        drama?.update(dt);
        const evVisible = ev => {
          if (hasFullVision(world)) return true;
          if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return true;
          if (ev.side && world.allied(world.localSide, ev.side)) return true;
          const globalTypes = new Set(['superLaunch', 'superHit', 'siren', 'underAttack', 'bossAlert', 'bossPhase2', 'thunder', 'weatherShift', 'eva', 'dramaBanner', 'objective', 'win', 'lose']);
          if (globalTypes.has(ev.type)) return true;
          const tx = Math.floor(ev.x), ty = Math.floor(ev.y);
          return world.inBounds(tx, ty) && world.fog[world.idx(tx, ty)] === 2;
        };
        const visibleEvents = world.events.filter(evVisible);
        if (renderer?.livingActors && visibleEvents.length) {
          const lctx = renderer.livingContext(sound);
          for (const ev of visibleEvents) {
            if (ev.type === 'hijack' || ev.type === 'capture') {
              renderer.livingActors.dispatchEvent({ type: ev.type, x: ev.x ?? camera.x, z: ev.y ?? camera.y, radius: 18 }, lctx);
            } else if (ev.type === 'underAttack') {
              renderer.livingActors.dispatchEvent({ type: 'underAttack', x: ev.x ?? camera.x, z: ev.y ?? camera.y, radius: 18 }, lctx);
            } else if (ev.type === 'ready' && Number.isFinite(ev.x)) {
              renderer.livingActors.dispatchEvent({ type: 'ready', x: ev.x, z: ev.y, radius: 4 }, lctx);
            } else if (ev.type === 'shot' && Number.isFinite(ev.x)) {
              renderer.livingActors.dispatchEvent({ type: 'shot', x: ev.x, z: ev.y, radius: 10 }, lctx);
            }
          }
        }
        if (renderer?.scenic?.pendingThunder) {
          visibleEvents.push({ type: 'thunder', ...renderer.scenic.pendingThunder });
          renderer.scenic.pendingThunder = null;
        }
        const me = world.localSide;
        const hasBossFoe = [...world.entities.values()].some(e =>
          !e.dead && e.kind === 'unit' && world.hostile(me, e.side) && ['kirov', 'apoc', 'carrier', 'titan'].includes(e.type)
          && (world.observing || world.replaying || visibleToPlayer(world, e)));
        const riftClimax = !!(world.rift && Math.max(...Object.values(world.rift.score || { a: 0 })) >= world.rift.goal * 0.6);
        const survBoss = !!(world.mode?.survival && world.survivalState?.isBoss && world.survivalState?.phase === 'active');
        const musicTheme = (world.mode?.apex || world.campaignState?.missionId === 'orbital_endgame' || world.campaignState?.missionId === 'arctic_citadel' || world.strikeAlarm || hasBossFoe || riftClimax || survBoss)
          ? 'boss'
          : (world.sides[me].faction === 'enemy' ? 'soviet' : 'allied');
        sound.drain(visibleEvents, camera);
        sound.update(dt, {
          mapType: world.mapType,
          tod: renderer?.scenic?.tod || 'day',
          weather: renderer?.scenic?.weather || 'clear',
          cam: camera,
          waterfalls: renderer?.scenic?.waterfalls,
          musicTheme,
        });
        for (const e of world.events) {
          if (e.unitId != null && e.followId != null) {
            input?.autoAssignReinforcement?.(e.unitId, e.followId);
          }
          if (e.type === 'streak') {
            ui?.showStreak(e.label, e.sub, e.tier);
          }
          if (e.type === 'underAttack') {
            game.alertTtl = 2.2;
            game.vignette = Math.min(1, game.vignette + 0.55);
          }
          if (((e.type === 'boom' && e.epic) || e.type === 'superHit' || (e.type === 'fuelBlast' && e.chain)) && !lockstep && !replayPlayer) {
            const dCam = Math.hypot((e.x ?? camera.x) - camera.x, (e.y ?? camera.y) - camera.y);
            if (dCam < camera.dist * 1.15) {
              game.hitStop = Math.max(game.hitStop || 0, e.type === 'superHit' ? 0.07 : 0.055);
              renderer?.triggerImpactPunch?.(e.type === 'superHit' ? 1.15 : 0.8);
              if (!isHeadless && (now - (game.lastSlowMoAt || 0)) > 11000) {
                game.lastSlowMoAt = now;
                game.slowMo = 0.58;
              }
            }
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
        const low = !!world && !world.observing && !!world.power[world.localSide]?.low && game.started && !world.winner;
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

  // 切到后台标签自动暂停（单人局避免基地被 AI 偷家；联机锁步局不可本地私自暂停）
  document.addEventListener('visibilitychange', () => {
    if (lockstep) return;
    if (document.visibilityState === 'hidden') {
      if (game.started && !game.paused) {
        game.hitStop = 0;
        game.paused = true;
        autoPaused = true;
      }
    } else if (autoPaused) {
      game.paused = false;
      autoPaused = false;
    }
  });
}

// 调试句柄（V205: 联机锁步与非本地生产环境自动隐藏）
if (!game.started) syncDebugHandle({ world, game, camera, renderer, input, sound, ui, ai: null, commanders: [], match, lanLobby });
