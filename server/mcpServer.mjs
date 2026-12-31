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

let localManager = null;
function getLocalManager() {
  if (!localManager) {
    localManager = createArenaManager({ baseUrlProvider: () => ARENA_URL });
  }
  return localManager;
}

async function tryProxyRemote(rpc) {
  if (FORCE_STANDALONE) return { ok: false };
  try {
    const res = await fetch(`${ARENA_URL}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rpc),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 202) return { ok: true, reply: null };
    if (!res.ok) return { ok: false };
    const reply = await res.json();
    return { ok: true, reply };
  } catch {
    return { ok: false };
  }
}

function writeMessage(obj) {
  if (obj === null || obj === undefined) return;
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async line => {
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
  // seamlessly fall back to in-process Arena Manager if no HTTP server is running.
  const remote = await tryProxyRemote(rpc);
  if (remote.ok) {
    writeMessage(remote.reply);
    return;
  }
  const reply = await handleMcpJsonRpc(getLocalManager(), rpc);
  writeMessage(reply);
});

rl.on('close', () => {
  localManager?.destroyAll();
  process.exit(0);
});
