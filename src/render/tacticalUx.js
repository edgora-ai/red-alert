// V47 交互核逻辑引擎（纯计算模块，支持浏览器与 Node 单测，双语零中文泄漏）
// 1. resolveSmartIntent：悬停上下文智能战术意图判定（引爆油料/打断蓄力/侧背暴击/电弧焊修/修桥/打捞/进驻/登艇/清楼/破甲集火）
// 2. computeCounterAdvisor：基于己方真实可见视野的实时动态战术反制建议（严禁迷雾透视！）

import { T, UNITS, BUILDINGS, WEAPONS, DAMAGE_MULT, ECON, HERO_SKILLS, TICK_RATE, TERRAIN_RULES } from '../config.js';
import { bridgeAt } from '../sim/terrainOps.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { canHijackTarget, isHijackableChassis, canCombatUnitScrap, TRICK_RULES } from '../sim/tricks.js';
import { effectiveRange } from '../sim/combat.js';
import { isMineVisibleTo, MINE_RULES } from '../sim/mines.js';
import { ACE_AURA_RULES } from '../sim/combatTactics.js';
import { locItemName } from '../i18n.js';

// V86 选中部队对悬停敌军的实时克制/跳弹/防空倍率评估（纯函数，支持双语零中文泄漏）
export function evaluateSquadMatchup(world, selectedUnits, target, opts = {}) {
  if (!world || !target || target.dead || !selectedUnits?.length) return null;
  const me = world.localSide;
  if (!world.hostile(me, target.side)) return null;
  const armed = selectedUnits.filter(u => u && !u.dead && u.kind === 'unit' && u.side === me && u.weapon && WEAPONS[u.weapon]);
  if (!armed.length) return null;
  const en = !!opts.en;
  const def = target.kind === 'unit' ? world.unitDef(target) : null;
  const isAir = !!(target.kind === 'unit' && def?.fly);
  const armor = target.kind === 'building' ? 'building' : (def?.armor || 'light');

  let weightSum = 0;
  let weightedMult = 0;
  let hitters = 0;
  for (const u of armed) {
    const w = WEAPONS[u.weapon];
    const canHit = isAir ? !!w.canAir : !w.airOnly;
    if (!canHit) continue;
    hitters++;
    const weight = Math.max(10, (w.dmg || 10) * (w.burst || 1));
    const mult = DAMAGE_MULT[w.dtype]?.[armor] ?? 1;
    weightSum += weight;
    weightedMult += weight * mult;
  }

  if (hitters === 0) {
    return {
      kind: 'cannotHit',
      tone: 'danger',
      pct: 0,
      isAir,
      label: en ? (isAir ? '✕ NO ANTI-AIR' : '✕ AIR-ONLY') : (isAir ? '✕ 无法对空' : '✕ 仅限对空'),
    };
  }
  const avg = weightSum > 0 ? weightedMult / weightSum : 1;
  const pct = Math.round(avg * 100);
  if (avg >= 1.18) {
    return {
      kind: 'strong',
      tone: 'good',
      pct,
      isAir,
      label: en ? `★ COUNTER ${pct}%` : `★ 强克制 ${pct}%`,
    };
  }
  if (avg <= 0.62) {
    const isHeavyRicochet = armor === 'heavy' && avg <= 0.52;
    return {
      kind: 'weak',
      tone: 'warn',
      pct,
      isAir,
      label: isHeavyRicochet
        ? (en ? `⚠ RICOCHET ${pct}%` : `⚠ 重甲跳弹 ${pct}%`)
        : (en ? `⚠ WEAK MATCH ${pct}%` : `⚠ 火力刮痧 ${pct}%`),
    };
  }
  return {
    kind: 'even',
    tone: 'neutral',
    pct,
    isAir,
    label: en ? `⚔ EFFECTIVE ${pct}%` : `⚔ 有效火力 ${pct}%`,
  };
}

