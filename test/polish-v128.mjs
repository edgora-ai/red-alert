import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectMinimapOrderVectors } from '../src/render/minimap.js';
import { buildAimBannerData } from '../src/render/ui.js';
import { setLang, locText } from '../src/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V128: Force-Fire Ground Bombardment [Alt+G] flushes cloaked units, clears enemy mines & renders vectors/banner', () => {
  const w = createSkirmish(12801, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const mlrs = w.addUnit('player', 'mlrs', yard.x + 2, yard.y + 2);
  const gx = yard.x + 8;
  const gy = yard.y + 2;

  // Place a cloaked enemy sniper AND 2 enemy mines at (gx, gy)
  const sniper = w.addUnit('enemy', 'sniper', gx, gy);
  sniper.cloak = 0; // stealthed
  const hp0 = sniper.hp;
  w.mines = [
    { id: 901, side: 'enemy', x: gx, y: gy, armed: true, arm: 0, ttl: 5000 },
    { id: 902, side: 'enemy', x: gx + 0.6, y: gy, armed: true, arm: 0, ttl: 5000 },
  ];

  // Issue Force-Fire Ground Bombardment at (gx, gy)
  const ok = w.issueCommand('player', { type: 'forceFire', ids: [mlrs.id], x: gx, y: gy });
  assert.equal(ok, true);
  assert.equal(mlrs.order?.type, 'forceFire');

  // Minimap order vector renders amber forceFire vector
  const vecs = collectMinimapOrderVectors(w, new Set([mlrs.id]), 24);
  assert.equal(vecs.length, 1);
  assert.equal(vecs[0].type, 'forceFire');
  assert.equal(vecs[0].color, '#ff9e3b');

  // Advance ticks -> MLRS shells ground, damages cloaked sniper, and detonates enemy mines!
  for (let i = 0; i < 45; i++) w.tick();
  assert.ok(sniper.dead || sniper.hp < hp0, 'ground bombardment hits cloaked enemy unit');
  assert.equal(w.mines.length, 0, 'ground bombardment clears enemy minefield');

  // Aim banner & EN translation zero-CJK check
  const banner = buildAimBannerData(w, { mouseTile: { tx: Math.floor(gx), ty: Math.floor(gy) } }, { forceFireMode: true }, true);
  assert.equal(banner?.mode, 'forceFire');
  assert.ok(!HAS_CJK.test(banner.title) && !HAS_CJK.test(banner.badge) && !HAS_CJK.test(banner.hint));

  setLang('en');
  try {
    const msg = locText('💣 2 支火力单位开始强制炮击目标坐标（按 S 停止）');
    assert.ok(!HAS_CJK.test(msg) && msg.includes('2') && msg.includes('[S]'), `EN msg: ${msg}`);
  } finally {
    setLang('zh');
  }
});
