// V53 面向对象活体世界引擎（OOP Living Actors & Spatial Event Bus）
// 让战场上的每一类物体（树木/矿晶/野生动物/基地地勤/建筑/炮塔/士兵/坦克/机甲/路灯/残骸/水域）
// 都拥有独立的类、生命周期状态机（idle/working/reacting/alert/panic/damaged/celebrating）、
// 自主待机动作、物理弹性事件反应、专属程序化拟音、微特效与“万物皆可互动（Poke Anything）”彩蛋！
// 严守展示层隔离：零污染 src/sim/ 确定性，8×8 空间网格分发，单帧开销 < 0.3ms，兼容 Node 无头单测。

import * as THREE from '../../vendor/three.module.min.js';
import { T, UNITS } from '../config.js';
import { isEn } from '../i18n.js';

const CELL_SIZE = 8;
const _tmpDummy = new THREE.Object3D();
const _tmpMat = new THREE.Matrix4();

// 经典《红警 / 星际 / 魔兽》连续点选单位彩蛋微语（3/5/7 次连点触发，中英零泄漏）
export const UNIT_POKE_EASTER_EGGS = {
  titan: {
    zh: ['装甲板敲得咚咚响，长官有急事？', '再戳反应堆外壳，电磁炮就要走火了！', '神盾泰坦不是敲钟用的，长官！'],
    en: ['Quit tapping the armor plating, Commander!', 'Poke the reactor one more time and the railgun sneezes!', 'This Titan is a war machine, not a doorbell!'],
  },
  apoc: {
    zh: ['四条履带都快急得冒烟了，快指个目标！', '天启很重，戳不动，不如派我去碾平他们！', '再点我就开启聚变冲锋撞过去了！'],
    en: ['Four treads itching for action—point me at something!', 'Too heavy to tickle—send me to crush them instead!', 'One more click and I engage Fusion Overdrive!'],
  },
  kirov: {
    zh: ['基洛夫报道……等等，别戳气囊，会漏气的！', '放心，我们飞得慢是因为炸弹装太满了！', '热气球？你再说一遍试试，指挥官！'],
    en: ['Kirov reporting... hey, careful poking the hull!', 'We fly slow because the bomb bay is packed!', 'Call it a blimp one more time, Commander!'],
  },
  prism: {
    zh: ['别对着棱镜呵气，刚擦亮的光学镜片！', '三台光棱连成一线，谁来谁融化！', '需要帮你把对面基地烤成七分熟吗？'],
    en: ['Hey! I just polished those crystal lenses!', 'Link three Prisms together and watch armor melt!', 'Want their base medium-rare or well-done?'],
  },
  harvester: {
    zh: ['采矿很累的，别老催我，矿车已经满油门了！', '小心对面工程师偷我车，给我派个保镖呗！', '金币都在矿斗里呢，急啥！'],
    en: ['Hauling ore is honest work—stop rushing me!', 'Send an escort before an enemy Engineer steals my rig!', 'Credits are in the hopper, keep your helmet on!'],
  },
  engineer: {
    zh: ['看见对面瘫痪的天启了吗？给我十秒，车归咱！', '扳手在手，天下我有——修桥抢塔样样精通！', '别把我当步兵往机枪口里送啊长官！'],
    en: ['See that stunned Apocalypse? Give me ten seconds!', 'Wrench in hand—bridges, turrets, enemy rigs, all mine!', 'I fix tanks, Commander, I do not soak machine-gun fire!'],
  },
  hero: {
    zh: ['英雄就位！需要我给旁边炮塔超频充电吗？', '别一直戳通讯器，前线战况正酣呢！', '传奇可不是靠原地罚站打出来的！'],
    en: ['Hero standing by—need a turret overcharged?', 'Quit jamming my comms, there is a war to win!', 'Legends are forged on the front, not standing still!'],
  },
  infantry: {
    zh: ['长官，别老戳头盔，容易晕！', '靴子磨穿了都还没发双倍津贴呢！', '有敌情直接下令，我们随时冲锋！'],
    en: ['Quit tapping my helmet, sir—my ears are ringing!', 'We walk everywhere and still no combat-boot bonus!', 'Just point at the enemy and we roll!'],
  },
  default: {
    zh: ['引擎怠速嗡嗡响，随时听候调遣！', '炮管已经预热完毕，指哪打哪！', '再戳仪表盘就要跳故障码了，长官！'],
    en: ['Engine idling hot—awaiting your mark!', 'Barrel warmed up and ready to bark!', 'Tap the dashboard again and the check-engine light stays on!'],
  },
};

function pokePoolForUnit(unit) {
  if (!unit) return UNIT_POKE_EASTER_EGGS.default;
  if (UNIT_POKE_EASTER_EGGS[unit.type]) return UNIT_POKE_EASTER_EGGS[unit.type];
  const def = UNITS[unit.type];
  if (def?.uniqueHero) return UNIT_POKE_EASTER_EGGS.hero;
  if (def?.inf) return UNIT_POKE_EASTER_EGGS.infantry;
  return UNIT_POKE_EASTER_EGGS.default;
}

// =========================================================================
// 基类：LivingActor（一切活体对象的统一 OOP 接口、状态机与弹簧物理内核）
// =========================================================================

export class LivingActor {
  constructor({ id, kind, x = 0, y = 0, z = 0, radius = 1.0, stiffness = 42, damping = 6.5 } = {}) {
    this.id = id;
    this.kind = kind || 'actor';
    this.x = x;
    this.y = y;
    this.z = z;
    this.radius = radius;

    this.state = 'idle'; // 'idle' | 'working' | 'reacting' | 'alert' | 'panic' | 'damaged' | 'celebrating'
    this.stateT = 0;
    this.phase = (Math.abs(Math.sin(x * 12.9898 + z * 78.233)) * 43758.5453) % (Math.PI * 2);

    // 2D 弹簧倾角与 1D 弹性缩放（爆炸冲击、点选回弹、风力受迫）
    this.stiffness = stiffness;
    this.damping = damping;
    this.springX = 0;
    this.springZ = 0;
    this.velX = 0;
    this.velZ = 0;
    this.scaleBump = 0;
    this.scaleVel = 0;

    this.vfxCd = 0;
    this.soundCd = 0;
    this.barkCd = 0;
    this.pokeCount = 0;
    this.lastPokeAt = -999;
    this.alive = true;
    this._cellKey = null;
  }

