// Red Alert L4 Deterministic Lockstep Adapter
// Thin game adapter delegating checksum hashing, turn buffering, command middleware & teardown
// directly to pure L1 `src/engine/lockstepCore.js`.

import {
  LOCKSTEP_TICKS,
  LOCKSTEP_LEAD,
  HASH_INTERVAL_TURNS,
  computeWorldHash as coreComputeWorldHash,
  createLockstepCore,
} from '../engine/lockstepCore.js';
import { Commander } from './ai.js';

export { LOCKSTEP_TICKS, LOCKSTEP_LEAD, HASH_INTERVAL_TURNS };

const RED_ALERT_HASH_HOOKS = {
  hashSideExtra(world, side, { mixInt }) {
    mixInt(world.stats?.[side]?.kills || 0);
    mixInt(world.stats?.[side]?.lost || 0);
    mixInt(world.superCd?.[side] || 0);
    mixInt(world.doctrineCd?.[side] || 0);
    mixInt(world.upgrades?.[side]?.owned?.size || 0);
  },
  hashWorldExtra(world, { mixInt }) {
    mixInt(world.mines?.length || 0);
  },
  hashEntityExtra(e, { mixInt }) {
    mixInt((e.poweredOff ? 1 : 0) | (e.holdFire ? 2 : 0) | (e.prodPaused ? 4 : 0) | ((e.queue?.length || 0) << 4));
    if (e.focusTargetId != null) mixInt(e.focusTargetId);
  },
};

export function computeWorldHash(world) {
  return coreComputeWorldHash(world, RED_ALERT_HASH_HOOKS);
}

export function createLockstepController({
  match,
  localSide,
  sendTurn,
  onTakeover = null,
  deferInitialFlush = false,
}) {
  const world = match.world;
  return createLockstepCore(world, {
    localSide,
    sendTurn,
    deferInitialFlush,
    hashWorld: computeWorldHash,
    onTick: () => match.tick(),
    onTakeover: dropSide => {
      const seat = world.sides[dropSide];
      if (seat && seat.role === 'human') {
        seat.role = 'ai';
        if (!match.commanders.some(c => c.side === dropSide)) {
          match.commanders.push(new Commander(world, dropSide, 'normal', { graceMul: world.graceMul ?? 1 }));
        }
        onTakeover?.(dropSide, seat);
      }
    },
  });
}
