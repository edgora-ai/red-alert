// L2 Reusable RTS Engine Core — Data-Driven 3D Tactical Indicator System,
// Shared Geometry Pool (zero GPU leaks), and Per-Frame Visual Density Budget Arbiter.
// Zero game-specific entity names.

export const DEFAULT_VISUAL_BUDGET = {
  maxGroundIndicators: 28,
  maxAmbientIndicators: 14,
  criticalPriorityFloor: 80,
  maxSelectedBypass: 8,
};

/**
 * Shared Three.js geometry pool for indicator/overlay primitives.
 * Eliminates duplicated `_get*Geos()` boilerplate and centralizes GPU teardown.
 */
export class SharedIndicatorGeoPool {
  constructor(threeLib = null) {
    this._THREE = threeLib;
    this._groups = new Map();
  }

  setThree(threeLib) {
    this._THREE = threeLib;
  }

  /**
   * Lazily create or fetch a named bundle of shared geometries.
   * Every geometry is automatically stamped with `userData.shared = true`.
   */
  getOrCreate(key, factory) {
    if (this._groups.has(key)) return this._groups.get(key);
    const bundle = factory(this._THREE);
    if (bundle && typeof bundle === 'object') {
      for (const geo of Object.values(bundle)) {
        if (geo && geo.userData) geo.userData.shared = true;
      }
    }
    this._groups.set(key, bundle);
    return bundle;
  }

  has(key) {
    return this._groups.has(key);
  }

  size() {
    return this._groups.size;
  }

  dispose() {
    for (const bundle of this._groups.values()) {
      if (!bundle || typeof bundle !== 'object') continue;
      for (const geo of Object.values(bundle)) {
        geo?.dispose?.();
      }
    }
    this._groups.clear();
  }
}

/**
 * Per-frame Visual Density Budget Arbiter.
 * Prevents "Christmas-tree" visual soup in large 60-100 unit clashes while guaranteeing
 * that selected entities and critical hazards (priority >= criticalPriorityFloor) always render.
 *
 * Each candidate: { entityId, ruleId, priority, selected?, ambient?, distSq?, spec }
 * Returns Set of `${entityId}:${ruleId}` keys approved to render this frame.
 */
export function applyVisualBudget(candidates, opts = {}) {
  const maxTotal = opts.maxGroundIndicators ?? DEFAULT_VISUAL_BUDGET.maxGroundIndicators;
  const maxAmbient = opts.maxAmbientIndicators ?? DEFAULT_VISUAL_BUDGET.maxAmbientIndicators;
  const criticalFloor = opts.criticalPriorityFloor ?? DEFAULT_VISUAL_BUDGET.criticalPriorityFloor;
  const maxSelectedBypass = opts.maxSelectedBypass ?? DEFAULT_VISUAL_BUDGET.maxSelectedBypass;

  const approved = new Set();
  if (!candidates?.length) return approved;

  const sorted = [...candidates].sort((a, b) => {
    const aCrit = ((a.priority || 0) >= criticalFloor ? 2000 : 0) + (a.selected ? 1000 : 0) + (a.priority || 0);
    const bCrit = ((b.priority || 0) >= criticalFloor ? 2000 : 0) + (b.selected ? 1000 : 0) + (b.priority || 0);
    if (bCrit !== aCrit) return bCrit - aCrit;
    return (a.distSq ?? 0) - (b.distSq ?? 0);
  });

  let totalUsed = 0;
  let ambientUsed = 0;
  let selectedBypassUsed = 0;

  for (const c of sorted) {
    const key = `${c.entityId}:${c.ruleId}`;
    const isCritical = (c.priority || 0) >= criticalFloor;
    const isSmallSelectionBypass = !!c.selected && selectedBypassUsed < maxSelectedBypass;
    if (isCritical || isSmallSelectionBypass) {
      approved.add(key);
      totalUsed++;
      if (isSmallSelectionBypass && !isCritical) selectedBypassUsed++;
      continue;
    }
    if (totalUsed >= maxTotal) continue;
    if (c.ambient && ambientUsed >= maxAmbient) continue;
    approved.add(key);
    totalUsed++;
    if (c.ambient) ambientUsed++;
  }

  return approved;
}

/**
 * Declarative Indicator Rule Registry.
 * Any RTS game registers named indicator rules `{ id, kind, priority, ambient, evaluate(world, entity, ctx) }`.
 */
export class TacticalIndicatorRegistry {
  constructor(budgetOpts = null) {
    this._rules = new Map();
    this.budgetOpts = { ...DEFAULT_VISUAL_BUDGET, ...(budgetOpts || {}) };
  }

  registerRule(rule) {
    if (!rule || !rule.id || typeof rule.evaluate !== 'function') {
      throw new Error('Indicator rule requires { id, evaluate }');
    }
    this._rules.set(rule.id, {
      id: rule.id,
      kind: rule.kind || 'any',
      priority: rule.priority ?? 50,
      ambient: !!rule.ambient,
      evaluate: rule.evaluate,
    });
    return this;
  }

  getRule(id) {
    return this._rules.get(id) || null;
  }

  listRuleIds() {
    return [...this._rules.keys()];
  }

  /**
   * Evaluate all registered rules across visible entities and apply per-frame visual budget.
   * Returns `{ specsByEntity: Map<id, Record<ruleId, spec>>, approved: Set<string>, totalActive: number, totalApproved: number }`.
   */
  evaluateFrame(world, entities, ctx = {}) {
    const candidates = this._candScratch || (this._candScratch = []);
    candidates.length = 0;
    const rawByKey = this._rawScratch || (this._rawScratch = new Map());
    rawByKey.clear();
    const sel = ctx.selection || null;
    const focusX = ctx.focusX ?? 0;
    const focusY = ctx.focusY ?? 0;

    for (const e of entities || []) {
      if (!e || e.dead) continue;
      const selected = !!(sel && (sel.has ? sel.has(e.id) : sel.includes?.(e.id)));
      const dx = (e.x || 0) - focusX;
      const dy = (e.y || 0) - focusY;
      const distSq = dx * dx + dy * dy;

      for (const rule of this._rules.values()) {
        if (rule.kind !== 'any' && rule.kind !== e.kind) continue;
        const spec = rule.evaluate(world, e, ctx);
        if (!spec) continue;
        const prio = typeof spec.priority === 'number' ? spec.priority : rule.priority;
        const key = `${e.id}:${rule.id}`;
        const entry = {
          entityId: e.id,
          ruleId: rule.id,
          priority: prio,
          ambient: spec.ambient ?? rule.ambient,
          selected,
          distSq,
          spec,
        };
        rawByKey.set(key, entry);
        candidates.push(entry);
      }
    }

    const approved = applyVisualBudget(candidates, ctx.budgetOpts || this.budgetOpts);
    const specsByEntity = this._specsScratch || (this._specsScratch = new Map());
    specsByEntity.clear();
    for (const key of approved) {
      const entry = rawByKey.get(key);
      if (!entry) continue;
      let map = specsByEntity.get(entry.entityId);
      if (!map) {
        map = {};
        specsByEntity.set(entry.entityId, map);
      }
      map[entry.ruleId] = entry.spec;
    }

    return {
      specsByEntity,
      approved,
      totalActive: candidates.length,
      totalApproved: approved.size,
    };
  }
}

export function createIndicatorRegistry(budgetOpts = null) {
  return new TacticalIndicatorRegistry(budgetOpts);
}
