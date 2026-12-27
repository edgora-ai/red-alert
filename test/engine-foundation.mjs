// Proof-of-Reusability Test for L1/L2 RTS Engine Core (`src/engine/*`)
// Validates that a completely unrelated Sci-Fi RTS ("Dune-style Spice Wars") runs on the exact
// same engine modules with ZERO Red Alert imports or assumptions.

import assert from 'node:assert/strict';
import {
  createCapabilityRegistry,
  createIndicatorRegistry,
  createTetherRegistry,
  createAlertRegistry,
  SharedIndicatorGeoPool,
  applyVisualBudget,
  renderStructuredManualHtml,
  createCommandRegistry,
  createSystemPipeline,
  createEventBus,
  createHudPanelRegistry,
  validateContract,
  assertContract,
} from '../src/engine/simCore.js';

// 1) CapabilityRegistry running an unrelated Sci-Fi RTS schema
const duneCaps = createCapabilityRegistry({
  units: {
    spice_crawler: { hp: 800, gatherer: true },
    ornithopter: { hp: 320, fly: true, scout: true },
    sand_trooper: { hp: 110, infantry: true, antiArmor: true },
    sonic_tank: { hp: 540, siege: true },
  },
  buildings: {
    sietch_citadel: { hp: 2000, commandHub: true },
    spice_silo: { hp: 900, dropoff: true },
    thumper_beacon: { hp: 400, hazardTrap: true },
  },
  deriveUnit: (_type, def) => {
    const roles = [];
    if (def.gatherer) roles.push('gatherer', 'economy');
    if (def.fly) roles.push('air');
    if (def.infantry) roles.push('infantry');
    if (def.siege) roles.push('siege');
    return { roles };
  },
  deriveBuilding: (_type, def) => {
    const roles = [];
    if (def.commandHub) roles.push('command_hub');
    if (def.dropoff) roles.push('resource_dropoff');
    if (def.hazardTrap) roles.push('hazard_trap');
    return { roles };
  },
});

const mockEntities = [
  { id: 1, kind: 'unit', type: 'spice_crawler', x: 10, y: 10, dead: false },
  { id: 2, kind: 'unit', type: 'ornithopter', x: 12, y: 10, dead: false },
  { id: 3, kind: 'unit', type: 'sonic_tank', x: 15, y: 14, dead: false },
  { id: 4, kind: 'building', type: 'sietch_citadel', x: 8, y: 8, dead: false },
  { id: 5, kind: 'building', type: 'thumper_beacon', x: 20, y: 20, dead: false },
  { id: 6, kind: 'unit', type: 'spice_crawler', x: 11, y: 11, dead: true },
];

assert.equal(duneCaps.hasRole(mockEntities[0], 'gatherer'), true);
assert.equal(duneCaps.hasRole(mockEntities[1], 'air'), true);
assert.equal(duneCaps.hasTrait(mockEntities[4], 'hazardTrap'), true);
assert.equal(duneCaps.countByRole(mockEntities, 'gatherer'), 1, 'dead units excluded');
assert.deepEqual(duneCaps.typesWithRole('command_hub', 'building'), ['sietch_citadel']);

// 2) IndicatorRegistry + Visual Density Budget Arbiter under an 80-unit battle
const indReg = createIndicatorRegistry({
  maxGroundIndicators: 10,
  maxAmbientIndicators: 4,
  criticalPriorityFloor: 85,
});

indReg.registerRule({
  id: 'ambientAura',
  kind: 'unit',
  priority: 40,
  ambient: true,
  evaluate: (_w, e) => (e.buffed ? { colorHex: 0x44ffee, radius: 0.9 } : null),
});
indReg.registerRule({
  id: 'lethalHazard',
  kind: 'building',
  priority: 95,
  ambient: false,
  evaluate: (_w, e) => (duneCaps.hasRole(e, 'hazard_trap') ? { colorHex: 0xff3322, radius: 4.5 } : null),
});

const clashEntities = [];
for (let i = 1; i <= 40; i++) {
  clashEntities.push({ id: i, kind: 'unit', type: 'sonic_tank', x: i * 1.5, y: 0, dead: false, buffed: true });
}
clashEntities.push({ id: 99, kind: 'building', type: 'thumper_beacon', x: 40, y: 0, dead: false });
const sel = new Set([35]); // far-away selected unit MUST bypass density cap

