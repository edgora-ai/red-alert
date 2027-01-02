// L4 Composition Root & Fixed-Timestep Main Loop
// Wires L4 app-shell controllers (`src/app/*`), L4 subsystems (`sim/render/audio`), and fixed-step frame pump.
// Robustness: start button wired first; frame/subsystem errors stay visible and never freeze silently.

import { TICK_RATE, GAME_MODES, resolveModeKey } from './config.js';
import { createFixedStepAccumulator } from './engine/gameLoop.js';
import { createMatch } from './sim/match.js';
import { CAMPAIGN_MISSIONS } from './sim/campaign.js';
import { archiveMissionOutcome } from './sim/campaignCarry.js';
import { clearSavedSnapshot } from './sim/snapshot.js';
import { attachReplayRecorder, saveReplayToLibrary } from './sim/replay.js';
import { createLockstepController } from './sim/lockstep.js';
import { totalTalentPoints } from './sim/talents.js';
import { formatMutatorLabels } from './sim/mutators.js';
import { loadCareer, loadCampaignProfile, saveCampaignProfile } from './meta/progression.js';
import { presetSeats } from './sim/roster.js';
import { visibleToPlayer, hasFullVision } from './sim/visibility.js';
import { describeSeats } from './ui/lobby.js';
import { setupLanLobby, updateLanHudBadge } from './ui/lanLobby.js';
import { setupArenaLobby } from './ui/arenaLobby.js';
import { Renderer } from './render/renderer.js';
import { DramaHUD } from './ui/drama.js';
import { OnboardingCoach } from './ui/onboarding.js';
import { Minimap } from './ui/minimap.js';
import { Input } from './input/input.js';
import { UI } from './ui/ui.js';
import { showDeployment } from './render/deployment.js';
import { waitTerrainAssets } from './render/terrain.js';
import { preloadModels } from './render/assetLoader.js';
import { getQualityPreset, resolveQualityTier, loadUserSettings, saveUserSettings } from './data/platformSettings.js';
import { applyDomLanguage, dict, getLang, isEn, locText, refreshHelpManual, setLang } from './i18n/i18n.js';
import { loadKeybinds } from './input/keybinds.js';
import { saveLobbyPrefs } from './app/lobbyPrefs.js';
import { Sound } from './audio/audio.js';
import { createSaveController } from './app/saveController.js';
import { createTechTreeController } from './app/techTreeModal.js';
import { createCareerController, createKeybindsController } from './app/careerAndKeybinds.js';
import { createReplayController } from './app/replayController.js';
import { createArenaController } from './app/arenaController.js';
import { createLobbyShell } from './app/lobbyShell.js';
import { createMobileShell } from './app/mobileShell.js';

const GLOBAL_SOUND_EVENTS = new Set([
  'superLaunch', 'superHit', 'siren', 'underAttack', 'bossAlert', 'bossPhase', 'bossInterrupt', 'kirovAlert',
  'thunder', 'weatherShift', 'eva', 'dramaBanner', 'objective', 'win', 'lose',
]);
const BOSS_MUSIC_TYPES = new Set(['kirov', 'apoc', 'carrier', 'titan', 'volkov', 'gunship']);

const params = new URLSearchParams(location.search);
const isDemo = params.has('demo');
const isHeadless = params.has('ff') || params.has('lowfx');
const canvas = document.getElementById('game');
const seedParam = parseInt(params.get('seed') || '0', 10);
const startEl = document.getElementById('start');
const startBtn = document.getElementById('startBtn');

const camera = { x: 48, y: 48, dist: 24, yaw: 0.45 };
const game = {
  world: null, selection: new Set(), markers: [], selectBox: null, mouseTile: null,
  started: false, paused: false,
  SPEEDS: [0.5, 1, 2, 4], speedIdx: 1,
  diff: params.get('diff') || 'normal',
  userCam: false, userPlay: false,
  alertTtl: 0, vignette: 0,
};

