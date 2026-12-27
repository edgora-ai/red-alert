// L2 Reusable RTS Engine Core — Deterministic Typed Gameplay Event Bus
// Decouples Sim -> Audio/HUD/FX/Telemetry notifications without direct god-object references.
// Zero game-specific literals; 100% deterministic.

export class EventBus {
  constructor(opts = {}) {
    this._listeners = new Map();
    this._maxHistory = Math.max(0, opts.maxHistory ?? 64);
    this._history = [];
    this._seq = 0;
    this._isolateErrors = opts.isolateErrors !== false;
    this._onError = typeof opts.onError === 'function' ? opts.onError : null;
  }

  on(topic, handler) {
    if (!topic || typeof handler !== 'function') {
      throw new Error('EventBus.on requires (topic, handlerFn)');
    }
    let set = this._listeners.get(topic);
    if (!set) {
      set = new Set();
      this._listeners.set(topic, set);
    }
    set.add(handler);
    return () => this.off(topic, handler);
  }

  once(topic, handler) {
    if (!topic || typeof handler !== 'function') {
      throw new Error('EventBus.once requires (topic, handlerFn)');
    }
    const wrapper = (payload, meta) => {
      this.off(topic, wrapper);
      handler(payload, meta);
    };
    wrapper._originalHandler = handler;
    return this.on(topic, wrapper);
  }

  off(topic, handler) {
    const set = this._listeners.get(topic);
    if (!set) return;
    if (!set.delete(handler)) {
      for (const fn of set) {
        if (fn._originalHandler === handler) {
          set.delete(fn);
          break;
        }
      }
    }
    if (set.size === 0) this._listeners.delete(topic);
  }

  _invoke(fn, payload, meta) {
    if (!this._isolateErrors) {
      fn(payload, meta);
      return;
    }
    try {
      fn(payload, meta);
    } catch (err) {
      this._onError?.(err, meta);
    }
  }

  emit(topic, payload = null) {
    const seq = ++this._seq;
    const meta = { topic, seq };
    if (this._maxHistory > 0) {
      this._history.push({ topic, seq, payload });
      if (this._history.length > this._maxHistory) {
        this._history.shift();
      }
    }

    let delivered = 0;
    const exact = this._listeners.get(topic);
    if (exact && exact.size) {
      for (const fn of [...exact]) {
        this._invoke(fn, payload, meta);
        delivered++;
      }
    }
    if (topic !== '*') {
      const wild = this._listeners.get('*');
      if (wild && wild.size) {
        for (const fn of [...wild]) {
          this._invoke(fn, payload, meta);
          delivered++;
        }
      }
    }
    return delivered;
  }

  listenerCount(topic = null) {
    if (topic !== null) return this._listeners.get(topic)?.size || 0;
    let total = 0;
    for (const set of this._listeners.values()) total += set.size;
    return total;
  }

  getHistory(topic = null) {
    if (!topic) return [...this._history];
    return this._history.filter(e => e.topic === topic);
  }

  clear(topic = null) {
    if (topic !== null) {
      this._listeners.delete(topic);
    } else {
      this._listeners.clear();
      this._history.length = 0;
    }
  }
}

export function createEventBus(opts = {}) {
  return new EventBus(opts);
}
