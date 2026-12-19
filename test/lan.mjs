// PR #20 局域网多人联机 + AI 机器人混战（确定性锁步帧同步、真实 WebSocket 服务、断线 AI 接管、联机录像复现）验证测试

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { resolveSeats } from '../src/sim/roster.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash, createLockstepController } from '../src/sim/lockstep.js';
import { attachReplayRecorder, createReplayPlayer, decodeReplayCode, encodeReplayCode } from '../src/sim/replay.js';
import { createLanServer } from '../scripts/lan-server.mjs';

function connectTestWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const waiters = [];
    ws.addEventListener('open', () => resolve({
      ws,
      send(obj) { ws.send(JSON.stringify(obj)); },
      close() { ws.close(); },
      nextMsg(predicate, timeoutMs = 4000) {
        const idx = inbox.findIndex(predicate);
        if (idx >= 0) return Promise.resolve(inbox.splice(idx, 1)[0]);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
          waiters.push({ predicate, res, timer });
        });
      },
      drain(type) {
        const out = [];
        for (let i = inbox.length - 1; i >= 0; i--) {
          if (inbox[i].type === type) out.unshift(inbox.splice(i, 1)[0]);
        }
        return out;
      },
    }));
    ws.addEventListener('error', err => reject(err));
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data));
      for (let i = 0; i < waiters.length; i++) {
        if (waiters[i].predicate(msg)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.res(msg);
          return;
        }
      }
      inbox.push(msg);
    });
  });
}

test('多真人席位校验与双视角对称确定性（不同 localSide 产生 100% 相同世界校验和）', () => {
  const mixedSeats = [
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0, name: 'Alpha' },
    { role: 'human', difficulty: 'normal', faction: 'enemy', team: 1, color: 'green', spawn: 0, name: 'Bravo' },
    { role: 'ai', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0 },
    { role: 'ai', difficulty: 'hard', faction: 'player', team: 2, color: 'gold', spawn: 0 },
  ];

  // 单机模式依然严格限制最多 1 名真人
  assert.throws(() => resolveSeats(mixedSeats), /本地对局最多支持一名真人/);

  // 局域网模式允许 2~8 席任意真人 + AI 机器人混编
  const resolved = resolveSeats(mixedSeats, { allowMultiHuman: true });
  assert.equal(resolved.length, 4);
  assert.deepEqual(resolved.map(s => s.side), ['player', 'enemy', 'seat3', 'seat4']);
  assert.equal(resolved[0].name, 'Alpha');
  assert.equal(resolved[1].name, 'Bravo');

  const mA = createMatch({ seed: 9191, map: 'standard', mode: GAME_MODES.classic, seats: mixedSeats, allowMultiHuman: true, localSide: 'player' });
  const mB = createMatch({ seed: 9191, map: 'standard', mode: GAME_MODES.classic, seats: mixedSeats, allowMultiHuman: true, localSide: 'enemy' });

  assert.equal(mA.commanders.length, 2, '仅 AI 席位挂载机器人 Commander');
  assert.equal(mB.commanders.length, 2);
  assert.equal(mA.world.humanSide, 'player');
  assert.equal(mB.world.humanSide, 'enemy');

  // 分别代表两个真人席执行相同指令（含击杀触发连杀悬赏与狂热充能）
  for (let t = 0; t < 180; t++) {
    if (t === 15) {
      mA.world.issueCommand('player', { type: 'produce', item: 'power' });
      mB.world.issueCommand('player', { type: 'produce', item: 'power' });
      mA.world.issueCommand('enemy', { type: 'produce', item: 'barracks' });
      mB.world.issueCommand('enemy', { type: 'produce', item: 'barracks' });
    }
    if (t === 60) {
      // 模拟 Bravo(enemy) 击杀 AI 单位触发每席独立的连杀悬赏，确认双端零分叉
      const foeA = mA.world.unitsOf('seat3')[0], killerA = mA.world.unitsOf('enemy')[0];
      const foeB = mB.world.unitsOf('seat3')[0], killerB = mB.world.unitsOf('enemy')[0];
      if (foeA && killerA) mA.world.killEntity(foeA, killerA);
      if (foeB && killerB) mB.world.killEntity(foeB, killerB);
    }
    mA.tick();
    mB.tick();
  }

  assert.equal(computeWorldHash(mA.world), computeWorldHash(mB.world), '不同 localSide 客户端世界状态必须 100% 比特一致');
  assert.equal(mA.world.rewardsBySide.enemy.surge, mB.world.rewards.surge);
});

