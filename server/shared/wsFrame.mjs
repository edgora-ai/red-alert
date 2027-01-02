// Shared Zero-Dependency RFC 6455 WebSocket & HTTP JSON Helpers for Arena & LAN Servers
// Eliminates duplicate WebSocket framing/handshake logic across `agentServer.mjs` and `lanServer.mjs`.

import crypto from 'node:crypto';
import os from 'node:os';

export const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function getLanAddresses() {
  const out = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

export function computeWebSocketAccept(secWebSocketKey) {
  return crypto.createHash('sha1').update(String(secWebSocketKey) + WS_MAGIC).digest('base64');
}

export function writeWebSocketHandshake(socket, secWebSocketKey) {
  const accept = computeWebSocketAccept(secWebSocketKey);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n'
    + 'Upgrade: websocket\r\n'
    + 'Connection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
}

// Minimal RFC 6455 JSON WebSocket wrapper (zero npm deps)
export function attachWebSocket(
  socket,
  onMessage,
  onClose,
  { maxPayloadBytes = 1024 * 1024, maxWriteBufferBytes = 4 * 1024 * 1024, idleTimeoutMs = 0, maxFragChunks = 256 } = {},
) {
  let buf = Buffer.alloc(0);
  let pendingChunks = [];
  let pendingBytes = 0;
  let needBytes = 2;
  let fragChunks = null;
  let fragBytes = 0;
  let fragCount = 0;
  let closing = false;
  let cleanedUp = false;
  let lastActivityAt = Date.now();
  let idleTimer = null;

  try { socket.setKeepAlive?.(true, 15000); } catch { /* ignore */ }

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    closing = true;
    if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
    buf = Buffer.alloc(0);
    pendingChunks = [];
    pendingBytes = 0;
    needBytes = 2;
    fragChunks = null;
    fragBytes = 0;
    fragCount = 0;
    onClose?.();
  };

  const sendFrame = (opcode, payloadBuf, { allowDuringClose = false } = {}) => {
    if ((closing && !allowDuringClose) || cleanedUp || socket.destroyed) return;
    if (!allowDuringClose && (socket.writableLength || 0) > maxWriteBufferBytes) {
      api.close({ forceDestroy: true });
      return;
    }
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try { socket.write(Buffer.concat([header, payloadBuf])); } catch { /* ignore */ }
  };

  const api = {
    sendJson(obj) {
      sendFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
    },
    close({ forceDestroy = false } = {}) {
      if (closing) {
        if (forceDestroy) {
          try { socket.destroy(); } catch { /* ignore */ }
          cleanup();
        }
        return;
      }
      closing = true;
      buf = Buffer.alloc(0);
      pendingChunks = [];
      pendingBytes = 0;
      needBytes = 2;
      fragChunks = null;
      fragBytes = 0;
      if (!forceDestroy && !socket.destroyed) {
        sendFrame(0x8, Buffer.alloc(0), { allowDuringClose: true });
      }
      try {
        if (forceDestroy) socket.destroy();
        else socket.end();
      } catch { /* ignore */ }
      cleanup();
    },
  };

  socket.on('data', chunk => {
    if (closing || cleanedUp) return;
    lastActivityAt = Date.now();
    if (buf.length + pendingBytes + chunk.length > maxPayloadBytes + 14) {
      api.close({ forceDestroy: true });
      return;
    }
    pendingChunks.push(chunk);
    pendingBytes += chunk.length;
    if (buf.length + pendingBytes < needBytes) return;
    buf = buf.length
      ? Buffer.concat([buf, ...pendingChunks], buf.length + pendingBytes)
      : (pendingChunks.length === 1 ? pendingChunks[0] : Buffer.concat(pendingChunks, pendingBytes));
    pendingChunks = [];
    pendingBytes = 0;
    needBytes = 2;
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;
      if (payloadLen === 126) {
        if (buf.length < 4) { needBytes = 4; return; }
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) { needBytes = 10; return; }
        payloadLen = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (!Number.isFinite(payloadLen) || payloadLen < 0 || payloadLen > maxPayloadBytes) {
        api.close({ forceDestroy: true });
        return;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) { needBytes = offset + maskLen + payloadLen; return; }

      const mask = masked ? buf.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + payloadLen));
      buf = buf.subarray(offset + maskLen + payloadLen);

      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }

      if (opcode >= 0x8 && (!fin || payloadLen > 125)) {
        api.close({ forceDestroy: true });
        return;
      }
      if (opcode === 0x8) {
        api.close({ forceDestroy: true });
        return;
      }
      if (opcode === 0x9) {
        sendFrame(0xA, payload);
        continue;
      }
      if (opcode === 0xA) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        let fullPayload = null;
        if (opcode === 0x1) {
          if (fin) {
            fragChunks = null;
            fragBytes = 0;
            fragCount = 0;
            fullPayload = payload;
          } else {
            fragChunks = payload.length ? [payload] : [];
            fragBytes = payload.length;
            fragCount = 1;
          }
        } else if (fragChunks) {
          fragCount++;
          fragBytes += payload.length;
          if (fragCount > maxFragChunks || fragBytes > maxPayloadBytes) {
            api.close({ forceDestroy: true });
            return;
          }
          if (payload.length) fragChunks.push(payload);
          if (fin) {
            fullPayload = fragChunks.length ? Buffer.concat(fragChunks, fragBytes) : Buffer.alloc(0);
            fragChunks = null;
            fragBytes = 0;
            fragCount = 0;
          }
        }
        if (fullPayload) {
          try {
            onMessage?.(JSON.parse(fullPayload.toString('utf8')));
          } catch { /* ignore invalid json */ }
        }
      }
    }
  });

  if (idleTimeoutMs > 0) {
    const checkEvery = Math.max(50, Math.floor(idleTimeoutMs / 3));
    idleTimer = setInterval(() => {
      if (closing || cleanedUp || socket.destroyed) return;
      const idle = Date.now() - lastActivityAt;
      if (idle >= idleTimeoutMs) {
        api.close({ forceDestroy: true });
        return;
      }
      if (idle >= checkEvery) sendFrame(0x9, Buffer.alloc(0));
    }, checkEvery);
    idleTimer.unref?.();
  }

  socket.on('end', () => api.close({ forceDestroy: true }));
  socket.on('close', cleanup);
  socket.on('error', cleanup);
  return api;
}

export function readJsonBody(req, maxBytes = 512 * 1024, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };
    const timer = setTimeout(() => {
      done(reject, Object.assign(new Error('Request body read timeout'), { statusCode: 408 }));
      try { req.destroy(); } catch { /* ignore */ }
    }, timeoutMs);
    timer.unref?.();
    req.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        done(reject, Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return done(resolve, {});
      try {
        done(resolve, JSON.parse(raw));
      } catch {
        done(reject, Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('aborted', () => done(reject, Object.assign(new Error('Request aborted'), { statusCode: 499 })));
    req.on('close', () => { if (!req.complete) done(reject, Object.assign(new Error('Connection closed'), { statusCode: 499 })); });
    req.on('error', err => done(reject, err));
  });
}

export function sendJson(res, status, data, { req = null, corsHeaders = null } = {}) {
  if (!res || res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Bridge-Token, Mcp-Session-Id, Accept',
    ...(corsHeaders || {}),
  };
  if (req && !headers['Access-Control-Allow-Origin']) {
    const orig = String(req.headers?.origin || '').trim();
    if (orig && /^(?:https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?)$/i.test(orig)) {
      headers['Access-Control-Allow-Origin'] = orig;
    }
  }
  res.writeHead(status, headers);
  res.end(body);
}