// 1) 上下文智能意图判定：告诉玩家“此时右键下去将触发何种高光战术动作”
export function resolveSmartIntent(world, selectedUnits, picked, wx, wy, opts = {}) {
  if (!world || !selectedUnits?.length) return null;
  const en = !!opts.en;
  const me = world.localSide;
  const hasWeapon = selectedUnits.some(u => u.weapon);
  const hasEng = selectedUnits.some(u => UNITS[u.type]?.capture);
  const hasClearer = selectedUnits.some(u => u.type === 'flamer' || u.type === 'sniper');

  // 1. 油料弹药堆点射引爆
  if (picked && picked.kind === 'building' && BUILDINGS[picked.type]?.explosiveTrap && hasWeapon) {
    return {
      kind: 'detonate', cursor: 'attack', tone: 'amber', icon: '🔥',
      label: en ? 'Detonate Fuel Depot' : '点射引爆油料堆',
      sub: en ? 'Chain-blast & ignite nearby foes' : '连锁热压殉爆重创周边敌军',
    };
  }

  // 2. 敌方 Boss / 旗舰正在地面蓄力 → 最高优先级打断提示
  if (picked && picked.kind === 'unit' && world.hostile(me, picked.side) && picked.telegraph && hasWeapon) {
    return {
      kind: 'interrupt', cursor: 'attack', tone: 'cyan', icon: '⚡',
      label: en ? 'Interrupt Boss Charge!' : '集火 / EMP 打断蓄力!',
      sub: en ? 'Stun shatters strike & shreds ×2' : '瘫痪可打断大招并附加破甲×2',
    };
  }

  // 3. 敌方驻防堡垒 + 选中喷火/狙击 → 清楼克制
  if (picked && picked.kind === 'building' && world.hostile(me, picked.side) && (picked.garrison?.length || 0) > 0 && hasClearer) {
    return {
      kind: 'clearBunker', cursor: 'attack', tone: 'amber', icon: '🔥',
      label: en ? 'Clear Enemy Garrison' : '烈焰 / 狙击清楼',
      sub: en ? 'Ignores bunker cover & forces capture' : '无视堡垒减伤直接驱离驻军',
    };
  }

  // 4. 敌方重甲载具 / 防空缺失检查：先检查空中目标是否无法攻击，再判定侧背引擎暴击与破甲集火
  if (picked && picked.kind === 'unit' && world.hostile(me, picked.side) && hasWeapon) {
    const def = world.unitDef(picked);
    if (def?.fly) {
      const mAir = evaluateSquadMatchup(world, selectedUnits, picked, { en });
      if (mAir?.kind === 'cannotHit') {
        return {
          kind: 'noAA', cursor: 'default', tone: 'amber', icon: '✈',
          label: en ? 'Cannot Target Air' : '当前编队无法对空',
          sub: en ? 'Use Rocket Troopers, Hunters, or SAMs' : '请调派火箭兵、猎手或防空塔拦截',
        };
      }
    }
    // V181 敌方铁幕保护预警（-70% 减伤）：优先提醒玩家切目标，避免把高冷却爆发浪费在铁幕上
    if ((picked.ironCurtain || 0) > 0) {
      const sec = Math.ceil(picked.ironCurtain / TICK_RATE);
      return {
        kind: 'ironShielded', cursor: 'attack', tone: 'amber', icon: '🛡',
        label: en ? `Iron Curtain (-70% DMG · ${sec}s)` : `敌方铁幕减伤（-70% · ${sec}s）`,
        sub: en ? 'Switch targets or wait out shield' : '建议转火其他目标或待铁幕结束再集火',
      };
    }
    if (def?.armor === 'heavy' && !def.fly) {
      const armed = selectedUnits.filter(u => u.weapon && u.type !== 'falcon');
      if (armed.length) {
        const cx = armed.reduce((s, u) => s + u.x, 0) / armed.length;
        const cy = armed.reduce((s, u) => s + u.y, 0) / armed.length;
        const atkAngle = Math.atan2(cy - picked.y, cx - picked.x);
        const angleDiff = Math.abs(Math.atan2(Math.sin(atkAngle - (picked.dir ?? 0)), Math.cos(atkAngle - (picked.dir ?? 0))));
        if (angleDiff > 2.18) {
          return {
            kind: 'flank', cursor: 'attack', tone: 'gold', icon: '💥',
            label: en ? 'Rear Flank Crit 1.45×' : '侧背引擎暴击 1.45×',
            sub: en ? '+45% AP crit & Armor Shred ×2' : '绕后弱点打击 + 破甲×2',
          };
        }
      }
    }
    if ((picked.shred || 0) > 0) {
      const pct = picked.shred * 10;
      return {
        kind: 'shredFocus', cursor: 'attack', tone: 'amber', icon: '🎯',
        label: en ? `Armor Shred +${pct}% Dmg` : `熔甲破防 · 易伤 +${pct}%`,
        sub: en ? 'Focus fire during armor break' : '趁破甲窗口全军集火秒杀',
      };
    }
    // V181 目标处于 EMP/磁暴瘫痪窗口（且未选工程兵劫车）：提示免费集火输出
    if ((picked.stun || 0) > 0 && !(hasEng && isHijackableChassis(world, me, picked))) {
      const sec = Math.ceil(picked.stun / TICK_RATE);
      return {
        kind: 'empTarget', cursor: 'attack', tone: 'cyan', icon: '⚡',
        label: en ? `EMP Stunned (${sec}s) — Free Fire!` : `EMP 瘫痪（${sec}s）· 免费输出!`,
        sub: en ? 'Target cannot fire or dodge' : '敌方无法反击与机动，全军趁机集火',
      };
    }
    // V143 静默停火伏击提示：悬停敌军确认右键点名可打破静默执行伏击/集火
    const holdFireUnits = selectedUnits.filter(u => u.weapon && u.holdFire);
    if (holdFireUnits.length) {
      const cloakedMirage = holdFireUnits.some(u => u.type === 'mirage' && !(u.cloak > 0));
      return {
        kind: 'holdFireStrike', cursor: 'attack', tone: cloakedMirage ? 'gold' : 'cyan', icon: '🔇',
        label: cloakedMirage
          ? (en ? 'Ambush Strike · 150% Crit!' : '破隐伏击一击 · 150% 暴击!')
          : (en ? 'Manual Focus-Fire (Hold-Fire)' : '手动点名集火（静默停火态）'),
        sub: en ? 'Right-click overrides Hold-Fire for this target' : '右键点名即刻开火，其余目标保持静默',
      };
    }
  }

  // 4.5 V181 敌方防御炮塔处于 EMP 瘫痪状态 → 提示炮塔离线免费强拆窗口
  if (picked && picked.kind === 'building' && world.hostile(me, picked.side) && picked.weapon && (picked.stun || 0) > 0 && hasWeapon) {
    const sec = Math.ceil(picked.stun / TICK_RATE);
    return {
      kind: 'empTarget', cursor: 'attack', tone: 'cyan', icon: '⚡',
      label: en ? `Turret EMP Offline (${sec}s)` : `敌塔 EMP 瘫痪（${sec}s）· 趁机强拆`,
      sub: en ? 'Defense disabled — push & destroy!' : '防御塔火力已离线，立即推进拔除',
    };
  }

  // 5. 工程师战地焊修受损友军载具 / 建筑
  if (picked && world.allied(me, picked.side) && picked.hp < picked.maxHp - 0.5 && hasEng) {
    const validRepair = (picked.kind === 'unit' && !UNITS[picked.type]?.inf && !UNITS[picked.type]?.fly)
      || (picked.kind === 'building' && !BUILDINGS[picked.type]?.indestructible);
    if (validRepair && selectedUnits.some(u => UNITS[u.type]?.capture && u.id !== picked.id)) {
      return {
        kind: 'weld', cursor: 'special', tone: 'green', icon: '⚡',
        label: en ? 'Field Arc-Weld Repair' : '工程师战地电弧焊修',
        sub: en ? 'Free repair & cleanses armor shred' : '免费前线抢修并清除破甲状态',
      };
    }
  }

  // 6. 工程师破门劫车（敌方 EMP/磁暴瘫痪、残血 ≤35% 载具或敌方采矿车！）
  if (picked && hasEng && isHijackableChassis(world, me, picked)) {
    const ready = canHijackTarget(world, me, picked);
    return {
      kind: 'hijack', cursor: 'special', tone: ready ? 'gold' : 'amber', icon: '⚡',
      label: ready
        ? (en ? 'Hijack Enemy Vehicle!' : '工程师破门劫车策反!')
        : (en ? 'Chase & Hijack (EMP or <35% HP)' : '抵近劫车（需 EMP 瘫痪或 <35% 血）'),
      sub: ready
        ? (en ? 'Seize enemy armor instantly (+48% HP)' : '瞬间策反接管敌方载具并回血 48%')
        : (en ? 'Stun with EMP/Tesla or weaken first' : '先用 EMP 瘫痪或打残再劫持'),
    };
  }

  // 6.5 英雄/磁暴步兵高压超频充能防御塔（沃尔科夫/磁暴步兵 → 磁暴线圈 / 凌霄 → 激光塔）
  if (picked && picked.kind === 'building' && world.allied(me, picked.side)) {
    const canBoostTesla = picked.type === 'tesla' && selectedUnits.some(u => u.type === 'volkov' || u.type === 'tesla_trooper');
    const canBoostLaser = (picked.type === 'laser' || picked.type === 'prism_tower') && selectedUnits.some(u => u.type === 'vanguard');
    if (canBoostTesla || canBoostLaser) {
      return {
        kind: 'overcharge', cursor: 'special', tone: 'cyan', icon: '⚡',
        label: en ? 'Overcharge Turret (+35% DMG)' : '英雄高压超频充能 (+35% 火力)',
        sub: en ? '+2 range · fires even during blackout' : '射程 +2 · 停电照样开火 · 额外电弧',
      };
    }
  }

  // 6.8 工程师占领中立/敌方战略建筑（油井/前哨/医院/信号站/敌方渗透三连彩蛋）
  if (picked && picked.kind === 'building' && !world.allied(me, picked.side) && hasEng
    && !BUILDINGS[picked.type]?.indestructible && !BUILDINGS[picked.type]?.explosiveTrap) {
    const isHostile = picked.side !== 'neutral';
    const sub = isHostile && picked.type === 'refinery'
      ? (en ? 'Steals 25% enemy treasury (+$400–$1500)' : '占领并窃取敌库 25% 军费（$400–$1500）')
      : isHostile && (picked.type === 'power' || picked.type === 'npower')
        ? (en ? 'Triggers 8s enemy base blackout!' : '占领并令敌全基地短路断电 8 秒!')
        : isHostile && (picked.type === 'barracks' || picked.type === 'factory')
          ? (en ? 'Steals Veteran Blueprints (next 3 units Lv1)' : '窃取老兵蓝图：下 3 个单位天生 Lv1 晋升!')
          : (en ? 'Engineer seizes instant control' : '工程师潜入即刻接管增益');
    return {
      kind: 'capture', cursor: 'special', tone: 'gold', icon: '🚩',
      label: en ? 'Capture Facility' : '占领战略设施',
      sub,
    };
  }

  // 7. 步兵进驻中立/己方城市堡垒
  if (picked && picked.kind === 'building' && (BUILDINGS[picked.type]?.garrisonCap || 0) > 0
    && (picked.side === 'neutral' || picked.side === me)
    && selectedUnits.some(u => canUnitGarrison(u, picked))) {
    return {
      kind: 'garrison', cursor: 'special', tone: 'cyan', icon: '🛡',
      label: en ? 'Garrison Urban Bunker' : '步兵进驻战术堡垒',
      sub: en ? '+2.2 range · -35% incoming dmg' : '+2.2 射程 · 减伤 35% 控场',
    };
  }

  // 7.5 V133 采矿车悬停己方在线精炼厂 → 立即返厂卸矿变现
  if (picked && picked.kind === 'building' && picked.side === me && !picked.poweredOff && BUILDINGS[picked.type]?.refinery) {
    const loadedHarvs = selectedUnits.filter(u => u.type === 'harvester' && (u.load || 0) > 0);
    if (loadedHarvs.length) {
      const amt = Math.round(loadedHarvs.reduce((s, u) => s + (u.load || 0), 0));
      return {
        kind: 'returnOre', cursor: 'special', tone: 'gold', icon: '🚛',
        label: en ? `Return & Deposit Ore (+$${amt})` : `立即返厂卸矿 (+$${amt})`,
        sub: en ? 'Deposits cargo immediately into this Refinery' : '立即将车上矿石入库变现',
      };
    }
  }

  // 7.6 V155 受损地面载具悬停己方在线修理厂 → 经典红警一键进厂抢修
  if (picked && picked.kind === 'building' && picked.side === me && !picked.poweredOff && BUILDINGS[picked.type]?.repair) {
    const hurtVeh = selectedUnits.filter(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly && u.hp < u.maxHp - 0.5);
    if (hurtVeh.length) {
      return {
        kind: 'repairBay', cursor: 'special', tone: 'green', icon: '🔧',
        label: en ? `Repair at Bay (${hurtVeh.length})` : `进厂维修 (${hurtVeh.length} 辆)`,
        sub: en ? 'Drive into Repair Bay radius for rapid armor restoration' : '驶入修理厂维修圈快速修复战车装甲',
      };
    }
  }

  // 7.7 V155 受损步兵悬停友方野战医院 → 前往 6 格三倍速急救圈 (+18 HP/s)
  if (picked && picked.kind === 'building' && world.allied(me, picked.side) && BUILDINGS[picked.type]?.fieldHospital) {
    const hurtInf = selectedUnits.filter(u => UNITS[u.type]?.inf && u.hp < u.maxHp - 0.5);
    if (hurtInf.length) {
      return {
        kind: 'fieldHospital', cursor: 'special', tone: 'green', icon: '✚',
        label: en ? `Heal at Field Hospital (${hurtInf.length})` : `前往野战医院急救 (${hurtInf.length} 名)`,
        sub: en ? '3× rapid triage healing (+18 HP/s within 6 tiles)' : '院区 6 格内三倍速急救回血 (+18 HP/s)',
      };
    }
  }

  // 8. 地面部队登乘己方两栖气垫登陆艇
  if (picked && picked.kind === 'unit' && picked.side === me && (UNITS[picked.type]?.transportCap || 0) > 0
    && selectedUnits.some(u => canUnitEmbark(u, picked))) {
    return {
      kind: 'embark', cursor: 'special', tone: 'cyan', icon: '⚓',
      label: en ? 'Embark Hovercraft' : '登乘两栖登陆艇',
      sub: en ? 'Cross rivers bypassing bridges' : '无视断桥横渡河道奇袭',
    };
  }

  // 8.5 V119+V143 作战单位悬停友军单位 → 绑定动态伴随护航守卫（矿车/基地车/英雄/旗舰）
  if (picked && picked.kind === 'unit' && world.allied(me, picked.side)
    && selectedUnits.some(u => u.weapon && u.id !== picked.id)) {
    const vName = locItemName(picked.type, UNITS[picked.type]?.name || picked.type, en);
    return {
      kind: 'escort', cursor: 'special', tone: 'cyan', icon: '🛡',
      label: en ? `Escort & Guard ${vName}` : `动态护航：${vName}`,
      sub: en ? 'Follows ally & intercepts incoming threats within 8.5 tiles' : '全程贴身护航并在 8.5 格内自动拦截来敌',
    };
  }

  // 8.8 V143 工程师悬停已侦测到的敌方潜伏地雷 → 安全排雷 (+$50) 意图预览
  if (!picked && hasEng && Number.isFinite(wx) && Number.isFinite(wy) && Array.isArray(world.mines) && world.mines.length) {
    const mine = world.mines.find(m => world.hostile(me, m.side) && isMineVisibleTo(world, m, me) && Math.hypot(m.x - wx, m.y - wy) <= 1.8);
    if (mine) {
      return {
        kind: 'disarmMine', cursor: 'special', tone: 'green', icon: '🔧',
        label: en ? `Disarm Enemy Mine (+$${MINE_RULES.disarmBounty})` : `安全拆除敌方地雷 (+$${MINE_RULES.disarmBounty})`,
        sub: en ? 'Engineer sweeps mines safely within 2.6 tiles' : '工程师靠近 2.6 格自动安全排雷并回收军费',
      };
    }
  }

  // 9. 工程师抢修断桥 / 攻击移动炸毁完整大桥
  const br = Number.isFinite(wx) && Number.isFinite(wy) ? bridgeAt(world, wx, wy, 0.7) : null;
  if (br && br.destructible) {
    if (br.broken && hasEng) {
      return {
        kind: 'repairBridge', cursor: 'special', tone: 'cyan', icon: '🌉',
        label: en ? 'Rebuild Broken Bridge' : '工程师抢修跨河大桥',
        sub: en ? 'Restore armor crossing lane' : '前往维修小屋重建通道',
      };
    }
    if (!br.broken && opts.attackMove && hasWeapon) {
      return {
        kind: 'destroyBridge', cursor: 'attack', tone: 'amber', icon: '💣',
        label: en ? 'Demolish Bridge' : '火力炸毁跨河大桥',
        sub: en ? 'Cut off enemy armor advance' : '切断敌方重甲集群通道',
      };
    }
  }

  // 10. 战地残骸回收 / 战斗载具 GLA 废料吞噬改装
  const hasScrapper = hasEng || selectedUnits.some(u => u.type === 'harvester' || canCombatUnitScrap(u));
  if (hasScrapper && Number.isFinite(wx) && Number.isFinite(wy) && Array.isArray(world.wrecks)) {
    const wr = world.wrecks.find(r => Math.hypot(r.x - wx, r.y - wy) <= 1.6);
    if (wr) {
      const combatRefit = !hasEng && selectedUnits.some(u => canCombatUnitScrap(u));
      const est = combatRefit ? Math.max(100, Math.round(wr.value * 0.6)) : wr.value;
      return {
        kind: 'salvage', cursor: 'special', tone: 'gold', icon: combatRefit ? '⚙' : '🔧',
        label: combatRefit
          ? (en ? `Scrap Weapon Refit (+$${est})` : `碾压废料改装 (+$${est})`)
          : (en ? `Salvage Wreck (+$${est})` : `打捞战车残骸 (+$${est})`),
        sub: combatRefit
          ? (en ? '+12% HP & +10% DMG/+8% ROF (up to Lv2)' : '回血 12% + 武器改装火力/射速飙升（上限 Lv2）')
          : (en ? 'Recover instant war credits' : '工程师就地拆解回收军费'),
      };
    }
  }

  // 11. V83 英雄连风格弹坑掩体悬停提示（选中地面步兵悬停在炮击弹坑上时提示掩体增益）
  if (!picked && Number.isFinite(wx) && Number.isFinite(wy) && Array.isArray(world.craters) && world.craters.length
    && selectedUnits.some(u => UNITS[u.type]?.inf && !UNITS[u.type]?.fly)) {
    const cr = world.craters.find(c => Math.hypot(c.x - wx, c.y - wy) <= c.r);
    if (cr) {
      return {
        kind: 'craterCover', cursor: 'special', tone: 'green', icon: '🛡',
        label: en ? 'Take Crater Cover (-25% DMG)' : '进驻弹坑战术掩体 (-25% 伤)',
        sub: en ? '-35% suppression · beware flamethrowers' : '压制抗性 +35%（注意喷火兵清场）',
      };
    }
  }

  return null;
}