  get isSpringActive() {
    return Math.abs(this.springX) > 0.0015 || Math.abs(this.springZ) > 0.0015
      || Math.abs(this.velX) > 0.004 || Math.abs(this.velZ) > 0.004
      || Math.abs(this.scaleBump) > 0.0015 || Math.abs(this.scaleVel) > 0.004;
  }

  setState(next, duration = 0) {
    this.state = next;
    this.stateT = duration;
  }

  applyImpulse(dx, dz, strength = 1) {
    const len = Math.hypot(dx, dz) || 1;
    this.velX += (dx / len) * strength;
    this.velZ += (dz / len) * strength;
  }

  bumpScale(delta) {
    this.scaleVel += delta * 14;
  }

  update(dt, t, ctx) {
    if (!this.alive || dt <= 0) return;
    if (this.vfxCd > 0) this.vfxCd = Math.max(0, this.vfxCd - dt);
    if (this.soundCd > 0) this.soundCd = Math.max(0, this.soundCd - dt);
    if (this.barkCd > 0) this.barkCd = Math.max(0, this.barkCd - dt);
    if (this.stateT > 0) {
      this.stateT -= dt;
      if (this.stateT <= 0) {
        this.stateT = 0;
        this.state = 'idle';
      }
    }
    // 阻尼谐振弹簧积分（极低成本，自然回弹无硬跳）
    if (this.isSpringActive) {
      const step = Math.min(0.05, dt);
      const ax = -this.stiffness * this.springX - this.damping * this.velX;
      const az = -this.stiffness * this.springZ - this.damping * this.velZ;
      this.velX += ax * step;
      this.velZ += az * step;
      this.springX = Math.max(-0.55, Math.min(0.55, this.springX + this.velX * step));
      this.springZ = Math.max(-0.55, Math.min(0.55, this.springZ + this.velZ * step));

      const as = -(this.stiffness * 1.4) * this.scaleBump - (this.damping * 1.3) * this.scaleVel;
      this.scaleVel += as * step;
      this.scaleBump = Math.max(-0.18, Math.min(0.24, this.scaleBump + this.scaleVel * step));
    } else {
      this.springX = this.springZ = this.velX = this.velZ = this.scaleBump = this.scaleVel = 0;
    }
    this.onUpdate(dt, t, ctx);
  }

  // 子类按需覆写
  onUpdate(_dt, _t, _ctx) {}
  onEvent(_ev, _dist, _ctx) {}
  onPoke(_ctx) { return false; }

  emitVfx(ctx, spec) {
    ctx?.particles?.spawn?.(spec);
  }

  emitSound(ctx, foleyKind, opts = {}) {
    if (this.soundCd > 0 && !opts.force) return false;
    this.soundCd = opts.cd ?? 0.35;
    ctx?.sound?.playFoley?.(foleyKind, { x: this.x, y: this.z, gain: opts.gain ?? 1 });
    return true;
  }

  emitBark(ctx, zh, en, color = '#9cf6ff', ttl = 68, opts = {}) {
    const text = isEn() ? en : zh;
    if (!text) return false;
    if (!opts.force && this.barkCd > 0) return false;
    const fx = ctx?.world?.fx;
    if (!fx) return false;
    const dedupeDist = opts.dedupeDist ?? 14;
    let y = this.z - 0.9;
    for (let i = 0; i < fx.length; i++) {
      const f = fx[i];
      if (!f || f.type !== 'text' || f.ttl <= 8) continue;
      if (f.text === text && Math.hypot(f.x - this.x, f.y - y) < dedupeDist) {
        return false; // 邻近同类活体不重复叠字刷屏
      }
    }
    // 若附近已有其他飘字，自动向上阶梯错峰排布避免重叠遮挡
    for (let pass = 0; pass < 3; pass++) {
      let collided = false;
      for (let i = 0; i < fx.length; i++) {
        const f = fx[i];
        if (!f || f.type !== 'text' || f.ttl <= 8) continue;
        if (Math.abs(f.x - this.x) < 4.2 && Math.abs(f.y - y) < 1.35) {
          y -= 1.3;
          collided = true;
          break;
        }
      }
      if (!collided) break;
    }
    this.barkCd = opts.cd ?? 2.2;
    fx.push({ type: 'text', text, color, x: this.x, y, ttl, max: ttl });
    return true;
  }
}

// =========================================================================
// 中间基类：InstancedActor（零额外 Draw-Call，按实例写回 InstancedMesh 矩阵）
// =========================================================================

export class InstancedActor extends LivingActor {
  constructor(opts) {
    super(opts);
    this.meshes = opts.meshes || [];
    this.locals = opts.locals || [];
    this.index = opts.index ?? 0;
    this.sx = opts.sx ?? 1;
    this.sy = opts.sy ?? 1;
    this.sz = opts.sz ?? 1;
    this.ry = opts.ry ?? 0;
    this._dirtyMatrix = false;
  }

  syncInstanceMatrix(extraRx = 0, extraRz = 0, extraScale = 1, extraY = 0) {
    if (!this.meshes.length) return;
    const sc = Math.max(0.15, (1 + this.scaleBump) * extraScale);
    _tmpDummy.position.set(this.x, this.y + extraY, this.z);
    _tmpDummy.scale.set(this.sx * sc, this.sy * sc, this.sz * sc);
    _tmpDummy.rotation.set(this.springZ + extraRx, this.ry, -this.springX + extraRz);
    _tmpDummy.updateMatrix();
    for (let i = 0; i < this.meshes.length; i++) {
      const im = this.meshes[i];
      if (!im || !im.setMatrixAt) continue;
      const loc = this.locals[i];
      if (loc) _tmpMat.copy(_tmpDummy.matrix).multiply(loc);
      else _tmpMat.copy(_tmpDummy.matrix);
      im.setMatrixAt(this.index, _tmpMat);
      if (im.instanceMatrix) im.instanceMatrix.needsUpdate = true;
    }
  }

  onUpdate(_dt, _t, _ctx) {
    if (this.isSpringActive) {
      this._dirtyMatrix = true;
      this.syncInstanceMatrix();
    } else if (this._dirtyMatrix) {
      this._dirtyMatrix = false;
      this.syncInstanceMatrix(0, 0, 1, 0);
    }
  }
}

