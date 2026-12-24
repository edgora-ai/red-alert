// V47 交互核逻辑引擎（纯计算模块，支持浏览器与 Node 单测，双语零中文泄漏）
// 1. resolveSmartIntent：悬停上下文智能战术意图判定（引爆油料/打断蓄力/侧背暴击/电弧焊修/修桥/打捞/进驻/登艇/清楼/破甲集火）
// 2. computeCounterAdvisor：基于己方真实可见视野的实时动态战术反制建议（严禁迷雾透视！）

import { UNITS, BUILDINGS } from '../config.js';
import { bridgeAt } from '../sim/terrainOps.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { visibleToPlayer } from '../sim/visibility.js';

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

  // 4. 敌方重甲载具：判定选中部队质心是否位于其 >125° 侧背引擎舱（1.45× 穿甲暴击 + 破甲×2！）
  if (picked && picked.kind === 'unit' && world.hostile(me, picked.side) && hasWeapon) {
    const def = world.unitDef(picked);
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

  // 6. 工程师占领中立/敌方战略建筑（油井/前哨/医院/信号站/敌方主建筑）
  if (picked && picked.kind === 'building' && !world.allied(me, picked.side) && hasEng
    && !BUILDINGS[picked.type]?.indestructible && !BUILDINGS[picked.type]?.explosiveTrap) {
    return {
      kind: 'capture', cursor: 'special', tone: 'gold', icon: '🚩',
      label: en ? 'Capture Facility' : '占领战略设施',
      sub: en ? 'Engineer seizes instant control' : '工程师潜入即刻接管增益',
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

  // 8. 地面部队登乘己方两栖气垫登陆艇
  if (picked && picked.kind === 'unit' && picked.side === me && (UNITS[picked.type]?.transportCap || 0) > 0
    && selectedUnits.some(u => canUnitEmbark(u, picked))) {
    return {
      kind: 'embark', cursor: 'special', tone: 'cyan', icon: '⚓',
      label: en ? 'Embark Hovercraft' : '登乘两栖登陆艇',
      sub: en ? 'Cross rivers bypassing bridges' : '无视断桥横渡河道奇袭',
    };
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

  // 10. 工程师打捞战车残骸
  if (hasEng && Number.isFinite(wx) && Number.isFinite(wy) && Array.isArray(world.wrecks)) {
    const wr = world.wrecks.find(r => Math.hypot(r.x - wx, r.y - wy) <= 1.5);
    if (wr) {
      return {
        kind: 'salvage', cursor: 'special', tone: 'gold', icon: '🔧',
        label: en ? `Salvage Wreck (+$${wr.value})` : `打捞战车残骸 (+$${wr.value})`,
        sub: en ? 'Recover instant war credits' : '工程师就地拆解回收军费',
      };
    }
  }

  return null;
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

  // 只扫描己方当前视野内的敌军（严守战争迷雾公平原则）
  const seenFoes = [];
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !world.hostile(side, e.side)) continue;
    if (!visibleToPlayer(world, e)) continue;
    seenFoes.push(e);
  }

  // 优先级 1：电力不足 → 一键造燃气电厂（或已完工直接放置）
  if (world.power?.[side]?.low) {
    const ready = world.sides[side].placing === 'power';
    return {
      id: 'lowPower', tone: 'amber', icon: '⚡',
      text: en ? 'Low Power' : '电力告急',
      cta: ready ? (en ? 'Place Power' : '点击放置电厂') : (en ? '+Power $300' : '+造电厂 $300'),
      action: ready ? { type: 'placeNearBase' } : { type: 'produce', item: 'power' },
      canAfford: ready || credits >= (BUILDINGS.power?.cost || 300),
    };
  }

  // 优先级 2：视野内出现敌方空军 / 基洛夫 / 航母且防空薄弱
  const seenAir = seenFoes.filter(u => UNITS[u.type]?.fly);
  const myAa = myBuildings.filter(b => b.type === 'sam').length
    + myUnits.filter(u => u.type === 'hunter' || u.type === 'rocket').length;
  if (seenAir.length >= 1 && myAa < Math.max(2, seenAir.length + 1)) {
    const canSam = hasType('radar') && hasType('yard');
    const canHunter = hasType('factory');
    const item = canSam ? 'sam' : canHunter ? 'hunter' : hasType('barracks') ? 'rocket' : null;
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
      };
    }
  }

  // 优先级 3：己方采矿车全灭且有战车工厂 → 一键补矿车
  const harvs = myUnits.filter(u => u.type === 'harvester').length;
  if (harvs === 0 && hasType('factory') && world.tickCount > 150) {
    const cost = UNITS.harvester?.cost || 900;
    return {
      id: 'noHarvester', tone: 'amber', icon: '⛏',
      text: en ? 'Mining Halted' : '采矿线中断',
      cta: en ? `+Harvester $${cost}` : `+补矿车 $${cost}`,
      action: { type: 'produce', item: 'harvester' },
      canAfford: credits >= cost,
    };
  }

  // 优先级 4：视野内出现敌方重甲推进（天启/泰坦/暴君 ≥ 2）且我方反甲不足
  const seenHeavy = seenFoes.filter(u => ['apoc', 'titan', 'tyrant'].includes(u.type));
  const myAntiArmor = myUnits.filter(u => ['prism', 'titan', 'apoc', 'rocket', 'longsword'].includes(u.type)).length;
  if (seenHeavy.length >= 2 && myAntiArmor < seenHeavy.length + 1) {
    const item = hasType('factory') && hasType('radar')
      ? (isSoviet ? 'apoc' : 'prism')
      : hasType('barracks') ? 'rocket' : null;
    if (item) {
      const cost = UNITS[item]?.cost || 0;
      const labelZh = item === 'prism' ? '+光棱反制' : item === 'apoc' ? '+天启硬刚' : '+反坦导弹兵';
      const labelEn = item === 'prism' ? '+Prism' : item === 'apoc' ? '+Apoc' : '+Rockets';
      return {
        id: 'heavyThreat', tone: 'cyan', icon: '🛡',
        text: en ? `Heavy Armor ×${seenHeavy.length}` : `敌重甲推进 ×${seenHeavy.length}`,
        cta: `${en ? labelEn : labelZh} $${cost}`,
        action: { type: 'produce', item },
        canAfford: credits >= cost,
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
    };
  }

  return null;
}
