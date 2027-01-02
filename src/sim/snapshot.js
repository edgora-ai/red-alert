// PR #16 确定性局内快存 / 读档快照系统（纯模拟层，无 DOM 依赖，支持刷新续局与本地战局恢复）

import { GAME_MODES, T, TICK_RATE, resolveModeKey as normalizeModeKey } from '../config.js';
import { createStorageAdapter } from '../platform/storage.js';
import { createMatch } from './match.js';
import { SURVIVAL_DIFF_CONFIG } from './survival.js';
import { updatePower } from './economy.js';
import { AI_PERSONALITIES } from './ai.js';

const SAVE_KEY = 'fw-save-v1';
const SNAPSHOT_VERSION = 1;

function resolveModeKey(mode) {
  for (const [k, v] of Object.entries(GAME_MODES)) {
    if (v === mode || v.name === mode?.name) return k;
  }
  return 'classic';
}

function clonePlain(v) {
  return JSON.parse(JSON.stringify(v, (k, val) => (k === '_stunAttacker' || k === '_chainKiller') ? undefined : val));
}

function serializeRewardSlot(rw) {
  if (!rw) return null;
  return {
    streak: { ...(rw.streak || {}) },
    surge: rw.surge || 0,
    surgeReadyNotified: !!rw.surgeReadyNotified,
    surgeActiveUntil: rw.surgeActiveUntil || 0,
    bountyEarned: rw.bountyEarned || 0,
    pendingChoice: rw.pendingChoice ? clonePlain(rw.pendingChoice) : null,
    milestonesDone: [...(rw.milestonesDone || [])],
    choicesMade: rw.choicesMade || 0,
  };
}

function restoreRewardSlot(saved) {
  if (!saved) return null;
  return {
    ...clonePlain(saved),
    milestonesDone: new Set(saved.milestonesDone || []),
  };
}