// V83 纯计算辅助：筛选当前选中地面步兵可见的弹坑战术掩体环（严格遵守战争迷雾，零 DOM 依赖）
export function collectVisibleCraterCovers(world, selection) {
  if (!world || world.observing || !world.craters?.length || !selection?.size) return [];
  const me = world.localSide;
  const infSel = [];
  for (const id of selection) {
    const e = world.entities.get(id);
    if (e && !e.dead && e.kind === 'unit' && e.side === me && UNITS[e.type]?.inf && !UNITS[e.type]?.fly) {
      infSel.push(e);
    }
  }
  if (!infSel.length) return [];
  const out = [];
  for (const c of world.craters) {
    const tx = Math.floor(c.x), ty = Math.floor(c.y);
    if (!world.inBounds(tx, ty)) continue;
    const fogVal = world.fog?.[world.idx(tx, ty)] ?? 0;
    if (!world.spectating && fogVal < 1) continue;
    const occupied = infSel.some(u => {
      const dx = u.x - c.x, dy = u.y - c.y;
      return dx * dx + dy * dy <= c.r * c.r;
    });
    out.push({ x: c.x, y: c.y, r: c.r, occupied });
    if (out.length >= 24) break;
  }
  return out;
}

// 2) 实时可见战场威胁扫描 + 一键可执行战术反制建议（绝不读取迷雾外敌军！）
export function computeCounterAdvisor(world, side, opts = {}) {
  if (!world || world.winner || world.observing || world.replaying || !world.sides?.[side]) return null;
  const en = !!opts.en;
  const credits = world.credits?.[side] || 0;
  const myBuildings = world.buildingsOf(side).filter(b => !b.dead);
  const myUnits = world.unitsOf(side).filter(u => !u.dead);
  const hasType = t => myBuildings.some(b => b.type === t);
  const isSoviet = world.sides[side].faction === 'enemy';
  // V199: 统一校验建议生产项是否真正解锁前置与产线，杜绝红军 T2 推荐锁定天启或无建造厂时推荐造电厂
  const canRecommendProduce = item => {
    if (!item) return false;
    if (typeof world.canProduce !== 'function') return true;
    const chk = world.canProduce(side, item, myBuildings);
    return !!(chk && (chk.ok || chk.insufficientFunds));
  };

  // 只扫描己方当前视野内的敌军（严守战争迷雾公平原则）
  const seenFoes = [];
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !world.hostile(side, e.side)) continue;
    if (!visibleToPlayer(world, e)) continue;
    seenFoes.push(e);
  }

  // 优先级 1：电力不足 → 一键造燃气电厂（或已完工电厂/核电直接放置；无建造厂且未待放时不误推）
  if (world.power?.[side]?.low) {
    const ready = world.sides[side].placing === 'power' || world.sides[side].placing === 'npower';
    if (ready || canRecommendProduce('power')) {
      const cost = BUILDINGS.power?.cost || 600;
      const yard = myBuildings.find(b => b.type === 'yard') || myBuildings[0];
      return {
        id: 'lowPower', tone: 'amber', icon: '⚡',
        text: en ? 'Low Power' : '电力告急',
        cta: ready ? (en ? 'Place Power' : '点击放置电厂') : (en ? `+Power $${cost}` : `+造电厂 $${cost}`),
        action: ready ? { type: 'placeNearBase' } : { type: 'produce', item: 'power' },
        canAfford: ready || credits >= cost,
        ...(yard ? { focusPt: { x: yard.x, y: yard.y, color: '#ffd166' } } : {}),
      };
    }
  }

  // 优先级 2：视野内出现敌方空军 / 基洛夫 / 航母且防空薄弱
  const seenAir = seenFoes.filter(u => UNITS[u.type]?.fly);
  const myAa = myBuildings.filter(b => b.type === 'sam').length
    + myUnits.filter(u => u.type === 'hunter' || u.type === 'rocket').length;
  if (seenAir.length >= 1 && myAa < Math.max(2, seenAir.length + 1)) {
    const item = ['sam', 'hunter', 'rocket'].find(canRecommendProduce) || null;
    if (item) {
      const cost = (BUILDINGS[item] || UNITS[item])?.cost || 0;
      const labelZh = item === 'sam' ? '+防空塔' : item === 'hunter' ? '+防空猎手' : '+导弹兵';
      const labelEn = item === 'sam' ? '+SAM' : item === 'hunter' ? '+Hunter' : '+Rocket';
      return {
        id: 'airThreat', tone: 'danger', icon: '✈',
        text: en ? `Air Threat ×${seenAir.length}` : `敌空军压境 ×${seenAir.length}`,
        cta: `${en ? labelEn : labelZh} $${cost}`,
        action: { type: 'produce', item },
        canAfford: credits >= cost,
        focusPt: { x: seenAir[0].x, y: seenAir[0].y, color: '#ff5642' },
      };
    }
  }

  // 优先级 3：己方采矿车全灭且有战车工厂 → 一键补矿车
  const harvs = myUnits.filter(u => u.type === 'harvester').length;
  if (harvs === 0 && hasType('factory') && world.tickCount > 150 && canRecommendProduce('harvester')) {
    const cost = UNITS.harvester?.cost || 900;
    const fac = myBuildings.find(b => b.type === 'factory');
    return {
      id: 'noHarvester', tone: 'amber', icon: '⛏',
      text: en ? 'Mining Halted' : '采矿线中断',
      cta: en ? `+Harvester $${cost}` : `+补矿车 $${cost}`,
      action: { type: 'produce', item: 'harvester' },
      canAfford: credits >= cost,
      ...(fac ? { focusPt: { x: fac.x, y: fac.y, color: '#ffd166' } } : {}),
    };
  }

  // 优先级 4：视野内出现敌方重甲推进（天启/泰坦/暴君 ≥ 2）且我方反甲不足（红军 T2 无核电时自动回退恐怖蜘蛛/火箭炮/导弹兵）
  const seenHeavy = seenFoes.filter(u => ['apoc', 'titan', 'tyrant'].includes(u.type));
  const myAntiArmor = myUnits.filter(u => ['prism', 'titan', 'apoc', 'rocket', 'longsword', 'terror_drone', 'mlrs'].includes(u.type)).length;
  if (seenHeavy.length >= 2 && myAntiArmor < seenHeavy.length + 1) {
    const candidates = isSoviet
      ? ['apoc', 'terror_drone', 'mlrs', 'rocket']
      : ['prism', 'longsword', 'rocket'];
    const item = candidates.find(canRecommendProduce) || null;
    if (item) {
      const cost = UNITS[item]?.cost || 0;
      const labelZh = item === 'prism' ? '+光棱反制'
        : item === 'apoc' ? '+天启硬刚'
        : item === 'terror_drone' ? '+自爆蜘蛛'
        : item === 'mlrs' ? '+雷霆火箭炮'
        : item === 'longsword' ? '+长剑导弹'
        : '+反坦导弹兵';
      const labelEn = item === 'prism' ? '+Prism'
        : item === 'apoc' ? '+Apoc'
        : item === 'terror_drone' ? '+Drone'
        : item === 'mlrs' ? '+MLRS'
        : item === 'longsword' ? '+Longsword'
        : '+Rockets';
      return {
        id: 'heavyThreat', tone: 'cyan', icon: '🛡',
        text: en ? `Heavy Armor ×${seenHeavy.length}` : `敌重甲推进 ×${seenHeavy.length}`,
        cta: `${en ? labelEn : labelZh} $${cost}`,
        action: { type: 'produce', item },
        canAfford: credits >= cost,
        focusPt: { x: seenHeavy[0].x, y: seenHeavy[0].y, color: '#ff8a42' },
      };
    }
  }

  // 优先级 5：前线多台己方作战单位残血 (<40%) → 一键伤车倒车撤修
  const criticalDamaged = myUnits.filter(u => u.weapon && u.hp <= u.maxHp * 0.42);
  if (criticalDamaged.length >= 2 && (hasType('repair') || hasType('yard'))) {
    return {
      id: 'retreatDamaged', tone: 'green', icon: '🔧',
      text: en ? `${criticalDamaged.length} Units Critical` : `${criticalDamaged.length} 队重伤告警`,
      cta: en ? 'Retreat & Repair' : '一键倒车撤修',
      action: { type: 'retreatRepair', ids: criticalDamaged.map(u => u.id) },
      canAfford: true,
      highlightIds: criticalDamaged.map(u => u.id),
      focusPt: { x: criticalDamaged[0].x, y: criticalDamaged[0].y, color: '#5effb8' },
    };
  }

  return null;
}

