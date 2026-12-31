#!/usr/bin/env node
// Standalone External HTTP API Agent Demo for Red Alert Agent Arena
// Demonstrates how ANY external AI / LLM / Python / Node agent connects via REST API (`join` -> `observe` -> `act`).
// Usage: node scripts/agent-bot-demo.mjs <matchId> [--url http://127.0.0.1:8090] [--side enemy] [--name "External-Bot"]

import { decideDemoBotActions } from '../server/arena/arenaDemoBot.mjs';

function parseArgs(argv) {
  const out = { matchId: null, url: 'http://127.0.0.1:8090', side: null, name: 'External-API-Bot', intervalMs: 1200 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) out.url = argv[++i];
    else if (a === '--side' && argv[i + 1]) out.side = argv[++i];
    else if (a === '--name' && argv[i + 1]) out.name = argv[++i];
    else if (a === '--interval' && argv[i + 1]) out.intervalMs = Math.max(250, Number(argv[++i]) || 1200);
    else if (!a.startsWith('--') && !out.matchId) out.matchId = a;
  }
  return out;
}

async function api(baseUrl, path, opts = {}) {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.matchId) {
    const list = await api(opts.url, '/api/arena/matches');
    const candidate = list.matches?.find(m => m.status !== 'ended' && m.seats.some(s => s.controller === 'agent' && !s.joined));
    if (candidate) {
      opts.matchId = candidate.id;
    } else {
      const created = await api(opts.url, '/api/arena/matches', {
        method: 'POST',
        body: { preset: 'agent_vs_ai', map: 'standard', modeKey: 'classic', autoStart: true },
      });
      opts.matchId = created.id;
      console.log(`Created new match ${created.id} -> Watch 3D: ${created.urls.spectateUrl}`);
    }
  }

  const seat = await api(opts.url, `/api/arena/matches/${opts.matchId}/join`, {
    method: 'POST',
    body: { side: opts.side, agentName: opts.name },
  });
  console.log(`Joined match ${seat.matchId} as [${seat.side}] (${seat.faction}) | Watch 3D: ${seat.urls.spectateUrl}`);

  const mem = {};
  while (true) {
    const obs = await api(opts.url, `/api/arena/matches/${seat.matchId}/observe?side=${seat.side}`);
    if (obs.winner || obs.status === 'ended') {
      console.log(`Match ${seat.matchId} ended! Winner: ${obs.winner} at tick ${obs.tick}`);
      break;
    }
    const { thought, actions } = decideDemoBotActions(obs, mem);
    if (actions.length || obs.tick % 90 < 35) {
      const res = await api(opts.url, `/api/arena/matches/${seat.matchId}/act`, {
        method: 'POST',
        body: { side: seat.side, token: seat.token, thought, actions },
      });
      if (res.appliedCount > 0) {
        console.log(`[t=${obs.timeSec}s] ${thought} -> ${res.summary}`);
      }
    }
    await new Promise(r => setTimeout(r, opts.intervalMs));
  }
}

main().catch(err => {
  console.error('Demo API Agent error:', err.message);
  process.exit(1);
});