export function serializeMatch(match, camera = null, uiState = null) {
  const w = match?.world;
  if (!w) return null;
  const modeKey = resolveModeKey(w.mode);
  const missionId = w.campaignState?.missionId || null;

  // 只存非零矿格索引对，显著压缩存档体积（整局存档仅 ~25–45 KB）
  const oreSparse = [];
  for (let i = 0; i < w.ore.length; i++) {
    if (w.ore[i] > 0) oreSparse.push(i, w.ore[i]);
  }
  const explored = [];
  for (let i = 0; i < w.fog.length; i++) {
    if (w.fog[i] > 0) explored.push(i);
  }

  const upgrades = {};
  for (const side of w.sideIds) {
    const u = w.upgrades[side];
    upgrades[side] = { ...u, owned: [...(u.owned || [])], wf: { ...(u.wf || {}) } };
  }

  const sidesMeta = {};
  for (const side of w.sideIds) {
    sidesMeta[side] = { placing: w.sides[side].placing ?? null };
  }

  let rift = null;
  if (w.rift) {
    const pilots = {};
    for (const side of w.sideIds) {
      const p = w.rift.pilots[side];
      pilots[side] = p?.unit ? { unitId: p.unit.id } : { respawnAt: p?.respawnAt ?? 0 };
    }
    rift = {
      ...clonePlain({ ...w.rift, pilots: undefined }),
      pilots,
    };
  }

  const rewards = serializeRewardSlot(w.rewards);
  let rewardsBySide = null;
  if (w.rewardsBySide && typeof w.rewardsBySide === 'object') {
    rewardsBySide = {};
    for (const side of w.sideIds) {
      if (w.rewardsBySide[side]) rewardsBySide[side] = serializeRewardSlot(w.rewardsBySide[side]);
    }
  }

  const campaign = match.campaign ? {
    missionId: match.campaign.mission.id,
    stage: match.campaign.stage,
    beats: [...match.campaign.beats],
    bonusDone: !!match.campaign.bonusDone,
    initEnemyNpowers: match.campaign.initEnemyNpowers || 0,
    initEnemyFlagships: match.campaign.initEnemyFlagships || 0,
    prologueBunkerId: match.campaign.prologueBunkerId ?? null,
    initWrecks: match.campaign.initWrecks || 0,
    urbanBunkerIds: [...(match.campaign.urbanBunkerIds || [])],
    initArcticBosses: match.campaign.initArcticBosses || 0,
    volkovMemoryPlan: match.campaign.volkovMemoryPlan ? clonePlain(match.campaign.volkovMemoryPlan) : null,
  } : null;

  const survival = match.survival ? {
    difficulty: match.survival.difficulty || 'normal',
    wave: match.survival.wave,
    wavesCleared: match.survival.wavesCleared,
    phase: match.survival.phase,
    nextWaveTick: match.survival.nextWaveTick,
    waveSpawnedCount: match.survival.waveSpawnedCount,
    perks: [...(match.survival.perks || [])],
    queuedPerkWaves: [...(match.survival.queuedPerkWaves || [])],
    rerollsLeft: match.survival.rerollsLeft ?? 2,
    milestoneReached: match.survival.milestoneReached ?? 0,
  } : null;

  const commanders = (match.commanders || []).map(c => ({
    side: c.side,
    personality: c.personality?.id || null,
    timer: c.timer,
    decisionN: c.decisionN || 0,
    bi: c.bi,
    armyCounter: c.armyCounter,
    infantryCounter: c.infantryCounter,
    waveNo: c.waveNo,
    lastWaveTick: Number.isFinite(c.lastWaveTick) ? c.lastWaveTick : -999999,
    waveCd: c.waveCd,
    trickle: c.trickle,
    defendCd: c.defendCd,
    escortN: c.escortN ?? 0,
    garrisonCd: c.garrisonCd ?? 0,
    smokeCheckCd: c.smokeCheckCd ?? 0,
    harvEvadeCd: c.harvEvadeCd ?? 0,
    baseRepairCd: c.baseRepairCd ?? 0,
    saboteurCd: c.saboteurCd ?? 0,
    transportSaveCd: c.transportSaveCd ?? 0,
    lastTauntTick: Number.isFinite(c.lastTauntTick) ? c.lastTauntTick : -9999,
    _ackedPingId: c._ackedPingId ?? null,
    _handledStealthTick: c._handledStealthTick ?? null,
    savingUlt: c.savingUlt || null,
    introTauntSent: !!c.introTauntSent,
    expandTarget: c.expandTarget ? clonePlain(c.expandTarget) : null,
    amphibState: c.amphibState ? clonePlain(c.amphibState) : null,
  }));

  const secs = Math.floor(w.tickCount / TICK_RATE);
  const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const label = w.campaignState
    ? `${w.campaignState.act}《${w.campaignState.name}》`
    : (GAME_MODES[modeKey]?.name || '战区对抗');

  let groups = null;
  if (uiState?.groups && typeof uiState.groups === 'object') {
    const cleaned = {};
    for (let i = 1; i <= 9; i++) {
      const k = String(i);
      const arr = uiState.groups[k];
      if (!Array.isArray(arr) || !arr.length) continue;
      const aliveIds = arr.filter(id => {
        const e = w.entities.get(id);
        return e && !e.dead && e.side === w.localSide;
      });
      if (aliveIds.length) cleaned[k] = aliveIds;
    }
    if (Object.keys(cleaned).length) groups = cleaned;
  }
  let camBookmarks = null;
  if (uiState?.camBookmarks && typeof uiState.camBookmarks === 'object') {
    const cleaned = {};
    for (const [k, v] of Object.entries(uiState.camBookmarks)) {
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) cleaned[k] = { x: v.x, y: v.y };
    }
    if (Object.keys(cleaned).length) camBookmarks = cleaned;
  }

  return {
    v: SNAPSHOT_VERSION,
    savedAt: Date.now(),
    meta: { label, clock, mapType: w.mapType, modeKey, missionId },
    seed: w.seed ?? 2333,
    rngState: w.rng?.getState ? w.rng.getState() : null,
    mapType: w.mapType,
    modeKey,
    missionId,
    seats: clonePlain(w.seats.map(({ slot, role, difficulty, faction, team, color, spawn, side, position, personality, name }) => ({
      slot, role, difficulty, faction, team, color, spawn, side, position,
      ...(personality ? { personality } : {}),
      ...(name ? { name } : {}),
    }))),
    humanSide: w.humanSide ?? null,
    spectating: !!w.spectating,
    multiHuman: !!w.multiHuman,
    timeLimit: w.timeLimit || 0,
    graceMul: w.graceMul ?? 1,
    tickCount: w.tickCount,
    nextId: w.nextId,
    winner: w.winner,
    winReason: w.winReason || '',
    eliminated: [...w.eliminated],
    credits: clonePlain(w.credits),
    stats: clonePlain(w.stats),
    upgrades,
    sidesMeta,
    superCd: clonePlain(w.superCd),
    powerCd: clonePlain(w.powerCd),
    nextCrateId: w.nextCrateId || 1,
    nextCrateAt: Number.isFinite(w.nextCrateAt) ? w.nextCrateAt : null,
    crates: clonePlain(w.crates || []),
    scans: clonePlain(w.scans || []),
    strikes: clonePlain(w.strikes || []),
    fallouts: clonePlain(w.fallouts || []),
    craters: clonePlain(w.craters || []),
    airStrikes: clonePlain(w.airStrikes || []),
    mines: clonePlain(w.mines || []),
    nextMineId: w.nextMineId || 1,
    timeline: clonePlain(w.timeline || []),
    buildLog: clonePlain(w.buildLog || []),
    projectiles: clonePlain(w.projectiles || []),
    entities: clonePlain([...w.entities.values()]),
    oreSparse,
    explored,
    rift,
    rewards,
    rewardsBySide,
    campaign,
    campaignState: w.campaignState ? clonePlain(w.campaignState) : null,
    campaignProfile: w.campaignProfile ? clonePlain(w.campaignProfile) : null,
    pendingDoctrineChoices: Array.isArray(w._pendingDoctrineChoices) ? clonePlain(w._pendingDoctrineChoices) : [],
    tod: w.tod || null,
    xpBonusMul: w.xpBonusMul ? clonePlain(w.xpBonusMul) : null,
    fallenHeroes: clonePlain(w.fallenHeroes || []),
    chronicle: clonePlain(w.chronicle || []),
    survival,
    survivalState: w.survivalState ? clonePlain(w.survivalState) : null,
    survivalMods: w.survivalMods ? clonePlain(w.survivalMods) : null,
    dailyChallenge: w.dailyChallenge ? clonePlain(w.dailyChallenge) : null,
    cdMul: w.cdMul ? clonePlain(w.cdMul) : null,
    flankBonus: w.flankBonus ? clonePlain(w.flankBonus) : null,
    surgeRateMul: w.surgeRateMul ? clonePlain(w.surgeRateMul) : null,
    appliedTalents: w.appliedTalents ? clonePlain(w.appliedTalents) : null,
    metaBonuses: w.metaBonuses ? clonePlain(w.metaBonuses) : null,
    turretDmgMul: w.turretDmgMul ? clonePlain(w.turretDmgMul) : null,
    playerUnitHpMul: w.playerUnitHpMul || 1,
    subFaction: w.subFaction ? clonePlain(w.subFaction) : null,
    doctrineCd: w.doctrineCd ? clonePlain(w.doctrineCd) : null,
    doctrineActive: w.doctrineActive ? clonePlain(w.doctrineActive) : null,
    autoMacro: w.autoMacro ? clonePlain(w.autoMacro) : null,
    mutators: Array.isArray(w.mutators) ? [...w.mutators] : [],
    prodSpeedMul: w.prodSpeedMul || 1,
    mutatorDmgMul: w.mutatorDmgMul || 1,
    noSuperweapons: !!w.noSuperweapons,
    noFog: !!w.noFog,
    suddenDeath: !!w.suddenDeath,
    overdrivePhase: !!w.overdrivePhase,
    stormFront: !!w.stormFront,
    aceMania: !!w.aceMania,
    crateIntervalMul: w.crateIntervalMul || 1,
    crateMaxActive: w.crateMaxActive || 0,
    superCdMul: w.superCdMul || 1,
    usedPersonaNames: w._usedPersonaNames ? [...w._usedPersonaNames] : [],
    landmarkDom: w.landmarkDom ? clonePlain(w.landmarkDom) : null,
    aiIntel: w._aiIntel ? Object.fromEntries(Object.entries(w._aiIntel).map(([k, s]) => [k, [...s]])) : null,
    wrecks: clonePlain(w.wrecks || []),
    nextWreckId: w._nextWreckId || 1,
    wildfires: clonePlain(w.wildfires || []),
    burnedTrees: [...(w.burnedTrees || [])],
    weather: w.weather || 'clear',
    blizzardTicks: w.blizzardTicks || 0,
    ionStormTicks: w.ionStormTicks || 0,
    smokeClouds: clonePlain(w.smokeClouds || []),
    stolenVet: w.stolenVet ? clonePlain(w.stolenVet) : null,
    powerSabotage: w.powerSabotage ? clonePlain(w.powerSabotage) : null,
    mapReveal: w.mapReveal ? clonePlain(w.mapReveal) : null,
    lastMineTick: w.lastMineTick ? clonePlain(w.lastMineTick) : null,
    strikeAlarm: w.strikeAlarm ? clonePlain(w.strikeAlarm) : null,
    pings: clonePlain(w.pings || []),
    lastTeamPing: w.lastTeamPing ? clonePlain(w.lastTeamPing) : {},
    pingCd: w.pingCd ? clonePlain(w.pingCd) : {},
    _nextPingId: w._nextPingId || 1,
    lastStealthAlert: w.lastStealthAlert ? clonePlain(w.lastStealthAlert) : null,
    _bossAlerted: [...(w._bossAlerted || [])],
    _rivalAnnounced: !!w._rivalAnnounced,
    _rivalIntroSent: !!w._rivalIntroSent,
    _onboardBonusClaimed: !!w._onboardBonusClaimed,
    lastStandUsed: w.lastStandUsed instanceof Set
      ? [...w.lastStandUsed]
      : (w.lastStandUsed && typeof w.lastStandUsed === 'object' ? Object.keys(w.lastStandUsed).filter(k => w.lastStandUsed[k]) : []),
    announcedFly: w.announcedFly instanceof Set ? [...w.announcedFly] : [],
    activeObjective: w.activeObjective ? clonePlain(w.activeObjective) : null,
    nextObjectiveAt: Number.isFinite(w.nextObjectiveAt) ? w.nextObjectiveAt : null,
    _nextObjectiveId: w._nextObjectiveId || 1,
    _objectiveIdx: w._objectiveIdx || 0,
    _endgameSwept: w._endgameSwept instanceof Set ? [...w._endgameSwept] : [],
    bridges: w.bridges ? clonePlain(w.bridges) : null,
    commanders,
    camera: camera ? { x: camera.x, y: camera.y, dist: camera.dist, yaw: camera.yaw } : null,
    groups,
    camBookmarks,
  };
}