// =========================================================================
// 1. FoliageActor（树木 / 寒松 / 垂柳 / 灌木 / 芦苇）
// =========================================================================

export class FoliageActor extends InstancedActor {
  constructor(opts) {
    super({ stiffness: 30, damping: 4.8, radius: 1.25, ...opts, kind: opts.kind || 'foliage' });
    this.variant = opts.variant || 'tree'; // 'tree' | 'snowPine' | 'willow' | 'bush' | 'reeds'
    this.tileKey = opts.tileKey || null;
  }

  _shedLeaves(ctx, count = 6) {
    if (this.vfxCd > 0) return;
    this.vfxCd = 0.25;
    const isSnow = this.variant === 'snowPine' || ctx?.world?.weather === 'snow' || ctx?.world?.mapType === 'arctic';
    const col0 = isSnow ? 0xf2f8ff : this.variant === 'willow' ? 0x7fd472 : 0x5ca848;
    const col1 = isSnow ? 0xc8ddf2 : 0xcfa44a;
    for (let i = 0; i < count; i++) {
      const a = this.phase + i * 1.47;
      ctx?.particles?.spawn?.({
        layer: 'smoke',
        x: this.x + Math.cos(a) * 0.45,
        y: this.y + (this.variant === 'bush' ? 0.55 : 1.45),
        z: this.z + Math.sin(a) * 0.45,
        vx: Math.cos(a) * 0.9,
        vy: 0.45 + (i % 3) * 0.25,
        vz: Math.sin(a) * 0.9,
        gravity: 1.4,
        life: 0.85,
        size: isSnow ? 0.14 : 0.12,
        sizeEnd: 0.04,
        col0,
        col1,
        alpha: 0.88,
      });
    }
  }

  onEvent(ev, d, ctx) {
    if (this.tileKey && ctx?.world?.burnedTrees?.has(this.tileKey)) { this.alive = false; return; }
    if (ev.type === 'boom') {
      const falloff = Math.max(0.15, 1 - d / Math.max(1, ev.radius || 9));
      this.applyImpulse(this.x - ev.x, this.z - ev.z, (ev.big ? 3.4 : 2.1) * falloff);
      this.setState('reacting', 1.4);
      this._shedLeaves(ctx, ev.big ? 8 : 4);
      if (d < 6) this.emitSound(ctx, 'foliageRustle', { gain: 0.65 * falloff, cd: 0.9 });
      if (this.variant === 'tree' && d < 5 && ev.big) ctx?.flock?.flush?.(this.x, this.y + 1.5, this.z, 3);
    } else if (ev.type === 'unitPass') {
      const strength = ev.heavy ? 1.45 : 0.65;
      this.applyImpulse(this.x - ev.x, this.z - ev.z, strength);
      this._shedLeaves(ctx, ev.heavy ? 4 : 2);
      if (ev.heavy) this.emitSound(ctx, 'foliageRustle', { gain: 0.4, cd: 1.2 });
    } else if (ev.type === 'lightning') {
      this.applyImpulse(this.x - ev.x, this.z - ev.z, 2.2);
      this._shedLeaves(ctx, 5);
    }
  }

  onPoke(ctx) {
    if (this.tileKey && ctx?.world?.burnedTrees?.has(this.tileKey)) return false;
    this.pokeCount++;
    this.applyImpulse(Math.cos(this.phase + this.pokeCount), Math.sin(this.phase + this.pokeCount), 2.8);
    this.bumpScale(0.06);
    this.setState('reacting', 1.2);
    this._shedLeaves(ctx, 8);
    this.emitSound(ctx, 'foliageRustle', { force: true, gain: 0.95 });
    if (this.variant === 'tree' || this.variant === 'willow' || this.variant === 'snowPine') {
      ctx?.flock?.flush?.(this.x, this.y + 1.6, this.z, 3);
      this.emitSound(ctx, 'birdFlutter', { force: true, gain: 0.7 });
    }
    const isSnow = this.variant === 'snowPine' || ctx?.world?.mapType === 'arctic';
    this.emitBark(ctx,
      isSnow ? '❄ 寒松抖落积雪' : this.variant === 'willow' ? '🌿 垂柳摇曳生风' : '🍃 惊起林间飞鸟',
      isSnow ? '❄ Pine shakes off snow' : this.variant === 'willow' ? '🌿 Willow sways in breeze' : '🍃 Birds flushed from canopy',
      isSnow ? '#d8f0ff' : '#9ff59b',
      58,
      { force: true, cd: 1.6 },
    );
    return true;
  }
}

// =========================================================================
// 2. OreCrystalActor（金矿脉水晶 — 呼吸微尘 + 采掘共鸣 + 叮当清音）
// =========================================================================

export class OreCrystalActor extends InstancedActor {
  constructor(opts) {
    super({ stiffness: 75, damping: 7.5, radius: 1.1, ...opts, kind: 'ore' });
    this.tileIdx = opts.tileIdx ?? -1;
    this.shimmerT = 1.4 + (this.phase % 2.4);
  }

  _hasOre(ctx) {
    if (this.tileIdx < 0 || !ctx?.world?.ore) return true;
    return (ctx.world.ore[this.tileIdx] || 0) > 0;
  }

  _sparkle(ctx, count = 4) {
    if (this.vfxCd > 0) return;
    this.vfxCd = 0.22;
    for (let i = 0; i < count; i++) {
      const a = this.phase + i * 1.9;
      ctx?.particles?.spawn?.({
        layer: 'spark',
        x: this.x + Math.cos(a) * 0.35,
        y: this.y + 0.38,
        z: this.z + Math.sin(a) * 0.35,
        vx: Math.cos(a) * 0.55,
        vy: 0.95 + (i % 3) * 0.35,
        vz: Math.sin(a) * 0.55,
        life: 0.55,
        size: 0.14,
        sizeEnd: 0.02,
        col0: 0xfff4a8,
        col1: 0xffae26,
        alpha: 0.95,
      });
    }
  }

