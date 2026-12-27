// L1 Reusable RTS Engine Core — Deterministic World State Checksum & Lockstep Turn Buffer
// Zero game-specific literals, faction names, or AI imports; games inject optional hash/takeover hooks.

export const LOCKSTEP_TICKS = 3;
export const LOCKSTEP_LEAD = 2;
export const HASH_INTERVAL_TURNS = 10;

export function createFnvHasher(seed = 0x811c9dc5) {
  let h = seed >>> 0;
  const mixInt = n => {
    const x = n | 0;
    h ^= x & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 16) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 24) & 0xff; h = Math.imul(h, 0x01000193);
  };
  const mixStr = s => {
    const str = String(s ?? '');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0xff;
    h = Math.imul(h, 0x01000193);
  };
  const digest = () => (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return { mixInt, mixStr, digest };
}

/**
 * Deterministic 32-bit FNV-1a checksum across core simulation state.
 * Works for arbitrary faction/side identifiers and supports game-specific extension hooks.
 */
export function computeWorldHash(world, {
  hashSideExtra = null,
  hashWorldExtra = null,
  hashEntityExtra = null,
} = {}) {
  const hasher = createFnvHasher();
  const { mixInt, mixStr } = hasher;

  mixInt(world.tickCount | 0);
  mixStr(world.winner || '');
  const sides = world.sideIds || Object.keys(world.sides || {});
  for (const side of sides) {
    mixStr(side);
    mixInt(Math.round((world.credits?.[side] || 0) * 100));
    mixInt(world.eliminated?.has?.(side) ? 1 : 0);
    if (hashSideExtra) hashSideExtra(world, side, hasher);
  }
  if (hashWorldExtra) hashWorldExtra(world, hasher);

  const ents = [...world.entities.values()].filter(e => !e.dead).sort((a, b) => a.id - b.id);
  mixInt(ents.length);
  for (const e of ents) {
    mixInt(e.id);
    mixStr(e.side);
    mixStr(e.type);
    mixInt(Math.round(e.x * 1000));
    mixInt(Math.round(e.y * 1000));
    mixInt(Math.round(e.hp * 100));
    if (hashEntityExtra) hashEntityExtra(e, hasher);
  }
  return hasher.digest();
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
  hashWorld = w => (typeof w?.stateHash === 'function' ? w.stateHash() : computeWorldHash(w)),
  deferInitialFlush = false,
} = {}) {
  const sideIds = world.sideIds || Object.keys(world.sides || {});
  const sideOrder = new Map(sideIds.map((s, i) => [s, i]));
  const origIssue = typeof world.issueCommand === 'function' ? world.issueCommand.bind(world) : null;
  let pendingOutgoing = [];
  let applyingTurn = false;
  let nextSendTurn = LOCKSTEP_LEAD;
  let lastSubmittedTurn = LOCKSTEP_LEAD - 1;
  let lastExecutedTurn = -1;
  let lastHash = null;
  let lastHashTick = -1;
  let lastSentHashTick = -1;
  let waitingTurn = null;
  const turns = new Map();

  for (let t = 0; t < LOCKSTEP_LEAD; t++) {
    turns.set(t, { turn: t, commands: [], takeovers: [] });
  }

  let unsub = null;
  let patchedIssue = false;
  if (world.commands?.use) {
    unsub = world.commands.use((w, side, cmd, next) => {
      if (applyingTurn || side !== localSide) return next();
      if (w.winner || w.observing || !cmd) return false;
      pendingOutgoing.push(clonePlain(cmd));
      return true;
    }, { prepend: true });
  } else if (origIssue) {
    patchedIssue = true;
    world.issueCommand = (side, cmd) => {
      if (applyingTurn || side !== localSide) return origIssue(side, cmd);
      if (world.winner || world.observing || !cmd) return false;
      pendingOutgoing.push(clonePlain(cmd));
      return true;
    };
  }

  function flushTurnIfDue(currentTurn) {
    const target = currentTurn + LOCKSTEP_LEAD;
    while (nextSendTurn <= target) {
      const cmds = pendingOutgoing.length ? pendingOutgoing : [];
      if (pendingOutgoing.length) pendingOutgoing = [];
      const hashPayload = (lastHash && lastHashTick > lastSentHashTick)
        ? { tick: lastHashTick, hash: lastHash }
        : null;
      if (hashPayload) lastSentHashTick = lastHashTick;
      sendTurn?.({ turn: nextSendTurn, commands: cmds, checksum: hashPayload });
      lastSubmittedTurn = nextSendTurn;
      nextSendTurn++;
    }
  }

  if (!deferInitialFlush) flushTurnIfDue(0);

  return {
    localSide,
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
            if (unsub || !patchedIssue) world.issueCommand(side, cmd);
            else origIssue(side, cmd);
          }
        } finally {
          applyingTurn = false;
        }
      }

      if (onTick) onTick();
      else world.tick();

      const nextTurn = Math.floor(world.tickCount / LOCKSTEP_TICKS);
      if (world.tickCount % (LOCKSTEP_TICKS * HASH_INTERVAL_TURNS) === 0) {
        lastHash = hashWorld(world);
        lastHashTick = world.tickCount;
      }
      return { advanced: true, waiting: false, turn: nextTurn, hash: lastHash };
    },

    destroy() {
      unsub?.();
      unsub = null;
      if (patchedIssue && origIssue) {
        world.issueCommand = origIssue;
        patchedIssue = false;
      }
      turns.clear();
      pendingOutgoing = [];
      waitingTurn = null;
    },
  };
}