// V115: 建筑落基前实时战术协同遥测（电网盈亏预测 / 光棱塔串联预览 / 精炼厂矿脉距离 / 高地射程加成 / 英雄超频感应）
export function computePlacementSynergy(world, side, item, tx, ty) {
  const def = BUILDINGS[item];
  if (!world || !def) return null;
  const hasTile = Number.isFinite(tx) && Number.isFinite(ty);
  const valid = !hasTile || world.canPlace(side, item, tx, ty);
  const cx = hasTile ? tx + def.w * 0.5 : null;
  const cy = hasTile ? ty + def.h * 0.5 : null;

  // 1. 电网实时盈亏预测
  const p = world.power?.[side] || { supply: 0, demand: 0, low: false };
  const delta = def.power || 0;
  const newSupply = p.supply + (delta > 0 ? delta : 0);
  const newDemand = p.demand + (delta < 0 ? -delta : 0);
  const curLow = p.demand > p.supply;
  const willLow = newDemand > newSupply;
  const restoresPower = curLow && !willLow;
  const power = { curSupply: p.supply, curDemand: p.demand, newSupply, newDemand, delta, curLow, willLow, restoresPower };

  // 2. 高地射程/增伤加成判定（仅武装防御塔）
  let highGround = false;
  if (hasTile && def.weapon && typeof world.tileAt === 'function') {
    highGround = world.tileAt(Math.floor(cx), Math.floor(cy)) === T.HIGH;
  }

  // 3. 光棱塔串联折射增幅网实时感应（7.8 + 子阵营射程加成，最多 3 塔，每塔 +40%）
  const prismLinks = [];
  if (hasTile && item === 'prism_tower') {
    const bonusRange = world.subFaction?.[side]?.prismLinkBonusRange || 0;
    const maxRange = 7.8 + bonusRange;
    for (const e of world.entities.values()) {
      if (e.dead || e.kind !== 'building' || e.type !== 'prism_tower' || !world.allied(side, e.side)) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d <= maxRange) prismLinks.push({ id: e.id, x: e.x, y: e.y, d });
    }
    prismLinks.sort((a, b) => a.d - b.d);
    if (prismLinks.length > 3) prismLinks.length = 3;
  }

  // 4. 精炼厂距最近矿脉测距（18 格内扫描，≤ 7.5 格为黄金矿位）
  let oreLink = null;
  if (hasTile && def.refinery && typeof world.tileAt === 'function') {
    let bestD = Infinity, bestX = -1, bestY = -1;
    const x0 = Math.max(0, Math.floor(cx) - 18), x1 = Math.min((world.w || 96) - 1, Math.floor(cx) + 18);
    const y0 = Math.max(0, Math.floor(cy) - 18), y1 = Math.min((world.h || 96) - 1, Math.floor(cy) + 18);
    for (let oy = y0; oy <= y1; oy++) {
      for (let ox = x0; ox <= x1; ox++) {
        if (world.tileAt(ox, oy) !== T.ORE) continue;
        const d = Math.hypot(ox + 0.5 - cx, oy + 0.5 - cy);
        if (d < bestD) { bestD = d; bestX = ox + 0.5; bestY = oy + 0.5; }
      }
    }
    if (bestX >= 0) oreLink = { x: bestX, y: bestY, d: +bestD.toFixed(1), optimal: bestD <= 7.5 };
  }

  // 5. 英雄 / 磁暴步兵超频充能感应（V200: 严格对齐 TRICK_RULES.overchargeRadius = 3.8 格，杜绝 5.5 格虚报预览）
  const overchargeLinks = [];
  const overchargeR = TRICK_RULES.overchargeRadius || 3.8;
  if (hasTile && (item === 'tesla' || item === 'laser' || item === 'prism_tower')) {
    for (const e of world.entities.values()) {
      if (e.dead || e.kind !== 'unit' || !world.allied(side, e.side)) continue;
      const match = item === 'tesla'
        ? (e.type === 'volkov' || e.type === 'tesla_trooper')
        : (e.type === 'vanguard');
      if (!match) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d <= overchargeR) overchargeLinks.push({ id: e.id, x: e.x, y: e.y, type: e.type, d });
    }
  }

  // 6. V236 严守迷雾：检测该建筑落点是否暴露在可见敌方对地防御塔射程火力网内
  const hostileTurrets = [];
  if (hasTile) {
    const footprintPad = Math.max(def.w || 2, def.h || 2) * 0.35;
    for (const e of world.entities.values()) {
      if (e.dead || e.kind !== 'building' || !world.hostile(side, e.side) || !visibleToPlayer(world, e)) continue;
      if (!e.weapon || !WEAPONS[e.weapon] || WEAPONS[e.weapon].airOnly) continue;
      const rng = effectiveRange(e, WEAPONS[e.weapon], world);
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d <= rng + footprintPad) {
        hostileTurrets.push({ id: e.id, x: e.x, y: e.y, type: e.type, range: +rng.toFixed(2), d: +d.toFixed(1) });
      }
    }
    hostileTurrets.sort((a, b) => a.d - b.d || (a.id - b.id));
  }

  return {
    valid,
    cx,
    cy,
    power,
    highGround,
    prismLinks,
    prismBonusPct: prismLinks.length * 40,
    oreLink,
    overchargeLinks,
    hostileTurrets,
    underEnemyFire: hostileTurrets.length > 0,
  };
}

