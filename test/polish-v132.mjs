import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { UI } from '../src/render/ui.js';

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    toggle: (c, f) => (f === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (f ? (set.add(c), true) : (set.delete(c), false))),
    contains: c => set.has(c),
  };
}

function makeEl() {
  return { hidden: false, disabled: false, textContent: '', innerHTML: '', style: {}, classList: makeClassList(), firstElementChild: { style: {} } };
}

test('V132: cmdDock wires Bombard [Alt+G] button, enables STOP on focus-locked turrets, and shows POWER ON for offline buildings', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('data-cmd="forceFire"') && html.includes('dockForceFireLabel'), 'index.html declares dock forceFire button');

  const w = createSkirmish(13201, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 5, yard.ty);
  const foe = w.addUnit('enemy', 'tyrant', yard.x + 10, yard.y);
  w.issueCommand('player', { type: 'turretFocus', ids: [prism.id], targetId: foe.id });

  const ui = Object.create(UI.prototype);
  ui.world = w;
  ui.proHud = false;
  ui.game = { selection: new Set([prism.id]), paused: false, keybinds: null };
  ui.input = {
    forceFireMode: false,
    reverseMode: false,
    patrolMode: false,
    attackMove: false,
    selectedUnits: () => [...ui.game.selection].map(id => w.entities.get(id)).filter(e => e?.kind === 'unit' && e.side === 'player'),
    updateCursorState: () => {},
    onKey: () => {},
  };
  ui.el = {
    cmdDock: makeEl(),
    dockUnit: makeEl(),
    dockMeta: makeEl(),
    dockHpBar: makeEl(),
    dockCtxLabel: makeEl(),
    dockProToggle: makeEl(),
  };
  ui.dockBtns = {
    stop: makeEl(),
    forceFire: makeEl(),
    context: makeEl(),
    scatter: makeEl(),
  };

  // Focus-locked turret enables STOP [S] button!
  ui.updateDock();
  assert.equal(ui.dockBtns.stop.disabled, false, 'STOP button enabled for focus-locked defense turret');

  // Powered-off healthy Radar shows POWER ON [U] in context button and restores on click (never sells!)
  const radar = w.addBuilding('player', 'radar', yard.tx + 5, yard.ty + 3);
  radar.poweredOff = true;
  ui.game.selection = new Set([radar.id]);
  ui.updateDock();
  assert.ok(ui.el.dockCtxLabel.innerHTML.includes('复电') || ui.el.dockCtxLabel.innerHTML.includes('POWER ON'));
  ui.triggerDockCommand('context');
  assert.equal(radar.poweredOff, false, 'Context click restores power instead of selling powered-off building');
  assert.ok(!radar.dead);

  // Bombard button toggles forceFireMode for armed ground units
  const tank = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 4);
  ui.game.selection = new Set([tank.id]);
  ui.updateDock();
  assert.equal(ui.dockBtns.forceFire.disabled, false);
  ui.triggerDockCommand('forceFire');
  assert.equal(ui.input.forceFireMode, true);
  assert.equal(ui.dockBtns.forceFire.classList.contains('active'), true);
});
