// V60 第 3 轮回归单测：城市堡垒驻军真实射程环、混合编队智能劫车分流、移动劫车持续追击与全套 V52 骚套路零中文 EN
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, WEAPONS, TERRAIN_RULES } from '../src/config.js';
import { enterGarrison } from '../src/sim/garrison.js';
import { computeSelectedRangeSpec } from '../src/render/renderer.js';
import { Input } from '../src/input/input.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';

test('V60-1 城市战术堡垒驻军快照正确计算真实射程环（狙击手进驻应显 10.5+2.2=12.7 而非假 6.7）', () => {
  const w = createSkirmish(6001, 'urban', GAME_MODES.classic);
  const bunker = [...w.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ');
  assert.ok(bunker, '废墟都市应生成城市战术堡垒');

  const sniper = w.addUnit('player', 'sniper', bunker.x + 1.4, bunker.y);
  const ok = enterGarrison(w, sniper, bunker);
  assert.equal(ok, true);
  assert.equal(bunker.garrison.length, 1);

  const spec = computeSelectedRangeSpec(w, bunker);
  assert.ok(spec, '已驻防堡垒应返回射程环规格');
  const expected = WEAPONS.sniperW.range + TERRAIN_RULES.garrison.rangeBonus;
  assert.ok(Math.abs(spec.range - expected) < 0.05, `狙击堡垒真实射程应为 ${expected}，实得 ${spec.range}`);
});

test('V60-2 混合编队（主战坦克+工程师）右键敌方瘫痪重甲时：工程师分流劫车，坦克待命防误炸猎物；满血重甲则坦克先削血', () => {
  const w = createSkirmish(6002, 'plains', GAME_MODES.classic);
  const tank = w.addUnit('player', 'cheetah', 24, 24);
  const eng = w.addUnit('player', 'engineer', 24.5, 24.5);
  const foe = w.addUnit('enemy', 'apoc', 28, 24);
  foe.stun = 90;
  w.updateFog();

  const game = { selection: new Set([tank.id, eng.id]), markers: [], blinkPointer: { x: 0, y: 0, inside: false } };
  const fakeCv = {
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
  };
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  globalThis.document = { getElementById: () => null };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const inp = new Input(game, fakeCv, w, { x: 26, y: 24, dist: 20, yaw: 0 }, { play() {} }, null);
    inp.pickAt = () => foe;

    // 场景 A：目标已被 EMP 瘫痪（canHijackTarget === true）→ 工程师劫车，坦克移动护航不误炸
    inp.rightCommand(foe.x, foe.y, false);
    assert.equal(eng.order?.type, 'hijack');
    assert.equal(eng.order?.targetId, foe.id);
    assert.equal(tank.order?.type, 'move', '目标已可劫持时护航坦克应待命护航而非炸毁猎物');

    // 场景 B：目标满血未瘫痪 → 工程师贴近劫车，坦克开火削血至 35% 以下
    foe.stun = 0;
    foe.hp = foe.maxHp;
    inp.rightCommand(foe.x, foe.y, false);
    assert.equal(eng.order?.type, 'hijack');
    assert.equal(tank.order?.type, 'attack', '目标满血未瘫痪时护航坦克应配合削血');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});

test('V60-3 工程师移动追击劫车动态重寻路 + 拥挤步兵 1.65 格平滑进驻堡垒', () => {
  const w = createSkirmish(6003, 'urban', GAME_MODES.classic);
  const bunker = [...w.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ');
  assert.ok(bunker);
  const inf = w.addUnit('player', 'rifle', bunker.tx + bunker.w + 1.4, bunker.ty + 0.5);
  assert.equal(w.issueCommand('player', { type: 'garrison', ids: [inf.id], targetId: bunker.id }), true);
  w.tick();
  assert.equal(bunker.garrison?.length, 1, '1.65 格内步兵应立即平滑进驻堡垒');

  // 移动中的敌方采矿车：工程师持续追击劫车
  const eng = w.addUnit('player', 'engineer', 20, 20);
  const harv = w.addUnit('enemy', 'harvester', 26, 20);
  assert.equal(w.issueCommand('player', { type: 'hijack', ids: [eng.id], targetId: harv.id }), true);
  for (let i = 0; i < 16; i++) {
    harv.x += 0.08; // 模拟矿车缓慢行驶
    w.tick();
  }
  assert.equal(eng.order?.type, 'hijack');
  assert.ok(eng.x > 20.5, '工程师应持续动态重寻路追击行驶中的敌方采矿车');
});

test('V60-4 V52 全部骚套路与城市驻防/两栖登陆提示词在 EN 模式下实现 100% 零中文泄漏', () => {
  const samples = [
    '⚡ 劫车成功 · 天启重坦!',
    '⚡ 破门劫车 · 策反「天启重坦」!',
    '经典红警骚操作达成！新接管重甲已就位，立刻掉转炮口反击！',
    '⚡ 工程师破门劫车！已策反接管敌方「天启重坦」并紧急修复至 48% 耐久！',
    '⚡ 载具装甲完好无法强行劫车：先用 EMP/磁暴瘫痪或打残至 35% 以下！',
    '💰 窃取敌库 +$1200!',
    '💰 渗透精炼厂成功！从敌方金库直接窃走 +$1200 军费！',
    '⚡ 敌营短路断电 8s!',
    '⚡ 破坏电网成功！敌方全基地强制短路断电 8 秒，防御炮塔全部停摆！',
    '★ 窃取老兵蓝图 ×3!',
    '★ 窃取敌军装甲精锐蓝图！接下来生产的 3 支单位直接天生 Lv1 老兵晋升！',
    '★ 偷星老兵出厂!',
    '⚙ 废料改装 Lv2 +$180',
    '🔧 废料回收 +$120',
    '⚡ 磁暴线圈超频充能!',
    '👑 斩首 Boss 赏金 +$750!（额外充能战术狂热）',
    '💰 猎杀敌方王牌 +$320!',
    '🏰 步兵已进驻「城市战术堡垒」（2/6）：射程 +2.2 · 减伤 35%（按 D 撤离）',
    '🚤 猎豹Ⅱ主战坦克已登艇（载员 2/6，靠岸按 D 卸载）',
    '🚤 两栖登陆完成：3 支突击部队已抢滩展开！',
  ];
  for (const s of samples) {
    const en = translateZhToEn(s);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `EN 翻译存在中文残留: "${s}" -> "${en}"`);
  }
});