  onUpdate(dt, t, ctx) {
    super.onUpdate(dt, t, ctx);
    if (!this._hasOre(ctx)) return;
    if ((this.shimmerT -= dt) <= 0) {
      this.shimmerT = 2.8 + (this.phase % 2.0);
      if (ctx?.isNearCam?.(this.x, this.z, 26)) {
        ctx?.particles?.spawn?.({
          layer: 'spark',
          x: this.x + Math.cos(t + this.phase) * 0.25,
          y: this.y + 0.32,
          z: this.z + Math.sin(t + this.phase) * 0.25,
          vx: 0, vy: 0.55, vz: 0,
          life: 0.72, size: 0.11, sizeEnd: 0.02, col0: 0xfff2a2, col1: 0xf0a828, alpha: 0.72,
        });
      }
    }
  }

  onEvent(ev, d, ctx) {
    if (!this._hasOre(ctx)) return;
    if (ev.type === 'boom') {
      this.bumpScale(0.11);
      this.applyImpulse(this.x - ev.x, this.z - ev.z, 1.4);
      this._sparkle(ctx, 6);
      if (d < 6) this.emitSound(ctx, 'crystalChime', { gain: 0.65, cd: 0.8 });
    } else if (ev.type === 'unitPass' && (ev.unitType === 'harvester' || ev.heavy)) {
      this.bumpScale(0.07);
      this._sparkle(ctx, 4);
      if (ev.unitType === 'harvester') this.emitSound(ctx, 'crystalChime', { gain: 0.5, cd: 1.5 });
    }
  }

  onPoke(ctx) {
    if (!this._hasOre(ctx)) return false;
    this.bumpScale(0.14);
    this.setState('reacting', 0.9);
    this._sparkle(ctx, 8);
    this.emitSound(ctx, 'crystalChime', { force: true, gain: 0.95 });
    const left = this.tileIdx >= 0 && ctx?.world?.ore ? Math.round(ctx.world.ore[this.tileIdx] || 0) : 500;
    this.emitBark(ctx, `💎 高纯金矿晶脉 · 储量 $${left}`, `💎 Rich Ore Vein · $${left} left`, '#ffe066', 64, { force: true, cd: 1.6 });
    return true;
  }
}

// =========================================================================
// 3. PropActor（路灯 / 油桶 / 弹药箱 / 峡谷警示灯塔）
// =========================================================================

export class PropActor extends InstancedActor {
  constructor(opts) {
    super({ stiffness: 58, damping: 6.2, radius: 0.95, ...opts, kind: opts.kind || 'prop' });
    this.propKind = opts.propKind || 'lamp'; // 'lamp' | 'barrel' | 'crate' | 'pylon'
    this.flickerT = 0;
  }

  onEvent(ev, d, ctx) {
    if (ev.type === 'boom') {
      const falloff = Math.max(0.2, 1 - d / Math.max(1, ev.radius || 8));
      this.applyImpulse(this.x - ev.x, this.z - ev.z, 2.5 * falloff);
      this.setState('reacting', 1.6);
      if (this.propKind === 'lamp' || this.propKind === 'pylon') {
        this.flickerT = 1.8;
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x, y: this.y + 1.3, z: this.z,
          vx: (Math.cos(this.phase) * 1.1), vy: 0.8, vz: (Math.sin(this.phase) * 1.1),
          life: 0.42, size: 0.14, sizeEnd: 0.02, col0: 0xffffff, col1: 0xffe066, alpha: 0.95,
        });
        if (d < 6) this.emitSound(ctx, 'electricBuzz', { gain: 0.55, cd: 1.0 });
      } else if (d < 5) {
        this.emitSound(ctx, 'metalClank', { gain: 0.5, cd: 0.9 });
      }
    } else if (ev.type === 'unitPass' && ev.heavy) {
      this.applyImpulse(this.x - ev.x, this.z - ev.z, 0.9);
    }
  }

  onPoke(ctx) {
    this.applyImpulse(Math.cos(this.phase), Math.sin(this.phase), 2.1);
    this.bumpScale(0.08);
    if (this.propKind === 'lamp' || this.propKind === 'pylon') {
      this.emitSound(ctx, 'electricBuzz', { force: true, gain: 0.85 });
      for (let i = 0; i < 5; i++) {
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x, y: this.y + 1.25, z: this.z,
          vx: Math.cos(i * 1.26) * 0.9, vy: 0.7, vz: Math.sin(i * 1.26) * 0.9,
          life: 0.35, size: 0.12, sizeEnd: 0.02, col0: 0xfff6b8, col1: 0xffa838, alpha: 0.92,
        });
      }
      this.emitBark(ctx, '💡 战术照明灯闪烁自检', '💡 Tactical floodlight flickering', '#ffe38a', 54, { force: true, cd: 1.6 });
    } else {
      this.emitSound(ctx, 'metalClank', { force: true, gain: 0.85 });
      this.emitBark(ctx, '🛢 战备物资箱（空壳）', '🛢 Supply crate (empty)', '#d8e4f0', 50, { force: true, cd: 1.6 });
    }
    return true;
  }
}

// =========================================================================
// 4. WildlifeActor（梅花鹿 / 白天鹅 — 闻枪炮受惊狂奔/展翅逃离 + 轻点互动）
// =========================================================================

export class WildlifeActor extends LivingActor {
  constructor(opts) {
    super({ radius: 1.35, ...opts, kind: 'wildlife' });
    this.species = opts.species || 'deer'; // 'deer' | 'swan'
    this.ref = opts.ref || null;
    this.panicVx = 0;
    this.panicVz = 0;
  }

  onUpdate(dt, t, ctx) {
    const r = this.ref;
    if (!r) return;
    if (this.species === 'deer') {
      this.x = r.x;
      this.z = r.z;
      if (this.state === 'panic' && this.stateT > 0) {
        r.x += this.panicVx * dt;
        r.z += this.panicVz * dt;
        r.dir = Math.atan2(this.panicVz, this.panicVx);
        r.speed = Math.max(r.speed || 0, 2.1);
        r.grazeT = 0;
        if (this.vfxCd <= 0) {
          this.vfxCd = 0.24;
          ctx?.particles?.spawn?.({
            layer: 'smoke', x: r.x, y: (r.mesh?.position?.y || 0) + 0.08, z: r.z,
            vx: -this.panicVx * 0.15, vy: 0.4, vz: -this.panicVz * 0.15,
            life: 0.45, size: 0.18, sizeEnd: 0.42, col0: 0x9c8868, col1: 0x5c5040, alpha: 0.35,
          });
        }
      }
    } else if (this.species === 'swan') {
      this.x = r.mesh?.position?.x ?? r.cx;
      this.z = r.mesh?.position?.z ?? r.cz;
      if (this.state === 'panic' && this.stateT > 0) {
        r.phase += dt * 3.8; // 急划水面加速游离
        if (this.vfxCd <= 0) {
          this.vfxCd = 0.22;
          ctx?.waterRipples?.spawn?.(this.x, this.z, 0.95);
        }
      }
    }
  }