// V146 选中英雄被动光环、工程师 2.6 格排雷光环与悬停 [W] 旗舰大招射程预览环（纯函数，零 DOM 依赖）
export function computeHeroAuraAndSkillRings(world, e, hoverSkillBtn = false, showSapperRing = true) {
  if (!world || !e || e.dead || e.kind !== 'unit' || e.side !== world.localSide) return [];
  const rings = [];
  const def = UNITS[e.type];
  if (def?.auraRadius > 0) {
    rings.push({
      kind: 'aura',
      r: def.auraRadius,
      color: e.type === 'volkov' ? 0xff8a4c : 0x59e9ff,
      op: 0.42,
      fillOp: 0.028,
    });
  } else if ((e.level || 0) >= 2 && !(e.stun > 0)) {
    // V211 Lv3 精英王牌战地指挥光环（4.5 格：友军 +10% 火力 / +8% 移速）
    rings.push({
      kind: 'aceAura',
      r: ACE_AURA_RULES.radius,
      color: 0xffd866,
      op: 0.68,
      fillOp: 0.055,
    });
  }
  if (def?.capture && (showSapperRing || (world.mines || []).some(m => world.hostile(e.side, m.side) && isMineVisibleTo(world, m, e.side) && Math.hypot(m.x - e.x, m.y - e.y) <= 10))) {
    rings.push({
      kind: 'sapper',
      r: MINE_RULES.disarmRadius,
      color: 0x4effb4,
      op: 0.42,
      fillOp: 0.025,
    });
  }
  const spec = HERO_SKILLS[e.type];
  if (spec && hoverSkillBtn) {
    const r = spec.range || spec.radius || (spec.bombs && spec.step ? +(spec.bombs * spec.step).toFixed(2) : (spec.ramRadius || 0));
    if (r > 0) {
      const ready = !(e.skillCd > 0) && !(e.stun > 0);
      rings.push({
        kind: 'heroSkill',
        r,
        color: ready ? 0xffd858 : 0x8eaac4,
        op: ready ? 0.68 : 0.32,
        fillOp: ready ? 0.055 : 0.015,
      });
    }
  }
  return rings;
}