function showFatal(msg) {
  const tip = document.getElementById('fatalTip');
  if (!tip) return;
  const en = isEn();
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

const pendingLanTurns = [];

const app = {
  params, isDemo, isHeadless, canvas, seedParam, camera, game,
  world: null, match: null, renderer: null, input: null, ui: null, sound: null,
  minimap: null, drama: null, onboarding: null,
  lastAutoSaveTick: 0,
  replayRecorder: null, lastFinishedReplay: null, replayPlayer: null,
  lockstep: null, lanRoomCode: null, lanLobby: null,
  arena: null, arenaLobby: null,
  activeDailyChallenge: null,
  closeDeployment: null,
  showFatal, syncDebugHandle, bindWorldSubsystems, startGame, startLanMatch,
  saves: null, techTree: null, career: null, keybinds: null, replay: null, lobbyShell: null,
};

try {
  app.sound = new Sound();
  const prefs = loadUserSettings();
  const langParam = params.get('lang');
  const initLang = (langParam === 'en' || langParam === 'zh') ? langParam : (prefs.lang || 'zh');
  setLang(initLang);
  app.sound.setLang(initLang);
  app.sound.voiceEnabled = prefs.voice !== false;
  game.edgeScroll = prefs.edgeScroll !== false;
  game.camSpeed = prefs.camSpeed ?? 1.0;
  game.keybinds = loadKeybinds();
} catch (e) { showFatal(e.message); console.error(e); }

function frameRift() {
  const c = (typeof document !== 'undefined' && document.getElementById('game')) || app.canvas || canvas;
  const aspect = (c?.clientWidth || 1) / Math.max(1, c?.clientHeight || 1);
  camera.dist = Math.max(15.5, Math.min(34, 15 / aspect));
  camera.yaw = aspect < 0.9 ? -0.52 : 0.39;
}

// V205: 联机锁步对局与公网生产环境自动屏蔽 window.__dbg，防止篡改 world/credits 或窥视战争迷雾
function canExposeDebugHandle() {
  const lockstep = app.lockstep;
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

game.onReopenOnboarding = () => app.onboarding?.start();
game.onToggleSlowMo = () => {
  const w = app.world;
  if (!w || w.winner || w.observing || w.replaying || app.lockstep || app.arena?.active) return false;
  game.tacticalSlow = !game.tacticalSlow;
  document.body?.classList?.toggle('tactical-slow', game.tacticalSlow);
  app.sound?.setTacticalSlow?.(game.tacticalSlow);
  app.ui?.updateSlowMoHud?.();
  return game.tacticalSlow;
};
document.getElementById('slowMoBtn')?.addEventListener('click', () => game.onToggleSlowMo?.());

game.onMatchEnded = () => {
  game.tacticalSlow = false;
  document.body?.classList?.remove('tactical-slow');
  app.sound?.setTacticalSlow?.(false, true);
  const w = app.world;
  if (w?.mode?.campaign && w.campaignState && !w.replaying && !w._campaignArchived && !isHeadless && !isDemo) {
    w._campaignArchived = true;
    const won = w.winner === w.teamOf(w.humanSide || w.localSide);
    const archived = archiveMissionOutcome(w.campaignProfile || loadCampaignProfile(), w, w.campaignState.missionId, won);
    w.campaignProfile = archived;
    saveCampaignProfile(archived);
    app.career?.renderCampaignDossier();
  }
  if (app.lockstep) {
    app.lanLobby?.client?.sendMatchEnd?.(!w?.winner);
    app.lanLobby?.resetMatchFlag?.();
  }
  if (!app.replayRecorder || w?.replaying) return app.lastFinishedReplay;
  app.replayRecorder.stop();
  app.lastFinishedReplay = app.replayRecorder.finalize();
  if (!isHeadless && !isDemo) saveReplayToLibrary(app.lastFinishedReplay);
  app.replayRecorder = null;
  return app.lastFinishedReplay;
};

// 开局（支持全新开局、存档快照恢复或确定性录像回放）：构建/接管世界并换绑全部子系统
function bindWorldSubsystems(targetMatch, { restored = null, mission = null, modeKey = 'classic', isReplay = false, isLan = false, roomCode = null } = {}) {
  app.match = targetMatch;
  app.world = targetMatch.world;
  app.stepper?.reset?.();
  const world = app.world;
  app.lastAutoSaveTick = world.tickCount;
  const { commanders } = targetMatch;
  const ai = commanders[0];
  app.closeDeployment?.();
  app.closeDeployment = null;
  game.world = world;
  game.isLan = !!isLan;
  game.onTogglePause = isLan ? () => app.lanLobby?.client?.sendPause(!game.paused) : null;
  Object.assign(game, {
    paused: false, tacticalSlow: false, blinkTarget: false, novaTarget: false, superTargeting: false, powerTarget: null, mouseTile: null, selectBox: null,
    smartIntent: null, alertTtl: 0, vignette: 0, userCam: false, userPlay: false, speedIdx: 1,
    _musicTheme: null, _musicThemeHold: 0,
    // V203: 重开/读档/切回放时彻底清空上一局悬停聚光、坐标信标、英雄技能预览与微操拖拽残留
    hoverId: null, hoverHudIds: null, hoverCoordBeacon: null, hoverHeroSkill: false, aimCursor: false,
    hitStop: 0, slowMo: 0, formationDrag: null, attackMove: false, forceFire: false,
    rallyAim: false, beaconAim: false, unloadAim: false, abilityAim: null, unitSkillAim: null,
  });
  document.body?.classList?.remove('tactical-slow');
  app.sound?.setTacticalSlow?.(false, true);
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
    camera.dist = (world.observing || isReplay || app.mobileShell?.isTouchUi) ? 28 : 21; camera.yaw = 0.45;
  }

  const liveCanvas = (typeof document !== 'undefined' && document.getElementById('game')) || canvas;
  app.canvas = liveCanvas;
  app.mobileShell?.resetMatchState?.(!!restored);
  try {
    if (app.renderer) app.renderer.setWorld(world);
    else app.renderer = new Renderer(liveCanvas, world, camera, game);
    if (app.renderer) app.renderer.sound = app.sound;
    if (app.sound) app.sound.humanSide = world.localSide;
    const todParam = params.get('tod') || world.dailyChallenge?.tod || mission?.tod;
    if (todParam) app.renderer?.setTimeOfDay?.(todParam, !!params.get('tod'));
    const weatherParam = params.get('weather') || world.dailyChallenge?.weather || mission?.weather;
    if (weatherParam) app.renderer?.setWeather?.(weatherParam, !!params.get('weather'));
  } catch (e) { showFatal(e.message); console.error(e); }

  try {
    if (app.minimap) app.minimap.setWorld(world);
    else app.minimap = new Minimap(document.getElementById('minimap'), world, camera, game);
    game.minimap = app.minimap;
    game.renderer = app.renderer;
    app.stopDemo?.();
    app.stopDemo = null;
    app.input?.destroy();
    app.ui?.destroy();
    app.input = new Input(game, liveCanvas, world, camera, app.sound, app.renderer);
    app.ui = new UI(game, world, app.sound, app.renderer, app.input);
    if (!app.drama) app.drama = new DramaHUD(app.renderer);
    else { app.drama.setRenderer(app.renderer); app.drama.reset(); }
    app.drama.onFocus = (x, y) => {
      if (!app.world) return;
      camera.x = Math.max(2, Math.min(app.world.w - 2, x));
      camera.y = Math.max(2, Math.min(app.world.h - 2, y));
      app.renderer?.cancelCameraFocus?.();
      game.userCam = true;
      app.minimap?.pingFocus?.(x, y, '#ffd866');
      app.sound?.play?.({ type: 'cameraFocus', x, y });
    };
    app.drama.onHoverCoord = coord => { game.hoverCoordBeacon = coord; };
    if (app.renderer) app.renderer.drama = app.drama;
    app.onboarding?.destroy?.();
    app.onboarding = new OnboardingCoach(game, world, {
      force: !isReplay && params.has('onboard'),
      enabled: !isReplay && ((!isHeadless && !isDemo && !restored) || params.has('onboard')),
    });
    app.ui.bindSuper(() => app.input.startSuperTarget());
    app.minimap.bindCmd((x, y, queued, matchSpeed, forceAttackMove = false) => {
      if (app.world.replaying) return;
      game.userPlay = true;
      if (forceAttackMove) {
        app.input.minimapQuickAttackMove(x, y, queued, matchSpeed);
        app.minimap.pingFocus?.(x, y, '#ff6852');
      } else {
        app.input.rightCommand(x, y, queued, matchSpeed);
      }
    });
    app.minimap.bindLeftAction((x, y, mods) => app.input.minimapLeftCommand(x, y, mods));
  } catch (e) {
    showFatal(e.message);
    console.error(e);
  }
  if (app.input) app.input.world = world;
  if (app.ui) app.ui.world = world;
  if (app.sound?.musicPaused) { app.sound.musicPaused = false; app.sound.applyVolumes(); }
  syncDebugHandle({
    world, game, camera, renderer: app.renderer, input: app.input, sound: app.sound,
    ui: app.ui, minimap: app.minimap, drama: app.drama, onboarding: app.onboarding,
    ai, commanders, match: app.match, replayPlayer: app.replayPlayer, lockstep: app.lockstep, lanLobby: app.lanLobby,
  });
  if (app.ui) {
    app.ui.setDiffBadgeContext({
      modeKey, isReplay, isLan, roomCode, mission, seatsLabel: describeSeats(world.seats),
    });
  }
  updateLanHudBadge(document.getElementById('lanHudBadge'), {
    active: !!isLan, rttMs: app.lanLobby?.client?.rttMs, waiting: false, syncOk: true, roomCode,
  });
  if (mission && restored && world.campaignState) {
    const cs = world.campaignState;
    app.drama?.setObjective(cs.act, cs.name, cs.stage, cs.total, cs.objective, cs.bonus?.text, cs.bonus?.done);
  }
  if (restored) {
    if (world.tod) app.renderer?.setTimeOfDay?.(world.tod);
    if (world.weather) app.renderer?.setWeather?.(world.weather);
  }
  app.saves?.renderSaveSlots();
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
  app.arena?.stop?.();
  app.lockstep?.destroy?.();
  app.lockstep = null;
  app.replayPlayer = null;
  app.lastFinishedReplay = null;
  app.activeDailyChallenge = null;
  app.lanRoomCode = roomCode || '';
  const resolvedSeed = seed ?? config.seed;
  const resolvedSeats = seats ?? config.seats;
  const modeKey = resolveModeKey(config.modeKey || 'classic');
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
  // 先挂录像再挂锁步；deferInitialFlush 杜绝 P2P/同帧回环在 lockstep 尚未赋值前就回推 Turn 2 导致卡死
  app.replayRecorder = attachReplayRecorder(builtMatch, { ...config, seed: resolvedSeed, seats: resolvedSeats, modeKey, allowMultiHuman: true });
  app.lockstep = createLockstepController({
    match: builtMatch,
    localSide,
    deferInitialFlush: true,
    sendTurn: payload => app.lanLobby?.client?.sendTurn(payload),
    onTakeover: (side, seat) => {
      app.replayRecorder?.recordTakeover?.(side);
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
    for (const pkt of pendingLanTurns.splice(0)) app.lockstep.deliverTurn(pkt);
  }
  app.lockstep.flushInitial();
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
    if (app.input) {
      app.input.groups = {};
      if (tanks.length) app.input.groups['1'] = tanks;
      if (infs.length) app.input.groups['2'] = infs;
    }
  } catch { /* ignore */ }
}

function startGame(restored = null, { dailyChallenge = null } = {}) {
  app.arena?.stop?.();
  if (app.lockstep || game.isLan) app.lanLobby?.client?.sendMatchEnd?.(!app.world?.winner);
  app.lockstep?.destroy?.();
  app.lockstep = null;
  pendingLanTurns.length = 0;
  app.lanRoomCode = null;
  app.lanLobby?.resetMatchFlag?.();
  app.replayPlayer = null;
  app.lastFinishedReplay = null;
  app.activeDailyChallenge = dailyChallenge || restored?.match?.world?.dailyChallenge || null;
  const lobby = app.lobbyShell.lobby;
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
    seats = presetSeats(2, false, dailyChallenge ? 'normal' : diffSel, false);
    const chosenFaction = dailyChallenge ? dailyChallenge.faction : humanSeat?.faction;
    if (chosenFaction === 'enemy') { seats[0].faction = 'enemy'; seats[1].faction = 'player'; }
  }
  const limitVal = (mission || mode.survival) ? 0 : lobby.limit;
  const careerSnap = dailyChallenge ? null : loadCareer();
  const metaAllowed = !!(careerSnap && !careerSnap.fairMode);
  const careerTalents = metaAllowed ? (careerSnap.talents || null) : null;
  const appliedTalents = careerTalents && totalTalentPoints(careerTalents) > 0 ? careerTalents : null;
  const talentMeta = metaAllowed && (careerSnap.activeKeystone || careerSnap.meritUnlocks?.length)
    ? { keystone: careerSnap.activeKeystone, unlocks: careerSnap.meritUnlocks }
    : null;
  const campaignProfile = (mission && !dailyChallenge && !isHeadless && !isDemo) ? loadCampaignProfile() : null;
  const activeDoc = (!dailyChallenge && !mode.campaign && (!isHeadless || !!params.get('doctrine')) && !isDemo)
    ? app.lobbyShell.getSelectedDoctrine()
    : null;

  const builtMatch = restored?.match ?? createMatch({
    seed, map: mapKey, mode, fund, graceMul, seats, limit: limitVal, mission: mission?.id,
    dailyChallenge: dailyChallenge || null,
    talents: appliedTalents,
    talentMeta,
    campaignProfile,
    doctrine: activeDoc,
    mutators: selectedMutators,
  });
  app.replayRecorder = (!restored && !builtMatch.world.observing)
    ? attachReplayRecorder(builtMatch, {
      seed, map: mapKey, modeKey, fund, graceMul, limit: limitVal, mission: mission?.id,
      dailyChallenge: dailyChallenge || null,
      talents: appliedTalents,
      talentMeta,
      campaignProfile,
      doctrine: activeDoc,
      mutators: selectedMutators,
    })
    : null;
  game.diff = diffSel;
  if (!restored && !dailyChallenge && !isDemo && !isHeadless) {
    saveLobbyPrefs({
      mode: modeKey, map: mapKey, diff: diffSel, fund: String(fund), grace: String(graceMul),
      faction: humanSeat?.faction === 'enemy' ? 'enemy' : 'player',
      rival: document.querySelector('.rival-btn[data-rival].active')?.dataset.rival || 'auto',
      mutators: selectedMutators,
    });
  }
  const { ai } = bindWorldSubsystems(builtMatch, { restored, mission, modeKey, isReplay: false });
  const world = app.world;
  if (world.observing || restored) return;
  const mob = !!app.mobileShell?.isTouchUi;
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
        ? (mob ? '⚔ APEX MECHS! Flagships dropped — tap Ult for Hero skills; Superweapons unlock in 45s!' : '⚔ APEX MECHS! Flagships dropped — press [W] for Hero Ultimates; Superweapons unlock in 45s!')
        : (mob ? '⚔ 机甲决战！旗舰编队已轨道空降：选中后点底部「大招」释放终极技，45s 后超武解禁！' : '⚔ 机甲决战！旗舰编队已轨道空降：按 W 释放泰坦/天启/航母大招，45s 后天基离子炮 / 战术核弹解禁！'),
      ttl: 460,
    });
  } else {
    const msg = world.rift
      ? (mob ? (isEn() ? 'Tap Rally to move into Rift · Hold solo for +1 pt/s, first to 75 wins!' : '点底部「集结」进圈 · 独占每秒得 1 分，先到 75 分获胜')
        : (isEn() ? 'Press [U] to Rally to Rift · Hold solo for +1 pt/s, first to 75 wins!' : '按 U 集结进圈 · 独占每秒得 1 分，先到 75 分获胜'))
      : (mob ? (isEn() ? 'Commander: Tap Build to place a Power Plant, Barracks & Harvesters!' : '指挥官：点右下角「建造」起电厂、兵营与矿车，迅速扩张采矿线！')
        : (isEn() ? 'Commander: Build a Power Plant, Barracks & Harvesters to expand! (B/N/C/K switch tabs)' : '指挥官：建造发电厂，再建兵营与矿车，扩张采矿线！（B/N/C/K 切换建造页）'));
    world.messages.push({ side: 'player', text: msg, ttl: 420 });
  }
  if (world.mutators?.length && !world.dailyChallenge) {
    const label = formatMutatorLabels(world.mutators, isEn());
    world.messages.push({
      side: world.localSide,
      text: isEn() ? `🧪 Active Mutators: ${label} · Seed #${world.seed}` : `🧪 已启用变异规则：${label} · 种子 #${world.seed}`,
      ttl: 420,
    });
  }
  try {
    if (app.input) {
      if (restored?.groups) {
        app.input.groups = {};
        for (const [k, ids] of Object.entries(restored.groups)) {
          if (Array.isArray(ids) && ids.length) app.input.groups[k] = [...ids];
        }
      } else {
        const tanks = world.unitsOf('player').filter(u => u.type === 'cheetah' || u.type === 'tyrant').map(u => u.id);
        const infs = world.unitsOf('player').filter(u => u.type === 'rifle' || u.type === 'rocket').map(u => u.id);
        app.input.groups = {};
        if (tanks.length) app.input.groups['1'] = tanks;
        if (infs.length) app.input.groups['2'] = infs;
      }
      if (restored?.camBookmarks) {
        app.input.camBookmarks = {};
        for (const [k, bm] of Object.entries(restored.camBookmarks)) {
          if (bm && Number.isFinite(bm.x) && Number.isFinite(bm.y)) app.input.camBookmarks[k] = { x: bm.x, y: bm.y };
        }
        game.camBookmarks = app.input.camBookmarks;
      }
      if (app.ui) { app.ui.lastGroupKey = ''; app.ui.updateGroupBar?.(); }
    }
  } catch { /* 编组失败不挡开局 */ }
  if (isDemo) {
    import('./app/demo.js').then(m => {
      app.stopDemo?.();
      app.stopDemo = m.startDemo({ world, game, camera, ai });
    }).catch(e => showFatal(e.message));
  }
}

