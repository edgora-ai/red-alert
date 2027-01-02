// Red Alert L4 Simulation Command Router — Registered on L2 CommandRegistry
// Replaces monolithic switch(cmd.type) with composable, middleware-ready handlers.

import { BUILDINGS } from '../config.js';
import { createCommandRegistry } from '../engine/commandBus.js';
import { retreatDamagedUnits } from './combatTactics.js';
import { cmdHijack } from './tricks.js';
import { castRiftSkill, rallyRift, pickRiftModule } from './rift.js';
import { castPower, castHeroSkill } from './powers.js';
import { triggerSurge, pickTacticalChoice } from './rewards.js';
import { castDoctrineProtocol } from './doctrines.js';
import { issuePing, transferCredits, deploySmoke, scatterUnits, reverseMoveUnits } from './teamplay.js';
import { cmdAudienceDrop, cmdAudienceMutator, cmdAudienceSupport, cmdSuddenDeath } from './audienceEvents.js';

export function createRedAlertCommands() {
  return createCommandRegistry({
    // Production & Placement
    produce: (w, side, cmd) => w.cmdProduce(side, cmd.item, cmd.n),
    cancelProduce: (w, side, cmd) => w.cmdCancel(side, cmd.item, cmd.n || 1, cmd.buildingId ?? null),
    prioritizeQueue: (w, side, cmd) => w.cmdPrioritizeQueue(side, cmd.buildingId, cmd.index),
    build: (w, side, cmd) => w.cmdPlace(side, cmd.tx, cmd.ty),
    placeNearBase: (w, side, cmd) => w.cmdPlaceNearBase(side, cmd?.zone || 'auto'),
    cancelPlace: (w, side) => w.cmdCancelPlace(side),
    rally: (w, side, cmd) => (cmd.clear
      ? w.cmdClearRally(side, cmd.id)
      : w.cmdRally(side, cmd.id, cmd.x, cmd.y, !!cmd.attackMove, cmd.followId ?? null, !!cmd.oreRally)),
    clearRally: (w, side, cmd) => w.cmdClearRally(side, cmd.id),
    toggleLoop: (w, side, cmd) => w.cmdToggleLoop(side, cmd.ids || (cmd.id != null ? [cmd.id] : [])),
    togglePower: (w, side, cmd) => w.cmdTogglePower(side, cmd.ids || (cmd.id != null ? [cmd.id] : [])),
    toggleHoldProd: (w, side, cmd) => w.cmdToggleHoldProd(side, cmd.ids || (cmd.id != null ? [cmd.id] : [])),
    shedPower: (w, side) => w.cmdShedPower(side),
    sell: (w, side, cmd) => (cmd.ids ? w.cmdSellMany(side, cmd.ids) : w.cmdSell(side, cmd.id)),
    repairBuilding: (w, side, cmd) => w.cmdRepairBuilding(side, cmd.id),
    repairAll: (w, side, cmd) => w.cmdRepairAll(side, !!cmd?.forceOn),

    // Unit Movement & Formation
    move: (w, side, cmd) => w.cmdMove(side, cmd.ids, cmd.x, cmd.y, 'move', cmd.queued, undefined, !!cmd.matchSpeed),
    attackmove: (w, side, cmd) => w.cmdMove(side, cmd.ids, cmd.x, cmd.y, 'attackmove', cmd.queued, undefined, !!cmd.matchSpeed),
    formation: (w, side, cmd) => w.cmdFormation(side, cmd.ids, cmd.x0, cmd.y0, cmd.x1, cmd.y1, cmd.mode, cmd.arc, cmd.queued, !!cmd.matchSpeed),
    reverse: (w, side, cmd) => reverseMoveUnits(w, side, cmd.ids, cmd.x, cmd.y, cmd.queued),
    retreatRepair: (w, side, cmd) => retreatDamagedUnits(w, side, cmd.ids),
    patrol: (w, side, cmd) => w.cmdPatrol(side, cmd.ids, cmd.x, cmd.y, cmd.queued),
    hold: (w, side, cmd) => w.cmdHold(side, cmd.ids, cmd.queued),
    toggleHoldFire: (w, side, cmd) => w.cmdToggleHoldFire(side, cmd.ids),
    escort: (w, side, cmd) => w.cmdEscort(side, cmd.ids, cmd.targetId, cmd.queued),
    callEscort: (w, side, cmd) => w.cmdCallEscort(side, cmd.targetId, cmd.maxEscorts || 2),
    stop: (w, side, cmd) => w.cmdStop(side, cmd.ids),
    scatter: (w, side, cmd) => scatterUnits(w, side, cmd.ids),

    // Combat & Specialist Orders
    attack: (w, side, cmd) => w.cmdAttack(side, cmd.ids, cmd.targetId, cmd.queued),
    forceFire: (w, side, cmd) => w.cmdForceFire(side, cmd.ids, cmd.x, cmd.y, cmd.queued),
    turretFocus: (w, side, cmd) => w.cmdTurretFocus(side, cmd.ids, cmd.targetId),
    attackBridge: (w, side, cmd) => w.cmdAttackBridge(side, cmd.ids, cmd.bridgeId, cmd.queued),
    harvest: (w, side, cmd) => w.cmdHarvest(side, cmd.ids, cmd.x, cmd.y, cmd.queued),
    returnOre: (w, side, cmd) => w.cmdReturnOre(side, cmd.ids, cmd.refineryId ?? null),
    capture: (w, side, cmd) => w.cmdCapture(side, cmd.ids, cmd.targetId, cmd.queued),
    hijack: (w, side, cmd) => cmdHijack(w, side, cmd.ids, cmd.targetId, cmd.queued),
    fieldRepair: (w, side, cmd) => w.cmdFieldRepair(side, cmd.ids, cmd.targetId, cmd.queued),
    garrison: (w, side, cmd) => w.cmdGarrison(side, cmd.ids, cmd.targetId, cmd.queued),
    embark: (w, side, cmd) => w.cmdEmbark(side, cmd.ids, cmd.targetId, cmd.queued),
    evacuate: (w, side, cmd) => w.cmdEvacuate(side, cmd.ids),
    deploy: (w, side, cmd) => w.cmdDeploy(side, cmd.ids),
    unloadAt: (w, side, cmd) => w.cmdUnloadAt(side, cmd.ids, cmd.x, cmd.y, !!cmd.queued),
    unloadOne: (w, side, cmd) => w.cmdUnloadOne(side, cmd.id, cmd.index),
    smoke: (w, side, cmd) => deploySmoke(w, side, cmd.ids),

    // Superweapons, Powers, Doctrine & Hero Skills
    superstrike: (w, side, cmd) => w.cmdSuper(side, cmd.x, cmd.y),
    power: (w, side, cmd) => castPower(w, side, cmd.power, cmd.x, cmd.y),
    unitSkill: (w, side, cmd) => castHeroSkill(w, side, cmd.ids, cmd.x, cmd.y),
    surge: (w, side) => triggerSurge(w, side),
    doctrineProtocol: (w, side, cmd) => castDoctrineProtocol(w, side, cmd.x ?? null, cmd.y ?? null),
    pickChoice: (w, side, cmd) => pickTacticalChoice(w, side, cmd.id),

    // Teamplay & Modes
    ping: (w, side, cmd) => issuePing(w, side, cmd.kind, cmd.x, cmd.y),
    transfer: (w, side, cmd) => transferCredits(w, side, cmd.toSide, cmd.amount),
    contest: (w, side) => rallyRift(w, side),
    pickModule: (w, side, cmd) => pickRiftModule(w, side, cmd.id),
    blink: (w, side, cmd) => castRiftSkill(w, side, cmd),
    field: (w, side, cmd) => castRiftSkill(w, side, cmd),
    nova: (w, side, cmd) => castRiftSkill(w, side, cmd),
    nextWave: (w, side) => (side === w.humanSide && w._survival ? w._survival.callNextWaveEarly() : false),
    rerollChoice: (w, side) => (side === w.humanSide && w._survival ? w._survival.rerollPendingPerks() : false),
    survivalExtract: (w, side) => (side === w.humanSide && w._survival ? w._survival.extractVictory() : false),

    // Audience Interactivity & Broadcast Overtime
    audienceDrop: (w, side, cmd) => cmdAudienceDrop(w, side, cmd),
    audienceMutator: (w, side, cmd) => cmdAudienceMutator(w, side, cmd),
    audienceSupport: (w, side, cmd) => cmdAudienceSupport(w, side, cmd),
    suddenDeath: (w) => cmdSuddenDeath(w),

    // Assistant & Onboarding
    setAutoMacro: (w, side, cmd) => {
      w.autoMacro[side] = !!cmd.enabled;
      if (side === w.humanSide) {
        w.messages.push({
          side,
          text: w.autoMacro[side]
            ? '⚙ 智能后勤副官已上线：低电自动补电厂、矿车全灭自动补线！'
            : '⚙ 智能后勤副官已关闭，切回全手动基地运营',
          ttl: 140,
        });
        w.events.push({ type: 'autoMacro', on: w.autoMacro[side] });
      }
      return true;
    },
    onboardBonus: (w, side) => {
      if (w._onboardBonusClaimed || w.multiHuman || w.observing || (side !== w.humanSide && !w.isHumanSeat(side))) return false;
      w._onboardBonusClaimed = true;
      // V203: 固定 $300 新手补给奖金，绝不信任客户端传入的任意金额
      w.credits[side] = (w.credits[side] || 0) + 300;
      return true;
    },
    resign: (w, side) => {
      if (!w.sides?.[side] || w.eliminated?.has(side)) return false;
      w.sides[side].placing = null;
      for (const e of [...w.entities.values()]) {
        if (e.dead) continue;
        if (e.kind === 'building' && Array.isArray(e.garrison) && e.garrison.length) {
          e.garrison = e.garrison.filter(g => (g.side || e.side) !== side);
        }
        if (e.side !== side) continue;
        if (e.kind === 'building' && BUILDINGS[e.type]?.neutral) {
          e.side = 'neutral';
          if (e.type === 'uplink' && w._spatial) w._spatial.uplinkDirty = true;
          continue;
        }
        if (e.kind === 'unit' && Array.isArray(e.cargo)) e.cargo.length = 0;
        if (e.kind === 'building' && Array.isArray(e.queue)) { e.queue.length = 0; e.progress = 0; }
        w.killEntity(e);
      }
      w.eliminated.add(side);
      w.checkWinner?.();
      return true;
    },
  });
}

