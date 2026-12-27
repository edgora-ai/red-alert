// L0 Platform Layer — Cross-Runtime Key/Value Storage Adapter (Web / Tauri / Electron / Headless)
// Zero game-specific literals or Red Alert imports; guards privacy mode, quota errors & headless Node.

function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

function resolveDefaultBackend() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch { /* privacy-mode browser throws on property access */ }
  return null;
}

export function createStorageAdapter({ namespace = '', backend = undefined, memoryFallback = false } = {}) {
  const prefix = namespace ? `${namespace}:` : '';
  const store = backend !== undefined ? backend : (resolveDefaultBackend() || (memoryFallback ? createMemoryBackend() : null));
  const fullKey = key => `${prefix}${key}`;

  return {
    get available() { return !!store; },
    get(key, fallback = null) {
      if (!store) return fallback;
      try {
        const v = store.getItem(fullKey(key));
        return v === null || v === undefined ? fallback : v;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      if (!store) return false;
      try {
        store.setItem(fullKey(key), String(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      if (!store) return false;
      try {
        store.removeItem(fullKey(key));
        return true;
      } catch {
        return false;
      }
    },
    getJson(key, fallback = null) {
      const raw = this.get(key, null);
      if (raw === null) return fallback;
      try {
        const parsed = JSON.parse(raw);
        return parsed === undefined ? fallback : parsed;
      } catch {
        return fallback;
      }
    },
    setJson(key, value) {
      try {
        return this.set(key, JSON.stringify(value));
      } catch {
        return false;
      }
    },
  };
}
