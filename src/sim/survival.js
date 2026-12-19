// PR #19 无尽波次肉鸽生存模式引擎（纯模拟层，零 DOM，100% 确定性 —— 全程仅用 world.rng()，完全兼容录像回放与快存）
// 玩家守卫基地迎战无限递增波次，每清一波触发肉鸽 3 选 1 永久/爆发强化，每 3 波降临 Boss 决战与天象骤变！

import { BUILDINGS, T, TICK_RATE, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { addSurge, offerTacticalChoice } from './rewards.js';

export const SURVIVAL_PERKS = [
  { id: 'perk_fire', tag: '火力超载', name: '穿甲超载 +18%', desc: '全军永久火力 +18%（可无限叠加）', tone: 'amber' },
  { id: 'perk_armor', tag: '纳米装甲', name: '复合减伤 +15%', desc: '全军与建筑永久减伤 15%，并急救全员 35% 耐久', tone: 'cyan' },
  { id: 'perk_turret', tag: '堡垒空投', name: '双联防御塔空投', desc: '基地前沿自动落成 2 座防御塔（激光 + 电磁/磁暴）并补 $400', tone: 'cyan' },
  { id: 'perk_ace', tag: '王牌增援', name: '空降老兵旗舰', desc: '轨道空投 1 台老兵泰坦机甲（蓝）/ 天启重坦（红）驰援基地', tone: 'gold' },
  { id: 'perk_econ', tag: '军工补给', name: '星际军费 +$1,400', desc: '立即获得 $1,400 军费，且采矿效率永久 +25%', tone: 'gold' },
  { id: 'perk_speed', tag: '涡轮增压', name: '机动 +18% · 减冷', desc: '全军永久机动 +18%，所有指挥官技能与超武冷却锐减 50%', tone: 'cyan' },
  { id: 'perk_repair', tag: '全军大修', name: '基地全体满血', desc: '全体建筑与部队恢复 100% 耐久与护盾，额外补发 $500', tone: 'gold' },
  { id: 'perk_super', tag: '超武直通', name: '轨道打击解禁', desc: '立即解锁超级武器并将当前冷却压至 10 秒内就绪', tone: 'amber' },
];

export const SURVIVAL_PERK_MAP = Object.fromEntries(SURVIVAL_PERKS.map(p => [p.id, p]));

const PREP_FIRST_TICKS = 15 * TICK_RATE;
const PREP_BETWEEN_TICKS = 14 * TICK_RATE;
const EARLY_CALL_BONUS = 250;

function canFootprint(world, def, tx, ty) {
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!world.inBounds(x, y)) return false;
      const idx = world.idx(x, y);
      if (world.tiles[idx] !== T.GRASS || world.ore[idx] > 0 || world.bgrid[idx] !== -1) return false;
    }
  }
  return world.unitsInFootprint(tx, ty, def.w, def.h).length === 0;
}

