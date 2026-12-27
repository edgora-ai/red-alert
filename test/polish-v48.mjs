import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { CAMPAIGN_MISSIONS } from '../src/sim/campaign.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { applyDamage } from '../src/sim/combat.js';
import { TACTIC_RULES, isRalliedByOfficer } from '../src/sim/combatTactics.js';
import { scatterUnits } from '../src/sim/teamplay.js';
import {
  createEmptyCampaignProfile, recordDoctrineChoice, summarizeCampaignDossier,
} from '../src/sim/campaignCarry.js';
import { loadCampaignProfile, saveCampaignProfile, resetCampaignProfile } from '../src/app/progression.js';
import { Sound } from '../src/audio/audio.js';
import { formatFloatingCallout } from '../src/render/floatingText.js';

const CJK_RE = /[\u4e00-\u9fff]/;

function makeMockAudioContext() {
  const mkParam = (v = 0) => ({
    value: v,
    setValueAtTime(val) { this.value = val; },
    linearRampToValueAtTime(val) { this.value = val; },
    exponentialRampToValueAtTime(val) { this.value = val; },
    setTargetAtTime(val) { this.value = val; },
    cancelScheduledValues() {},
  });
  const node = () => ({ connect(d) { return d; } });
  let oscCount = 0;
  let noiseCount = 0;
  const ctx = {
    state: 'running',
    sampleRate: 48000,
    currentTime: 2.0,
    destination: node(),
    resume() {},
    createBuffer(ch, len) {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, getChannelData: i => data[i] };
    },
    createGain: () => Object.assign(node(), { gain: mkParam(1) }),
    createDynamicsCompressor: () => Object.assign(node(), {
      threshold: mkParam(-14), knee: mkParam(18), ratio: mkParam(4), attack: mkParam(0.003),
    }),
    createWaveShaper: () => Object.assign(node(), { curve: null, oversample: 'none' }),
    createConvolver: () => Object.assign(node(), { buffer: null }),
    createDelay: () => Object.assign(node(), { delayTime: mkParam(0.3) }),
    createBiquadFilter: () => Object.assign(node(), { type: 'lowpass', frequency: mkParam(1000), Q: mkParam(1) }),
    createStereoPanner: () => Object.assign(node(), { pan: mkParam(0) }),
    createOscillator: () => {
      oscCount++;
      return Object.assign(node(), { type: 'sine', frequency: mkParam(440), detune: mkParam(0), start() {}, stop() {} });
    },
    createBufferSource: () => {
      noiseCount++;
      return Object.assign(node(), { buffer: null, loop: false, playbackRate: mkParam(1), start() {}, stop() {} });
    },
    getCounts: () => ({ oscCount, noiseCount }),
  };
  return ctx;
}

test('V48 战斗连携：满 3 层破甲触发「破甲爆裂 ×1.18」+ 英雄/王牌鼓舞快速解除压制', () => {
  const w = createSkirmish(4801, 'plains', GAME_MODES.classic);
  const target = w.addUnit('enemy', 'apoc', 48, 48);
  const prism = w.addUnit('player', 'prism', 44, 48);
  const sniper = w.addUnit('player', 'sniper', 43, 48);

  // 对照：shred = 2 vs shred = 3（精准高穿武器 prism 命中满层破甲触发 1.18× 破甲爆裂并消耗 1 层续期）
  target.shred = 2;
  target.shredT = 100;
  const hpBefore2 = target.hp;
  applyDamage(w, target, 50, 'energy', sniper, { noFlank: true });
  const dmgAt2 = hpBefore2 - target.hp;

  target.shred = TACTIC_RULES.shredMaxStacks;
  target.shredT = 100;
  w.events.length = 0;
  const hpBefore3 = target.hp;
  applyDamage(w, target, 50, 'energy', prism, { noFlank: true });
  const dmgAt3Shatter = hpBefore3 - target.hp;

  assert.ok(dmgAt3Shatter > dmgAt2 * 1.20, `Shatter execution deals significantly more than 2-stack (${dmgAt3Shatter.toFixed(1)} vs ${dmgAt2.toFixed(1)})`);
  assert.equal(target.shred, TACTIC_RULES.shredMaxStacks - 1, 'Armor Shatter consumes 1 shred stack (3 -> 2)');
  assert.ok(w.events.some(e => e.type === 'shatterCrit'), 'emits shatterCrit audio/visual event');

  // 英雄/Lv3王牌鼓舞光环：附近步兵压制衰减加速 4×（1 + 3）
  const rifleSolo = w.addUnit('player', 'rifle', 20, 48);
  const rifleRallied = w.addUnit('player', 'rifle', 60, 48);
  const hero = w.addUnit('player', 'vanguard', 62, 48);
  assert.equal(isRalliedByOfficer(w, rifleSolo), false);
  assert.equal(isRalliedByOfficer(w, rifleRallied), true, `Hero ${hero.id} rallies nearby infantry`);

  rifleSolo.suppressed = 60;
  rifleRallied.suppressed = 60;
  for (let i = 0; i < 10; i++) w.tick();
  assert.ok(rifleRallied.suppressed < rifleSolo.suppressed - 20,
    `Rallied infantry recovers much faster (${rifleRallied.suppressed} vs ${rifleSolo.suppressed})`);
});

