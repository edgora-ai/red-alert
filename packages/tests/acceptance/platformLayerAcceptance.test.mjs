// Executable Kernel Acceptance Tests for `platform_layer` (`packages/kernel.yaml` E1–E5)

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defineGameCartridge,
  validateGameCartridge,
  defineArenaAdapter,
} from '../../platform-core/index.js';
import { createMobileModalStack } from '../../platform-ui/mobileModalStack.js';
import { createMobilePowerBar } from '../../platform-ui/mobilePowerBar.js';

test('E1: defineGameCartridge freezes valid cartridge and passes contract validation', () => {
  const c = defineGameCartridge({
    id: 'sample-rts',
    title: 'Sample RTS',
    modes: ['skirmish'],
    maps: ['basin'],
    allowedPlayerCommands: new Set(['move', 'attack']),
    createMatch: () => ({ world: { tickCount: 0 }, tick() {} }),
  });
  assert.equal(Object.isFrozen(c), true);
  assert.equal(validateGameCartridge(c), c);
});

test('E2: validateGameCartridge rejects server privilege-escalation commands (I1)', () => {
  assert.throws(
    () => validateGameCartridge({
      id: 'cheat-rts',
      title: 'Cheat',
      modes: ['classic'],
      maps: ['m1'],
      allowedPlayerCommands: new Set(['move', 'audienceDrop']),
      createMatch: () => ({}),
    }),
    /audienceDrop/,
  );
});

test('E3: defineArenaAdapter validates and freezes adapter contract', () => {
  const a = defineArenaAdapter({
    gameId: 'sample-rts',
    defaultPreset: 'agent_vs_agent',
    defaultMap: 'basin',
    defaultMode: 'skirmish',
    presets: ['agent_vs_agent'],
    maps: ['basin'],
    modes: ['skirmish'],
    tickRate: 30,
    buildPresetSeats: () => [],
    createArenaMatch: () => ({ world: { tickCount: 0 }, tick() {}, seats: [], config: {} }),
    observe: () => ({}),
    executeActions: () => ({ results: [], appliedCount: 0 }),
    computeHash: () => '00000000',
    isAllowedCommand: () => true,
    getCatalog: () => ({}),
  });
  assert.equal(Object.isFrozen(a), true);
  assert.equal(a.tickRate, 30);
});

test('E4: handleMobileBack layers modals and resumes match only after all blocking modals close', () => {
  const mk = (hidden = true) => {
    const s = new Set(hidden ? ['hidden'] : []);
    return { hidden: false, classList: { contains: c => s.has(c), add: c => s.add(c), remove: c => s.delete(c) } };
  };
  const els = { settings: mk(true), techTreePanel: mk(true), helpPanel: mk(true) };
  let paused = false;
  const stack = createMobileModalStack({
    getElementById: id => els[id] || null,
    queryOpenDialogs: () => [],
    isMatchActive: () => true,
    isMatchEnded: () => false,
    canPauseMatch: () => true,
    isPaused: () => paused,
    setPaused: v => { paused = v; },
  });
  assert.equal(stack.handleBack(), true);
  assert.equal(paused, true);
  els.techTreePanel.classList.remove('hidden');
  stack.closeSettings();
  assert.equal(paused, true);
  assert.equal(stack.handleBack(), true);
  assert.equal(paused, false);
});

test('E5: renderMobilePowerBar marks cooling pills disabled and routes activate vs cooling taps', () => {
  const listeners = new Map();
  const el = {
    hidden: true,
    innerHTML: '',
    addEventListener: (k, fn) => listeners.set(k, fn),
    removeEventListener: k => listeners.delete(k),
  };
  const active = [];
  const cool = [];
  const bar = createMobilePowerBar(el, {
    onActivate: id => active.push(id),
    onCoolingTap: id => cool.push(id),
  });
  bar.render([
    { id: 'cd1', icon: '⚡', lbl: '10s', cls: 'cooling', cooling: true },
    { id: 'go1', icon: '🔥', lbl: 'READY', cls: 'ready' },
  ]);
  assert.match(el.innerHTML, /aria-disabled="true"/);
  listeners.get('click')({ stopPropagation() {}, target: { closest: () => ({ dataset: { mpow: 'cd1' }, classList: { contains: () => true }, getAttribute: () => 'true' }) } });
  listeners.get('click')({ stopPropagation() {}, target: { closest: () => ({ dataset: { mpow: 'go1' }, classList: { contains: () => false }, getAttribute: () => null }) } });
  assert.deepEqual(cool, ['cd1']);
  assert.deepEqual(active, ['go1']);
  bar.destroy();
});

test('E6: validateGameCartridge returns validated cartridge for compliant player command allowlist (I1)', () => {
  const raw = {
    id: 'clean-rts',
    title: 'Clean RTS',
    modes: ['skirmish'],
    maps: ['basin'],
    allowedPlayerCommands: new Set(['move', 'attack', 'resign']),
    createMatch: () => ({}),
  };
  assert.equal(validateGameCartridge(raw), raw);
});