  onEvent(ev, d, ctx) {
    if (ev.type === 'boom' || (ev.type === 'shot' && d < 9) || ev.type === 'lightning') {
      const dx = this.x - ev.x, dz = this.z - ev.z;
      const len = Math.hypot(dx, dz) || 1;
      const spd = this.species === 'deer' ? 2.4 : 1.5;
      this.panicVx = (dx / len) * spd;
      this.panicVz = (dz / len) * spd;
      this.setState('panic', 3.6);
      this.emitSound(ctx, this.species === 'deer' ? 'deerCall' : 'birdFlutter', { gain: 0.72, cd: 2.0 });
      if (this.species === 'swan') ctx?.waterRipples?.spawn?.(this.x, this.z, 1.3);
    }
  }

  onPoke(ctx) {
    this.setState('reacting', 1.4);
    this.bumpScale(0.12);
    if (this.species === 'deer') {
      this.emitSound(ctx, 'deerCall', { force: true, gain: 0.95 });
      if (this.ref) { this.ref.grazeT = 0; this.ref.speed = 1.35; }
      this.emitBark(ctx, '🦌 梅花鹿警觉抬头，轻跃入林', '🦌 Forest deer leaps gracefully', '#ffe6a8', 68, { force: true, cd: 1.8 });
    } else {
      this.emitSound(ctx, 'waterSplash', { force: true, gain: 0.75 });
      ctx?.waterRipples?.spawn?.(this.x, this.z, 1.45);
      this.emitBark(ctx, '🦢 白天鹅展翅轻掠碧波', '🦢 White swan ripples across the river', '#d2f6ff', 68, { force: true, cd: 1.8 });
    }
    return true;
  }
}

// =========================================================================
// 5. BaseCrewActor（基地地勤与技术员 — 遇袭避险 / 捷报欢呼 / 轻点敬礼）
// =========================================================================

export class BaseCrewActor extends LivingActor {
  constructor(opts) {
    super({ radius: 1.25, ...opts, kind: 'crew' });
    this.ref = opts.ref || null;
  }

  onUpdate(dt, t, ctx) {
    const r = this.ref;
    if (!r?.mesh) return;
    this.x = r.mesh.position.x;
    this.z = r.mesh.position.z;
    if (this.state === 'alert' && this.stateT > 0) {
      r.mesh.scale.y = 0.72; // 遇袭俯身抱头躲避
    } else if (this.state === 'celebrating' && this.stateT > 0) {
      r.mesh.scale.y = 1.0 + Math.abs(Math.sin(t * 14 + this.phase)) * 0.22; // 原地欢呼跳跃！
      if (this.vfxCd <= 0) {
        this.vfxCd = 0.35;
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x, y: r.mesh.position.y + 0.65, z: this.z,
          vx: (Math.cos(t * 7) * 0.7), vy: 1.35, vz: (Math.sin(t * 7) * 0.7),
          life: 0.55, size: 0.11, sizeEnd: 0.02, col0: 0xffe478, col1: 0x57ecff, alpha: 0.92,
        });
      }
    } else {
      r.mesh.scale.y = 1.0;
    }
  }

  onEvent(ev, _d, ctx) {
    if (ev.type === 'boom' || ev.type === 'underAttack') {
      if (this.state !== 'alert') {
        this.emitBark(ctx, '⚠ 敌袭！地勤人员卧倒隐蔽！', '⚠ Incoming fire! Crew taking cover!', '#ffae66', 64, { cd: 3.5, dedupeDist: 16 });
      }
      this.setState('alert', 4.0);
    } else if (ev.type === 'victory' || ev.type === 'hijack' || ev.type === 'capture') {
      this.setState('celebrating', 3.8);
      this.emitSound(ctx, 'crewCheer', { gain: 0.75, cd: 3.0 });
      this.emitBark(ctx, '🎉 干得漂亮，指挥官！', '🎉 Outstanding move, Commander!', '#ffe066', 72, { cd: 3.5, dedupeDist: 16 });
    }
  }

  onPoke(ctx) {
    this.setState('celebrating', 1.6);
    this.emitSound(ctx, 'unitBounce', { force: true, gain: 0.85 });
    this.emitBark(ctx, '🫡 地勤班组待命，跑道一切正常！', '🫡 Ground crew ready—tarmac clear, sir!', '#88f2ff', 68, { force: true, cd: 2.5 });
    return true;
  }
}

// =========================================================================
// 6. BuildingActor（全部基地建筑与防御塔 — 生产焊花白汽 / 低电故障电弧 / 点选回弹）
// =========================================================================

export class BuildingActor extends LivingActor {
  constructor(opts) {
    super({ stiffness: 90, damping: 8.5, radius: opts.radius ?? 1.8, ...opts, kind: 'building' });
    this.entityId = opts.entityId;
    this.buildingType = opts.buildingType || 'yard';
    this.rec = opts.rec || null;
    this.ambientT = 0.6 + (this.phase % 1.4);
  }

