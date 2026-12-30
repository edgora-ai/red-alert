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
import { createArenaTtsService } from './arena-tts.mjs';
import { createLivePlatformBridge, resolveActiveLiveMatch } from './live-bridge.mjs';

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

function readJsonBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Accept',
  });
  res.end(body);
}

export function createAgentArenaServer({
  port = 8090,
  host = '0.0.0.0',
  rootDir = ROOT_DIR,
  silent = false,
  viewerStorePath = path.join(ROOT_DIR, 'data', 'arena-viewers.json'),
  ttsEnabled = true,
  ttsSynthFn = null,
} = {}) {
  let boundPort = port;
  const wsClients = new Set(); // { ws, matchId, side }
  const persistedViewers = createPersistentViewerStore(viewerStorePath);
  const ttsService = createArenaTtsService({ enabled: ttsEnabled, synthFn: ttsSynthFn });
  const liveBridge = createLivePlatformBridge();

  const manager = createArenaManager({
    baseUrlProvider: () => `http://localhost:${boundPort}`,
    viewerStore: persistedViewers.store,
    ttsService,
    onPersistViewers: () => persistedViewers.scheduleSave(),
    onFlushViewers: () => persistedViewers.flushNow(),
    onAnchorVoice(room, entry) {
      const msg = { type: 'anchor_voice', matchId: room.id, entry };
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(msg);
      }
    },
    onBundle(room, bundle) {
      for (const c of wsClients) {
        if (c.matchId === room.id) c.ws.sendJson(bundle);
      }
    },
    onMatchUpdate() {
      const listMsg = { type: 'arena_matches', matches: manager.listMatches() };
      for (const c of wsClients) {
        if (!c.matchId) c.ws.sendJson(listMsg);
      }
    },
  });

  function serveStatic(req, res, pathname) {
    const cleanPath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    const resolved = path.resolve(rootDir, '.' + cleanPath);
    if (!resolved.startsWith(path.resolve(rootDir))) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.stat(resolved, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(resolved).pipe(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${boundPort}`}`);
    const pathname = url.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Accept',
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
          res.writeHead(200, {
            'Content-Type': clip.contentType || 'audio/mpeg',
            'Content-Length': clip.buffer.length,
            'Cache-Control': 'private, max-age=120',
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
            bridge: liveBridge.stats(manager),
          });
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
              while (Date.now() < deadline && !room.match.world.winner && room.status !== 'ended') {
                await new Promise(r => setTimeout(r, Math.min(120, Math.max(10, deadline - Date.now()))));
              }
            }
            return sendJson(res, 200, manager.observe(matchId, { side }));
          }

          if (sub === 'audience' && req.method === 'GET') {
            return sendJson(res, 200, manager.getAudienceState(matchId));
          }

          if (sub === 'audience' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.sendAudienceEvent(matchId, body));
          }

          if (sub === 'anchor' && req.method === 'GET') {
            const waitSec = Number(url.searchParams.get('waitSec') || 0);
            const rawSince = url.searchParams.get('sinceSeq');
            const sinceSeq = rawSince !== null && rawSince !== '' ? Number(rawSince) : null;
            const leadSec = Number(url.searchParams.get('leadSec') || 4.2);
            if (waitSec > 0) {
              return sendJson(res, 200, await manager.waitForAnchorBeat(matchId, { maxSec: waitSec, sinceSeq, leadSec }));
            }
            return sendJson(res, 200, manager.getBroadcastBrief(matchId));
          }

          if (sub === 'anchor-wait' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const sinceSeq = body.sinceSeq !== undefined && body.sinceSeq !== null && body.sinceSeq !== '' ? Number(body.sinceSeq) : null;
            return sendJson(res, 200, await manager.waitForAnchorBeat(matchId, {
              maxSec: Number(body.maxSec ?? body.waitSec ?? body.seconds ?? 7.5),
              sinceSeq,
              leadSec: Number(body.leadSec || 4.2),
            }));
          }

          if (sub === 'anchor' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 200, manager.speakAnchor(matchId, body));
          }

          if (sub === 'log' && req.method === 'GET') {
            const sync = manager.buildSyncPayload(matchId);
            if (!sync) return sendJson(res, 404, { error: `Match "${matchId}" not found` });
            return sendJson(res, 200, sync);
          }
        }

        return sendJson(res, 404, { error: `Unknown API route: ${req.method} ${pathname}` });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || String(err) });
      }
    }

    // ---------- Static Game Files ----------
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
  });

  // ---------- WebSocket Upgrade (/ws/arena) ----------
  server.on('upgrade', (req, socket) => {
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

    const client = { ws: null, matchId: null, side: null };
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
          client.side = msg.side || null;
          if (msg.side && msg.claimHuman) {
            const seat = room.seatBySide.get(msg.side);
            if (seat && seat.controller === 'human') {
              seat.joined = true;
              if (msg.name) seat.agentName = String(msg.name).slice(0, 24);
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
          if (client.side) manager.submitRawCommand(client.matchId, client.side, msg.cmd);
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
  });

  return {
    server,
    manager,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const addr = server.address();
          boundPort = typeof addr === 'object' && addr ? addr.port : port;
          if (!silent) {
            const ips = getLanAddresses();
            console.log(`\n🤖 Red Alert Agent Arena Server listening on http://localhost:${boundPort}`);
            if (ips.length) console.log(`   LAN:      http://${ips[0]}:${boundPort}`);
            console.log(`   REST API: http://localhost:${boundPort}/api/arena/matches`);
            console.log(`   MCP HTTP: http://localhost:${boundPort}/mcp`);
            console.log(`   WS Live:  ws://localhost:${boundPort}/ws/arena\n`);
          }
          resolve({ port: boundPort, host });
        });
      });
    },
    close() {
      manager.destroyAll();
      for (const c of wsClients) c.ws.close();
      wsClients.clear();
      server.closeAllConnections?.();
      return new Promise(resolve => server.close(() => resolve()));
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const port = Number(process.argv[2] || process.env.PORT || 8090);
  const srv = createAgentArenaServer({ port });
  const shutdown = () => { srv.close().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  srv.start().catch(err => {
    console.error('Failed to start Agent Arena Server:', err.message);
    process.exit(1);
  });
}
