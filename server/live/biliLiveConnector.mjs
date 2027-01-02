// Zero-Dependency Native Bilibili Live Room WebSocket Collector & Binary Packet Codec
// Connects directly to Bilibili Live (`wss://broadcastlv.chat.bilibili.com:443/sub` or room danmu host),
// decodes raw JSON, zlib (protover=2) & brotli (protover=3) frames, and feeds live danmaku/gifts/follows
// straight into `scripts/live-bridge.mjs`! Can run embedded inside `agent-server.mjs` OR standalone CLI.

import https from 'node:https';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CONNECT_STATE } from '../shared/states.mjs';

const inflateAsync = promisify(zlib.inflate);
const brotliDecompressAsync = promisify(zlib.brotliDecompress);

export const BILI_OP = {
  HEARTBEAT: 2,
  HEARTBEAT_REPLY: 3,
  MESSAGE: 5,
  AUTH: 7,
  AUTH_REPLY: 8,
};

const HEADER_LEN = 16;
const MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024;
const FORWARD_CMDS = new Set([
  'DANMU_MSG',
  'SEND_GIFT',
  'COMBO_SEND',
  'SUPER_CHAT_MESSAGE',
  'INTERACT_WORD',
  'GUARD_BUY',
  'LIKE_INFO_V3_CLICK',
]);

export function encodeBiliPacket(op, body = '', protover = 1) {
  const payload = Buffer.isBuffer(body)
    ? body
    : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
  const totalLen = HEADER_LEN + payload.length;
  const header = Buffer.allocUnsafe(HEADER_LEN);
  header.writeUInt32BE(totalLen, 0);
  header.writeUInt16BE(HEADER_LEN, 4);
  header.writeUInt16BE(protover, 6);
  header.writeUInt32BE(op, 8);
  header.writeUInt32BE(1, 12);
  return Buffer.concat([header, payload]);
}

const MAX_PACKETS_PER_FRAME = 256;
const MAX_BRIDGE_CHUNK = 25;
const HEARTBEAT_WATCHDOG_MS = 75000;

export function decodeBiliPackets(rawInput, depth = 0, budget = { bytes: 0, packets: 0 }) {
  if (depth > 3 || budget.packets >= MAX_PACKETS_PER_FRAME) return [];
  const buf = Buffer.isBuffer(rawInput) ? rawInput : Buffer.from(rawInput);
  const out = [];
  let offset = 0;

  while (offset + HEADER_LEN <= buf.length && budget.packets < MAX_PACKETS_PER_FRAME) {
    const packetLen = buf.readUInt32BE(offset);
    const headerLen = buf.readUInt16BE(offset + 4);
    const protover = buf.readUInt16BE(offset + 6);
    const op = buf.readUInt32BE(offset + 8);
    if (packetLen < HEADER_LEN || headerLen < HEADER_LEN || headerLen > packetLen || offset + packetLen > buf.length) {
      break;
    }
    const body = buf.subarray(offset + headerLen, offset + packetLen);
    offset += packetLen;

    if (op === BILI_OP.HEARTBEAT_REPLY) {
      budget.packets++;
      const popularity = body.length >= 4 ? body.readUInt32BE(0) : 0;
      out.push({ op, protover, popularity });
      continue;
    }
    if (op === BILI_OP.AUTH_REPLY) {
      budget.packets++;
      try {
        out.push({ op, protover, data: JSON.parse(body.toString('utf8')) });
      } catch {
        out.push({ op, protover, data: { code: 0 } });
      }
      continue;
    }
    if (op === BILI_OP.MESSAGE) {
      if (protover === 2 || protover === 3) {
        const remainingBytes = Math.max(0, MAX_DECOMPRESSED_BYTES - budget.bytes);
        if (remainingBytes < HEADER_LEN) break;
        try {
          const decompressed = protover === 2
            ? zlib.inflateSync(body, { maxOutputLength: remainingBytes })
            : zlib.brotliDecompressSync(body, { maxOutputLength: remainingBytes });
          budget.bytes += decompressed.length;
          out.push(...decodeBiliPackets(decompressed, depth + 1, budget));
        } catch { /* ignore malformed or oversized compressed packet */ }
      } else {
        budget.packets++;
        try {
          const json = JSON.parse(body.toString('utf8'));
          out.push({ op, protover, data: json });
        } catch { /* ignore non-JSON frame */ }
      }
    }
  }
  return out;
}

