#!/usr/bin/env node
// PR #20 零依赖局域网联机服务器（同端口 HTTP 静态服务 + RFC 6455 WebSocket 房间与锁步转发）
// 用法：npm run lan  或  node scripts/lan-server.mjs [port]
// 支持同 Wi-Fi / 局域网 2~8 席「真人 + AI 机器人」混编对局、房号邀请、实时帧校验与断线 AI 接管。

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAINTS, resolveSeats } from '../src/sim/roster.js';
import { getLanAddresses, attachWebSocket, writeWebSocketHandshake } from './shared/wsFrame.mjs';
import { isAllowedCorsOrigin, STATIC_MIME_TYPES as MIME, isAllowedPublicStaticPath } from './shared/httpSecurity.mjs';
import { LAN_ROOM_STATUS } from './shared/states.mjs';
import { isPlayerAllowedCommand } from '../src/sim/agentProtocol.js';
export { getLanAddresses };

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAINT_KEYS = Object.keys(PAINTS);
const MAX_WS_CLIENTS = 128;
const MAX_ROOMS = 32;
const MAX_CHAT_HISTORY = 40;
const MAX_PENDING_HASH_TICKS = 32;
const MAX_TURN_LOOKAHEAD = 32;
const MAX_COMMANDS_PER_TURN = 64;

function makeRoomCode(existing) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 64; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += chars[crypto.randomInt(chars.length)];
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function buildPresetSeats(preset, hostClient) {
  const humanHost = {
    kind: 'human', clientId: hostClient.id, name: hostClient.name, ready: true,
    difficulty: 'normal', faction: 'player', team: 1, color: PAINT_KEYS[0], spawn: 0,
  };
  const openSlot = (idx, team, faction) => ({
    kind: 'open', clientId: null, name: '', ready: false,
    difficulty: 'normal', faction, team, color: PAINT_KEYS[idx], spawn: 0,
  });
  const aiSlot = (idx, team, faction, difficulty = 'normal') => ({
    kind: 'ai', clientId: null, name: '', ready: true,
    difficulty, faction, team, color: PAINT_KEYS[idx], spawn: 0,
  });

  if (preset === 'coop2v2') {
    // 2 名局域网真人（1 队）联手对抗 2 名 AI 机器人（2 队）
    return [
      humanHost,
      openSlot(1, 1, 'player'),
      aiSlot(2, 2, 'enemy', 'normal'),
      aiSlot(3, 2, 'enemy', 'normal'),
    ];
  }
  if (preset === 'skirmish4') {
    // 2 真人位 + 2 机器人四方混战
    return [
      humanHost,
      openSlot(1, 2, 'enemy'),
      aiSlot(2, 3, 'player', 'normal'),
      aiSlot(3, 4, 'enemy', 'normal'),
    ];
  }
  if (preset === 'war8') {
    // 4v4 史诗混战：2 真人位 + 6 机器人
    return [
      humanHost,
      openSlot(1, 2, 'enemy'),
      aiSlot(2, 1, 'player', 'normal'),
      aiSlot(3, 2, 'enemy', 'normal'),
      aiSlot(4, 1, 'player', 'normal'),
      aiSlot(5, 2, 'enemy', 'normal'),
      aiSlot(6, 1, 'player', 'hard'),
      aiSlot(7, 2, 'enemy', 'hard'),
    ];
  }
  // 默认 'duel'：1v1 局域网真人对决（也可随时加机器人扩成 2v2 / 4v4）
  return [humanHost, openSlot(1, 2, 'enemy')];
}

function nextUnusedColor(seats) {
  const used = new Set(seats.map(s => s.color));
  return PAINT_KEYS.find(c => !used.has(c)) || PAINT_KEYS[0];
}

