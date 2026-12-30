import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import { Sound } from '../src/audio/audio.js';
import { setLang, locText } from '../src/i18n/i18n.js';

function makeMockAudioCtx() {
  let oscCount = 0;
  let noiseCount = 0;
  const param = (v = 0) => ({
    value: v,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  const node = () => ({
    gain: param(1),
    playbackRate: param(1),
    frequency: param(440),
    detune: param(0),
    Q: param(1),
    pan: param(0),
    threshold: param(-14),
    knee: param(20),
    ratio: param(4),
    attack: param(0.003),
    delayTime: param(0.1),
    connect(dest) { return dest || node(); },
    start() {},
    stop() {},
    disconnect() {},
  });
  return {
    currentTime: 10,
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    resume() {},
    createGain: () => node(),
    createDynamicsCompressor: () => node(),
    createWaveShaper: () => node(),
    createConvolver: () => node(),
    createDelay: () => node(),
    createBiquadFilter: () => node(),
    createStereoPanner: () => node(),
    createOscillator: () => { oscCount++; return node(); },
    createBufferSource: () => { noiseCount++; return node(); },
    createBuffer: (ch, len) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: 44100,
      duration: len / 44100,
      getChannelData: () => new Float32Array(len),
    }),
    getStats: () => ({ oscCount, noiseCount }),
  };
}

test('序章《破晓突围》开局热战配置、残骸抢修悬赏、轨道增援抉择与三阶段推进', () => {
  assert.equal(CAMPAIGN_ORDER[0], 'first_contact');
  const m = CAMPAIGN_MISSIONS.first_contact;
  const match = createMatch({ seed: m.seed, map: m.map, mode: GAME_MODES.campaign, mission: 'first_contact', fund: m.fund });
  const w = match.world;

  const myUnits = w.unitsOf('player');
  assert.ok(myUnits.some(u => u.type === 'vanguard'), '序章开局应立即拥有英雄先锋机甲');
  assert.ok(myUnits.filter(u => u.type === 'flamer').length >= 2, '序章开局应配备喷火兵清剿地堡');
  assert.ok(myUnits.some(u => u.type === 'engineer'), '序章开局应配备工程师回收残骸');
  assert.ok(w.wrecks.length >= 1, '序章开局前线应存在可回收装甲残骸');
  assert.ok(w.buildingsOf('enemy').some(b => b.type === 'bunker_civ' && b.garrison?.length >= 1), '序章前线应存在敌军驻防地堡');
  assert.ok(w.events.some(e => e.type === 'characterComms' && e.speaker === 'hero'), '序章开局应播报先锋英雄无线电台词');

  // 触发残骸抢修支线悬赏
  const creditsBefore = w.credits.player;
  w.wrecks.length = 0;
  match.campaign.tick();
  assert.equal(w.campaignState.bonus.done, true, '回收残骸应完成序章支线悬赏');
  assert.ok(w.credits.player >= creditsBefore + 800, '完成支线悬赏应奖励 $800');

  // 触发阶段 2 轨道光棱增援 + 战术三选一
  w.events.length = 0;
  w.stats.player.kills = 3;
  match.campaign.tick();
  assert.equal(w.campaignState.stage, 2, '击杀 3 敌军后应推进至第 2 阶段');
  assert.ok(w.events.some(e => e.type === 'dramaBanner' && e.level === 'gold'));
  assert.ok(w.rewards?.pendingChoice, '阶段 2 应弹出战术三选一抉择');

  // 触发阶段 3 敌方前沿建造厂告急
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  eYard.hp = eYard.maxHp * 0.5;
  match.campaign.tick();
  assert.equal(w.campaignState.stage, 3, '敌方建造厂血量低于 70% 时应进入最终收官阶段');
});

test('战地人物无线电音效分频签名与高烈度配乐铜管层', () => {
  const ctx = makeMockAudioCtx();
  const s = new Sound();
  s.settings = { sfx: 0.9, music: 0.6, muted: false };
  s.unlock(ctx);

  // 测试 4 种情绪/阵营电台签名（重置限频以覆盖全部路径）
  for (const ev of [
    { type: 'characterComms', speaker: 'enemy', tone: 'danger' },
    { type: 'characterComms', speaker: 'armor', tone: 'danger' },
    { type: 'characterComms', speaker: 'hero', tone: 'gold' },
    { type: 'characterComms', speaker: 'inf', tone: 'ally' },
  ]) {
    s.last.charRadio = -99999;
    const before = ctx.getStats();
    const ok = s.play(ev);
    const after = ctx.getStats();
    assert.equal(ok, true, `characterComms (${ev.speaker}/${ev.tone}) 应触发无线电音效`);
    assert.ok(after.oscCount > before.oscCount && after.noiseCount > before.noiseCount, '应同时生成电台提示音与静噪噪声');
  }

  // 测试高烈度（heat=0.82）配乐 step16 触发铜管重击层无报错
  s.heat = 0.82;
  const beforeMusic = ctx.getStats();
  for (let i = 16; i < 32; i++) s.step16(i, ctx.currentTime + (i - 16) * 0.12);
  const afterMusic = ctx.getStats();
  assert.ok(afterMusic.oscCount > beforeMusic.oscCount + 12, '高烈度配乐应包含铜管重击与主旋律多层发声');
});

test('精简指挥坞折叠开关与序章英文零中文残留', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="dockProToggle"'), '指挥坞应包含高阶微操折叠开关');
  assert.ok(html.includes('id="dockProLabel"'), '折叠开关应含多语言标签');
  assert.ok(html.includes('data-mission="first_contact"'), '战役选择器应包含序章《破晓突围》');
  // P0-C promoted 倒车 [U] & 散兵 [X] to the primary dock while keeping 巡逻/烟雾弹/强攻 in the collapsed pro group (3 buttons)
  assert.equal((html.match(/class="dock-pro"/g) || []).length, 3, '应将 3 个进阶微操按钮（巡逻/烟雾/强攻）收入折叠组，同时默认露出倒车与散兵');

  setLang('en');
  try {
    const m = CAMPAIGN_MISSIONS.first_contact;
    const HAS_CJK = /[\u4e00-\u9fff]/;
    for (const txt of [m.act, m.name, m.bonusDesc, ...m.stages]) {
      assert.ok(!HAS_CJK.test(locText(txt)), `序章英文翻译残留中文: ${txt} -> ${locText(txt)}`);
    }
  } finally {
    setLang('zh');
  }
});
