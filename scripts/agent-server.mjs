#!/usr/bin/env node
// Red Alert Agent Arena Server — Zero-Dependency HTTP Static + REST API + RFC 6455 WebSocket + Streamable HTTP MCP
// Usage: npm run arena   OR   node scripts/agent-server.mjs [port]
// Serves:
//   - Game UI static files at http://localhost:<port>/
//   - REST API at /api/arena/*
//   - Live 3D Spectator & Human Play WebSocket at ws://localhost:<port>/ws/arena
//   - Streamable HTTP MCP endpoint (JSON-RPC 2.0) at POST http://localhost:<port>/mcp

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createArenaManager, handleMcpJsonRpc, MCP_TOOLS, MCP_PROTOCOL_VERSION } from './arena-core.mjs';
import { createPersistentViewerStore } from './arena-viewers-store.mjs';
import { createPersistentLeaderboardStore } from './arena-leaderboard-store.mjs';
import { createArenaTtsService } from './arena-tts.mjs';
import { createLivePlatformBridge, resolveActiveLiveMatch } from './live-bridge.mjs';
import { createShowrunner } from './arena-showrunner.mjs';
import { createBiliLiveConnector } from './bili-live-connector.mjs';
import { createPersistentAnchorMemoryStore } from './anchor-memory-store.mjs';
import { createBuiltinAnchorAgent } from './arena-anchor-agent.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
};

function getLanAddresses() {
  const out = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

// Minimal RFC 6455 WebSocket wrapper (zero npm deps)
function attachWebSocket(socket, onMessage, onClose) {
  let buf = Buffer.alloc(0);
  let closed = false;

  const sendFrame = (opcode, payloadBuf) => {
    if (closed || socket.destroyed) return;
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
    close() {
      if (closed) return;
      closed = true;
      sendFrame(0x8, Buffer.alloc(0));
      try { socket.end(); } catch { /* ignore */ }
    },
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    onClose?.();
  };

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;
      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        payloadLen = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (payloadLen > 4 * 1024 * 1024) { api.close(); return; }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) return;

      const mask = masked ? buf.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + payloadLen));
      buf = buf.subarray(offset + maskLen + payloadLen);

      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }

      if (opcode === 0x8) {
        cleanup();
        try { socket.end(); } catch { /* ignore */ }
        return;
      }
      if (opcode === 0x9) {
        sendFrame(0xA, payload);
        continue;
      }
      if (opcode === 0x1) {
        try {
          onMessage?.(JSON.parse(payload.toString('utf8')));
        } catch { /* ignore invalid json */ }
      }
    }
  });

  socket.on('close', cleanup);
  socket.on('error', cleanup);
  return api;
}

function readJsonBody(req, maxBytes = 512 * 1024, timeoutMs = 10000) {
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

function sendJson(res, status, data) {
  if (!res || res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Bridge-Token, Mcp-Session-Id, Accept',
  });
  res.end(body);
}

const PUBLIC_STATIC_PREFIXES = ['/src/', '/assets/', '/css/', '/vendor/', '/dist/'];
const PUBLIC_STATIC_FILES = new Set(['/index.html', '/manifest.webmanifest', '/favicon.ico', '/favicon.svg', '/sw.js']);
const SAFE_AUDIO_MIME_RE = /^audio\/(wav|x-wav|mpeg|mp3|ogg|webm|aiff|x-aiff)(?:;.*)?$/i;
const MAX_WS_CLIENTS = 128;