window.__restartGame = () => {
  try {
    startGame(null, { dailyChallenge: app.activeDailyChallenge });
  } catch (e) { showFatal(e.message); console.error(e); }
};
app.showDeployment = showDeployment;
app.clearLanPending = () => { pendingLanTurns.length = 0; };

// 装配五大 L4 应用壳层控制器（单向无环依赖）
app.saves = createSaveController(app);
app.techTree = createTechTreeController(app);
app.lobbyShell = createLobbyShell(app);
app.career = createCareerController(app);
app.keybinds = createKeybindsController(app);
app.replay = createReplayController(app);
app.arena = createArenaController(app);
app.mobileShell = createMobileShell(app);
app.arenaLobby = setupArenaLobby({
  onEnterMatch: opts => { app.sound?.unlock?.(); app.arena.joinMatch(opts); },
});
app.lobbyShell.hydrateFromPrefsAndUrl();

app.lanLobby = setupLanLobby({
  onMatchStart: payload => { app.sound?.unlock?.(); startLanMatch(payload); },
  onTurn: pkt => {
    if (app.lockstep) app.lockstep.deliverTurn(pkt);
    else pendingLanTurns.push(pkt);
  },
  onSyncStatus: info => {
    if (!info.ok && app.world) {
      app.world.messages.push({
        side: app.world.localSide,
        text: isEn() ? `⚠ LAN sync drift at tick ${info.tick}` : `⚠ 检测到帧同步偏差（tick ${info.tick}）`,
        ttl: 240,
      });
    }
  },
  onPauseSync: info => {
    game.paused = !!info.paused;
    if (app.world) {
      app.world.messages.push({
        side: app.world.localSide,
        text: isEn()
          ? (info.paused ? `⏸ ${info.by} paused the LAN match` : `▶ ${info.by} resumed the match`)
          : (info.paused ? `⏸ ${info.by} 暂停了联机对战` : `▶ ${info.by} 恢复了联机对战`),
        ttl: 140,
      });
    }
  },
  onChatInGame: msg => {
    if (app.world) app.world.messages.push({ side: app.world.localSide, text: `💬 ${msg.from}: ${msg.text}`, ttl: 180 });
  },
  onDisconnect: () => {
    if (app.lockstep && app.world && !app.world.winner) {
      updateLanHudBadge(document.getElementById('lanHudBadge'), {
        active: true, rttMs: null, waiting: false, syncOk: false, roomCode: app.lanRoomCode,
      });
      app.world.messages.push({
        side: app.world.localSide,
        text: isEn() ? '⚠ LAN connection lost — match paused waiting for host' : '⚠ 局域网连接已断开！当前对局已中断同步，请返回大厅重连',
        ttl: 360,
      });
    }
  },
});