export function deserializeMatch(snap) {
  if (!snap || snap.v !== SNAPSHOT_VERSION || !Array.isArray(snap.entities)) return null;
  const resolvedModeKey = normalizeModeKey(snap.modeKey || 'classic');
  const mode = GAME_MODES[resolvedModeKey] || GAME_MODES.classic;
  const preserveSides = Array.isArray(snap.seats) && snap.seats.length > 0 && snap.seats.every(s => typeof s?.side === 'string');
  const match = createMatch({
    seed: snap.seed ?? 2333,
    map: snap.mapType || 'standard',
    mode,
    seats: snap.seats,
    graceMul: snap.graceMul ?? 1,
    limit: 0,
    mission: snap.missionId || null,
    campaignProfile: snap.campaignProfile ? clonePlain(snap.campaignProfile) : null,
    allowMultiHuman: !!snap.multiHuman,
    localSide: snap.humanSide ?? null,
    spectate: !!snap.spectating,
    preserveSides,
  });
  const w = match.world;
  w.timeLimit = snap.timeLimit || 0;
  w.tickCount = snap.tickCount || 0;
  w.nextId = snap.nextId || 1;
  w.winner = snap.winner || null;
  w.winReason = snap.winReason || '';
  w.eliminated = new Set(snap.eliminated || []);
  w.credits = clonePlain(snap.credits);
  w.stats = clonePlain(snap.stats);
  for (const side of w.sideIds) {
    const u = snap.upgrades?.[side];
    if (u) w.upgrades[side] = { ...u, owned: new Set(u.owned || []), wf: { ...(u.wf || {}) } };
    if (snap.sidesMeta?.[side]) w.sides[side].placing = snap.sidesMeta[side].placing ?? null;
  }
  w.superCd = clonePlain(snap.superCd || w.superCd);
  w.powerCd = clonePlain(snap.powerCd || w.powerCd);
  w.nextCrateId = snap.nextCrateId || 1;
  w.nextCrateAt = snap.nextCrateAt === null ? Infinity : snap.nextCrateAt;
  w.crates = clonePlain(snap.crates || []);
  w.scans = clonePlain(snap.scans || []);
  w.strikes = clonePlain(snap.strikes || []);
  w.fallouts = clonePlain(snap.fallouts || []);
  w.craters = clonePlain(snap.craters || []);
  w.airStrikes = clonePlain(snap.airStrikes || []);
  w.mines = clonePlain(snap.mines || []);
  w.nextMineId = snap.nextMineId || 1;
  w.timeline = clonePlain(snap.timeline || []);
  w.buildLog = clonePlain(snap.buildLog || []);
  w.projectiles = clonePlain(snap.projectiles || []);

  // 重建实体表与建筑占位栅格
  w.entities.clear();
  w.bgrid.fill(-1);
  for (const raw of snap.entities) {
    const e = clonePlain(raw);
    w.entities.set(e.id, e);
    if (e.kind === 'building' && !e.dead) {
      for (let dy = 0; dy < e.h; dy++) {
        for (let dx = 0; dx < e.w; dx++) {
          const x = e.tx + dx, y = e.ty + dy;
          if (w.inBounds(x, y)) w.bgrid[w.idx(x, y)] = e.id;
        }
      }
    }
  }

  // 恢复剩余矿脉与探索迷雾，并同步矿格瓦片状态（杜绝已采空矿格读档后复活成幽灵矿阻挡建造）
  w.ore.fill(0);
  for (let i = 0; i < (snap.oreSparse?.length || 0); i += 2) {
    w.ore[snap.oreSparse[i]] = snap.oreSparse[i + 1];
  }
  let oreTilesChanged = false;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === T.ORE && w.ore[i] <= 0) {
      w.tiles[i] = T.GRASS;
      oreTilesChanged = true;
    } else if (w.ore[i] > 0 && w.tiles[i] === T.GRASS) {
      w.tiles[i] = T.ORE;
      oreTilesChanged = true;
    }
  }
  if (oreTilesChanged) w.terrainVersion++;
  w.fog.fill(0);
  for (const idx of (snap.explored || [])) w.fog[idx] = 1;

  // 恢复星核模式、连杀狂热奖励、三幕战役状态与 AI 节奏
  if (snap.rift && w.rift) {
    const pilots = {};
    for (const side of w.sideIds) {
      const p = snap.rift.pilots?.[side];
      pilots[side] = p?.unitId ? { unit: w.entities.get(p.unitId) || null } : { respawnAt: p?.respawnAt ?? 0 };
    }
    w.rift = { ...clonePlain(snap.rift), pilots };
  }
  if (snap.rewardsBySide && typeof snap.rewardsBySide === 'object' && w.rewardsBySide) {
    for (const [side, savedSlot] of Object.entries(snap.rewardsBySide)) {
      if (savedSlot && w.rewardsBySide[side] !== undefined) {
        w.rewardsBySide[side] = restoreRewardSlot(savedSlot);
      }
    }
  } else if (snap.rewards) {
    w.rewards = restoreRewardSlot(snap.rewards);
  }
  if (snap.campaign && match.campaign) {
    match.campaign.stage = snap.campaign.stage || 0;
    match.campaign.beats = new Set(snap.campaign.beats || []);
    match.campaign.bonusDone = !!snap.campaign.bonusDone;
    match.campaign.initEnemyNpowers = snap.campaign.initEnemyNpowers || 0;
    match.campaign.initEnemyFlagships = snap.campaign.initEnemyFlagships || 0;
    if (snap.campaign.prologueBunkerId != null) match.campaign.prologueBunkerId = snap.campaign.prologueBunkerId;
    if (snap.campaign.initWrecks != null) match.campaign.initWrecks = snap.campaign.initWrecks;
    if (Array.isArray(snap.campaign.urbanBunkerIds)) match.campaign.urbanBunkerIds = [...snap.campaign.urbanBunkerIds];
    if (snap.campaign.initArcticBosses != null) match.campaign.initArcticBosses = snap.campaign.initArcticBosses;
    if (snap.campaign.volkovMemoryPlan !== undefined) {
      match.campaign.volkovMemoryPlan = snap.campaign.volkovMemoryPlan ? clonePlain(snap.campaign.volkovMemoryPlan) : null;
    }
  }
  w.campaignState = snap.campaignState ? clonePlain(snap.campaignState) : null;
  if (snap.campaignProfile) {
    w.campaignProfile = clonePlain(snap.campaignProfile);
    if (match.campaign) match.campaign.profile = w.campaignProfile;
  }
  if (Array.isArray(snap.pendingDoctrineChoices) && snap.pendingDoctrineChoices.length) {
    w._pendingDoctrineChoices = clonePlain(snap.pendingDoctrineChoices);
  }
  if (snap.tod) w.tod = snap.tod;
  w.xpBonusMul = snap.xpBonusMul ? clonePlain(snap.xpBonusMul) : null;
  if (Array.isArray(snap.fallenHeroes)) w.fallenHeroes = clonePlain(snap.fallenHeroes);
  if (Array.isArray(snap.chronicle)) w.chronicle = clonePlain(snap.chronicle);
  w.dailyChallenge = snap.dailyChallenge ? clonePlain(snap.dailyChallenge) : null;
  if (snap.survival && match.survival) {
    const savedDiff = w.dailyChallenge
      ? 'normal'
      : (snap.survival.difficulty || snap.survivalState?.difficulty || match.survival.difficulty || 'normal');
    match.survival.difficulty = Object.hasOwn(SURVIVAL_DIFF_CONFIG, savedDiff) ? savedDiff : 'normal';
    match.survival.diffCfg = SURVIVAL_DIFF_CONFIG[match.survival.difficulty];
    match.survival.wave = snap.survival.wave || 0;
    match.survival.wavesCleared = snap.survival.wavesCleared || 0;
    match.survival.phase = snap.survival.phase || 'prep';
    match.survival.nextWaveTick = snap.survival.nextWaveTick || 0;
    match.survival.waveSpawnedCount = snap.survival.waveSpawnedCount || 0;
    match.survival.perks = [...(snap.survival.perks || [])];
    if (Array.isArray(snap.survival.queuedPerkWaves)) match.survival.queuedPerkWaves = [...snap.survival.queuedPerkWaves];
    if (typeof snap.survival.rerollsLeft === 'number') match.survival.rerollsLeft = snap.survival.rerollsLeft;
    if (typeof snap.survival.milestoneReached === 'number') match.survival.milestoneReached = snap.survival.milestoneReached;
  }
  w.survivalState = snap.survivalState ? clonePlain(snap.survivalState) : null;
  if (snap.survivalMods) w.survivalMods = clonePlain(snap.survivalMods);
  if (snap.cdMul) w.cdMul = clonePlain(snap.cdMul);
  w.flankBonus = snap.flankBonus ? clonePlain(snap.flankBonus) : null;
  if (snap.surgeRateMul) w.surgeRateMul = clonePlain(snap.surgeRateMul);
  if (snap.appliedTalents) w.appliedTalents = clonePlain(snap.appliedTalents);
  if (snap.metaBonuses) w.metaBonuses = clonePlain(snap.metaBonuses);
  if (snap.turretDmgMul) w.turretDmgMul = clonePlain(snap.turretDmgMul);
  if (typeof snap.playerUnitHpMul === 'number' && snap.playerUnitHpMul !== 1) w.playerUnitHpMul = snap.playerUnitHpMul;
  if (snap.subFaction) w.subFaction = clonePlain(snap.subFaction);
  if (snap.doctrineCd) w.doctrineCd = clonePlain(snap.doctrineCd);
  if (snap.doctrineActive) w.doctrineActive = clonePlain(snap.doctrineActive);
  if (snap.autoMacro) w.autoMacro = clonePlain(snap.autoMacro);
  if (Array.isArray(snap.mutators)) w.mutators = [...snap.mutators];
  if (typeof snap.prodSpeedMul === 'number') w.prodSpeedMul = snap.prodSpeedMul;
  if (typeof snap.mutatorDmgMul === 'number') w.mutatorDmgMul = snap.mutatorDmgMul;
  w.noSuperweapons = !!snap.noSuperweapons;
  w.noFog = !!snap.noFog;
  w.suddenDeath = !!snap.suddenDeath;
  w.overdrivePhase = !!snap.overdrivePhase;
  if (snap.stormFront) w.stormFront = true;
  if (snap.aceMania) w.aceMania = true;
  if (typeof snap.crateIntervalMul === 'number' && snap.crateIntervalMul !== 1) w.crateIntervalMul = snap.crateIntervalMul;
  if (typeof snap.crateMaxActive === 'number' && snap.crateMaxActive > 0) w.crateMaxActive = snap.crateMaxActive;
  if (typeof snap.superCdMul === 'number' && snap.superCdMul !== 1) w.superCdMul = snap.superCdMul;
  if (Array.isArray(snap.usedPersonaNames) && snap.usedPersonaNames.length) {
    w._usedPersonaNames = new Set(snap.usedPersonaNames);
  }
  if (snap.landmarkDom) w.landmarkDom = clonePlain(snap.landmarkDom);
  if (snap.aiIntel) {
    w._aiIntel = Object.fromEntries(Object.entries(snap.aiIntel).map(([k, arr]) => [k, new Set(arr)]));
  }
  if (Array.isArray(snap.wrecks)) w.wrecks = clonePlain(snap.wrecks);
  if (snap.nextWreckId) w._nextWreckId = snap.nextWreckId;
  if (Array.isArray(snap.wildfires)) w.wildfires = clonePlain(snap.wildfires);
  if (Array.isArray(snap.burnedTrees)) {
    w.burnedTrees = new Set(snap.burnedTrees);
    for (const key of w.burnedTrees) {
      const [bx, by] = key.split(',').map(Number);
      if (w.inBounds(bx, by) && w.tiles[w.idx(bx, by)] === T.TREE) w.tiles[w.idx(bx, by)] = T.GRASS;
    }
  }
  if (snap.weather) w.weather = snap.weather;
  if (typeof snap.blizzardTicks === 'number') w.blizzardTicks = snap.blizzardTicks;
  if (typeof snap.ionStormTicks === 'number') w.ionStormTicks = snap.ionStormTicks;
  if (Array.isArray(snap.smokeClouds)) w.smokeClouds = clonePlain(snap.smokeClouds);
  if (snap.stolenVet) w.stolenVet = clonePlain(snap.stolenVet);
  if (snap.powerSabotage) w.powerSabotage = clonePlain(snap.powerSabotage);
  if (snap.mapReveal) w.mapReveal = clonePlain(snap.mapReveal);
  if (snap.lastMineTick) w.lastMineTick = clonePlain(snap.lastMineTick);
  w.strikeAlarm = snap.strikeAlarm ? clonePlain(snap.strikeAlarm) : null;
  if (Array.isArray(snap.pings)) w.pings = clonePlain(snap.pings);
  if (snap.lastTeamPing) w.lastTeamPing = clonePlain(snap.lastTeamPing);
  if (snap.pingCd) w.pingCd = clonePlain(snap.pingCd);
  if (typeof snap._nextPingId === 'number') w._nextPingId = snap._nextPingId;
  w.lastStealthAlert = snap.lastStealthAlert ? clonePlain(snap.lastStealthAlert) : null;
  w._bossAlerted = new Set(snap._bossAlerted || []);
  w._rivalAnnounced = !!snap._rivalAnnounced;
  w._rivalIntroSent = !!snap._rivalIntroSent;
  w._onboardBonusClaimed = !!snap._onboardBonusClaimed;
  w.lastStandUsed = new Set(Array.isArray(snap.lastStandUsed) ? snap.lastStandUsed : []);
  if (Array.isArray(snap.announcedFly) && snap.announcedFly.length) w.announcedFly = new Set(snap.announcedFly);
  w.activeObjective = snap.activeObjective ? clonePlain(snap.activeObjective) : null;
  if (Number.isFinite(snap.nextObjectiveAt)) w.nextObjectiveAt = snap.nextObjectiveAt;
  if (typeof snap._nextObjectiveId === 'number') w._nextObjectiveId = snap._nextObjectiveId;
  if (typeof snap._objectiveIdx === 'number') w._objectiveIdx = snap._objectiveIdx;
  w._endgameSwept = new Set(Array.isArray(snap._endgameSwept) ? snap._endgameSwept : []);
  if (snap.bridges) {
    w.bridges = clonePlain(snap.bridges);
    for (const br of w.bridges) {
      if (!br.broken) continue;
      const x0 = Math.floor(br.x - br.width / 2);
      const x1 = x0 + Math.round(br.width) - 1;
      for (let ty = (br.yStart ?? 44); ty <= (br.yEnd ?? 51); ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (w.inBounds(tx, ty)) w.tiles[w.idx(tx, ty)] = T.WATER;
        }
      }
    }
    w.terrainVersion++;
  }
  if (Array.isArray(snap.commanders)) {
    for (const saved of snap.commanders) {
      const c = match.commanders.find(cmd => cmd.side === saved.side);
      if (c) {
        const { personality: savedPers, ...rest } = saved;
        Object.assign(c, rest);
        if (savedPers && AI_PERSONALITIES[savedPers]) {
          c.personality = AI_PERSONALITIES[savedPers];
          if (w.sides[c.side]) w.sides[c.side].personality = savedPers;
        }
      }
    }
  }
  if (snap.rngState != null && w.rng?.setState) w.rng.setState(snap.rngState);

  let groups = null;
  if (snap.groups && typeof snap.groups === 'object') {
    const restoredGroups = {};
    for (let i = 1; i <= 9; i++) {
      const k = String(i);
      const arr = snap.groups[k];
      if (!Array.isArray(arr) || !arr.length) continue;
      const aliveIds = arr.filter(id => {
        const e = w.entities.get(id);
        return e && !e.dead && e.side === w.localSide;
      });
      if (aliveIds.length) restoredGroups[k] = aliveIds;
    }
    if (Object.keys(restoredGroups).length) groups = restoredGroups;
  }
  let camBookmarks = null;
  if (snap.camBookmarks && typeof snap.camBookmarks === 'object') {
    const restoredBms = {};
    for (const [k, v] of Object.entries(snap.camBookmarks)) {
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) restoredBms[k] = { x: v.x, y: v.y };
    }
    if (Object.keys(restoredBms).length) camBookmarks = restoredBms;
  }

  // 清掉初始建图残留事件并立即重算电力与视野（V197: 重算电力时保留 powerSabotage 原始剩余倒计时，避免读档平白少 1 tick）
  w.fx.length = 0;
  w.events.length = 0;
  w.messages.length = 0;
  const savedSabotage = w.powerSabotage ? clonePlain(w.powerSabotage) : null;
  updatePower(w);
  if (savedSabotage) w.powerSabotage = savedSabotage;
  w.updateFog();
  return { match, camera: snap.camera || null, groups, camBookmarks, meta: snap.meta };
}

