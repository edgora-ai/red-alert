// Red Alert Agent Arena — MCP (Model Context Protocol) JSON-RPC 2.0 Tool Registry & Dispatcher
// Extracted from arenaManager.mjs so protocol schemas evolve cleanly without bloating match orchestration.

import { ROOM_STATUS } from '../shared/states.mjs';

// ---------- MCP (Model Context Protocol) JSON-RPC 2.0 Tool Registry & Dispatcher ----------

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = [
  {
    name: 'arena_list_games',
    description: 'List all registered multi-game RTS cartridges available on this Arena Platform (e.g. "red-alert", "dune-rts") with supported presets, maps, and capabilities.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'arena_get_catalog',
    description: 'Get the game catalog for a registered cartridge (default "red-alert"; also supports "dune-rts"): units, buildings, maps, modes, and allowed command syntax.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: { type: 'string', default: 'red-alert', description: 'Game cartridge ID (e.g. "red-alert" or "dune-rts").' },
      },
    },
  },
  {
    name: 'arena_list_matches',
    description: 'List all active and waiting Agent Arena matches, including seat occupancy, current tick, and browser 3D spectate/play URLs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'arena_create_match',
    description: 'Create a new Red Alert Agent Arena match. Supports human_vs_agent, agent_vs_agent, agent_vs_ai, coop_2v2, ffa_4p (4-way Battle Royale), or human_ffa_4p. Set stepMode=true for turn-based LLM/RL stepping, or demoBots=true to populate empty agent seats with built-in demo API bots.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: { type: 'string', default: 'red-alert', description: 'Game cartridge ID ("red-alert", "star-rift", or "dune-rts").' },
        preset: { type: 'string', enum: ['agent_vs_agent', 'human_vs_agent', 'agent_vs_ai', 'coop_2v2', 'ffa_4p', 'human_ffa_4p'], default: 'agent_vs_agent' },
        map: { type: 'string', enum: ['standard', 'river', 'maze', 'plains', 'urban', 'arctic', 'arrakis_basin'], default: 'standard' },
        modeKey: { type: 'string', enum: ['classic', 'apex', 'blitz', 'fast', 'rift', 'standoff', 'neutral', 'spice_skirmish'], default: 'classic' },
        seed: { type: 'integer', description: 'Deterministic map seed (optional).' },
        fund: { type: 'integer', default: 5000 },
        speed: { type: 'number', enum: [0.5, 1, 2, 4], default: 1 },
        stepMode: { type: 'boolean', default: false, description: 'If true, simulation only advances via arena_wait_or_step.' },
        demoBots: { type: 'boolean', default: false, description: 'Auto-attach demo API bots to agent seats.' },
        autoStart: { type: 'boolean', default: true },
        difficulty: { type: 'string', enum: ['easy', 'normal', 'hard'], default: 'normal' },
        mutators: { type: 'array', items: { type: 'string' }, description: 'Optional fun mutators: crate_rain, hero_brawl, sudden_tech, super_frenzy, proto_war, storm_front, ace_mania, fast_build, rich_ore, lethal, double_funds, no_super, no_fog.' },
        doctrines: { description: 'Optional sub-faction generals: "random" or map e.g. {"player":"prism_div","enemy":"iron_tide"}.' },
      },
    },
  },
  {
    name: 'arena_join_seat',
    description: 'Claim an open agent seat in a match and receive your side ("player" | "enemy" | ...), faction, token, and live 3D watch URL.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string', description: 'Optional seat side ("player", "enemy", etc.). Auto-picks an open agent seat if omitted.' },
        agentName: { type: 'string', default: 'MCP-Agent' },
      },
    },
  },
  {
    name: 'arena_observe',
    description: 'Observe the current Fog-of-War battlefield state for your side: credits, power, pendingPlacement, buildable buildings/units, your buildings & units, visible enemies, ore clusters, neutral landmarks, and alerts.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string', default: 'player' },
        token: { type: 'string', description: 'Seat token returned by arena_join_seat (required for non-admin active matches).' },
        fullVision: { type: 'boolean', default: false, description: 'Spectator-only full map visibility.' },
      },
    },
  },
  {
    name: 'arena_act',
    description: 'Execute a batch of tactical commands for your side and optionally publish your short tactical "thought" to the live 3D Spectator Mind Feed. Command like a human RTS commander: give long-range strategic destinations (15-40 tiles, e.g. ore fields, mid-map choke, enemy base) instead of 3-5 tile micro-hops, set barracks/factory rally points, and use ids:"idle" for newly trained reinforcements so marching columns roll smoothly without interruption.',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'side', 'actions'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string' },
        token: { type: 'string' },
        thought: { type: 'string', description: 'Concise 1-sentence tactical reasoning shown in the live 3D spectator overlay.' },
        actions: {
          type: 'array',
          description: 'List of command objects, e.g. [{"type":"produce","item":"power"},{"type":"placeNearBase"},{"type":"attackmove","ids":"combat","x":78,"y":18}]',
          items: { type: 'object' },
        },
        advanceTicks: { type: 'integer', default: 0, description: 'Optional ticks to advance immediately when stepMode=true.' },
      },
    },
  },
  {
    name: 'arena_wait_or_step',
    description: 'Advance time and return a fresh battlefield observation. In stepMode, advances deterministic simulation by `ticks` (30 ticks = 1s). In real-time mode, waits `seconds` (up to 10s).',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'side'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string' },
        token: { type: 'string', description: 'Seat token returned by arena_join_seat.' },
        ticks: { type: 'integer', default: 60, description: 'Ticks to step in stepMode (30 ticks = 1 second, max 600).' },
        seconds: { type: 'number', default: 2, description: 'Seconds to wait in real-time mode (0.2 to 10).' },
      },
    },
  },
  {
    name: 'arena_control',
    description: 'Control an Arena match: start, pause, resume, set speed (0.5/1/2/4), spawn a Demo API Bot, rematch (with optional swapFactions), or resign a seat.',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'action'],
      properties: {
        matchId: { type: 'string' },
        action: { type: 'string', enum: ['start', 'pause', 'resume', 'speed', 'spawnDemoBot', 'rematch', 'resign'] },
        speed: { type: 'number', enum: [0.5, 1, 2, 4] },
        side: { type: 'string' },
        token: { type: 'string' },
        agentName: { type: 'string' },
        swapFactions: { type: 'boolean', description: 'For rematch: swap factions or seats.' },
        rotateMap: { type: 'boolean', description: 'For rematch: rotate to next map in the cartridge.' },
      },
    },
  },
  {
    name: 'arena_get_broadcast_brief',
    description: 'Get a complete livestream broadcast show brief for an LLM Anchor / Esports Caster: live win probability, seat stats, combat hotspots with coordinates, AI thoughts, active VIP viewers & their saved preferences, live poll votes, and recent anchor lines.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: { matchId: { type: 'string' } },
    },
  },
  {
    name: 'arena_anchor_speak',
    description: 'Speak live on the 3D broadcast desk with neural human voice TTS & camera sync! Supports punchy single callouts (12-40 chars) OR atomic 2-beat ping-pong banter (`lines: [{speaker:"lead",...},{speaker:"cohost",...}]`) with zero overlap, mood prosody (calm/hype/roast/karma/vip/epic), and camera focus {x, y}.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        speaker: { type: 'string', enum: ['lead', 'cohost', 'blue', 'red'] },
        mood: { type: 'string', enum: ['calm', 'vip', 'poll', 'roast', 'hype', 'karma', 'epic'] },
        textZh: { type: 'string', description: 'Short punchy Chinese commentary line (14-36 chars ideal).' },
        textEn: { type: 'string', description: 'Short punchy English commentary line.' },
        lines: {
          type: 'array',
          description: 'Optional atomic 2-beat interactive banter [{speaker:"lead",mood:"hype",textZh:"..."},{speaker:"cohost",mood:"roast",textZh:"..."}] played back-to-back with 175ms handoff.',
          items: { type: 'object' },
        },
        tagZh: { type: 'string' },
        tagEn: { type: 'string' },
        focus: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } },
        priority: { type: 'number' },
        slowMo: { type: 'boolean' },
      },
    },
  },
  {
    name: 'arena_get_leaderboard',
    description: 'Get persistent Season ELO standings, commander win streaks, head-to-head rivalries, all-time MVP Hall of Fame, and recent match results.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max commanders to return (default 16).' },
      },
    },
  },
];