export async function decodeBiliPacketsAsync(rawInput, depth = 0, budget = { bytes: 0, packets: 0 }) {
  if (depth > 3 || budget.packets >= MAX_PACKETS_PER_FRAME) return [];
  const buf = Buffer.isBuffer(rawInput) ? rawInput : Buffer.from(rawInput);
  const out = [];
  let offset = 0;

  while (offset + HEADER_LEN <= buf.length && budget.packets < MAX_PACKETS_PER_FRAME) {
    const packetLen = buf.readUInt32BE(offset);
    const headerLen = buf.readUInt16BE(offset + 4);
    const protover = buf.readUInt16BE(offset + 6);
    const op = buf.readUInt32BE(offset + 8);
    if (packetLen < HEADER_LEN || headerLen < HEADER_LEN || headerLen > packetLen || offset + packetLen > buf.length) {
      break;
    }
    const body = buf.subarray(offset + headerLen, offset + packetLen);
    offset += packetLen;

    if (op === BILI_OP.HEARTBEAT_REPLY) {
      budget.packets++;
      const popularity = body.length >= 4 ? body.readUInt32BE(0) : 0;
      out.push({ op, protover, popularity });
      continue;
    }
    if (op === BILI_OP.AUTH_REPLY) {
      budget.packets++;
      try {
        out.push({ op, protover, data: JSON.parse(body.toString('utf8')) });
      } catch {
        out.push({ op, protover, data: { code: 0 } });
      }
      continue;
    }
    if (op === BILI_OP.MESSAGE) {
      if (protover === 2 || protover === 3) {
        const remainingBytes = Math.max(0, MAX_DECOMPRESSED_BYTES - budget.bytes);
        if (remainingBytes < HEADER_LEN) break;
        try {
          const decompressed = protover === 2
            ? await inflateAsync(body, { maxOutputLength: remainingBytes })
            : await brotliDecompressAsync(body, { maxOutputLength: remainingBytes });
          budget.bytes += decompressed.length;
          out.push(...(await decodeBiliPacketsAsync(decompressed, depth + 1, budget)));
        } catch { /* ignore malformed or oversized compressed packet */ }
      } else {
        budget.packets++;
        try {
          const json = JSON.parse(body.toString('utf8'));
          out.push({ op, protover, data: json });
        } catch { /* ignore non-JSON frame */ }
      }
    }
  }
  return out;
}

function parseBiliCookieAuth(cookie = '') {
  const str = String(cookie || '');
  const uidMatch = str.match(/(?:^|;\s*)DedeUserID=(\d+)/i);
  const buvidMatch = str.match(/(?:^|;\s*)buvid3=([^;\s]+)/i);
  return {
    uid: uidMatch ? Number(uidMatch[1]) || 0 : 0,
    buvid: buvidMatch ? buvidMatch[1].trim() : '',
  };
}

function biliEventPriority(evt) {
  const cmd = String(evt?.cmd || '').toUpperCase().split(':')[0];
  if (cmd === 'SUPER_CHAT_MESSAGE' || cmd === 'GUARD_BUY') return 3;
  if (cmd === 'SEND_GIFT' || cmd === 'COMBO_SEND') return 2;
  if (cmd === 'DANMU_MSG') return 1;
  return 0;
}

function fetchJson(url, { cookie = '', timeoutMs = 6000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: 'https://live.bilibili.com/',
          ...(cookie ? { Cookie: cookie } : {}),
        },
        timeout: timeoutMs,
      },
      res => {
        const chunks = [];
        let bytes = 0;
        res.on('data', c => {
          bytes += c.length;
          if (bytes > 512 * 1024) { req.destroy(new Error('Response too large')); return; }
          chunks.push(c);
        });
        res.on('error', reject);
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('HTTP timeout')));
    req.on('error', reject);
  });
}

async function resolveRoomInfo(shortRoomId, cookie = '') {
  let realRoomId = shortRoomId;
  let wsUrl = 'wss://broadcastlv.chat.bilibili.com:443/sub';
  let token = '';
  try {
    const init = await fetchJson(`https://api.live.bilibili.com/room/v1/Room/room_init?id=${shortRoomId}`, { cookie });
    if (init?.code === 0 && init?.data?.room_id) {
      realRoomId = Number(init.data.room_id) || shortRoomId;
    }
  } catch { /* fallback to provided roomId */ }
  try {
    const info = await fetchJson(`https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo?id=${realRoomId}&type=0`, { cookie });
    if (info?.code === 0 && info?.data) {
      if (typeof info.data.token === 'string') token = info.data.token;
      const host = info.data.host_list?.[0];
      if (host?.host) {
        const wssPort = Number(host.wss_port) || 443;
        wsUrl = `wss://${host.host}:${wssPort}/sub`;
      }
    }
  } catch { /* fallback to public broadcastlv host */ }
  return { realRoomId, wsUrl, token };
}

