import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { resolveSmartIntent } from '../src/ui/tacticalUx.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V133: Harvester instant return-ore [D] / Refinery right-click & one-click Call Escort for VIPs', () => {
  const w = createSkirmish(13301, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const ref = w.buildingsOf('player').find(b => b.type === 'refinery');
  const harv = w.addUnit('player', 'harvester', ref.x + 8, ref.y + 4);
  harv.load = 180; // below 50% auto-deposit threshold!
  harv.harvest = { state: 'loading', oreTx: Math.floor(harv.x), oreTy: Math.floor(harv.y), timer: 20 };

  // Hovering friendly online Refinery previews Return & Deposit Ore intent in EN with zero CJK
  const intent = resolveSmartIntent(w, [harv], ref, ref.x, ref.y, { en: true });
  assert.equal(intent?.kind, 'returnOre');
  assert.ok(!HAS_CJK.test(intent.label) && intent.label.includes('$180'));

  // Pressing [D] on loaded Harvester triggers immediate return to Refinery!
  w.issueCommand('player', { type: 'deploy', ids: [harv.id] });
  assert.equal(harv.harvest.state, 'toRefinery');
  assert.equal(harv.harvest.refId, ref.id);

  // Powered-off Refinery refuses returnOre cleanly
  ref.poweredOff = true;
  assert.equal(w.issueCommand('player', { type: 'returnOre', ids: [harv.id], refineryId: ref.id }), false);
  ref.poweredOff = false;

  // One-click Call Escort assigns up to 2 nearest IDLE combat units (skips busy units!)
  const busy = w.addUnit('player', 'cheetah', harv.x + 1, harv.y);
  busy.order = { type: 'patrol', x: harv.x + 10, y: harv.y };
  const idleNear = w.addUnit('player', 'cheetah', harv.x + 3, harv.y);
  const idleMid = w.addUnit('player', 'hunter', harv.x + 5, harv.y);
  const idleFar = w.addUnit('player', 'rifle', harv.x + 14, harv.y);
  idleNear.order = { type: 'idle' };
  idleMid.order = { type: 'idle' };
  idleFar.order = { type: 'idle' };

  assert.equal(w.issueCommand('player', { type: 'callEscort', targetId: harv.id, maxEscorts: 2 }), true);
  assert.equal(idleNear.order?.type, 'escort');
  assert.equal(idleNear.order?.targetId, harv.id);
  assert.equal(idleMid.order?.type, 'escort');
  assert.equal(idleMid.order?.targetId, harv.id);
  assert.equal(idleFar.order?.type, 'idle', '3rd farthest idle unit untouched when maxEscorts=2');
  assert.equal(busy.order?.type, 'patrol', 'busy patrolling unit untouched');

  // EN zero-CJK translations
  setLang('en');
  try {
    for (const s of [
      '🚛 1 辆矿车立即返厂卸矿（+$180）',
      '⚠ 无在线精炼厂可供卸矿！请恢复精炼厂供电或补建精炼厂',
      'ℹ 附近无空闲作战单位可派往护航',
    ]) {
      const tr = locText(s);
      assert.ok(!HAS_CJK.test(tr), `EN leak for "${s}" -> "${tr}"`);
    }
  } finally {
    setLang('zh');
  }
});
