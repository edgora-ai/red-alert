import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import {
  serializeMatch, deserializeMatch,
  saveSnapshotToStorage, loadSnapshotFromStorage, clearSavedSnapshot,
} from '../src/sim/snapshot.js';
import { OnboardingCoach, ONBOARD_STEPS, isOnboardingDone } from '../src/ui/onboarding.js';
import { loadUserSettings, saveUserSettings } from '../src/app/platformSettings.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

test('PR16 确定性局内快存/读档完整往返（实体/矿脉/科技/战役/连杀狂热/AI 节奏无损恢复）', () => {
  const store = memStorage();
  const match = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold', fund: 6500 });
  const w = match.world;
  for (let i = 0; i < 90; i++) match.tick();
  w.credits.player = 4321;
  w.upgrades.player.owned.add('ap');
  w.upgrades.player.fire = 1.2;
  w.rewards.surge = 65;
  w.rewards.streak.best = 4;
  w.stats.player.kills = 5;
  match.campaign.tick(); // 触发第 2 阶段 + 三选一

  const cam = { x: 34.5, y: 52.2, dist: 19, yaw: 0.35 };
  const saved = saveSnapshotToStorage(match, cam, store);
  assert.ok(saved && saved.meta.label.includes('晨雾桥头'));
  const raw = loadSnapshotFromStorage(store);
  assert.ok(raw);

  const restored = deserializeMatch(raw);
  assert.ok(restored && restored.match);
  const rw = restored.match.world;
  assert.equal(rw.tickCount, w.tickCount);
  assert.equal(rw.credits.player, 4321);
  assert.equal(rw.entities.size, w.entities.size);
  assert.ok(rw.upgrades.player.owned.has('ap'));
  assert.equal(rw.rewards.surge, 65);
  assert.equal(rw.rewards.streak.best, 4);
  assert.equal(rw.campaignState.stage, 2);
  assert.ok(rw.rewards.pendingChoice, '挂起中的战术三选一应随存档完整恢复');
  assert.deepEqual(restored.camera, cam);

  // 读档后继续推演 60 tick 不报错，建筑占位栅格保持有效
  for (let i = 0; i < 60; i++) restored.match.tick();
  assert.equal(rw.tickCount, w.tickCount + 60);
  for (const b of rw.buildingsOf('player')) {
    assert.equal(rw.buildingAt(b.tx, b.ty), b);
  }

  // 已结束的对局读档接口自动过滤（防止误续已通关残局）
  w.winner = 'player';
  saveSnapshotToStorage(match, cam, store);
  assert.equal(loadSnapshotFromStorage(store), null);
  clearSavedSnapshot(store);
});

test('PR16 新手 90 秒四步互动引导状态机自动推进并颁发特训奖金', () => {
  const store = memStorage();
  const match = createMatch({ seed: 2333, map: 'standard', mode: GAME_MODES.classic });
  const w = match.world;
  const game = { selection: new Set() };
  const coach = new OnboardingCoach(game, w, { enabled: true, storage: store });

  assert.equal(coach.active, true);
  assert.equal(coach.index, 0);
  assert.equal(ONBOARD_STEPS.length, 4);

  // Step 1: 框选并下达移动指令
  const tank = w.unitsOf('player').find(u => u.weapon);
  game.selection.add(tank.id);
  w.issueCommand('player', { type: 'move', ids: [tank.id], x: 30, y: 65 });
  coach.update();
  assert.equal(coach.index, 1, '选兵并移动后应自动进入第 2 步');

  // Step 2: 开始生产建造
  w.issueCommand('player', { type: 'produce', item: 'power' });
  coach.update();
  assert.equal(coach.index, 2, '建造/排产后应自动进入第 3 步');

  // Step 3: 释放一次指挥官支援技能
  w.powerCd.player.scan = 0;
  w.issueCommand('player', { type: 'power', power: 'scan', x: 50, y: 50 });
  coach.update();
  assert.equal(coach.index, 3, '释放支援技能后应自动进入第 4 步');

  // Step 4: 激活战术狂热（满格按 T 爆发）→ 特训完成，发放 +$300 奖金并持久化完成标记
  const credBefore = w.credits.player;
  w.rewards.surge = 100;
  w.issueCommand('player', { type: 'surge' });
  coach.update();
  assert.equal(coach.active, false);
  assert.ok(w.credits.player >= credBefore + 300, '特训完成应发放启动经费（含狂热补给）');
  assert.equal(isOnboardingDone(store), true);
});

test('PR16 商业 RTS 操作设置（边缘滚屏 / 镜头速度 / EVA 语音）持久化与越界钳制', () => {
  const store = memStorage();
  const def = loadUserSettings(store);
  assert.equal(def.edgeScroll, true);
  assert.equal(def.camSpeed, 1.0);
  assert.equal(def.voice, true);

  saveUserSettings({ edgeScroll: false, camSpeed: 1.45, voice: false }, store);
  const loaded = loadUserSettings(store);
  assert.equal(loaded.edgeScroll, false);
  assert.equal(loaded.camSpeed, 1.45);
  assert.equal(loaded.voice, false);

  saveUserSettings({ camSpeed: 99 }, store);
  assert.equal(loadUserSettings(store).camSpeed, 1.6, '镜头速度应安全钳制在上限 1.6');
});
