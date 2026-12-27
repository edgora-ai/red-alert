// PR #20 局域网多人联机 + 机器人混战 确定性锁步帧同步引擎（纯模拟层，零 DOM，Node 与浏览器同构）
// 采用经典 RTS Lockstep（3 tick = 100ms / 回合，2 回合前瞻缓冲），支持：
// - 任意 2~8 席真人 + AI 机器人混编（含 1v1 / 2v2 双人打电脑 / 4v4 联机混战）
// - 实时 32 位 FNV-1a 状态校验和检测（防帧同步分叉）
// - 玩家断线自动由确定性 AI 机器人接管基地（绝不卡死对局）

import { Commander } from './ai.js';

export const LOCKSTEP_TICKS = 3; // 每回合 3 tick（30Hz 下 100ms）
export const LOCKSTEP_LEAD = 2;  // 2 回合前瞻输入缓冲（200ms 抖动吸收）
export const HASH_INTERVAL_TURNS = 10; // 每 10 回合（1.0s）上报一次全图状态校验和

function clonePlain(v) {
  return JSON.parse(JSON.stringify(v));
}

// 极速确定性 32 位 FNV-1a 世界状态指纹（覆盖帧号、各席资金/击杀/冷却、全实体坐标与血量）
export function computeWorldHash(world) {
  let h = 0x811c9dc5;
  const mixInt = n => {
    const x = n | 0;
    h ^= x & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 16) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (x >>> 24) & 0xff; h = Math.imul(h, 0x01000193);
  };
  const mixStr = s => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
  };

  mixInt(world.tickCount);
  mixStr(world.winner || '');
  for (const side of world.sideIds) {
    mixInt(Math.round((world.credits[side] || 0) * 100));
    mixInt(world.stats[side]?.kills || 0);
    mixInt(world.stats[side]?.lost || 0);
    mixInt(world.superCd[side] || 0);
    mixInt(world.doctrineCd?.[side] || 0);
    mixInt(world.upgrades[side]?.owned?.size || 0);
  }
  const ents = [...world.entities.values()].sort((a, b) => a.id - b.id);
  mixInt(ents.length);
  mixInt(world.mines?.length || 0);
  for (const e of ents) {
    mixInt(e.id);
    mixStr(e.side);
    mixStr(e.type);
    mixInt(Math.round(e.x * 1000));
    mixInt(Math.round(e.y * 1000));
    mixInt(Math.round(e.hp * 100));
    mixInt((e.poweredOff ? 1 : 0) | (e.holdFire ? 2 : 0) | (e.prodPaused ? 4 : 0) | ((e.queue?.length || 0) << 4));
    if (e.focusTargetId != null) mixInt(e.focusTargetId);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

// 挂载到 Match 实例上：拦截本机真人指令改走锁步回合队列，其余 AI 指令继续本地确定性执行
export function createLockstepController({
  match,
  localSide,
  sendTurn,
  onTakeover = null,
  deferInitialFlush = false,
}) {
  const world = match.world;
  const origIssue = world.issueCommand.bind(world);
  const sideOrder = new Map(world.sideIds.map((s, i) => [s, i]));

  let applyingTurn = false;
  let pendingOutgoing = [];
  let nextSendTurn = LOCKSTEP_LEAD;
  let lastSubmittedTurn = LOCKSTEP_LEAD - 1;
  let lastExecutedTurn = -1;
  let lastHash = null;
  let lastHashTick = -1;
  let waitingTurn = null;
  const turns = new Map();

  // 预填前 LOCKSTEP_LEAD 个空回合，开局零等待立即启动
  for (let t = 0; t < LOCKSTEP_LEAD; t++) {
    turns.set(t, { turn: t, commands: [], takeovers: [] });
  }

  // 拦截本机真人操作：优先挂载 L2 CommandRegistry 中间件，推入下一发送回合的指令包；AI 机器人和权威回合回放直接放行
  let unsubLockstep = null;
  if (world.commands?.use) {
    unsubLockstep = world.commands.use((w, side, cmd, next) => {
      if (applyingTurn || side !== localSide) return next();
      if (w.winner || w.observing || !cmd) return false;
      pendingOutgoing.push(clonePlain(cmd));
      return true;
    }, { prepend: true });
  } else {
    world.issueCommand = (side, cmd) => {
      if (applyingTurn || side !== localSide) {
        return origIssue(side, cmd);
      }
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
      const hashPayload = (nextSendTurn % HASH_INTERVAL_TURNS === 0 && lastHash)
        ? { tick: lastHashTick, hash: lastHash }
        : null;
      sendTurn?.({ turn: nextSendTurn, commands: cmds, checksum: hashPayload });
      lastSubmittedTurn = nextSendTurn;
      nextSendTurn++;
    }
  }

  // 开局立即先发第 LOCKSTEP_LEAD 回合空包（deferInitialFlush=true 时由调用方在绑定 lockstep 变量后再显式 flushInitial，消除 Turn-2 同步竞态）
  if (!deferInitialFlush) flushTurnIfDue(0);

  return {
    localSide,
    destroy() { unsubLockstep?.(); unsubLockstep = null; },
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

    // 推进 1 个模拟 tick；若当前处于锁步边界且权威回合包未到达则返回 { advanced: false, waiting: true }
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

        // 1) 断线接管：按权威顺序把离席玩家转为普通 AI 机器人（所有客户端同 tick 执行，绝不分叉）
        for (const dropSide of packet.takeovers) {
          const seat = world.sides[dropSide];
          if (seat && seat.role === 'human') {
            seat.role = 'ai';
            if (!match.commanders.some(c => c.side === dropSide)) {
              match.commanders.push(new Commander(world, dropSide, 'normal', { graceMul: world.graceMul ?? 1 }));
            }
            onTakeover?.(dropSide, seat);
          }
        }

        // 2) 按规范席位序批量执行本回合所有联机玩家的权威指令
        const ordered = [...packet.commands].sort((a, b) => (sideOrder.get(a[0]) ?? 99) - (sideOrder.get(b[0]) ?? 99));
        applyingTurn = true;
        try {
          for (const [side, cmd] of ordered) {
            if (unsubLockstep) world.issueCommand(side, cmd);
            else origIssue(side, cmd);
          }
        } finally {
          applyingTurn = false;
        }
      }

      match.tick();

      if (world.tickCount % (LOCKSTEP_TICKS * HASH_INTERVAL_TURNS) === 0) {
        lastHash = computeWorldHash(world);
        lastHashTick = world.tickCount;
      }

      return { advanced: true, waiting: false, turn: Math.floor(world.tickCount / LOCKSTEP_TICKS), hash: lastHash };
    },

    destroy() {
      world.issueCommand = origIssue;
      turns.clear();
      pendingOutgoing = [];
    },
  };
}
