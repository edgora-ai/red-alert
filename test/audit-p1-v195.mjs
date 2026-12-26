// V195: P1 战斗核修复门禁 — 强制炮击不炸坑/不误炸空军、烟雾即刻断锁、磁暴不覆盖长 EMP、凌霄 [W] 不自触发超导、MLRS 贴脸风筝不每帧清路
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, WEAPONS, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { splashDamage } from '../src/sim/combat.js';
import { deploySmoke } from '../src/sim/teamplay.js';
import { castHeroSkill } from '../src/sim/powers.js';

test('V195-1: 强制炮击轻武器不炸弹坑/不扫雷，且纯对地溅射 (canAir:false) 严禁误伤悬停空中旗舰', () => {
  const w = createSkirmish(19501, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const rifle = w.addUnit('player', 'rifle', yard.x + 4, yard.y - 4);
  const gx = rifle.x + 2.5, gy = rifle.y;
  w.craters = [];
  w.mines = [{ id: 1, side: 'enemy', x: gx, y: gy, armed: true, arm: 0, ttl: 5000 }];
  w.issueCommand('player', { type: 'forceFire', ids: [rifle.id], x: gx, y: gy });
  for (let i = 0; i < 20; i++) w.tick();
  assert.equal(w.craters.length, 0, '$150 rifleman force-fire must not spawn artillery craters');
  assert.equal(w.mines.length, 1, 'Rifle bullets must not sweep anti-tank mines');

  // 纯对地重炮 (mlrsW, canAir: false) 落点溅射绝不伤及头顶悬停的基洛夫飞艇
  const kirov = w.addUnit('enemy', 'kirov', gx, gy);
  const kHp0 = kirov.hp;
  splashDamage(w, gx, gy, { ...WEAPONS.mlrsW, dmg: 120, splash: 2.4 }, rifle, 'player');
  assert.equal(kirov.hp, kHp0, 'Ground-only splash (canAir:false) cannot damage airborne Kirov');
});

test('V195-2: 战术烟雾弹 [E] 立即解除远距敌军锁定，且 canEngage 阻断对烟内单位持续开火', () => {
  const w = createSkirmish(19502, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) if (e.kind === 'unit') w.entities.delete(e.id);
  const tank = w.addUnit('player', 'cheetah', 40, 48);
  const foe = w.addUnit('enemy', 'tyrant', 45.2, 48);
  foe.order = { type: 'attack' };
  foe.targetId = tank.id;
  assert.equal(deploySmoke(w, 'player', [tank.id]), true);
  assert.equal(foe.targetId, null, 'deploySmoke immediately breaks active enemy target lock beyond 2.6 tiles');

  // 即使强行重设 targetId，canEngage 也拒绝穿过烟幕远距开火
  foe.targetId = tank.id;
  const hp0 = tank.hp;
  for (let i = 0; i < 35; i++) w.tick();
  assert.equal(tank.hp, hp0, 'Enemy cannot fire through tactical smoke beyond visionDist');
});

test('V195-3: 磁暴短眩晕绝不覆盖 3.5s 长 EMP、凌霄 [W] 不自触发超导、MLRS 贴脸正常后撤风筝', () => {
  const w = createSkirmish(19503, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) if (e.kind === 'unit') w.entities.delete(e.id);
  const trooper = w.addUnit('enemy', 'tesla_trooper', 40, 48);
  const victim = w.addUnit('player', 'cheetah', 43, 48);
  victim.stun = TICK_RATE * 3.5; // 105 ticks
  trooper.order = { type: 'attack' };
  trooper.targetId = victim.id;
  for (let i = 0; i < 20; i++) w.tick();
  assert.ok(victim.stun > 70, `Tesla Trooper must not overwrite 3.5s EMP down to 0.6s (got ${victim.stun})`);

  // 凌霄 [W] 施放：目标仅受标准能量伤（不自触发 1.35× 超导与二次感生电弧）
  const w2 = createSkirmish(19504, 'plains', GAME_MODES.classic);
  for (const e of [...w2.entities.values()]) if (e.kind === 'unit') w2.entities.delete(e.id);
  const van = w2.addUnit('player', 'vanguard', 40, 48);
  const foeTank = w2.addUnit('enemy', 'tyrant', 42, 48);
  van.skillCd = 0;
  const foeHp0 = foeTank.hp;
  assert.equal(castHeroSkill(w2, 'player', [van.id]), true);
  const dealt = foeHp0 - foeTank.hp;
  assert.ok(dealt <= 200, `Vanguard [W] deals ~190 dmg without self-Superconduct 1.35x inflation (dealt=${dealt})`);

  // MLRS 贴脸风筝：进入 minRange 内后路径不被停步逻辑清零，能连续后撤拉开距离
  const w3 = createSkirmish(19505, 'plains', GAME_MODES.classic);
  for (const e of [...w3.entities.values()]) if (e.kind === 'unit') w3.entities.delete(e.id);
  const mlrs = w3.addUnit('player', 'mlrs', 45, 48);
  const charger = w3.addUnit('enemy', 'rifle', 46.5, 48);
  charger.holdFire = true;
  mlrs.order = { type: 'attackmove', x: 50, y: 48 };
  const x0 = mlrs.x;
  for (let i = 0; i < 30; i++) w3.tick();
  assert.ok(mlrs.x < x0 - 0.5, `MLRS kites backward away from close enemy (x0=${x0}, x=${mlrs.x.toFixed(2)})`);
});
