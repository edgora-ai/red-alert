// Node-side Atomic JSON Persistence for Arena Viewer Preference Memory (`data/arena-viewers.json`)
// Keeps `src/sim/viewerMemory.js` 100% browser-safe & pure while persisting follower preferences across server restarts.

import fs from 'node:fs';
import path from 'node:path';
import { createViewerMemoryStore } from '../../src/sim/viewerMemory.js';

export function createPersistentViewerStore(filePath = null) {
  let initial = null;
  if (filePath && fs.existsSync(filePath)) {
    try {
      initial = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      initial = null;
    }
  }
  const store = createViewerMemoryStore(initial);
  let saveTimer = null;

  function flushNow() {
    if (!filePath) return false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const tmp = `${filePath}.${process.pid}.tmp`;
    try {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(store.serialize(), null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
      return true;
    } catch {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      return false;
    }
  }

  function scheduleSave() {
    if (!filePath || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushNow();
    }, 600);
    saveTimer.unref?.();
  }

  return {
    store,
    filePath,
    scheduleSave,
    flushNow,
  };
}
