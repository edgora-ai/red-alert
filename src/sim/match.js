import { ECON, GAME_MODES, TICK_RATE } from '../config.js';
import { Commander } from './ai.js';
import { createSkirmish, applyEliteStart, applyApexStart } from './world.js';
import { CampaignDirector } from './campaign.js';
import { SurvivalDirector } from './survival.js';

export function matchMinutes(seats, limit) {
  if (limit === 'auto') return seats.length === 2 && seats.some(seat => seat.role === 'human') ? 0 : 20;
  if (![0, 10, 20, 30].includes(Number(limit))) throw new Error('请选择有效的对局时限');
  return Number(limit);
}

export function createMatch({ seed, map = 'standard', mode = GAME_MODES.classic, seats, fund = ECON.startCredits, graceMul = 1, limit = 'auto', mission = null, allowMultiHuman = false, localSide = null } = {}) {
  const world = createSkirmish(seed, map, mode, seats, { allowMultiHuman, localSide });
  world.timeLimit = mode.survival ? 0 : matchMinutes(world.seats, limit) * 60 * TICK_RATE;
  world.graceMul = graceMul;
  const commanders = [];
  for (const { role, side, difficulty } of world.seats) {
    world.credits[side] = fund;
    if (role === 'ai' && !mode.survival) commanders.push(new Commander(world, side, difficulty, { graceMul }));
  }
  if (mode.eliteStart) applyEliteStart(world);
  if (mode.apex) applyApexStart(world);
  const campaign = mode.campaign ? new CampaignDirector(world, mission || 'bridge_hold') : null;
  const survival = mode.survival ? new SurvivalDirector(world) : null;
  if (survival) world._survival = survival;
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
