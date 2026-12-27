import test from 'node:test';
import assert from 'node:assert/strict';
import { LOBBY_PREFS_KEY, sanitizeLobbyPrefs, loadLobbyPrefs, saveLobbyPrefs } from '../src/app/lobbyPrefs.js';

function createMemStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
  };
}

test('V161: Lobby preferences round-trip cleanly & reject invalid/corrupt values safely', () => {
  const store = createMemStorage();
  const saved = saveLobbyPrefs({
    mode: 'classic',
    map: 'urban',
    diff: 'hard',
    faction: 'enemy',
    fund: '8000',
    grace: '1',
    rival: 'air',
    mutators: ['rich_ore', 'fast_build', 'bogus_mutator', 'rich_ore'],
  }, store);

  assert.deepEqual(saved, {
    mode: 'classic',
    map: 'urban',
    diff: 'hard',
    faction: 'enemy',
    fund: '8000',
    grace: '1',
    rival: 'air',
    mutators: ['rich_ore', 'fast_build'],
  });

  const loaded = loadLobbyPrefs(store);
  assert.deepEqual(loaded, saved);

  // Corrupt JSON degrades safely to {}
  store.setItem(LOBBY_PREFS_KEY, '{bad json');
  assert.deepEqual(loadLobbyPrefs(store), {});

  // Invalid fields are stripped
  assert.deepEqual(sanitizeLobbyPrefs({ mode: 'fake', map: 'mars', diff: 'god', faction: 'alien', rival: 'none' }), {});
});
