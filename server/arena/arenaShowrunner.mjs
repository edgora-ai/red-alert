import { ROOM_STATUS } from '../shared/states.mjs';
// 24/7 Autonomous Esports TV Channel Showrunner
// Rotates curated themed showdowns across all 6 biomes, formats (1v1 / 2v2 / 4P FFA), doctrines & mutators,
// drives auto-anchor hype intros when no external LLM caster is on mic, and immediately yields to real humans / external LLM agents!

export const SHOWRUNNER_SCHEDULE = [
  {
    id: 'river_prism_iron',
    titleZh: '双河渡口 · 光棱风暴 vs 铁幕钢铁',
    titleEn: 'Twin Rivers · Prism Corps vs Iron Tide',
    preset: 'agent_vs_agent',
    map: 'river',
    modeKey: 'blitz',
    mutators: [],
    seats: [
      { side: 'player', name: '蓝军·光棱统帅', doctrine: 'prism_corps' },
      { side: 'enemy', name: '红军·铁幕重装', doctrine: 'iron_tide' },
    ],
  },
  {
    id: 'arctic_air_nuke',
    titleZh: '雪原要塞 · 天穹空骑 vs 焦土核威慑',
    titleEn: 'Arctic Citadel · Skyborne vs Scorched Earth',
    preset: 'agent_vs_agent',
    map: 'arctic',
    modeKey: 'blitz',
    mutators: ['storm_front'],
    seats: [
      { side: 'player', name: '蓝军·天穹空骑', doctrine: 'skyborne' },
      { side: 'enemy', name: '红军·焦土核武', doctrine: 'scorched_earth' },
    ],
  },
  {
    id: 'urban_bunker_siege',
    titleZh: '废墟都市 · 神盾铁卫 vs 赤潮人海',
    titleEn: 'Urban Ruins · Aegis Guard vs Red Swarm',
    preset: 'agent_vs_agent',
    map: 'urban',
    modeKey: 'blitz',
    mutators: ['crate_rain'],
    seats: [
      { side: 'player', name: '蓝军·神盾铁卫', doctrine: 'aegis_guard' },
      { side: 'enemy', name: '红军·赤潮狂兵', doctrine: 'red_swarm' },
    ],
  },
  {
    id: 'plains_ffa_royale',
    titleZh: '开阔平原 · 四方大逃杀王牌乱斗',
    titleEn: 'Open Plains · 4-Way Ace Battle Royale',
    preset: 'ffa_4p',
    map: 'plains',
    modeKey: 'blitz',
    mutators: ['ace_mania'],
    seats: [
      { side: 'player', name: '蓝军·光棱统帅', doctrine: 'prism_corps' },
      { side: 'enemy', name: '红军·铁幕重装', doctrine: 'iron_tide' },
      { side: 'ally', name: '绿军·天穹游侠', doctrine: 'skyborne' },
      { side: 'enemy2', name: '金军·焦土霸主', doctrine: 'scorched_earth' },
    ],
  },
  {
    id: 'maze_proto_clash',
    titleZh: '火山迷宫 · 试验原型机跨阵营对决',
    titleEn: 'Volcanic Maze · Classified Prototype Showdown',
    preset: 'agent_vs_agent',
    map: 'maze',
    modeKey: 'blitz',
    mutators: ['proto_war'],
    seats: [
      { side: 'player', name: '蓝军·光棱统帅', doctrine: 'prism_corps' },
      { side: 'enemy', name: '红军·焦土核武', doctrine: 'scorched_earth' },
    ],
  },
  {
    id: 'standard_coalition_2v2',
    titleZh: '标准战区 · 2v2 盟苏联合军团战',
    titleEn: 'Standard Skirmish · 2v2 Allied-Soviet Coalition',
    preset: 'coop_2v2',
    map: 'standard',
    modeKey: 'blitz',
    mutators: [],
    seats: [
      { side: 'player', name: '蓝军·光棱统帅', doctrine: 'prism_corps' },
      { side: 'ally', name: '蓝军·神盾铁卫', doctrine: 'aegis_guard' },
      { side: 'enemy', name: '红军·铁幕重装', doctrine: 'iron_tide' },
      { side: 'enemy2', name: '红军·赤潮狂兵', doctrine: 'red_swarm' },
    ],
  },
];

function isExternalMatch(room) {
  if (!room || room.status === ROOM_STATUS.DELETED) return false;
  return (room.seatMeta || []).some(s =>
    (s.controller === 'human' && s.joined)
    || (s.controller === 'agent' && s.joined && !s.demoBot),
  );
}