// V127 悬停实体实时 3D 火力射程 / 维修圈 / 油料爆破圈计算器（严守战争迷雾，纯函数零 DOM 依赖）
export function computeHoverRangeVisual(world, hovered) {
  if (!world || !hovered || hovered.dead || !visibleToPlayer(world, hovered)) return null;
  const me = world.localSide;
  const hostile = world.hostile(me, hovered.side);
  if (hovered.weapon && WEAPONS[hovered.weapon]) {
    const wep = WEAPONS[hovered.weapon];
    const radius = effectiveRange(hovered, wep, world);
    if (!Number.isFinite(radius) || radius < 1.5) return null;
    const offline = (hovered.stun || 0) > 0
      || (hovered.kind === 'building' && (hovered.poweredOff || (world.power?.[hovered.side]?.low && !(hovered.overcharged > 0))));
    const colorHex = hostile ? (offline ? 0xd49b42 : 0xff4b42) : (offline ? 0xd49b42 : 0x58ecff);
    const opacity = hostile ? (offline ? 0.44 : 0.78) : (offline ? 0.36 : 0.54);
    return {
      x: hovered.x,
      y: hovered.y,
      radius: +radius.toFixed(2),
      colorHex,
      opacity,
      offline: !!offline,
      kind: hostile ? (offline ? 'hostileOffline' : 'hostileWeapon') : 'allyWeapon',
    };
  }
  if (hovered.kind === 'building' && hovered.type === 'repair') {
    const off = !!hovered.poweredOff;
    return {
      x: hovered.x,
      y: hovered.y,
      radius: ECON.repair.radius,
      colorHex: off ? 0xd49b42 : 0x5ef2b2,
      opacity: off ? 0.38 : 0.62,
      offline: off,
      kind: 'repair',
    };
  }
  if (hovered.kind === 'building' && hovered.type === 'bunker_civ' && (hovered.garrison?.length || 0) > 0) {
    let maxRng = 0;
    for (const g of hovered.garrison) {
      const gw = UNITS[g.type]?.weapon && WEAPONS[UNITS[g.type].weapon];
      if (gw && gw.range > maxRng) maxRng = gw.range;
    }
    if (maxRng > 0) {
      return {
        x: hovered.x,
        y: hovered.y,
        radius: +(maxRng + (TERRAIN_RULES.garrison?.rangeBonus || 2.2)).toFixed(2),
        colorHex: hostile ? 0xff4b42 : 0xffd866,
        opacity: hostile ? 0.72 : 0.56,
        offline: false,
        kind: hostile ? 'hostileWeapon' : 'allyWeapon',
      };
    }
  }
  if (hovered.kind === 'building' && hovered.type === 'hospital') {
    return {
      x: hovered.x,
      y: hovered.y,
      radius: TERRAIN_RULES.hospital?.nearRadius || 6,
      colorHex: 0x5ef2b2,
      opacity: 0.56,
      offline: false,
      kind: 'hospital',
    };
  }
  if (hovered.kind === 'building' && hovered.type === 'fuel_depot') {
    return {
      x: hovered.x,
      y: hovered.y,
      radius: BUILDINGS.fuel_depot?.blastRadius || 4.2,
      colorHex: 0xff7b2c,
      opacity: 0.74,
      offline: false,
      kind: 'blast',
    };
  }
  return null;
}

