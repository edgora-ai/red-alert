// PR #12 三幕剧情战役引擎（纯模拟层，零 DOM、严格确定性）
// 第 I 幕《晨雾桥头》 / 第 II 幕《黑曜石核灾》 / 第 III 幕《天基终局》
// 驱动阶段目标、EVA 战术剧情播报、轨道/空降援军演出与高潮天象联动。

import { BUILDINGS, T, TICK_RATE, UNITS } from '../config.js';

function canFootprint(world, def, tx, ty) {
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!world.inBounds(x, y)) return false;
      const idx = world.idx(x, y);
      if (world.tiles[idx] !== T.GRASS) return false;
      if (world.ore[idx] > 0) return false;
      if (world.bgrid[idx] !== -1) return false;
    }
  }
  return world.unitsInFootprint(tx, ty, def.w, def.h).length === 0;
}

function addBuildingNear(world, side, type, cx, cy) {
  const def = BUILDINGS[type];
  if (!def) return null;
  const bx = Math.round(cx - def.w / 2), by = Math.round(cy - def.h / 2);
  for (let r = 0; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = bx + dx, ty = by + dy;
        if (canFootprint(world, def, tx, ty)) return world.addBuilding(side, type, tx, ty);
      }
    }
  }
  return null;
}

function tileHasUnit(world, tx, ty) {
  for (const e of world.entities.values()) {
    if (e.kind === 'unit' && !e.dead && Math.floor(e.x) === tx && Math.floor(e.y) === ty) return true;
  }
  return false;
}

function addUnitNear(world, side, type, x, y) {
  const fly = !!UNITS[type]?.fly;
  const bx = Math.max(1, Math.min(world.w - 2, Math.floor(x)));
  const by = Math.max(1, Math.min(world.h - 2, Math.floor(y)));
  for (let r = 0; r <= 10; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = bx + dx, ty = by + dy;
        if (!world.inBounds(tx, ty)) continue;
        if (!fly && world.isBlocked(tx, ty)) continue;
        if (tileHasUnit(world, tx, ty)) continue;
        return world.addUnit(side, type, tx + 0.5, ty + 0.5);
      }
    }
  }
  return null;
}

export const CAMPAIGN_MISSIONS = {
  bridge_hold: {
    id: 'bridge_hold',
    act: '第 I 幕',
    name: '晨雾桥头',
    map: 'river',
    seed: 2333,
    difficulty: 'normal',
    tod: 'dawn',
    weather: 'mist',
    fund: 6500,
    desc: '晨雾弥漫的大河要冲，死守双桥顶住红军装甲先锋，等待盟军空降援军后渡桥反攻！',
    stages: [
      '守住河谷双桥，击退红军先锋装甲突击',
      '援军已空降就位！全军渡桥反攻并摧毁敌方指挥部',
    ],
  },
  obsidian_core: {
    id: 'obsidian_core',
    act: '第 II 幕',
    name: '黑曜石核灾',
    map: 'maze',
    seed: 4412,
    difficulty: 'normal',
    tod: 'dusk',
    weather: 'rain',
    fund: 8000,
    desc: '雷暴倾盆的玄武峡谷，率领泰坦与光棱精锐突袭红军磁暴防线，引爆敌方核电站！',
    stages: [
      '突入玄武峡谷，摧毁敌方全部核电站瓦解磁暴电网',
      '核电殉爆成功！乘胜荡平红军峡谷主基地',
    ],
  },
  orbital_endgame: {
    id: 'orbital_endgame',
    act: '第 III 幕',
    name: '天基终局',
    map: 'plains',
    seed: 8821,
    difficulty: 'hard',
    tod: 'night',
    weather: 'clear',
    fund: 12000,
    desc: '夜战决战平原！统率泰坦、极光与浮空炮艇舰队，在天基离子炮与战术核弹交锋中击溃陨星航母编队！',
    stages: [
      '迎战红军空天旗舰编队，摧毁空天航母「陨星」与基洛夫',
      '破晓降临！与轨道增援机甲汇合，发动最终总攻',
    ],
  },
};