const lanCodeParam = params.get('lan');
const lanWsParam = params.get('ws');
const p2pParam = params.get('p2p');
const arenaMatchParam = params.get('arena');
const arenaLiveParam = params.get('live') === '1' || params.get('live') === 'true';
const arenaSeatParam = params.get('seat') || 'spectator';
const arenaUrlParam = params.get('arenaUrl');
const arenaBroadcastParam = params.has('broadcast') ? (params.get('broadcast') === '1' || params.get('broadcast') === 'true') : arenaLiveParam;
const arenaAutoNextParam = params.has('autonext') ? (params.get('autonext') === '1' || params.get('autonext') === 'true') : arenaLiveParam;
if (arenaLiveParam && !isHeadless && !isDemo) {
  setTimeout(() => app.arena?.joinLiveChannel?.({ broadcast: arenaBroadcastParam, autoNext: arenaAutoNextParam, ...(arenaUrlParam ? { baseUrl: arenaUrlParam } : {}) }), 150);
} else if (arenaMatchParam && !isHeadless && !isDemo) {
  setTimeout(() => {
    app.sound?.unlock?.();
    app.arena?.joinMatch({
      matchId: arenaMatchParam,
      seat: arenaSeatParam,
      broadcast: arenaBroadcastParam,
      autoNext: arenaAutoNextParam,
      ...(arenaUrlParam ? { baseUrl: arenaUrlParam } : {}),
    });
  }, 120);
} else if (p2pParam && !isHeadless && !isDemo) {
  setTimeout(() => app.lanLobby?.autoJoinP2p?.(p2pParam), 120);
} else if (lanCodeParam && !isHeadless && !isDemo) {
  setTimeout(() => app.lanLobby?.autoJoinCode(lanCodeParam, lanWsParam), 120);
}