  onUpdate(dt, t, ctx) {
    const e = ctx?.world?.entities?.get(this.entityId);
    if (!e || e.dead || !this.rec?.group) { this.alive = false; return; }
    this.x = e.x;
    this.z = e.y;

    const producing = (e.queue?.length || 0) > 0;
    const lowPwr = !!ctx.world.power?.[e.side]?.low && !(e.overcharged > 0);
    const damaged = e.hp < e.maxHp * 0.5;

    // 生产时轻微工业机械节拍微震 + 弹性点选回弹（建造展开动画期间不干扰）
    if (!(e.buildAnim > 0)) {
      const vib = producing ? Math.sin(t * 28 + this.phase) * 0.008 : 0;
      const scY = Math.max(0.85, 1 + this.scaleBump + vib);
      const scXZ = Math.max(0.88, 1 - this.scaleBump * 0.45 - vib * 0.35);
      this.rec.group.scale.set(scXZ, scY, scXZ);
    }

    if ((this.ambientT -= dt) <= 0) {
      this.ambientT = producing ? 0.55 : damaged ? 0.72 : 1.85;
      if (!ctx?.isNearCam?.(this.x, this.z, 30)) return;
      const gy = ctx.groundAt ? ctx.groundAt(this.x, this.z) : 0;

      // 生产中：焊花 + 厂房排气白汽
      if (producing && (this.buildingType === 'factory' || this.buildingType === 'barracks' || this.buildingType === 'yard')) {
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x + Math.cos(t * 4) * 0.45, y: gy + 0.95, z: this.z + Math.sin(t * 4) * 0.45,
          vx: (Math.cos(t * 9) * 0.9), vy: 1.15, vz: (Math.sin(t * 9) * 0.9),
          life: 0.34, size: 0.12, sizeEnd: 0.02, col0: 0xffffff, col1: 0xffb838, alpha: 0.92,
        });
        ctx?.particles?.spawn?.({
          layer: 'smoke', x: this.x - 0.55, y: gy + 1.1, z: this.z - 0.4,
          vx: 0.15, vy: 1.05, vz: 0.1, life: 0.95, size: 0.22, sizeEnd: 0.65,
          col0: 0xdce6f0, col1: 0x8fa0b2, alpha: 0.32,
        });
      } else if (this.buildingType === 'power' || this.buildingType === 'npower' || this.buildingType === 'refinery' || this.buildingType === 'derrick') {
        // 电厂/矿厂/油井周期性工业白汽呼吸
        ctx?.particles?.spawn?.({
          layer: 'smoke', x: this.x + 0.3, y: gy + 1.35, z: this.z - 0.2,
          vx: 0.18, vy: 1.15, vz: 0.12, life: 1.15, size: 0.24, sizeEnd: 0.75,
          col0: this.buildingType === 'npower' ? 0xd8f8ff : 0xd0d8e0, col1: 0x7c8a98, alpha: 0.28,
        });
      }

      // 低电/受损故障火花
      if ((lowPwr && (this.buildingType === 'tesla' || this.buildingType === 'laser' || this.buildingType === 'radar')) || damaged) {
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x + Math.cos(t * 5) * 0.5, y: gy + 0.85, z: this.z + Math.sin(t * 5) * 0.5,
          vx: Math.cos(t * 11) * 0.8, vy: 1.2, vz: Math.sin(t * 11) * 0.8,
          life: 0.32, size: 0.13, sizeEnd: 0.02,
          col0: lowPwr ? 0x9cf6ff : 0xffdf78, col1: lowPwr ? 0x389cff : 0xff4c18, alpha: 0.92,
        });
      }
    }
  }

  onEvent(ev, _d, ctx) {
    if (ev.type === 'select') {
      this.bumpScale(-0.075);
      this.emitSound(ctx, this.buildingType === 'power' || this.buildingType === 'npower' ? 'electricBuzz' : 'steamHiss', { gain: 0.55, cd: 0.25 });
    } else if (ev.type === 'ready' || ev.type === 'produce') {
      this.bumpScale(0.09);
      const gy = ctx?.groundAt ? ctx.groundAt(this.x, this.z) : 0;
      for (const s of [-0.65, 0.65]) {
        ctx?.particles?.spawn?.({
          layer: 'smoke', x: this.x + s, y: gy + 1.0, z: this.z,
          vx: s * 0.6, vy: 1.35, vz: 0, life: 0.85, size: 0.26, sizeEnd: 0.75,
          col0: 0xe6f4ff, col1: 0x98b4cc, alpha: 0.42,
        });
      }
      this.emitSound(ctx, 'steamHiss', { gain: 0.65, cd: 0.6 });
    } else if (ev.type === 'boom') {
      this.bumpScale(-0.06);
    } else if (ev.type === 'capture') {
      this.bumpScale(0.11);
      this.emitSound(ctx, 'electricBuzz', { gain: 0.75, cd: 0.5 });
    }
  }
}

// =========================================================================
// 7. CombatUnitActor（全兵种活体行为 — 待机巡视/起步扬尘/后坐力/连点彩蛋/胜利欢呼）
// =========================================================================

export class CombatUnitActor extends LivingActor {
  constructor(opts) {
    super({ stiffness: 70, damping: 7.5, radius: opts.radius ?? 1.0, ...opts, kind: 'unit' });
    this.entityId = opts.entityId;
    this.unitType = opts.unitType || 'cheetah';
    this.rec = opts.rec || null;
    this.wasMoving = false;
    this.idleSecs = 0;
    this.pitchKick = 0;
    this.ambientT = 0.8 + (this.phase % 1.2);
  }

