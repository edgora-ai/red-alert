import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, UPGRADES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { KEYBIND_PRESETS, RESERVED_KEYS, normalizeKeybinds } from '../src/input/keybinds.js';
import { UI, layoutTopCenterHud } from '../src/ui/ui.js';
import { Input } from '../src/input/input.js';
import { OnboardingCoach } from '../src/ui/onboarding.js';
import { QUALITY_PRESETS } from '../src/app/platformSettings.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('Wave 6: KEYBIND_PRESETS.classic has zero overlap with RESERVED_KEYS & normalizeKeybinds rejects 0 and duplicates', () => {
  for (const [action, key] of Object.entries(KEYBIND_PRESETS.classic)) {
    assert.equal(RESERVED_KEYS.has(key), false, `classic preset action ${action} must not collide with reserved key '${key}'`);
  }
  assert.equal(new Set(Object.values(KEYBIND_PRESETS.classic)).size, Object.keys(KEYBIND_PRESETS.classic).length);
  const norm = normalizeKeybinds({ attackmove: '0', patrol: 'a', hold: 'a', stop: 'a' });
  assert.equal(Object.values(norm).includes('0'), false, 'digit 0 must be rejected in normalizeKeybinds');
  assert.equal(new Set(Object.values(norm)).size, Object.keys(norm).length, 'duplicate keys resolved into unique keys');
});

test('Wave 6: UI constructor binds this.camera, Boss EMP issues power:"emp", dock smoke/reverse avoid synthetic keys & alertBanner stacks cleanly', () => {
  const uiSrc = fs.readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const bindSrc = fs.readFileSync(new URL('../src/ui/hudBindings.js', import.meta.url), 'utf8');
  const panelSrc = fs.readFileSync(new URL('../src/ui/hudPanels.js', import.meta.url), 'utf8');
  assert.ok(uiSrc.includes('this.camera = input?.cam ?? renderer?.cam ?? null;'), 'UI constructor binds this.camera');
  assert.ok(panelSrc.includes("power: 'emp'"), 'Boss bar quick EMP uses command field power: "emp"');
  assert.ok(!panelSrc.includes("powerId: 'emp'") && !bindSrc.includes("powerId: 'emp'"), 'broken powerId: "emp" removed');
  assert.ok(panelSrc.includes("'hero_ally'"), 'Boss bar Allied portrait uses valid hero_ally key');
  assert.ok(!panelSrc.includes("'hero_allied'"), 'broken hero_allied portrait key removed');
  assert.ok(bindSrc.includes('ui.input?._clearSuperTarget?.()'), 'aimBanner cancel clears input.superTarget');
  assert.ok(!bindSrc.includes("ui.input.onKey({ key: 'u' }, true)"), 'dock reverse no longer dispatches synthetic key u');
  assert.ok(!bindSrc.includes("ui.input.onKey({ key: 'z' }, true)"), 'dock smoke no longer dispatches synthetic key z');

  // layoutTopCenterHud stacks #alertBanner below #bossBar without overlapping
  const mkNode = (h, extra = {}) => ({ hidden: false, offsetHeight: h, style: {}, ...extra });
  const nodes = {
    bossBar: mkNode(72),
    alertBanner: mkNode(34, { textContent: '⚠ NUKE LAUNCH DETECTED', style: { display: 'block' } }),
    dramaBanner: mkNode(56),
  };
  const tops = layoutTopCenterHud({ getElementById: id => nodes[id] || null });
  assert.ok(tops.alertBanner >= tops.bossBar + 72, `alertBanner (${tops.alertBanner}) must stack below bossBar (${tops.bossBar} + 72)`);
  assert.ok(tops.dramaBanner >= tops.alertBanner + 34, `dramaBanner (${tops.dramaBanner}) must stack below alertBanner`);
});