export function createBiliLiveConnector({ onEvents = () => {}, onStatus = () => {}, WebSocketImpl = globalThis.WebSocket } = {}) {
  let ws = null;
  let hbTimer = null;
  let reconnectTimer = null;
  let epoch = 0;
  let backoffMs = 3000;
  let targetRoomId = null;
  let targetCookie = '';
  let state = CONNECT_STATE.DISCONNECTED; // 'disconnected' | 'connecting' | 'connected' | 'reconnecting'
  let realRoomId = null;
  let popularity = 0;
  let receivedEvents = 0;
  let lastEventAt = 0;
  let lastError = null;

  function emitStatus() {
    try { onStatus(status()); } catch { /* ignore */ }
  }

  function clearTimers() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  }

  function closeSocket() {
    clearTimers();
    if (ws) {
      const s = ws;
      ws = null;
      try {
        s.onopen = s.onmessage = s.onerror = s.onclose = null;
        s.close();
      } catch { /* ignore */ }
    }
  }

  async function openConnection(myEpoch) {
    if (myEpoch !== epoch || !targetRoomId) return;
    if (typeof WebSocketImpl !== 'function') {
      state = CONNECT_STATE.DISCONNECTED;
      lastError = 'WebSocket runtime unavailable in this Node version';
      emitStatus();
      return;
    }
    state = CONNECT_STATE.CONNECTING;
    lastError = null;
    emitStatus();

    try {
      const resolved = await resolveRoomInfo(targetRoomId, targetCookie);
      if (myEpoch !== epoch) return;
      realRoomId = resolved.realRoomId;
      const sock = new WebSocketImpl(resolved.wsUrl);
      sock.binaryType = 'arraybuffer';
      ws = sock;

      let lastHeartbeatReplyAt = Date.now();
      sock.onopen = () => {
        if (myEpoch !== epoch || ws !== sock) return;
        backoffMs = 3000;
        lastHeartbeatReplyAt = Date.now();
        const cookieAuth = parseBiliCookieAuth(targetCookie);
        const authBody = {
          uid: cookieAuth.uid,
          roomid: realRoomId,
          protover: 3,
          platform: 'web',
          type: 2,
          ...(cookieAuth.buvid ? { buvid: cookieAuth.buvid } : {}),
          ...(resolved.token ? { key: resolved.token } : {}),
        };
        sock.send(encodeBiliPacket(BILI_OP.AUTH, authBody, 1));
        clearTimers();
        hbTimer = setInterval(() => {
          if (ws !== sock || sock.readyState !== 1) return;
          if (Date.now() - lastHeartbeatReplyAt > HEARTBEAT_WATCHDOG_MS) {
            lastError = 'Bilibili heartbeat reply timeout';
            try { sock.close(); } catch { /* ignore */ }
            return;
          }
          try { sock.send(encodeBiliPacket(BILI_OP.HEARTBEAT, '[object Object]', 1)); } catch { /* ignore */ }
        }, 30000);
        hbTimer.unref?.();
      };

      sock.onmessage = async (ev) => {
        if (myEpoch !== epoch || ws !== sock) return;
        let buf;
        if (Buffer.isBuffer(ev.data)) buf = ev.data;
        else if (ev.data instanceof ArrayBuffer) buf = Buffer.from(ev.data);
        else if (ArrayBuffer.isView(ev.data)) buf = Buffer.from(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        else if (ev.data && typeof ev.data.arrayBuffer === 'function') buf = Buffer.from(await ev.data.arrayBuffer());
        else return;

        const packets = await decodeBiliPacketsAsync(buf);
        if (myEpoch !== epoch || ws !== sock) return;
        const batch = [];
        for (const pkt of packets) {
          if (pkt.op === BILI_OP.AUTH_REPLY) {
            const authCode = pkt.data?.code ?? 0;
            if (authCode !== 0) {
              lastError = `Bilibili auth rejected (code=${authCode})`;
              state = CONNECT_STATE.ERROR;
              emitStatus();
              try { sock.close(); } catch { /* ignore */ }
              return;
            }
            lastHeartbeatReplyAt = Date.now();
            state = CONNECT_STATE.CONNECTED;
            emitStatus();
          } else if (pkt.op === BILI_OP.HEARTBEAT_REPLY) {
            lastHeartbeatReplyAt = Date.now();
            popularity = pkt.popularity || popularity;
          } else if (pkt.op === BILI_OP.MESSAGE && pkt.data?.cmd) {
            const baseCmd = String(pkt.data.cmd).toUpperCase().split(':')[0];
            if (FORWARD_CMDS.has(baseCmd)) batch.push(pkt.data);
          }
        }
        if (batch.length) {
          if (batch.length > MAX_BRIDGE_CHUNK) {
            batch.sort((a, b) => biliEventPriority(b) - biliEventPriority(a));
          }
          receivedEvents += batch.length;
          lastEventAt = Date.now();
          for (let i = 0; i < batch.length; i += MAX_BRIDGE_CHUNK) {
            const slice = batch.slice(i, i + MAX_BRIDGE_CHUNK);
            try { onEvents(slice); } catch { /* ignore */ }
          }
        }
      };

      sock.onerror = (err) => {
        if (myEpoch !== epoch) return;
        lastError = err?.message || 'WebSocket error';
      };

      sock.onclose = () => {
        if (myEpoch !== epoch) return;
        closeSocket();
        state = CONNECT_STATE.RECONNECTING;
        emitStatus();
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          openConnection(myEpoch);
        }, backoffMs);
        reconnectTimer.unref?.();
        backoffMs = Math.min(30000, Math.round(backoffMs * 1.8));
      };
    } catch (err) {
      if (myEpoch !== epoch) return;
      lastError = err?.message || String(err);
      state = CONNECT_STATE.RECONNECTING;
      emitStatus();
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        openConnection(myEpoch);
      }, backoffMs);
      reconnectTimer.unref?.();
      backoffMs = Math.min(30000, Math.round(backoffMs * 1.8));
    }
  }

  function connect({ roomId, cookie = '' } = {}) {
    const rid = Math.floor(Number(roomId));
    if (!Number.isInteger(rid) || rid <= 0) {
      throw new Error('Valid positive integer Bilibili roomId is required');
    }
    closeSocket();
    epoch++;
    targetRoomId = rid;
    realRoomId = rid;
    targetCookie = String(cookie || '').trim();
    backoffMs = 3000;
    receivedEvents = 0;
    lastError = null;
    openConnection(epoch);
    return status();
  }

  function disconnect() {
    epoch++;
    closeSocket();
    targetRoomId = null;
    realRoomId = null;
    targetCookie = '';
    state = CONNECT_STATE.DISCONNECTED;
    lastError = null;
    emitStatus();
    return status();
  }

  function status() {
    return {
      connected: state === CONNECT_STATE.CONNECTED,
      state,
      roomId: targetRoomId,
      realRoomId,
      popularity,
      receivedEvents,
      lastEventAt,
      lastError,
    };
  }

  return {
    connect,
    disconnect,
    status,
  };
}

