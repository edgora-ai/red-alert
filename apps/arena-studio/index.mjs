#!/usr/bin/env node
// Dedicated Multi-Game AI Live Broadcast & MCP Arena Studio Channel App (`apps/arena-studio/`)
// Decouples the live-stream / LLM benchmark studio host from casual Web & Android game shells.
// Usage: npm run studio   OR   node apps/arena-studio/index.mjs [port] [--host 0.0.0.0] [--channel]

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_REGISTRY } from '../../games/registry.js';
import { createAgentArenaServer } from '../../server/agentServer.mjs';

export function createArenaStudio(opts = {}) {
  const games = GAME_REGISTRY.list();
  const server = createAgentArenaServer({
    port: opts.port ?? 8090,
    host: opts.host ?? '127.0.0.1',
    autoChannel: Boolean(opts.autoChannel),
  });
  return { server, games };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const numArg = args.find(a => /^\d+$/.test(a));
  const port = Number(numArg || process.env.PORT || 8090);
  const hostIdx = args.indexOf('--host');
  const host = (hostIdx >= 0 && args[hostIdx + 1]) ? args[hostIdx + 1] : (process.env.ARENA_HOST || '127.0.0.1');
  const autoChannel = args.includes('--channel') || process.env.ARENA_AUTO_CHANNEL === '1';

  const { server, games } = createArenaStudio({ port, host, autoChannel });
  const shutdown = () => { server.close().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.start().then(() => {
    console.log(`[studio] Multi-Game Arena Studio ready (${games.length} cartridges: ${games.map(g => g.id).join(', ')})`);
  }).catch(err => {
    console.error('Failed to start Arena Studio:', err.message);
    process.exit(1);
  });
}
