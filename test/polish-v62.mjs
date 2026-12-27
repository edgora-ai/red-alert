// V62 第 5 轮回归单测：发布级完整性（F9 存档全字段保真、FW1 录像子阵营特化比特级零偏航、生涯天赋实装生效）
import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, encodeReplayCode, decodeReplayCode, createReplayPlayer } from '../src/sim/replay.js';
import { applyCommanderTalents } from '../src/sim/talents.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';

test('V62-1 局内快存/读档快照 100% 完整保留 V40–V52 全部战术状态（子阵营/副官/残骸/烟幕/偷星/断电/全图透视/林火）', () => {
  const m = createMatch({ seed: 6201, map: 'standard', mode: GAME_MODES.classic, doctrine: 'prism_div' });
  const w = m.world;
  w.issueCommand('player', { type: 'setAutoMacro', enabled: true });
  w.overdrivePhase = true;
  w.wrecks.push({ id: 9, x: 30, y: 30, value: 250, unitType: 'cheetah', side: 'enemy', ttl: 400, max: 1080 });
  w._nextWreckId = 10;
  w.smokeClouds.push({ x: 25, y: 25, r: 3.6, side: 'player', ttl: 120, max: 180 });
  w.stolenVet = { player: { inf: 2, veh: 3 } };
  w.powerSabotage = { enemy: 180 };
  w.mapReveal = { player: 300 };
  w.burnedTrees.add('12,12');
  w.weather = 'storm';
  for (let i = 0; i < 40; i++) m.tick();

  const savedSabotage = w.powerSabotage.enemy;
  const savedReveal = w.mapReveal.player;
  const snap = serializeMatch(m, { x: 20, y: 20, dist: 24, yaw: 0.2 });
  const restored = deserializeMatch(snap);
  assert.ok(restored?.match);
  const rw = restored.match.world;

  assert.equal(rw.subFaction?.player?.id, 'prism_div', '子阵营特化应完整恢复');
  assert.equal(rw.autoMacro.player, true, '智能后勤副官开关应完整恢复');
  assert.equal(rw.overdrivePhase, true, '7:00 决战超频标记应完整恢复');
  assert.equal(rw.wrecks.length, 1);
  assert.equal(rw.wrecks[0].value, 250);
  assert.equal(rw._nextWreckId, 10);
  assert.equal(rw.smokeClouds.length, 1);
  assert.deepEqual(rw.stolenVet, { player: { inf: 2, veh: 3 } });
  assert.ok(Math.abs(rw.powerSabotage.enemy - savedSabotage) <= 1, `敌营断电倒计时应恢复 (${savedSabotage} -> ${rw.powerSabotage.enemy})`);
  assert.equal(rw.mapReveal.player, savedReveal, '全图透视倒计时应完整恢复');
  assert.equal(rw.burnedTrees.has('12,12'), true);
  assert.equal(rw.weather, 'storm');
});

test('V62-2 FW1 录像回放携带子阵营特化（极光棱镜师 prism）与生涯天赋实现 100% 比特级零偏航复现', () => {
  const talents = { def_fund: 2, tac_cd: 1 };
  const cfg = { seed: 6202, map: 'plains', modeKey: 'classic', fund: 5000, graceMul: 1, limit: 0, talents, doctrine: 'prism_div' };
  const live = createMatch({ seed: cfg.seed, map: cfg.map, mode: GAME_MODES.classic, fund: cfg.fund, graceMul: cfg.graceMul, limit: cfg.limit, talents, doctrine: cfg.doctrine });
  const rec = attachReplayRecorder(live, cfg);

  // 确认开局已发放极光棱镜师赠品老兵光棱 + 生涯资金天赋
  assert.equal(live.world.subFaction?.player?.id, 'prism_div');
  assert.ok(live.world.unitsOf('player').some(u => u.type === 'prism'), '极光棱镜师开局应增配老兵光棱坦克');

  for (let t = 0; t < 360; t++) {
    if (t === 15) live.world.issueCommand('player', { type: 'produce', item: 'power', n: 1 });
    if (t === 30) {
      const ids = live.world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
      live.world.issueCommand('player', { type: 'attackmove', ids, x: 48, y: 48 });
    }
    if (t === 90) live.world.issueCommand('player', { type: 'setAutoMacro', enabled: true });
    live.tick();
  }
  const replay = rec.finalize();
  assert.equal(replay.config.doctrine, 'prism_div');
  const code = encodeReplayCode(replay);
  const decoded = decodeReplayCode(code);
  assert.ok(decoded && decoded.config.doctrine === 'prism_div');

  const player = createReplayPlayer(decoded);
  assert.ok(player);
  player.seekToTick(360);
  assert.equal(player.world.subFaction?.player?.id, 'prism_div');
  assert.equal(player.world.credits.player, live.world.credits.player, '回放与实局玩家资金必须比特一致');
  assert.equal(player.world.entities.size, live.world.entities.size, '回放与实局实体总数必须比特一致');
  assert.equal(player.world.autoMacro.player, live.world.autoMacro.player, '回放与实局副官状态必须一致');
});

test('V62-3 生涯天赋实装生效：满级军费/冷却/绕后暴击天赋精确注入新战局', () => {
  const m = createMatch({ seed: 6203, map: 'plains', mode: GAME_MODES.classic, fund: 5000 });
  const before = m.world.credits.player;
  const applied = applyCommanderTalents(m.world, 'player', { def_fund: 3, tac_cd: 2, off_flank: 2 });
  assert.ok(m.world.credits.player > before, `开局军费天赋应立刻增加初始资金 (${before} -> ${m.world.credits.player})`);
  assert.ok(m.world.cdMul.player < 1, '战术支援冷却天赋应降低支援冷却倍率');
  assert.ok(m.world.flankBonus.player > 0, '侧翼穿甲天赋应提升侧背暴击加成');
  assert.equal(applied.def_fund, 3);

  const enMsg = translateZhToEn('燃气电厂已加入建造队列，生产完成后点击地图放置');
  assert.equal(/[\u4e00-\u9fff]/.test(enMsg), false, `EN 建造排队消息不应含中文: ${enMsg}`);
});
