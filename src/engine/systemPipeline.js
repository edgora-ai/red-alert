// L2 Reusable RTS Engine Core — Deterministic Phased System Pipeline
// Replaces hardcoded tick() / render() method cascades with named, ordered, toggleable systems.
// Zero game-specific literals; 100% deterministic (optional caller-injected clock for profiling).

export class SystemPipeline {
  constructor(opts = {}) {
    this._phases = Array.isArray(opts.phases) && opts.phases.length ? [...opts.phases] : ['update'];
    this._systems = new Map();
    this._byPhase = new Map();
    for (const p of this._phases) this._byPhase.set(p, []);
    this._stats = new Map();
  }

  phases() {
    return [...this._phases];
  }

  /**
   * Register a system step `{ id, phase, order, enabled, run(ctx) }`.
   */
  register(spec) {
    if (!spec || !spec.id || typeof spec.run !== 'function') {
      throw new Error('SystemPipeline.register requires { id, run }');
    }
    const phase = spec.phase || this._phases[0];
    if (!this._byPhase.has(phase)) {
      this._phases.push(phase);
      this._byPhase.set(phase, []);
    }
    // Replace existing registration if id already exists
    if (this._systems.has(spec.id)) this.unregister(spec.id);

    const entry = {
      id: spec.id,
      phase,
      order: spec.order ?? 50,
      enabled: spec.enabled !== false,
      run: spec.run,
    };
    this._systems.set(entry.id, entry);
    const list = this._byPhase.get(phase);
    list.push(entry);
    list.sort((a, b) => a.order - b.order);
    return this;
  }

  registerMany(specs = []) {
    for (const s of specs) this.register(s);
    return this;
  }

  unregister(id) {
    const existing = this._systems.get(id);
    if (!existing) return this;
    this._systems.delete(id);
    const list = this._byPhase.get(existing.phase);
    if (list) {
      const idx = list.indexOf(existing);
      if (idx >= 0) list.splice(idx, 1);
    }
    return this;
  }

  setEnabled(id, enabled) {
    const entry = this._systems.get(id);
    if (entry) entry.enabled = !!enabled;
    return this;
  }

  isEnabled(id) {
    return !!this._systems.get(id)?.enabled;
  }

  listSystems(phase = null) {
    if (phase !== null) {
      return (this._byPhase.get(phase) || []).map(s => s.id);
    }
    const out = [];
    for (const p of this._phases) {
      for (const s of this._byPhase.get(p) || []) out.push(s.id);
    }
    return out;
  }

  runPhase(phase, ctx, opts = null) {
    const list = this._byPhase.get(phase);
    if (!list || !list.length) return 0;
    const clock = opts && typeof opts.clock === 'function' ? opts.clock : null;
    let executed = 0;

    for (let i = 0; i < list.length; i++) {
      const sys = list[i];
      if (!sys.enabled) continue;
      const t0 = clock ? clock() : 0;
      sys.run(ctx);
      executed++;
      if (clock) {
        const dt = Math.max(0, clock() - t0);
        let st = this._stats.get(sys.id);
        if (!st) {
          st = { runs: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
          this._stats.set(sys.id, st);
        }
        st.runs++;
        st.totalMs += dt;
        st.lastMs = dt;
        if (dt > st.maxMs) st.maxMs = dt;
      }
    }
    return executed;
  }

  runAll(ctx, opts = null) {
    let executed = 0;
    for (let i = 0; i < this._phases.length; i++) {
      executed += this.runPhase(this._phases[i], ctx, opts);
    }
    return executed;
  }

  getStats() {
    const out = {};
    for (const [id, st] of this._stats) {
      out[id] = {
        runs: st.runs,
        totalMs: st.totalMs,
        avgMs: st.runs > 0 ? st.totalMs / st.runs : 0,
        maxMs: st.maxMs,
        lastMs: st.lastMs,
      };
    }
    return out;
  }

  resetStats() {
    this._stats.clear();
  }
}

export function createSystemPipeline(opts = {}) {
  return new SystemPipeline(opts);
}