test('V48 战术微操：一键散兵 (scatterUnits) 身处 Boss 红圈内时自动径向逃至安全区外', () => {
  const w = createSkirmish(4802, 'plains', GAME_MODES.classic);
  const boss = w.addUnit('enemy', 'apoc', 52, 48);
  const u1 = w.addUnit('player', 'cheetah', 48.2, 48.1);
  const u2 = w.addUnit('player', 'cheetah', 47.7, 47.9);
  boss.telegraph = { kind: 'apocSalvo', x: 48, y: 48, r: 3.2, ttl: 40, max: 54, dmg: 100, dtype: 'shell' };

  const ok = scatterUnits(w, 'player', [u1.id, u2.id]);
  assert.equal(ok, true);
  for (const u of [u1, u2]) {
    const destD = Math.hypot(u.order.x - 48, u.order.y - 48);
    assert.ok(destD >= boss.telegraph.r + 1.0, `Scatter destination (${destD.toFixed(2)}) clears Boss telegraph radius (${boss.telegraph.r})`);
  }
  assert.ok(w.fx.some(f => f.type === 'dodgeFx'), 'emits dodgeFx floating callout');
});

test('V48 听觉闭环：Boss 二阶段切入决战原声 + 蓄力/打断/爆裂/路线/伤撤音效 + 0.25x 子弹时间滤镜', () => {
  const s = new Sound();
  const ctx = makeMockAudioContext();
  s.unlock(ctx);
  assert.equal(s.musicTheme, 'allied');

  // 1) Boss Phase 2 switches soundtrack to 'boss'
  s.play({ type: 'bossPhase', x: 48, y: 48 }, { x: 48, y: 48, yaw: 0 });
  assert.equal(s.musicTheme, 'boss', 'bossPhase switches musicTheme to boss');

  const before = ctx.getCounts();
  for (const ev of [
    { type: 'bossTelegraph', x: 48, y: 48 },
    { type: 'bossInterrupt', x: 48, y: 48 },
    { type: 'shatterCrit', x: 48, y: 48 },
    { type: 'doctrineShift', doctrine: 'guardian' },
    { type: 'doctrineShift', doctrine: 'iron' },
    { type: 'retreatRepair', x: 48, y: 48 },
    { type: 'suppressed', x: 48, y: 48 },
  ]) {
    ctx.currentTime += 1.0;
    s.play(ev, { x: 48, y: 48, yaw: 0 });
  }
  const after = ctx.getCounts();
  assert.ok(after.oscCount > before.oscCount + 8, 'V48 audio events generate rich oscillator stingers');
  assert.ok(after.noiseCount > before.noiseCount + 2, 'V48 audio events generate noise transients');

  // 2) Tactical 0.25x slow-mo drops music lowpass & scales BPM
  s.setTacticalSlow(true);
  assert.equal(s.tacticalSlow, true);
  assert.ok(s.musicFilter.frequency.value < 1200, 'Slow-mo dips music lowpass filter for underwater focus');
  s.update(0.1);
  const slowBpm = s.bpm;

  s.setTacticalSlow(false);
  assert.equal(s.tacticalSlow, false);
  assert.ok(s.musicFilter.frequency.value > 15000, 'Exiting slow-mo restores crisp full-range music');
  s.update(0.1);
  assert.ok(s.bpm > slowBpm, 'Exiting slow-mo restores full BPM');
});

