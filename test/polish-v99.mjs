import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { Input } from '../src/render/input.js';
import { collectAceSquad } from '../src/render/ui.js';
import { buildPosterPayload } from '../src/render/scoreboard.js';

const CJK_RE = /[\u4e00-\u9fff]/;

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const clickedTabs = [];
  globalThis.document = {
    querySelector(sel) {
      return { click() { clickedTabs.push(sel); } };
    },
    getElementById() { return null; },
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    return fn(clickedTabs);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
}

describe('V99 Pro Macro Hotkey (Idle Producer Cycle), Skirmish Veteran Ace Bar & Mutator Badges', () => {
  it('cycleIdleProducer cycles idle factory -> barracks -> yard without yanking camera unless panCamera=true', () => {
    withMockDom(clickedTabs => {
      const m = createMatch({ seed: 9901, map: 'standard', mode: GAME_MODES.classic, fund: 10000 });
      const w = m.world;
      const yard = w.buildingsOf('player').find(b => b.type === 'yard');
      const bar = w.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
      const fac = w.addBuilding('player', 'factory', yard.tx + 7, yard.ty);
      const cam = { x: 48, y: 48, dist: 24, yaw: 0.45 };
      const game = { world: w, selection: new Set(), userCam: false };
      const sound = { play() {}, unlock() {} };
      const fakeCv = { classList: { toggle() {} }, addEventListener() {} };
      const inp = new Input(game, fakeCv, w, cam, sound, null);

      // 1st press: selects War Factory, camera stays at frontline (48,48)
      const p1 = inp.cycleIdleProducer(false);
      assert.equal(p1.id, fac.id, 'War Factory prioritized first');
      assert.equal(game.selection.has(fac.id), true);
      assert.equal(cam.x, 48, 'Camera does NOT yank away on single press');
      assert.ok(clickedTabs.some(s => s.includes('vehicles')), 'Auto-switches to vehicles tab');

      // 2nd press: selects Barracks
      const p2 = inp.cycleIdleProducer(false);
      assert.equal(p2.id, bar.id, 'Barracks cycled second');
      assert.equal(game.selection.has(bar.id), true);
      assert.ok(clickedTabs.some(s => s.includes('infantry')), 'Auto-switches to infantry tab');

      // 3rd press with panCamera=true: selects Yard AND pans camera
      const p3 = inp.cycleIdleProducer(true);
      assert.equal(p3.id, yard.id, 'Yard cycled third');
      assert.equal(cam.x, yard.x);
      assert.equal(cam.y, yard.y);
      assert.equal(game.userCam, true);

      // When all producers have active queues, returns null and emits confirmation toast
      fac.queue.push('cheetah');
      bar.queue.push('rifle');
      yard.queue.push('power');
      const msgsBefore = w.messages.length;
      const pNone = inp.cycleIdleProducer(false);
      assert.equal(pNone, null);
      assert.equal(w.messages.length, msgsBefore + 1);
    });
  });

  it('onKey routes Comma [,] and Alt+F to cycleIdleProducer cleanly without breaking Q/E yaw', () => {
    withMockDom(() => {
      const m = createMatch({ seed: 9902, map: 'standard', mode: GAME_MODES.classic, fund: 10000 });
      const w = m.world;
      const yard = w.buildingsOf('player').find(b => b.type === 'yard');
      const cam = { x: 48, y: 48, dist: 24, yaw: 0.45 };
      const game = { world: w, selection: new Set(), userCam: false };
      const sound = { play() {}, unlock() {} };
      const fakeCv = { classList: { toggle() {} }, addEventListener() {} };
      const inp = new Input(game, fakeCv, w, cam, sound, null);

      inp.onKey({ key: ',', code: 'Comma', preventDefault() {} }, true);
      assert.equal(game.selection.has(yard.id), true, 'Comma selects idle yard');

      // Q still adds to camera yaw keys cleanly
      inp.onKey({ key: 'q', code: 'KeyQ', preventDefault() {} }, true);
      assert.equal(inp.keys.has('q'), true, 'Q camera yaw unaffected');
    });
  });

  it('collectAceSquad showcases Lv2 Veterans in live Skirmish with zero CJK in EN mode', () => {
    const m = createMatch({ seed: 9903, map: 'standard', mode: GAME_MODES.classic });
    const w = m.world;
    const vetTank = w.addUnit('player', 'prism', 30, 30);
    vetTank.level = 1;
    vetTank.kills = 4;
    const rookie = w.addUnit('player', 'rifle', 31, 30);
    rookie.level = 0;

    const zh = collectAceSquad(w, 'player', false);
    assert.equal(zh.length, 1, 'Lv2 Veteran appears in Skirmish Ace Squad bar while rookie excluded');
    assert.equal(zh[0].id, vetTank.id);
    assert.equal(zh[0].tag, '★Lv2');
    assert.equal(zh[0].kills, 4);

    const en = collectAceSquad(w, 'player', true);
    assert.equal(en.length, 1);
    assert.ok(!CJK_RE.test(`${en[0].name} ${en[0].unitLabel} ${en[0].tag}`), `EN Ace card has zero CJK: ${JSON.stringify(en[0])}`);
  });

  it('buildPosterPayload includes active Skirmish Mutators in subtitle & mutatorsLine (ZH & EN zero-CJK)', () => {
    const m = createMatch({
      seed: 9904, map: 'arctic', mode: GAME_MODES.classic,
      mutators: ['fast_build', 'lethal'],
    });
    m.world.winner = m.world.teamOf('player');
    m.world.winReason = '敌军全灭';

    const zh = buildPosterPayload(m.world, { en: false });
    assert.ok(zh.subtitle.includes('⚡💥'), `ZH poster subtitle shows mutator icons: ${zh.subtitle}`);
    assert.ok(zh.mutatorsLine.includes('极速军工') && zh.mutatorsLine.includes('高杀伤'));

    const en = buildPosterPayload(m.world, { en: true });
    assert.ok(en.subtitle.includes('⚡💥'), `EN poster subtitle shows mutator icons: ${en.subtitle}`);
    assert.ok(en.mutatorsLine.includes('Turbo Build') && en.mutatorsLine.includes('Lethal'));
    assert.ok(!CJK_RE.test(`${en.title} ${en.subtitle} ${en.mutatorsLine} ${en.footer}`), `EN poster zero CJK: ${en.subtitle} | ${en.mutatorsLine}`);
  });
});
