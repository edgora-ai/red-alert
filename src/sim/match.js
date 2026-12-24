import { ECON, GAME_MODES, TICK_RATE } from '../config.js';
import { Commander } from './ai.js';
import { createSkirmish, applyEliteStart, applyApexStart } from './world.js';
import { CampaignDirector } from './campaign.js';
import { SurvivalDirector } from './survival.js';
import { applyDailyChallengeToWorld } from './daily.js';
import { applyCommanderTalents } from './talents.js';
import { applySubFactionDoctrine } from './doctrines.js';

export function matchMinutes(seats, limit) {
  if (limit === 'auto') return seats.length === 2 && seats.some(seat => seat.role === 'human') ? 0 : 20;
  if (![0, 10, 20, 30].includes(Number(limit))) throw new Error('请选择有效的对局时限');
  return Number(limit);
}

export function createMatch({ seed, map = 'standard', mode = GAME_MODES.classic, seats, fund = ECON.startCredits, graceMul = 1, limit = 'auto', mission = null, allowMultiHuman = false, localSide = null, dailyChallenge = null, talents = null, campaignProfile = null, doctrine = null } = {}) {
  const world = createSkirmish(seed, map, mode, seats, { allowMultiHuman, localSide });
  world.timeLimit = mode.survival ? 0 : matchMinutes(world.seats, limit) * 60 * TICK_RATE;
  world.graceMul = graceMul;
  if (dailyChallenge) world.dailyChallenge = dailyChallenge;
  const commanders = [];
  for (const { role, side, difficulty } of world.seats) {
    world.credits[side] = fund;
    if (role === 'ai' && !mode.survival) commanders.push(new Commander(world, side, difficulty, { graceMul }));
  }
  if (mode.eliteStart) applyEliteStart(world);
  if (mode.apex) applyApexStart(world);
  const campaign = mode.campaign ? new CampaignDirector(world, mission || 'bridge_hold', campaignProfile) : null;
  const survival = mode.survival ? new SurvivalDirector(world) : null;
  if (survival) world._survival = survival;
  // 每日同种子挑战：按全球统一变异词缀初始化，禁用局外天赋保障公平冲榜
  if (dailyChallenge) {
    applyDailyChallengeToWorld(world, dailyChallenge);
    survival?.syncState();
  } else if (!allowMultiHuman && !world.observing) {
    // V51 战前六大战术师子阵营特化（联机与每日挑战禁用以保障绝对公平）
    if (doctrine) applySubFactionDoctrine(world, 'player', doctrine);
    // 单人战役 / 遭遇战 / 生存模式生效局外指挥官天赋树（联机与每日挑战禁用）
    if (talents) {
      const applied = applyCommanderTalents(world, 'player', talents);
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