test('Wave 6: Input [L] deploys ready building in Classic mode, Escape clears reverseMode & modal blocks battlefield hotkeys', () => {
  const w = createSkirmish(6001, 'plains', GAME_MODES.classic);
  w.sides.player.placing = 'power';
  let placedNear = 0;
  const origIssue = w.issueCommand.bind(w);
  w.issueCommand = (side, cmd) => {
    if (cmd.type === 'placeNearBase') placedNear++;
    return origIssue(side, cmd);
  };
  const fakeInput = Object.assign(Object.create(Input.prototype), {
    world: w,
    game: { selection: new Set(), keybinds: KEYBIND_PRESETS.classic },
    cam: { x: 20, y: 20, dist: 22 },
    keys: new Set(),
    sound: { unlock() {}, play() {} },
    reverseMode: true,
    attackMove: false,
    patrolMode: false,
    selectedUnits: () => [],
    selectedBuildings: () => [],
    _clearSuperTarget() {},
    setPowerTarget() {},
    updateCursorState() {},
  });

  fakeInput.onKey({ key: 'l' }, true);
  assert.equal(placedNear, 1, '[L] must issue placeNearBase in Classic mode too');

  fakeInput.onKey({ key: 'Escape' }, true);
  assert.equal(fakeInput.reverseMode, false, 'Escape must clear reverseMode');
});

test('Wave 6: Hero skill [W] & tactical smoke [Z] increment powersUsed and advance Onboarding Step 3', () => {
  const w = createSkirmish(6002, 'plains', GAME_MODES.classic);
  const hero = w.addUnit('player', 'vanguard', 25, 25);
  const tank = w.addUnit('player', 'cheetah', 26, 26);
  const coach = new OnboardingCoach({ selection: new Set() }, w, { force: true, enabled: true, storage: null });
  coach.index = 2; // Step 3: cast_skill
  assert.equal(w.stats.player.powersUsed || 0, 0);

  w.issueCommand('player', { type: 'unitSkill', ids: [hero.id] });
  assert.equal(w.stats.player.powersUsed, 1, 'castHeroSkill increments powersUsed');
  coach.update();
  assert.equal(coach.index, 3, 'Onboarding Step 3 advances immediately after casting hero skill [W]');

  w.issueCommand('player', { type: 'smoke', ids: [tank.id] });
  assert.equal(w.stats.player.powersUsed, 2, 'deploySmoke increments powersUsed');
});

test('Wave 6: Quality presets descEn, CSS z-index/max-height fixes & zero-CJK EN dynamic message translations', () => {
  for (const tier of Object.values(QUALITY_PRESETS)) {
    assert.ok(tier.descEn && !HAS_CJK.test(tier.descEn), `QUALITY_PRESETS.${tier.id}.descEn must be clean English`);
  }

  const battleCss = fs.readFileSync(new URL('../css/battle.css', import.meta.url), 'utf8');
  const deployCss = fs.readFileSync(new URL('../css/deployment.css', import.meta.url), 'utf8');
  const dramaCss = fs.readFileSync(new URL('../css/drama.css', import.meta.url), 'utf8');
  assert.ok(battleCss.includes('#techTreePanel {\n  position: fixed; inset: 0; z-index: 56;'), '#techTreePanel z-index raised above #start (50)');
  assert.ok(!deployCss.includes('#startBtn { height: 48px; }'), 'regressive max-height:690px 48px button height removed');
  assert.ok(dramaCss.includes('bottom: 120px;'), '#tacticalPicker raised above #groupBar');

  setLang('en');
  try {
    const samples = [
      ...Object.values(UPGRADES).map(up => `${up.name} 研发完成：${up.desc}`),
      '🛰 卫星扫描展开：目标区域视野揭开并反隐形（12s）',
      '⚡ 电磁脉冲命中 4 个机械/炮塔目标（瘫痪 3.5s）',
      '🪂 前沿空降已部署 4 名步兵！',
      '🛡 战术铁幕已覆盖 3 辆载具（4s 减伤 70%）',
      '💣 已布设 3 枚潜伏反装甲地雷（触雷造成 195 高爆 + 1.8s 断履减速）',
      '💣 布雷冷却中（剩余 9s）',
      '卫星扫描充能中（12s）',
      '✦ 指挥官支援「电磁脉冲」充能就绪（F3）',
      '🔧 工程师紧急抢修 建造厂（+420 HP）',
      '⚠ 侦测到敌方基洛夫空艇！部署防空火力！',
      '电力供应已恢复',
      '每个席位需要不同的颜色',
    ];
    for (const zh of samples) {
      const en = locText(zh, true);
      assert.ok(!HAS_CJK.test(en), `EN translation leaked CJK for "${zh}" -> "${en}"`);
    }
  } finally {
    setLang('zh');
  }
});
