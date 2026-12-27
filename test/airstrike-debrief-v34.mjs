// PR #34 指挥官 F4 空袭/饱和炮击、矿车满载金晶堆与战后复盘 SVG 军力曲线回归测试
// 1) F4 盟军「精导空袭」(airstrike) 与红军「饱和炮击」(barrage)：排程轰炸、林火引燃、AI 调用、快照还原与 WebAudio 音效
// 2) 战后确定性时间轴采样 (world.timeline) + buildTimelineChartHtml 双语 SVG 渲染零中文泄漏
// 3) 全部 DOM ID 绑定与 EN_POWERS 英文零中文校验

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatch } from '../src/sim/match.js';
import { castPower, factionPowers } from '../src/sim/powers.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { GAME_MODES, POWERS, T } from '../src/config.js';
import { buildTimelineChartHtml, resultTable } from '../src/ui/scoreboard.js';
import { EN_POWERS } from '../src/i18n/i18nCatalog.js';
import { Sound } from '../src/audio/audio.js';

function makeAudioMock() {
  const created = { osc: 0, noise: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
    gain: param(),
    frequency: param(),
    playbackRate: param(),
    Q: param(),
    pan: param(),
  });
  return {
    created,
    ctx: {
      currentTime: 10,
      sampleRate: 44100,
      state: 'running',
      destination: node(),
      createGain: () => node(),
      createBiquadFilter: () => ({ ...node(), type: 'lowpass' }),
      createStereoPanner: () => node(),
      createOscillator: () => { created.osc++; return { ...node(), type: 'sine' }; },
      createBufferSource: () => { created.noise++; return { ...node(), buffer: null }; },
      createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
      createDynamicsCompressor: () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param() }),
      createConvolver: () => ({ ...node(), buffer: null }),
    },
  };
}

test('F4 盟军「精导空袭」与红军「饱和炮击」：弹着点排程伤害、林火引燃、快照保留与音效合成', () => {
  assert.deepEqual(factionPowers('player').map(p => p.id), ['scan', 'emp', 'airstrike']);
  assert.deepEqual(factionPowers('enemy').map(p => p.id), ['paradrop', 'ironcurtain', 'barrage']);

  const m = createMatch({ seed: 3401, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    w.tiles[w.idx(48 + dx, 48 + dy)] = (dx === 0 && dy === 2) ? T.TREE : T.GRASS;
  }
  w.powerCd.player.airstrike = 0;
  w.powerCd.enemy.barrage = 0;

  // 1) 盟军释放精导空袭 → 4 枚精导集束航弹排队落地 + 摧残目标 + 引燃树林
  const foe = w.addUnit('enemy', 'tyrant', 48.0, 48.0);
  const foeHp0 = foe.hp;
  assert.equal(castPower(w, 'player', 'airstrike', 48, 48), true);
  assert.equal(w.airStrikes.length, 4, 'airstrike schedules 4 precision cluster bombs');
  assert.ok(w.fx.some(f => f.type === 'airstrikeJet'), 'emits 3D twin-jet flyover FX');
  assert.ok(w.powerCd.player.airstrike > 0, 'airstrike enters cooldown');

  // 快照持久化进行中的空袭
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.airStrikes.length, 4, 'snapshot preserves pending airstrike bombs');

  for (let i = 0; i < 40; i++) { w.tick(); w.events.length = 0; }
  assert.equal(w.airStrikes.length, 0, 'all 4 precision bombs detonate cleanly');
  assert.ok(foe.hp < foeHp0 - 140, `airstrike deals heavy damage: ${foe.hp} < ${foeHp0 - 140}`);
  assert.ok(w.wildfires.length >= 1, 'airstrike ignites nearby forest tile');

  // 2) 红军释放喀秋莎饱和炮击 → 8 发重型火箭覆盖 4.6 格目标区
  const blueTank = w.addUnit('player', 'cheetah', 52.0, 52.0);
  const bHp0 = blueTank.hp;
  assert.equal(castPower(w, 'enemy', 'barrage', 52, 52), true);
  assert.equal(w.airStrikes.length, 8, 'barrage schedules 8 Katyusha rockets');
  assert.ok(w.fx.some(f => f.type === 'barrageFlare'), 'emits red barrage signal flare FX');
  for (let i = 0; i < 65; i++) { w.tick(); w.events.length = 0; }
  assert.equal(w.airStrikes.length, 0, 'all 8 Katyusha rockets detonate cleanly');
  assert.ok(blueTank.hp < bHp0 || blueTank.dead, 'Katyusha barrage damages enemy unit in target zone');

  // 3) 音效合成校验
  const sfx = new Sound();
  const mock = makeAudioMock();
  sfx.ctx = mock.ctx;
  sfx.sfxBus = mock.ctx.createGain();
  sfx.musicBus = mock.ctx.createGain();
  sfx.ambienceBus = mock.ctx.createGain();
  sfx.musicBase = 0.45;
  sfx.verbIn = mock.ctx.createGain();
  sfx.play({ type: 'airstrike', x: 48, y: 48 }, { x: 48, y: 48, dist: 20 });
  sfx.play({ type: 'barrage', x: 48, y: 48 }, { x: 48, y: 48, dist: 20 });
  assert.ok(mock.created.osc >= 6 && mock.created.noise >= 6, 'airstrike & barrage synthesize jet Doppler & Katyusha salvo SFX');
});

test('战后确定性时间轴采样、商业级 SVG 双曲线复盘图与 DOM/EN 完整性校验', () => {
  const m = createMatch({ seed: 3402, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  for (let i = 0; i < 620; i++) m.tick(); // > 20s → 至少 3 个采样点 (t=0, 10, 20)
  assert.ok(w.timeline.length >= 3, `records deterministic timeline samples: ${w.timeline.length}`);

  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.timeline.length, w.timeline.length, 'snapshot preserves timeline samples');

  const htmlZh = resultTable(w);
  assert.ok(htmlZh.includes('class="debrief-chart"') && htmlZh.includes('<svg') && htmlZh.includes('<polyline'), 'debrief renders inline SVG battle power curve');

  const enChart = buildTimelineChartHtml(w, { team: 'A', color: '#45b7ff' }, { team: 'B', color: '#ff6054' }, true);
  assert.ok(enChart.includes('BATTLE POWER') && !/[\u4e00-\u9fff]/.test(enChart), 'EN timeline chart has zero CJK');

  // EN_POWERS 覆盖全部 6 项指挥官技能且零中文
  for (const id of Object.keys(POWERS)) {
    const en = EN_POWERS[id];
    assert.ok(en?.name && en?.desc, `EN_POWERS has ${id}`);
    assert.equal(/[\u4e00-\u9fff]/.test(en.name + en.desc), false, `EN_POWERS.${id} zero CJK`);
  }

  // index.html 包含 #powerBtn2 / #powerName2 / #powerState2 且无重复 ID
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  for (const need of ['powerBtn2', 'powerName2', 'powerState2']) {
    assert.ok(ids.includes(need), `index.html contains #${need}`);
  }
});
