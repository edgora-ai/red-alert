import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, T, TICK_RATE, UNITS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { Commander } from '../src/sim/ai.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { collapseBridge } from '../src/sim/terrainOps.js';
import { pickTacticalChoice } from '../src/sim/rewards.js';
import { applySubFactionDoctrine, castDoctrineProtocol } from '../src/sim/doctrines.js';
import { enterGarrison, evacuateGarrison } from '../src/sim/garrison.js';
import { applySurvivalPerk, onSurvivalKill } from '../src/sim/survival.js';
import { deployCarriedVeterans } from '../src/sim/campaignCarry.js';
import { normalizeAgentAction, observeWorldForSide } from '../src/sim/agentProtocol.js';
import { decideDemoBotActions } from '../server/arena/arenaDemoBot.mjs';
import { contestRift, castRiftSkill } from '../src/sim/rift.js';
import { refreshAiIntel } from '../src/sim/visibility.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { dict, setLang } from '../src/i18n/i18n.js';
import { DramaHUD } from '../src/ui/drama.js';
import { onKey } from '../src/input/hotkeyRouter.js';
import { forEachInRadius } from '../src/sim/spatial.js';

test('W3 P0-1: Neutral Landmark Domination uses real 90s elapsed ticks, resets when <3 landmarks, and survives snapshot', () => {
  const m = createMatch({ seed: 8301, map: 'standard', mode: GAME_MODES.neutral });
  const w = m.world;
  const landmarks = [...w.entities.values()].filter(e => e.kind === 'building' && ['outpost', 'derrick', 'uplink', 'hospital'].includes(e.type));
  assert.ok(landmarks.length >= 3);
  for (const lm of landmarks) lm.side = 'player';
  w.checkWinner();
  assert.equal(w.landmarkDom?.team, 'player');
  w.tickCount += 45 * TICK_RATE;
  w.checkWinner();
  assert.equal(w.winner, null);
  assert.equal(w.landmarkDom.ticks, 45 * TICK_RATE);

  // Snapshot preserves landmarkDom progress
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap).match;
  assert.equal(restored.world.landmarkDom?.ticks, 45 * TICK_RATE);

  // Destroying landmarks below 3 clears landmarkDom cleanly instead of freezing
  const rLms = [...restored.world.entities.values()].filter(e => e.kind === 'building' && ['outpost', 'derrick', 'uplink', 'hospital'].includes(e.type));
  for (let i = 0; i < rLms.length - 2; i++) rLms[i].dead = true;
  restored.world.checkWinner();
  assert.equal(restored.world.landmarkDom, null);

  // Holding 90 real seconds at 1Hz checkWinner cadence wins cleanly
  w.tickCount += 45 * TICK_RATE;
  w.checkWinner();
  assert.equal(w.winner, 'player');
  assert.equal(w.winReason, '地标霸权');
});