export const CAMPAIGN_ORDER = ['bridge_hold', 'obsidian_core', 'orbital_endgame'];

function spawnDropUnit(world, side, type, x, y, usePod = false) {
  const u = addUnitNear(world, side, type, x, y);
  if (!u) return null;
  if (usePod) {
    u.dropPod = u.maxDropPod = 26;
    world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.0, ttl: 20, max: 20 });
  } else {
    u.drop = u.maxDrop = 34;
    world.fx.push({ type: 'paradrop', x: u.x, y: u.y, r: 2.2, ttl: 18, max: 18 });
  }
  return u;
}

export class CampaignDirector {
  constructor(world, missionId = 'bridge_hold') {
    this.world = world;
    this.mission = CAMPAIGN_MISSIONS[missionId] ?? CAMPAIGN_MISSIONS.bridge_hold;
    this.stage = 0;
    this.beats = new Set();
    this.initEnemyNpowers = 0;
    this.setup();
  }

  setStage(idx) {
    this.stage = Math.min(idx, this.mission.stages.length - 1);
    const objective = this.mission.stages[this.stage];
    this.world.campaignState = {
      missionId: this.mission.id,
      act: this.mission.act,
      name: this.mission.name,
      stage: this.stage + 1,
      total: this.mission.stages.length,
      objective,
    };
    this.world.events.push({
      type: 'objective',
      act: this.mission.act,
      name: this.mission.name,
      stage: this.stage + 1,
      total: this.mission.stages.length,
      text: objective,
    });
  }

  eva(speaker, callsign, tone, title, text) {
    this.world.events.push({ type: 'eva', speaker, callsign, tone, title, text });
  }

  banner(level, title, sub) {
    this.world.events.push({ type: 'dramaBanner', level, title, sub });
  }

