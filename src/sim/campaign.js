// PR #12/#15 三幕互动剧情战役引擎（纯模拟层，零 DOM、严格确定性）
// 第 I 幕《晨雾桥头》 / 第 II 幕《黑曜石核灾》 / 第 III 幕《天基终局》
// 驱动多阶段主线、支线悬赏、反派嘲讽/伏兵、高潮三选一战术抉择、Boss 反扑与天象骤变。

import { BUILDINGS, T, TICK_RATE, UNITS } from '../config.js';
import { CANONICAL_CHARACTERS } from '../data/characters.js';
import { addSurge, offerTacticalChoice } from './rewards.js';
import { enterGarrison } from './garrison.js';
import {
  createEmptyCampaignProfile, deployCarriedVeterans, buildVolkovMemoryPlan,
} from './campaignCarry.js';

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
  first_contact: {
    id: 'first_contact',
    act: '序章',
    name: '破晓突围',
    map: 'standard',
    seed: 1091,
    difficulty: 'easy',
    tod: 'dawn',
    weather: 'mist',
    fund: 5500,
    desc: '3 分钟高燃开局！率光棱指挥官、喷火突击队与工程师直扑前沿地堡与装甲纵队，瞬享清剿、抢修与空降破阵！',
    bonusDesc: '支线悬赏：清除前沿敌军驻防地堡或回收战车残骸（+$800 & 战术狂热 +40%）',
    stages: [
      '率光棱指挥官与喷火队击穿前沿地堡与红军装甲先锋',
      '轨道光棱增援就位！做出战术抉择，直捣红军前沿指挥所',
      '摧毁红军前沿建造厂，完成 3 分钟破晓突围！',
    ],
  },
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
    desc: '晨雾弥漫的大河要冲，死守双桥抗击沃尔科夫装甲先锋，在雷暴空降增援与战术抉择后渡桥反攻！',
    bonusDesc: '支线悬赏：占领任意河谷中立补给站（+$1,200 & 战术狂热 +40%）',
    stages: [
      '守住河谷双桥，击退沃尔科夫先头部队突击',
      '雷暴增援已空降就位！做出战术抉择并渡桥强攻北岸指挥部',
      '敌方指挥部告急！击溃沃尔科夫终极天启近卫队完成收官',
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
    desc: '雷暴倾盆的玄武峡谷，随陈凛上校率老兵泰坦与光棱突袭核电站，引爆电网瘫痪磁暴防线！',
    bonusDesc: '支线悬赏：3 分钟内炸毁首座敌方核电站（+$1,500 闪电突袭奖）',
    stages: [
      '突入玄武峡谷，摧毁敌方核电站引爆电网连锁过载',
      '电网崩塌！迎击红军紧急升空的基洛夫反扑并推进主基地',
      '荡平黑曜石峡谷红军指挥中心',
    ],
  },
  orbital_endgame: {
    id: 'orbital_endgame',
    act: '第 IV 幕',
    name: '天基破晓',
    map: 'plains',
    seed: 8821,
    difficulty: 'hard',
    tod: 'night',
    weather: 'clear',
    fund: 12000,
    desc: '星夜决战平原！迎战沃尔科夫「陨星」航母与基洛夫空天舰队，在超武对轰与破晓总攻中撕碎红军天基封锁线！',
    bonusDesc: '支线悬赏：击坠敌方「陨星」航母或基洛夫旗舰（+$2,000 & 离子炮冷却 -25s）',
    stages: [
      '迎战红军空天旗舰舰队，击坠「陨星」航母与基洛夫编队',
      '破晓总攻！携手满级 Lv3 王牌泰坦与天基离子炮踏平红军前敌司令部',
      '击溃红军平原指挥中枢，打通进军极地冰湖要塞的最后通道',
    ],
  },
  urban_purge: {
    id: 'urban_purge',
    act: '第 III 幕',
    name: '废墟清剿',
    map: 'urban',
    seed: 6104,
    difficulty: 'normal',
    tod: 'dusk',
    weather: 'rain',
    fund: 8500,
    desc: '暴雨暮色中的废墟都市！红军游击军团盘踞十字路口三座钢筋地堡，率喷火兵、狙击手与光棱纵队逐栋清剿！',
    bonusDesc: '支线悬赏：清除或夺取全部 3 座敌军市区驻防地堡（+$1,600 & 战术狂热 +40%）',
    stages: [
      '率喷火与狙击小队突破市区大道，清除敌军驻防地堡群',
      '巷战奇兵到位！做出战术抉择并击溃敌方游击装甲反扑',
      '强攻废墟都市东北红军前线指挥部',
    ],
  },
  arctic_citadel: {
    id: 'arctic_citadel',
    act: '第 V 幕',
    name: '极地决战',
    map: 'arctic',
    seed: 9502,
    difficulty: 'hard',
    tod: 'dawn',
    weather: 'snow',
    fund: 13000,
    desc: '风雪呼啸的极地冰湖要塞！沃尔科夫亲率双天启与英雄重甲死守雪原堡垒，率空天舰队与王牌泰坦终结战争！',
    bonusDesc: '支线悬赏：4 分钟内击破敌方重甲英雄沃尔科夫或天启旗舰（+$2,200 & 离子炮冷却 -30s）',
    stages: [
      '抢占雪原高地，击溃沃尔科夫极地近卫天启与英雄小队',
      '极光破雪！携手 Lv3 陨星航母与战术抉择强渡冰湖总攻',
      '彻底摧毁红军极地最高要塞，夺取最终和平',
    ],
  },
};