// V216: 超级武器 3D 实景充能光柱与旋转电容环规格采集器（严守战争迷雾，未侦察敌方基地绝不泄密）
export function collectSuperChargeSpireSpecs(world) {
  if (!world || world.noSuperweapons) return [];
  const out = [];
  const warnTicks = 25 * TICK_RATE;
  for (const side of Object.keys(world.sides || {})) {
    if (!world.upgrades?.[side]?.owned?.has('super')) continue;
    const cd = Math.max(0, world.superCd?.[side] ?? 0);
    if (cd > warnTicks) continue;
    const blds = world.buildingsOf ? world.buildingsOf(side) : [];
    let anchor = null;
    for (const b of blds) {
      if (b.dead || !visibleToPlayer(world, b)) continue;
      if (b.type === 'radar' && !b.poweredOff) { anchor = b; break; }
      if (b.type === 'radar' && (!anchor || anchor.type !== 'radar')) anchor = b;
      else if (b.type === 'yard' && !anchor) anchor = b;
    }
    if (!anchor) continue;
    out.push({
      side,
      id: anchor.id,
      x: anchor.x,
      y: anchor.y,
      topY: anchor.type === 'yard' ? 2.4 : 2.1,
      isNuke: world.sides[side]?.faction === 'enemy',
      ready: cd <= 0,
      chargePct: Math.max(0, Math.min(1, 1 - cd / warnTicks)),
    });
  }
  return out;
}