export function createShowrunner({ manager, onLog = () => {} } = {}) {
  let enabled = false;
  let intermissionSec = 14;
  let speed = 1;
  let scheduleIndex = 0;
  let activeMatchId = null;
  let activeEpisode = null;
  let endedAtMs = 0;
  let matchesLaunched = 0;
  let pausedForExternal = false;
  let tickTimer = null;

  function launchNextShowdown() {
    if (!manager) return null;
    const ep = SHOWRUNNER_SCHEDULE[scheduleIndex % SHOWRUNNER_SCHEDULE.length];
    scheduleIndex = (scheduleIndex + 1) % SHOWRUNNER_SCHEDULE.length;

    const created = manager.createMatchRoom({
      preset: ep.preset,
      map: ep.map,
      modeKey: ep.modeKey,
      mutators: [...ep.mutators],
      speed,
      stepMode: false,
      demoBots: false,
      autoStart: false,
    });
    const room = manager.getMatchRoom(created.id);
    if (!room) return null;

    for (const sCfg of ep.seats) {
      const seat = room.seatBySide.get(sCfg.side);
      if (!seat) continue;
      seat.agentName = sCfg.name;
      if (sCfg.doctrine) {
        seat.doctrine = sCfg.doctrine;
        if (room.match?.world?.subFaction) {
          room.match.world.subFaction[seat.side] = { id: sCfg.doctrine, cdTicks: 0, activeTicks: 0 };
        }
      }
      manager.attachDemoBot(room.id, seat.side, sCfg.name);
    }
    manager.startMatchRoom(room.id);

    activeMatchId = room.id;
    activeEpisode = ep;
    endedAtMs = 0;
    matchesLaunched++;
    pausedForExternal = false;

    // Emit opening broadcast desk intro if no external LLM caster is on mic
    try {
      const preview = manager.leaderboardStore?.buildMatchPreview?.(room.seatMeta);
      const riv = preview?.rivalry;
      const eloHintZh = riv
        ? `（${riv.leftName} ${riv.leftElo}分 vs ${riv.rightName} ${riv.rightElo}分${riv.h2h?.total ? `，历史交锋 ${riv.h2h.leftWins}比${riv.h2h.rightWins}` : ''}）`
        : '';
      manager.speakAnchor(room.id, {
        source: 'auto',
        priority: 3,
        tagZh: '📺 24/7 演播频道',
        tagEn: '📺 24/7 LIVE TV',
        lines: [
          {
            speaker: 'lead',
            mood: 'hype',
            textZh: `欢迎回到红警电竞频道！下一场开打：${ep.titleZh}${eloHintZh}！`,
            textEn: `Welcome back! Next up: ${ep.titleEn}!`,
          },
          {
            speaker: 'cohost',
            mood: 'calm',
            textZh: '弹幕现在就可以扣押蓝押红，发最爱兵种还能冠名空投进场助战！',
            textEn: 'Drop your predictions in chat now — type bet blue or bet red!',
          },
        ],
      });
    } catch { /* ignore */ }

    onLog(`📺 24/7 Showrunner launched [${room.id}] ${ep.titleZh}`);
    return { matchId: room.id, episode: ep };
  }

  function step() {
    if (!enabled || !manager) return;
    const liveRoom = manager.getActiveLiveRoom();

    // Respect real human players or external LLM agents — never interrupt their match!
    if (liveRoom && liveRoom.status !== ROOM_STATUS.ENDED && !liveRoom.match?.world?.winner && isExternalMatch(liveRoom)) {
      pausedForExternal = true;
      activeMatchId = liveRoom.id;
      endedAtMs = 0;
      return;
    }
    pausedForExternal = false;

    if (liveRoom && liveRoom.status !== ROOM_STATUS.ENDED && !liveRoom.match?.world?.winner) {
      activeMatchId = liveRoom.id;
      endedAtMs = 0;
      return;
    }

    // Either no match exists yet or the active match has ended -> respect intermission countdown!
    const now = Date.now();
    if (!liveRoom) {
      launchNextShowdown();
      return;
    }
    if (!endedAtMs) {
      endedAtMs = now;
      return;
    }
    if ((now - endedAtMs) >= intermissionSec * 1000) {
      launchNextShowdown();
    }
  }

  function ensureTimer() {
    if (tickTimer) return;
    tickTimer = setInterval(step, 2000);
    tickTimer.unref?.();
  }

  function stopTimer() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function configure(opts = {}) {
    if (opts.intermissionSec != null) {
      intermissionSec = Math.max(4, Math.min(60, Math.round(Number(opts.intermissionSec) || 14)));
    }
    if (opts.speed != null) {
      speed = Math.max(0.5, Math.min(4, Number(opts.speed) || 1));
    }
    if (typeof opts.enabled === 'boolean') {
      enabled = opts.enabled;
      if (enabled) ensureTimer();
      else stopTimer();
    }
    let launched = null;
    if (opts.nextNow) {
      // End current demoBot match cleanly if one is running before launching next curated episode
      const cur = manager?.getActiveLiveRoom?.();
      if (cur && !isExternalMatch(cur) && cur.status !== ROOM_STATUS.ENDED && !cur.match?.world?.winner) {
        try { manager.controlMatch(cur.id, { action: 'resign', side: cur.seatMeta?.[1]?.side || 'enemy' }); } catch { /* ignore */ }
      }
      launched = launchNextShowdown();
    } else if (enabled) {
      step();
    }
    return { ...status(), ...(launched ? { launched } : {}) };
  }

  function status() {
    const nextEp = SHOWRUNNER_SCHEDULE[scheduleIndex % SHOWRUNNER_SCHEDULE.length];
    const intermissionRemainSec = (enabled && endedAtMs > 0)
      ? Math.max(0, Math.ceil((endedAtMs + intermissionSec * 1000 - Date.now()) / 1000))
      : 0;
    return {
      enabled,
      intermissionSec,
      intermissionRemainSec,
      speed,
      pausedForExternal,
      matchesLaunched,
      activeMatchId,
      currentEpisode: activeEpisode ? { id: activeEpisode.id, titleZh: activeEpisode.titleZh, titleEn: activeEpisode.titleEn, map: activeEpisode.map } : null,
      nextEpisode: nextEp ? { id: nextEp.id, titleZh: nextEp.titleZh, titleEn: nextEp.titleEn, map: nextEp.map } : null,
      scheduleCount: SHOWRUNNER_SCHEDULE.length,
    };
  }

  function stop() {
    enabled = false;
    stopTimer();
  }

  return {
    configure,
    launchNextShowdown,
    status,
    step,
    stop,
  };
}