test('V48 故事闭环：第 III/IV/V 幕全部接入仁帅/铁腕路线抉择 + 大厅档案摘要 & 重置 + 飘字 EN 零中文', () => {
  // 1) 验证第 III/IV/V 幕高潮均有仁帅/铁腕路线抉择，且第 III 幕敌旗舰标记 isBoss
  for (const missionId of ['orbital_endgame', 'urban_purge', 'arctic_citadel']) {
    const m = createMatch({ mode: GAME_MODES.campaign, map: CAMPAIGN_MISSIONS[missionId].map, mission: missionId, seed: 4810 });
    const w = m.world;
    if (missionId === 'orbital_endgame') {
      const bosses = w.unitsOf('enemy').filter(u => u.isBoss);
      assert.ok(bosses.length >= 2, 'Act III flags enemy carrier & kirovs as Bosses');
    }
    for (let i = 0; i < 36 * TICK_RATE && !w.rewards?.pendingChoice; i++) m.tick();
    const opts = w.rewards?.pendingChoice?.options || [];
    assert.ok(opts.some(o => o.doctrine === 'guardian'), `${missionId} offers Guardian doctrine choice`);
    assert.ok(opts.some(o => o.doctrine === 'iron'), `${missionId} offers Iron doctrine choice`);
  }

  // 2) 大厅战役档案摘要（双语零泄漏）与存储重置
  const store = new Map();
  const mockStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k),
  };
  const prof = createEmptyCampaignProfile();
  recordDoctrineChoice(prof, 'bridge_hold', { id: 'guardian_shield', doctrine: 'guardian', name: '仁帅' });
  prof.completedMissions.push('first_contact', 'bridge_hold');
  prof.veterans.push({ callsignZh: '陆沉舟中尉', callsignEn: 'Lt. Lu Chenzhou', type: 'prism', portrait: 'armor', level: 2, kills: 9, missionsServed: 2 });
  saveCampaignProfile(prof, mockStorage);
  assert.equal(loadCampaignProfile(mockStorage).veterans.length, 1);

  const sumEn = summarizeCampaignDossier(loadCampaignProfile(mockStorage), true);
  assert.equal(sumEn.doctrine, 'guardian');
  assert.equal(sumEn.completedCount, 2);
  assert.equal(sumEn.veterans[0].callsign, 'Lt. Lu Chenzhou');
  assert.ok(!CJK_RE.test(`${sumEn.badge} ${sumEn.perk} ${sumEn.veterans[0].callsign}`), 'EN campaign dossier summary has zero CJK');

  const cleared = resetCampaignProfile(mockStorage);
  assert.equal(cleared.veterans.length, 0);
  assert.equal(loadCampaignProfile(mockStorage).completedMissions.length, 0);

  // 3) 全部 6 种 V48 3D 飘字双语零中文泄漏
  for (const kind of ['shatterCrit', 'bossInterrupt', 'bossPhase', 'suppressed', 'retreat', 'dodge']) {
    const enFmt = formatFloatingCallout(kind, { count: 2 }, 'en');
    const zhFmt = formatFloatingCallout(kind, { count: 2 }, 'zh');
    assert.ok(enFmt.text.length > 0 && !CJK_RE.test(enFmt.text), `EN floating callout ${kind} has zero CJK: ${enFmt.text}`);
    assert.ok(zhFmt.text.length > 0, `ZH floating callout ${kind} renders: ${zhFmt.text}`);
  }
});
