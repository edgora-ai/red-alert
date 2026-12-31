#!/usr/bin/env node
// Thin CLI launcher & compatibility re-export for the Red Alert Agent Arena Server (`server/agentServer.mjs`)
// Usage: npm run arena   OR   node scripts/agent-server.mjs [port] [--channel]

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgentArenaServer } from '../server/agentServer.mjs';

export { createAgentArenaServer };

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