// V220+V258: 3D 实时基地能源、急救与护航联结光束网采集器（光棱塔串联光导 / 修理厂焊修激光 / 野战医院急救光束 / 友军 VIP 护航联结线，严守战争迷雾）
export function collectSupportTetherSpecs(world, selection = null) {
  if (!world) return [];
  const out = [];
  const MAX_TETHERS = 24;
  const prismTowers = [];
  const repairBays = [];
  const hospitals = [];
  for (const b of world.entities?.values?.() || []) {
    if (b.dead || b.kind !== 'building' || !visibleToPlayer(world, b)) continue;
    const online = !b.poweredOff && !(b.stun > 0) && (!world.power?.[b.side]?.low || (b.overcharged || 0) > 0);
    if (b.type === 'prism_tower' && online) prismTowers.push(b);
    else if (b.type === 'repair' && online) repairBays.push(b);
    else if (b.type === 'hospital' && b.side !== 'neutral') hospitals.push(b);
  }
  // 1) 光棱防御塔串联增幅光导（严格对齐 findPrismTowerSupporters 7.8 + prismLinkBonusRange 半径）
  for (let i = 0; i < prismTowers.length && out.length < MAX_TETHERS; i++) {
    const a = prismTowers[i];
    const maxR = 7.8 + (world.subFaction?.[a.side]?.prismLinkBonusRange || 0);
    for (let j = i + 1; j < prismTowers.length && out.length < MAX_TETHERS; j++) {
      const b = prismTowers[j];
      if (!world.allied(a.side, b.side)) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) <= maxR) {
        const boosted = (a.overcharged || 0) > 0 || (b.overcharged || 0) > 0;
        out.push({
          kind: 'prismRelay',
          x0: a.x, y0: a.y, lift0: 1.50,
          x1: b.x, y1: b.y, lift1: 1.50,
          color: boosted ? 0xffe27a : 0x5ef6ff,
          targetRing: false,
        });
      }
    }
  }
  // 2) 战车修理厂焊修激光束（覆盖 ECON.repair.radius 内受损地面载具）
  const repR = ECON.repair?.radius || 3.2;
  for (const bay of repairBays) {
    if (out.length >= MAX_TETHERS) break;
    const cands = [];
    for (const u of world.entities.values()) {
      if (u.dead || u.kind !== 'unit' || !world.allied(bay.side, u.side)) continue;
      if (!visibleToPlayer(world, u)) continue;
      const def = UNITS[u.type];
      if (!def || def.inf || def.fly || u.hp >= u.maxHp - 0.5) continue;
      const d = Math.hypot(u.x - bay.x, u.y - bay.y);
      if (d <= repR) cands.push({ u, d });
    }
    cands.sort((x, y) => x.d - y.d);
    for (const { u } of cands.slice(0, 2)) {
      if (out.length >= MAX_TETHERS) break;
      out.push({
        kind: 'repairTether',
        x0: bay.x, y0: bay.y, lift0: 1.05,
        x1: u.x, y1: u.y, lift1: 0.45,
        color: 0x4effc8,
        targetRing: true,
      });
    }
  }
  // 3) 野战医院步兵急救生物光束（覆盖 TERRAIN_RULES.hospital.nearRadius 内伤兵）
  const hospR = TERRAIN_RULES.hospital?.nearRadius || 6;
  for (const h of hospitals) {
    if (out.length >= MAX_TETHERS) break;
    const cands = [];
    for (const u of world.entities.values()) {
      if (u.dead || u.kind !== 'unit' || !world.allied(h.side, u.side)) continue;
      if (!visibleToPlayer(world, u)) continue;
      if (!UNITS[u.type]?.inf || u.hp >= u.maxHp - 0.5) continue;
      const d = Math.hypot(u.x - h.x, u.y - h.y);
      if (d <= hospR) cands.push({ u, d });
    }
    cands.sort((x, y) => x.d - y.d);
    for (const { u } of cands.slice(0, 3)) {
      if (out.length >= MAX_TETHERS) break;
      out.push({
        kind: 'healTether',
        x0: h.x, y0: h.y, lift0: 1.38,
        x1: u.x, y1: u.y, lift1: 0.40,
        color: 0x68ff9e,
        targetRing: true,
      });
    }
  }
  // 4) V258 友军护航联结光束（选中护航/被护航单位，或 14 格内护航采矿车/基地车时显示清爽天青护航连线，绝不泄露敌军护航）
  for (const u of world.entities?.values?.() || []) {
    if (out.length >= MAX_TETHERS) break;
    if (u.dead || u.kind !== 'unit' || u.order?.type !== 'escort' || u.order.targetId == null) continue;
    if (!world.spectating && !world.replaying && !world.allied?.(world.localSide, u.side)) continue;
    if (!visibleToPlayer(world, u)) continue;
    const vip = world.entities.get(u.order.targetId);
    if (!vip || vip.dead || !visibleToPlayer(world, vip)) continue;
    const d = Math.hypot(vip.x - u.x, vip.y - u.y);
    if (d > 16) continue;
    const isSel = !!(selection?.has?.(u.id) || selection?.has?.(vip.id));
    const isEcoVip = vip.type === 'harvester' || vip.type === 'mcv';
    if (!isSel && !(isEcoVip && d <= 12)) continue;
    out.push({
      kind: 'escortTether',
      x0: u.x, y0: u.y, lift0: 0.44,
      x1: vip.x, y1: vip.y, lift1: 0.52,
      color: 0x38e8ff,
      targetRing: true,
      subtle: !isSel,
    });
  }
  // 5) V273 工程兵实时占领/劫车/战地焊修 3D 作业激光束（4.8 格内贴近目标自动投射：焊修翠青 / 占领耀金 / 劫车橙红，严守迷雾绝不泄密）
  for (const u of world.entities?.values?.() || []) {
    if (out.length >= MAX_TETHERS) break;
    if (u.dead || u.kind !== 'unit' || !UNITS[u.type]?.capture || !u.order) continue;
    const ot = u.order.type;
    if (ot !== 'capture' && ot !== 'hijack' && ot !== 'fieldRepair') continue;
    if (!visibleToPlayer(world, u)) continue;
    const tid = u.order.targetId ?? u.order.id;
    const tgt = tid != null ? world.entities.get(tid) : null;
    if (!tgt || tgt.dead || !visibleToPlayer(world, tgt)) continue;
    const reach = (tgt.kind === 'building' ? Math.max(tgt.w || 2, tgt.h || 2) * 0.55 : 0.8) + 4.2;
    if (Math.hypot(tgt.x - u.x, tgt.y - u.y) > reach) continue;
    const color = ot === 'fieldRepair' ? 0x4effc8 : ot === 'hijack' ? 0xff6838 : 0xffd85e;
    out.push({
      kind: 'engineerBeam',
      subKind: ot,
      x0: u.x, y0: u.y, lift0: 0.42,
      x1: tgt.x, y1: tgt.y, lift1: tgt.kind === 'building' ? 0.88 : 0.48,
      color,
      targetRing: true,
    });
  }
  // 6) V277 采矿车向矿石精炼厂卸矿的 3D 金晶输送光束（载矿 > 0 且距己方精炼厂 <= 3.8 格正在卸矿时投射，严守迷雾绝不泄密）
  for (const u of world.entities?.values?.() || []) {
    if (out.length >= MAX_TETHERS) break;
    if (u.dead || u.kind !== 'unit' || u.type !== 'harvester' || !(u.load > 0)) continue;
    const hs = u.harvest?.state;
    const isUnloading = hs === 'unload' || hs === 'toRefinery' || u.order?.type === 'returnOre';
    if (!isUnloading) continue;
    if (!visibleToPlayer(world, u)) continue;
    let bestRef = null, bestD = 3.85;
    for (const b of world.entities?.values?.() || []) {
      if (b.dead || b.kind !== 'building' || b.type !== 'refinery' || b.side !== u.side) continue;
      if (!visibleToPlayer(world, b)) continue;
      const d = Math.hypot(b.x - u.x, b.y - u.y);
      if (d < bestD) { bestD = d; bestRef = b; }
    }
    if (!bestRef) continue;
    out.push({
      kind: 'oreTransfer',
      x0: u.x, y0: u.y, lift0: 0.56,
      x1: bestRef.x, y1: bestRef.y, lift1: 1.05,
      color: 0xffd046,
      targetRing: true,
    });
  }
  return out;
}
