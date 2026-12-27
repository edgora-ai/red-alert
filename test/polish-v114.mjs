import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Renderer } from '../src/render/renderer.js';
import { I18N, applyDomLanguage } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V114: Renderer handles webglcontextlost and webglcontextrestored cleanly with pause guard and banner toggle', () => {
  const banner = { hidden: true };
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: id => (id === 'glContextBanner' ? banner : null),
  };
  try {
    let resized = 0;
    const fake = {
      contextLost: false,
      lastFogTick: 42,
      game: { paused: false },
      renderer: { shadowMap: { needsUpdate: false } },
      resize() { resized++; },
    };
    let prevented = false;
    Renderer.prototype.handleContextLost.call(fake, { preventDefault() { prevented = true; } });
    assert.equal(prevented, true, 'webglcontextlost must call preventDefault() to allow restoration');
    assert.equal(fake.contextLost, true);
    assert.equal(fake.game.paused, true, 'match pauses automatically on context loss');
    assert.equal(banner.hidden, false, 'recovery banner becomes visible');

    // Guarded render() returns immediately while contextLost is true without touching WebGL
    assert.doesNotThrow(() => Renderer.prototype.render.call(fake));

    // Context restored: unpauses to prior state, hides banner, flags shadowMap & fog refresh
    Renderer.prototype.handleContextRestored.call(fake);
    assert.equal(fake.contextLost, false);
    assert.equal(fake.game.paused, false, 'pause state restored to pre-loss value');
    assert.equal(banner.hidden, true, 'recovery banner hidden after restoration');
    assert.equal(fake.renderer.shadowMap.needsUpdate, true);
    assert.equal(fake.lastFogTick, -1);
    assert.equal(resized, 1);

    // If game was already paused before context loss, it stays paused after restoration
    fake.game.paused = true;
    Renderer.prototype.handleContextLost.call(fake, { preventDefault() {} });
    Renderer.prototype.handleContextRestored.call(fake);
    assert.equal(fake.game.paused, true, 'pre-existing user pause is preserved across recovery');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('V114: EN/ZH i18n for WebGL recovery banner, Debrief keyboard shortcuts, and Field Manual V111-V114 sync', () => {
  for (const key of ['glBannerTitle', 'glBannerDesc', 'glReloadBtn', 'rewindTurnBtn']) {
    assert.ok(I18N.zh[key], `zh dict has ${key}`);
    assert.ok(I18N.en[key], `en dict has ${key}`);
    assert.ok(!HAS_CJK.test(I18N.en[key]), `en.${key} has zero CJK: ${I18N.en[key]}`);
  }

  // Verify applyDomLanguage translates glContextBanner nodes cleanly in EN
  const nodes = {
    glBannerTitle: { textContent: '' },
    glBannerDesc: { textContent: '' },
    glReloadBtn: { textContent: '' },
    rewindTurnBtn: { textContent: '' },
  };
  const fakeDoc = {
    documentElement: { lang: '' },
    getElementById: id => nodes[id] || null,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  applyDomLanguage('en', fakeDoc);
  for (const [id, node] of Object.entries(nodes)) {
    assert.ok(node.textContent.length > 0, `${id} populated`);
    assert.ok(!HAS_CJK.test(node.textContent), `${id} EN text zero CJK: ${node.textContent}`);
  }

  // Verify updated EN & ZH Field Manual covers V111-V114 with zero EN CJK leaks
  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(!HAS_CJK.test(enManual), 'EN Field Manual has zero CJK');
  assert.match(enManual, /MCV/);
  assert.match(enManual, /Manual Focus-Fire/);
  assert.match(enManual, /Rewind Turning Point/);
  assert.match(zhManual, /机动基地车 MCV/);
  assert.match(zhManual, /手动锁定集火目标/);
  assert.match(zhManual, /回到转折点重战/);

  // Verify HTML contains #glContextBanner and #rewindTurnBtn and main.js wires debrief keyboard flow
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="glContextBanner"/);
  assert.match(html, /id="rewindTurnBtn"/);
  const lobbyShellJs = fs.readFileSync(new URL('../src/app/lobbyShell.js', import.meta.url), 'utf8');
  assert.match(lobbyShellJs, /key === 'enter'/);
  assert.match(lobbyShellJs, /key === 'r'/);
  assert.match(lobbyShellJs, /key === 'escape'/);
});