export const SERVER_ONLY_COMMANDS = new Set([
  'audienceDrop',
  'audienceMutator',
  'audienceSupport',
  'suddenDeath',
  'onboardBonus',
]);

export const PLAYER_ALLOWED_COMMANDS = new Set([
  'produce', 'cancelProduce', 'prioritizeQueue', 'build', 'placeNearBase', 'cancelPlace',
  'rally', 'clearRally', 'toggleLoop', 'togglePower', 'toggleHoldProd', 'shedPower',
  'sell', 'repairBuilding', 'repairAll',
  'move', 'attackmove', 'formation', 'reverse', 'retreatRepair', 'patrol', 'hold',
  'toggleHoldFire', 'escort', 'callEscort', 'stop', 'scatter',
  'attack', 'forceFire', 'turretFocus', 'attackBridge', 'harvest', 'returnOre',
  'capture', 'hijack', 'fieldRepair', 'garrison', 'embark', 'evacuate', 'deploy',
  'unloadAt', 'unloadOne', 'smoke',
  'superstrike', 'power', 'unitSkill', 'surge', 'doctrineProtocol', 'pickChoice',
  'ping', 'transfer', 'contest', 'pickModule', 'blink', 'field', 'nova',
  'setAutoMacro', 'resign',
]);

export function isPlayerAllowedCommand(type) {
  return typeof type === 'string' && PLAYER_ALLOWED_COMMANDS.has(type);
}

export const RED_ALERT_COMMANDS = createRedAlertCommands();
