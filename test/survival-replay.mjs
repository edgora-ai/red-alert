// PR #19 无尽生存肉鸽波次模式 + 确定性战局录像回放与分享码 综合验证测试

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE, UNITS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { SURVIVAL_PERKS, applySurvivalPerk } from '../src/sim/survival.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import {
  REPLAY_PREFIX,
  attachReplayRecorder,
  createReplayPlayer,
  decodeReplayCode,
  deleteReplayFromLibrary,
  encodeReplayCode,
  loadReplayLibrary,
  saveReplayToLibrary,
} from '../src/sim/replay.js';
import { visibleToPlayer } from '../src/sim/visibility.js';
import { computeMatchRank } from '../src/ui/scoreboard.js';
import { loadCareer, recordMatchResult } from '../src/app/progression.js';
import { dict, locModeName, locSurvivalPerk, locText, setLang } from '../src/i18n/i18n.js';

function makeMemStorage() {
  const store = new Map();
  return {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
}

function fingerprintWorld(w) {
  const ents = [...w.entities.values()]
    .sort((a, b) => a.id - b.id)
    .map(e => `${e.id}:${e.kind}:${e.side}:${e.type}:${e.x.toFixed(4)},${e.y.toFixed(4)}:${e.hp.toFixed(2)}`);
  return {
    tick: w.tickCount,
    pCred: Math.round(w.credits.player * 100),
    eCred: Math.round(w.credits.enemy * 100),
    kills: w.stats.player.kills,
    mined: Math.round(w.stats.player.mined),
    count: ents.length,
    ents,
    surv: w.survivalState ? {
      wave: w.survivalState.wave,
      cleared: w.survivalState.wavesCleared,
      score: w.survivalState.score,
      perks: [...w.survivalState.perks],
    } : null,
  };
}

test('无尽生存：开局清空敌方基地、不提前判胜、支援提前召波 +$250 与第 3 波 Boss 强袭', () => {
  const match = createMatch({ seed: 2333, map: 'standard', mode: GAME_MODES.survival, fund: 6000 });
  const w = match.world;

  assert.equal(match.commanders.length, 0, '无尽生存不启用敌方基地 AI，由波次导演接管');
  assert.equal(w.buildingsOf('enemy').length, 0, '无尽生存开局移除敌方基地建筑');
  assert.equal(w.unitsOf('enemy').length, 0, '准备期场上应无敌军');
  assert.ok(w.buildingsOf('player').some(b => b.type === 'yard'), '玩家基地正常存在');
  assert.equal(w.survivalState.phase, 'prep');
  assert.equal(w.winner, null, '零敌军时不可误判玩家胜利');

  // 推进几帧依然维持准备期且不判胜
  for (let i = 0; i < 30; i++) match.tick();
  assert.equal(w.winner, null);

  // 提前召唤第 1 波：立即获 +$250 军费并刷出敌军
  const credBefore = w.credits.player;
  const called = w.issueCommand('player', { type: 'nextWave' });
  assert.equal(called, true);
  assert.equal(w.credits.player, credBefore + 250, '提前召波奖励 +$250');
  assert.equal(w.survivalState.wave, 1);
  assert.equal(w.survivalState.phase, 'active');
  const wave1Enemies = w.unitsOf('enemy');
  assert.ok(wave1Enemies.length >= 4, `第 1 波应刷出敌军突击群，实际 ${wave1Enemies.length}`);

  // 歼灭第 1 波全部敌军 → 清波结算 + 触发 3 选 1 肉鸽强化
  for (const e of wave1Enemies) w.killEntity(e, w.unitsOf('player')[0]);
  match.tick();
  assert.equal(w.survivalState.wavesCleared, 1);
  assert.equal(w.survivalState.phase, 'prep');
  assert.ok(w.survivalState.score > 0);
  assert.ok(w.rewards.pendingChoice, '清波后应弹出肉鸽三选一强化卡');
  assert.equal(w.rewards.pendingChoice.options.length, 3);
  assert.ok(w.rewards.pendingChoice.options.every(o => o.id.startsWith('perk_')));

  // 选择第一张肉鸽卡
  const firstPerkId = w.rewards.pendingChoice.options[0].id;
  const picked = w.issueCommand('player', { type: 'pickChoice', id: firstPerkId });
  assert.equal(picked, true);
  assert.equal(w.rewards.pendingChoice, null);
  assert.equal(w.survivalState.perks[0], firstPerkId);

  // 连续推进至第 3 波 Boss 波
  assert.equal(w.issueCommand('player', { type: 'nextWave' }), true); // 第 2 波
  assert.equal(w.survivalState.wave, 2);
  for (const e of w.unitsOf('enemy')) w.killEntity(e);
  match.tick();
  assert.equal(w.survivalState.wavesCleared, 2);

  assert.equal(w.issueCommand('player', { type: 'nextWave' }), true); // 第 3 波 Boss
  assert.equal(w.survivalState.wave, 3);
  assert.equal(w.survivalState.isBoss, true, '第 3 波必须标记为 Boss 波');
  assert.ok(w.unitsOf('enemy').some(u => ['kirov', 'apoc', 'carrier'].includes(u.type)), 'Boss 波必须含史诗旗舰单位');
  assert.ok(w.events.some(ev => ev.type === 'weatherShift'), 'Boss 波触发天气演变事件');
});

test('无尽生存：全部 8 项肉鸽强化卡生效、败北结算、Top-5 榜单、评级与 survival_5 勋章', () => {
  const match = createMatch({ seed: 4040, map: 'standard', mode: GAME_MODES.survival, fund: 6000 });
  const w = match.world;
  const baseFire = w.upgrades.player.fire;
  const baseArmor = w.upgrades.player.armor;
  const baseSpeed = w.upgrades.player.speed;

  for (const perk of SURVIVAL_PERKS) {
    assert.equal(applySurvivalPerk(w, 'player', perk.id), true, `强化卡 ${perk.id} 应正常生效`);
  }
  assert.ok(w.upgrades.player.fire > baseFire, 'perk_fire 应提升全军火力');
  assert.ok(w.upgrades.player.armor < baseArmor, 'perk_armor 应降低承伤倍率（减伤 15%）');
  assert.ok(w.upgrades.player.speed > baseSpeed, 'perk_speed 应提升全军机动');
  assert.ok(w.upgrades.player.owned.has('super'), 'perk_super 应授权超级武器');
  assert.equal(w.survivalState.perks.length, SURVIVAL_PERKS.length);

  // 模拟守过 5 波后基地陷落
  w.survivalState.wave = 6;
  w.survivalState.wavesCleared = 5;
  w.survivalState.score = 18500;
  for (const b of w.buildingsOf('player')) w.killEntity(b);
  w.checkWinner();

  assert.equal(w.winner, 'enemy', '玩家所有建筑被毁后无尽生存结束');
  assert.ok(w.winReason.includes('5'), `结算原因应包含波数: ${w.winReason}`);

  const rank5 = computeMatchRank(w);
  assert.equal(rank5.grade, 'A', '守过 5 波应授予 A 级评级');
  w.survivalState.wavesCleared = 7;
  assert.equal(computeMatchRank(w).grade, 'S', '守过 7+ 波应授予 S 级评级');
  w.survivalState.wavesCleared = 5;

  const mem = makeMemStorage();
  const { career, newlyUnlocked } = recordMatchResult(w, rank5, mem);
  assert.equal(career.bestSurvivalWave, 5);
  assert.equal(career.survivalBoard.length, 1);
  assert.equal(career.survivalBoard[0].wave, 5);
  assert.ok(career.medals.includes('survival_5'), '守过 5 波必须解锁铁壁守望者勋章');
  assert.ok(newlyUnlocked.some(m => m.id === 'survival_5'));
  assert.equal(loadCareer(mem).bestSurvivalWave, 5);
});

test('无尽生存：即时快照保存/读档完整恢复波次导演与肉鸽词条状态', () => {
  const match = createMatch({ seed: 7777, map: 'standard', mode: GAME_MODES.survival, fund: 6000 });
  const w = match.world;
  w.issueCommand('player', { type: 'nextWave' });
  for (const e of w.unitsOf('enemy')) w.killEntity(e);
  match.tick();
  const perkId = w.rewards.pendingChoice.options[0].id;
  w.issueCommand('player', { type: 'pickChoice', id: perkId });
  w.issueCommand('player', { type: 'nextWave' });
  for (let i = 0; i < 40; i++) match.tick();

  const snap = serializeMatch(match, { x: 20, y: 76, dist: 21, yaw: 0.45 }, { modeKey: 'survival' });
  const restored = deserializeMatch(snap);
  const rw = restored.match.world;

  assert.equal(rw.survivalState.wave, w.survivalState.wave);
  assert.equal(rw.survivalState.wavesCleared, w.survivalState.wavesCleared);
  assert.deepEqual(rw.survivalState.perks, w.survivalState.perks);
  assert.ok(restored.match.survival, '读档后必须重建 SurvivalDirector');
  // 继续推进并可清完第 2 波进入第 3 波
  for (const e of rw.unitsOf('enemy')) rw.killEntity(e);
  restored.match.tick();
  assert.equal(rw.survivalState.wavesCleared, 2);
});

test('确定性录像回放：经典遭遇战（含移动/生产/攻移/固守）比特级复现 + FW1 分享码 + 前后拖动时间轴', () => {
  const match = createMatch({ seed: 2333, map: 'standard', mode: GAME_MODES.classic, fund: 5000 });
  const w = match.world;
  const recorder = attachReplayRecorder(match, { seed: 2333, map: 'standard', modeKey: 'classic', fund: 5000 });

  const playerUnits = w.unitsOf('player').filter(u => u.weapon).map(u => u.id);
  const yard = w.buildingsOf('player')[0];

  for (let t = 0; t < 360; t++) {
    if (t === 10) w.issueCommand('player', { type: 'produce', item: 'power' });
    if (t === 30) w.issueCommand('player', { type: 'move', ids: playerUnits, x: yard.x + 12, y: yard.y - 8 });
    if (t === 140) w.issueCommand('player', { type: 'attackmove', ids: playerUnits, x: yard.x + 24, y: yard.y - 18 });
    if (t === 220) w.issueCommand('player', { type: 'hold', ids: playerUnits });
    if (t === 280) w.issueCommand('player', { type: 'stop', ids: playerUnits });
    match.tick();
  }

  recorder.stop();
  const replay = recorder.finalize();
  assert.ok(replay.commands.length >= 5, `所有有效操作（含 void 返回命令）均应入录，实际 ${replay.commands.length}`);
  assert.equal(replay.endTick, 360);

  // FW1: 分享码编解码与非法码拒绝
  const code = encodeReplayCode(replay);
  assert.ok(code.startsWith(REPLAY_PREFIX), '分享码必须以 FW1: 开头');
  assert.ok(code.length < 8192, `分享码应保持紧凑 (<8KB)，实际 ${code.length} chars`);
  assert.equal(decodeReplayCode(''), null);
  assert.equal(decodeReplayCode('BAD:12345'), null);
  assert.equal(decodeReplayCode('FW1:%%%notbase64'), null);

  const decoded = decodeReplayCode(code);
  assert.ok(decoded);
  assert.equal(decoded.commands.length, replay.commands.length);

  // 逐帧回放并断言比特级完全一致
  const liveFp = fingerprintWorld(w);
  const player = createReplayPlayer(decoded);
  assert.equal(player.world.replaying, true);
  assert.equal(player.world.spectating, false, '回放不可改动 spectating，以免模拟分叉');
  assert.equal(visibleToPlayer(player.world, 70, 20), true, '回放渲染层开放全局视野');

  let steps = 0;
  while (player.step()) steps++;
  assert.equal(steps, 360);
  assert.deepEqual(fingerprintWorld(player.world), liveFp, '回放结束状态必须与实局 100% 比特一致');

  // 时间轴回退再快进，依然比特级一致
  player.seekToTick(120);
  assert.equal(player.world.tickCount, 120);
  player.seekToTick(360);
  assert.deepEqual(fingerprintWorld(player.world), liveFp, '回退再快进后仍必须 100% 比特一致');
});

test('确定性录像回放：无尽生存含提前召波与肉鸽三选一指令 + 本地 5 条录像库管理', () => {
  const match = createMatch({ seed: 5151, map: 'standard', mode: GAME_MODES.survival, fund: 6000 });
  const w = match.world;
  const recorder = attachReplayRecorder(match, { seed: 5151, map: 'standard', modeKey: 'survival', fund: 6000 });

  for (let t = 0; t < 260; t++) {
    if (t === 15) w.issueCommand('player', { type: 'nextWave' });
    if (t === 40) w.issueCommand('player', { type: 'produce', item: 'turret' });
    match.tick();
  }
  recorder.stop();
  const replay = recorder.finalize();
  const liveFp = fingerprintWorld(w);

  const player = createReplayPlayer(decodeReplayCode(encodeReplayCode(replay)));
  player.seekToTick(260);
  assert.deepEqual(fingerprintWorld(player.world), liveFp, '无尽生存录像回放必须比特一致');

  // 录像库 5 条上限与删除
  const mem = makeMemStorage();
  for (let i = 1; i <= 7; i++) {
    saveReplayToLibrary({ ...replay, id: `rp_${i}` }, mem);
  }
  const stored = loadReplayLibrary(mem);
  assert.equal(stored.length, 5, '本地录像库最多保留最近 5 局');
  assert.equal(stored[0].id, 'rp_7');
  deleteReplayFromLibrary('rp_7', mem);
  assert.equal(loadReplayLibrary(mem).length, 4);
  assert.equal(loadReplayLibrary(mem)[0].id, 'rp_6');
});

test('英文本地化：无尽生存模式、全部 8 项肉鸽强化卡与生存播报零中文泄漏', () => {
  const cjk = /[\u4e00-\u9fff]/;
  setLang('en');
  try {
    assert.ok(!cjk.test(locModeName('survival', GAME_MODES.survival.name)));
    assert.ok(!cjk.test(dict().modeDescs.survival));
    assert.ok(!cjk.test(dict().medals.survival_5[0]));
    assert.ok(!cjk.test(dict().medals.survival_5[1]));
    for (const p of SURVIVAL_PERKS) {
      const lp = locSurvivalPerk(p);
      assert.ok(lp.name && !cjk.test(lp.name), `EN perk name 含中文: ${lp.name}`);
      assert.ok(lp.tag && !cjk.test(lp.tag), `EN perk tag 含中文: ${lp.tag}`);
      assert.ok(lp.desc && !cjk.test(lp.desc), `EN perk desc 含中文: ${lp.desc}`);
    }
    const samples = [
      '第 3 波敌军进攻！',
      '⚠ 第 3 波 · BOSS 终极重装压境！',
      '✦ 第 2 波击退 · 赏金 +$590',
      '✦ 第 3 波清场 · 肉鸽强化三选一',
      '防线失守 · 成功守过 5 波',
      '防线失守 · 止步第 1 波',
      '8 个作战单位从 2 路逼近防线',
      '8 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！',
    ];
    for (const s of samples) {
      const out = locText(s);
      assert.ok(!cjk.test(out), `EN 模板未翻译干净: ${s} -> ${out}`);
    }
  } finally {
    setLang('zh');
  }
});