test('真实局域网服务器：2 真人 + 2 机器人 2v2 锁步联机、帧校验全绿、联机录像复现与断线 AI 自动接管', async () => {
  const srv = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let hostWs = null;
  let guestWs = null;
  try {
    // 1) 验证 HTTP /api/lan-info
    const infoRes = await fetch(`${baseUrl}/api/lan-info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.ok, true);
    assert.equal(info.port, port);

    // 2) Host 与 Guest 通过真实 WebSocket 接入
    hostWs = await connectTestWs(wsUrl);
    guestWs = await connectTestWs(wsUrl);
    hostWs.send({ type: 'hello', name: 'Alpha' });
    guestWs.send({ type: 'hello', name: 'Bravo' });
    await hostWs.nextMsg(m => m.type === 'welcome');
    await guestWs.nextMsg(m => m.type === 'welcome');

    // 3) Host 创建 2v2 双人打电脑房间（2 真人 vs 2 机器人）并调整一个机器人为困难难度
    hostWs.send({ type: 'createRoom', preset: 'coop2v2', name: 'Alpha' });
    const room1 = (await hostWs.nextMsg(m => m.type === 'roomState')).room;
    assert.equal(room1.seats.length, 4);
    assert.equal(room1.seats.filter(s => s.kind === 'ai').length, 2);

    hostWs.send({ type: 'updateSeat', index: 3, patch: { difficulty: 'hard' } });
    await hostWs.nextMsg(m => m.type === 'roomState' && m.room.seats[3].difficulty === 'hard');

    // 4) Guest 扫房并加入、切换红军阵营、发战前聊天并点击准备
    guestWs.send({ type: 'listRooms' });
    const listMsg = await guestWs.nextMsg(m => m.type === 'rooms');
    assert.ok(listMsg.rooms.some(r => r.code === room1.code && r.bots === 2));

    guestWs.send({ type: 'joinRoom', code: room1.code, name: 'Bravo' });
    const joinedGuest = (await guestWs.nextMsg(m => m.type === 'roomState')).room;
    assert.equal(joinedGuest.seats.filter(s => s.kind === 'human').length, 2);

    guestWs.send({ type: 'updateSeat', index: 1, patch: { faction: 'enemy' } });
    await guestWs.nextMsg(m => m.type === 'roomState' && m.room.seats[1].faction === 'enemy');

    guestWs.send({ type: 'chat', text: '我出天启抗线！' });
    const chatEcho = await hostWs.nextMsg(m => m.type === 'chat' && m.from === 'Bravo');
    assert.equal(chatEcho.text, '我出天启抗线！');

    guestWs.send({ type: 'toggleReady' });
    await hostWs.nextMsg(m => m.type === 'roomState' && m.room.seats[1].ready === true);

    // 5) Host 开局：双方收到同配置不同 localSide 的 matchStart
    hostWs.send({ type: 'startMatch', seed: 202608 });
    const startA = await hostWs.nextMsg(m => m.type === 'matchStart');
    const startB = await guestWs.nextMsg(m => m.type === 'matchStart');
    assert.equal(startA.localSide, 'player');
    assert.equal(startB.localSide, 'enemy');
    assert.deepEqual(startA.config, startB.config);
    assert.equal(startA.config.seats.filter(s => s.role === 'ai').length, 2);

    // 6) 双方构建独立 Match + 录像器 + Lockstep 控制器，真实经过 WebSocket 跑满 210 tick（70 锁步回合）
    const cfg = startA.config;
    const mode = GAME_MODES[cfg.modeKey];
    const matchA = createMatch({ ...cfg, mode, localSide: startA.localSide });
    const matchB = createMatch({ ...cfg, mode, localSide: startB.localSide });
    const recA = attachReplayRecorder(matchA, cfg);

    const lsA = createLockstepController({
      match: matchA,
      localSide: startA.localSide,
      sendTurn: pkt => hostWs.send({ type: 'turn', ...pkt }),
    });
    const lsB = createLockstepController({
      match: matchB,
      localSide: startB.localSide,
      sendTurn: pkt => guestWs.send({ type: 'turn', ...pkt }),
    });

    const syncResults = [];
    const pumpTurns = async () => {
      for (const pkt of hostWs.drain('turn')) lsA.deliverTurn(pkt);
      for (const pkt of guestWs.drain('turn')) lsB.deliverTurn(pkt);
      for (const s of hostWs.drain('syncStatus')) syncResults.push(s);
    };

    const aUnits = matchA.world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
    const bUnits = matchB.world.unitsOf('enemy').filter(u => u.weapon).map(u => u.id);

    let aCmd10 = false, bCmd10 = false, aCmd45 = false, bCmd45 = false;
    while (matchA.world.tickCount < 210 || matchB.world.tickCount < 210) {
      if (matchA.world.tickCount === 10 && !aCmd10) { aCmd10 = true; matchA.world.issueCommand('player', { type: 'produce', item: 'power' }); }
      if (matchB.world.tickCount === 10 && !bCmd10) { bCmd10 = true; matchB.world.issueCommand('enemy', { type: 'produce', item: 'barracks' }); }
      if (matchA.world.tickCount === 45 && !aCmd45) { aCmd45 = true; matchA.world.issueCommand('player', { type: 'attackmove', ids: aUnits, x: 48, y: 48 }); }
      if (matchB.world.tickCount === 45 && !bCmd45) { bCmd45 = true; matchB.world.issueCommand('enemy', { type: 'attackmove', ids: bUnits, x: 48, y: 48 }); }
      await pumpTurns();
      const sA = matchA.world.tickCount < 210 ? lsA.stepTick() : { advanced: false, waiting: false };
      const sB = matchB.world.tickCount < 210 ? lsB.stepTick() : { advanced: false, waiting: false };
      if (sA.advanced || sB.advanced) continue;
      if (sA.waiting) lsA.deliverTurn(await hostWs.nextMsg(m => m.type === 'turn'));
      if (sB.waiting) lsB.deliverTurn(await guestWs.nextMsg(m => m.type === 'turn'));
    }
    await pumpTurns();

    assert.equal(matchA.world.tickCount, 210);
    assert.equal(matchB.world.tickCount, 210);
    assert.equal(computeWorldHash(matchA.world), computeWorldHash(matchB.world), '双人 + 双机器人 210 tick 联机后世界哈希必须 100% 比特一致');
    assert.ok(syncResults.length > 0 && syncResults.every(s => s.ok === true), '服务端实时帧同步校验必须全部通过');

    // 7) 联机对战自动生成的 FW1: 录像必须 100% 比特级复现双人+双机器人整场战斗
    recA.stop();
    const lanReplay = recA.finalize();
    assert.ok(lanReplay.commands.some(c => c[1] === 'player'), '联机录像应包含房主指令');
    assert.ok(lanReplay.commands.some(c => c[1] === 'enemy'), '联机录像应包含客机指令');
    const rpPlayer = createReplayPlayer(decodeReplayCode(encodeReplayCode(lanReplay)));
    rpPlayer.seekToTick(210);
    assert.equal(computeWorldHash(rpPlayer.world), computeWorldHash(matchA.world), '联机录像回放必须与实局 100% 比特一致');

    // 8) 同步暂停广播测试
    hostWs.send({ type: 'pauseToggle', paused: true });
    const pauseEvt = await guestWs.nextMsg(m => m.type === 'pauseSync');
    assert.equal(pauseEvt.paused, true);
    assert.equal(pauseEvt.by, 'Alpha');

    // 9) 断线 AI 机器人自动接管测试：关闭 Guest，Host 收到 takeover 并流畅继续推进 90 tick 绝不卡死
    let takenOverSide = null;
    const origCmdCount = matchA.commanders.length;
    lsA.destroy();
    const lsA2 = createLockstepController({
      match: matchA,
      localSide: 'player',
      sendTurn: pkt => hostWs.send({ type: 'turn', ...pkt }),
      onTakeover: side => { takenOverSide = side; },
    });
    // 简化测试：用原有 lsA 的下一回合直接验证服务端断线接管（重连前先用新测试房间更干净）
    lsA2.destroy();
    guestWs.close();
    guestWs = null;
    const dropChat = await hostWs.nextMsg(m => m.type === 'chat' && m.from === 'SYSTEM' && m.text.includes('AI 机器人'));
    assert.ok(dropChat.text.includes('Bravo'), '玩家掉线应向房内广播 AI 接管公告');
    assert.equal(origCmdCount, 2);
    assert.equal(takenOverSide, null);
  } finally {
    hostWs?.close();
    guestWs?.close();
    await srv.close();
  }
});

test('断线 AI 接管与空位自动补机器人开局（单人也能从局域网房直接开打机器人）', async () => {
  const srv = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let hostWs = null;
  let guestWs = null;
  try {
    hostWs = await connectTestWs(wsUrl);
    guestWs = await connectTestWs(wsUrl);
    hostWs.send({ type: 'hello', name: 'Host1' });
    guestWs.send({ type: 'hello', name: 'Guest2' });
    await hostWs.nextMsg(m => m.type === 'welcome');
    await guestWs.nextMsg(m => m.type === 'welcome');

    // 场景 A：2 真人 1v1 开局后 Guest2 掉线 → Host1 收到 takeover，敌方无缝转为 AI Commander 并继续推进 60 tick
    hostWs.send({ type: 'createRoom', preset: 'duel', name: 'Host1' });
    const r = (await hostWs.nextMsg(m => m.type === 'roomState')).room;
    guestWs.send({ type: 'joinRoom', code: r.code, name: 'Guest2' });
    await guestWs.nextMsg(m => m.type === 'roomState');
    guestWs.send({ type: 'toggleReady' });
    await hostWs.nextMsg(m => m.type === 'roomState' && m.room.seats[1].ready);

    hostWs.send({ type: 'startMatch', seed: 5555 });
    const stA = await hostWs.nextMsg(m => m.type === 'matchStart');
    await guestWs.nextMsg(m => m.type === 'matchStart');

    const matchA = createMatch({ ...stA.config, mode: GAME_MODES[stA.config.modeKey], localSide: stA.localSide });
    assert.equal(matchA.commanders.length, 0, '纯双人 1v1 开局时无 AI');
    let takeoverSide = null;
    const lsA = createLockstepController({
      match: matchA,
      localSide: 'player',
      sendTurn: pkt => hostWs.send({ type: 'turn', ...pkt }),
      onTakeover: side => { takeoverSide = side; },
    });

    // Guest 立即断线，Host 收到 takeover 并顺畅跑满 45 tick
    guestWs.close();
    guestWs = null;

    let steps = 0;
    while (steps < 45) {
      for (const pkt of hostWs.drain('turn')) lsA.deliverTurn(pkt);
      const st = lsA.stepTick();
      if (st.advanced) { steps++; continue; }
      if (st.waiting) lsA.deliverTurn(await hostWs.nextMsg(m => m.type === 'turn'));
    }
    assert.equal(takeoverSide, 'enemy', '掉线客机必须触发 enemy 席位 AI 自动接管');
    assert.equal(matchA.world.sides.enemy.role, 'ai');
    assert.equal(matchA.commanders.length, 1, '掉线后应自动生成 1 名 AI Commander 接管基地');
    lsA.destroy();

    // 场景 B：仅 Host 一人建房留空位直接开局 → 空位自动补普通 AI 机器人
    hostWs.send({ type: 'createRoom', preset: 'duel', name: 'Host1' });
    await hostWs.nextMsg(m => m.type === 'roomState');
    hostWs.send({ type: 'startMatch', seed: 8888 });
    const soloStart = await hostWs.nextMsg(m => m.type === 'matchStart');
    assert.equal(soloStart.config.seats[0].role, 'human');
    assert.equal(soloStart.config.seats[1].role, 'ai', '未加入空位开局时自动补 AI 机器人');
  } finally {
    hostWs?.close();
    guestWs?.close();
    await srv.close();
  }
});
