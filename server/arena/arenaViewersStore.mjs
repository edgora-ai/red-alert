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
  let writeInFlight = false;
  let pendingFlush = false;
  let writeSeq = 0;

  function flushNow() {
    if (!filePath) return false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pendingFlush = false;
    const tmp = `${filePath}.${process.pid}.${++writeSeq}.tmp`;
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

  async function flushAsync() {
    if (!filePath) return false;
    if (writeInFlight) {
      pendingFlush = true;
      return true;
    }
    writeInFlight = true;
    let ok = true;
    try {
      do {
        pendingFlush = false;
        const payload = JSON.stringify(store.serialize(), null, 2);
        const dir = path.dirname(filePath);
        const tmp = `${filePath}.${process.pid}.${++writeSeq}.tmp`;
        try {
          await fs.promises.mkdir(dir, { recursive: true });
          await fs.promises.writeFile(tmp, payload, 'utf8');
          await fs.promises.rename(tmp, filePath);
        } catch {
          ok = false;
          try { await fs.promises.unlink(tmp); } catch { /* ignore */ }
        }
      } while (pendingFlush);
    } finally {
      writeInFlight = false;
    }
    return ok;
  }

  function scheduleSave() {
    if (!filePath || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushAsync().catch(() => {});
    }, 600);
    saveTimer.unref?.();
  }

  return {
    store,
    filePath,
    scheduleSave,
    flushAsync,
    flushNow,
  };
}
