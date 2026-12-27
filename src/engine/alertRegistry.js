// L2 Reusable RTS Engine Core — Declarative HUD Tactical Alert Registry & Priority Arbiter
// Zero game-specific entity names.

export class TacticalAlertRegistry {
  constructor(opts = {}) {
    this._rules = [];
    this.maxSlots = opts.maxSlots ?? 3;
  }

  /**
   * Register a declarative alert rule `{ id, priority, evaluate(world, ctx) => Alert | Alert[] | null }`.
   * Lower `priority` number = higher urgency (0 = critical emergency, 100 = low-priority reminder).
   */
  registerRule(rule) {
    if (!rule || !rule.id || typeof rule.evaluate !== 'function') {
      throw new Error('Alert rule requires { id, evaluate }');
    }
    const idx = this._rules.findIndex(r => r.id === rule.id);
    const entry = {
      id: rule.id,
      priority: rule.priority ?? 50,
      evaluate: rule.evaluate,
    };
    if (idx >= 0) this._rules[idx] = entry;
    else this._rules.push(entry);
    this._rules.sort((a, b) => a.priority - b.priority);
    return this;
  }

  listRuleIds() {
    return this._rules.map(r => r.id);
  }

  evaluate(world, ctx = {}) {
    if (!world) return [];
    const cap = ctx.maxSlots ?? this.maxSlots;
    const out = [];
    const seenKinds = new Set();

    for (const rule of this._rules) {
      if (out.length >= cap) break;
      const res = rule.evaluate(world, ctx);
      if (!res) continue;
      const list = Array.isArray(res) ? res : [res];
      for (const item of list) {
        if (!item || out.length >= cap) break;
        const dedupKey = item.dedupKey || item.kind || rule.id;
        if (seenKinds.has(dedupKey)) continue;
        seenKinds.add(dedupKey);
        out.push(item);
      }
    }

    return out;
  }
}

export function createAlertRegistry(opts = {}) {
  return new TacticalAlertRegistry(opts);
}