function switchLanguage(nextLang = null, audition = false) {
  const lang = nextLang || (getLang() === 'zh' ? 'en' : 'zh');
  applyDomLanguage(lang);
  if (app.mobileShell?.isTouchUi) { if (!document.getElementById('helpPanel')?.classList.contains('hidden')) app.mobileShell.openMobileHelp(); }
  else refreshHelpManual(lang, game.keybinds);
  saveUserSettings({ lang });
  app.sound?.setLang?.(lang);
  app.career.syncCareerBadge();
  app.lobbyShell.syncSoundButton();
  app.saves.syncResumeMeta();
  app.saves.renderSaveSlots();
  app.career.renderDailyCard();
  app.career.renderCampaignDossier();
  if (app.career.isDialogOpen()) app.career.renderCareerDialog();
  if (app.keybinds.isDialogOpen()) app.keybinds.renderKeybindGrid();
  if (app.replay.isDialogOpen()) app.replay.renderReplayDialog();
  if (app.replayPlayer) app.replay.renderReplayMarkers(app.replayPlayer.replay);
  if (document.getElementById('lanDialog')?.open) app.lanLobby?.refresh?.();
  if (document.getElementById('arenaDialog')?.open) app.arenaLobby?.refresh?.();
  app.arena?.refreshLanguage?.();
  app.lobbyShell.updateRules();
  app.ui?.refreshLanguage?.();
  app.drama?.refreshLanguage?.();
  app.techTree.refreshIfOpen();
  if (app.onboarding?.active) app.onboarding.renderStep();
  const preloadText = document.getElementById('preloadText');
  if (preloadText && document.getElementById('preloadStatus')?.classList.contains('ready')) {
    preloadText.textContent = dict().preloadReady;
  }
  const preloadQuality = document.getElementById('preloadQuality');
  if (preloadQuality) preloadQuality.textContent = dict().qualityBtns[resolveQualityTier()] || getQualityPreset(resolveQualityTier()).label;
  if (audition && app.sound) {
    app.sound.unlock();
    app.sound.playVoice('tank_sel', { urgent: true });
  }
}