  onUpdate(dt, t, ctx) {
    const e = ctx?.world?.entities?.get(this.entityId);
    if (!e || e.dead || !this.rec?.group) { this.alive = false; return; }
    this.x = e.x;
    this.z = e.y;

    const def = UNITS[e.type];
    const moving = !!e.path || (e.order?.type === 'move' || e.order?.type === 'attackmove');
    const fighting = e.targetId != null || (e.recoil || 0) > 0;

    // 1) 起步瞬间加速俯仰抬头 + 履带扬尘（让载具拥有沉重机械惯性！）
    if (moving && !this.wasMoving && !def?.fly && !def?.inf) {
      this.pitchKick = -0.095;
      const gy = ctx?.groundAt ? ctx.groundAt(this.x, this.z) : 0;
      const bx = this.x - Math.cos(e.dir || 0) * 0.65;
      const bz = this.z - Math.sin(e.dir || 0) * 0.65;
      for (let i = 0; i < 3; i++) {
        ctx?.particles?.spawn?.({
          layer: 'smoke', x: bx + (i - 1) * 0.25, y: gy + 0.14, z: bz + (i - 1) * 0.2,
          vx: -Math.cos(e.dir || 0) * 0.8, vy: 0.55 + i * 0.15, vz: -Math.sin(e.dir || 0) * 0.8,
          life: 0.55, size: 0.18, sizeEnd: 0.52, col0: 0x8a7a62, col1: 0x423a30, alpha: 0.42,
        });
      }
    }
    this.wasMoving = moving;

    // 2) 待机自主小动作（不再死板如雕塑：坦克慢扫炮塔警戒、步兵轻幅呼吸张望、胜利跳跃欢呼）
    if (!moving && !fighting) this.idleSecs += dt;
    else this.idleSecs = 0;

    this.pitchKick *= Math.max(0, 1 - dt * 7.5);
    const grp = this.rec.group;
    if (grp) {
      const bounce = this.state === 'celebrating' ? Math.abs(Math.sin(t * 12 + this.phase)) * 0.14 : 0;
      const breath = (!moving && this.idleSecs > 2.0 && (def?.inf || e.type === 'titan'))
        ? Math.sin(t * 3.1 + this.phase) * 0.016 : 0;
      if (this.rec._baseScale === undefined) this.rec._baseScale = grp.scale?.x || 1;
      if (!(e.suppressed > 0) && (this.isSpringActive || bounce > 0 || breath !== 0)) {
        const bs = this.rec._baseScale;
        const sc = 1 + this.scaleBump + breath;
        grp.scale.set(bs * sc, bs * (sc + bounce * 0.38), bs * sc);
      }
      if (!def?.fly && (Math.abs(this.pitchKick) > 0.002 || Math.abs(this.springX) > 0.002)) {
        grp.rotation.z = this.pitchKick + this.springX * 0.22;
      }
      // 待机超过 3.5 秒的无目标装甲单位：炮塔缓慢左右警戒扫描！
      const tur = grp.userData?.turret;
      if (tur && !fighting && !moving && this.idleSecs > 3.5 && !e.stun) {
        tur.rotation.y = Math.sin(t * 0.85 + this.phase) * 0.26;
      }
    }

    // 3) 受伤冒烟火花 / 废料改装过载金星 / 胜利礼花
    if ((this.ambientT -= dt) <= 0) {
      this.ambientT = e.hp < e.maxHp * 0.35 ? 0.52 : 1.45;
      if (!ctx?.isNearCam?.(this.x, this.z, 28)) return;
      const gy = ctx?.groundAt ? ctx.groundAt(this.x, this.z) : 0;
      if (e.hp < e.maxHp * 0.35 && !def?.inf) {
        ctx?.particles?.spawn?.({
          layer: 'smoke', x: this.x, y: gy + 0.55, z: this.z,
          vx: 0.12, vy: 0.95, vz: 0.08, life: 0.85, size: 0.22, sizeEnd: 0.62,
          col0: 0x2a2624, col1: 0x101010, alpha: 0.48,
        });
      } else if ((e.scrapLevel || 0) > 0) {
        ctx?.particles?.spawn?.({
          layer: 'spark', x: this.x + Math.cos(t * 3 + this.phase) * 0.35, y: gy + 0.58, z: this.z + Math.sin(t * 3 + this.phase) * 0.35,
          vx: 0, vy: 0.85, vz: 0, life: 0.38, size: 0.11, sizeEnd: 0.02, col0: 0xffe888, col1: 0xff9826, alpha: 0.85,
        });
      }
    }
  }

  onEvent(ev, _d, ctx) {
    if (ev.type === 'select') {
      const now = ctx?.animTime ?? 0;
      if (now - this.lastPokeAt < 2.2) this.pokeCount++;
      else this.pokeCount = 1;
      this.lastPokeAt = now;
      this.bumpScale(0.055);
      // 连续点选 3 / 5 / 7 次：触发经典红警/魔兽幽默彩蛋微语！
      if (this.pokeCount >= 3 && this.pokeCount % 2 === 1) {
        const e = ctx?.world?.entities?.get(this.entityId);
        const pool = pokePoolForUnit(e);
        const idx = Math.floor((this.pokeCount - 3) / 2) % pool.zh.length;
        this.emitBark(ctx, `💬 ${pool.zh[idx]}`, `💬 ${pool.en[idx]}`, '#ffe896', 92, { force: true, cd: 0.4 });
        this.emitSound(ctx, 'unitBounce', { force: true, gain: 0.9 });
      }
    } else if (ev.type === 'shot') {
      this.pitchKick = 0.095;
    } else if (ev.type === 'boom') {
      this.applyImpulse(this.x - ev.x, this.z - ev.z, 1.35);
    } else if (ev.type === 'victory') {
      this.setState('celebrating', 5.0);
    }
  }
}

// =========================================================================
// 8. EnvironmentReactor（水域爆炸水柱喷泉 + 跨河大桥承重涟漪）
// =========================================================================

export class EnvironmentReactor extends LivingActor {
  constructor() {
    super({ id: 'env:water-bridge', kind: 'environment', x: 48, z: 48, radius: 999 });
  }

  onEvent(ev, _d, ctx) {
    const w = ctx?.world;
    if (!w) return;
    if (ev.type === 'boom' && Number.isFinite(ev.x) && Number.isFinite(ev.z)) {
      const tx = Math.floor(ev.x), ty = Math.floor(ev.z);
      let nearWater = w.tileAt(tx, ty) === T.WATER;
      if (!nearWater) {
        for (let dy = -1; dy <= 1 && !nearWater; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (w.tileAt(tx + dx, ty + dy) === T.WATER) { nearWater = true; break; }
        }
      }
      if (nearWater) {
        // 3D 水中爆炸水柱喷泉 + 多层水面冲击波涟漪 + 水爆闷响！
        const count = ev.big ? 12 : 6;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          ctx?.particles?.spawn?.({
            layer: 'smoke',
            x: ev.x + Math.cos(a) * 0.25,
            y: 0.05,
            z: ev.z + Math.sin(a) * 0.25,
            vx: Math.cos(a) * (0.65 + (i % 3) * 0.35),
            vy: (ev.big ? 3.8 : 2.3) + (i % 4) * 0.45,
            vz: Math.sin(a) * (0.65 + (i % 3) * 0.35),
            gravity: 6.2,
            life: 0.78,
            size: ev.big ? 0.34 : 0.22,
            sizeEnd: 0.68,
            col0: 0xe6f8ff,
            col1: 0x62b4d8,
            alpha: 0.78,
          });
        }
        ctx?.waterRipples?.spawn?.(ev.x, ev.z, ev.big ? 2.8 : 1.6);
        this.emitSound(ctx, 'waterSplash', { gain: ev.big ? 0.95 : 0.6, cd: 0.25 });
      }
    }
  }
}