export function createAgentArenaServer({
  port = 8090,
  host = '0.0.0.0',
  rootDir = ROOT_DIR,
  silent = false,
  viewerStorePath = path.join(ROOT_DIR, 'data', 'arena-viewers.json'),
  leaderboardStorePath = path.join(ROOT_DIR, 'data', 'arena-leaderboard.json'),
  anchorMemoryPath = path.join(ROOT_DIR, 'data', 'arena-anchor-memory.json'),
  ttsEnabled = true,
  ttsSynthFn = null,
  bridgeToken = process.env.ARENA_BRIDGE_TOKEN || null,
  autoChannel = false,
  builtinAnchorEnabled = process.env.ANCHOR_BUILTIN !== '0',
  anchorLlmCallFn = null,
  anchorLlmStreamFn = null,
} = {}) {
  let boundPort = port;
  const wsClients = new Set(); // { ws, matchId, side, claimedHumanSide }
  const ipRateBuckets = new Map();
  const rootAbs = path.resolve(rootDir);
  const persistedViewers = createPersistentViewerStore(viewerStorePath);
  const persistedLeaderboard = createPersistentLeaderboardStore(leaderboardStorePath);
  const persistedAnchorMemory = createPersistentAnchorMemoryStore(anchorMemoryPath);
  const ttsService = createArenaTtsService({ enabled: ttsEnabled, synthFn: ttsSynthFn });
  const liveBridge = createLivePlatformBridge();

  function checkRateLimit(req, limit = 60, windowMs = 10000) {
    const ip = String(req.socket?.remoteAddress || 'local');
    const now = Date.now();
    let b = ipRateBuckets.get(ip);
    if (!b || now >= b.resetAt) {
      if (ipRateBuckets.size > 1000) ipRateBuckets.clear();
      b = { count: 0, resetAt: now + windowMs };
      ipRateBuckets.set(ip, b);
    }
    b.count++;
    return b.count <= limit;
  }

  function isBridgeAuthorized(req) {
    if (!bridgeToken) return true;
    const hdr = String(req.headers['x-bridge-token'] || '');
    const auth = String(req.headers.authorization || '');
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    return hdr === bridgeToken || bearer === bridgeToken;
  }

  const manager = createArenaManager({
    baseUrlProvider: () => `http://localhost:${boundPort}`,
    viewerStore: persistedViewers.store,
    leaderboardStore: persistedLeaderboard.store,
    ttsService,
    onPersistViewers: () => persistedViewers.scheduleSave(),
    onFlushViewers: () => persistedViewers.flushNow(),
    onPersistLeaderboard: () => persistedLeaderboard.scheduleSave(),
    onFlushLeaderboard: () => persistedLeaderboard.flushNow(),
    onAnchorVoice(room, entry) {
      if (room.status === 'deleted') return;
      const msg = { type: 'anchor_voice', matchId: room.id, entry };
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(msg);
      }
    },
    onBundle(room, bundle) {
      if (room.status === 'deleted') return;
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(bundle);
      }
    },
    onMatchUpdate(room) {
      if (room?.status === 'deleted') {
        for (const c of wsClients) {
          if (c.matchId === room.id) {
            c.matchId = null;
            c.side = null;
            c.claimedHumanSide = null;
            c.ws.sendJson({ type: 'arena_error', message: `Match "${room.id}" was closed` });
          }
        }
      }
      const listMsg = { type: 'arena_matches', matches: manager.listMatches() };
      for (const c of wsClients) {
        if (!c.matchId) c.ws.sendJson(listMsg);
      }
    },
  });

  function serveStatic(req, res, pathname) {
    let decoded;
    try {
      decoded = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    const normWebPath = path.posix.normalize(decoded);
    if (normWebPath.split('/').some(seg => seg.startsWith('.'))) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const allowed = PUBLIC_STATIC_FILES.has(normWebPath) || PUBLIC_STATIC_PREFIXES.some(p => normWebPath.startsWith(p));
    if (!allowed) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const resolved = path.resolve(rootAbs, '.' + normWebPath);
    if (resolved !== rootAbs && !resolved.startsWith(rootAbs + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.realpath(resolved, (rpErr, realPath) => {
      if (rpErr || (realPath !== rootAbs && !realPath.startsWith(rootAbs + path.sep))) {
        res.writeHead(rpErr?.code === 'ENOENT' ? 404 : 403);
        res.end(rpErr?.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
        return;
      }
      fs.stat(realPath, (err, stat) => {
        if (err || !stat.isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(realPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
          'Access-Control-Allow-Origin': '*',
        });
        fs.createReadStream(realPath).pipe(res);
      });
    });
  }

  const showrunner = createShowrunner({
    manager,
    onLog: msg => { if (!silent) console.log(msg); },
  });
  const biliConnector = createBiliLiveConnector({
    onEvents: events => liveBridge.ingest(manager, { events }),
    onStatus: st => {
      if (!silent && st.roomId) console.log(`[bili-live] room=${st.realRoomId || st.roomId} state=${st.state}`);
    },
  });
  const anchorAgent = createBuiltinAnchorAgent({
    manager,
    memoryStore: persistedAnchorMemory.store,
    onPersistMemory: () => persistedAnchorMemory.scheduleSave(),
    onFlushMemory: () => persistedAnchorMemory.flushNow(),
    enabled: builtinAnchorEnabled,
    llmCallFn: anchorLlmCallFn,
    llmStreamFn: anchorLlmStreamFn,
    onLog: msg => { if (!silent) console.log(msg); },
  });

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${boundPort}`}`);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    const pathname = url.pathname;

    try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Bridge-Token, Mcp-Session-Id, Accept',
      });
      res.end();
      return;
    }

    // ---------- Streamable HTTP MCP Endpoint (/mcp) ----------
    if (pathname === '/mcp') {
      if (req.method === 'GET') {
        return sendJson(res, 200, {
          name: 'future-war-red-alert-arena',
          protocolVersion: MCP_PROTOCOL_VERSION,
          transport: 'streamable-http',
          endpoint: `http://localhost:${boundPort}/mcp`,
          tools: MCP_TOOLS.map(t => ({ name: t.name, description: t.description })),
        });
      }
      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req);
          if (Array.isArray(body)) {
            const out = [];
            for (const item of body) {
              const reply = await handleMcpJsonRpc(manager, item);
              if (reply !== null) out.push(reply);
            }
            if (!out.length) { res.writeHead(202); res.end(); return; }
            return sendJson(res, 200, out);
          }
          const reply = await handleMcpJsonRpc(manager, body);
          if (reply === null) {
            res.writeHead(202, { 'Access-Control-Allow-Origin': '*' });
            res.end();
            return;
          }
          return sendJson(res, 200, reply);
        } catch (err) {
          return sendJson(res, 400, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: err.message || 'Parse error' },
          });
        }
      }
    }

    // ---------- REST API (/api/arena/*) ----------
    if (pathname.startsWith('/api/arena/')) {
      try {
        const mTts = pathname.match(/^\/api\/arena\/tts\/([a-f0-9]+)$/);
        if (mTts && req.method === 'GET') {
          const clip = ttsService.getClip(mTts[1]);
          if (!clip) return sendJson(res, 404, { error: 'TTS clip expired or not found' });
          const safeMime = SAFE_AUDIO_MIME_RE.test(String(clip.contentType || '')) ? clip.contentType : 'audio/wav';
          res.writeHead(200, {
            'Content-Type': safeMime,
            'Content-Length': clip.buffer.length,
            'Cache-Control': 'private, max-age=120',
            'X-Content-Type-Options': 'nosniff',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(clip.buffer);
          return;
        }

        if (pathname === '/api/arena/health' && req.method === 'GET') {
          return sendJson(res, 200, {
            ok: true,
            service: 'future-war-agent-arena',
            port: boundPort,
            mcpEndpoint: `http://localhost:${boundPort}/mcp`,
            wsEndpoint: `ws://localhost:${boundPort}/ws/arena`,
            obsLiveUrl: `http://localhost:${boundPort}/?live=1&broadcast=1&autonext=1`,
            bridgeEndpoint: `http://localhost:${boundPort}/api/arena/bridge/ingest`,
            activeMatches: manager.listMatches().length,
            tts: ttsService.stats(),
            channel: showrunner.status(),
            anchorAgent: anchorAgent.status(),
            anchorMemory: (() => {
              const snap = persistedAnchorMemory.store.getSnapshot();
              return {
                episodesCast: snap.episodesCast,
                reflectionsCount: snap.reflectionsCount || 0,
                jinxPlanted: snap.jinxLedger.totalPlanted,
                jinxBackfired: snap.jinxLedger.backfired,
                backfireRatePct: snap.jinxLedger.backfireRatePct,
                legendaryCount: snap.legendaryMoments.length,
                commanderNotesCount: snap.commanderNotes.length,
                fanNotesCount: snap.fanNotes.length,
              };
            })(),
            seasonStandings: persistedLeaderboard.store.getStandings(3),
            bridge: { ...liveBridge.stats(manager), bilibili: biliConnector.status() },
          });
        }

        if (pathname === '/api/arena/anchor/config' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, ...anchorAgent.status() });
        }

        if (pathname === '/api/arena/anchor/config' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized anchor config token' });
          const body = await readJsonBody(req);
          return sendJson(res, 200, { ok: true, ...anchorAgent.configure(body) });
        }

        if (pathname === '/api/arena/anchor/skills' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, skills: anchorAgent.getSkills() });
        }

        if (pathname === '/api/arena/anchor/memory' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, memory: anchorAgent.getMemory() });
        }

        if (pathname === '/api/arena/anchor/memory' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized anchor memory token' });
          const body = await readJsonBody(req);
          let entry = null;
          if (body.kind === 'commander' && body.name) {
            entry = persistedAnchorMemory.store.addCommanderNote(body.name, body.note || '', { tag: body.tag || null });
          } else if (body.kind === 'fan' && body.name) {
            entry = persistedAnchorMemory.store.addFanNote(body.name, body.note || '');
          } else if (body.summaryZh || body.note) {
            entry = persistedAnchorMemory.store.addLegendaryMoment({
              matchId: body.matchId || 'manual',
              map: body.map || 'standard',
              kind: body.kind || 'manual_note',
              summaryZh: body.summaryZh || body.note,
              summaryEn: body.summaryEn || body.summaryZh || body.note,
              actors: body.actors || [],
            });
          }
          persistedAnchorMemory.flushNow();
          return sendJson(res, 200, { ok: true, entry, memory: anchorAgent.getMemory() });
        }

        if (pathname === '/api/arena/anchor/trigger' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const room = body.matchId ? manager.getMatchRoom(body.matchId) : manager.getActiveLiveRoom();
          if (!room) return sendJson(res, 404, { ok: false, error: 'No active match for anchor trigger' });
          const out = await anchorAgent.castBeatForRoom(room, {
            wakeReason: body.wakeReason || 'STORYLINE_BEAT',
            force: body.force !== false,
          });
          return sendJson(res, 200, { ok: !!out?.ok, ...out, anchorAgent: anchorAgent.status() });
        }

        if (pathname === '/api/arena/leaderboard' && req.method === 'GET') {
          const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || 16));
          return sendJson(res, 200, { ok: true, ...manager.getLeaderboard({ limit }) });
        }

        if (pathname === '/api/arena/channel' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, ...showrunner.status() });
        }

        if (pathname === '/api/arena/channel' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized channel control token' });
          const body = await readJsonBody(req);
          return sendJson(res, 200, { ok: true, ...showrunner.configure(body) });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, ...biliConnector.status() });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized bridge token' });
          const body = await readJsonBody(req);
          if (body.action === 'disconnect' || body.disconnect) {
            return sendJson(res, 200, { ok: true, ...biliConnector.disconnect() });
          }
          return sendJson(res, 200, { ok: true, ...biliConnector.connect({ roomId: body.roomId, cookie: body.cookie || '' }) });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'DELETE') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized bridge token' });
          return sendJson(res, 200, { ok: true, ...biliConnector.disconnect() });
        }

        if (pathname === '/api/arena/live/current' && req.method === 'GET') {
          const cur = resolveActiveLiveMatch(manager);
          return sendJson(res, 200, {
            ok: true,
            matchId: cur?.id || null,
            match: cur || null,
            bridge: liveBridge.stats(manager),
          });
        }

        if (pathname === '/api/arena/bridge/ingest' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized bridge token' });
          if (!checkRateLimit(req, 90, 10000)) return sendJson(res, 429, { ok: false, error: 'Bridge rate limit exceeded' });
          const body = await readJsonBody(req);
          const out = liveBridge.ingest(manager, body);
          return sendJson(res, out.ok ? 200 : 404, out);
        }

        if (pathname === '/api/arena/catalog' && req.method === 'GET') {
          return sendJson(res, 200, manager.getCatalog());
        }

        if (pathname === '/api/arena/viewers' && req.method === 'GET') {
          const sortBy = url.searchParams.get('sort') || 'loyalty';
          const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 30));
          return sendJson(res, 200, manager.listViewers({ sortBy, limit }));
        }

        if (pathname === '/api/arena/viewers' && req.method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, manager.updateViewer(body));
        }

        const mViewer = pathname.match(/^\/api\/arena\/viewers\/(.+)$/);
        if (mViewer && req.method === 'GET') {
          const vid = decodeURIComponent(mViewer[1]);
          const profile = manager.getViewer(vid);
          if (!profile) return sendJson(res, 404, { error: `Viewer "${vid}" not found` });
          return sendJson(res, 200, { profile });
        }

        if (pathname === '/api/arena/matches' && req.method === 'GET') {
          return sendJson(res, 200, { matches: manager.listMatches() });
        }

        if (pathname === '/api/arena/matches' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const room = manager.createMatchRoom(body);
          return sendJson(res, 201, manager.serializeMatchSummary(room));
        }

        const mMatch = pathname.match(/^\/api\/arena\/matches\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?$/);
        if (mMatch) {
          const matchId = mMatch[1];
          const sub = mMatch[2] || '';

          if (!sub && req.method === 'GET') {
            const room = manager.getMatchRoom(matchId);
            if (!room) return sendJson(res, 404, { error: `Match "${matchId}" not found` });
            return sendJson(res, 200, manager.serializeMatchSummary(room));
          }

          if (!sub && req.method === 'DELETE') {
            return sendJson(res, 200, manager.controlMatch(matchId, { action: 'delete' }));
          }

          if (sub === 'join' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.joinSeat(matchId, body));
          }

          if (sub === 'start' && req.method === 'POST') {
            return sendJson(res, 200, manager.startMatchRoom(matchId));
          }

          if (sub === 'control' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.controlMatch(matchId, body));
          }

          if (sub === 'observe' && req.method === 'GET') {
            const side = url.searchParams.get('side');
            const fullVision = url.searchParams.get('fullVision') === '1' || url.searchParams.get('fullVision') === 'true';
            return sendJson(res, 200, manager.observe(matchId, { side, fullVision }));
          }

          if ((sub === 'act' || sub === 'actions') && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.submitActions(matchId, body));
          }

          if (sub === 'wait' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const room = manager.getMatchRoom(matchId);
            if (!room) return sendJson(res, 404, { error: `Match "${matchId}" not found` });
            const side = body.side || url.searchParams.get('side') || 'player';
            if (room.stepMode) {
              const ticks = Math.max(1, Math.min(600, Math.floor(Number(body.ticks) || 60)));
              manager.controlMatch(matchId, { action: 'step', ticks });
            } else {
              if (room.status === 'waiting') manager.startMatchRoom(matchId);
              const ms = Math.max(150, Math.min(10000, Math.round((Number(body.seconds) || 2) * 1000)));
              const deadline = Date.now() + ms;
              let aborted = false;
              const onClose = () => { if (!res.writableEnded) aborted = true; };
              res.once('close', onClose);
              try {
                while (!aborted && Date.now() < deadline && !room.match.world.winner && room.status !== 'ended' && room.status !== 'deleted') {
                  await new Promise(r => setTimeout(r, Math.min(120, Math.max(10, deadline - Date.now()))));
                }
              } finally {
                res.off('close', onClose);
              }
              if (aborted) return;
              if (room.status === 'deleted') return sendJson(res, 410, { error: `Match "${matchId}" deleted` });
            }
            return sendJson(res, 200, manager.observe(matchId, { side }));
          }

          if (sub === 'audience' && req.method === 'GET') {
            return sendJson(res, 200, manager.getAudienceState(matchId));
          }

          if (sub === 'audience' && req.method === 'POST') {
            if (!checkRateLimit(req, 60, 10000)) return sendJson(res, 429, { ok: false, error: 'Audience rate limit exceeded' });
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.sendAudienceEvent(matchId, body));
          }

          if (sub === 'anchor' && req.method === 'GET') {
            const waitSec = Number(url.searchParams.get('waitSec') || 0);
            const rawSince = url.searchParams.get('sinceSeq');
            const sinceSeq = rawSince !== null && rawSince !== '' ? Number(rawSince) : null;
            const leadSec = Number(url.searchParams.get('leadSec') || 4.2);
            if (waitSec > 0) {
              const ac = new AbortController();
              const onClose = () => { if (!res.writableEnded) ac.abort(); };
              res.once('close', onClose);
              try {
                const out = await manager.waitForAnchorBeat(matchId, { maxSec: waitSec, sinceSeq, leadSec, signal: ac.signal });
                if (ac.signal.aborted) return;
                return sendJson(res, out?.deleted ? 410 : 200, out);
              } finally {
                res.off('close', onClose);
              }
            }
            return sendJson(res, 200, manager.getBroadcastBrief(matchId));
          }

          if (sub === 'anchor-wait' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const sinceSeq = body.sinceSeq !== undefined && body.sinceSeq !== null && body.sinceSeq !== '' ? Number(body.sinceSeq) : null;
            const ac = new AbortController();
            const onClose = () => { if (!res.writableEnded) ac.abort(); };
            res.once('close', onClose);
            try {
              const out = await manager.waitForAnchorBeat(matchId, {
                maxSec: Number(body.maxSec ?? body.waitSec ?? body.seconds ?? 7.5),
                sinceSeq,
                leadSec: Number(body.leadSec || 4.2),
                signal: ac.signal,
              });
              if (ac.signal.aborted) return;
              return sendJson(res, out?.deleted ? 410 : 200, out);
            } finally {
              res.off('close', onClose);
            }
          }

          if (sub === 'anchor' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.speakAnchor(matchId, body));
          }

          if (sub === 'highlights' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, ...manager.getHighlightReel(matchId) });
          }

          if (sub === 'log' && req.method === 'GET') {
            const sync = manager.buildSyncPayload(matchId);
            if (!sync) return sendJson(res, 404, { error: `Match "${matchId}" not found` });
            return sendJson(res, 200, sync);
          }
        }

        return sendJson(res, 404, { error: `Unknown API route: ${req.method} ${pathname}` });
      } catch (err) {
        return sendJson(res, Number(err?.statusCode) || 400, { error: err.message || String(err) });
      }
    }

    // ---------- Static Game Files ----------
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
    } catch (outerErr) {
      sendJson(res, Number(outerErr?.statusCode) || 500, { error: outerErr?.message || 'Internal Server Error' });
    }
  });

  // ---------- WebSocket Upgrade (/ws/arena) ----------
  server.on('upgrade', (req, socket) => {
    try {
      if (wsClients.size >= MAX_WS_CLIENTS) {
        socket.destroy();
        return;
      }
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws/arena') {
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.destroy();
        return;
      }
      const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n'
        + 'Upgrade: websocket\r\n'
        + 'Connection: Upgrade\r\n'
        + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );

      const client = { ws: null, matchId: null, side: null, claimedHumanSide: null };
      client.ws = attachWebSocket(
        socket,
        msg => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'ping') {
            client.ws.sendJson({ type: 'pong', t: msg.t });
            return;
          }
          if (msg.type === 'subscribe') {
            const room = manager.getMatchRoom(msg.matchId);
            if (!room) {
              client.ws.sendJson({ type: 'arena_error', message: `Match "${msg.matchId}" not found` });
              return;
            }
            client.matchId = room.id;
            client.side = null;
            client.claimedHumanSide = null;
            if (msg.side && msg.claimHuman) {
              const seat = room.seatBySide.get(msg.side);
              if (seat && seat.controller === 'human') {
                seat.joined = true;
                if (msg.name) seat.agentName = String(msg.name).replace(/[<>"'&]/g, '').trim().slice(0, 24) || seat.agentName;
                client.side = seat.side;
                client.claimedHumanSide = seat.side;
              }
            }
            client.ws.sendJson(manager.buildSyncPayload(room.id));
            return;
          }
          if (msg.type === 'arena_cmd' && client.matchId && msg.cmd) {
            const SERVER_ONLY_CMDS = new Set(['audienceDrop', 'audienceMutator', 'audienceSupport', 'suddenDeath']);
            if (SERVER_ONLY_CMDS.has(msg.cmd.type)) {
              client.ws.sendJson({ type: 'arena_error', message: `Command "${msg.cmd.type}" is server-managed` });
              return;
            }
            const room = manager.getMatchRoom(client.matchId);
            const seat = room && client.claimedHumanSide ? room.seatBySide.get(client.claimedHumanSide) : null;
            if (!seat || seat.controller !== 'human') {
              client.ws.sendJson({ type: 'arena_error', message: 'Human seat claim required for arena_cmd' });
              return;
            }
            manager.submitRawCommand(client.matchId, seat.side, msg.cmd);
            return;
          }
          if (msg.type === 'arena_control' && client.matchId) {
            try {
              manager.controlMatch(client.matchId, msg);
            } catch (err) {
              client.ws.sendJson({ type: 'arena_error', message: err.message });
            }
            return;
          }
          if (msg.type === 'audience_event' && client.matchId) {
            try {
              const res = manager.sendAudienceEvent(client.matchId, msg.payload || msg);
              client.ws.sendJson({ type: 'audience_ack', ...res });
            } catch (err) {
              client.ws.sendJson({ type: 'arena_error', message: err.message });
            }
            return;
          }
          if (msg.type === 'list_matches') {
            client.ws.sendJson({ type: 'arena_matches', matches: manager.listMatches() });
          }
        },
        () => {
          wsClients.delete(client);
        },
      );
      wsClients.add(client);
      client.ws.sendJson({ type: 'arena_welcome', matches: manager.listMatches() });
    } catch {
      try { socket.destroy(); } catch { /* ignore */ }
    }
  });

  return {
    server,
    manager,
    showrunner,
    biliConnector,
    anchorAgent,
    anchorMemoryStore: persistedAnchorMemory.store,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const addr = server.address();
          boundPort = typeof addr === 'object' && addr ? addr.port : port;
          if (autoChannel) showrunner.configure({ enabled: true });
          if (builtinAnchorEnabled) anchorAgent.start();
          if (!silent) {
            const ips = getLanAddresses();
            console.log(`\n🤖 Red Alert Agent Arena Server listening on http://localhost:${boundPort}`);
            if (ips.length) console.log(`   LAN:      http://${ips[0]}:${boundPort}`);
            console.log(`   REST API: http://localhost:${boundPort}/api/arena/matches`);
            console.log(`   MCP HTTP: http://localhost:${boundPort}/mcp`);
            console.log(`   WS Live:  ws://localhost:${boundPort}/ws/arena`);
            console.log(`   OBS Live: http://localhost:${boundPort}/?live=1&broadcast=1&autonext=1${autoChannel ? ' (24/7 AUTO-CHANNEL ON)' : ''}\n`);
          }
          resolve({ port: boundPort, host });
        });
      });
    },
    close() {
      anchorAgent.stop();
      showrunner.stop();
      biliConnector.disconnect();
      ttsService.clear?.();
      manager.destroyAll();
      persistedLeaderboard.flushNow();
      persistedAnchorMemory.flushNow();
      for (const c of wsClients) c.ws.close();
      wsClients.clear();
      server.closeAllConnections?.();
      return new Promise(resolve => server.close(() => resolve()));
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const numArg = process.argv.slice(2).find(a => /^\d+$/.test(a));
  const port = Number(numArg || process.env.PORT || 8090);
  const autoChannel = process.argv.includes('--channel') || process.env.ARENA_AUTO_CHANNEL === '1';
  const srv = createAgentArenaServer({ port, autoChannel });
  const shutdown = () => { srv.close().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  srv.start().catch(err => {
    console.error('Failed to start Agent Arena Server:', err.message);
    process.exit(1);
  });
}
