// L1 Reusable RTS Engine Core — Deterministic World State Checksum & Lockstep Turn Buffer
// Zero game-specific AI/entity imports; games inject optional `onDisconnectTakeover` callback.

export const LOCKSTEP_TICKS = 3;
export const LOCKSTEP_LEAD = 2;
export const HASH_INTERVAL_TURNS = 10;

function fnvMix(h, v) {
  h ^= (v | 0);
  return Math.imul(h, 0x01000193) >>> 0;
}

/**
 * Deterministic 32-bit FNV-1a checksum across core simulation state.
 */
export function computeWorldHash(world) {
  let h = 0x811c9dc5;
  h = fnvMix(h, world.tickCount | 0);
  h = fnvMix(h, world.nextId | 0);
  const sides = world.sideIds || Object.keys(world.sides || {});
  for (const side of sides) {
    h = fnvMix(h, Math.round((world.credits?.[side] || 0) * 10));
    h = fnvMix(h, world.eliminated?.has?.(side) ? 1 : 0);
    h = fnvMix(h, world.superCd?.[side] | 0);
  }
  const ents = [...world.entities.values()].sort((a, b) => a.id - b.id);
  h = fnvMix(h, ents.length);
  for (const e of ents) {
    if (e.dead) continue;
    h = fnvMix(h, e.id);
    h = fnvMix(h, Math.round(e.x * 16));
    h = fnvMix(h, Math.round(e.y * 16));
    h = fnvMix(h, Math.round(e.hp * 4));
    h = fnvMix(h, e.side === 'player' ? 1 : e.side === 'enemy' ? 2 : 3);
  }
  return h.toString(16).padStart(8, '0').toUpperCase();
}

function clonePlain(v) {
  return v ? JSON.parse(JSON.stringify(v)) : v;
}

/**
 * Game-agnostic deterministic lockstep turn buffer using L2 `world.commands.use(...)`.
 */
export function createLockstepCore(world, {
  localSide = null,
  sendTurn = null,
  onTakeover = null,
  onTick = null,
  deferInitialFlush = false,
} = {}) {
  const sideIds = world.sideIds || Object.keys(world.sides || {});
  const sideOrder = new Map(sideIds.map((s, i) => [s, i]));
  let pendingOutgoing = [];
  let applyingTurn = false;
  let nextSendTurn = LOCKSTEP_LEAD;
  let lastSubmittedTurn = LOCKSTEP_LEAD - 1;
  let lastExecutedTurn = -1;
  let lastHash = null;
  let lastHashTick = -1;
  let waitingTurn = null;
  const turns = new Map();

  for (let t = 0; t < LOCKSTEP_LEAD; t++) {
    turns.set(t, { turn: t, commands: [], takeovers: [] });
  }

  let unsub = null;
  if (world.commands?.use) {
    unsub = world.commands.use((w, side, cmd, next) => {
      if (applyingTurn || side !== localSide) return next();
      if (w.winner || w.observing || !cmd) return false;
      pendingOutgoing.push(clonePlain(cmd));
      return true;
    }, { prepend: true });
  }

  function flushTurnIfDue(currentTurn) {
    const target = currentTurn + LOCKSTEP_LEAD;
    while (nextSendTurn <= target) {
      const cmds = pendingOutgoing.length ? pendingOutgoing : [];
      if (pendingOutgoing.length) pendingOutgoing = [];
      const hashPayload = (nextSendTurn % HASH_INTERVAL_TURNS === 0 && lastHash)
        ? { tick: lastHashTick, hash: lastHash }
        : null;
      sendTurn?.({ turn: nextSendTurn, commands: cmds, checksum: hashPayload });
      lastSubmittedTurn = nextSendTurn;
      nextSendTurn++;
    }
  }

  if (!deferInitialFlush) flushTurnIfDue(0);

  return {
    localSide,
    destroy() { unsub?.(); unsub = null; },
    flushInitial() { flushTurnIfDue(0); },
    get currentTurn() { return Math.floor(world.tickCount / LOCKSTEP_TICKS); },
    get waiting() { return waitingTurn !== null; },
    get waitingTurn() { return waitingTurn; },
    get lastHash() { return lastHash; },
    get lastExecutedTurn() { return lastExecutedTurn; },
    get lastSubmittedTurn() { return lastSubmittedTurn; },

    deliverTurn(packet) {
      if (!packet || typeof packet.turn !== 'number') return;
      if (packet.turn <= lastExecutedTurn) return;
      turns.set(packet.turn, {
        turn: packet.turn,
        commands: Array.isArray(packet.commands) ? packet.commands : [],
        takeovers: Array.isArray(packet.takeovers) ? packet.takeovers : [],
      });
      if (waitingTurn === packet.turn) waitingTurn = null;
    },

    stepTick() {
      if (world.winner) return { advanced: false, waiting: false, turn: this.currentTurn, hash: lastHash };
      const curTurn = Math.floor(world.tickCount / LOCKSTEP_TICKS);
      flushTurnIfDue(curTurn);

      if (world.tickCount % LOCKSTEP_TICKS === 0 && curTurn > lastExecutedTurn) {
        const packet = turns.get(curTurn);
        if (!packet) {
          waitingTurn = curTurn;
          return { advanced: false, waiting: true, turn: curTurn, hash: lastHash };
        }
        waitingTurn = null;
        turns.delete(curTurn);
        lastExecutedTurn = curTurn;

        for (const dropSide of packet.takeovers) {
          onTakeover?.(dropSide);
        }

        const ordered = [...packet.commands].sort((a, b) => (sideOrder.get(a[0]) ?? 99) - (sideOrder.get(b[0]) ?? 99));
        applyingTurn = true;
        try {
          for (const [side, cmd] of ordered) {
            world.issueCommand(side, cmd);
          }
        } finally {
          applyingTurn = false;
        }
      }

      if (onTick) onTick();
      else world.tick();

      const nextTurn = Math.floor(world.tickCount / LOCKSTEP_TICKS);
      if (world.tickCount % (LOCKSTEP_TICKS * HASH_INTERVAL_TURNS) === 0) {
        lastHash = computeWorldHash(world);
        lastHashTick = world.tickCount;
      }
      flushTurnIfDue(nextTurn);
      return { advanced: true, waiting: false, turn: nextTurn, hash: lastHash };
    },
  };
}