test('W3 P0-2 & P0-3: Act I bridge collapse rescue + Guardian bridge repair work & prism_overdrive building overclock expires', () => {
  const m = createMatch({ seed: 8302, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  const w = m.world;
  assert.ok(w.bridges?.length >= 2);
  for (const br of w.bridges) collapseBridge(w, br, 'enemy');
  assert.ok(w.bridges.every(b => b.broken));
  m.campaign.tick();
  assert.ok(w.unitsOf('player').some(u => u.type === 'hovercraft'), 'Emergency hovercraft spawns when all Act I bridges break');
  assert.ok(w.unitsOf('player').some(u => u.type === 'engineer'), 'Emergency engineer spawns when all Act I bridges break');

  // Guardian choice repairs broken Act I bridges using real repairBridge()
  w.rewards.pendingChoice = {
    title: 'test',
    options: [{ id: 'guardian_shield', name: 'G' }],
  };
  const vBefore = w.terrainVersion;
  pickTacticalChoice(w, 'player', 'guardian_shield');
  assert.ok(w.bridges.every(b => !b.broken), 'guardian_shield repairs all broken Act I bridges');
  assert.ok(w.terrainVersion > vBefore, 'terrainVersion increments when bridges are repaired');

  // P0-3: prism_overdrive building overclock decrements and expires (not permanent!)
  const pm = createMatch({ seed: 8303, map: 'standard', mode: GAME_MODES.classic });
  const pw = pm.world;
  applySubFactionDoctrine(pw, 'player', 'prism_div');
  const pt = pw.addBuilding('player', 'prism_tower', 24, 24);
  pw.doctrineCd.player = 0;
  castDoctrineProtocol(pw, 'player');
  assert.ok((pt.overclock || 0) > 0, 'prism_overdrive applies overclock to prism_tower');
  const dur = pt.overclock;
  for (let i = 0; i < dur + 2; i++) pw.tick();
  assert.equal(pt.overclock, 0, 'Building overclock decrements cleanly to 0');
});

test('W3 P1-1..P1-9: Agent schema commands, DemoBot strikes/VIPs, Rift Echo Slash, Fair AI fog, Garrison spatial & Swarm HP', () => {
  const m = createMatch({ seed: 8304, map: 'urban', mode: GAME_MODES.classic });
  const w = m.world;
  const pwr = w.addBuilding('player', 'radar', 20, 20);
  const tur = w.addBuilding('player', 'laser', 22, 22);
  const bkr = [...w.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ')
    || w.addBuilding('neutral', 'bunker_civ', 46, 46);
  const foe = w.addUnit('enemy', 'cheetah', 24, 22);
  const inf = w.addUnit('player', 'rifle', bkr.x + 1, bkr.y);
  inf._assignedPersona = { zh: '测试班长', en: 'Sgt. Test' };
  assert.equal(enterGarrison(w, inf, bkr), true);

  // P1-2: All 5 newly fixed Agent commands normalize cleanly
  assert.equal(normalizeAgentAction(w, 'player', { type: 'powerToggle', id: pwr.id }).cmd?.type, 'togglePower');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'turretFocus', id: tur.id, targetId: foe.id }).cmd?.type, 'turretFocus');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'evacuate', id: bkr.id }).cmd?.type, 'evacuate');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'pickChoice', choiceId: 'guardian_shield' }).cmd?.id, 'guardian_shield');
  const hc = w.addUnit('player', 'hovercraft', 30, 30);
  assert.equal(normalizeAgentAction(w, 'player', { type: 'unload', id: hc.id }).cmd?.type, 'evacuate');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'unload', id: hc.id, x: 31, y: 30 }).cmd?.type, 'unloadAt');

  // P1-7: Garrison evacuate preserves _assignedPersona and does NOT double-index in _spatial
  w.tick(); // rebuilds _spatial for current tick
  const out = evacuateGarrison(w, 'player', bkr);
  assert.equal(out.length, 1);
  assert.equal(out[0]._assignedPersona?.zh, '测试班长');
  let seenCount = 0;
  forEachInRadius(w, out[0].x, out[0].y, 2, e => { if (e === out[0]) seenCount++; });
  assert.equal(seenCount, 1, 'Evacuated unit is indexed strictly once in _spatial');

  // P1-3: observeWorldForSide exports incomingStrikes & Demo Bot scatters + keeps low VIP excluded
  w.strikes.push({ side: 'enemy', kind: 'nuke', x: hc.x, y: hc.y, t: 60 });
  const obs = observeWorldForSide(w, 'player');
  assert.equal(obs.incomingStrikes.length, 1);
  assert.equal(obs.incomingStrikes[0].hostile, true);
  const mem = {};
  const titan = w.addUnit('player', 'titan', 25, 25);
  titan.hp = titan.maxHp * 0.2;
  const obs2 = observeWorldForSide(w, 'player');
  const botRes = decideDemoBotActions(obs2, mem);
  assert.ok(botRes.actions.some(a => a.type === 'scatter'), 'Demo Bot scatters from hostile incomingStrikes');
  // Next cycle 45 ticks later (within 75-tick retreat cooldown): titan MUST remain excluded from attackmove
  obs2.tick += 45;
  obs2.activeObjective = { x: 48, y: 48, reward: 'credits' };
  const botRes2 = decideDemoBotActions(obs2, mem);
  for (const act of botRes2.actions) {
    if (act.type === 'attackmove' && Array.isArray(act.ids)) {
      assert.ok(!act.ids.includes(titan.id), 'Retreating VIP stays excluded from attackmove on subsequent ticks');
      assert.ok(act.ids.length > 0, 'Demo Bot never emits attackmove with empty ids[]');
    }
  }

  // P1-4: Rift Blink sets anchor.at so AI Echo Slash recall triggers cleanly
  const rm = createMatch({ seed: 8305, map: 'standard', mode: GAME_MODES.rift });
  const rw = rm.world;
  rw.tickCount = 200;
  const pilot = rw.rift.pilots.enemy.unit;
  assert.ok(castRiftSkill(rw, 'enemy', { type: 'blink', x: pilot.x + 2, y: pilot.y }));
  assert.equal(pilot.anchor?.at, 200, 'Blink records anchor.at tick');
  pilot.field = { until: rw.tickCount + 90, charge: 0 };
  rw.tickCount += 25;
  rw.addUnit('player', 'cheetah', pilot.anchor.x, pilot.anchor.y);
  contestRift(rw, 'enemy', 1);
  assert.equal(pilot.anchor, null, 'Normal+ Rift AI triggers Echo Slash recall when field is active');

  // P1-5: Normal AI pickSuperTarget respects fair fog & remembers scouted buildings via refreshAiIntel
  const fm = createMatch({ seed: 8306, map: 'standard', mode: GAME_MODES.classic });
  const fw = fm.world;
  const normalAi = new Commander(fw, 'enemy', 'normal');
  assert.equal(normalAi.pickSuperTarget(), null, 'Normal AI does not map-hack unscouted base with superweapon');
  const pYard = fw.buildingsOf('player')[0];
  const scout = fw.addUnit('enemy', 'cheetah', pYard.x + 2, pYard.y);
  fw.tickCount++;
  refreshAiIntel(fw, 'enemy');
  scout.dead = true; fw.entities.delete(scout.id);
  fw.tickCount++;
  assert.ok(normalAi.pickSuperTarget(), 'Scouted enemy base stays remembered in world._aiIntel after scout leaves');

  // P1-8: Swarm 4pc hatched drone gets 1.35x HP once (not 1.8225x)
  const sm = createMatch({ seed: 8307, map: 'standard', mode: GAME_MODES.survival });
  const sw = sm.world;
  for (const p of ['perk_speed', 'perk_repair', 'perk_drone_hatch', 'perk_auto_reinforce']) {
    applySurvivalPerk(sw, 'player', p);
  }
  const beforeIds = new Set(sw.unitsOf('player').map(u => u.id));
  const dummyFoe = sw.addUnit('enemy', 'rifle', 40, 40);
  onSurvivalKill(sw, dummyFoe, sw.unitsOf('player')[0]);
  onSurvivalKill(sw, dummyFoe, sw.unitsOf('player')[0]);
  const hatched = sw.unitsOf('player').find(u => !beforeIds.has(u.id) && (u.type === 'ghost' || u.type === 'reaper'));
  assert.ok(hatched, 'Swarm 2pc hatches drone every 2 kills');
  const expectedHp = Math.round(UNITS[hatched.type].hp * 1.35);
  assert.equal(hatched.maxHp, expectedHp, 'Swarm 4pc hatched drone HP multiplied once (1.35x), not twice (1.8225x)');

  // P1-9: deployCarriedVeterans reserves KIA memorial names in _usedPersonaNames
  const cw = createMatch({ seed: 8308, map: 'standard', mode: GAME_MODES.classic }).world;
  deployCarriedVeterans(cw, {
    veterans: [],
    memorial: [{ callsignZh: '林致远班长', callsignEn: 'Sgt. Lin' }],
  }, (world, side, type, x, y) => world.addUnit(side, type, x, y), 20, 20);
  assert.ok(cw._usedPersonaNames?.has('林致远班长'), 'Fallen memorial names are reserved to prevent KIA resurrection');
});