export function createLanServer({ port = 8080, host = '0.0.0.0', rootDir = ROOT_DIR, silent = false, wsIdleTimeoutMs = 30000 } = {}) {
  let nextClientId = 1;
  const clients = new Map(); // id -> { id, name, ws, roomCode }
  const rooms = new Map();   // code -> room

  function summarizeRoom(room) {
    const humans = room.seats.filter(s => s.kind === 'human').length;
    const opens = room.seats.filter(s => s.kind === 'open').length;
    const bots = room.seats.filter(s => s.kind === 'ai').length;
    const hostSeat = room.seats.find(s => s.clientId === room.hostId);
    return {
      code: room.code,
      hostName: hostSeat?.name || 'Host',
      status: room.status,
      map: room.config.map,
      modeKey: room.config.modeKey,
      humans,
      opens,
      bots,
      total: room.seats.length,
    };
  }

  function listRoomSummaries() {
    return [...rooms.values()].filter(r => r.status === LAN_ROOM_STATUS.LOBBY).map(summarizeRoom);
  }

  function serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      config: { ...room.config },
      seats: room.seats.map((s, idx) => ({
        index: idx,
        kind: s.kind,
        clientId: s.clientId,
        name: s.name,
        ready: s.ready,
        difficulty: s.difficulty,
        faction: s.faction,
        team: s.team,
        color: s.color,
        spawn: s.spawn,
      })),
      chat: room.chat.slice(-24),
    };
  }

  function broadcastRoom(room, payload) {
    for (const cid of room.members) {
      clients.get(cid)?.ws.sendJson(payload);
    }
  }

  function broadcastRoomList() {
    const list = listRoomSummaries();
    for (const c of clients.values()) {
      if (!c.roomCode) c.ws.sendJson({ type: 'rooms', rooms: list });
    }
  }

  function getUrls(actualPort) {
    const ips = getLanAddresses();
    const out = ips.map(ip => `http://${ip}:${actualPort}/`);
    out.push(`http://localhost:${actualPort}/`);
    return out;
  }

  function pushRoomChat(room, entry) {
    room.chat.push(entry);
    if (room.chat.length > MAX_CHAT_HISTORY) {
      room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
    }
    return entry;
  }

  function flushLockstepTurns(room) {
    const m = room.match;
    if (!m) return;
    while (true) {
      const turn = m.nextBroadcastTurn;
      const bucket = m.submissions.get(turn);
      if (!bucket) break;
      const allSubmitted = [...m.activeSides].every(side => bucket.has(side));
      if (!allSubmitted) break;

      const merged = [];
      for (const side of m.sideOrder) {
        const sub = bucket.get(side);
        if (!sub) continue;
        for (const cmd of sub.commands) merged.push([side, cmd]);
        if (sub.checksum && typeof sub.checksum.tick === 'number' && sub.checksum.hash) {
          let tickMap = m.hashes.get(sub.checksum.tick);
          if (!tickMap) { tickMap = new Map(); m.hashes.set(sub.checksum.tick, tickMap); }
          tickMap.set(side, sub.checksum.hash);
          if (tickMap.size === m.activeSides.size && m.activeSides.size > 1) {
            const unique = new Set(tickMap.values());
            broadcastRoom(room, {
              type: 'syncStatus',
              tick: sub.checksum.tick,
              ok: unique.size === 1,
              hashes: Object.fromEntries(tickMap),
            });
            m.hashes.delete(sub.checksum.tick);
          } else if (m.hashes.size > MAX_PENDING_HASH_TICKS) {
            const oldestTick = m.hashes.keys().next().value;
            if (oldestTick !== undefined) m.hashes.delete(oldestTick);
          }
        }
      }

      const takeovers = m.pendingTakeovers.splice(0, m.pendingTakeovers.length);
      m.submissions.delete(turn);
      m.nextBroadcastTurn++;
      for (const staleTurn of m.submissions.keys()) {
        if (staleTurn < m.nextBroadcastTurn) m.submissions.delete(staleTurn);
      }
      broadcastRoom(room, { type: 'turn', turn, commands: merged, takeovers });
    }
  }

  function releaseSeatAndHost(room, clientId) {
    for (const s of room.seats) {
      if (s.clientId === clientId) {
        s.kind = 'open';
        s.clientId = null;
        s.name = '';
        s.ready = false;
      }
    }
    if (room.hostId === clientId && room.members.size > 0) {
      room.hostId = [...room.members][0];
      const newHostSeat = room.seats.find(s => s.clientId === room.hostId);
      if (newHostSeat) newHostSeat.ready = true;
    }
  }

  function resetRoomToLobby(room) {
    room.status = LAN_ROOM_STATUS.LOBBY;
    room.match = null;
    for (const s of room.seats) {
      if (s.kind === 'human' && !room.members.has(s.clientId)) {
        s.kind = 'open';
        s.clientId = null;
        s.name = '';
        s.ready = false;
      } else if (s.kind === 'human' && s.clientId !== room.hostId) {
        s.ready = false;
      }
    }
    broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
    broadcastRoomList();
  }

  function removeClientFromRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;
    room.members.delete(client.id);
    releaseSeatAndHost(room, client.id);

    if (room.status === LAN_ROOM_STATUS.PLAYING && room.match) {
      const m = room.match;
      const side = m.clientToSide.get(client.id);
      if (side && m.activeSides.has(side)) {
        m.activeSides.delete(side);
        m.endedSides?.delete(side);
        m.pendingTakeovers.push(side);
        const sysEntry = pushRoomChat(room, {
          from: 'SYSTEM',
          text: `${client.name} 已断开连接，AI 机器人正在接管其基地！`,
          at: Date.now(),
        });
        broadcastRoom(room, { type: 'chat', ...sysEntry });
        // 如果仍有存活真人且当前回合只差掉线玩家，立即推进避免卡死
        if (m.activeSides.size > 0) flushLockstepTurns(room);
      }
      if (room.members.size === 0) {
        rooms.delete(room.code);
        broadcastRoomList();
      } else if (m.activeSides.size === 0) {
        resetRoomToLobby(room);
      }
      return;
    }

    if (room.members.size === 0) {
      rooms.delete(room.code);
      broadcastRoomList();
      return;
    }
    broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
    broadcastRoomList();
  }

  function handleMessage(client, msg, actualPort) {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ping') {
      client.ws.sendJson({ type: 'pong', t: msg.t });
      return;
    }

    if (msg.type === 'hello') {
      if (typeof msg.name === 'string' && msg.name.trim()) {
        client.name = msg.name.trim().slice(0, 18);
      }
      client.ws.sendJson({
        type: 'welcome',
        clientId: client.id,
        name: client.name,
        lanUrls: getUrls(actualPort),
        rooms: listRoomSummaries(),
      });
      return;
    }

    if (msg.type === 'listRooms') {
      client.ws.sendJson({ type: 'rooms', rooms: listRoomSummaries() });
      return;
    }

    if (msg.type === 'createRoom') {
      removeClientFromRoom(client);
      if (rooms.size >= MAX_ROOMS) {
        client.ws.sendJson({ type: 'error', message: '当前房间数已达上限，请稍后再试' });
        return;
      }
      if (typeof msg.name === 'string' && msg.name.trim()) client.name = msg.name.trim().slice(0, 18);
      const code = makeRoomCode(rooms);
      const room = {
        code,
        hostId: client.id,
        status: LAN_ROOM_STATUS.LOBBY,
        members: new Set([client.id]),
        config: { map: 'standard', modeKey: 'classic', fund: 5000, graceMul: 1, limit: 'auto' },
        seats: buildPresetSeats(msg.preset || 'duel', client),
        chat: [{ from: 'SYSTEM', text: `房间 ${code} 已创建 · 可自由混合添加局域网真人与 AI 机器人`, at: Date.now() }],
        match: null,
      };
      rooms.set(code, room);
      client.roomCode = code;
      client.ws.sendJson({ type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'joinRoom') {
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) { client.ws.sendJson({ type: 'error', message: `未找到房间 ${code}` }); return; }
      if (room.status !== LAN_ROOM_STATUS.LOBBY) { client.ws.sendJson({ type: 'error', message: `房间 ${code} 已开战` }); return; }
      if (typeof msg.name === 'string' && msg.name.trim()) client.name = msg.name.trim().slice(0, 18);
      removeClientFromRoom(client);

      let slot = room.seats.find(s => s.kind === 'open');
      if (!slot && room.seats.length < 8) {
        slot = {
          kind: 'open', clientId: null, name: '', ready: false, difficulty: 'normal',
          faction: room.seats.length % 2 ? 'enemy' : 'player',
          team: (room.seats.length % 2) + 1,
          color: nextUnusedColor(room.seats),
          spawn: 0,
        };
        room.seats.push(slot);
      }
      if (!slot) { client.ws.sendJson({ type: 'error', message: `房间 ${code} 席位已满` }); return; }

      slot.kind = 'human';
      slot.clientId = client.id;
      slot.name = client.name;
      slot.ready = false;
      room.members.add(client.id);
      client.roomCode = code;
      pushRoomChat(room, { from: 'SYSTEM', text: `${client.name} 加入战区房间`, at: Date.now() });
      broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'leaveRoom') {
      removeClientFromRoom(client);
      client.ws.sendJson({ type: 'leftRoom', rooms: listRoomSummaries() });
      return;
    }

    const room = client.roomCode ? rooms.get(client.roomCode) : null;
    if (!room) return;

    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 140);
      if (!text) return;
      const entry = pushRoomChat(room, { from: client.name, text, at: Date.now() });
      broadcastRoom(room, { type: 'chat', ...entry });
      return;
    }

    if (msg.type === 'pauseToggle' && room.status === LAN_ROOM_STATUS.PLAYING) {
      broadcastRoom(room, { type: 'pauseSync', paused: !!msg.paused, by: client.name });
      return;
    }

    if (msg.type === 'turn' && room.status === LAN_ROOM_STATUS.PLAYING && room.match) {
      const m = room.match;
      const side = m.clientToSide.get(client.id);
      if (!side || !m.activeSides.has(side)) return;
      const turn = Number(msg.turn);
      if (!Number.isInteger(turn) || turn < m.nextBroadcastTurn || turn > m.nextBroadcastTurn + MAX_TURN_LOOKAHEAD) return;
      const rawCmds = Array.isArray(msg.commands) ? msg.commands.slice(0, MAX_COMMANDS_PER_TURN) : [];
      const cmds = rawCmds
        .filter(c => c && isPlayerAllowedCommand(c.type))
        .map(c => { const { force: _f, ...safe } = c; return safe; });
      let bucket = m.submissions.get(turn);
      if (!bucket) { bucket = new Map(); m.submissions.set(turn, bucket); }
      if (!bucket.has(side)) {
        bucket.set(side, {
          commands: cmds,
          checksum: msg.checksum || null,
        });
        flushLockstepTurns(room);
      }
      return;
    }

    if (msg.type === 'matchEnd' && room.status === LAN_ROOM_STATUS.PLAYING && room.match) {
      const m = room.match;
      const side = m.clientToSide.get(client.id);
      if (!side) return;
      m.endedSides.add(side);
      // If other human players are still actively playing, wait until all active humans report matchEnd
      // (unless this caller explicitly left mid-match via `abort` -> hand their seat to AI without breaking others!)
      const allEnded = [...m.activeSides].every(s => m.endedSides.has(s));
      if (!allEnded) {
        if ((msg.earlyLeave || !msg.matchOver) && m.activeSides.has(side)) {
          m.activeSides.delete(side);
          m.pendingTakeovers.push(side);
          const sysEntry = pushRoomChat(room, {
            from: 'SYSTEM',
            text: `${client.name} 提前退场，AI 机器人接管其部队！`,
            at: Date.now(),
          });
          broadcastRoom(room, { type: 'chat', ...sysEntry });
          if (m.activeSides.size > 0) flushLockstepTurns(room);
        }
        if ([...m.activeSides].some(s => !m.endedSides.has(s))) return;
      }
      resetRoomToLobby(room);
      return;
    }

    // 以下仅大厅阶段允许修改房间与席位
    if (room.status !== LAN_ROOM_STATUS.LOBBY) return;
    const isHost = room.hostId === client.id;

    if (msg.type === 'toggleReady') {
      const seat = room.seats.find(s => s.clientId === client.id);
      if (seat && !isHost) {
        seat.ready = !seat.ready;
        broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      }
      return;
    }

    if (msg.type === 'updateConfig' && isHost && msg.patch) {
      const p = msg.patch;
      if (['standard', 'river', 'maze', 'plains', 'urban', 'arctic'].includes(p.map)) room.config.map = p.map;
      if (['classic', 'apex', 'blitz', 'fast', 'rift'].includes(p.modeKey)) room.config.modeKey = p.modeKey === 'fast' ? 'blitz' : p.modeKey;
      if ([3000, 5000, 8000, 10000].includes(Number(p.fund))) room.config.fund = Number(p.fund);
      if ([0.5, 1, 1.6].includes(Number(p.graceMul))) room.config.graceMul = Number(p.graceMul);
      if (p.limit === 'auto' || [0, 10, 20, 30].includes(Number(p.limit))) room.config.limit = p.limit;
      broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'addSeat' && isHost && room.seats.length < 8) {
      const kind = msg.kind === 'open' ? 'open' : 'ai';
      room.seats.push({
        kind,
        clientId: null,
        name: '',
        ready: kind === 'ai',
        difficulty: ['easy', 'normal', 'hard'].includes(msg.difficulty) ? msg.difficulty : 'normal',
        faction: room.seats.length % 2 ? 'enemy' : 'player',
        team: (room.seats.length % 2) + 1,
        color: nextUnusedColor(room.seats),
        spawn: 0,
      });
      broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'removeSeat' && isHost && room.seats.length > 2) {
      const idx = Number(msg.index);
      const target = room.seats[idx];
      if (!target || target.clientId === room.hostId) return;
      if (target.clientId) {
        const kicked = clients.get(target.clientId);
        if (kicked) {
          kicked.roomCode = null;
          room.members.delete(kicked.id);
          kicked.ws.sendJson({ type: 'leftRoom', rooms: listRoomSummaries(), reason: '房主移除了你的席位' });
        }
      }
      room.seats.splice(idx, 1);
      broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'updateSeat' && msg.patch) {
      const idx = Number(msg.index);
      const seat = room.seats[idx];
      if (!seat) return;
      const isSelf = seat.clientId === client.id;
      if (!isHost && !isSelf) return;
      const p = msg.patch;

      if (isHost && seat.kind !== 'human' && (p.kind === 'ai' || p.kind === 'open')) {
        seat.kind = p.kind;
        seat.ready = p.kind === 'ai';
      }
      if (isHost && ['easy', 'normal', 'hard'].includes(p.difficulty)) seat.difficulty = p.difficulty;
      if (['player', 'enemy'].includes(p.faction)) seat.faction = p.faction;
      if (Number.isInteger(Number(p.team)) && Number(p.team) >= 1 && Number(p.team) <= 8) seat.team = Number(p.team);
      if (PAINT_KEYS.includes(p.color) && p.color !== seat.color) {
        const other = room.seats.find(s => s !== seat && s.color === p.color);
        if (other) other.color = seat.color;
        seat.color = p.color;
      }
      if (Number.isInteger(Number(p.spawn)) && Number(p.spawn) >= 0 && Number(p.spawn) <= 8) {
        const sp = Number(p.spawn);
        if (sp > 0) {
          const other = room.seats.find(s => s !== seat && s.spawn === sp);
          if (other) other.spawn = seat.spawn;
        }
        seat.spawn = sp;
      }
      broadcastRoom(room, { type: 'roomState', room: serializeRoom(room) });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'startMatch' && isHost) {
      const unready = room.seats.filter(s => s.kind === 'human' && s.clientId !== room.hostId && !s.ready);
      if (unready.length) {
        client.ws.sendJson({ type: 'error', message: `仍有玩家未准备：${unready.map(s => s.name).join('、')}` });
        return;
      }
      // 未被加入的空位在开局时自动补入普通 AI 机器人（或保持满席开战）
      const finalSeats = room.seats.map(s => ({
        role: s.kind === 'human' ? 'human' : 'ai',
        difficulty: s.difficulty || 'normal',
        faction: s.faction,
        team: s.team,
        color: s.color,
        spawn: s.spawn || 0,
        name: s.kind === 'human' ? s.name : undefined,
        _clientId: s.kind === 'human' ? s.clientId : null,
      }));
      let resolved;
      try {
        resolved = resolveSeats(finalSeats, { allowMultiHuman: true });
      } catch (err) {
        client.ws.sendJson({ type: 'error', message: err.message });
        return;
      }

      const seed = Number.isInteger(msg.seed) && msg.seed > 0 ? msg.seed : crypto.randomInt(10000, 999999);
      const clientToSide = new Map();
      const activeSides = new Set();
      const sideOrder = [];
      const cleanSeats = resolved.map((r, i) => {
        const cid = finalSeats[i]._clientId;
        if (cid) {
          clientToSide.set(cid, r.side);
          activeSides.add(r.side);
          sideOrder.push(r.side);
        }
        return {
          role: r.role,
          difficulty: r.difficulty,
          faction: r.faction,
          team: r.team,
          color: r.color,
          spawn: r.spawn,
          ...(r.name ? { name: r.name } : {}),
        };
      });
      if (activeSides.size === 0) {
        client.ws.sendJson({ type: 'error', message: '至少需要一名在线真人指挥官才能开战' });
        return;
      }

      const matchConfig = {
        seed,
        map: room.config.map,
        modeKey: room.config.modeKey,
        fund: room.config.fund,
        graceMul: room.config.graceMul,
        limit: room.config.limit,
        seats: cleanSeats,
        allowMultiHuman: true,
      };

      room.status = LAN_ROOM_STATUS.PLAYING;
      room.match = {
        config: matchConfig,
        clientToSide,
        activeSides,
        endedSides: new Set(),
        sideOrder,
        nextBroadcastTurn: 2, // 0 和 1 回合为客户端本地预填空回合（LOCKSTEP_LEAD = 2）
        submissions: new Map(),
        hashes: new Map(),
        pendingTakeovers: [],
      };

      for (const cid of room.members) {
        const c = clients.get(cid);
        if (!c) continue;
        c.ws.sendJson({
          type: 'matchStart',
          roomCode: room.code,
          config: matchConfig,
          localSide: clientToSide.get(cid) || null,
        });
      }
      broadcastRoomList();
    }
  }

  const resolvedRoot = path.resolve(rootDir);

  function resolveSafeAssetPath(pathname) {
    if (pathname.includes('\0')) return { ok: false, status: 400, msg: 'Bad Request' };
    const relPath = pathname === '/' ? '/index.html' : pathname;
    const normWebPath = path.posix.normalize(relPath);
    if (!isAllowedPublicStaticPath(normWebPath)) {
      return { ok: false, status: 403, msg: 'Forbidden' };
    }
    const absPath = path.resolve(resolvedRoot, '.' + normWebPath);
    const rel = path.relative(resolvedRoot, absPath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return { ok: false, status: 403, msg: 'Forbidden' };
    }
    return { ok: true, absPath };
  }

  const server = http.createServer((req, res) => {
    const rawUrl = String(req.url || '/');
    const rawPath = rawUrl.split('?')[0];
    if (/(?:%00|\0)/.test(rawPath)) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    if (/(?:^|[\\/])(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:[\\/]|$)/i.test(rawPath) || /[\\]|%5c/i.test(rawPath)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let pathname;
    try {
      const urlObj = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      pathname = decodeURIComponent(urlObj.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (pathname === '/api/lan-info') {
      const actualPort = server.address()?.port ?? port;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      res.end(JSON.stringify({
        ok: true,
        port: actualPort,
        urls: getUrls(actualPort),
        rooms: listRoomSummaries(),
      }));
      return;
    }

    const safe = resolveSafeAssetPath(pathname);
    if (!safe.ok) {
      res.writeHead(safe.status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(safe.msg);
      return;
    }
    const { absPath } = safe;
    fs.realpath(absPath, (rpErr, realPath) => {
      if (rpErr || (realPath !== resolvedRoot && !realPath.startsWith(resolvedRoot + path.sep))) {
        res.writeHead(rpErr?.code === 'ENOENT' ? 404 : 403);
        res.end(rpErr?.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
        return;
      }
      fs.stat(realPath, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(realPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
          Pragma: 'no-cache',
          Expires: '0',
        });
        const stream = fs.createReadStream(realPath);
        stream.on('error', () => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
        stream.pipe(res);
      });
    });
  });

  server.on('upgrade', (req, socket) => {
    if (clients.size >= MAX_WS_CLIENTS) {
      socket.destroy();
      return;
    }
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      socket.destroy();
      return;
    }
    if (urlObj.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    if (req.headers.origin && !isAllowedCorsOrigin(req.headers.origin, req.headers.host)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    writeWebSocketHandshake(socket, key);

    const id = `c${nextClientId++}`;
    const actualPort = server.address()?.port ?? port;
    const client = { id, name: `指挥官${nextClientId - 1}`, ws: null, roomCode: null, msgCount: 0, msgWindowAt: Date.now() };
    client.ws = attachWebSocket(
      socket,
      msg => {
        const now = Date.now();
        if (now - client.msgWindowAt >= 5000) { client.msgCount = 0; client.msgWindowAt = now; }
        if (++client.msgCount > 240) {
          client.ws.sendJson({ type: 'error', message: '消息频率过高，请稍候' });
          return;
        }
        handleMessage(client, msg, actualPort);
      },
      () => {
        removeClientFromRoom(client);
        clients.delete(client.id);
      },
      { idleTimeoutMs: wsIdleTimeoutMs },
    );
    clients.set(client.id, client);
  });

  return {
    server,
    rooms,
    clients,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const actualPort = server.address().port;
          const urls = getUrls(actualPort);
          if (!silent) {
            console.log('\n🌐 未来战争 Future War — 局域网联机主机已启动！');
            console.log('   支持 2~8 席局域网真人 + AI 机器人混编对战（确定性锁步同步）');
            for (const u of urls) console.log(`   ▶ 访问/分享地址: ${u}`);
            console.log('   按 Ctrl+C 停止服务\n');
          }
          resolve({ port: actualPort, urls });
        });
      });
    },
    close() {
      for (const c of clients.values()) c.ws.close();
      clients.clear();
      rooms.clear();
      return new Promise(resolve => server.close(() => resolve()));
    },
  };
}

// 直接命令行执行入口：`npm run lan` 或 `node scripts/lan-server.mjs 8080`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cliPort = Number(process.argv[2] || process.env.PORT || 8080);
  const lan = createLanServer({ port: cliPort });
  lan.start().catch(err => {
    console.error('局域网主机启动失败:', err.message);
    process.exit(1);
  });
}
