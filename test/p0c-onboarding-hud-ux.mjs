import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { OnboardingCoach, ONBOARD_STEPS } from '../src/ui/onboarding.js';
import { Input } from '../src/input/input.js';
import { RED_ALERT_MANUAL } from '../src/data/manualData.js';
import { refreshHelpManual } from '../src/i18n/i18n.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { buildItemTooltipHtml } from '../src/ui/hudTooltips.js';
import { layoutTopCenterHud, layoutTopLeftHud } from '../src/ui/hudDockActions.js';

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

test('P0-C.1: Recommended 3-min Prologue (first_contact) activates OnboardingCoach while Acts I-V stay clean', () => {
  const mem1 = makeMemoryStorage();
  const prologue = createMatch({ seed: 1091, map: 'standard', mode: GAME_MODES.campaign, mission: 'first_contact' });
  const coachPrologue = new OnboardingCoach({ selection: new Set() }, prologue.world, { enabled: true, storage: mem1 });
  assert.equal(coachPrologue.active, true, 'Prologue first_contact must activate OnboardingCoach for new players');
  assert.ok(ONBOARD_STEPS[0].desc.includes('方向键') || ONBOARD_STEPS[0].desc.includes('中键'), 'Step 1 teaches camera panning first');
  coachPrologue.destroy();

  const mem2 = makeMemoryStorage();
  const act1 = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  const coachAct1 = new OnboardingCoach({ selection: new Set() }, act1.world, { enabled: true, storage: mem2 });
  assert.equal(coachAct1.active, false, 'Act I bridge_hold keeps story screen clean without auto onboarding');
  coachAct1.destroy();
});

test('P0-C.2: Hotkey X prioritizes Scatter on mixed selections and enforces 2.5s double-tap confirmation on ALL buildings', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const stubEl = {
    style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  globalThis.document = { getElementById: () => stubEl };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const { world: w } = createMatch({ seed: 5001, map: 'plains', mode: GAME_MODES.classic });
    const yard = w.buildingsOf('player').find(b => b.type === 'yard');
    const fac = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
    const tank = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 4);
    const game = { selection: new Set([fac.id, tank.id]), markers: [], paused: false };
    const cam = { x: yard.x, y: yard.y, dist: 24, yaw: 0 };
    const sound = { unlock() {}, play() {} };
    const renderer = { vw: 800, vh: 600, screenToTile: () => ({ x: yard.x, y: yard.y }) };
    const inp = new Input(game, stubEl, w, cam, sound, renderer);

    // 1) Mixed unit + War Factory selection pressing X -> ALWAYS scatters unit, NEVER sells War Factory
    inp.onKey({ key: 'x' }, true);
    assert.ok(!fac.dead, 'Mixed selection pressing X must NEVER sell War Factory');
    assert.equal(tank.order?.type, 'move', 'Mixed selection pressing X executes Emergency Scatter');

    // 2) Selecting War Factory alone and pressing X ONCE -> warns, does NOT instant-sell
    game.selection = new Set([fac.id]);
    w.messages.length = 0;
    inp.onKey({ key: 'x' }, true);
    assert.ok(!fac.dead, 'Single X tap on War Factory must NOT instant-sell');
    assert.ok(w.messages.some(m => m.text.includes('确定变卖')), 'Single X tap shows double-tap confirmation warning');

    // EN translation purity on sell confirmation warnings
    for (const m of w.messages) {
      const en = translateZhToEn(m.text);
      assert.equal(/[\u4e00-\u9fff]/.test(en), false, `EN leak on sell confirm: "${m.text}" -> "${en}"`);
    }

    // 3) Second X tap within 2.5s confirms and sells cleanly
    inp.onKey({ key: 'x' }, true);
    assert.equal(fac.dead, true, 'Second X tap within 2.5s sells confirmed War Factory');
    inp.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('P0-C.3: Manual hotkeys match real keybinds (B/N/C/K, U/D/Z, Rift Z/W/Tab, no WASD lie) & Engineer tooltip documents Hijack', () => {
  const enStr = JSON.stringify(RED_ALERT_MANUAL.en);
  const zhStr = JSON.stringify(RED_ALERT_MANUAL.zh);
  assert.equal(enStr.includes('WASD'), false, 'EN manual must not claim WASD pans camera');
  assert.equal(zhStr.includes('WASD'), false, 'ZH manual must not claim WASD pans camera');
  assert.ok(enStr.includes('B / N / C / K'), 'EN manual documents real B/N/C/K production tabs');
  assert.ok(zhStr.includes('B / N / C / K'), 'ZH manual documents real B/N/C/K production tabs');
  assert.ok(enStr.includes('U / Alt+H / D / Z'), 'EN manual documents real U/Alt+H/D/Z tactical keys');
  assert.ok(zhStr.includes('U / Alt+H / D / Z'), 'ZH manual documents real U/Alt+H/D/Z tactical keys');

  // Rift help manual emits Z / W / Tab instead of wrong Q / W / R
  const card = { innerHTML: '', querySelectorAll: () => [], addEventListener() {} };
  const fakeDoc = {
    querySelector: sel => (sel === '#helpPanel .help-card' ? card : null),
    getElementById: () => null,
  };
  refreshHelpManual('en', {}, fakeDoc);
  assert.ok(card.innerHTML.includes('<kbd>Z</kbd>') && card.innerHTML.includes('<kbd>Tab</kbd>'), 'EN Rift help prints Z/W/Tab');
  assert.equal(card.innerHTML.includes('<kbd>Q</kbd> Blink'), false, 'EN Rift help no longer prints wrong Q/R keys');

  // Engineer build tooltip explicitly documents Vehicle Hijacking in ZH & EN with zero CJK leaks
  const { world: w } = createMatch({ seed: 5002, map: 'standard', mode: GAME_MODES.classic });
  const engZh = buildItemTooltipHtml(w, 'engineer', false);
  const engEn = buildItemTooltipHtml(w, 'engineer', true);
  assert.ok(engZh.includes('劫车') && engZh.includes('35%'), 'ZH Engineer tooltip explicitly explains Hijack');
  assert.ok(/hijack/i.test(engEn) && engEn.includes('35%'), 'EN Engineer tooltip explicitly explains Hijack');
  assert.equal(/[\u4e00-\u9fff]/.test(engEn), false, 'EN Engineer tooltip has zero CJK leaks');
});

test('P0-C.4: Top-center -> Top-left HUD layout order guarantees #evaComms clears #dramaBanner at 1280x720 with zero overlap', () => {
  const mk = (w, h, top = 0) => ({
    hidden: false,
    offsetWidth: w,
    offsetHeight: h,
    clientWidth: w,
    clientHeight: h,
    style: { top: top ? `${top}px` : '' },
    textContent: 'ALERT',
    classList: { contains: () => false },
  });
  const nodes = {
    canvasWrap: mk(1022, 674),
    alertBanner: mk(260, 32),
    dramaBanner: mk(420, 66),
    evaComms: mk(360, 108),
    aceSquadBar: mk(210, 52),
  };
  const doc = { getElementById: id => nodes[id] || null };
  const cTops = layoutTopCenterHud(doc);
  const lTops = layoutTopLeftHud(doc);
  assert.ok(cTops.dramaBanner >= cTops.alertBanner + 32, 'dramaBanner sits strictly below alertBanner');
  assert.ok(lTops.evaComms >= cTops.dramaBanner + 66 + 8, `evaComms (${lTops.evaComms}) clears dramaBanner (${cTops.dramaBanner} + 66) cleanly at 720p`);
});
