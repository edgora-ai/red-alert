import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V120: selective building power toggle [U] sheds load to rescue low-power defenses and pauses production', () => {
  const w = createSkirmish(12001, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Base starts with supply 100, demand 60 (refinery 40 + ...). Add radar (-50) + prism_tower (-55) -> low power!
  const radar = w.addBuilding('player', 'radar', yard.tx + 5, yard.ty);
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 5, yard.ty + 3);
  w.tick();
  assert.equal(w.power.player.low, true, 'base should be in low power');

  // Cannot power off a Power Plant (+100) or Construction Yard (0)
  const pwrPlant = w.buildingsOf('player').find(b => b.type === 'power');
  assert.equal(w.issueCommand('player', { type: 'togglePower', ids: [yard.id, pwrPlant.id] }), false);

  // Power off Radar (-50) and Refinery (-40) -> drops demand by 90 -> base recovers from blackout immediately!
  const ref = w.buildingsOf('player').find(b => b.type === 'refinery');
  const ok = w.issueCommand('player', { type: 'togglePower', ids: [radar.id, ref.id] });
  assert.equal(ok, true);
  assert.equal(radar.poweredOff, true);
  assert.equal(ref.poweredOff, true);
  assert.equal(w.power.player.low, false, 'frontline defenses restored immediately without waiting for Power Plant!');

  // Powering off a Barracks/Factory pauses production progress cleanly
  const rax = w.addBuilding('player', 'barracks', yard.tx + 2, yard.ty + 4);
  rax.queue = ['rifle'];
  rax.progress = 5;
  w.issueCommand('player', { type: 'togglePower', ids: [rax.id] });
  assert.equal(rax.poweredOff, true);
  for (let i = 0; i < 10; i++) w.tick();
  assert.equal(rax.progress, 5, 'powered-off Barracks pauses queue progress cleanly');

  // Powering off a turret stops it from firing even when base power is green
  w.issueCommand('player', { type: 'togglePower', ids: [prism.id] });
  const foe = w.addUnit('enemy', 'rifle', prism.x + 3, prism.y);
  const hp0 = foe.hp;
  for (let i = 0; i < 10; i++) w.tick();
  assert.equal(foe.hp, hp0, 'powered-off Prism Tower holds fire');

  // Toggle back ON restores power cleanly
  w.issueCommand('player', { type: 'togglePower', ids: [prism.id] });
  assert.equal(prism.poweredOff, false);

  // EN zero-CJK translations
  setLang('en');
  try {
    const offMsg = locText('⏻ 已断电待机 2 座建筑（节电 +90⚡，按 U 恢复）');
    const onMsg = locText('⚡ 已恢复供电 2 座建筑');
    assert.ok(!HAS_CJK.test(offMsg) && offMsg.includes('+90'), `EN power-off msg: ${offMsg}`);
    assert.ok(!HAS_CJK.test(onMsg) && onMsg.includes('2'), `EN power-on msg: ${onMsg}`);
  } finally {
    setLang('zh');
  }
});