const frame = indReg.evaluateFrame({}, clashEntities, { selection: sel, focusX: 0, focusY: 0 });
assert.equal(frame.totalActive, 41);
assert.equal(frame.specsByEntity.has(99), true, 'critical hazard always approved');
assert.equal(frame.specsByEntity.has(35), true, 'selected entity always approved');
// 1 critical + 1 selected + at most 4 ambient = 6 total (eliminates 40-ring Christmas-tree soup!)
assert.equal(frame.totalApproved, 6, `expected 6 approved rings, got ${frame.totalApproved}`);

// Direct applyVisualBudget priority verification
const budgetSet = applyVisualBudget([
  { entityId: 1, ruleId: 'a', priority: 30, ambient: true, distSq: 1 },
  { entityId: 2, ruleId: 'a', priority: 30, ambient: true, distSq: 9 },
  { entityId: 3, ruleId: 'crit', priority: 90, ambient: false, distSq: 100 },
], { maxGroundIndicators: 2, maxAmbientIndicators: 1, criticalPriorityFloor: 80 });
assert.equal(budgetSet.has('3:crit'), true);
assert.equal(budgetSet.has('1:a'), true);
assert.equal(budgetSet.has('2:a'), false);

// 3) SharedIndicatorGeoPool zero-leak disposal
let disposedCount = 0;
const fakeGeo = () => ({ userData: {}, dispose() { disposedCount++; } });
const pool = new SharedIndicatorGeoPool();
const b1 = pool.getOrCreate('ringA', () => ({ outer: fakeGeo(), inner: fakeGeo() }));
const b2 = pool.getOrCreate('ringA', () => { throw new Error('must hit cache'); });
assert.strictEqual(b1, b2);
assert.equal(b1.outer.userData.shared, true);
assert.equal(pool.size(), 1);
pool.dispose();
assert.equal(disposedCount, 2);
assert.equal(pool.size(), 0);

// 4) TetherBeamRegistry priority & cap
const tethers = createTetherRegistry({ maxTethers: 3 });
tethers.registerProvider({
  id: 'lowPrio',
  priority: 10,
  collect: () => [{ kind: 'a' }, { kind: 'b' }, { kind: 'c' }],
});
tethers.registerProvider({
  id: 'highPrio',
  priority: 90,
  collect: () => [{ kind: 'urgent1' }, { kind: 'urgent2' }],
});
const links = tethers.collect({});
assert.deepEqual(links.map(l => l.kind), ['urgent1', 'urgent2', 'a']);

// 5) TacticalAlertRegistry priority, dedup & cap
const alerts = createAlertRegistry({ maxSlots: 2 });
alerts.registerRule({ id: 'rLow', priority: 80, evaluate: () => ({ kind: 'eco', text: 'Idle crawler' }) });
alerts.registerRule({ id: 'rCrit', priority: 5, evaluate: () => ({ kind: 'worm', text: 'Wormsign!' }) });
alerts.registerRule({ id: 'rMid', priority: 40, evaluate: () => ({ kind: 'power', text: 'Low windtrap' }) });
const activeAlerts = alerts.evaluate({});
assert.deepEqual(activeAlerts.map(a => a.kind), ['worm', 'power']);

// 6) Structured Manual Renderer
const manualHtml = renderStructuredManualHtml({
  title: 'Dune Tactics',
  subtitle: 'Clean Tabbed Reference',
  tabs: [
    { id: 'core', label: 'Core', groups: [{ heading: 'Controls', items: [{ key: 'A', text: 'Attack-Move' }] }] },
    { id: 'eco', label: 'Economy', groups: [{ heading: 'Spice', items: [{ text: 'Deploy crawlers' }] }] },
  ],
});
assert.ok(manualHtml.includes('data-help-tab="core"'));
assert.ok(manualHtml.includes('data-help-pane="eco"'));
assert.ok(manualHtml.includes('<kbd>A</kbd>'));