function addBuildingNear(world, side, type, cx, cy, maxR = 14) {
  const def = BUILDINGS[type];
  if (!def) return null;
  const bx = Math.round(cx - def.w / 2), by = Math.round(cy - def.h / 2);
  for (let r = 0; r <= maxR; r++) {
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

function addUnitNear(world, side, type, x, y) {
  const fly = !!UNITS[type]?.fly;
  const bx = Math.max(2, Math.min(world.w - 3, Math.floor(x)));
  const by = Math.max(2, Math.min(world.h - 3, Math.floor(y)));
  if (fly) return world.addUnit(side, type, bx + 0.5, by + 0.5);
  const spot = nearestOpen(world, bx, by, 10);
  return spot ? world.addUnit(side, type, spot.x + 0.5, spot.y + 0.5) : null;
}

// 供 rewards.js pickTacticalChoice 调用：执行肉鸽词条强化
export function applySurvivalPerk(world, side, perkId) {
  const perk = SURVIVAL_PERK_MAP[perkId];
  if (!perk) return false;
  const up = world.upgrades[side];
  const faction = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
  const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
  const ax = yard ? yard.x + 4 : 24, ay = yard ? yard.y - 4 : 72;

  if (perkId === 'perk_fire') {
    up.fire = +(up.fire * 1.18).toFixed(3);
    world.fx.push({ type: 'text', text: '火力超载 +18%!', color: '#ffbe4d', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_armor') {
    up.armor = +(up.armor * 0.85).toFixed(3);
    up.barmor = +(up.barmor * 0.85).toFixed(3);
    for (const e of world.entities.values()) {
      if (e.side === side && !e.dead) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.35);
    }
    world.fx.push({ type: 'text', text: '纳米复合甲 +15% 减伤!', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_turret') {
    const t2 = faction === 'enemy' ? 'tesla' : 'railgun';
    const b1 = addBuildingNear(world, side, 'laser', ax + 3, ay - 3, 14);
    const b2 = addBuildingNear(world, side, t2, ax + 5, ay - 1, 14);
    if (b1) world.fx.push({ type: 'podLand', x: b1.x, y: b1.y, r: 2.0, ttl: 20, max: 20 });
    if (b2) world.fx.push({ type: 'podLand', x: b2.x, y: b2.y, r: 2.0, ttl: 20, max: 20 });
    world.credits[side] += 400;
    world.events.push({ type: 'place', x: ax, y: ay });
  } else if (perkId === 'perk_ace') {
    const unitType = faction === 'enemy' ? 'apoc' : 'titan';
    const u = addUnitNear(world, side, unitType, ax + 2, ay - 2);
    if (u) {
      u.dropPod = u.maxDropPod = 26;
      world.addXp(u, 280);
      world.stats[side].built++;
      world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.4, ttl: 22, max: 22 });
    }
    world.events.push({ type: 'podLand', x: ax, y: ay });
  } else if (perkId === 'perk_econ') {
    world.credits[side] += 1400;
    up.mine = +(up.mine * 1.25).toFixed(3);
    world.fx.push({ type: 'text', text: '+$1,400 · 采矿 +25%', color: '#ffd866', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'deposit', x: ax, y: ay });
  } else if (perkId === 'perk_speed') {
    up.speed = +(up.speed * 1.18).toFixed(3);
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.5);
    if (world.superCd?.[side] > 0) world.superCd[side] = Math.floor(world.superCd[side] * 0.5);
    world.fx.push({ type: 'text', text: '涡轮增压 +18% · 冷却减半', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_repair') {
    for (const e of world.entities.values()) {
      if (e.side === side && !e.dead) {
        e.hp = e.maxHp;
        if (e.maxShield > 0) e.shield = e.maxShield;
      }
    }
    world.credits[side] += 500;
    world.fx.push({ type: 'pulse', side, x: ax, y: ay, r: 4.5, ttl: 22, max: 22 });
    world.events.push({ type: 'ready', kind: 'building' });
  } else if (perkId === 'perk_super') {
    up.owned.add('super');
    world.superCd[side] = Math.min(world.superCd[side] || 10 * TICK_RATE, 10 * TICK_RATE);
    world.fx.push({ type: 'text', text: '超武已解禁 · 10s 就绪!', color: '#ffbe4d', x: ax, y: ay - 0.8, ttl: 85, max: 85 });
    world.events.push({ type: 'techDone' });
  }

  if (world.survivalState) {
    world.survivalState.perks = [...(world.survivalState.perks || []), perkId];
  }
  return true;
}

export class SurvivalDirector {
  constructor(world) {
    this.world = world;
    this.wave = 0;
    this.wavesCleared = 0;
    this.phase = 'prep'; // 'prep' | 'active'
    this.nextWaveTick = PREP_FIRST_TICKS;
    this.waveSpawnedCount = 0;
    this.perks = [];
    this.setup();
  }

  setup() {
    const w = this.world;
    // 移除敌方默认基地与初始部队，保留纯净无尽守城战区
    for (const e of [...w.entities.values()]) {
      if (e.side !== 'player' && e.side !== 'neutral') {
        if (e.kind === 'building') {
          for (let dy = 0; dy < e.h; dy++)
            for (let dx = 0; dx < e.w; dx++)
              if (w.inBounds(e.tx + dx, e.ty + dy)) w.bgrid[w.idx(e.tx + dx, e.ty + dy)] = -1;
        }
        w.entities.delete(e.id);
      }
    }

    const yard = w.buildingsOf('player')[0];
    const px = yard?.x ?? 18, py = yard?.y ?? 78;
    const isRed = w.sides.player.faction === 'enemy';
    addBuildingNear(w, 'player', 'power', px - 4, py + 2);
    addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
    addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
    addBuildingNear(w, 'player', 'laser', px + 8, py - 6);
    const mbt = isRed ? 'tyrant' : 'cheetah';
    for (const [t, dx, dy] of [[mbt, 6, -5], [mbt, 8, -3], ['rifle', 7, -6], ['rifle', 5, -7], ['rocket', 9, -5]]) {
      addUnitNear(w, 'player', t, px + dx, py + dy);
    }
    w.credits.player = Math.max(w.credits.player, 6000);
    this.syncState();
    w.events.push({
      type: 'eva', speaker: 'eva', callsign: 'EVA · 无尽守城中枢', tone: 'ally',
      title: '无尽波次防御战启动',
      text: '指挥官！敌军无尽装甲潮将在 15 秒后从北/东多路逼近。每清退一波即可触发肉鸽三选一永久强化！',
    });
    w.events.push({ type: 'dramaBanner', level: 'info', title: '无尽生存模式 · 守卫基地', sub: '第 1 波将在 15 秒后袭来 · 可随时点击「立即召波」抢先赚取 $250' });
  }

  syncState() {
    const w = this.world;
    const hostiles = w.unitsOf('enemy').length;
    w.survivalState = {
      wave: this.wave,
      wavesCleared: this.wavesCleared,
      phase: this.phase,
      nextWaveTick: this.nextWaveTick,
      remaining: hostiles,
      total: this.waveSpawnedCount,
      isBoss: this.wave > 0 && this.wave % 3 === 0,
      score: this.wavesCleared * 1000 + (w.stats.player?.kills || 0) * 35 + Math.floor((w.stats.player?.killsValue || 0) / 10),
      perks: this.world.survivalState?.perks || this.perks,
    };
    this.perks = w.survivalState.perks;
  }

  callNextWaveEarly() {
    const w = this.world;
    if (w.winner || this.phase !== 'prep') return false;
    if (this.nextWaveTick > w.tickCount + 15) {
      w.credits.player += EARLY_CALL_BONUS;
      const yard = w.buildingsOf('player')[0];
      if (yard) {
        w.fx.push({ type: 'text', text: `抢先召波 +$${EARLY_CALL_BONUS}`, color: '#6df2ff', x: yard.x, y: yard.y - 1.2, ttl: 70, max: 70 });
      }
      w.events.push({ type: 'deposit', x: yard?.x ?? 20, y: yard?.y ?? 76 });
    }
    this.spawnWave(this.wave + 1);
    return true;
  }

  waveRoster(waveNo) {
    const isBoss = waveNo % 3 === 0;
    const scale = 1 + Math.max(0, waveNo - 1) * 0.25;
    const roster = [];
    const pushN = (type, count) => { for (let i = 0; i < count; i++) roster.push(type); };

    if (waveNo === 1) {
      pushN('rifle', 4); pushN('rocket', 2); pushN('cheetah', 2);
    } else if (waveNo === 2) {
      pushN('rifle', 4); pushN('rocket', 3); pushN('tyrant', 2); pushN('hunter', 2);
    } else if (waveNo === 3) {
      pushN('tyrant', 3); pushN('mlrs', 1); pushN('rocket', 3); pushN('apoc', 1);
    } else if (waveNo === 4) {
      pushN('prism', 2); pushN('hunter', 3); pushN('ghost', 2); pushN('tyrant', 2);
    } else if (waveNo === 5) {
      pushN('mirage', 2); pushN('sniper', 2); pushN('tyrant', 3); pushN('mlrs', 2); pushN('reaper', 2);
    } else if (waveNo === 6) {
      pushN('kirov', 1); pushN('apoc', 2); pushN('tyrant', 3); pushN('hunter', 3);
    } else {
      // 第 7 波起无限混合递增编队
      pushN('tyrant', Math.min(8, Math.round(2 + scale * 1.1)));
      pushN('prism', Math.min(5, Math.floor(waveNo / 2)));
      pushN('mlrs', Math.min(4, Math.floor(waveNo / 3)));
      pushN('hunter', Math.min(5, 2 + Math.floor(waveNo / 3)));
      if (waveNo % 2 === 0) pushN('reaper', Math.min(4, Math.floor(waveNo / 2)));
      if (isBoss) {
        pushN('apoc', Math.min(3, Math.floor(waveNo / 3)));
        pushN('kirov', Math.min(2, Math.floor(waveNo / 4)));
        if (waveNo >= 9) pushN('carrier', 1);
      }
    }
    return { roster, isBoss };
  }

  spawnWave(waveNo) {
    const w = this.world;
    this.wave = waveNo;
    this.phase = 'active';
    const { roster, isBoss } = this.waveRoster(waveNo);

    // 三路外围进攻走廊（东北、正北、正东），随波次扩展多路夹击
    const anchors = [
      { x: w.w - 10, y: 10 },
      { x: 24, y: 8 },
      { x: w.w - 8, y: w.h - 24 },
    ];
    const flankCount = waveNo >= 5 ? 3 : waveNo >= 2 ? 2 : 1;
    const hpMul = 1 + Math.max(0, waveNo - 3) * 0.14;
    const dmgMul = 1 + Math.max(0, waveNo - 5) * 0.08;
    const pYard = w.buildingsOf('player')[0] || { x: 18, y: 78 };

    const ids = [];
    roster.forEach((type, idx) => {
      const flank = anchors[idx % flankCount];
      const ox = (w.rng() - 0.5) * 8;
      const oy = (w.rng() - 0.5) * 8;
      const u = addUnitNear(w, 'enemy', type, flank.x + ox, flank.y + oy);
      if (!u) return;
      if (hpMul > 1) {
        u.maxHp = Math.round(u.maxHp * hpMul);
        u.hp = u.maxHp;
      }
      if (dmgMul > 1) u.dmgMul = (u.dmgMul || 1) * dmgMul;
      if (isBoss && ['apoc', 'kirov', 'carrier', 'titan'].includes(type)) {
        w.addXp(u, waveNo >= 6 ? 650 : 260);
      }
      ids.push(u.id);
    });

    this.waveSpawnedCount = ids.length;
    if (ids.length) {
      w.issueCommand('enemy', { type: 'attackmove', ids, x: pYard.x, y: pYard.y });
    }

    // 动态天象周期：每波或 Boss 波拉满氛围张力
    const cycle = [
      { tod: 'dawn', weather: 'mist', lightning: false },
      { tod: 'day', weather: 'clear', lightning: false },
      { tod: 'dusk', weather: 'rain', lightning: true },
      { tod: 'night', weather: 'rain', lightning: true },
      { tod: 'dawn', weather: 'snow', lightning: false },
      { tod: 'night', weather: 'clear', lightning: false },
    ];
    const env = isBoss ? { tod: 'night', weather: 'rain', lightning: true } : cycle[(waveNo - 1) % cycle.length];
    w.events.push({ type: 'weatherShift', ...env });

    if (isBoss) {
      w.events.push({ type: 'bossAlert', unitType: waveNo >= 6 ? 'kirov' : 'apoc', x: anchors[0].x, y: anchors[0].y });
      w.events.push({
        type: 'dramaBanner', level: 'danger',
        title: `⚠ 第 ${waveNo} 波 · BOSS 终极重装压境！`,
        sub: `${ids.length} 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！`,
      });
    } else {
      w.events.push({
        type: 'dramaBanner', level: 'info',
        title: `第 ${waveNo} 波敌军进攻！`,
        sub: `${ids.length} 个作战单位从 ${flankCount} 路逼近防线`,
      });
      w.events.push({ type: 'siren', x: anchors[0].x, y: anchors[0].y });
    }
    this.syncState();
  }

  offerWavePerks(waveNo) {
    const w = this.world;
    // 用 world.rng() 确定性抽取 3 张不重复的肉鸽强化卡
    const pool = SURVIVAL_PERKS.filter(p => !(p.id === 'perk_super' && w.upgrades.player.owned.has('super')));
    const picked = [];
    const avail = [...pool];
    for (let i = 0; i < 3 && avail.length; i++) {
      const idx = Math.floor(w.rng() * avail.length);
      picked.push(avail.splice(idx, 1)[0]);
    }
    offerTacticalChoice(
      w,
      `✦ 第 ${waveNo} 波清场 · 肉鸽强化三选一`,
      '选择一项永久/爆发战区强化，迎接更猛烈的下一波攻势！',
      picked,
    );
  }

  tick() {
    const w = this.world;
    if (w.winner) return;

    if (this.phase === 'prep') {
      if (w.tickCount >= this.nextWaveTick) {
        this.spawnWave(this.wave + 1);
      } else if (w.tickCount % 15 === 0) {
        this.syncState();
      }
      return;
    }

    // Active wave: 定期督战防敌军卡角停滞
    const enemies = w.unitsOf('enemy');
    if (enemies.length === 0) {
      this.wavesCleared = this.wave;
      this.phase = 'prep';
      this.nextWaveTick = w.tickCount + PREP_BETWEEN_TICKS;
      const bounty = 350 + this.wave * 120;
      w.credits.player += bounty;
      if (w.rewards) w.rewards.bountyEarned += bounty;
      addSurge(w, 30);
      w.events.push({
        type: 'dramaBanner', level: 'gold',
        title: `✦ 第 ${this.wave} 波击退 · 赏金 +$${bounty}`,
        sub: '肉鸽强化三选一已就绪！下一波将在 14 秒后到来',
      });
      this.offerWavePerks(this.wave);
      this.syncState();
      return;
    }

    if (w.tickCount % 90 === 0) {
      const pTarget = w.buildingsOf('player')[0] || w.unitsOf('player')[0];
      if (pTarget) {
        const stalled = enemies.filter(u => !u.path && u.targetId == null).map(u => u.id);
        if (stalled.length) w.issueCommand('enemy', { type: 'attackmove', ids: stalled, x: pTarget.x, y: pTarget.y });
      }
    }
    if (w.tickCount % 15 === 0) this.syncState();
  }
}
