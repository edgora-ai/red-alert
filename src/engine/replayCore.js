// L1 Reusable RTS Engine Core — Deterministic Command Replay Recorder & Player Core
// Zero game-specific imports or wall-clock calls; works with any L2 `CommandRegistry`-enabled world.

function clonePlain(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

export function encodeBase64Url(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64url');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(code) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(code, 'base64url').toString('utf8');
  }
  let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Attach a deterministic command recorder via L2 `world.commands.use(...)`.
 */
export function createReplayRecorder(world, config = {}, {
  shouldRecord = () => true,
  seedCommands = null,
} = {}) {
  const commands = Array.isArray(seedCommands) ? clonePlain(seedCommands) : [];
  let active = true;
  let unsub = null;

  if (world.commands?.use) {
    unsub = world.commands.use((w, side, cmd, next) => {
      const ok = next();
      const known = !w.commands?.has || (cmd && w.commands.has(cmd.type));
      if (active && ok !== false && known && cmd && shouldRecord(w, side, cmd)) {
        commands.push([w.tickCount, side, clonePlain(cmd)]);
      }
      return ok;
    });
  } else if (typeof world.issueCommand === 'function') {
    const origIssue = world.issueCommand.bind(world);
    world.issueCommand = (side, cmd) => {
      const ok = origIssue(side, cmd);
      if (active && ok !== false && cmd && shouldRecord(world, side, cmd)) {
        commands.push([world.tickCount, side, clonePlain(cmd)]);
      }
      return ok;
    };
    unsub = () => { world.issueCommand = origIssue; };
  }

  return {
    config: clonePlain(config),
    commands,
    stop() {
      active = false;
      unsub?.();
      unsub = null;
    },
    finalize(meta = {}) {
      const lastCmdTick = commands.length ? commands[commands.length - 1][0] + 1 : 0;
      return {
        v: 1,
        config: clonePlain(config),
        commands: clonePlain(commands),
        endTick: Math.max(world.tickCount || 0, lastCmdTick),
        meta: clonePlain(meta),
      };
    },
  };
}

/**
 * Deterministic replay playback & random-access seek controller for any SimWorld factory.
 */
export function createReplayPlayerCore(replay, {
  createWorld,
  tickWorld = null,
  onReset = null,
  onBeforeCommands = null,
} = {}) {
  if (!replay || !replay.config || !Array.isArray(replay.commands) || typeof createWorld !== 'function') {
    return null;
  }
  const cmds = clonePlain(replay.commands).sort((a, b) => a[0] - b[0]);
  const endTick = Math.max(1, replay.endTick || (cmds.length ? cmds[cmds.length - 1][0] + 1 : 1));
  let world = null;
  let cmdIdx = 0;

  function reset() {
    world = createWorld(clonePlain(replay.config));
    cmdIdx = 0;
    onReset?.(world);
    return world;
  }

  reset();

  function dispatchDue() {
    onBeforeCommands?.(world);
    while (cmdIdx < cmds.length && cmds[cmdIdx][0] <= world.tickCount) {
      const [, side, cmd] = cmds[cmdIdx++];
      world.issueCommand(side, clonePlain(cmd));
    }
  }

  function step({ onAfterTick = null } = {}) {
    if (!world || world.winner || (world.tickCount >= endTick && cmdIdx >= cmds.length)) return false;
    dispatchDue();
    if (tickWorld) tickWorld(world);
    else world.tick();
    onAfterTick?.(world);
    return true;
  }

  function seekToTick(targetTick, { onAfterTick = null } = {}) {
    const goal = Math.max(0, Math.min(endTick, Math.floor(targetTick)));
    if (!world || goal < world.tickCount) reset();
    let guard = goal - world.tickCount + 4;
    while (world.tickCount < goal && !world.winner && guard-- > 0) {
      dispatchDue();
      if (tickWorld) tickWorld(world);
      else world.tick();
      onAfterTick?.(world, goal);
    }
    return world;
  }

  return {
    replay,
    endTick,
    get commands() { return cmds; },
    get world() { return world; },
    get cursor() { return cmdIdx; },
    reset,
    step,
    seekToTick,
  };
}