// 7) CommandRegistry + Middleware (deterministic command routing for Dune RTS)
const cmdLog = [];
const duneCmds = createCommandRegistry({
  deploy_thumper: (w, side, cmd) => {
    w.thumpers.push({ side, x: cmd.x, y: cmd.y });
    return true;
  },
  call_carryall: (w, side, cmd) => {
    w.carryalls.push({ side, unitId: cmd.unitId });
    return 'dispatched';
  },
});
const unsubMw = duneCmds.use((w, side, cmd, next) => {
  cmdLog.push(`${side}:${cmd.type}`);
  return next();
});
const duneWorld = {
  thumpers: [],
  carryalls: [],
  entities: mockEntities,
  sideIds: ['atreides', 'harkonnen'],
  sides: { atreides: { teamSide: 'atreides' }, harkonnen: { teamSide: 'harkonnen' } },
  w: 64,
  h: 64,
  tick() {},
  issueCommand(side, cmd) { return duneCmds.dispatch(this, side, cmd); },
  addUnit() {},
  addBuilding() {},
  killEntity() {},
  teamOf(s) { return s; },
  allied(a, b) { return a === b; },
  hostile(a, b) { return a !== b; },
  defOf() { return {}; },
};
const r1 = duneWorld.issueCommand('atreides', { type: 'deploy_thumper', x: 18, y: 24 });
assert.equal(r1.handled, true);
assert.equal(duneWorld.thumpers.length, 1);
assert.deepEqual(cmdLog, ['atreides:deploy_thumper']);
const rUnknown = duneWorld.issueCommand('atreides', { type: 'nonexistent' });
assert.equal(rUnknown.handled, false);
unsubMw();
duneWorld.issueCommand('harkonnen', { type: 'call_carryall', unitId: 1 });
assert.equal(cmdLog.length, 1, 'unsubscribed middleware no longer fires');
assert.equal(duneWorld.carryalls.length, 1);

// 8) SystemPipeline (phased ordering, toggle, deterministic injected clock profiling)
const trace = [];
let fakeClockMs = 0;
const simPipe = createSystemPipeline({ phases: ['pre', 'sim', 'post'] });
simPipe.registerMany([
  { id: 'worm_sensor', phase: 'post', order: 20, run: () => { fakeClockMs += 0.5; trace.push('post:worm'); } },
  { id: 'spice_harvest', phase: 'sim', order: 10, run: () => { fakeClockMs += 1.2; trace.push('sim:harvest'); } },
  { id: 'spatial_grid', phase: 'pre', order: 5, run: () => { fakeClockMs += 0.3; trace.push('pre:spatial'); } },
  { id: 'sandstorm', phase: 'sim', order: 30, run: () => { fakeClockMs += 0.8; trace.push('sim:storm'); } },
]);
simPipe.runAll(duneWorld, { clock: () => fakeClockMs });
assert.deepEqual(trace, ['pre:spatial', 'sim:harvest', 'sim:storm', 'post:worm']);
const stats = simPipe.getStats();
assert.equal(stats.spice_harvest.runs, 1);
assert.ok(Math.abs(stats.spice_harvest.totalMs - 1.2) < 1e-6);
simPipe.setEnabled('sandstorm', false);
trace.length = 0;
simPipe.runAll(duneWorld);
assert.deepEqual(trace, ['pre:spatial', 'sim:harvest', 'post:worm']);

// 9) EventBus (pub/sub, once, wildcard, bounded history)
const bus = createEventBus({ maxHistory: 3 });
const heard = [];
const offKill = bus.on('unit:killed', p => heard.push(`kill:${p.id}`));
bus.once('worm:emerged', p => heard.push(`worm:${p.x}`));
bus.on('*', (_p, meta) => heard.push(`any:${meta.topic}`));
bus.emit('unit:killed', { id: 1 });
bus.emit('worm:emerged', { x: 42 });
bus.emit('worm:emerged', { x: 99 });
bus.emit('spice:bloom', { x: 10 });
assert.deepEqual(heard, [
  'kill:1', 'any:unit:killed',
  'worm:42', 'any:worm:emerged',
  'any:worm:emerged',
  'any:spice:bloom',
]);
assert.equal(bus.getHistory().length, 3, 'bounded history keeps latest 3 events');
offKill();
assert.equal(bus.listenerCount('unit:killed'), 0);

// 10) HudPanelRegistry (ordered panel lifecycle + cadence throttling)
const hudLog = [];
const hudReg = createHudPanelRegistry([
  { id: 'alerts', order: 20, cadence: 2, update: () => hudLog.push('alerts'), refreshLanguage: () => hudLog.push('lang:alerts') },
  { id: 'resources', order: 10, cadence: 1, mount: () => hudLog.push('mount:res'), update: () => hudLog.push('res') },
]);
hudReg.mountAll({});
hudReg.updateAll({}, 0);
hudReg.updateAll({}, 1);
hudReg.updateAll({}, 2);
hudReg.refreshAllLanguages({});
assert.deepEqual(hudLog, ['mount:res', 'res', 'alerts', 'res', 'res', 'alerts', 'lang:alerts']);

// 11) Formal Engine Contracts validation
assert.equal(assertContract(duneWorld, 'SimWorld'), true);
const badRes = validateContract({ entities: [] }, 'SimWorld');
assert.equal(badRes.ok, false);
assert.ok(badRes.missingMethods.includes('tick'));

console.log('engine-foundation: ALL PASS (L1/L2 engine + 5 system interfaces validated on independent Sci-Fi RTS schema)');
