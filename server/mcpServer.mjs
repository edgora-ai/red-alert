#!/usr/bin/env node
// Red Alert Agent Arena — Zero-Dependency Stdio MCP Server (JSON-RPC 2.0 over stdin/stdout)
// Usage: npm run mcp   OR   node scripts/mcp-server.mjs
// Environment:
//   ARENA_URL=http://127.0.0.1:8090  -> Proxy live into the running 3D Arena Server (so humans can watch/play live!)
//   ARENA_STANDALONE=1               -> Force in-process headless Arena manager (no HTTP server required)

import readline from 'node:readline';
import { createArenaManager } from './arena/arenaManager.mjs';
import { handleMcpJsonRpc } from './arena/arenaMcp.mjs';

const ARENA_URL = (process.env.ARENA_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
const FORCE_STANDALONE = process.env.ARENA_STANDALONE === '1' || process.env.ARENA_STANDALONE === 'true';
const BRIDGE_TOKEN = process.env.ARENA_BRIDGE_TOKEN || '';

let localManager = null;
function getLocalManager() {
  if (!localManager) {
    localManager = createArenaManager({ baseUrlProvider: () => ARENA_URL });
  }
  return localManager;
}

async function tryProxyRemote(rpc) {
  if (FORCE_STANDALONE) return { fallback: true };
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (BRIDGE_TOKEN) headers['X-Bridge-Token'] = BRIDGE_TOKEN;
    const res = await fetch(`${ARENA_URL}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify(rpc),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 202) return { fallback: false, reply: null };
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON error */ }
    if (!res.ok) {
      return {
        fallback: false,
        reply: (body && typeof body === 'object' && body.jsonrpc === '2.0')
          ? body
          : { jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32000, message: body?.error || `Remote Arena HTTP ${res.status}` } },
      };
    }
    return { fallback: false, reply: body };
  } catch (err) {
    // Only fall back to standalone in-process Arena on connection failure (not remote HTTP auth/400 errors)
    const msg = String(err?.cause?.code || err?.code || err?.message || '');
    if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|fetch failed|UND_ERR_CONNECT/i.test(msg)) {
      return { fallback: true };
    }
    return {
      fallback: false,
      reply: { jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32000, message: err?.message || 'Remote Arena proxy failed' } },
    };
  }
}

function writeMessage(obj) {
  if (obj === null || obj === undefined) return;
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let lineQueue = Promise.resolve();

async function processLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let rpc;
  try {
    rpc = JSON.parse(trimmed);
  } catch {
    writeMessage({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Invalid JSON line' },
    });
    return;
  }

  // Prefer live remote Arena Server so agents appear in the browser 3D viewer;
  // seamlessly fall back to in-process Arena Manager only when no HTTP server is reachable.
  const remote = await tryProxyRemote(rpc);
  if (!remote.fallback) {
    writeMessage(remote.reply);
    return;
  }
  const reply = await handleMcpJsonRpc(getLocalManager(), rpc);
  writeMessage(reply);
}

rl.on('line', line => {
  lineQueue = lineQueue.then(() => processLine(line)).catch(() => {});
});

rl.on('close', () => {
  lineQueue.finally(() => {
    localManager?.destroyAll();
    process.exit(0);
  });
});