export async function callMcpTool(manager, name, args = {}, ctx = {}) {
  switch (name) {
    case 'arena_list_games':
      return { games: manager.listGames() };
    case 'arena_get_catalog':
      return manager.getCatalog(args.gameId || 'red-alert');
    case 'arena_list_matches':
      return { matches: manager.listMatches() };
    case 'arena_create_match': {
      const room = manager.createMatchRoom({
        gameId: args.gameId || 'red-alert',
        preset: args.preset || 'agent_vs_agent',
        map: args.map ?? args.mapId ?? 'standard',
        modeKey: args.modeKey || 'classic',
        seed: args.seed,
        fund: args.fund,
        speed: args.speed,
        stepMode: !!args.stepMode,
        demoBots: !!args.demoBots,
        autoStart: args.autoStart !== false,
        difficulty: args.difficulty || 'normal',
        mutators: args.mutators || [],
        doctrines: args.doctrines || null,
      });
      return manager.serializeMatchSummary(room);
    }
    case 'arena_join_seat':
      return manager.joinSeat(args.matchId, {
        side: args.side || null,
        agentName: args.agentName || 'MCP-Agent',
      });
    case 'arena_observe':
      return manager.observe(args.matchId, {
        side: args.side || null,
        fullVision: !!args.fullVision,
        token: args.token || null,
        isAdmin: args.token ? false : (ctx.isAdmin !== false),
      });
    case 'arena_act':
      return manager.submitActions(args.matchId, {
        side: args.side,
        token: args.token || null,
        thought: args.thought || '',
        actions: args.actions || [],
        advanceTicks: args.advanceTicks || 0,
      });
    case 'arena_wait_or_step': {
      const room = manager.getMatchRoom(args.matchId);
      if (!room) throw new Error(`Match "${args.matchId}" not found`);
      if (room.stepMode) {
        manager.controlMatch(args.matchId, { action: 'step', ticks: args.ticks ?? 60 });
      } else {
        if (room.status === ROOM_STATUS.WAITING) manager.startMatchRoom(args.matchId);
        const ms = Math.max(100, Math.min(10000, Math.round((Number(args.seconds) || 2) * 1000)));
        const deadline = Date.now() + ms;
        while (Date.now() < deadline && !room.match.world.winner && room.status !== ROOM_STATUS.ENDED && room.status !== ROOM_STATUS.DELETED) {
          await new Promise(resolve => setTimeout(resolve, Math.min(120, Math.max(10, deadline - Date.now()))));
        }
        if (room.status === ROOM_STATUS.DELETED) throw new Error(`Match "${args.matchId}" deleted`);
      }
      return manager.observe(args.matchId, {
        side: args.side,
        token: args.token || null,
        isAdmin: args.token ? false : (ctx.isAdmin !== false),
      });
    }
    case 'arena_control':
      return manager.controlMatch(args.matchId, {
        ...args,
        token: args.token || null,
        isAdmin: args.token ? false : (ctx.isAdmin !== false),
      });
    case 'arena_get_broadcast_brief':
      return manager.getBroadcastBrief(args.matchId);
    case 'arena_anchor_speak':
      return manager.speakAnchor(args.matchId, args);
    case 'arena_get_leaderboard':
      return manager.getLeaderboard({ limit: Math.max(1, Math.min(50, Number(args.limit) || 16)) });
    default:
      throw new Error(`Unknown MCP tool "${name}"`);
  }
}

export async function handleMcpJsonRpc(manager, rpc, ctx = {}) {
  if (!rpc || typeof rpc !== 'object' || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string' || !rpc.method) {
    return {
      jsonrpc: '2.0',
      id: rpc?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
    };
  }
  const hasId = Object.hasOwn(rpc, 'id');
  const { id, method, params } = rpc;
  // JSON-RPC 2.0 notifications omit `id` and expect no response body
  if (method === 'notifications/initialized' || (!hasId && method.startsWith('notifications/'))) {
    return null;
  }
  if (!hasId) return null;
  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'future-war-red-alert-arena', version: '1.0.0' },
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }
    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await callMcpTool(manager, toolName, toolArgs, ctx);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          structuredContent: data,
          isError: false,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    if (method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message || String(err) }) }],
          isError: true,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err.message || String(err) },
    };
  }
}

