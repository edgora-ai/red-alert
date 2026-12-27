import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { UNITS, WEAPONS, HERO_SKILLS, GAME_MODES, TICK_RATE } from '../src/config.js';
import { unitFormationTier, computeFormationSlots } from '../src/sim/formation.js';
import { effectiveCooldown, applyDamage } from '../src/sim/combat.js';
import { castHeroSkill, aiUseHeroSkills } from '../src/sim/powers.js';
import { attachReplayRecorder, encodeReplayCode, decodeReplayCode, createReplayPlayer } from '../src/sim/replay.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { buildUnitModel } from '../src/render/models.js';
import { WEAPON_VFX } from '../src/render/weaponVfx.js';
import { EN_ITEMS, EN_HERO_SKILLS, translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { Input } from '../src/input/input.js';

function flatWorld(seed = 777) {
  const w = createMatch({ seed, map: 'standard', mode: GAME_MODES.classic }).world;
  w.credits.player = 20000;
  w.credits.enemy = 20000;
  return w;
}

test('computeFormationSlots 自动按前坦/中锋/后炮/空军分层，支持凹形包抄弧阵与绕障', () => {
  const w = flatWorld(101);
  // 清理测试演练区域为平地
  for (let y = 36; y <= 62; y++) {
    for (let x = 22; x <= 42; x++) w.tiles[w.idx(x, y)] = 0;
  }
  const army = [
    w.addUnit('player', 'mlrs', 26, 56),
    w.addUnit('player', 'sniper', 28, 56),
    w.addUnit('player', 'vanguard', 30, 56),
    w.addUnit('player', 'prism', 32, 56),
    w.addUnit('player', 'rifle', 34, 56),
    w.addUnit('player', 'titan', 27, 57),
    w.addUnit('player', 'cheetah', 31, 57),
    w.addUnit('player', 'tyrant', 35, 57),
    w.addUnit('player', 'gunship', 31, 58),
  ];

  assert.equal(unitFormationTier('titan'), 0);
  assert.equal(unitFormationTier('cheetah'), 0);
  assert.equal(unitFormationTier('vanguard'), 1);
  assert.equal(unitFormationTier('prism'), 1);
  assert.equal(unitFormationTier('mlrs'), 2);
  assert.equal(unitFormationTier('sniper'), 2);
  assert.equal(unitFormationTier('gunship'), 3);

  // 从左到右拉一条 8 格水平战线（部队在南侧 y=56，所以正面朝北 -y）
  const plan = computeFormationSlots(army, 28, 46, 36, 46, w, { arc: false });
  assert.equal(plan.slots.length, army.length);
  const byType = Object.fromEntries(plan.slots.map(s => [w.entities.get(s.id).type, s]));
  const fx = Math.cos(plan.facing), fy = Math.sin(plan.facing);
  const proj = s => s.x * fx + s.y * fy;

  // 前排重坦投影严格领先中排英雄/光棱，中排严格领先后排火箭炮/狙击手
  assert.ok(proj(byType.titan) > proj(byType.vanguard) + 1.0, 'front armor leads hero/mid row');
  assert.ok(proj(byType.vanguard) > proj(byType.mlrs) + 1.0, 'mid row leads rear artillery');
  assert.ok(proj(byType.cheetah) > proj(byType.sniper) + 2.0, 'front armor well ahead of sniper');

  // 所有地面槽位均不落在阻挡地形上
  for (const slot of plan.slots) {
    const u = w.entities.get(slot.id);
    if (!UNITS[u.type].fly) {
      assert.equal(w.isBlocked(Math.floor(slot.x), Math.floor(slot.y)), false);
    }
  }

  // 凹形包抄弧阵（arc=true）：两翼比中央更靠前
  const tanks = [];
  for (let i = 0; i < 5; i++) tanks.push(w.addUnit('player', 'cheetah', 26 + i * 2, 55));
  const arcPlan = computeFormationSlots(tanks, 25, 44, 39, 44, w, { arc: true });
  assert.equal(arcPlan.arc, true);
  const afx = Math.cos(arcPlan.facing), afy = Math.sin(arcPlan.facing);
  const aproj = s => s.x * afx + s.y * afy;
  const centerProj = aproj(arcPlan.slots[2]);
  const flankProj = (aproj(arcPlan.slots[0]) + aproj(arcPlan.slots[4])) / 2;
  assert.ok(flankProj > centerProj + 0.5, `concave flanks (${flankProj.toFixed(2)}) advance ahead of center (${centerProj.toFixed(2)})`);
});

test('cmdFormation 确定性展开、到位自动对齐阵型朝向，且 FW1 回放逐比特复现', () => {
  const seats = presetSeats(2, false, 'easy', false);
  const m1 = createMatch({ seed: 2424, map: 'plains', mode: GAME_MODES.classic, seats });
  const rec = attachReplayRecorder(m1, { modeKey: 'classic', map: 'plains', seed: 2424 });
  const w1 = m1.world;
  const u1 = w1.addUnit('player', 'cheetah', 20, 48);
  const u2 = w1.addUnit('player', 'prism', 21, 48);
  const u3 = w1.addUnit('player', 'mlrs', 22, 48);
  const ids = [u1.id, u2.id, u3.id];

  const ok = w1.issueCommand('player', {
    type: 'formation', ids, x0: 20, y0: 42, x1: 28, y1: 42, mode: 'move', arc: false, queued: false,
  });
  assert.equal(ok, true);
  const expectedFacing = u1.order.facing;
  assert.ok(Number.isFinite(expectedFacing));

  for (let i = 0; i < 240; i++) m1.tick();
  // 到位后朝向对齐阵型正面
  const angDiff = Math.abs(Math.atan2(Math.sin(u1.dir - expectedFacing), Math.cos(u1.dir - expectedFacing)));
  assert.ok(angDiff < 0.05, `expected unit facing aligned after arrival, diff=${angDiff}`);

  // 打包回放并解码复现（另起一场干净对局注入同样的初始三单位与同指令）
  const replay = rec.finalize();
  const code = encodeReplayCode(replay);
  const decoded = decodeReplayCode(code);
  assert.equal(decoded.commands.length, 1);
  assert.equal(decoded.commands[0][2].type, 'formation');

  const m2 = createMatch({ seed: 2424, map: 'plains', mode: GAME_MODES.classic, seats });
  const w2 = m2.world;
  const b1 = w2.addUnit('player', 'cheetah', 20, 48);
  const b2 = w2.addUnit('player', 'prism', 21, 48);
  const b3 = w2.addUnit('player', 'mlrs', 22, 48);
  w2.issueCommand('player', decoded.commands[0][2]);
  for (let i = 0; i < 240; i++) m2.tick();

  assert.equal(b1.x, u1.x);
  assert.equal(b1.y, u1.y);
  assert.equal(b1.dir, u1.dir);
  assert.equal(b2.x, u2.x);
  assert.equal(b3.y, u3.y);

  // 确保 createReplayPlayer 也能无错加载含 formation 指令的回放包
  const player = createReplayPlayer(decoded);
  assert.ok(player);
  player.step();
});

test('Input 右键拖拽实时生成 formationDrag 预览并下发 formation 指令，短按回落经典右键命令', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const listeners = [];
  const stubEl = {
    style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener(k, fn) { listeners.push([k, fn]); },
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  globalThis.document = { getElementById: () => stubEl };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const w = flatWorld(303);
    const u1 = w.addUnit('player', 'cheetah', 24, 48);
    const u2 = w.addUnit('player', 'mlrs', 25, 48);
    const game = { selection: new Set([u1.id, u2.id]), markers: [], paused: false };
    const cam = { x: 25, y: 48, dist: 24, yaw: 0 };
    const sound = { unlock() {}, play() {} };
    const renderer = { vw: 800, vh: 600, screenToTile: (sx, sy) => ({ x: 18 + sx / 40, y: 36 + sy / 40 }) };
    const input = new Input(game, stubEl, w, cam, sound, renderer);

    // 1) 右键拖拽 240px（6 格）→ 预览出现 → 松手下发 formation 并清空预览
    let issued = null;
    const origIssue = w.issueCommand.bind(w);
    w.issueCommand = (side, cmd) => { issued = cmd; return origIssue(side, cmd); };

    input.onDown({ button: 2, clientX: 200, clientY: 300, shiftKey: false, ctrlKey: false, altKey: true });
    assert.ok(input.rightDrag);
    input.onMove({ clientX: 440, clientY: 300, ctrlKey: false, altKey: true });
    assert.ok(game.formationDrag, 'formationDrag preview populated during drag');
    assert.equal(game.formationDrag.slots.length, 2);
    assert.equal(game.formationDrag.arc, true);

    input.onUp({ button: 2, clientX: 440, clientY: 300, shiftKey: false, ctrlKey: false, altKey: true });
    assert.equal(game.formationDrag, null);
    assert.equal(issued.type, 'formation');
    assert.equal(issued.arc, true);

    // 2) 短按右键（几乎无位移）→ 不触发阵型预览，直接走经典 move 命令
    issued = null;
    input.onDown({ button: 2, clientX: 280, clientY: 320, shiftKey: false, ctrlKey: false, altKey: false });
    input.onMove({ clientX: 284, clientY: 322, ctrlKey: false, altKey: false });
    assert.equal(game.formationDrag, null);
    input.onUp({ button: 2, clientX: 284, clientY: 322, shiftKey: false, ctrlKey: false, altKey: false });
    assert.equal(issued.type, 'move');
    input.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('阵营史诗英雄 vanguard / volkov 严格限编 1 名、阵营隔离、机甲决战自动空投', () => {
  const w = flatWorld(404);
  // 给双方建齐兵营 + 雷达
  w.addBuilding('player', 'barracks', 14, 16);
  w.addBuilding('player', 'radar', 18, 16);
  w.addBuilding('enemy', 'barracks', 74, 74);
  w.addBuilding('enemy', 'radar', 78, 74);

  // 阵营隔离：蓝军不能造红军英雄，红军不能造蓝军英雄
  assert.equal(w.canProduce('player', 'volkov').ok, false);
  assert.equal(w.canProduce('enemy', 'vanguard').ok, false);

  // Shift×5 强制钳制为 1 名
  assert.equal(w.cmdProduce('player', 'vanguard', 5), true);
  const pBarracks = w.buildingsOf('player').find(b => b.type === 'barracks');
  assert.equal(pBarracks.queue.filter(i => i === 'vanguard').length, 1);

  // 训练队列中禁止再排第 2 名
  const cQueued = w.canProduce('player', 'vanguard');
  assert.equal(cQueued.ok, false);
  assert.equal(cQueued.reason, '训练中（限编 1 名）');

  // 完成生产后在场期间禁止再排第 2 名，阵亡后恢复可造
  pBarracks.queue.length = 0;
  const hero = w.addUnit('player', 'vanguard', 20, 20);
  const cAlive = w.canProduce('player', 'vanguard');
  assert.equal(cAlive.ok, false);
  assert.equal(cAlive.reason, '已在场（限编 1 名）');
  hero.dead = true;
  assert.equal(w.canProduce('player', 'vanguard').ok, true);

  // 红军 volkov 同等限编校验
  assert.equal(w.cmdProduce('enemy', 'volkov', 5), true);
  const eBarracks = w.buildingsOf('enemy').find(b => b.type === 'barracks');
  assert.equal(eBarracks.queue.filter(i => i === 'volkov').length, 1);
  assert.equal(w.canProduce('enemy', 'volkov').ok, false);

  // 机甲决战模式开局为双阵营分别空投专属特种英雄
  const apexWorld = createMatch({ seed: 505, map: 'standard', mode: GAME_MODES.apex }).world;
  assert.ok(apexWorld.unitsOf('player').some(u => u.type === 'vanguard'), 'Allied gets Vanguard in Apex');
  assert.ok(apexWorld.unitsOf('enemy').some(u => u.type === 'volkov'), 'Soviet gets Volkov in Apex');
});

test('英雄被动战术光环（vanguard 攻速 +15% / volkov 承伤 -15%）精准生效且严格按 5.5 格判定', () => {
  const w = flatWorld(606);
  const vg = w.addUnit('player', 'vanguard', 30, 30);
  const nearAlly = w.addUnit('player', 'cheetah', 33, 30);
  const farAlly = w.addUnit('player', 'cheetah', 45, 30);
  const cannon = WEAPONS.cannon;
  const cdFar = effectiveCooldown(w, farAlly, cannon);
  const cdNear = effectiveCooldown(w, nearAlly, cannon);
  assert.equal(cdFar, cannon.cooldown);
  assert.equal(cdNear, Math.round(cannon.cooldown / UNITS.vanguard.auraFireRate));
  assert.ok(cdNear < cdFar, `Vanguard aura must speed up attack: ${cdNear} < ${cdFar}`);
  vg.dead = true;
  assert.equal(effectiveCooldown(w, nearAlly, cannon), cdFar);

  const vk = w.addUnit('enemy', 'volkov', 60, 60);
  const nearRed = w.addUnit('enemy', 'tyrant', 63, 60);
  const farRed = w.addUnit('enemy', 'tyrant', 75, 60);
  const shooter = w.addUnit('player', 'cheetah', 63, 55);
  const hpNear0 = nearRed.hp, hpFar0 = farRed.hp;
  applyDamage(w, nearRed, 100, 'shell', shooter, { noFlank: true });
  applyDamage(w, farRed, 100, 'shell', shooter, { noFlank: true });
  const dmgNear = hpNear0 - nearRed.hp;
  const dmgFar = hpFar0 - farRed.hp;
  assert.ok(Math.abs(dmgNear - dmgFar * UNITS.volkov.auraArmorMul) < 0.01,
    `Volkov aura must reduce damage by 15%: near=${dmgNear}, far=${dmgFar}`);
  assert.ok(vk && !vk.dead);
});

test('英雄主动终极技 [W]（光棱超载新星 / 高压磁暴风暴）与 AI 智能施放完整生效', () => {
  const w = flatWorld(707);
  // 1) 光棱指挥官「光棱超载新星」：高伤 + 1.2s 瘫痪 + 周围友军急救 + 4s 超频
  const vg = w.addUnit('player', 'vanguard', 40, 40);
  const hurtAlly = w.addUnit('player', 'cheetah', 42, 40);
  hurtAlly.hp = 150;
  const foe1 = w.addUnit('enemy', 'tyrant', 43, 40);
  const foe2 = w.addUnit('enemy', 'rifle', 40, 43);
  const hpFoe1 = foe1.hp;

  assert.equal(castHeroSkill(w, 'player', [vg.id]), true);
  assert.equal(vg.skillCd, HERO_SKILLS.vanguard.cooldown);
  assert.ok(foe1.hp < hpFoe1 - 150, 'Prism Nova deals heavy AoE damage');
  assert.ok(foe1.stun >= HERO_SKILLS.vanguard.stun, 'Prism Nova stuns enemy');
  assert.equal(foe2.dead, true, 'Prism Nova wipes light rifleman');
  assert.equal(hurtAlly.hp, 150 + HERO_SKILLS.vanguard.heal, 'Prism Nova heals nearby ally');
  assert.equal(hurtAlly.overclock, HERO_SKILLS.vanguard.overclockTicks, 'Prism Nova overclocks nearby ally');
  assert.ok(w.fx.some(f => f.type === 'prismNova'));

  // 2) 磁暴突击英雄「高压磁暴风暴」：最多 6 目标高伤落雷 + 1.8s 瘫痪 + 自身 3s 铁幕
  const vk = w.addUnit('enemy', 'volkov', 55, 55);
  const blueFoes = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    blueFoes.push(w.addUnit('player', 'tyrant', 55 + Math.cos(a) * 3.2, 55 + Math.sin(a) * 3.2));
  }
  assert.equal(castHeroSkill(w, 'enemy', [vk.id]), true);
  assert.equal(vk.skillCd, HERO_SKILLS.volkov.cooldown);
  assert.equal(vk.ironCurtain, HERO_SKILLS.volkov.shieldTicks, 'Tesla Storm grants 3s self Iron Curtain');
  const stunnedCount = blueFoes.filter(u => u.stun >= HERO_SKILLS.volkov.stun).length;
  assert.equal(stunnedCount, HERO_SKILLS.volkov.targets, 'Tesla Storm hits exactly up to 6 nearest targets');
  assert.ok(w.fx.some(f => f.type === 'teslaStorm'));

  // 3) AI 自动施放检验（Normal 难度）
  vk.skillCd = 0;
  w.tickCount = ((w.sides.enemy.slot ?? 1) * 9) % 45;
  aiUseHeroSkills(w, 'enemy', { incomeMul: 1.0 });
  assert.ok(vk.skillCd > 0, 'Normal AI auto-casts Volkov Tesla Storm when enemies are close');
});

test('3D 英雄动力甲模型、武器 VFX 与双语 EN 零中文残留契约校验', () => {
  for (const [type, side] of [['vanguard', 'player'], ['volkov', 'enemy']]) {
    const m = buildUnitModel(type, side);
    let meshes = 0;
    m.traverse(o => {
      if (!o.isMesh) return;
      meshes++;
      assert.ok(o.material, `${type} mesh must have valid material`);
    });
    assert.ok(meshes >= 18, `${type} CAD exosuit must be richly detailed (got ${meshes} meshes)`);
    assert.ok(Number.isFinite(m.userData.spin?.speed), `${type} spin.speed must be finite`);
    const box = new THREE.Box3().setFromObject(m);
    const sz = box.getSize(new THREE.Vector3());
    assert.ok(Number.isFinite(sz.x) && sz.y > 0.8 && sz.y < 3.0, `${type} bounding height finite & heroic: ${sz.y}`);
  }

  assert.ok(WEAPON_VFX.vanguardW && WEAPON_VFX.vanguardW.beamStyle === 'prism');
  assert.ok(WEAPON_VFX.volkovW && WEAPON_VFX.volkovW.beamStyle === 'tesla');

  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(EN_ITEMS.vanguard), false);
  assert.equal(cjk.test(EN_ITEMS.volkov), false);
  assert.equal(cjk.test(EN_HERO_SKILLS.vanguard.name), false);
  assert.equal(cjk.test(EN_HERO_SKILLS.vanguard.desc), false);
  assert.equal(cjk.test(EN_HERO_SKILLS.volkov.name), false);
  assert.equal(cjk.test(EN_HERO_SKILLS.volkov.desc), false);
  for (const zh of [
    '已在场（限编 1 名）',
    '训练中（限编 1 名）',
    '✦ 光棱超载新星!',
    '✦ 光棱超载新星 ×4',
    '⚡ 高压磁暴风暴!',
    '⚡ 高压磁暴风暴 ×6',
    '✦ 传奇英雄就位 · 光棱指挥官',
    '✦ 传奇英雄就位 · 磁暴突击英雄',
    '被动光环：周围友军攻速 +15% · [W] 光棱超载新星',
    '被动光环：周围友军减伤 15% · [W] 高压磁暴风暴',
  ]) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN translation leaked CJK for "${zh}" -> "${en}"`);
  }
});
