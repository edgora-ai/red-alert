import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAP_TYPES } from '../src/config.js';
import { renderTacticalMapPreview } from '../src/render/deployment.js';
import { dict } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

function makeMock2dCanvas() {
  const ops = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1,
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillRect: (...a) => ops.push(['fillRect', ctx.fillStyle, ...a]),
    strokeRect: (...a) => ops.push(['strokeRect', ...a]),
    rect: (...a) => ops.push(['rect', ...a]),
    beginPath: () => ops.push(['beginPath']),
    moveTo: (...a) => ops.push(['moveTo', ...a]),
    lineTo: (...a) => ops.push(['lineTo', ...a]),
    arc: (...a) => ops.push(['arc', ...a]),
    fill: () => ops.push(['fill', ctx.fillStyle]),
    stroke: () => ops.push(['stroke']),
    save: () => ops.push(['save']),
    restore: () => ops.push(['restore']),
    translate: (...a) => ops.push(['translate', ...a]),
    rotate: (...a) => ops.push(['rotate', ...a]),
  };
  return { width: 0, height: 0, ops, getContext: () => ctx };
}

test('V91: renderTacticalMapPreview renders authentic procedural tactical terrain, bridges, neutrals & spawns for all 6 maps', () => {
  const keys = Object.keys(MAP_TYPES);
  assert.equal(keys.length, 6, 'all 6 battleground maps exist');

  for (const mapKey of keys) {
    const cv = makeMock2dCanvas();
    const data = renderTacticalMapPreview(cv, mapKey);
    assert.ok(data, `renders map data for ${mapKey}`);
    assert.equal(cv.width, 280);
    assert.equal(cv.height, 192);
    assert.ok(data.tiles && data.tiles.length === data.w * data.h, `${mapKey} has full real tile grid`);
    assert.ok(data.spawns.length >= 2, `${mapKey} renders spawn beacons (${data.spawns.length})`);
    assert.ok(cv.ops.filter(o => o[0] === 'fillRect').length > 40, `${mapKey} paints terrain run-length spans`);
    // Player & Enemy spawn diamonds painted
    const hasBlueSpawn = cv.ops.some(o => o[0] === 'fillRect' && o[1] === '#4ce6ff');
    const hasRedSpawn = cv.ops.some(o => o[0] === 'fillRect' && o[1] === '#ff584a');
    assert.ok(hasBlueSpawn && hasRedSpawn, `${mapKey} renders glowing blue & red spawn beacons`);
  }

  // River map specifically draws bridges & water
  const riverCv = makeMock2dCanvas();
  const riverData = renderTacticalMapPreview(riverCv, 'river');
  assert.ok(riverData.bridges.length >= 2, `river preview draws ${riverData.bridges.length} tactical bridges`);
  assert.ok(riverCv.ops.some(o => o[0] === 'fillRect' && o[1] === '#e8a852'), 'river preview highlights amber bridges');

  // Urban map renders neutral bunkers
  const urbanCv = makeMock2dCanvas();
  const urbanData = renderTacticalMapPreview(urbanCv, 'urban');
  assert.ok(urbanData.neutrals.some(n => n.type === 'bunker_civ'), 'urban preview includes neutral tactical bunkers');
});

test('V91: New Commander Prologue Spotlight banner DOM, unique IDs & EN i18n zero-CJK gate', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  for (const id of ['prologueSpotlight', 'prologueSpotTag', 'prologueSpotTitle', 'prologueSpotGo']) {
    assert.ok(ids.includes(id), `index.html contains #${id}`);
  }

  const zh = dict('zh');
  const en = dict('en');
  for (const k of ['prologueSpotTag', 'prologueSpotTitle', 'prologueSpotGo']) {
    assert.ok(zh[k], `ZH dict has ${k}`);
    assert.ok(en[k], `EN dict has ${k}`);
    assert.ok(!CJK.test(en[k]), `EN dict ${k} has zero CJK leaks`);
  }
});
