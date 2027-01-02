import { ECON, GAME_MODES, TICK_RATE } from '../config.js';
import { Commander } from './ai.js';
import { createSkirmish, applyEliteStart, applyApexStart } from './world.js';
import { CampaignDirector } from './campaign.js';
import { SurvivalDirector } from './survival.js';
import { applyDailyChallengeToWorld } from './daily.js';
import { applyCommanderTalents } from './talents.js';
import { applySubFactionDoctrine, factionDoctrines } from './doctrines.js';
import { applySkirmishMutators } from './mutators.js';

export function matchMinutes(seats, limit) {
  if (limit === 'auto') return seats.length === 2 && seats.some(seat => seat.role === 'human') ? 0 : 20;
  if (![0, 10, 20, 30].includes(Number(limit))) throw new Error('请选择有效的对局时限');
  return Number(limit);
}

export function createMatch({ seed, map = 'standard', mode = GAME_MODES.classic, seats, fund = ECON.startCredits, graceMul = 1, limit = 'auto', mission = null, allowMultiHuman = false, localSide = null, spectate = false, preserveSides = false, dailyChallenge = null, talents = null, talentMeta = null, campaignProfile = null, doctrine = null, mutators = [] } = {}) {
  const world = createSkirmish(seed, map, mode, seats, { allowMultiHuman, localSide, spectate, preserveSides });
  world.modeKey = Object.entries(GAME_MODES).find(([, v]) => v === mode)?.[0] || mode?.id || 'classic';
  world.timeLimit = mode.survival ? 0 : matchMinutes(world.seats, limit) * 60 * TICK_RATE;
  world.graceMul = graceMul;
  if (dailyChallenge) world.dailyChallenge = dailyChallenge;
  // P1-B: 中立据点争夺模式（neutralMul >= 2）每方开局赠送 1 名工程兵，开局即触发地标争夺节奏
  if ((mode.neutralMul || 1) >= 2) {
    for (const { side } of world.seats) {
      const yard = world.buildingsOf(side)[0];
      if (yard) world.spawnUnitNear(side, 'engineer', yard);
    }
  }
  const commanders = [];
  for (const { role, side, difficulty, personality } of world.seats) {
    world.credits[side] = fund;
    if (mode.miningMul && mode.miningMul !== 1 && world.upgrades?.[side]) {
      world.upgrades[side].mine = +((world.upgrades[side].mine || 1) * mode.miningMul).toFixed(3);
    }
    if (role === 'ai' && !mode.survival) {
      const reqPers = personality && personality !== 'auto' ? personality : null;
      commanders.push(new Commander(world, side, difficulty, { graceMul, personality: reqPers }));
    }
  }
  // P0-B: 闪电战等模式加速对全席位生效（单人/PvP/LAN/Agent 一视同仁），与局内变异词缀自然叠加
  if (mode.prodSpeedMul && mode.prodSpeedMul !== 1) {
    world.prodSpeedMul = +((world.prodSpeedMul || 1) * mode.prodSpeedMul).toFixed(3);
  }
  if (mode.eventTempoMul && mode.eventTempoMul !== 1) {
    world.crateIntervalMul = +((world.crateIntervalMul || 1) * mode.eventTempoMul).toFixed(3);
    if (Number.isFinite(world.nextCrateAt)) world.nextCrateAt = Math.max(300, Math.round(world.nextCrateAt * mode.eventTempoMul));
    if (Number.isFinite(world.nextObjectiveAt)) world.nextObjectiveAt = Math.max(600, Math.round(world.nextObjectiveAt * mode.eventTempoMul));
  }
  if (mode.eliteStart) applyEliteStart(world);
  if (mode.apex) applyApexStart(world);
  // V98 自定义遭遇战变异规则（每日挑战与剧情战役禁用，确保全球同榜与剧情平衡）
  if (!dailyChallenge && !mode.campaign && mutators?.length) {
    applySkirmishMutators(world, mutators);
  }
  const campaign = mode.campaign ? new CampaignDirector(world, mission || 'bridge_hold', campaignProfile) : null;
  const survival = mode.survival ? new SurvivalDirector(world) : null;
  if (survival) world._survival = survival;
  // 按席位显式指定的子阵营战术师（兼容 Agent Arena / 多人自定义房及单人生存回放；置于 SurvivalDirector 之后确保活局与回放顺序严格一致）
  if (!dailyChallenge && !mode.campaign && Array.isArray(seats)) {
    for (let i = 0; i < world.seats.length; i++) {
      const reqDoc = seats[i]?.doctrine;
      if (reqDoc && !world.subFaction?.[world.seats[i].side]) {
        applySubFactionDoctrine(world, world.seats[i].side, reqDoc);
      }
    }
  }
  // 每日同种子挑战：按全球统一变异词缀初始化，禁用局外天赋保障公平冲榜
  if (dailyChallenge) {
    applyDailyChallengeToWorld(world, dailyChallenge);
    survival?.syncState();
  } else if (!allowMultiHuman && !world.observing) {
    // V51+V52 战前六大战术师子阵营特化（单人遭遇战玩家与 AI 宿敌均化身特色将军；联机与每日挑战禁用保障公平）
    if (doctrine) {
      if (!world.subFaction?.player) applySubFactionDoctrine(world, 'player', doctrine);
      if (!mode.campaign && !mode.survival) {
        for (const seat of world.seats) {
          if (seat.role !== 'ai' || world.subFaction?.[seat.side]) continue;
          const pool = factionDoctrines(seat.faction);
          const persDocMap = seat.faction === 'player'
            ? { iron: 'aegis_armor', guerrilla: 'skyborne', tech: 'prism_div', air: 'skyborne' }
            : { iron: 'iron_tide', guerrilla: 'shadow_raider', tech: 'scorched_nuke', air: 'scorched_nuke' };
          const mappedId = persDocMap[seat.personality];
          const pick = pool.find(d => d.id === mappedId)
            || pool[Math.abs((world.seed || 2333) + (seat.slot || 2) * 17) % pool.length];
          if (pick) applySubFactionDoctrine(world, seat.side, pick.id);
        }
      }
    }
    // 单人战役 / 遭遇战 / 生存模式生效局外指挥官天赋树、互斥基石与军功芯片（联机与每日挑战禁用）
    if (talents || talentMeta?.keystone || talentMeta?.unlocks?.length) {
      const applied = applyCommanderTalents(world, 'player', talents || {}, talentMeta || null);
      if (survival && world.metaBonuses?.extraRerolls) {
        survival.rerollsLeft = 2 + world.metaBonuses.extraRerolls;
        survival.syncState();
      }
      if (applied.tac_perk && survival) {
        survival.offerWavePerks(0);
      }
    }
  }
  return {
    world, commanders, campaign, survival,
    tick() {
      if (world.winner) return;
      world.tick();
      for (const commander of commanders) commander.tick();
      campaign?.tick();
      survival?.tick();
    },
  };
}
