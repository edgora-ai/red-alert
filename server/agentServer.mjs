#!/usr/bin/env node
// Red Alert Agent Arena Server — Zero-Dependency HTTP Static + REST API + RFC 6455 WebSocket + Streamable HTTP MCP
// Usage: npm run arena   OR   node scripts/agent-server.mjs [port]
// Serves:
//   - Game UI static files at http://localhost:<port>/
//   - REST API at /api/arena/*
//   - Live 3D Spectator & Human Play WebSocket at ws://localhost:<port>/ws/arena
//   - Streamable HTTP MCP endpoint (JSON-RPC 2.0) at POST http://localhost:<port>/mcp

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createArenaManager, handleMcpJsonRpc, MCP_TOOLS, MCP_PROTOCOL_VERSION } from './arena/arenaManager.mjs';
import { createPersistentViewerStore } from './arena/arenaViewersStore.mjs';
import { createPersistentLeaderboardStore } from './arena/arenaLeaderboardStore.mjs';
import { createArenaTtsService } from './arena/arenaTts.mjs';
import { createLivePlatformBridge, resolveActiveLiveMatch } from './live/liveBridge.mjs';
import { createShowrunner } from './arena/arenaShowrunner.mjs';
import { createBiliLiveConnector } from './live/biliLiveConnector.mjs';
import { createPersistentAnchorMemoryStore } from './anchor/anchorMemoryStore.mjs';
import { createBuiltinAnchorAgent } from './anchor/anchorAgent.mjs';
import { getLanAddresses, attachWebSocket, writeWebSocketHandshake, readJsonBody, sendJson } from './shared/wsFrame.mjs';
import { isPlayerAllowedCommand } from '../src/sim/agentProtocol.js';
import { isLoopbackAddress, isAllowedCorsOrigin, buildCorsHeaders, isRequestWriteAuthorized, extractAuthToken } from './shared/httpSecurity.mjs';
import { ROOM_STATUS } from './shared/states.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

const PUBLIC_STATIC_PREFIXES = ['/src/', '/assets/', '/css/', '/vendor/', '/dist/'];
const PUBLIC_STATIC_FILES = new Set(['/index.html', '/manifest.webmanifest', '/favicon.ico', '/favicon.svg', '/sw.js']);
const SAFE_AUDIO_MIME_RE = /^audio\/(wav|x-wav|mpeg|mp3|ogg|webm|aiff|x-aiff)(?:;.*)?$/i;
const MAX_WS_CLIENTS = 128;

