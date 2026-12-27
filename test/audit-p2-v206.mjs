import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSkirmish } from '../src/sim/world.js';
import { visibleToPlayer } from '../src/sim/visibility.js';
import { updateCombat } from '../src/sim/combat.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { buildHoverCardData } from '../src/render/ui.js';
import {
  computeEntityStatusChips, computeBuildingProdHud,
  computeHarvesterCargoFrac, computeTransportCargoFrac,
} from '../src/render/entityHud.js';
import { classifyMinimapBuildingGlyph, resolveMinimapHoverLabel } from '../src/render/minimap.js';
import { computeHoverRangeVisual } from '../src/render/tacticalUx.js';
import { resultTable } from '../src/render/scoreboard.js';
import { importCommanderProfile, exportCommanderProfile } from '../src/progression.js';
import { GAME_MODES } from '../src/config.js';

test('V206-1: 跨层战争迷雾与隐形隐私矩阵（Sim / 3D HUD / 小地图 / 悬停侦察卡 / 射程预览全层零泄密）', () => {
  const w = createSkirmish(20601, 'river', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // 放置在远离己方开局出生部队的空旷中场，确保仅有 allyTank 提供 4.2 格（>2.6 反隐半径）视野
  const allyTank = w.addUnit('player', 'cheetah', 42, 42);
  const cloakedSniper = w.addUnit('enemy', 'sniper', 46.2, 42);
  const cloakedMirage = w.addUnit('enemy', 'mirage', 46.4, 43.0);
  cloakedSniper.cloak = 0;
  cloakedMirage.cloak = 0;
  w.updateFog();

  allyTank.cooldown = 0;
  allyTank.targetId = null;
  updateCombat(w, allyTank);
  assert.equal(allyTank.targetId, null, '隐形狙击手与幻影不得被自动索敌锁定');
  for (const foe of [cloakedSniper, cloakedMirage]) {
    assert.equal(visibleToPlayer(w, foe), false, `${foe.type} 隐形态不得被 visibleToPlayer 泄露`);
    assert.equal(foe.hp, foe.maxHp, `${foe.type} 隐形态不得在未探测时遭到自动开火`);
    assert.equal(w.cmdAttack('player', [allyTank.id], foe.id), false, `${foe.type} 隐形态严禁被手操强点锁定`);
    assert.equal(buildHoverCardData(w, foe, true), null, `${foe.type} 隐形态严禁弹出悬停侦察卡`);
    assert.equal(computeHoverRangeVisual(w, foe), null, `${foe.type} 隐形态严禁绘制射程圈`);
  }

  // 2) 可见敌方建筑与后勤单位的内部状态（断电、暂挂、产线队列、载矿、载员）绝不跨阵营泄密
  const enemyFac = w.addBuilding('enemy', 'factory', yard.tx + 5, yard.ty);
  enemyFac.poweredOff = true;
  enemyFac.prodPaused = true;
  enemyFac.queue = ['apoc', 'tyrant'];
  enemyFac.progress = 90;
  const enemyHarv = w.addUnit('enemy', 'harvester', yard.x + 4, yard.y + 2);
  enemyHarv.load = 650;
  const enemyHover = w.addUnit('enemy', 'hovercraft', yard.x + 4, yard.y + 3);
  enemyHover.cargo = [{ type: 'rifle', hp: 100, maxHp: 100, side: 'enemy' }];
  w.updateFog();

  assert.equal(computeBuildingProdHud(w, enemyFac), null, '3D 产线进度条不得泄露敌方队列');
  assert.equal(computeEntityStatusChips(w, enemyFac, true).some(c => /OFF|HOLD/.test(c.text)), false, '3D 状态微章不得泄露敌方断电/暂挂');
  assert.equal(classifyMinimapBuildingGlyph(w, enemyFac), 'standard', '小地图图元不得泄露敌方断电/暂挂');
  assert.equal(computeHarvesterCargoFrac(w, enemyHarv), null, '3D 载矿副条不得泄露敌方矿车矿量');
  assert.equal(computeTransportCargoFrac(w, enemyHover), null, '3D 载员副条不得泄露敌方登陆艇载员');
  const enemyCard = buildHoverCardData(w, enemyFac, true);
  assert.ok(enemyCard && !enemyCard.tags.some(t => /Powered Off|On Hold/i.test(t.text)), '悬停卡不得泄露敌方断电/暂挂');
  const mmLbl = resolveMinimapHoverLabel(w, enemyFac.x, enemyFac.y, true);
  assert.ok(!mmLbl || !/OFF|HOLD|Apocalypse/i.test(mmLbl.text || ''), '小地图悬停标签不得泄露敌方内部产线');

  // 3) 开启全图观战（observerVision=null）可正常查看双方内部状态；切至 player 分视角仍保护敌方隐私
  w.spectating = true;
  w.observerVision = null;
  assert.ok(computeBuildingProdHud(w, enemyFac) !== null, '全图上帝观战可见双方产线');
  w.observerVision = 'player';
  assert.equal(computeBuildingProdHud(w, enemyFac), null, '[V] 切至蓝军分视角观战必须严守战争迷雾');
});

test('V206-2: 不可信外部输入与 XSS 模糊测试矩阵（Scoreboard / Profile Import / LAN Lobby / Main DOM Sinks）', () => {
  const payload = '<img src=x onerror=alert(1)>"\'<script>evil()</script>';
  const w = createSkirmish(20602, 'standard', GAME_MODES.classic);
  w.sides.player.name = payload;
  w.sides.enemy.name = payload;
  w.winner = 1;
  const html = resultTable(w, 'army');
  assert.ok(!html.includes('<img src=x') && !html.includes('<script>evil()'), '结算战报 HTML 必须转义所有玩家/席位名称');
  assert.ok(html.includes('&lt;img'), '恶意标签应被安全转义为文本实体');

  // Profile 导入导出抗畸形与超长输入
  const memStore = new Map();
  const fakeStorage = {
    getItem: k => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => { memStore.set(k, String(v)); },
    removeItem: k => { memStore.delete(k); },
  };
  const validCode = exportCommanderProfile(fakeStorage);
  assert.equal(importCommanderProfile(validCode, fakeStorage).ok, true);
  assert.equal(importCommanderProfile('FWP_PROF1_!!!notbase64!!!', fakeStorage).ok, false, '畸形档案码安全拒绝');
  assert.equal(importCommanderProfile('<script>alert(1)</script>', fakeStorage).ok, false, 'XSS 文本作为档案码安全拒绝');
  assert.equal(importCommanderProfile('', fakeStorage).ok, false, '空档案码安全拒绝');

  // 静态防回归校验：lanLobby / app 弹窗危险渲染口均使用转义函数
  const lanSrc = fs.readFileSync(new URL('../src/render/lanLobby.js', import.meta.url), 'utf8');
  const careerSrc = fs.readFileSync(new URL('../src/app/careerAndKeybinds.js', import.meta.url), 'utf8');
  assert.ok(lanSrc.includes('function esc(') && !lanSrc.includes('innerHTML = `${'), 'lanLobby 使用统一转义');
  assert.ok(careerSrc.includes("const esc = s => String(s).replace(/[&<>\"']/g"), 'career/dossier 弹窗使用 esc 转义');
});

test('V206-3: 跨系统确定性长帧回归（极地暴风雪 + 生产 + 自修自动停机 + 战斗双实例哈希 100% 一致）', () => {
  const runSim = () => {
    const w = createSkirmish(20603, 'arctic', GAME_MODES.classic);
    const yard = w.buildingsOf('player').find(b => b.type === 'yard');
    const fac = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
    fac.hp = fac.maxHp - 5;
    fac.repairSelf = true;
    w.cmdProduce('player', 'cheetah', 2);
    for (let t = 0; t < 180; t++) w.tick();
    assert.equal(fac.repairSelf, false, '180 tick 后受损建筑修满并自动关闭 repairSelf');
    return computeWorldHash(w);
  };
  const h1 = runSim();
  const h2 = runSim();
  assert.equal(h1, h2, `双独立仿真实例 180 tick 后世界哈希必须 100% 一致 (${h1} vs ${h2})`);
});