game.onToggleLang = (audition = true) => switchLanguage(null, audition);
const langBtn = document.getElementById('langBtn');
if (langBtn) langBtn.onclick = () => switchLanguage(null, true);
applyDomLanguage(getLang());
app.lobbyShell.syncSoundButton();
refreshHelpManual(getLang(), game.keybinds);
app.career.syncCareerBadge();
app.career.renderDailyCard();
app.lobbyShell.updateRules();

startBtn.onclick = e => {
  try {
    if (e.isTrusted) app.sound?.unlock();
    startGame();
  } catch (err) { showFatal(err.message); console.error(err); }
};

if (isHeadless || isDemo) startBtn.click();
else if (!arenaMatchParam && !arenaLiveParam) {
  try {
    app.closeDeployment = showDeployment();
    const humanSeat = app.lobbyShell.lobby.seats.find(seat => seat.role === 'human') ?? app.lobbyShell.lobby.seats[0];
    app.lobbyShell.syncShowcaseUI(humanSeat?.faction === 'enemy' ? 'enemy' : 'player');
  } catch (e) { console.warn('机库预览不可用', e); }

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
  // Defer heavy asset preloads slightly after first lobby paint so 3D hangar opens smoothly without freezing
  const kickPreload = () => {
    Promise.all([
      waitTerrainAssets((done, total) => setPreload(done, total, done >= total)),
      preloadModels(),
    ]).then(() => setPreload(1, 1, true)).catch(() => setPreload(1, 1, true));
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(kickPreload, { timeout: 350 });
  else setTimeout(kickPreload, 120);

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !window.AndroidNative
    && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

window.addEventListener('resize', () => {
  if (app.world?.rift && !game.userCam) frameRift();
  app.renderer?.resize();
});

// Global first-gesture WebAudio unlock so direct URL spectate/broadcast links (?arena=...) immediately play audio on first click/key anywhere
if (typeof window !== 'undefined' && !isHeadless) {
  const unlockOnGesture = e => {
    if (e?.target?.closest?.('#arenaSoundBtn, #arenaAudioPrompt')) return;
    const s = app.sound;
    if (!s) return;
    const wasLocked = !s.ctx || s.ctx.state !== 'running';
    if (wasLocked) {
      s.unlock?.();
      if (s.ctx && s.ctx.state !== 'running' && s.ctx.state !== 'closed') {
        s._suspendTarget = false;
        s.ctx.resume?.().then(() => app.arena?.syncAudioUi?.()).catch(() => {});
      }
      if (s.musicPaused && app.world && !app.world.winner) {
        s.musicPaused = false;
        s.applyVolumes?.();
      }
      app.arena?.syncAudioUi?.();
    }
  };
  window.addEventListener('pointerdown', unlockOnGesture, { capture: true, passive: true });
  window.addEventListener('keydown', unlockOnGesture, { capture: true, passive: true });
}

boot();

function boot() {
  let last = performance.now();
  const stepper = createFixedStepAccumulator({ tickRate: TICK_RATE, maxSubSteps: 12, maxFrameDt: 0.25 });
  app.stepper = stepper;
  let lastFrame = last;
  let autoPaused = false, androidBg = false, audioFocusLost = false;
  const vigEl = document.getElementById('vignette');
  const alarmEl = document.getElementById('alarmGlow');
  const powerGlowEl = document.getElementById('lowPowerGlow');
  const superFlashEl = document.getElementById('superFlash');
  const lanBadgeEl = document.getElementById('lanHudBadge');

  let frameId;
  function frame(now) {
    frameId = requestAnimationFrame(frame);
    lastFrame = performance.now();
    try {
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.25) dt = 0.25;

      const { world, match, renderer, input, ui, sound, minimap, drama, onboarding, replayPlayer, lockstep } = app;

      if (game.hitStop > 0 && !lockstep && !replayPlayer && !app.arena?.active) {
        game.hitStop = Math.max(0, game.hitStop - dt);
      } else if (game.started && !game.paused) {
        if (app.arena?.active) {
          app.arena.stepFrame(dt);
        } else if (replayPlayer) {
          const res = stepper.advance(dt, {
            speed: app.replay.getSpeed(),
            subStepCap: 24,
            onTick: () => replayPlayer.step(),
          });
          if (res.halted) game.paused = true;
          app.replay.syncReplayBar();
        } else if (lockstep) {
          stepper.advance(dt, {
            speed: 1,
            subStepCap: 6,
            onTick: () => {
              const st = lockstep.stepTick();
              return !!st.advanced;
            },
          });
          updateLanHudBadge(lanBadgeEl, {
            active: true,
            rttMs: app.lanLobby?.client?.rttMs,
            waiting: lockstep.waiting,
            syncOk: app.lanLobby?.client?.syncOk !== false,
            roomCode: app.lanRoomCode,
          });
        } else if (match) {
          let slowMul = game.tacticalSlow ? 0.25 : 1;
          if (!game.tacticalSlow && game.slowMo > 0) {
            game.slowMo = Math.max(0, game.slowMo - dt);
            slowMul = 0.42 + 0.58 * (1 - game.slowMo / 0.58);
          }
          stepper.advance(dt, {
            speed: game.SPEEDS[game.speedIdx] * slowMul,
            subStepCap: 12,
            onTick: () => { match.tick(); },
          });
        }
      }

      if (game.started && world) {
        input?.updateCamera(dt);
        for (const id of game.selection) {
          if (world.observing || world.replaying || world.entities.get(id)?.side !== world.localSide) game.selection.delete(id);
        }
        renderer?.render();
        minimap?.update(renderer);
        ui?.update();
        onboarding?.update();
      }

      if (world && !isHeadless && !isDemo && !world.observing && !world.replaying && !lockstep && !app.arena?.active) {
        if (world.winner) {
          if (app.lastAutoSaveTick >= 0) { clearSavedSnapshot(); app.lastAutoSaveTick = -1; }
        } else if (world.tickCount - app.lastAutoSaveTick >= 45 * TICK_RATE) {
          app.lastAutoSaveTick = world.tickCount;
          app.saves.quickSaveMatch(true);
        }
      }

      if (world) {
        if (sound) {
          sound.setSuspended(game.paused || document.visibilityState === 'hidden' || androidBg || audioFocusLost);
          if (world.winner) sound.musicPaused = true;
        }
        drama?.consumeEvents(world.events, world);
        drama?.update(dt);
        const fullVis = hasFullVision(world);
        const visibleEvents = [];
        for (let i = 0; i < world.events.length; i++) {
          const ev = world.events[i];
          let ok = fullVis || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)
            || (ev.side && world.allied(world.localSide, ev.side))
            || GLOBAL_SOUND_EVENTS.has(ev.type);
          if (!ok) {
            const tx = Math.floor(ev.x), ty = Math.floor(ev.y);
            ok = world.inBounds(tx, ty) && world.fog[world.idx(tx, ty)] === 2;
          }
          if (ok) visibleEvents.push(ev);
        }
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
        if (sound) {
          const me = world.localSide;
          if (game._bossMusicTick !== (world.tickCount >> 5)) {
            game._bossMusicTick = world.tickCount >> 5;
            game._hasBossFoe = false;
            for (const e of world.entities.values()) {
              if (!e.dead && e.kind === 'unit' && world.hostile(me, e.side) && BOSS_MUSIC_TYPES.has(e.type) && (world.observing || world.replaying || visibleToPlayer(world, e))) { game._hasBossFoe = true; break; }
            }
          }
          const hasBossFoe = !!game._hasBossFoe;
          const riftClimax = !!(world.rift && Math.max(...Object.values(world.rift.score || { a: 0 })) >= world.rift.goal * 0.6);
          const survBoss = !!(world.mode?.survival && world.survivalState?.isBoss && world.survivalState?.phase === 'active');
          const desiredTheme = (world.mode?.apex || world.campaignState?.missionId === 'orbital_endgame' || world.campaignState?.missionId === 'arctic_citadel' || world.strikeAlarm || hasBossFoe || riftClimax || survBoss)
            ? 'boss'
            : (world.sides[me].faction === 'enemy' ? 'soviet' : 'allied');
          if (!game._musicTheme || desiredTheme === game._musicTheme) {
            game._musicTheme = desiredTheme;
            game._musicThemeHold = 5.0;
          } else if (desiredTheme === 'boss' && (world.strikeAlarm || hasBossFoe)) {
            game._musicTheme = 'boss';
            game._musicThemeHold = 5.0;
          } else {
            game._musicThemeHold = (game._musicThemeHold || 0) - dt;
            if (game._musicThemeHold <= 0) {
              game._musicTheme = desiredTheme;
              game._musicThemeHold = 5.0;
            }
          }
          const musicTheme = game._musicTheme;
          sound.drain(visibleEvents, camera);
          app.mobileShell?.onSimEvents?.(visibleEvents, world);
          sound.update(dt, {
            mapType: world.mapType,
            tod: renderer?.scenic?.tod || 'day',
            weather: renderer?.scenic?.weather || 'clear',
            cam: camera,
            waterfalls: renderer?.scenic?.waterfalls,
            musicTheme,
          });
        }
        for (const e of world.events) {
          if (e.unitId != null && e.followId != null) input?.autoAssignReinforcement?.(e.unitId, e.followId);
          if (e.type === 'streak') ui?.showStreak(e.label, e.sub, e.tier);
          if (e.type === 'underAttack') {
            game.alertTtl = 2.2;
            game.vignette = Math.min(1, game.vignette + 0.55);
          }
          if (((e.type === 'boom' && e.epic) || e.type === 'superHit' || (e.type === 'fuelBlast' && e.chain)) && !lockstep && !replayPlayer) {
            const dCam = Math.hypot((e.x ?? camera.x) - camera.x, (e.y ?? camera.y) - camera.y);
            if (dCam < camera.dist * 1.15) {
              // Use crisp visual camera impact punch without freezing simulation (hitStop) or dragging into involuntary slow-mo
              renderer?.triggerImpactPunch?.(e.type === 'superHit' ? 1.15 : 0.75);
            }
          }
          if (e.type === 'superHit' && superFlashEl) {
            superFlashEl.style.transition = 'none';
            superFlashEl.style.opacity = 0.85;
            setTimeout(() => { superFlashEl.style.transition = ''; superFlashEl.style.opacity = 0; }, 60);
          }
        }
        world.events.length = 0;
      }

      if (game.alertTtl > 0) game.alertTtl -= dt;
      if (game.vignette > 0) game.vignette = Math.max(0, game.vignette - dt * 1.6);
      const setOp = (el, k, v) => { if (el && game[k] !== v) el.style.opacity = game[k] = v; };
      setOp(vigEl, '_opVig', game.vignette > 0.005 ? game.vignette.toFixed(2) : '0');
      const alarmOn = !!world && !!world.strikeAlarm && game.started && !world.winner;
      setOp(alarmEl, '_opAlm', alarmOn ? (0.38 + 0.24 * Math.sin(now / 85)).toFixed(2) : '0');
      const lowPwr = !!world && !world.observing && !!world.power[world.localSide]?.low && game.started && !world.winner;
      setOp(powerGlowEl, '_opPwr', lowPwr ? (0.3 + 0.18 * Math.sin(now / 240)).toFixed(2) : '0');
    } catch (e) {
      showFatal(e.message);
      console.error(e);
    }
  }

  frameId = requestAnimationFrame(frame);

  setInterval(() => {
    if (document.visibilityState !== 'visible' || !game.started || game.paused) return;
    if (performance.now() - lastFrame < 400) return;
    cancelAnimationFrame(frameId);
    frame(performance.now());
  }, 80);

  const onBgState = hidden => {
    androidBg = !!hidden;
    if (hidden) {
      app.sound?.setSuspended?.(true);
      if (!app.lockstep && !app.arena?.active && game.started && !game.paused) { game.hitStop = 0; game.paused = true; game._bgAutoPaused = autoPaused = true; }
    } else {
      if ((autoPaused || game._bgAutoPaused) && !app.renderer?.contextLost) { game.paused = false; game._bgAutoPaused = autoPaused = false; }
      if (!game.paused && !audioFocusLost) app.sound?.setSuspended?.(false);
    }
  };
  document.addEventListener('visibilitychange', () => onBgState(document.visibilityState === 'hidden'));
  window.addEventListener('pagehide', () => onBgState(true));
  window.__onAndroidLifecycle = st => onBgState(st === 'pause');
  window.__onAndroidAudioFocus = st => { audioFocusLost = st === 'loss'; app.sound?.setExternalDuck?.(st === 'duck'); app.sound?.setSuspended?.(audioFocusLost || androidBg || game.paused || document.visibilityState === 'hidden'); };
}

if (!game.started) syncDebugHandle({ world: app.world, game, camera, renderer: app.renderer, input: app.input, sound: app.sound, ui: app.ui, ai: null, commanders: [], match: app.match, lanLobby: app.lanLobby });
