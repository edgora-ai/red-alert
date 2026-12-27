import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V122: in-game [M] mute toggle updates sound setting and pushes localized mute/unmute toast', () => {
  const w = createSkirmish(12201, 'plains', GAME_MODES.classic);
  const inp = Object.create(Input.prototype);
  inp.world = w;
  inp.game = { selection: new Set(), userPlay: false };
  inp.keys = new Set();
  inp.sound = {
    settings: { muted: false },
    unlock() {},
    setSetting(k, v) { this.settings[k] = v; },
    play() {},
  };
  inp.selectedUnits = () => [];
  inp.selectedBuildings = () => [];
  inp.updateCursorState = () => {};

  inp.onKey({ key: 'm' }, true);
  assert.equal(inp.sound.settings.muted, true);
  assert.equal(w.messages.at(-1)?.text, '🔇 音频已静音（按 M 恢复）');

  inp.onKey({ key: 'm' }, true);
  assert.equal(inp.sound.settings.muted, false);
  assert.equal(w.messages.at(-1)?.text, '🔊 音频已恢复');

  setLang('en');
  try {
    const m1 = locText('🔇 音频已静音（按 M 恢复）');
    const m2 = locText('🔊 音频已恢复');
    assert.ok(!HAS_CJK.test(m1) && m1.includes('muted'));
    assert.ok(!HAS_CJK.test(m2) && m2.includes('restored'));
  } finally {
    setLang('zh');
  }
});

test('V122: Lobby keyboard shortcuts and EN/ZH Field Manual V119-V122 sync pass zero-CJK checks', () => {
  const lobbyShellJs = fs.readFileSync(new URL('../src/app/lobbyShell.js', import.meta.url), 'utf8');
  assert.match(lobbyShellJs, /#showcaseBar \.sc-btn/);
  assert.match(lobbyShellJs, /e\.key === 'Enter'/);

  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(!HAS_CJK.test(enManual), 'EN Field Manual has zero CJK');
  assert.match(enManual, /Live Dynamic Escort/);
  assert.match(enManual, /Selective Power Off\/On/);
  assert.match(enManual, /Tech &amp; Build-Order Timing/);
  assert.match(zhManual, /绑定动态护航/);
  assert.match(zhManual, /选择性断电节能/);
  assert.match(zhManual, /科技攀升与建造时序对比/);
});
