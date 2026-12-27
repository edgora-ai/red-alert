// L2 Reusable RTS Engine Core — Generic Data-Driven 3D Tether / Conduit Beam Registry
// Unifies power relays, repair beams, heal beams, escort tethers, resource transfer beams, etc.
// Zero game-specific entity names.

export class TetherBeamRegistry {
  constructor(opts = {}) {
    this._providers = [];
    this.maxTethers = opts.maxTethers ?? 24;
  }

  /**
   * Register a tether provider `{ id, priority, collect(world, ctx, remaining) => TetherSpec[] }`.
   * Higher priority runs first when competing for `maxTethers` slots.
   */
  registerProvider(provider) {
    if (!provider || !provider.id || typeof provider.collect !== 'function') {
      throw new Error('Tether provider requires { id, collect }');
    }
    const idx = this._providers.findIndex(p => p.id === provider.id);
    const entry = {
      id: provider.id,
      priority: provider.priority ?? 50,
      collect: provider.collect,
    };
    if (idx >= 0) this._providers[idx] = entry;
    else this._providers.push(entry);
    this._providers.sort((a, b) => b.priority - a.priority);
    return this;
  }

  listProviderIds() {
    return this._providers.map(p => p.id);
  }

  collect(world, ctx = {}) {
    if (!world) return [];
    const cap = ctx.maxTethers ?? this.maxTethers;
    const out = [];
    for (const p of this._providers) {
      const remaining = cap - out.length;
      if (remaining <= 0) break;
      const items = p.collect(world, ctx, remaining) || [];
      for (const item of items) {
        if (out.length >= cap) break;
        out.push(item);
      }
    }
    return out;
  }
}

export function createTetherRegistry(opts = {}) {
  return new TetherBeamRegistry(opts);
}
