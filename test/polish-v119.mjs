import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { resolveSmartIntent } from '../src/ui/tacticalUx.js';
import { resolveOrderVisualPoint, resolveOrderLineStyle } from '../src/render/renderer.js';
import { setLang, locText, locStance } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V119: cmdEscort dynamically follows moving VIP, engages nearby raiders, and falls back to guard when VIP dies', () => {
  const w = createSkirmish(11901, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const vip = w.addUnit('player', 'mcv', yard.tx + 6, yard.ty);
  const guard = w.addUnit('player', 'cheetah', yard.tx + 4, yard.ty + 2);

  const ok = w.issueCommand('player', { type: 'escort', ids: [guard.id], targetId: vip.id });
  assert.equal(ok, true, 'escort command accepted');
  assert.equal(guard.order.type, 'escort');
  assert.equal(guard.order.targetId, vip.id);

  // Move VIP 8 tiles away and step simulation -> escort follows dynamically!
  const startX = guard.x;
  vip.x += 8;
  for (let i = 0; i < 45; i++) w.tick();
  assert.ok(guard.x > startX + 2.5, `escort should follow moving VIP (${startX} -> ${guard.x})`);

  // Spawn an enemy near VIP -> escort intercepts and damages raider!
  const raider = w.addUnit('enemy', 'rifle', vip.x + 3.0, vip.y);
  const raiderHp0 = raider.hp;
  for (let i = 0; i < 95; i++) w.tick();
  assert.ok(raider.hp < raiderHp0 || raider.dead, 'escort intercepts raider threatening VIP');

  // If VIP dies, escort gracefully transitions to guard at last known position
  w.killEntity(vip, null);
  w.tick();
  assert.equal(guard.order.type, 'guard', 'escort falls back to guard after VIP loss');
});

test('V119: escort hover intent, 3D tether line style, and EN i18n zero-CJK checks', () => {
  const w = createSkirmish(11902, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.tx + 5, yard.ty);
  const hunter = w.addUnit('player', 'hunter', yard.tx + 3, yard.ty);

  const intentEn = resolveSmartIntent(w, [hunter], harv, harv.x, harv.y, { en: true });
  assert.ok(intentEn && intentEn.kind === 'escort', 'smartIntent recognizes escort on friendly unit');
  assert.ok(!HAS_CJK.test(intentEn.label) && !HAS_CJK.test(intentEn.sub), `EN escort intent zero CJK: ${JSON.stringify(intentEn)}`);

  w.issueCommand('player', { type: 'escort', ids: [hunter.id], targetId: harv.id });
  const pt = resolveOrderVisualPoint(w, hunter.order);
  assert.deepEqual(pt, { x: harv.x, y: harv.y });
  assert.equal(resolveOrderLineStyle(hunter.order), 'patrol');

  assert.equal(locStance('escort'), '护航');
  setLang('en');
  try {
    assert.equal(locStance('escort'), 'Escort');
    const msg = locText('🛡 2 支护航部队已绑定护卫「采矿车」');
    assert.ok(!HAS_CJK.test(msg) && msg.includes('Harvester'), `EN escort toast zero CJK: ${msg}`);
  } finally {
    setLang('zh');
  }
});