export const CAMPAIGN_ORDER = ['first_contact', 'bridge_hold', 'obsidian_core', 'urban_purge', 'orbital_endgame', 'arctic_citadel'];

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
  constructor(world, missionId = 'bridge_hold', campaignProfile = null) {
    this.world = world;
    this.mission = CAMPAIGN_MISSIONS[missionId] ?? CAMPAIGN_MISSIONS.bridge_hold;
    this.profile = campaignProfile ? { ...createEmptyCampaignProfile(), ...campaignProfile } : createEmptyCampaignProfile();
    this.world.campaignProfile = this.profile;
    this.carriedVeterans = [];
    this.volkovMemoryPlan = null;
    this.stage = 0;
    this.beats = new Set();
    this.bonusDone = false;
    this.initEnemyNpowers = 0;
    this.initEnemyFlagships = 0;
    this.initWrecks = 0;
    this.prologueBunkerId = null;
    this.urbanBunkerIds = [];
    this.initArcticBosses = 0;
    this.setup();
  }

  syncState() {
    const objective = this.mission.stages[this.stage];
    this.world.campaignState = {
      missionId: this.mission.id,
      act: this.mission.act,
      name: this.mission.name,
      stage: this.stage + 1,
      total: this.mission.stages.length,
      objective,
      doctrine: this.profile?.doctrine || 'balanced',
      carriedCount: this.carriedVeterans.length,
      bonus: {
        text: this.mission.bonusDesc,
        done: this.bonusDone,
      },
    };
  }

  setStage(idx) {
    this.stage = Math.min(idx, this.mission.stages.length - 1);
    this.syncState();
    const objective = this.mission.stages[this.stage];
    this.world.events.push({
      type: 'objective',
      act: this.mission.act,
      name: this.mission.name,
      stage: this.stage + 1,
      total: this.mission.stages.length,
      text: objective,
      bonusText: this.mission.bonusDesc,
      bonusDone: this.bonusDone,
    });
  }

  completeBonus(bounty, label, text) {
    if (this.bonusDone) return;
    this.bonusDone = true;
    const w = this.world;
    w.credits.player += bounty;
    if (w.rewards) w.rewards.bountyEarned += bounty;
    addSurge(w, 40);
    this.syncState();
    this.banner('gold', `✦ 支线悬赏达成 · +$${bounty.toLocaleString()}`, label);
    this.eva('ally_cmd', '陈凛上校 · 战地嘉奖', 'gold', label, text);
    w.events.push({
      type: 'objective',
      act: this.mission.act,
      name: this.mission.name,
      stage: this.stage + 1,
      total: this.mission.stages.length,
      text: this.mission.stages[this.stage],
      bonusText: `✓ ${this.mission.bonusDesc}`,
      bonusDone: true,
    });
  }

  eva(speaker, callsign, tone, title, text, voiceId = null) {
    this.world.events.push({ type: 'eva', speaker, callsign, tone, title, text, voiceId });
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

    if (m.id === 'first_contact') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
      const hx = Math.min(w.w - 18, px + 14), hy = Math.max(18, py - 14);
      const strikeIds = [];
      const hero = addUnitNear(w, 'player', 'vanguard', hx, hy);
      if (hero) { w.addXp(hero, 250, { silent: true }); strikeIds.push(hero.id); }
      for (const [t, dx, dy] of [
        ['cheetah', -2.0, 1.4], ['cheetah', 1.8, 1.6],
        ['flamer', -1.2, -1.6], ['flamer', 1.4, -1.5],
        ['engineer', -2.6, 2.8],
      ]) {
        const u = addUnitNear(w, 'player', t, hx + dx, hy + dy);
        if (u && t !== 'engineer') strikeIds.push(u.id);
      }
      w.campaignCamera = { x: hx + 2.5, y: hy - 2.5, dist: 20 };
      w.campaignPreselectIds = strikeIds;
      // 前沿可回收残骸（工程师一开局即可抢修赚取 $260 军费）
      if (Array.isArray(w.wrecks)) {
        w.wrecks.push({
          id: 90001,
          unitType: 'tyrant',
          side: 'enemy',
          x: hx + 4.5,
          y: hy - 4.5,
          value: 260,
          ttl: 6000,
          max: 6000,
        });
        this.initWrecks = w.wrecks.length;
      }
      // 前沿敌军驻防民用堡垒 + 立即接战的装甲先锋
      const fx = Math.min(w.w - 12, hx + 11), fy = Math.max(12, hy - 11);
      const bunker = addBuildingNear(w, 'enemy', 'bunker_civ', fx, fy);
      if (bunker) {
        this.prologueBunkerId = bunker.id;
        bunker.side = 'enemy';
        for (let i = 0; i < 2; i++) {
          const g = addUnitNear(w, 'enemy', 'rifle', fx + i - 0.5, fy + 2.2);
          if (g) enterGarrison(w, g, bunker);
        }
        // PR #31 序章前沿地堡旁联动油料弹药堆（点射引爆即可顺势炸穿敌军先锋）
        addBuildingNear(w, 'neutral', 'fuel_depot', fx + 2.4, fy + 0.5);
        addBuildingNear(w, 'neutral', 'fuel_depot', fx + 2.4, fy + 2.6);
      }
      const vanguardFoes = [];
      for (const [t, dx, dy] of [['tyrant', -2.2, 2.4], ['cheetah', 2.0, 2.8], ['rifle', -0.8, 3.6], ['rifle', 1.2, 3.4]]) {
        const u = addUnitNear(w, 'enemy', t, fx + dx, fy + dy);
        if (u) vanguardFoes.push(u.id);
      }
      if (vanguardFoes.length) w.issueCommand('enemy', { type: 'attackmove', ids: vanguardFoes, x: hx + 2, y: hy - 2 });
      // 紧凑前沿红军基地（保证 2~3 分钟爽快通关节奏）
      addBuildingNear(w, 'enemy', 'power', ex - 4, ey + 2);
      addBuildingNear(w, 'enemy', 'factory', ex - 4, ey + 6);
      if (eYard) eYard.hp = Math.round(eYard.maxHp * 0.78);
      this.eva('ally_cmd', '陈凛上校 · 破晓突击群', 'ally', `${m.act}《${m.name}》`,
        '3 分钟闪电突围！光棱指挥官与喷火小队已直抵前线——先烧穿敌军地堡、抢修战地残骸，轨道增援 22 秒后空降！');
      w.events.push({
        type: 'characterComms',
        speaker: 'hero',
        tone: 'gold',
        priority: 1,
        callsignZh: CANONICAL_CHARACTERS.vanguard.callsignZh,
        callsignEn: CANONICAL_CHARACTERS.vanguard.callsignEn,
        titleZh: '破晓突击 · 武器全开',
        titleEn: 'FIRST CONTACT · WEAPONS HOT',
        lineZh: '光棱阵列已充能完毕！喷火组跟我压制前方地堡，工程师顺手回收路旁战车残骸！',
        lineEn: 'Prism array hot! Flamers on me to clear that bunker—Engineer, salvage that armored wreck!',
      });
    } else if (m.id === 'bridge_hold') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
      const bridgeX = w.bridges?.[0]?.x ?? 20.5;
      const bridgeDefIds = [];
      for (const [t, dx, dy] of [
        ['cheetah', -1.8, 8.5], ['cheetah', 1.6, 8.8], ['hunter', 0, 10.2],
        ['rifle', -2.8, 7.6], ['rifle', 2.8, 7.6], ['rocket', 0.4, 7.4],
      ]) {
        const u = addUnitNear(w, 'player', t, bridgeX + dx, 48 + dy);
        if (u) bridgeDefIds.push(u.id);
      }
      w.campaignCamera = { x: bridgeX, y: 53.5, dist: 22 };
      w.campaignPreselectIds = bridgeDefIds;
      // 敌方北岸先锋直扑西桥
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
      this.eva('ally_cmd', '陈凛上校 · 第一装甲旅', 'ally', `${m.act}《${m.name}》`,
        '指挥官！沃尔科夫的钢铁先锋正借晨雾强渡河谷双桥。顶住这波突击，轨道空降旅 35 秒后抵达桥头！');
    } else if (m.id === 'obsidian_core') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'factory', px + 4, py + 2);
      addBuildingNear(w, 'player', 'radar', px + 2, py - 4);
      const t = addUnitNear(w, 'player', 'titan', px + 6, py - 5);
      const strikeIds2 = [];
      if (t) { w.addXp(t, 260); strikeIds2.push(t.id); }
      for (const [uType, dx, dy] of [['prism', 8, -4], ['prism', 7, -6], ['mirage', 9, -5], ['mirage', 5, -7], ['cheetah', 6, -3], ['engineer', 4, -5]]) {
        const u = addUnitNear(w, 'player', uType, px + dx, py + dy);
        if (u && uType !== 'engineer') strikeIds2.push(u.id);
      }
      w.campaignCamera = { x: px + 7.2, y: py - 5.2, dist: 21 };
      w.campaignPreselectIds = strikeIds2;
      addBuildingNear(w, 'enemy', 'npower', ex - 6, ey + 4);
      addBuildingNear(w, 'enemy', 'npower', ex - 3, ey + 8);
      addBuildingNear(w, 'enemy', 'tesla', ex - 9, ey + 5);
      addBuildingNear(w, 'enemy', 'tesla', ex - 6, ey + 10);
      addUnitNear(w, 'enemy', 'apoc', ex - 8, ey + 8);
      addUnitNear(w, 'enemy', 'tyrant', ex - 5, ey + 11);
      this.initEnemyNpowers = w.buildingsOf('enemy').filter(b => b.type === 'npower').length;
      this.eva('ally_cmd', '陈凛上校 · 幽灵突击队', 'ally', `${m.act}《${m.name}》`,
        '雷暴已封锁玄武峡谷！敌方磁暴线圈全靠谷底两座核电站供能——炸毁首座核电站即可瘫痪整片电网！');
    } else if (m.id === 'orbital_endgame') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 2);
      addBuildingNear(w, 'player', 'radar', px + 2, py - 4);
      addBuildingNear(w, 'player', 'npower', px - 4, py - 4);
      w.upgrades.player.owned.add('super');
      w.upgrades.enemy.owned.add('super');
      w.superCd.player = 20 * TICK_RATE;
      w.superCd.enemy = 55 * TICK_RATE;
      const t = addUnitNear(w, 'player', 'titan', px + 8, py - 8);
      const strikeIds3 = [];
      if (t) { w.addXp(t, 280); strikeIds3.push(t.id); }
      for (const [uType, dx, dy] of [['gunship', 6, -9], ['aurora', 10, -7], ['aurora', 8, -10], ['prism', 7, -6], ['longsword', 5, -5]]) {
        const u = addUnitNear(w, 'player', uType, px + dx, py + dy);
        if (u) strikeIds3.push(u.id);
      }
      w.campaignCamera = { x: px + 8.5, y: py - 8.5, dist: 22 };
      w.campaignPreselectIds = strikeIds3;
      addBuildingNear(w, 'enemy', 'npower', ex - 5, ey + 4);
      addBuildingNear(w, 'enemy', 'radar', ex - 2, ey + 6);
      for (const [uType, dx, dy] of [['carrier', -8, 8], ['kirov', -11, 6], ['kirov', -6, 11], ['apoc', -9, 9], ['apoc', -7, 7]]) {
        const u = addUnitNear(w, 'enemy', uType, ex + dx, ey + dy);
        if (u && (uType === 'carrier' || uType === 'kirov')) {
          u.isBoss = true;
          u.bossSkillCd = 90;
        }
      }
      this.initEnemyFlagships = w.unitsOf('enemy').filter(u => u.type === 'carrier' || u.type === 'kirov').length;
      this.eva('enemy', '沃尔科夫元帅 · 加密广播', 'danger', `${m.act}《${m.name}》`,
        '「陨星」空天航母与基洛夫舰队已封锁夜空！指挥官，今夜平原将是你们的钢铁坟场！');
    } else if (m.id === 'urban_purge') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
      addBuildingNear(w, 'player', 'radar', px + 1, py - 5);
      const urbanIds = [];
      const uHero = addUnitNear(w, 'player', 'vanguard', px + 10, py - 10);
      if (uHero) urbanIds.push(uHero.id);
      for (const [uType, dx, dy] of [
        ['flamer', 11, -9], ['flamer', 9, -11], ['flamer', 12, -11],
        ['sniper', 8, -9], ['sniper', 10, -8],
        ['cheetah', 12, -8], ['cheetah', 8, -12],
      ]) {
        const u = addUnitNear(w, 'player', uType, px + dx, py + dy);
        if (u) urbanIds.push(u.id);
      }
      w.campaignCamera = { x: px + 11.5, y: py - 11.5, dist: 21 };
      w.campaignPreselectIds = urbanIds;
      // 敌军在市区 3 座交叉路口地堡重兵驻防（若地图仅生成 2 座，则在城中主十字路口补建第 3 座以严格匹配简报与支线）
      const civBunkers = [...w.entities.values()].filter(b => b.kind === 'building' && b.type === 'bunker_civ' && !b.dead);
      if (civBunkers.length < 3) {
        const extra = addBuildingNear(w, 'enemy', 'bunker_civ', Math.round(w.w * 0.5), Math.round(w.h * 0.5));
        if (extra) civBunkers.push(extra);
      }
      for (const b of civBunkers.slice(0, 3)) {
        b.side = 'enemy';
        for (let i = 0; i < 3; i++) {
          const g = addUnitNear(w, 'enemy', i === 0 ? 'rocket' : 'rifle', b.x + i - 1, b.y + 2);
          if (g) enterGarrison(w, g, b);
        }
        this.urbanBunkerIds.push(b.id);
      }
      for (const [uType, dx, dy] of [['tyrant', -7, 7], ['mlrs', -9, 9], ['flamer', -6, 9]]) {
        addUnitNear(w, 'enemy', uType, ex + dx, ey + dy);
      }
      this.eva('ally_cmd', '陈凛上校 · 城市清剿组', 'ally', `${m.act}《${m.name}》`,
        '暴雨倾盆的废墟都市！红军诡诈游击队把 3 座十字路口堡垒变成了死亡火力网——用喷火兵清楼、狙击手点杀，撕开城中大道！');
    } else if (m.id === 'arctic_citadel') {
      addBuildingNear(w, 'player', 'power', px - 4, py + 2);
      addBuildingNear(w, 'player', 'factory', px + 5, py + 2);
      addBuildingNear(w, 'player', 'radar', px + 2, py - 4);
      addBuildingNear(w, 'player', 'npower', px - 4, py - 4);
      w.upgrades.player.owned.add('super');
      w.upgrades.enemy.owned.add('super');
      w.superCd.player = 28 * TICK_RATE;
      w.superCd.enemy = 65 * TICK_RATE;
      const arcticIds = [];
      const t = addUnitNear(w, 'player', 'titan', px + 9, py - 9);
      if (t) { w.addXp(t, 300, { silent: true }); arcticIds.push(t.id); }
      for (const [uType, dx, dy] of [['prism', 8, -7], ['prism', 10, -8], ['aurora', 7, -10], ['aurora', 11, -10], ['longsword', 6, -8], ['hovercraft', 12, -12]]) {
        const u = addUnitNear(w, 'player', uType, px + dx, py + dy);
        if (u) arcticIds.push(u.id);
      }
      w.campaignCamera = { x: px + 10, y: py - 10, dist: 22 };
      w.campaignPreselectIds = arcticIds;
      addBuildingNear(w, 'enemy', 'npower', ex - 5, ey + 4);
      addBuildingNear(w, 'enemy', 'tesla', ex - 8, ey + 6);
      addBuildingNear(w, 'enemy', 'tesla', ex - 6, ey + 9);
      const vHero = addUnitNear(w, 'enemy', 'volkov', ex - 9, ey + 9);
      if (vHero) { vHero.isBoss = true; w.addXp(vHero, 260, { silent: true }); }
      for (const [uType, dx, dy] of [['apoc', -8, 8], ['apoc', -11, 10], ['kirov', -7, 11], ['tyrant', -12, 8]]) {
        const u = addUnitNear(w, 'enemy', uType, ex + dx, ey + dy);
        if (u && uType === 'apoc') { u.isBoss = true; w.addXp(u, 260, { silent: true }); }
      }
      this.eva('enemy', '沃尔科夫元帅 · 极地最高要塞', 'danger', `${m.act}《${m.name}》`,
        '暴雪就是我的铁幕！欢迎来到极地冰湖要塞——我和双天启近卫队亲自在此等候你们！');
    }

    // V47 跨幕持久化王牌老兵空降 + 指挥官路线被动生效 + 沃尔科夫跨幕记忆动态反制
    const dropAnchorX = w.campaignCamera?.x ?? (px + 8);
    const dropAnchorY = w.campaignCamera?.y ?? (py - 8);
    const MISSION_NAME_EN = {
      first_contact: 'Dawn Breakthrough', bridge_hold: 'Misty Bridgehead', obsidian_core: 'Obsidian Core',
      orbital_endgame: 'Orbital Endgame', urban_purge: 'Urban Purge', arctic_citadel: 'Arctic Citadel',
    };
    this.carriedVeterans = deployCarriedVeterans(
      w, this.profile, spawnDropUnit, dropAnchorX, dropAnchorY, m.name, MISSION_NAME_EN[m.id] || m.id,
    );
    if (this.carriedVeterans.length && Array.isArray(w.campaignPreselectIds)) {
      for (const v of this.carriedVeterans) w.campaignPreselectIds.push(v.id);
    }
    this.volkovMemoryPlan = buildVolkovMemoryPlan(m.id, this.profile);
    if (this.volkovMemoryPlan && eYard) {
      const counterU = addUnitNear(w, 'enemy', this.volkovMemoryPlan.counterUnit, ex - 6, ey + 6);
      if (counterU) w.addXp(counterU, 260, { silent: true });
    }
    // 在沃尔科夫跨幕记忆增援（可能新增 1 台天启）生成完毕后再采样 Boss 基数，杜绝铁腕/光棱路线支线需击杀 2 个 Boss 的 off-by-one 缺陷
    if (m.id === 'arctic_citadel') {
      this.initArcticBosses = w.unitsOf('enemy').filter(u => u.type === 'volkov' || u.type === 'apoc').length;
    }

    if (m.tod) w.tod = m.tod;
    if (m.weather) w.weather = m.weather;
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
          if (this.mission.id === 'arctic_citadel') {
            this.eva('ally_cmd', '陈凛上校 · 战区捷报', 'gold', '第 V 幕 终战凯旋 · 和平重临',
              '沃尔科夫的极地最高要塞已化为焦土！全线停火协议生效，向每一位跨幕归来的战士致敬！');
          } else {
            this.eva('ally_cmd', '陈凛上校 · 战区捷报', 'gold', `${this.mission.act} 胜利凯旋`,
              `漂亮，指挥官！《${this.mission.name}》防线已全面攻破，全军士气高涨，准备迎接下一阶段战役！`);
          }
        } else {
          this.eva('enemy', '沃尔科夫元帅 · 胜利宣告', 'danger', '防线失守',
            '这就是你们的全部实力？整顿残部再来挑战我的钢铁军团吧！');
        }
      }
      return;
    }

    const m = this.mission;
    const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

    // V47 反派沃尔科夫跨幕记忆呛声（开局 10s 切入敌军加密频段，直呼玩家上一幕打法或王牌真名）
    if (this.volkovMemoryPlan && !this.beats.has('volkovMemory') && w.tickCount >= 10 * TICK_RATE) {
      this.beats.add('volkovMemory');
      const mp = this.volkovMemoryPlan;
      w.events.push({
        type: 'characterComms',
        speaker: 'hero_soviet',
        tone: 'danger',
        callsignZh: '沃尔科夫元帅 · 宿敌加密频段',
        callsignEn: 'MARSHAL VOLKOV · RIVAL CHANNEL',
        titleZh: mp.titleZh,
        titleEn: mp.titleEn,
        lineZh: mp.lineZh,
        lineEn: mp.lineEn,
      });
    }

    if (m.id === 'first_contact') {
      const bunker = this.prologueBunkerId != null ? w.entities.get(this.prologueBunkerId) : null;
      const bunkerCleared = this.prologueBunkerId != null && (!bunker || bunker.dead || bunker.side !== 'enemy');
      const wreckSalvaged = this.initWrecks > 0 && Array.isArray(w.wrecks) && !w.wrecks.some(wr => wr.id === 90001);
      if (!this.bonusDone && (bunkerCleared || wreckSalvaged)) {
        this.completeBonus(800,
          wreckSalvaged ? '战地残骸成功抢修回收！' : '前沿驻防地堡成功拔除！',
          '前沿突破赏金 $800 与 +40% 战术狂热已入账！乘胜追击红军指挥所！');
      }
      if (!this.beats.has('prologueDrop') && (w.tickCount >= 22 * TICK_RATE || w.stats.player.kills >= 3)) {
        this.beats.add('prologueDrop');
        const pYard = w.buildingsOf('player')[0];
        const dx = Math.min(w.w - 14, (pYard?.x ?? 18) + 18);
        const dy = Math.max(14, (pYard?.y ?? 78) - 18);
        const p1 = spawnDropUnit(w, 'player', 'prism', dx - 1.5, dy, true);
        if (p1) w.addXp(p1, 250, { silent: true });
        spawnDropUnit(w, 'player', 'cheetah', dx + 1.8, dy + 0.8, true);
        spawnDropUnit(w, 'player', 'rifle', dx, dy + 2.0, false);
        w.events.push({ type: 'podLand', x: dx, y: dy });
        w.tod = 'day';
        w.weather = 'clear';
        w.events.push({ type: 'weatherShift', tod: 'day', weather: 'clear', lightning: false });
        this.banner('gold', '破晓轨道增援降临', '老兵光棱坦克与猎豹纵队已空降前线！选择强攻方案直捣敌营！');
        this.eva('enemy', '沃尔科夫元帅 · 前线警告', 'danger', '竟然突破了我的前沿警戒线？',
          '有点意思，新人指挥官！让我看看你们挡不挡得住我的反击装甲！');
        offerTacticalChoice(w, '✦ 序章高潮 · 破晓路线抉择', '你的战略风格将载入战役档案，影响后续关卡增援与终局结局', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅路线', name: '掩护护盾 · 光棱与焊修组', nameEn: 'Guardian Shield · Prism & Welders', desc: '空降老兵光棱 + 工程师，全军急救 35% + $600（后续关卡 +$800 & 经验+15%）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕路线', name: '铁拳强攻 · 泰坦狂热空降', nameEn: 'Iron Barrage · Titan Overdrive', desc: '空降老兵泰坦 + 全军 14s 超频 + 超武 -25s（后续关卡全军火力+8% & 暴击+15%）', tone: 'amber' },
          { id: 'surge_ammo', tag: '均衡增援', name: '全军超频 + $1,000', nameEn: 'Overclock & $1,000', desc: '全军 14 秒狂热加速 + 35% 急救 + $1,000 军费', tone: 'gold' },
        ]);
        this.setStage(1);
      }
      if (!this.beats.has('prologueFinale') && eYard && eYard.hp < eYard.maxHp * 0.7) {
        this.beats.add('prologueFinale');
        this.eva('ally_cmd', '陈凛上校 · 总攻指令', 'gold', '敌军前沿基地濒临崩溃！',
          '红军前沿建造厂已冒烟！全军集火最后一击，赢下破晓首胜！');
        this.setStage(2);
      }
    } else if (m.id === 'bridge_hold') {
      // 支线悬赏：占领中立补给站
      if (!this.bonusDone && w.buildingsOf('player').some(b => b.type === 'outpost')) {
        this.completeBonus(1200, '河谷补给线已掌控', '工程师成功接管河谷前哨！额外军费 $1,200 与 40% 战术狂热已注入全军！');
      }
      // 双桥全毁防卡关：空投应急两栖气垫登陆艇 + 工程师修桥支援
      if (!this.beats.has('bridgeEmergency') && Array.isArray(w.bridges) && w.bridges.length > 0 && w.bridges.every(b => b.broken)) {
        this.beats.add('bridgeEmergency');
        const bx = w.bridges[0].x;
        spawnDropUnit(w, 'player', 'hovercraft', bx - 2, 57, false);
        spawnDropUnit(w, 'player', 'engineer', bx + 2, 57, false);
        this.eva('ally_cmd', '陈凛上校 · 第一装甲旅', 'gold', '双桥坍塌 · 两栖工兵驰援！',
          '河谷桥梁已中断！应急两栖登陆艇与修桥工程师已空投南岸——抢修大桥或直接气垫强渡！');
      }
      // 节拍 2：18s 敌方东桥侧翼突击 + 沃尔科夫挑衅
      if (!this.beats.has('flank') && w.tickCount >= 18 * TICK_RATE) {
        this.beats.add('flank');
        const eastBridgeX = w.bridges?.[1]?.x ?? 72.5;
        const ids = [];
        for (const [t, dx, dy] of [['tyrant', -1.5, -8], ['mlrs', 1.5, -10], ['rifle', 0, -9]]) {
          const u = addUnitNear(w, 'enemy', t, eastBridgeX + dx, 48 + dy);
          if (u) ids.push(u.id);
        }
        w.issueCommand('enemy', { type: 'attackmove', ids, x: eastBridgeX, y: 60 });
        this.eva('enemy', '沃尔科夫元帅 · 加密嘲讽', 'danger', '东桥侧翼装甲突击！',
          '光盯着西桥可不够！我的火箭炮与暴君纵队已从东桥包抄你们的后方！');
      }
      // 节拍 3（高潮）：35 秒或击毁 4 敌军 → 暴雨闪电 + 桥头轨道空降 + 互动战术抉择
      if (!this.beats.has('reinf') && (w.tickCount >= 35 * TICK_RATE || w.stats.player.kills >= 4)) {
        this.beats.add('reinf');
        const bridgeX = w.bridges?.[0]?.x ?? 20.5;
        const dropY = 58;
        spawnDropUnit(w, 'player', 'cheetah', bridgeX - 2.2, dropY, true);
        spawnDropUnit(w, 'player', 'prism', bridgeX + 2.2, dropY, true);
        spawnDropUnit(w, 'player', 'rifle', bridgeX - 1.2, dropY + 1.8, false);
        spawnDropUnit(w, 'player', 'rocket', bridgeX + 1.2, dropY + 1.8, false);
        w.events.push({ type: 'podLand', x: bridgeX, y: dropY });
        w.tod = 'dusk';
        w.weather = 'rain';
        w.events.push({ type: 'weatherShift', tod: 'dusk', weather: 'rain', lightning: true });
        this.banner('gold', '盟军援军空降到达', '猎豹 II、光棱坦克与步兵小队已空降河谷桥头！');
        this.eva('eva', 'EVA · 空降指挥部', 'gold', '援军已就位 · 战术抉择就绪',
          '雷暴掩护已到位！轨道空降增援已落位南岸桥头，请立即选择一项前线强化指令，渡桥反攻！', 'reinf_arrived');
        offerTacticalChoice(w, '✦ 第 I 幕高潮 · 河谷路线抉择', '保桥护民（仁帅）或铁拳强破（铁腕）将跨幕改变后续战局与沃尔科夫应对', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 保桥护民', name: '护桥光棱与抢修组', nameEn: 'Guardian · Preserve Bridges', desc: '空降老兵光棱 + 焊修工程师 + 全军 35% 急救 + $600（仁帅路线 +1）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 铁拳碾压', name: '强攻泰坦与全军狂热', nameEn: 'Iron · Scorched Breakthrough', desc: '轨道空降老兵泰坦 + 全军 14s 超频狂热 + 超武 -25s（铁腕路线 +1）', tone: 'amber' },
          { id: 'drop_prism', tag: '光棱破甲', name: '空投双老兵光棱', nameEn: 'Twin Veteran Prisms', desc: '前线再空降 2 台老兵光棱坦克，撕碎敌方重甲与塔群', tone: 'gold' },
        ]);
        this.setStage(1);
      }
      // 节拍 4（Boss 终极反扑）：敌方主基地半血以下，沃尔科夫放出近卫天启 Boss（含 50% 血量二阶段过载与蓄力预警）！
      if (!this.beats.has('lastStand') && eYard && eYard.hp < eYard.maxHp * 0.58) {
        this.beats.add('lastStand');
        const guard = spawnDropUnit(w, 'enemy', 'apoc', eYard.x - 4, eYard.y + 4, true);
        if (guard) {
          guard.isBoss = true;
          guard.bossSkillCd = 45;
          w.addXp(guard, 260);
          w.events.push({ type: 'cameraFocus', x: guard.x, y: guard.y, dur: 2.2 });
        }
        spawnDropUnit(w, 'enemy', 'rocket', eYard.x - 2, eYard.y + 5, false);
        this.banner('danger', '⚠ 沃尔科夫近卫天启出击！', '敌方指挥部濒临崩塌，终极老兵天启坦克已投入死守！');
        this.eva('enemy', '沃尔科夫元帅 · 绝境反击', 'danger', '休想踏入指挥部半步！',
          '启动近卫装甲协议！老兵「天启」重坦，碾碎这群渡桥的入侵者！');
        this.setStage(2);
      }
    } else if (m.id === 'obsidian_core') {
      const aliveNpowers = w.buildingsOf('enemy').filter(b => b.type === 'npower').length;
      if (!this.beats.has('nukeDown') && this.initEnemyNpowers > 0 && aliveNpowers < this.initEnemyNpowers) {
        this.beats.add('nukeDown');
        w.credits.player += 2000;
        // 电网连锁过载：立即 EMP 瘫痪敌方全部磁暴线圈 6 秒！
        let stunnedCoils = 0;
        for (const b of w.buildingsOf('enemy')) {
          if (b.type === 'tesla' || b.type === 'laser') {
            b.stun = Math.max(b.stun || 0, 6 * TICK_RATE);
            w.fx.push({ type: 'emp', side: 'player', x: b.x, y: b.y, r: 2.8, ttl: 24, max: 24 });
            stunnedCoils++;
          }
        }
        const pYard = w.buildingsOf('player')[0];
        const rx = (pYard?.x ?? 18) + 6, ry = (pYard?.y ?? 78) - 6;
        spawnDropUnit(w, 'player', 'titan', rx, ry, true);
        w.tod = 'night';
        w.weather = 'rain';
        w.events.push({ type: 'weatherShift', tod: 'night', weather: 'rain', lightning: true });
        this.banner('gold', `敌方核电殉爆 · 军费 +$2,000`, `磁暴电网瘫痪 6 秒（${stunnedCoils} 座防塔离线）！轨道增援泰坦抵达！`);
        this.eva('ally_cmd', '陈凛上校 · 战地突击', 'gold', '连锁核爆 · 电网瘫痪！',
          '就是现在！核电殉爆引发了全谷过载，敌方磁暴线圈暂时停机！选好增援立刻全军突击！');
        if (w.tickCount <= 180 * TICK_RATE) {
          this.completeBonus(1500, '3 分钟闪电破核达成', '高速突袭摧毁首座核电站！总部额外拨发 $1,500 闪电突袭奖金！');
        }
        offerTacticalChoice(w, '✦ 第 II 幕高潮 · 峡谷路线抉择', '趁敌方电网离线，选择你的战术与路线立场', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 精准控灾', name: '稳态光棱突击与战地抢修', nameEn: 'Guardian · Precision Containment', desc: '控制核辐射扩散：空降光棱+焊修组+全军急救 35%+$600（仁帅 +1）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 过载强破', name: '铁血泰坦强攻 + 超武提速', nameEn: 'Iron · Overload Assault', desc: '引爆电网余能：空降老兵泰坦+14s狂热+超武冷却-25s（铁腕 +1）', tone: 'amber' },
          { id: 'tech_rush', tag: '科技压制', name: '全军技能 -60% 冷却', nameEn: 'Tech Surge -60% CD', desc: '全部支援技与超武冷却缩减 60%，3 台主力晋升老兵', tone: 'gold' },
        ]);
      }
      if (!this.beats.has('stage2') && aliveNpowers === 0) {
        this.beats.add('stage2');
        // 敌方绝望反扑：升空一艘 Boss 基洛夫飞艇！
        if (eYard) {
          const kb = addUnitNear(w, 'enemy', 'kirov', eYard.x - 4, eYard.y + 4);
          if (kb) {
            kb.isBoss = true;
            kb.bossSkillCd = 60;
            w.issueCommand('enemy', { type: 'attackmove', ids: [kb.id], x: 48, y: 48 });
            w.events.push({ type: 'cameraFocus', x: kb.x, y: kb.y, dur: 2.2 });
          }
        }
        this.eva('enemy', '沃尔科夫元帅 · 紧急指令', 'danger', '基洛夫空艇紧急升空！',
          '炸毁反应堆又怎样？让高空基洛夫把整条峡谷炸成废墟！', 'boss_kirov');
        this.setStage(1);
      }
      if (!this.beats.has('finale2') && eYard && eYard.hp < eYard.maxHp * 0.5) {
        this.beats.add('finale2');
        this.setStage(2);
      }
    } else if (m.id === 'orbital_endgame') {
      const enemyFlagships = w.unitsOf('enemy').filter(u => u.type === 'carrier' || u.type === 'kirov').length;
      // 支线悬赏：率先击坠任一旗舰
      if (!this.bonusDone && this.initEnemyFlagships > 0 && enemyFlagships < this.initEnemyFlagships) {
        w.superCd.player = Math.max(0, (w.superCd.player || 0) - 25 * TICK_RATE);
        this.completeBonus(2000, '敌方空天旗舰陨落！', '天基轨道炮充能加速 25 秒 + $2,000 斩首赏金！把剩下的敌舰全部打下来！');
      }
      // 节拍 2：22s 敌方天启空降反击
      if (!this.beats.has('redDrop') && w.tickCount >= 22 * TICK_RATE) {
        this.beats.add('redDrop');
        const ap = spawnDropUnit(w, 'enemy', 'apoc', 48, 44, true);
        if (ap) w.issueCommand('enemy', { type: 'attackmove', ids: [ap.id], x: 24, y: 72 });
        this.eva('enemy', '沃尔科夫元帅 · 轨道突击', 'danger', '重装天启空降中线！',
          '你们的地面阵线不堪一击！天启突击群，给我碾平盟军中轴！');
      }
      // 节拍 3（破晓总攻）：28s 或敌方旗舰 ≤1 → 破晓降临 + 满级 Lv3 王牌泰坦空降 + 终局三选一
      if (!this.beats.has('dawnBreak') && (w.tickCount >= 28 * TICK_RATE || enemyFlagships <= 1)) {
        this.beats.add('dawnBreak');
        const pYard = w.buildingsOf('player')[0];
        const rx = (pYard?.x ?? 18) + 8, ry = (pYard?.y ?? 78) - 8;
        const ace = spawnDropUnit(w, 'player', 'titan', rx, ry, true);
        if (ace) w.addXp(ace, 680, { silent: true }); // 满级 Lv3 王牌泰坦！
        addUnitNear(w, 'player', 'gunship', rx + 2.5, ry - 1.5);
        w.tod = 'dawn';
        w.weather = 'mist';
        w.events.push({ type: 'weatherShift', tod: 'dawn', weather: 'mist', lightning: false });
        this.banner('gold', '破晓总攻 · Lv3 王牌泰坦空降', '晨光划破夜空，满级王牌泰坦与浮空炮艇加入终局决战！');
        this.eva('ally_cmd', '陈凛上校 · 轨道总指挥部', 'gold', '天基破晓 · 决胜时刻',
          '黎明来了！满级 Lv3 精英王牌「泰坦」已空降战区，下达最终增援命令，撕碎红军平原封锁线！', 'reinf_arrived');
        offerTacticalChoice(w, '✦ 第 IV 幕高潮 · 破晓路线抉择', '以精准护城还是全频轨道火力击穿平原封锁线？', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 精准破晓', name: '破晓护盾与光棱抢修组', nameEn: 'Guardian · Precision Dawn', desc: '保全平原城防：空降老兵光棱 + 工程师 + 全军急救 35% + $600（仁帅 +1）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 轨道毁灭', name: '天基过载泰坦总攻', nameEn: 'Iron · Orbital Annihilation', desc: '绝不手软：空降老兵泰坦 + 14s 全军狂热 + 超武冷却 -25s（铁腕 +1）', tone: 'amber' },
          { id: 'drop_titan', tag: '机甲王牌', name: '轨道双泰坦空降', nameEn: 'Twin Orbital Titans', desc: '在决战前线空降 2 台老兵泰坦重甲，正面碾碎敌阵', tone: 'gold' },
        ]);
        this.setStage(1);
      }
      if (!this.beats.has('finale3') && eYard && eYard.hp < eYard.maxHp * 0.5) {
        this.beats.add('finale3');
        this.setStage(2);
      }
    } else if (m.id === 'urban_purge') {
      const remainingBunkers = this.urbanBunkerIds.filter(id => {
        const b = w.entities.get(id);
        return b && !b.dead && b.side === 'enemy' && (b.garrison?.length || 0) > 0;
      }).length;
      if (!this.bonusDone && this.urbanBunkerIds.length > 0 && remainingBunkers === 0) {
        this.completeBonus(1600, '废墟市区全堡垒肃清！', '十字路口火力网已彻底拔除！战区嘉奖 $1,600 与 +40% 战术狂热已下发！');
      }
      if (!this.beats.has('urbanDrop') && (w.tickCount >= 32 * TICK_RATE || remainingBunkers <= 1 || w.stats.player.kills >= 5)) {
        this.beats.add('urbanDrop');
        const pYard = w.buildingsOf('player')[0];
        const dx = Math.min(w.w - 16, (pYard?.x ?? 18) + 16);
        const dy = Math.max(16, (pYard?.y ?? 78) - 16);
        spawnDropUnit(w, 'player', 'titan', dx, dy, true);
        spawnDropUnit(w, 'player', 'prism', dx + 2.2, dy - 1.2, true);
        spawnDropUnit(w, 'player', 'flamer', dx - 1.6, dy + 1.6, false);
        w.events.push({ type: 'podLand', x: dx, y: dy });
        w.tod = 'night';
        w.weather = 'rain';
        w.events.push({ type: 'weatherShift', tod: 'night', weather: 'rain', lightning: true });
        this.banner('gold', '市区重装空降抵达', '泰坦机甲与光棱支援队降临都市大道，挑选强攻指令击穿废墟防线！');
        this.eva('enemy', '沃尔科夫元帅 · 暗影游击频道', 'danger', '废墟巷战才刚刚开始！',
          '烧掉几座地堡就以为赢了？火箭炮营，把整条中心大道炸平！');
        offerTacticalChoice(w, '✦ 第 III 幕高潮 · 都市路线抉择', '逐栋精准救民（仁帅）还是铁拳夷平巷道（铁腕）？', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 护民清剿', name: '光棱精准清楼与战地急救', nameEn: 'Guardian · Civilian Shield', desc: '精准拔点不毁街区：空降光棱 + 焊修工程师 + 全军急救 35% + $600（仁帅 +1）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 焦土平推', name: '泰坦焦土破城总攻', nameEn: 'Iron · Raze the Sector', desc: '重装开道：空降老兵泰坦 + 全军 14s 狂热 + 超武冷却 -25s（铁腕 +1）', tone: 'amber' },
          { id: 'surge_ammo', tag: '巷战强冲', name: '全军超频 + $1,000', nameEn: 'Overclock & $1,000', desc: '全军 14 秒狂热加速 + 35% 急救 + $1,000 军费', tone: 'gold' },
        ]);
        this.setStage(1);
      }
      if (!this.beats.has('urbanFinale') && eYard && eYard.hp < eYard.maxHp * 0.55) {
        this.beats.add('urbanFinale');
        this.setStage(2);
      }
    } else if (m.id === 'arctic_citadel') {
      const aliveBosses = w.unitsOf('enemy').filter(u => u.type === 'volkov' || u.type === 'apoc').length;
      if (!this.bonusDone && this.initArcticBosses > 0 && aliveBosses < this.initArcticBosses && w.tickCount <= 240 * TICK_RATE) {
        w.superCd.player = Math.max(0, (w.superCd.player || 0) - 30 * TICK_RATE);
        this.completeBonus(2200, '斩首极地重甲旗舰！', '天基离子炮冷却缩短 30 秒 + $2,200 极地赏金！乘胜攻破雪原最高要塞！');
      }
      if (!this.beats.has('arcticDawn') && (w.tickCount >= 34 * TICK_RATE || aliveBosses <= 1)) {
        this.beats.add('arcticDawn');
        const pYard = w.buildingsOf('player')[0];
        const rx = (pYard?.x ?? 18) + 8, ry = (pYard?.y ?? 78) - 8;
        const aceCarrier = spawnDropUnit(w, 'player', 'carrier', rx, ry, true);
        if (aceCarrier) w.addXp(aceCarrier, 680, { silent: true });
        spawnDropUnit(w, 'player', 'titan', rx + 2.5, ry - 2.0, true);
        w.tod = 'day';
        w.weather = 'snow';
        w.events.push({ type: 'weatherShift', tod: 'day', weather: 'snow', lightning: false });
        this.banner('gold', '极光破雪 · Lv3 陨星航母降临', '满级王牌「陨星」航母与泰坦增援抵达冰湖！发起终极总攻！');
        this.eva('ally_cmd', '陈凛上校 · 极地联合司令部', 'gold', '极地终战 · 全军突击！',
          '王牌航母已切入极地上空！选好最终增援，碾平沃尔科夫的雪原要塞！', 'reinf_arrived');
        offerTacticalChoice(w, '✦ 第 V 幕终局 · 极地路线抉择', '决定极地终战的最终信条，定格全战役史诗结局', [
          { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 极光护航', name: '破冰光棱与战地救援组', nameEn: 'Guardian · Aurora Escort', desc: '护送老兵全员凯旋：空降光棱 + 工程师 + 全军急救 35% + $600（仁帅 +1）', tone: 'cyan' },
          { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 冰原铁幕', name: '极地铁拳泰坦毁灭冲击', nameEn: 'Iron · Arctic Hammer', desc: '绝对武力终结沃尔科夫：空降老兵泰坦 + 14s 狂热 + 超武 -25s（铁腕 +1）', tone: 'amber' },
          { id: 'tech_rush', tag: '极地超频', name: '全军技能 -60% 冷却', nameEn: 'Tech Surge -60% CD', desc: '全部支援技与超武冷却缩减 60%，3 台主力晋升老兵', tone: 'gold' },
        ]);
        this.setStage(1);
      }
      if (!this.beats.has('arcticFinale') && eYard && eYard.hp < eYard.maxHp * 0.5) {
        this.beats.add('arcticFinale');
        this.setStage(2);
      }
    }
  }
}
