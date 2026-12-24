import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { GAME_MODES } from '../src/config.js';
import { collectAceSquad } from '../src/render/ui.js';
import { Minimap } from '../src/render/minimap.js';
import { helpManualHtml } from '../src/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

function makeMockCanvas(w = 192, h = 192) {
  const strokes = [];
  const fills = [];
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    clearRect() {},
    drawImage() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fillRect() { fills.push(this.fillStyle); },
    strokeRect() { strokes.push(this.strokeStyle); },
    fill() { fills.push(this.fillStyle); },
    stroke() { strokes.push(this.strokeStyle); },
    fillText() {},
    createLinearGradient() { return { addColorStop() {} }; },
  };
  return {
    width: w,
    height: h,
    strokes,
    fills,
    getContext: () => ctx,
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
  };
}

test('V49 左侧英雄与王牌连队快选栏 (collectAceSquad)：排序、危急状态、状态微标与 EN 零中文', () => {
  const w = createSkirmish(4901, 'plains', GAME_MODES.classic);
  const carry = w.addUnit('player', 'prism', 30, 48);
  carry.carriedVeteran = true;
  carry.missionsServed = 3;
  carry.kills = 12;
  carry.customPersona = { zh: '陆沉舟中尉', en: 'Lt. Lu Chenzhou', portrait: 'armor' };
  carry.level = 2;

  const hero = w.addUnit('player', 'vanguard', 32, 48);
  hero.hp = Math.round(hero.maxHp * 0.30);
  hero.shred = 2;

  const ace = w.addUnit('player', 'cheetah', 34, 48);
  ace.level = 2;
  ace.kills = 7;

  const rookie = w.addUnit('player', 'rifle', 35, 48);
  assert.ok(rookie.id > 0);

  const zhRows = collectAceSquad(w, 'player', false);
  assert.equal(zhRows.length, 3, 'Includes carried veteran, hero, and Lv3 ace (excludes rookie)');
  assert.equal(zhRows[0].id, carry.id, 'Carried veteran sorts first');
  assert.equal(zhRows[0].tag, '★T3');
  assert.equal(zhRows[1].id, hero.id, 'Faction hero sorts second');
  assert.equal(zhRows[1].critical, true, '30% HP hero flagged critical for one-click retreat');
  assert.equal(zhRows[1].shred, 2, 'Exposes armor shred stack pip');
  assert.equal(zhRows[2].id, ace.id, 'Lv3 ace sorts third');

  const enRows = collectAceSquad(w, 'player', true);
  for (const r of enRows) {
    assert.ok(!CJK_RE.test(`${r.name} ${r.unitLabel} ${r.tag}`), `EN ace squad row has zero CJK: ${r.name} ${r.unitLabel} ${r.tag}`);
  }
});

test('V49 战术雷达全维遥测 (Minimap)：Boss 蓄力红圈（严守迷雾）、二阶段猩红环与跨幕王牌金菱', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  globalThis.document = { createElement: () => makeMockCanvas(192, 192) };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const w = createSkirmish(4902, 'plains', GAME_MODES.classic);
    const cv = makeMockCanvas(192, 192);
    const mm = new Minimap(cv, w, { x: 48, y: 48 }, { selection: new Set() });

    const ace = w.addUnit('player', 'prism', 26, 52);
    ace.carriedVeteran = true;
    const boss = w.addUnit('enemy', 'apoc', 72, 24);
    boss.bossPhase = 2;
    boss.telegraph = { kind: 'apocSalvo', x: 70, y: 26, r: 3.2, ttl: 30, max: 54, dmg: 120, dtype: 'shell' };

    // 1) 迷雾遮蔽敌 Boss 时，绝不在雷达泄露 Boss 红圈或二阶段环！
    w.fog.fill(0);
    w.fog[w.idx(26, 52)] = 2;
    w.fogVersion++;
    mm.frame = 0;
    mm.update(null);
    assert.ok(!cv.strokes.includes('#ff4b3a'), 'Fog-hidden Boss telegraph never leaks onto radar');
    assert.ok(!cv.strokes.includes('#ff4438'), 'Fog-hidden Boss Phase-2 ring never leaks onto radar');
    assert.ok(cv.strokes.includes('#ffe470'), 'Visible carried ace draws golden radar diamond');

    // 2) 视野揭开后，立即绘制 Boss 二阶段猩红环与地面蓄力红圈预警！
    cv.strokes.length = 0;
    w.fog.fill(2);
    w.fogVersion++;
    mm.frame = 0;
    mm.update(null);
    assert.ok(cv.strokes.includes('#ff4438'), 'Visible Boss Phase-2 draws crimson overdrive ring');
    assert.ok(cv.strokes.includes('#ff4b3a'), 'Visible Boss telegraph draws crimson radar danger ring');
    mm.destroy();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});

