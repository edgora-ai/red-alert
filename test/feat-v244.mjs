import test from 'node:test';
import assert from 'node:assert/strict';
import { computeIronCurtainVisualSpec, Renderer } from '../src/render/renderer.js';
import { getOverlayGeos } from '../src/render/entityIndicators.js';

test('V244: Iron Curtain & Juggernaut 3D energy shell specs distinguish classic crimson Iron Curtain vs fiery Juggernaut & share unit geometries', () => {
  assert.equal(computeIronCurtainVisualSpec(null), null);
  assert.equal(computeIronCurtainVisualSpec({ dead: true, ironCurtain: 90 }), null);
  assert.equal(computeIronCurtainVisualSpec({ dead: false, ironCurtain: 0, juggernaut: 0 }), null);

  const iron = computeIronCurtainVisualSpec({ dead: false, ironCurtain: 120, juggernaut: 0 });
  assert.equal(iron.active, true);
  assert.equal(iron.isJuggernaut, false);
  assert.equal(iron.shellHex, 0xd8182e, 'Iron Curtain uses iconic dark-crimson energy shell');
  assert.equal(iron.wireHex, 0xff3b52);

  const jug = computeIronCurtainVisualSpec({ dead: false, ironCurtain: 0, juggernaut: 90 });
  assert.equal(jug.active, true);
  assert.equal(jug.isJuggernaut, true);
  assert.equal(jug.shellHex, 0xff4c24, 'Fusion Rush Juggernaut uses molten crimson-orange shell');
  assert.equal(jug.wireHex, 0xffb84d);

  // Verify shared geometry flags prevent per-unit WebGL geometry leaks
  const mockR = Object.create(Renderer.prototype);
  const iGeos = getOverlayGeos(mockR, 'ironShell');
  const sGeos = getOverlayGeos(mockR, 'siegePad');
  assert.equal(iGeos.dome.userData.shared, true);
  assert.equal(iGeos.ring.userData.shared, true);
  assert.equal(sGeos.ring.userData.shared, true);
  assert.equal(sGeos.tick.userData.shared, true);
  assert.equal(getOverlayGeos(mockR, 'ironShell'), iGeos, 'shared iron shell geometries cached');
  assert.equal(getOverlayGeos(mockR, 'siegePad'), sGeos, 'shared siege pad geometries cached');
});