// =========================================================================
// 核心空间事件总线与活体注册中心：LivingWorldRegistry
// =========================================================================

export class LivingWorldRegistry {
  constructor() {
    this.actors = new Map();       // id -> LivingActor
    this.entityActors = new Map(); // entityId -> CombatUnitActor | BuildingActor
    this.cells = new Map();        // "cx,cz" -> Set<LivingActor>
    this.globals = [];             // 全局环境响应器（EnvironmentReactor）
    this._nextId = 1;
    this.envReactor = new EnvironmentReactor();
    this.globals.push(this.envReactor);
  }

  _cellKey(x, z) {
    return `${Math.floor(x / CELL_SIZE)},${Math.floor(z / CELL_SIZE)}`;
  }

  register(actor) {
    if (!actor) return null;
    if (!actor.id) actor.id = `la:${this._nextId++}`;
    this.actors.set(actor.id, actor);
    const key = this._cellKey(actor.x, actor.z);
    actor._cellKey = key;
    let bucket = this.cells.get(key);
    if (!bucket) { bucket = new Set(); this.cells.set(key, bucket); }
    bucket.add(actor);
    return actor;
  }

  unregister(id) {
    const actor = this.actors.get(id);
    if (!actor) return;
    actor.alive = false;
    this.actors.delete(id);
    if (actor._cellKey) {
      const bucket = this.cells.get(actor._cellKey);
      if (bucket) {
        bucket.delete(actor);
        if (!bucket.size) this.cells.delete(actor._cellKey);
      }
    }
  }

  bindEntity(entity, rec) {
    if (!entity || !rec) return null;
    const prev = this.entityActors.get(entity.id);
    if (prev) { prev.rec = rec; return prev; }
    const actor = entity.kind === 'building'
      ? new BuildingActor({ id: `ent:${entity.id}`, entityId: entity.id, buildingType: entity.type, x: entity.x, z: entity.y, rec })
      : new CombatUnitActor({ id: `ent:${entity.id}`, entityId: entity.id, unitType: entity.type, x: entity.x, z: entity.y, rec });
    this.entityActors.set(entity.id, actor);
    return this.register(actor);
  }

  unbindEntity(entityId) {
    const actor = this.entityActors.get(entityId);
    if (!actor) return;
    this.entityActors.delete(entityId);
    this.unregister(actor.id);
  }

  _syncCell(actor) {
    const next = this._cellKey(actor.x, actor.z);
    if (next === actor._cellKey) return;
    if (actor._cellKey) this.cells.get(actor._cellKey)?.delete(actor);
    actor._cellKey = next;
    let bucket = this.cells.get(next);
    if (!bucket) { bucket = new Set(); this.cells.set(next, bucket); }
    bucket.add(actor);
  }

  // O(1) 空间网格事件广播（爆炸/开火/重甲碾过/胜利/雷击）
  dispatchEvent(ev, ctx) {
    if (!ev) return 0;
    let count = 0;
    for (const g of this.globals) {
      g.onEvent(ev, 0, ctx);
    }
    if (ev.global || !Number.isFinite(ev.x) || !Number.isFinite(ev.z)) {
      for (const actor of this.actors.values()) {
        if (!actor.alive) continue;
        actor.onEvent(ev, 0, ctx);
        count++;
      }
      return count;
    }
    const r = Math.max(1, ev.radius || 8);
    const r2 = r * r;
    const minCx = Math.floor((ev.x - r) / CELL_SIZE);
    const maxCx = Math.floor((ev.x + r) / CELL_SIZE);
    const minCz = Math.floor((ev.z - r) / CELL_SIZE);
    const maxCz = Math.floor((ev.z + r) / CELL_SIZE);
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells.get(`${cx},${cz}`);
        if (!bucket) continue;
        for (const actor of bucket) {
          if (!actor.alive) continue;
          const dx = actor.x - ev.x, dz = actor.z - ev.z;
          const d2 = dx * dx + dz * dz;
          if (d2 <= r2) {
            actor.onEvent(ev, Math.sqrt(d2), ctx);
            count++;
          }
        }
      }
    }
    return count;
  }

  // 选中己方实体触发反馈与连点彩蛋
  onEntitySelected(entity, ctx) {
    if (!entity) return null;
    const actor = this.entityActors.get(entity.id);
    if (!actor || !actor.alive) return null;
    actor.onEvent({ type: 'select', x: actor.x, z: actor.z }, 0, ctx);
    return actor;
  }

  // 万物皆可互动：左键点击空地附近任意活体物件（树/矿晶/小鹿/天鹅/地勤/路灯/油桶）
  pokeAt(x, z, ctx, maxDist = 1.75) {
    const cx0 = Math.floor((x - maxDist) / CELL_SIZE);
    const cx1 = Math.floor((x + maxDist) / CELL_SIZE);
    const cz0 = Math.floor((z - maxDist) / CELL_SIZE);
    const cz1 = Math.floor((z + maxDist) / CELL_SIZE);
    let best = null;
    let bestScore = Infinity;
    const priority = { crew: 0.45, wildlife: 0.55, ore: 0.78, prop: 0.88, foliage: 1.0 };
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const bucket = this.cells.get(`${cx},${cz}`);
        if (!bucket) continue;
        for (const actor of bucket) {
          if (!actor.alive || actor.kind === 'unit' || actor.kind === 'building') continue;
          const d = Math.hypot(actor.x - x, actor.z - z);
          if (d > Math.min(maxDist, actor.radius + 0.65)) continue;
          const score = d * (priority[actor.kind] ?? 1);
          if (score < bestScore) { bestScore = score; best = actor; }
        }
      }
    }
    if (best && best.onPoke(ctx)) return best;
    return null;
  }

  update(dt, t, ctx) {
    if (dt <= 0) return;
    for (const actor of this.actors.values()) {
      if (!actor.alive) continue;
      actor.update(dt, t, ctx);
      if (actor.kind === 'unit' || actor.kind === 'wildlife' || actor.kind === 'crew') {
        this._syncCell(actor);
      }
    }
  }

  reset() {
    this.actors.clear();
    this.entityActors.clear();
    this.cells.clear();
    this._nextId = 1;
  }
}