export const SAVE_SLOTS = ['quick', 'slot1', 'slot2', 'slot3'];

function slotStorageKey(slotId = 'quick') {
  return slotId === 'quick' || !SAVE_SLOTS.includes(slotId) ? SAVE_KEY : `${SAVE_KEY}-${slotId}`;
}

export function saveSnapshotToSlot(slotId, match, camera = null, storage = null, uiState = null) {
  const store = createStorageAdapter({ backend: storage ?? undefined });
  const snap = serializeMatch(match, camera, uiState);
  if (!snap || !store.available) return snap;
  store.setJson(slotStorageKey(slotId), snap);
  return snap;
}

export function loadSnapshotFromSlot(slotId = 'quick', storage = null) {
  const store = createStorageAdapter({ backend: storage ?? undefined });
  if (!store.available) return null;
  const snap = store.getJson(slotStorageKey(slotId), null);
  if (!snap || snap.v !== SNAPSHOT_VERSION || snap.winner) return null;
  return snap;
}

export function deleteSnapshotSlot(slotId = 'quick', storage = null) {
  createStorageAdapter({ backend: storage ?? undefined }).remove(slotStorageKey(slotId));
}

export function listSnapshotSlots(storage = null) {
  return SAVE_SLOTS.map(slotId => {
    const snap = loadSnapshotFromSlot(slotId, storage);
    return {
      slotId,
      exists: !!snap,
      modeKey: snap?.modeKey || null,
      map: snap?.mapType || snap?.meta?.mapType || snap?.map || null,
      meta: snap?.meta || null,
    };
  });
}

export function saveSnapshotToStorage(match, camera = null, storage = null, uiState = null) {
  return saveSnapshotToSlot('quick', match, camera, storage, uiState);
}

export function loadSnapshotFromStorage(storage = null) {
  return loadSnapshotFromSlot('quick', storage);
}

export function clearSavedSnapshot(storage = null) {
  return deleteSnapshotSlot('quick', storage);
}
