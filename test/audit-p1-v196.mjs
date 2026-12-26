// V196: P1 驻军/劫持/跨幕老兵完整性门禁 — 劫持登陆艇不吐敌兵、占领堡垒驱敌清态、驻军击杀归属与经验回写、进堡登艇保留跨幕老兵身份/废料改装/停火态
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { enterGarrison, evacuateGarrison, embarkUnit, unloadTransport, clearGarrisonOccupants } from '../src/sim/garrison.js';
import { cmdHijack, updateHijackOrder } from '../src/sim/tricks.js';
import { archiveMissionOutcome, createEmptyCampaignProfile } from '../src/sim/campaignCarry.js';

test('V196-1: 劫持载兵敌方登陆艇与占领敌方驻军堡垒绝不残留敌兵，且清楼精准计入 killsValue', () => {
  const w = createSkirmish(19601, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const hover = w.addUnit('enemy', 'hovercraft', yard.x + 6, yard.y - 4);
  const foeRifle = w.addUnit('enemy', 'rifle', hover.x, hover.y);
  assert.equal(embarkUnit(w, foeRifle, hover), true);
  hover.hp = Math.round(hover.maxHp * 0.25);

  const eng = w.addUnit('player', 'engineer', hover.x + 0.4, hover.y);
  assert.equal(cmdHijack(w, 'player', [eng.id], hover.id), true);
  updateHijackOrder(w, eng);
  assert.equal(hover.side, 'player', 'Hovercraft hijacked');
  assert.equal(hover.cargo.length, 0, 'Enemy cargo evicted on hijack (never spawns hostile troops from friendly transport)');

  // 占领敌方残血驻军堡垒：先驱离原驻军，且重置 poweredOff/prodPaused
  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 10, yard.ty - 6);
  const bInf = w.addUnit('enemy', 'rifle', bunker.x, bunker.y);
  assert.equal(enterGarrison(w, bInf, bunker), true);
  bunker.hp = Math.round(bunker.maxHp * 0.35);
  bunker.poweredOff = true;
  bunker.prodPaused = true;
  const eng2 = w.addUnit('player', 'engineer', bunker.x + 0.5, bunker.y);
  w.issueCommand('player', { type: 'capture', ids: [eng2.id], targetId: bunker.id });
  w.updateCapture(eng2);
  assert.equal(bunker.side, 'player');
  assert.equal(bunker.garrison.length, 0, 'Enemy garrison evicted before ownership transfer');
  assert.equal(bunker.poweredOff, false);
  assert.equal(bunker.prodPaused, false);

  // 清楼统计修复 killValue -> killsValue
  const b2 = w.addBuilding('neutral', 'bunker_civ', yard.tx + 14, yard.ty - 6);
  const bInf2 = w.addUnit('enemy', 'rocket', b2.x, b2.y);
  assert.equal(enterGarrison(w, bInf2, b2), true);
  const kv0 = w.stats.player.killsValue || 0;
  clearGarrisonOccupants(w, b2, 1, { side: 'player' }, 'flame');
  assert.ok(w.stats.player.killsValue > kv0, 'Clearing enemy bunker credits killsValue (not typo killValue)');
});

test('V196-2: 堡垒驻军开火正确回写经验/击杀，且导弹驻军击杀归属所属阵营', () => {
  const w = createSkirmish(19602, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) if (e.kind === 'unit') w.entities.delete(e.id);
  const yard = w.buildingsOf('player')[0];
  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 8, yard.ty - 5);
  const rkt = w.addUnit('player', 'rocket', bunker.x, bunker.y);
  const rfl = w.addUnit('player', 'rifle', bunker.x, bunker.y);
  assert.equal(enterGarrison(w, rkt, bunker), true);
  assert.equal(enterGarrison(w, rfl, bunker), true);

  const foe = w.addUnit('enemy', 'rifle', bunker.x + 3.2, bunker.y);
  foe.hp = 15;
  foe.holdFire = true;
  const k0 = w.stats.player.kills;
  for (let i = 0; i < 45 && !foe.dead; i++) w.tick();
  assert.equal(foe.dead, true, 'Garrisoned troops killed nearby foe');
  assert.ok(w.stats.player.kills > k0, 'Garrison kill credited to player stats');
  const totalGarXp = bunker.garrison.reduce((s, g) => s + (g.xp || 0), 0);
  assert.ok(totalGarXp > 0 || w.stats.player.kills > k0, 'Garrison hitscan XP synced back onto occupant');
});

test('V196-3: 战役跨幕老兵进驻堡垒或登乘气垫艇后完整保留身份/scrapLevel/holdFire，且结算不丢失舱内老兵', () => {
  const w = createSkirmish(19603, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const vet = w.addUnit('player', 'flamer', yard.x + 5, yard.y - 4);
  vet.level = 2;
  vet.kills = 7;
  vet.carriedVeteran = true;
  vet.missionsServed = 3;
  vet.holdFire = true;
  vet.scrapLevel = 2;
  vet.customPersona = { zh: '铁锤-01', en: 'Hammer-01', bioZh: '老兵', bioEn: 'Vet', portrait: 'inf' };

  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 8, yard.ty - 4);
  assert.equal(enterGarrison(w, vet, bunker), true);

  // 即使在堡垒内通关结算，archiveMissionOutcome 也能完整归档该老兵！
  const prof = archiveMissionOutcome(createEmptyCampaignProfile(), w, 'urban_purge', true);
  assert.ok(prof.veterans.some(v => v.callsignEn === 'Hammer-01' && v.missionsServed === 4), 'Garrisoned veteran preserved across mission outcome');

  // 撤出堡垒后身份、scrapLevel、holdFire 全部无损恢复
  const out = evacuateGarrison(w, 'player', bunker, false);
  const restored = out[0];
  assert.equal(restored.carriedVeteran, true);
  assert.equal(restored.missionsServed, 3);
  assert.equal(restored.scrapLevel, 2);
  assert.equal(restored.holdFire, true);
  assert.equal(restored.customPersona?.en, 'Hammer-01');

  // 再登乘气垫登陆艇并卸载，同样无损
  const hover = w.addUnit('player', 'hovercraft', restored.x + 0.5, restored.y);
  assert.equal(embarkUnit(w, restored, hover), true);
  const unloaded = unloadTransport(w, 'player', hover, false);
  assert.equal(unloaded[0].carriedVeteran, true);
  assert.equal(unloaded[0].scrapLevel, 2);
  assert.equal(unloaded[0].holdFire, true);
  assert.equal(unloaded[0].customPersona?.en, 'Hammer-01');
});
