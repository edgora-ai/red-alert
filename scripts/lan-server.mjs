#!/usr/bin/env node
// Thin CLI launcher & compatibility re-export for the LAN Lockstep Server (`server/lanServer.mjs`)
// Usage: npm run lan   OR   node scripts/lan-server.mjs [port]

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLanServer, getLanAddresses } from '../server/lanServer.mjs';

export { createLanServer, getLanAddresses };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const cliPort = Number(process.argv[2] || process.env.PORT || 8080);
  const lan = createLanServer({ port: cliPort });
  lan.start().catch(err => {
    console.error('局域网主机启动失败:', err.message);
    process.exit(1);
  });
}
