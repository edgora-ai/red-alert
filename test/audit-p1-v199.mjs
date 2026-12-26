import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, UNITS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/render/input.js';
import { computeCounterAdvisor } from '../src/render/tacticalUx.js';
import { collectProductionQueues, collectSuperTimers } from '../src/render/ui.js';
import { DEFAULT_KEYBINDS, KEYBIND_PRESETS, RESERVED_KEYS, isValidBindKey, normalizeKeybinds, rebindAction } from '../src/keybinds.js';
import { presetSeats } from '../src/sim/roster.js';

function makeStubInput(world) {
  const game = {
    selection: new Set(),
    keybinds: { ...DEFAULT_KEYBINDS },
    SPEEDS: [0.5, 1, 1.5, 2],
    speedIdx: 1,
    markers: [],
    toggleTechTree(val) { game._techToggleCalls.push(val); },
    _techToggleCalls: [],
  };
  const input = Object.create(Input.prototype);
  input.world = world;
  input.game = game;
  input.cam = { x: 48, y: 48, dist: 24, yaw: 0 };
  input.keys = new Set();
  input.groups = {};
  input.mouse = { x: 0, y: 0, inside: false };
  input.sound = { unlock() {}, play() {}, settings: { muted: false }, setSetting() {} };
  input.selboxEl = { style: {} };
  input.updateCursorState = () => {};
  return input;
}

