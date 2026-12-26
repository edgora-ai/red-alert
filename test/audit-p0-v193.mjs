// V193: P0 种子分享链接防崩、存储/反射型 XSS 清洗、回放只读防污染与录像接管敌席完整闭环门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { attachReplayRecorder, createReplayPlayer, encodeReplayCode, decodeReplayCode } from '../src/sim/replay.js';
import { importCommanderProfile, PROFILE_BACKUP_PREFIX } from '../src/progression.js';
import { escapeHtml } from '../src/render/html.js';

test('V193-1: main.js 彻底清除未声明变量 modeSel 与原始 querySelector URL 拼接漏洞', () => {
  const src = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.equal(/\bmodeSel\b/.test(src), false, 'modeSel ReferenceError removed from src/main.js');
  assert.equal(src.includes('data-map="${mapParam}"'), false, 'No unescaped URL param inside CSS selector');
  assert.equal(src.includes('data-mode="${modeParam}"'), false, 'No unescaped modeParam inside CSS selector');
});

test('V193-2: importCommanderProfile 与 decodeReplayCode 严格清洗 XSS 载荷并保留合法数据', () => {
  const mem = new Map();
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const evilProf = {
    v: 1,
    career: {
      wins: 3, matches: 5,
      missionRanks: { bridge_hold: 'S', evil_act: '<img src=x onerror=alert(1)>' },
      survivalBoard: [{ wave: '<svg onload=1>', score: '<script>1</script>', kills: '9' }],
      medals: ['first_win', '<img onerror=1>'],
    },
    campaign: {
      doctrine: '<img src=x>',
      veterans: [{ type: 'cheetah', name: '<b>Ace</b>', callsign: '<script>x</script>', level: '99', kills: 'bad', tours: '2' }],
    },
  };
  const code = PROFILE_BACKUP_PREFIX + Buffer.from(JSON.stringify(evilProf), 'utf8').toString('base64url');
  const res = importCommanderProfile(code, storage);
  assert.equal(res.ok, true);
  assert.equal(res.career.missionRanks.bridge_hold, 'S');
  assert.equal(res.career.missionRanks.evil_act, undefined, 'Invalid mission rank rejected');
  assert.equal(res.career.survivalBoard[0].wave, 0, 'Non-numeric wave coerced to 0');
  assert.equal(res.career.survivalBoard[0].score, 0, 'Non-numeric score coerced to 0');
  assert.equal(res.career.survivalBoard[0].kills, 9);
  assert.equal(res.campaign.doctrine, 'balanced', 'Unknown doctrine sanitized to balanced');
  assert.equal(res.campaign.veterans[0].callsign.includes('<'), false, 'Angle brackets stripped from callsign');
  assert.equal(res.campaign.veterans[0].level, 3, 'Veteran level clamped to 3');

  // decodeReplayCode 清洗恶意 meta 与 id
  const rawReplay = {
    v: 1,
    id: '"><script>alert(1)</script>',
    endTick: 120,
    config: { seed: 123, map: 'plains', modeKey: 'classic', seats: [] },
    commands: [],
    meta: { label: '<img src=x onerror=1>', clock: 'javascript:1', kills: '<svg>', wave: 'bad', cmdCount: '5' },
  };
  const decoded = decodeReplayCode(encodeReplayCode(rawReplay));
  assert.ok(decoded);
  assert.equal(decoded.id.includes('<') || decoded.id.includes('"'), false);
  assert.equal(decoded.meta.label.includes('<'), false);
  assert.equal(decoded.meta.clock, '00:00');
  assert.equal(decoded.meta.kills, 0);
  assert.equal(decoded.meta.cmdCount, 5);
  assert.equal(escapeHtml('<"&\'>'), '&lt;&quot;&amp;&#39;&gt;');
});

test('V193-3: 录像中途接管敌方席位将原真人席移交 AI、重置迷雾，且新录像可无崩溃二次确定性回放', () => {
  const m = createMatch({
    seed: 19303, map: 'plains', mode: GAME_MODES.classic,
  });
  const rec = attachReplayRecorder(m, {
    seed: 19303, map: 'plains', modeKey: 'classic',
    seats: m.world.seats.map(({ slot, role, difficulty, faction, team, color, spawn }) => ({ slot, role, difficulty, faction, team, color, spawn })),
  });
  for (let i = 0; i < 60; i++) m.tick();
  const rep = rec.finalize();

  const rp = createReplayPlayer(rep);
  rp.seekToTick(30);
  const res = rp.takeCommand('enemy');
  assert.ok(res && res.side === 'enemy');
  assert.equal(res.world.sides.player.role, 'ai', 'Original human seat handed over to AI');
  assert.equal(res.world.sides.enemy.role, 'human', 'Taken-over enemy seat is now human');
  assert.ok(res.match.commanders.some(c => c.side === 'player'), 'AI Commander attached to abandoned player seat');
  assert.equal(res.match.commanders.some(c => c.side === 'enemy'), false, 'AI Commander removed from taken-over enemy seat');

  // 继续录制并二次打开新录像：严禁抛“本地对局最多支持一名真人”异常！
  const rec2 = attachReplayRecorder(res.match, res.replayConfig, {
    seedCommands: res.priorCommands,
    seedTakeovers: res.priorTakeovers,
  });
  for (let i = 0; i < 30; i++) res.match.tick();
  const rep2 = rec2.finalize();
  const rp2 = createReplayPlayer(rep2);
  rp2.seekToTick(50);
  assert.equal(rp2.world.sides.player.role, 'ai', 'Second-gen replay replays human->ai handover');
  assert.equal(rp2.world.sides.enemy.role, 'human', 'Second-gen replay replays ai->human takeover');
});