test('V49 AI 指挥官战术升级：规避 Boss 红圈与空袭 + 残血高价值老兵自动倒车撤修（不撤 Boss）', () => {
  const w = createSkirmish(4903, 'plains', GAME_MODES.classic);
  const ai = new Commander(w, 'enemy', 'normal');
  const eYard = w.buildingsOf('enemy')[0];
  w.addBuilding('enemy', 'repair', Math.floor(eYard.x - 4), Math.floor(eYard.y));

  // 1) AI 部队身处敌方 Boss 蓄力红圈内 → dodgeSuper 自动撤出预警圈
  const playerBoss = w.addUnit('player', 'titan', 48, 48);
  playerBoss.telegraph = { kind: 'titanPulse', x: 52, y: 48, r: 3.2, ttl: 35, max: 54, dmg: 105, dtype: 'energy' };
  const aiTank = w.addUnit('enemy', 'tyrant', 52.3, 48.1);
  ai.dodgeSuper();
  assert.equal(aiTank.order?.type, 'move', 'AI dodges hostile Boss telegraph ring');
  assert.ok(Math.hypot(aiTank.order.x - 52, aiTank.order.y - 48) > 3.5, 'AI dodge target clears telegraph blast zone');

  // 2) AI 残血高价值老兵载具（非 Boss）挨打时自动倒车撤回修理厂；但 Boss 坚守前线不逃跑！
  const aiBoss = w.addUnit('enemy', 'apoc', 46, 52);
  aiBoss.isBoss = true;
  aiBoss.hp = Math.round(aiBoss.maxHp * 0.25);
  aiBoss.flash = 4;

  const aiElite = w.addUnit('enemy', 'tyrant', 45, 50);
  aiElite.level = 1;
  aiElite.hp = Math.round(aiElite.maxHp * 0.28);
  aiElite.flash = 4;

  ai.retreatDamagedElites();
  assert.equal(aiElite.order?.reverse, true, 'Damaged elite AI tank executes reverse retreatRepair');
  assert.notEqual(aiBoss.order?.reverse, true, 'AI Boss never retreats from frontline');
});

test('V49 指挥官手册 (helpManualHtml)：双语全量同步 V47/V48/V49 核心机制且 EN 零中文', () => {
  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.ok(!CJK_RE.test(enHtml), 'EN Commander Field Manual has zero CJK leaks');
  assert.ok(enHtml.includes('0.25×') && enHtml.includes('Alt+R') && enHtml.includes('Armor Shatter') && enHtml.includes('Ace Squad Bar'),
    'EN manual documents slow-mo, retreat repair, Armor Shatter, and Ace Squad Bar');
  assert.ok(zhHtml.includes('0.25×') && zhHtml.includes('Alt+R') && zhHtml.includes('破甲爆裂') && zhHtml.includes('王牌栏'),
    'ZH manual documents slow-mo, retreat repair, Armor Shatter, and Ace Squad Bar');
});