// Standalone CLI mode: `node scripts/bili-live-connector.mjs --room 123456 --target http://127.0.0.1:8787`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const getArg = (flag, def = '') => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  const roomId = Number(getArg('--room', process.env.BILI_ROOM_ID || ''));
  const target = getArg('--target', process.env.ARENA_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
  const token = getArg('--token', process.env.ARENA_BRIDGE_TOKEN || '');
  const cookie = getArg('--cookie', process.env.BILI_COOKIE || '');
  if (!roomId) {
    console.error('Usage: node scripts/bili-live-connector.mjs --room <ROOM_ID> [--target http://127.0.0.1:8787] [--token <ARENA_BRIDGE_TOKEN>]');
    process.exit(1);
  }
  const conn = createBiliLiveConnector({
    onStatus: st => console.log(`[bili-live] room=${st.realRoomId || st.roomId} state=${st.state}${st.lastError ? ` err=${st.lastError}` : ''}`),
    onEvents: async events => {
      try {
        await fetch(`${target}/api/arena/bridge/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'X-Bridge-Token': token } : {}),
          },
          body: JSON.stringify({ events }),
          signal: AbortSignal.timeout(8000),
        });
      } catch (err) {
        console.error('[bili-live] forward failed:', err.message);
      }
    },
  });
  conn.connect({ roomId, cookie });
  const shutdown = () => { conn.disconnect(); process.exit(0); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