export function createAgentArenaServer({
  port = 8090,
  host = process.env.ARENA_HOST || '127.0.0.1',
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
  maxActiveMatches = 12,
} = {}) {
  let boundPort = port;
  const wsClients = new Set(); // { ws, matchId, side, claimedHumanSide, canWrite, msgCount, msgWindowAt }
  const ipRateBuckets = new Map();
  const rootAbs = path.resolve(rootDir);
  const persistedViewers = createPersistentViewerStore(viewerStorePath);
  const persistedLeaderboard = createPersistentLeaderboardStore(leaderboardStorePath);
  const persistedAnchorMemory = createPersistentAnchorMemoryStore(anchorMemoryPath);
  const ttsService = createArenaTtsService({ enabled: ttsEnabled, synthFn: ttsSynthFn });
  const liveBridge = createLivePlatformBridge();

  function replyJson(req, res, status, data) {
    return sendJson(res, status, data, { req, corsHeaders: buildCorsHeaders(req) });
  }

  function checkRateLimit(req, limit = 60, windowMs = 10000, bucketKey = 'global') {
    const ip = `${bucketKey}:${String(req.socket?.remoteAddress || 'local')}`;
    const now = Date.now();
    let b = ipRateBuckets.get(ip);
    if (!b || now >= b.resetAt) {
      if (ipRateBuckets.size > 1000) {
        for (const [k, v] of ipRateBuckets) {
          if (now >= v.resetAt) ipRateBuckets.delete(k);
        }
        if (ipRateBuckets.size > 1000) {
          ipRateBuckets.delete(ipRateBuckets.keys().next().value);
        }
      }
      b = { count: 0, resetAt: now + windowMs };
      ipRateBuckets.set(ip, b);
    }
    b.count++;
    return b.count <= limit;
  }

  const requireToken = process.env.ARENA_REQUIRE_TOKEN === '1';

  function isBridgeAuthorized(req) {
    return isRequestWriteAuthorized(req, { bridgeToken, admin: true, requireToken });
  }

  function isPlayWriteAuthorized(req) {
    return isRequestWriteAuthorized(req, { bridgeToken, admin: false, requireToken });
  }

  const manager = createArenaManager({
    baseUrlProvider: () => `http://localhost:${boundPort}`,
    viewerStore: persistedViewers.store,
    leaderboardStore: persistedLeaderboard.store,
    ttsService,
    maxActiveMatches,
    onPersistViewers: () => persistedViewers.scheduleSave(),
    onFlushViewers: () => persistedViewers.flushNow(),
    onPersistLeaderboard: () => persistedLeaderboard.scheduleSave(),
    onFlushLeaderboard: () => persistedLeaderboard.flushNow(),
    onAnchorVoice(room, entry) {
      if (room.status === ROOM_STATUS.DELETED) return;
      const msg = { type: 'anchor_voice', matchId: room.id, entry };
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(msg);
      }
    },
    onBundle(room, bundle) {
      if (room.status === ROOM_STATUS.DELETED) return;
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(bundle);
      }
    },
    onMatchUpdate(room) {
      if (room?.status === ROOM_STATUS.DELETED) {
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
          ...buildCorsHeaders(req),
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
      if (req.headers.origin && !isAllowedCorsOrigin(req.headers.origin, req.headers.host)) {
        res.writeHead(403, { Vary: 'Origin' });
        res.end();
        return;
      }
      res.writeHead(204, buildCorsHeaders(req));
      res.end();
      return;
    }

    // Origin CSRF Guard for all cross-origin write requests on /mcp and /api/arena/*
    if ((req.method === 'POST' || req.method === 'DELETE' || req.method === 'PUT' || req.method === 'PATCH')
      && (pathname === '/mcp' || pathname.startsWith('/api/arena/'))) {
      if (req.headers.origin && !isAllowedCorsOrigin(req.headers.origin, req.headers.host)) {
        return replyJson(req, res, 403, { ok: false, error: 'Forbidden cross-origin write request' });
      }
    }

    // ---------- Streamable HTTP MCP Endpoint (/mcp) ----------
    if (pathname === '/mcp') {
      if (req.method === 'GET') {
        return replyJson(req, res, 200, {
          name: 'future-war-red-alert-arena',
          protocolVersion: MCP_PROTOCOL_VERSION,
          transport: 'streamable-http',
          endpoint: `http://localhost:${boundPort}/mcp`,
          tools: MCP_TOOLS.map(t => ({ name: t.name, description: t.description })),
        });
      }
      if (req.method === 'POST') {
        if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized MCP access (loopback or X-Bridge-Token required)' });
        if (!checkRateLimit(req, 120, 10000, 'mcp')) return replyJson(req, res, 429, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'MCP rate limit exceeded' } });
        try {
          const body = await readJsonBody(req);
          const mcpCtx = { isAdmin: isBridgeAuthorized(req) || isPlayWriteAuthorized(req) };
          if (Array.isArray(body)) {
            if (!body.length) {
              return replyJson(req, res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: empty batch' } });
            }
            const out = [];
            for (const item of body.slice(0, 32)) {
              const reply = await handleMcpJsonRpc(manager, item, mcpCtx);
              if (reply !== null) out.push(reply);
            }
            if (!out.length) { res.writeHead(202, buildCorsHeaders(req)); res.end(); return; }
            return replyJson(req, res, 200, out);
          }
          const reply = await handleMcpJsonRpc(manager, body, mcpCtx);
          if (reply === null) {
            res.writeHead(202, buildCorsHeaders(req));
            res.end();
            return;
          }
          return replyJson(req, res, 200, reply);
        } catch (err) {
          return replyJson(req, res, 400, {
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
          if (!clip) return replyJson(req, res, 404, { error: 'TTS clip expired or not found' });
          const safeMime = SAFE_AUDIO_MIME_RE.test(String(clip.contentType || '')) ? clip.contentType : 'audio/wav';
          res.writeHead(200, {
            'Content-Type': safeMime,
            'Content-Length': clip.buffer.length,
            'Cache-Control': 'private, max-age=120',
            'X-Content-Type-Options': 'nosniff',
            ...buildCorsHeaders(req),
          });
          res.end(clip.buffer);
          return;
        }

        if (pathname === '/api/arena/health' && req.method === 'GET') {
          return replyJson(req, res, 200, {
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
          return replyJson(req, res, 200, { ok: true, ...anchorAgent.status() });
        }

        if (pathname === '/api/arena/anchor/config' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor config token' });
          if (!checkRateLimit(req, 20, 10000, 'anchor_config')) return replyJson(req, res, 429, { ok: false, error: 'Anchor config rate limit exceeded' });
          const body = await readJsonBody(req);
          return replyJson(req, res, 200, { ok: true, ...anchorAgent.configure(body) });
        }

        if (pathname === '/api/arena/anchor/skills' && req.method === 'GET') {
          return replyJson(req, res, 200, { ok: true, skills: anchorAgent.getSkills() });
        }

        if (pathname === '/api/arena/anchor/memory' && req.method === 'GET') {
          return replyJson(req, res, 200, { ok: true, memory: anchorAgent.getMemory() });
        }

        if (pathname === '/api/arena/anchor/memory' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor memory token' });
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
          return replyJson(req, res, 200, { ok: true, entry, memory: anchorAgent.getMemory() });
        }

        if (pathname === '/api/arena/anchor/trigger' && req.method === 'POST') {
          if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor trigger' });
          if (!checkRateLimit(req, 20, 10000, 'anchor_trigger')) return replyJson(req, res, 429, { ok: false, error: 'Anchor trigger rate limit exceeded' });
          const body = await readJsonBody(req);
          const room = body.matchId ? manager.getMatchRoom(body.matchId) : manager.getActiveLiveRoom();
          if (!room) return replyJson(req, res, 404, { ok: false, error: 'No active match for anchor trigger' });
          const out = await anchorAgent.castBeatForRoom(room, {
            wakeReason: body.wakeReason || 'STORYLINE_BEAT',
            force: body.force !== false,
          });
          return replyJson(req, res, 200, { ok: !!out?.ok, ...out, anchorAgent: anchorAgent.status() });
        }

        if (pathname === '/api/arena/leaderboard' && req.method === 'GET') {
          const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || 16));
          return replyJson(req, res, 200, { ok: true, ...manager.getLeaderboard({ limit }) });
        }

        if (pathname === '/api/arena/channel' && req.method === 'GET') {
          return replyJson(req, res, 200, { ok: true, ...showrunner.status() });
        }

        if (pathname === '/api/arena/channel' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized channel control token' });
          const body = await readJsonBody(req);
          return replyJson(req, res, 200, { ok: true, ...showrunner.configure(body) });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'GET') {
          return replyJson(req, res, 200, { ok: true, ...biliConnector.status() });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized bridge token' });
          const body = await readJsonBody(req);
          if (body.action === 'disconnect' || body.disconnect) {
            return replyJson(req, res, 200, { ok: true, ...biliConnector.disconnect() });
          }
          return replyJson(req, res, 200, { ok: true, ...biliConnector.connect({ roomId: body.roomId, cookie: body.cookie || '' }) });
        }

        if (pathname === '/api/arena/bridge/bilibili' && req.method === 'DELETE') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized bridge token' });
          return replyJson(req, res, 200, { ok: true, ...biliConnector.disconnect() });
        }

        if (pathname === '/api/arena/live/current' && req.method === 'GET') {
          const cur = resolveActiveLiveMatch(manager);
          const chStatus = showrunner.status();
          return replyJson(req, res, 200, {
            ok: true,
            matchId: cur?.id || null,
            status: cur?.status || null,
            channelEnabled: !!chStatus.enabled,
            match: cur || null,
            bridge: liveBridge.stats(manager),
          });
        }

        if (pathname === '/api/arena/bridge/ingest' && req.method === 'POST') {
          if (!isBridgeAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized bridge token' });
          if (!checkRateLimit(req, 90, 10000, 'bridge_ingest')) return replyJson(req, res, 429, { ok: false, error: 'Bridge rate limit exceeded' });
          const body = await readJsonBody(req);
          const out = liveBridge.ingest(manager, body);
          return replyJson(req, res, out.ok ? 200 : 404, out);
        }

        if (pathname === '/api/arena/games' && req.method === 'GET') {
          return replyJson(req, res, 200, { ok: true, games: manager.listGames() });
        }

        if (pathname === '/api/arena/catalog' && req.method === 'GET') {
          const gameId = url.searchParams.get('gameId') || 'red-alert';
          return replyJson(req, res, 200, manager.getCatalog(gameId));
        }

        if (pathname === '/api/arena/viewers' && req.method === 'GET') {
          const sortBy = url.searchParams.get('sort') || 'loyalty';
          const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 30));
          return replyJson(req, res, 200, manager.listViewers({ sortBy, limit }));
        }

        if (pathname === '/api/arena/viewers' && req.method === 'POST') {
          if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized viewer update' });
          if (!checkRateLimit(req, 30, 10000, 'viewers')) return replyJson(req, res, 429, { ok: false, error: 'Viewer update rate limit exceeded' });
          const body = await readJsonBody(req);
          return replyJson(req, res, 200, manager.updateViewer(body));
        }

        const mViewer = pathname.match(/^\/api\/arena\/viewers\/(.+)$/);
        if (mViewer && req.method === 'GET') {
          const vid = decodeURIComponent(mViewer[1]);
          const profile = manager.getViewer(vid);
          if (!profile) return replyJson(req, res, 404, { error: `Viewer "${vid}" not found` });
          return replyJson(req, res, 200, { profile });
        }

        if (pathname === '/api/arena/matches' && req.method === 'GET') {
          return replyJson(req, res, 200, { matches: manager.listMatches() });
        }

        if (pathname === '/api/arena/matches' && req.method === 'POST') {
          if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match creation' });
          if (!checkRateLimit(req, 20, 10000, 'create_match')) return replyJson(req, res, 429, { ok: false, error: 'Match creation rate limit exceeded' });
          const body = await readJsonBody(req);
          const room = manager.createMatchRoom(body);
          return replyJson(req, res, 201, manager.serializeMatchSummary(room));
        }

        const mMatch = pathname.match(/^\/api\/arena\/matches\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?$/);
        if (mMatch) {
          const matchId = mMatch[1];
          const sub = mMatch[2] || '';

          if (!sub && req.method === 'GET') {
            const room = manager.getMatchRoom(matchId);
            if (!room) return replyJson(req, res, 404, { error: `Match "${matchId}" not found` });
            return replyJson(req, res, 200, manager.serializeMatchSummary(room));
          }

          if (!sub && req.method === 'DELETE') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match delete' });
            return replyJson(req, res, 200, manager.controlMatch(matchId, { action: 'delete' }));
          }

          if (sub === 'join' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match join' });
            const body = await readJsonBody(req);
            return replyJson(req, res, 200, manager.joinSeat(matchId, body));
          }

          if (sub === 'start' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match start' });
            return replyJson(req, res, 200, manager.startMatchRoom(matchId));
          }

          if (sub === 'control' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match control' });
            if (!checkRateLimit(req, 60, 10000, 'match_control')) return replyJson(req, res, 429, { ok: false, error: 'Match control rate limit exceeded' });
            const body = await readJsonBody(req);
            return replyJson(req, res, 200, manager.controlMatch(matchId, { ...body, isAdmin: !body.token && isPlayWriteAuthorized(req) }));
          }

          if (sub === 'observe' && req.method === 'GET') {
            const side = url.searchParams.get('side');
            const reqFull = url.searchParams.get('fullVision') === '1' || url.searchParams.get('fullVision') === 'true';
            const seatTok = url.searchParams.get('token') || extractAuthToken(req, url) || null;
            const isAdmin = !seatTok && isPlayWriteAuthorized(req);
            const room = manager.getMatchRoom(matchId);
            const allowFull = reqFull && (isAdmin || room?.status === ROOM_STATUS.ENDED);
            return replyJson(req, res, 200, manager.observe(matchId, { side, fullVision: allowFull, token: seatTok, isAdmin }));
          }

          if ((sub === 'act' || sub === 'actions') && req.method === 'POST') {
            if (!checkRateLimit(req, 120, 10000, 'match_act')) return replyJson(req, res, 429, { ok: false, error: 'Action rate limit exceeded' });
            const body = await readJsonBody(req);
            const seatForAct = manager.getMatchRoom(matchId)?.seatBySide?.get(body.side);
            const hasSeatToken = !!(seatForAct?.token && body.token && body.token === seatForAct.token);
            if (!isPlayWriteAuthorized(req) && !hasSeatToken) {
              return replyJson(req, res, 401, { ok: false, error: 'Unauthorized action submission' });
            }
            return replyJson(req, res, 200, manager.submitActions(matchId, body));
          }

          if (sub === 'wait' && req.method === 'POST') {
            if (!checkRateLimit(req, 60, 10000, 'match_wait')) return replyJson(req, res, 429, { ok: false, error: 'Wait rate limit exceeded' });
            const body = await readJsonBody(req);
            const room = manager.getMatchRoom(matchId);
            if (!room) return replyJson(req, res, 404, { error: `Match "${matchId}" not found` });
            const side = body.side || url.searchParams.get('side') || 'player';
            const seatForWait = room.seatBySide.get(side);
            const hasSeatToken = !!(seatForWait?.token && body.token && body.token === seatForWait.token);
            if ((room.stepMode || room.status === ROOM_STATUS.WAITING) && !isPlayWriteAuthorized(req) && !hasSeatToken) {
              return replyJson(req, res, 401, { ok: false, error: 'Unauthorized match step/start' });
            }
            if (room.stepMode) {
              const ticks = Math.max(1, Math.min(600, Math.floor(Number(body.ticks) || 60)));
              manager.controlMatch(matchId, { action: 'step', ticks });
            } else {
              if (room.status === ROOM_STATUS.WAITING) manager.startMatchRoom(matchId);
              const ms = Math.max(150, Math.min(10000, Math.round((Number(body.seconds) || 2) * 1000)));
              const deadline = Date.now() + ms;
              let aborted = false;
              const onClose = () => { if (!res.writableEnded) aborted = true; };
              res.once('close', onClose);
              try {
                while (!aborted && Date.now() < deadline && !room.match.world.winner && room.status !== ROOM_STATUS.ENDED && room.status !== ROOM_STATUS.DELETED) {
                  await new Promise(r => setTimeout(r, Math.min(120, Math.max(10, deadline - Date.now()))));
                }
              } finally {
                res.off('close', onClose);
              }
              if (aborted) return;
              if (room.status === ROOM_STATUS.DELETED) return replyJson(req, res, 410, { error: `Match "${matchId}" deleted` });
            }
            return replyJson(req, res, 200, manager.observe(matchId, { side }));
          }

          if (sub === 'audience' && req.method === 'GET') {
            return replyJson(req, res, 200, manager.getAudienceState(matchId));
          }

          if (sub === 'audience' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized audience event' });
            if (!checkRateLimit(req, 60, 10000, 'audience')) return replyJson(req, res, 429, { ok: false, error: 'Audience rate limit exceeded' });
            const body = await readJsonBody(req);
            const sanitized = isBridgeAuthorized(req) ? body : { ...body, bypassViewerCooldown: false, giftValue: Math.min(5, Math.max(0, Number(body?.giftValue) || 1)) };
            return replyJson(req, res, 200, manager.sendAudienceEvent(matchId, sanitized));
          }

          if (sub === 'anchor' && req.method === 'GET') {
            const waitSec = Number(url.searchParams.get('waitSec') || 0);
            const rawSince = url.searchParams.get('sinceSeq');
            const sinceSeq = rawSince !== null && rawSince !== '' ? Number(rawSince) : null;
            const leadSec = Number(url.searchParams.get('leadSec') || 4.2);
            if (waitSec > 0) {
              if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor long-poll' });
              if (!checkRateLimit(req, 30, 10000, 'anchor_wait')) return replyJson(req, res, 429, { ok: false, error: 'Anchor wait rate limit exceeded' });
              const waitRoom = manager.getMatchRoom(matchId);
              if ((waitRoom?.director?.waiters?.size || 0) >= 16) return replyJson(req, res, 429, { ok: false, error: 'Too many concurrent anchor waiters' });
              const ac = new AbortController();
              const onClose = () => { if (!res.writableEnded) ac.abort(); };
              res.once('close', onClose);
              try {
                const out = await manager.waitForAnchorBeat(matchId, { maxSec: waitSec, sinceSeq, leadSec, signal: ac.signal });
                if (ac.signal.aborted) return;
                return replyJson(req, res, out?.deleted ? 410 : 200, out);
              } finally {
                res.off('close', onClose);
              }
            }
            return replyJson(req, res, 200, manager.getBroadcastBrief(matchId));
          }

          if (sub === 'anchor-wait' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor long-poll' });
            if (!checkRateLimit(req, 30, 10000, 'anchor_wait')) return replyJson(req, res, 429, { ok: false, error: 'Anchor wait rate limit exceeded' });
            const waitRoom = manager.getMatchRoom(matchId);
            if ((waitRoom?.director?.waiters?.size || 0) >= 16) return replyJson(req, res, 429, { ok: false, error: 'Too many concurrent anchor waiters' });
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
              return replyJson(req, res, out?.deleted ? 410 : 200, out);
            } finally {
              res.off('close', onClose);
            }
          }

          if (sub === 'anchor' && req.method === 'POST') {
            if (!isPlayWriteAuthorized(req)) return replyJson(req, res, 401, { ok: false, error: 'Unauthorized anchor speak' });
            const body = await readJsonBody(req);
            return replyJson(req, res, 200, manager.speakAnchor(matchId, body));
          }

          if (sub === 'highlights' && req.method === 'GET') {
            return replyJson(req, res, 200, { ok: true, ...manager.getHighlightReel(matchId) });
          }

          if (sub === 'log' && req.method === 'GET') {
            const sync = manager.buildSyncPayload(matchId);
            if (!sync) return replyJson(req, res, 404, { error: `Match "${matchId}" not found` });
            return replyJson(req, res, 200, sync);
          }
        }

        return replyJson(req, res, 404, { error: `Unknown API route: ${req.method} ${pathname}` });
      } catch (err) {
        return replyJson(req, res, Number(err?.statusCode) || 400, { error: err.message || String(err) });
      }
    }

    // ---------- Static Game Files ----------
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
    } catch (outerErr) {
      replyJson(req, res, Number(outerErr?.statusCode) || 500, { error: outerErr?.message || 'Internal Server Error' });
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
      const wsCanWrite = isRequestWriteAuthorized(req, { bridgeToken, admin: false, urlObj: url });
      writeWebSocketHandshake(socket, key);

      const client = { ws: null, matchId: null, side: null, claimedHumanSide: null, canWrite: wsCanWrite, msgCount: 0, msgWindowAt: Date.now() };
      const allowWsWrite = () => {
        if (!client.canWrite) {
          client.ws.sendJson({ type: 'arena_error', code: 'UNAUTHORIZED', message: 'Unauthorized WebSocket write (loopback or ?token= required)' });
          return false;
        }
        const now = Date.now();
        if (now - client.msgWindowAt >= 10000) { client.msgCount = 0; client.msgWindowAt = now; }
        client.msgCount++;
        if (client.msgCount > 60) {
          client.ws.sendJson({ type: 'arena_error', code: 'RATE_LIMITED', message: 'WebSocket write rate limit exceeded' });
          return false;
        }
        return true;
      };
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
              if (!client.canWrite) {
                client.ws.sendJson({ type: 'arena_error', code: 'UNAUTHORIZED', message: 'Human seat claim requires loopback or valid token' });
              } else {
                const seat = room.seatBySide.get(msg.side);
                const alreadyOwned = seat && [...wsClients].some(c => c !== client && c.matchId === room.id && c.claimedHumanSide === seat.side);
                if (alreadyOwned) {
                  client.ws.sendJson({ type: 'arena_error', code: 'SEAT_TAKEN', message: `Human seat "${seat.side}" is already claimed by another active player` });
                } else if (seat && seat.controller === 'human') {
                  seat.joined = true;
                  if (msg.name) seat.agentName = String(msg.name).replace(/[<>"'&]/g, '').trim().slice(0, 24) || seat.agentName;
                  client.side = seat.side;
                  client.claimedHumanSide = seat.side;
                }
              }
            }
            client.ws.sendJson(manager.buildSyncPayload(room.id));
            return;
          }
          if (msg.type === 'arena_cmd' && client.matchId && msg.cmd) {
            if (!allowWsWrite()) return;
            const room = manager.getMatchRoom(client.matchId);
            const seat = room && client.claimedHumanSide ? room.seatBySide.get(client.claimedHumanSide) : null;
            if (!seat || seat.controller !== 'human') {
              client.ws.sendJson({ type: 'arena_error', message: 'Human seat claim required for arena_cmd' });
              return;
            }
            if (!isPlayerAllowedCommand(msg.cmd.type)) {
              client.ws.sendJson({ type: 'arena_error', message: `Command "${msg.cmd.type}" is not allowed` });
              return;
            }
            manager.submitRawCommand(client.matchId, seat.side, msg.cmd);
            return;
          }
          if (msg.type === 'arena_control' && client.matchId) {
            if (!allowWsWrite()) return;
            try {
              manager.controlMatch(client.matchId, msg);
            } catch (err) {
              client.ws.sendJson({ type: 'arena_error', message: err.message });
            }
            return;
          }
          if (msg.type === 'audience_event' && client.matchId) {
            if (!allowWsWrite()) return;
            try {
              const rawPayload = msg.payload || msg;
              const safePayload = { ...rawPayload, bypassViewerCooldown: false, giftValue: Math.min(5, Math.max(0, Number(rawPayload?.giftValue) || 1)) };
              const res = manager.sendAudienceEvent(client.matchId, safePayload);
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
            const isPublicBind = !isLoopbackAddress(host);
            console.log(`\n🤖 Red Alert Agent Arena Server listening on http://${isPublicBind ? 'localhost' : host}:${boundPort} (bind=${host})`);
            if (isPublicBind && ips.length) console.log(`   LAN:      http://${ips[0]}:${boundPort}`);
            if (isPublicBind && !bridgeToken) {
              console.log('   ⚠ Security: Bound to non-loopback without ARENA_BRIDGE_TOKEN — remote write endpoints will return 401!');
            }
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
  const args = process.argv.slice(2);
  const numArg = args.find(a => /^\d+$/.test(a));
  const port = Number(numArg || process.env.PORT || 8090);
  const hostIdx = args.indexOf('--host');
  const host = (hostIdx >= 0 && args[hostIdx + 1]) ? args[hostIdx + 1] : (process.env.ARENA_HOST || '127.0.0.1');
  const autoChannel = args.includes('--channel') || process.env.ARENA_AUTO_CHANNEL === '1';
  const srv = createAgentArenaServer({ port, host, autoChannel });
  const shutdown = () => { srv.close().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  srv.start().catch(err => {
    console.error('Failed to start Agent Arena Server:', err.message);
    process.exit(1);
  });
}