test('W3 Subagent 2 Fixes: WebGL2 <=15 terrain samplers, Space+Drag pan, Drama queue guard, EN survival sets & CSS broadcast', () => {
  // P0 #1: terrain.js main terrain shader packs roughness into 1 uRoughPack & drops redundant uRockNormal (<= 15 samplers!)
  const terrSrc = fs.readFileSync('src/render/terrain.js', 'utf8');
  const terrainFragBlock = terrSrc.slice(terrSrc.indexOf('shader.fragmentShader = shader.fragmentShader'), terrSrc.indexOf('#include <map_fragment>'));
  const samplers = [...terrainFragBlock.matchAll(/uniform\s+sampler2D\s+([^;]+);/g)]
    .flatMap(m => m[1].split(',').map(s => s.trim()).filter(Boolean));
  assert.ok(samplers.length <= 12, `terrain fragment shader custom samplers (${samplers.length}) + 3 Three.js built-ins must stay <= 15 (WebGL2 limit 16)`);
  assert.ok(terrSrc.includes('uRoughPack'), 'terrain.js uses RGBA-packed uRoughPack');
  assert.ok(terrSrc.includes('sampleNormalLayer'), 'terrain.js counter-rotates blended normal-map octave');

  // P1 #2: Space keydown tracks keys.has(' ') without firing alert jump until keyup (and skips jump if Space-panned!)
  const cam = { x: 10, y: 10 };
  const inp = {
    world: { alerts: [{ x: 80, y: 80, side: 'player' }], localSide: 'player', spectating: false, replaying: false, allied: () => true, sides: { player: {} } },
    game: { started: true, paused: false },
    cam,
    keys: new Set(),
    sound: { unlock() {} },
    selectedUnits: () => [],
    selectedBuildings: () => [],
    updateCursorState() {},
  };
  onKey(inp, { key: ' ', preventDefault() {} }, true);
  assert.equal(inp.keys.has(' '), true, 'Space keydown populates inp.keys for Space+Left-Drag pan');
  assert.equal(cam.x, 10, 'Space keydown does not immediately jump camera before drag check');
  inp._spacePanned = true;
  onKey(inp, { key: ' ' }, false);
  assert.equal(cam.x, 10, 'Releasing Space after Space+Drag pan suppresses alert jump');
  onKey(inp, { key: ' ', preventDefault() {} }, true);
  onKey(inp, { key: ' ' }, false);
  assert.equal(cam.x, 80, 'Tapping Space without panning jumps camera to alert hotspot on keyup');

  // P1 #6: DramaHUD 4th low-pri banner never overwrites active high-pri danger alert
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const bannerEl = { hidden: true, className: '' };
    const bannerTitleEl = { textContent: '' };
    const bannerSubEl = { textContent: '' };
    const hud = new DramaHUD();
    hud.bannerEl = bannerEl; hud.bannerTitleEl = bannerTitleEl; hud.bannerSubEl = bannerSubEl;
    hud.showBanner('danger', 'CRITICAL ALERT', 'sub', 5);
    for (let i = 0; i < 5; i++) hud.showBanner('info', `Low #${i}`, '', 3);
    assert.equal(bannerTitleEl.textContent, 'CRITICAL ALERT', '4th+ low-pri banner must not overwrite active danger banner');
    assert.equal(hud._bannerQueue.length, 3, 'Low-pri banner queue stays capped at 3');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }

  // P1 #10: EN survival set floating text & urban_clear Act III
  for (const s of ['🔥 焦土爆破 2/4 套装激活!', '⚡ 连锁光棱 4/4 终极共鸣!', '🐝 机械蜂群 2/4 套装激活!', '🛰 轨道终局 4/4 终极共鸣!']) {
    const en = translateZhToEn(s);
    assert.ok(!/[\u4e00-\u9fff]/.test(en), `Survival set text "${s}" translates cleanly to EN: "${en}"`);
  }
  setLang('zh');
  assert.ok(dict().medals.urban_clear[1].includes('第 III 幕'), 'ZH urban_clear medal says Act III');
  setLang('en');
  assert.ok(dict().medals.urban_clear[1].includes('Act III'), 'EN urban_clear medal says Act III');
  setLang('zh');

  // P1 #3 & P1 #4: Broadcast #main 100% height & 720p square minimap
  const battleCss = fs.readFileSync('css/battle.css', 'utf8');
  assert.ok(battleCss.includes('body.arena-broadcast #main { height: 100% !important; }'), 'Broadcast mode expands #main to 100% height');
  assert.ok(battleCss.includes('#minimap { width: 158px !important; height: 158px !important; }'), '720p media query keeps #minimap square');
});