  setup() {
    const w = this.world;
    const m = this.mission;
    const pYard = w.buildingsOf('player')[0];
    const eYard = w.buildingsOf('enemy')[0];
    const px = pYard?.x ?? 18, py = pYard?.y ?? 78;
    const ex = eYard?.x ?? 78, ey = eYard?.y ?? 18;

    if (m.id === 'bridge_hold') {
      // 我方南岸前沿防守编队 + 快速成型基础建筑
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
      const bridgeX = w.bridges?.[0]?.x ?? 20.5;
      for (const [t, dx, dy] of [
        ['cheetah', -1.8, 8.5], ['cheetah', 1.6, 8.8], ['hunter', 0, 10.2],
        ['rifle', -2.8, 7.6], ['rifle', 2.8, 7.6], ['rocket', 0.4, 7.4],
      ]) {
        addUnitNear(w, 'player', t, bridgeX + dx, 48 + dy);
      }
      // 敌方北岸先头部队直扑西桥
      const spear = [
        ['tyrant', -1.4, -9.5], ['tyrant', 1.5, -10.0],
        ['cheetah', -2.5, -11.5], ['hunter', 2.2, -11.5], ['rifle', 0, -12.0],
      ];
      const spearIds = [];
      for (const [t, dx, dy] of spear) {
        const u = addUnitNear(w, 'enemy', t, bridgeX + dx, 48 + dy);
        if (u) spearIds.push(u.id);
      }
      w.issueCommand('enemy', { type: 'attackmove', ids: spearIds, x: bridgeX, y: 58 });
      this.eva('eva', 'EVA · 战术情报中枢', 'ally', `${m.act}《${m.name}》`,
        '指挥官，侦测到红军重装先锋正从北岸扑向河谷双桥！务必稳住桥头阵地，盟军轨道援军正在调遣途中。');
    } else if (m.id === 'obsidian_core') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'factory', px + 4, py + 2);
      addBuildingNear(w, 'player', 'radar', px + 2, py - 4);
      const t = addUnitNear(w, 'player', 'titan', px + 6, py - 5);
      if (t) w.addXp(t, 260); // 老兵泰坦带队
      for (const [uType, dx, dy] of [['prism', 8, -4], ['prism', 7, -6], ['mirage', 9, -5], ['mirage', 5, -7], ['cheetah', 6, -3], ['engineer', 4, -5]]) {
        addUnitNear(w, 'player', uType, px + dx, py + dy);
      }
      // 敌方玄武峡谷核电与磁暴阵列
      addBuildingNear(w, 'enemy', 'npower', ex - 6, ey + 4);
      addBuildingNear(w, 'enemy', 'npower', ex - 3, ey + 8);
      addBuildingNear(w, 'enemy', 'tesla', ex - 9, ey + 5);
      addBuildingNear(w, 'enemy', 'tesla', ex - 6, ey + 10);
      addUnitNear(w, 'enemy', 'apoc', ex - 8, ey + 8);
      addUnitNear(w, 'enemy', 'tyrant', ex - 5, ey + 11);
      this.initEnemyNpowers = w.buildingsOf('enemy').filter(b => b.type === 'npower').length;
      this.eva('eva', 'EVA · 战地突击频道', 'ally', `${m.act}《${m.name}》`,
        '雷暴已覆盖玄武峡谷！敌方在谷底部署了重型核电站与磁暴线圈阵列。指挥老兵泰坦与光棱编队，直捣核电核心！');
    } else if (m.id === 'orbital_endgame') {
      // 终局决战：双方满科技 + 旗舰舰队 + 超武解锁
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 2);
      addBuildingNear(w, 'player', 'radar', px + 2, py - 4);
      addBuildingNear(w, 'player', 'npower', px - 4, py - 4);
      w.upgrades.player.owned.add('super');
      w.upgrades.enemy.owned.add('super');
      w.superCd.player = 20 * TICK_RATE;
      w.superCd.enemy = 55 * TICK_RATE;
      const t = addUnitNear(w, 'player', 'titan', px + 8, py - 8);
      if (t) w.addXp(t, 280);
      for (const [uType, dx, dy] of [['gunship', 6, -9], ['aurora', 10, -7], ['aurora', 8, -10], ['prism', 7, -6], ['longsword', 5, -5]]) {
        addUnitNear(w, 'player', uType, px + dx, py + dy);
      }
      // 红军空天旗舰舰队
      addBuildingNear(w, 'enemy', 'npower', ex - 5, ey + 4);
      addBuildingNear(w, 'enemy', 'radar', ex - 2, ey + 6);
      for (const [uType, dx, dy] of [['carrier', -8, 8], ['kirov', -11, 6], ['kirov', -6, 11], ['apoc', -9, 9], ['apoc', -7, 7]]) {
        addUnitNear(w, 'enemy', uType, ex + dx, ey + dy);
      }
      this.eva('enemy', '红军总帅 · 加密频道', 'danger', `${m.act}《${m.name}》`,
        '「陨星」空天航母与基洛夫重型飞艇编队已升空！今夜，平原将成为你们的终局！');
    }

    w.events.push({ type: 'weatherShift', tod: m.tod, weather: m.weather, lightning: m.weather === 'rain' });
    this.banner('info', `${m.act} · ${m.name}`, m.stages[0]);
    this.setStage(0);
  }

  tick() {
    const w = this.world;
    if (w.winner) {
      if (!this.beats.has('end')) {
        this.beats.add('end');
        if (w.winner === 'player') {
          this.eva('eva', 'EVA · 战区捷报', 'gold', `${this.mission.act}任务完成`,
            `出色完成《${this.mission.name}》作战目标！敌方防线已全面瓦解，全军进入胜利休整。`);
        }
      }
      return;
    }

    const m = this.mission;
    if (m.id === 'bridge_hold') {
      // 35 秒或击毁 4 个敌方单位：盟军援军空降桥头 + 天气转为暴雨闪电高潮
      if (!this.beats.has('reinf') && (w.tickCount >= 35 * TICK_RATE || w.stats.player.kills >= 4)) {
        this.beats.add('reinf');
        const bridgeX = w.bridges?.[0]?.x ?? 20.5;
        const dropY = 58;
        spawnDropUnit(w, 'player', 'cheetah', bridgeX - 2.2, dropY, true);
        spawnDropUnit(w, 'player', 'prism', bridgeX + 2.2, dropY, true);
        spawnDropUnit(w, 'player', 'rifle', bridgeX - 1.2, dropY + 1.8, false);
        spawnDropUnit(w, 'player', 'rocket', bridgeX + 1.2, dropY + 1.8, false);
        w.events.push({ type: 'podLand', x: bridgeX, y: dropY });
        w.events.push({ type: 'weatherShift', tod: 'dusk', weather: 'rain', lightning: true });
        this.banner('gold', '盟军援军空降到达', '猎豹 II、光棱坦克与步兵小队已空降河谷桥头！');
        this.eva('eva', 'EVA · 空降指挥部', 'gold', '援军已就位 · 发起反攻',
          '雷暴掩护已到位！轨道空降增援已落位南岸桥头，指挥官，立即率军渡桥击溃敌方基地！');
        this.setStage(1);
      }
    } else if (m.id === 'obsidian_core') {
      const aliveNpowers = w.buildingsOf('enemy').filter(b => b.type === 'npower').length;
      if (!this.beats.has('nukeDown') && this.initEnemyNpowers > 0 && aliveNpowers < this.initEnemyNpowers) {
        this.beats.add('nukeDown');
        w.credits.player += 2000;
        const pYard = w.buildingsOf('player')[0];
        const rx = (pYard?.x ?? 18) + 6, ry = (pYard?.y ?? 78) - 6;
        spawnDropUnit(w, 'player', 'titan', rx, ry, true);
        w.events.push({ type: 'weatherShift', tod: 'night', weather: 'rain', lightning: true });
        this.banner('gold', '敌方核电殉爆 · 军费 +$2,000', '磁暴防线电力受创！轨道增援泰坦已空降！');
        this.eva('eva', 'EVA · 战术情报中枢', 'gold', '连锁核爆触发',
          '干得漂亮！敌方核电站已殉爆，磁暴电网陷入过载。额外军费与增援泰坦已空降就位！');
      }
      if (!this.beats.has('stage2') && aliveNpowers === 0) {
        this.beats.add('stage2');
        this.setStage(1);
      }
    } else if (m.id === 'orbital_endgame') {
      const enemyFlagships = w.unitsOf('enemy').filter(u => u.type === 'carrier' || u.type === 'kirov').length;
      if (!this.beats.has('dawnBreak') && (w.tickCount >= 28 * TICK_RATE || enemyFlagships <= 1)) {
        this.beats.add('dawnBreak');
        const pYard = w.buildingsOf('player')[0];
        const rx = (pYard?.x ?? 18) + 8, ry = (pYard?.y ?? 78) - 8;
        const ace = spawnDropUnit(w, 'player', 'titan', rx, ry, true);
        if (ace) w.addXp(ace, 680); // 满级 Lv3 王牌泰坦登场！
        addUnitNear(w, 'player', 'gunship', rx + 2.5, ry - 1.5);
        w.events.push({ type: 'weatherShift', tod: 'dawn', weather: 'mist', lightning: false });
        this.banner('gold', '破晓总攻 · Lv3 王牌泰坦空降', '晨光划破夜空，王牌泰坦与浮空炮艇加入终局决战！');
        this.eva('eva', 'EVA · 轨道总指挥部', 'gold', '天基破晓增援',
          '黑夜即将散去！满级 Lv3 精英王牌「泰坦」与「晨曦」炮艇已空降战区，天基离子炮授权就绪，终结这场战争！');
        this.setStage(1);
      }
    }
  }
}
