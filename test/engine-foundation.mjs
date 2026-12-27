// Proof-of-Reusability Test for L1/L2 RTS Engine Core (`src/engine/*`)
// Validates that a completely unrelated Sci-Fi RTS ("Dune-style Spice Wars") runs on the exact
// same engine modules with ZERO Red Alert imports or assumptions.

import assert from 'node:assert/strict';
import {
  rebuildSpatialIndex,
  indexEntity,
  forEachInRadius,
  findPath,
  nearestOpen,
  computeVisionGrid,
  computeWorldHash,
  createLockstepCore,
  LOCKSTEP_TICKS,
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
  createFxRegistry,
  createAudioEventRegistry,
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
assert.deepEqual(cmdLog, ['atreides:deploy_thumper', 'atreides:nonexistent'], 'middleware observes unknown commands too');
const prepOrder = [];
const unsubOuter = duneCmds.use((w, side, cmd, next) => { prepOrder.push('outer'); return next(); }, { prepend: true });
const unsubInner = duneCmds.use((w, side, cmd, next) => { prepOrder.push('inner'); return next(); });
duneWorld.issueCommand('atreides', { type: 'call_carryall', unitId: 9 });
assert.deepEqual(prepOrder, ['outer', 'inner'], 'prepend:true executes outermost before existing middlewares');
unsubOuter();
unsubInner();
unsubMw();
const logCountBefore = cmdLog.length;
duneWorld.issueCommand('harkonnen', { type: 'call_carryall', unitId: 1 });
assert.equal(cmdLog.length, logCountBefore, 'unsubscribed middleware no longer fires');
assert.equal(duneWorld.carryalls.length, 2);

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

// 12) Real L1 Execution Proof on Independent Sci-Fi/Dune RTS (ZERO Red Alert imports!)
function createDuneSimWorld() {
  const W = 16, H = 16;
  const rock = new Set(['7,4', '7,5', '7,6', '7,7', '7,8', '7,9', '7,10']); // vertical desert ridge
  const entities = new Map();
  const commands = createCommandRegistry({
    move_crawler(w, side, cmd) {
      const u = w.entities.get(cmd.id);
      if (!u || u.dead || u.side !== side) return false;
      u.x = cmd.x; u.y = cmd.y;
      return true;
    },
  });
  const w = {
    w: W,
    h: H,
    tickCount: 0,
    nextId: 1,
    sideIds: ['atreides', 'harkonnen'],
    sides: { atreides: { teamSide: 'atreides' }, harkonnen: { teamSide: 'harkonnen' } },
    credits: { atreides: 1000, harkonnen: 1000 },
    eliminated: new Set(),
    superCd: { atreides: 0, harkonnen: 0 },
    entities,
    commands,
    inBounds: (tx, ty) => tx >= 0 && ty >= 0 && tx < W && ty < H,
    idx: (tx, ty) => ty * W + tx,
    isBlocked: (tx, ty) => tx < 0 || ty < 0 || tx >= W || ty >= H || rock.has(`${tx},${ty}`),
    allied: (a, b) => a === b,
    hostile: (a, b) => a !== b,
    teamOf: s => s,
    defOf: () => ({}),
    addUnit(side, type, x, y, sight = 4) {
      const u = { id: this.nextId++, side, kind: 'unit', type, x, y, hp: 100, sight, dead: false };
      this.entities.set(u.id, u);
      indexEntity(this, u, duneSpatialHooks);
      return u;
    },
    addBuilding() {},
    killEntity(e) { e.dead = true; this.entities.delete(e.id); },
    issueCommand(side, cmd) { return this.commands.dispatch(this, side, cmd).result; },
    tick() {
      this.tickCount++;
      rebuildSpatialIndex(this, duneSpatialHooks);
      this.credits.atreides += 5;
      this.credits.harkonnen += 5;
    },
  };
  return w;
}

const duneSpatialHooks = {
  init(sp) { sp.crawlers = []; },
  reset(sp) { sp.crawlers.length = 0; },
  classify(e, sp) { if (e.type === 'spice_crawler') sp.crawlers.push(e); },
};

// 12a) L1 Spatial Hash + custom game hooks + mid-tick indexEntity
const dw = createDuneSimWorld();
const c1 = dw.addUnit('atreides', 'spice_crawler', 3.5, 6.5, 4);
const o1 = dw.addUnit('atreides', 'ornithopter', 4.5, 6.5, 6);
const h1 = dw.addUnit('harkonnen', 'sonic_tank', 13.5, 13.5, 4);
dw.tick();
assert.equal(dw._spatial.crawlers.length, 1, 'L1 spatial hook indexed Dune spice_crawler');
const nearIds = [];
forEachInRadius(dw, 3.5, 6.5, 3, e => nearIds.push(e.id));
assert.ok(nearIds.includes(c1.id) && nearIds.includes(o1.id), 'L1 forEachInRadius finds nearby Dune units');
assert.equal(nearIds.includes(h1.id), false, 'L1 forEachInRadius excludes distant Harkonnen unit');
// Mid-tick spawn via indexEntity must be immediately discoverable in same tick
const c2 = dw.addUnit('atreides', 'spice_crawler', 4.0, 7.0, 4);
const midTickNear = [];
forEachInRadius(dw, 3.5, 6.5, 3, e => midTickNear.push(e.id));
assert.ok(midTickNear.includes(c2.id), 'L1 indexEntity inserts mid-tick spawns into active spatial bucket');

// 12b) L1 A* Pathfinding & nearestOpen around Dune desert rock ridge
const openTile = nearestOpen(dw, 7, 7, 4);
assert.ok(openTile && !dw.isBlocked(openTile.x, openTile.y), 'L1 nearestOpen snaps off blocked ridge tile');
const dunePath = findPath(dw, 5, 7, 10, 7);
assert.ok(Array.isArray(dunePath) && dunePath.length >= 2, `L1 findPath routes around the desert ridge (len=${dunePath?.length})`);
assert.ok(dunePath.some(p => p.y < 4 || p.y > 10), 'L1 path actually detours north or south around the ridge');
const lastPt = dunePath[dunePath.length - 1];
assert.equal(Math.floor(lastPt.x), 10, 'L1 path arrives at destination x');
assert.equal(Math.floor(lastPt.y), 7, 'L1 path arrives at destination y');
for (const step of dunePath) {
  assert.equal(dw.isBlocked(Math.floor(step.x), Math.floor(step.y)), false, 'L1 path never steps through rock ridge');
}

// 12c) L1 Fog-of-War Visibility Grid on Dune map
const vis = computeVisionGrid(dw, 'atreides');
assert.equal(vis[dw.idx(4, 6)], 2, 'Tile under Atreides ornithopter is visible (2)');
assert.equal(vis[dw.idx(14, 14)], 0, 'Distant Harkonnen corner remains shrouded (0)');

// 12d) L1 Deterministic World Checksum & 2-Peer Lockstep Turn Sync
const peerA = createDuneSimWorld();
const peerB = createDuneSimWorld();
peerA.addUnit('atreides', 'spice_crawler', 2.5, 2.5);
peerB.addUnit('atreides', 'spice_crawler', 2.5, 2.5);
peerA.addUnit('harkonnen', 'sonic_tank', 12.5, 12.5);
peerB.addUnit('harkonnen', 'sonic_tank', 12.5, 12.5);

const inboxA = new Map();
const inboxB = new Map();
const lockA = createLockstepCore(peerA, {
  localSide: 'atreides',
  sendTurn: pkt => inboxA.set(pkt.turn, pkt),
});
const lockB = createLockstepCore(peerB, {
  localSide: 'harkonnen',
  sendTurn: pkt => inboxB.set(pkt.turn, pkt),
});

// Issue deterministic local commands on both peers; lockstep buffers them for Turn 2
peerA.issueCommand('atreides', { type: 'move_crawler', id: 1, x: 5.5, y: 5.5 });
peerB.issueCommand('harkonnen', { type: 'move_crawler', id: 2, x: 10.5, y: 10.5 });

for (let t = 0; t < LOCKSTEP_TICKS * 5; t++) {
  for (const [turn, pA] of inboxA.entries()) {
    const pB = inboxB.get(turn);
    if (!pB) continue;
    const merged = {
      turn,
      commands: [
        ...pA.commands.map(cmd => ['atreides', cmd]),
        ...pB.commands.map(cmd => ['harkonnen', cmd]),
      ],
    };
    lockA.deliverTurn(merged);
    lockB.deliverTurn(merged);
    inboxA.delete(turn);
    inboxB.delete(turn);
  }
  lockA.stepTick();
  lockB.stepTick();
}
assert.equal(peerA.entities.get(1).x, 5.5, 'Peer A executed Atreides lockstep command');
assert.equal(peerB.entities.get(1).x, 5.5, 'Peer B executed Atreides lockstep command');
assert.equal(peerA.entities.get(2).x, 10.5, 'Peer A executed Harkonnen lockstep command');
assert.equal(computeWorldHash(peerA), computeWorldHash(peerB), 'L1 computeWorldHash matches bit-exact across both Dune peers');
peerB.credits.harkonnen += 1;
assert.notEqual(computeWorldHash(peerA), computeWorldHash(peerB), 'L1 computeWorldHash detects single-credit state divergence');
lockA.destroy();
lockB.destroy();

// 13) Declarative L2 FxRegistry & AudioEventRegistry on Independent Dune RTS
const fxEvents = [];
const duneFx = createFxRegistry({
  sandworm_breach: {
    init: (_ren, fx) => { fx.rings = 1; fxEvents.push(`init:${fx.id}`); },
    update: (_ren, fx, ctx) => { fx.rings += ctx.alpha > 0.5 ? 1 : 0; fxEvents.push(`upd:${fx.id}`); },
    dispose: (_ren, fx) => { fx.disposed = true; fxEvents.push(`disp:${fx.id}`); },
  },
});
const unsubFogGate = duneFx.use((_ren, fx, ctx, next) => (ctx.hidden ? false : next()));
const wormFx = { id: 'w1', type: 'sandworm_breach' };
assert.equal(duneFx.dispatch({}, wormFx, { hidden: true, alpha: 1 }), false, 'FxRegistry middleware gates hidden fog FX');
assert.equal(fxEvents.length, 0);
assert.equal(duneFx.dispatch({}, wormFx, { hidden: false, alpha: 0.9 }), true);
assert.equal(duneFx.dispatch({}, wormFx, { hidden: false, alpha: 0.4 }), true);
assert.deepEqual(fxEvents, ['init:w1', 'upd:w1', 'upd:w1'], 'FxRegistry init runs once and update runs per frame');
duneFx.dispose({}, wormFx);
assert.equal(wormFx.disposed, true, 'FxRegistry dispose hook cleans up FX resources');
unsubFogGate();

const audioLog = [];
const duneAudio = createAudioEventRegistry({
  wormsign: (host, ev, spatial) => {
    const out = spatial(ev.x, ev.y);
    host.rumble(out, ev.intensity);
  },
  spice_deposit: (host, ev) => host.chime(ev.amount),
});
const unsubAudioMw = duneAudio.use((host, ev, spatial, cam, next) => {
  audioLog.push(`mw:${ev.type}`);
  return next();
});
const fakeAudioHost = {
  rumble: (out, v) => audioLog.push(`rumble:${out}:${v}`),
  chime: amt => audioLog.push(`chime:${amt}`),
};
const aRes = duneAudio.dispatch(fakeAudioHost, { type: 'wormsign', x: 12, y: 8, intensity: 0.9 }, (x, y) => `${x},${y}`);
assert.equal(aRes.handled, true);
assert.equal(duneAudio.dispatch(fakeAudioHost, { type: 'unknown_fx' }, () => '').handled, false);
unsubAudioMw();
duneAudio.dispatch(fakeAudioHost, { type: 'spice_deposit', amount: 700 }, () => '');
assert.deepEqual(audioLog, ['mw:wormsign', 'rumble:12,8:0.9', 'mw:unknown_fx', 'chime:700']);

console.log('engine-foundation: ALL PASS (L1 spatial/pathfind/visibility/lockstep + L2 Fx/Audio/Command/Pipeline/HUD/Contracts validated on independent Dune RTS)');