test('V199-1: F6 在科技树打开时优先关闭而不误选战术抉择、观战允许 F6、瞄准态互斥清空、Ctrl/Alt 组合键与 Alt+E 防误触发', () => {
  const w = createSkirmish(19901, 'plains', GAME_MODES.classic);
  const input = makeStubInput(w);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const tank = w.addUnit('player', 'cheetah', yard.x + 4, yard.y);
  const rifle = w.addUnit('player', 'rifle', yard.x + 5, yard.y);

  // 1) 瞄准态互斥清空 + 步兵不允许进 reverseMode + Ctrl+S 不触发停止
  input.game.selection = new Set([tank.id]);
  input.onKey({ key: 'u', preventDefault() {} }, true);
  assert.equal(input.reverseMode, true);
  input.onKey({ key: 'a', preventDefault() {} }, true);
  assert.equal(input.attackMove, true);
  assert.equal(input.reverseMode, false, '进入 Attack-Move 必须清除前一个 reverseMode');
  input.onKey({ key: 'g', code: 'KeyG', altKey: true, preventDefault() {} }, true);
  assert.equal(input.forceFireMode, true);
  assert.equal(input.attackMove, false, 'Alt+G 强制炮击必须清除 attackMove');

  // Ctrl+A / Ctrl+S 不触发游戏命令
  input.clearAimModes();
  input.onKey({ key: 'a', ctrlKey: true, preventDefault() {} }, true);
  assert.equal(input.attackMove, false, 'Ctrl+A 不得误触 Attack-Move');

  // Alt+E 绝不往 this.keys 注入 'e' 导致镜头旋转
  input.onKey({ key: 'e', code: 'KeyE', altKey: true, preventDefault() {} }, true);
  assert.equal(input.keys.has('e'), false, 'Alt+E 严禁将 e 写入相机旋转按键集');

  // 纯步兵按 U 不得激活 reverseMode
  input.game.selection = new Set([rifle.id]);
  input.onKey({ key: 'u', preventDefault() {} }, true);
  assert.equal(input.reverseMode, false, '纯步兵选中时按 U 不得激活装甲倒车模式');

  // 2) 科技树打开期间按 F6 优先关闭，绝不静默提交 pendingChoice[1]
  let pickedChoice = null;
  const origIssue = w.issueCommand.bind(w);
  w.issueCommand = (side, cmd) => {
    if (cmd.type === 'pickChoice') { pickedChoice = cmd.id; return true; }
    return origIssue(side, cmd);
  };
  w.rewards.pendingChoice = {
    title: 'Test',
    options: [{ id: 'opt1' }, { id: 'opt2' }, { id: 'opt3' }],
  };
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === 'techTreePanel') return { classList: { contains: () => false } };
      return null;
    },
  };
  try {
    input.onKey({ key: 'F6', preventDefault() {} }, true);
    assert.equal(pickedChoice, null, '科技树打开时按 F6 绝不可静默提交战术抉择 #2');
    assert.equal(input.game._techToggleCalls.at(-1), false, '科技树打开时按 F6 应关闭科技树');
  } finally {
    globalThis.document = prevDoc;
  }

  // 3) 观战/回放模式放行 F6 打开科技树
  w.spectating = true;
  w.rewards.pendingChoice = null;
  globalThis.document = { getElementById: () => ({ classList: { contains: () => true, add() {} } }) };
  try {
    const before = input.game._techToggleCalls.length;
    input.onKey({ key: 'F6', preventDefault() {} }, true);
    assert.equal(input.game._techToggleCalls.length, before + 1, '观战模式按 F6 应可正常开关科技树');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('V199-2: Shift+Tab 从完整混编反向回绕末位子群且非 Tab 切选清空 _tabPool', () => {
  const w = createSkirmish(19902, 'plains', GAME_MODES.classic);
  const input = makeStubInput(w);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const tank = w.addUnit('player', 'cheetah', yard.x + 4, yard.y);
  const rifle = w.addUnit('player', 'rifle', yard.x + 5, yard.y);
  input.game.selection = new Set([tank.id, rifle.id]);

  // 从完整混编按 Shift+Tab（dir = -1）→ 应选到末位优先级子群（步兵 rifle）
  assert.equal(input.cycleSubgroup(-1), true);
  assert.deepEqual([...input.game.selection], [rifle.id], 'Shift+Tab 从满编应回绕至末位子群 rifle');
  // 再按 Shift+Tab → 切到前一位子群 cheetah
  assert.equal(input.cycleSubgroup(-1), true);
  assert.deepEqual([...input.game.selection], [tank.id], '再按 Shift+Tab 切至 cheetah');
  // 再按 Shift+Tab → 回到完整混编
  assert.equal(input.cycleSubgroup(-1), true);
  assert.equal(input.game.selection.size, 2, '步过首子群后还原完整混编');

  // 非 Tab 主动选兵（例如 selectArmyUnits / selectControlGroup）必须清空 _tabPool
  input.cycleSubgroup(1);
  assert.ok(Array.isArray(input._tabPool));
  input.groups['1'] = [tank.id];
  input.selectControlGroup('1');
  assert.equal(input._tabPool, null, '切选编队必须清空残留 _tabPool');
  assert.equal(input._tabTypeIdx, -1);
});

test('V199-3: 红军 T2 顾问无核电不推荐锁定天启（自动回退恐怖蜘蛛）且无建造厂不推荐低电造电厂', () => {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[1].faction = 'player';
  const w = createSkirmish(19903, 'plains', GAME_MODES.classic, seats);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  w.addBuilding('player', 'factory', yard.tx + 7, yard.ty);
  w.addBuilding('player', 'radar', yard.tx + 4, yard.ty + 3);
  w.addBuilding('player', 'power', yard.tx - 3, yard.ty);
  w.addBuilding('player', 'power', yard.tx - 3, yard.ty - 3);
  w.tick();
  w.credits.player = 4000;
  // 在己方视野内放 2 台敌方重坦，但我方红军只有 T2（无 npower）
  w.addUnit('enemy', 'titan', yard.x + 2, yard.y - 2);
  w.addUnit('enemy', 'titan', yard.x + 3, yard.y - 2);
  w.updateFog();

  const adv = computeCounterAdvisor(w, 'player', { en: true });
  assert.ok(adv && adv.id === 'heavyThreat', `应命中重甲威胁建议: ${JSON.stringify(adv)}`);
  assert.notEqual(adv.action.item, 'apoc', '红军 T2 无核电严禁推荐锁定的天启坦克');
  assert.equal(adv.action.item, 'terror_drone', '红军 T2 应自动推荐已解锁的恐怖自爆蜘蛛反甲');
  assert.equal(w.canProduce('player', adv.action.item).ok, true, '顾问推荐项必须真正可生产');

  // 拆除建造厂 + 制造低电 → lowPower 不得推荐无法建造的 +Power
  yard.dead = true;
  w.entities.delete(yard.id);
  w.power.player = { supply: 20, demand: 120, low: true };
  const advNoYard = computeCounterAdvisor(w, 'player', { en: true });
  assert.notEqual(advNoYard?.id, 'lowPower', '无建造厂且无待放电力建筑时不得推荐不可点击的 +Power');
});

test('V199-4: RESERVED_KEYS 严禁改绑覆盖，且经典预设动态同步 #prodStrip / #swTimers 键标', () => {
  for (const rk of RESERVED_KEYS) {
    assert.equal(isValidBindKey(rk), false, `保留键 ${rk} 必须被 isValidBindKey 拦截`);
  }
  const normalized = normalizeKeybinds({ attackmove: 'q', patrol: 'z', hold: 'u', stop: 'm' });
  for (const k of Object.values(normalized)) {
    assert.equal(RESERVED_KEYS.has(k), false, `normalizeKeybinds 输出不得包含保留键 ${k}`);
  }
  const unchanged = rebindAction(DEFAULT_KEYBINDS, 'attackmove', 'o');
  assert.equal(unchanged.attackmove, DEFAULT_KEYBINDS.attackmove, '尝试改绑保留键 O 应保持原键不变');

  const w = createSkirmish(19904, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  yard.queue = ['power'];
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;

  const qClassic = collectProductionQueues(w, true, KEYBIND_PRESETS.classic);
  assert.equal(qClassic[0]?.badge, 'R', '经典预设 tabBuildings=R 应实时同步至 prodStrip 徽标');
  const customSw = { ...DEFAULT_KEYBINDS, superweapon: 'j' }; // j 被保留会回退 v；用合法键 'f'
  const swBinds = rebindAction(DEFAULT_KEYBINDS, 'superweapon', 'f');
  const swTimers = collectSuperTimers(w, true, swBinds);
  assert.ok(swTimers[0]?.clock.includes('[F]'), `自定义超武键 F 应同步至倒计时条: ${swTimers[0]?.clock}`);
});
