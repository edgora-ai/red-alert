// L2/L4 Pure HUD View-Model Selectors (zero DOM dependencies, capability-driven)
// Extracted from monolithic `src/ui/ui.js`.

import {
  UNITS, BUILDINGS, UPGRADES, WEAPONS, DAMAGE_MULT, ECON, VET, POWERS,
  buildTicks, DIFFS, UNIT_SKILLS, HERO_SKILLS, TICK_RATE, firstWaveTicks,
} from '../config.js';
import { SIDE_COLORS } from '../data/sidePalette.js';
import { canCastPower } from '../sim/powers.js';
import { evaluateSquadMatchup, computePlacementSynergy } from '../sim/tacticalUx.js';
import { isEn, locHeroSkill, locItemName } from '../i18n/i18n.js';
import { entityOnHighGround, unitInCraterCover } from '../sim/terrainOps.js';
import { ACE_AURA_RULES, isInspiredByAce, hasCombinedArmsSupport } from '../sim/combatTactics.js';
import { effectiveRange, effectiveCooldown } from '../sim/combat.js';
import { TRICK_RULES, computeAceBounty } from '../sim/tricks.js';
import { unitCallsign } from '../data/unitIdentity.js';
import { unitPersona } from '../sim/chronicle.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { EN_ITEMS, EN_POWERS } from '../i18n/i18nCatalog.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import {
  isHarvester, isCommandHub, isTechCenter, isUnitProducer, isRefinery,
  isPowerPlant, isGarrisonBunker, isEngineer, isTransportUnit, isGarrisonClearer,
  isOilDerrick, isTechUplink, isFieldHospital, isHeroUltUnit,
} from '../data/entityTraits.js';
import { computeEffectiveBuildTimeSec, defOfItem } from './hudMeta.js';

const MICRO_TAG = {
  rifle: 'RIF', rocket: 'RKT', engineer: 'ENG', sniper: 'SNP', flamer: 'FLM', tesla_trooper: 'TSL',
  vanguard: 'VAN', volkov: 'VLK', cheetah: 'CHT', hunter: 'AA', tyrant: 'TYR', prism: 'PRM',
  mirage: 'MRG', aurora: 'AUR', mlrs: 'MLR', longsword: 'LNG', hovercraft: 'HVR',
  terror_drone: 'DRN', titan: 'TIT', apoc: 'APO', ghost: 'GST', reaper: 'RPR', gunship: 'GNS',
  kirov: 'KRV', carrier: 'CAR', harvester: 'HRV', mcv: 'MCV',
  yard: 'YRD', power: 'PWR', npower: 'NUK', refinery: 'REF', barracks: 'BRX', factory: 'FAC',
  radar: 'RAD', repair: 'REP', laser: 'LSR', prism_tower: 'PRM', tesla: 'TSL', sam: 'SAM',
  rail_tower: 'RLG', turret: 'TRT',
};

export function buildMicroTiles(world, entities, en = false, maxTiles = 16) {
  if (!world || !Array.isArray(entities) || entities.length < 2) return [];
  const units = entities.filter(e => e && !e.dead && e.kind === 'unit');
  const blds = units.length < 2 ? entities.filter(e => e && !e.dead && e.kind === 'building') : [];
  const list = units.length >= 2 ? units : blds;
  const isBldMode = units.length < 2;
  if (list.length < 2) return [];
  const ranked = [...list].sort((a, b) => {
    const ra = a.hp / Math.max(1, a.maxHp);
    const rb = b.hp / Math.max(1, b.maxHp);
    const wa = ra < 0.6 ? 0 : 1;
    const wb = rb < 0.6 ? 0 : 1;
    if (wa !== wb) return wa - wb;
    if (wa === 0 && Math.abs(ra - rb) > 0.02) return ra - rb;
    const la = a.level || 0, lb = b.level || 0;
    if (la !== lb) return lb - la;
    return a.id - b.id;
  });
  const maxKills = isBldMode ? 0 : Math.max(0, ...list.map(u => u.kills || 0));
  const mvpId = !isBldMode && maxKills >= 3 ? (ranked.find(u => (u.kills || 0) === maxKills)?.id ?? null) : null;
  return ranked.slice(0, maxTiles).map(u => {
    const hpPct = Math.max(3, Math.min(100, Math.round((u.hp * 100) / Math.max(1, u.maxHp))));
    const tone = hpPct <= 35 ? 'crit' : hpPct <= 65 ? 'warn' : 'good';
    const def = world.defOf(u) || (isBldMode ? BUILDINGS[u.type] : UNITS[u.type]) || {};
    const name = locItemName(u.type, def.name || u.type, en);
    const vet = u.level || 0;
    const kills = u.kills || 0;
    const isMvp = u.id === mvpId;
    const shortTag = MICRO_TAG[u.type] || String(u.type || (isBldMode ? 'BLD' : 'UNT')).slice(0, 3).toUpperCase();
    const title = isBldMode
      ? (en
        ? `${name} (${hpPct}% HP${u.poweredOff ? ' · OFF' : ''}${u.repairSelf ? ' · Repairing' : ''}) · Click: select · Shift+Click: drop · Right-click: Repair`
        : `${name}（${hpPct}% 耐久${u.poweredOff ? ' · 断电' : ''}${u.repairSelf ? ' · 维修中' : ''}）· 左键选中 · Shift+左键剔除 · 右键挂机维修`)
      : (en
        ? `${isMvp ? '👑 ' : ''}${name} (${hpPct}% HP${vet ? ` · Lv${vet + 1}` : ''}${kills > 0 ? ` · ${kills}K` : ''}) · Click: select · Shift+Click: drop · Right-click: Retreat & Repair`
        : `${isMvp ? '👑 ' : ''}${name}（${hpPct}% 耐久${vet ? ` · Lv${vet + 1}` : ''}${kills > 0 ? ` · ${kills}击杀` : ''}）· 左键选中 · Shift+左键剔除 · 右键立即伤撤回修`);
    return {
      id: u.id, type: u.type, kind: u.kind, shortTag, hpPct, tone, vet, kills,
      isMvp, isHero: !!def.hero, shielded: (u.shield || 0) > 1, title,
    };
  });
}

export function detectOffscreenBaseAlert(world, camera, viewRadius = 15) {
  if (!world || world.observing || world.replaying || world.winner) return { active: false, kind: null };
  if ((world.strikeAlarm?.ttl ?? 0) > 0) return { active: true, kind: 'strike' };
  const me = world.localSide;
  const cx = camera?.x ?? 48;
  const cy = camera?.y ?? 48;
  for (const a of world.alerts || []) {
    if (!a || (a.ttl ?? 0) < 120) continue;
    if (a.side !== me) continue;
    if (Math.hypot((a.x ?? cx) - cx, (a.y ?? cy) - cy) >= viewRadius) {
      return { active: true, kind: 'offscreen', x: a.x, y: a.y };
    }
  }
  return { active: false, kind: null };
}

export function resolvePrereqJumpTarget(world, side, item) {
  if (!world || !side || !item) return null;
  const buildings = world.buildingsOf(side);
  const first = world.canProduce(side, item, buildings);
  if (first.ok || first.insufficientFunds || !first.missing) return null;
  const tabOf = key => (BUILDINGS[key] ? 'buildings' : UPGRADES[key] ? 'tech' : UNITS[key]?.producer === 'barracks' ? 'infantry' : 'vehicles');
  let cur = first.missing;
  for (let depth = 0; depth < 4; depth++) {
    const st = world.canProduce(side, cur, buildings);
    if (st.ok || st.insufficientFunds || !st.missing || st.missing === cur) break;
    cur = st.missing;
  }
  const curSt = world.canProduce(side, cur, buildings);
  return {
    missing: first.missing,
    actionItem: cur,
    tab: tabOf(cur),
    buildable: !!(curSt.ok || curSt.insufficientFunds),
  };
}

export function computeEntityCombatStats(world, e) {
  if (!world || !e) return null;
  const def = world.defOf?.(e) || (e.kind === 'building' ? BUILDINGS[e.type] : UNITS[e.type]);
  const w = e.weapon ? WEAPONS[e.weapon] : null;
  const ups = world.upgrades?.[e.side];
  const armor = e.kind === 'building' ? 'building' : (def?.armor || 'light');
  const speed = e.kind === 'unit'
    ? +((e.speed || def?.speed || 0) * (ups?.speed || 1)).toFixed(1)
    : 0;
  const inCraterCover = unitInCraterCover(world, e);
  if (!w) {
    return { armor, speed, dmg: 0, baseDmg: 0, dps: 0, range: 0, baseRange: 0, buffedDmg: false, buffedRng: false, inCraterCover };
  }
  const scrapMul = 1 + (e.scrapLevel || 0) * TRICK_RULES.scrapDmgPerLvl;
  const overchargeMul = (e.overcharged || 0) > 0 ? TRICK_RULES.overchargeDmgMul : 1;
  const hgMul = entityOnHighGround(world, e) ? 1.12 : 1;
  const dmgMul = (e.dmgMul || 1) * (ups?.fire || 1) * (ups?.wf?.[e.weapon] || 1) * scrapMul * overchargeMul * hgMul;
  const effDmg = Math.round(w.dmg * dmgMul);
  const effRng = +effectiveRange(e, w, world).toFixed(1);
  const effCd = Math.max(1, effectiveCooldown(world, e, w));
  const burst = w.burst || 1;
  const dps = Math.round((effDmg * burst) / (effCd / TICK_RATE));
  return {
    armor, speed, dmg: effDmg, baseDmg: w.dmg, dps, range: effRng, baseRange: w.range,
    buffedDmg: effDmg > w.dmg, buffedRng: effRng > w.range + 0.05, inCraterCover,
  };
}

export function formatSurvivalWaveIntel(intel, en = false) {
  if (!intel) return null;
  const chips = [];
  if (intel.isBoss) chips.push({ cls: 'boss', text: en ? '☠ BOSS' : '☠ 首领波' });
  if (intel.hasAir) chips.push({ cls: 'air', text: en ? '✈ AIR' : '✈ 空军' });
  if (intel.hasStealth) chips.push({ cls: 'stealth', text: en ? '👁 STEALTH' : '👁 潜行' });
  if (intel.hasArtillery) chips.push({ cls: 'arty', text: en ? '💥 SIEGE' : '💥 远程炮' });
  chips.push({ cls: 'meta', text: en ? `${intel.flankCount}-FLANK · ${intel.total} HOSTILES` : `${intel.flankCount}路夹击 · ${intel.total} 敌军` });
  const rosterStr = Object.entries(intel.counts || {})
    .map(([t, n]) => `${locItemName(t, UNITS[t]?.name || t, en)} ×${n}`)
    .join(', ');
  const counters = [];
  if (intel.hasAir) counters.push(en ? 'SAM / Anti-Air' : '防空导弹/防空车');
  if (intel.hasStealth) counters.push(en ? 'Radar Scan / Flamers' : '卫星扫描/喷火兵');
  if (intel.isBoss) counters.push(en ? 'EMP + Focus Fire' : 'EMP 打断 + 集火');
  if (!counters.length) counters.push(en ? 'Armor + Turret Wall' : '重坦 + 防御阵地');
  const tooltip = en
    ? `Wave ${intel.waveNo} Intel: ${rosterStr} | Counter: ${counters.join(' · ')}`
    : `第 ${intel.waveNo} 波情报：${rosterStr}｜建议反制：${counters.join(' · ')}`;
  return { chips, tooltip };
}

export function buildHoverCardData(world, e, en = false, selectedUnits = null) {
  if (!world || !e || e.dead || !visibleToPlayer(world, e)) return null;
  const def = world.defOf(e);
  if (!def) return null;
  const me = world.localSide;
  const name = en ? (EN_ITEMS[e.type] || def.name) : def.name;
  let relLabel, color;
  if (e.side === 'neutral') {
    relLabel = en ? 'NEUTRAL' : '中立设施';
    color = '#ffd866';
  } else if (world.allied(me, e.side)) {
    relLabel = e.side === me ? (en ? 'ALLY' : '己方') : (en ? 'TEAMMATE' : '友军');
    color = SIDE_COLORS[world.paint(e.side)] || '#58ecff';
  } else {
    relLabel = en ? 'HOSTILE' : '敌方目标';
    color = SIDE_COLORS[world.paint(e.side)] || '#ff6254';
  }
  const hpPct = Math.max(0, Math.min(100, Math.round(e.hp * 100 / Math.max(1, e.maxHp))));
  const hpText = `${Math.ceil(e.hp)}/${Math.ceil(e.maxHp)}`;
  const shieldPct = e.maxShield > 0 ? Math.max(0, Math.min(100, Math.round((e.shield || 0) * 100 / e.maxShield))) : null;
  const tags = [];
  if ((e.stun || 0) > 0) {
    const sec = Math.ceil(e.stun / TICK_RATE);
    tags.push({ text: en ? `⚡ EMP ${sec}s` : `⚡ EMP 瘫痪 ${sec}s`, warn: true });
  }
  if (e.kind === 'unit' && (e.ironCurtain || 0) > 0) {
    const sec = Math.ceil(e.ironCurtain / TICK_RATE);
    tags.push({ text: en ? `🛡 Iron Curtain ${sec}s (-70%)` : `🛡 铁幕减伤 ${sec}s (-70%)`, warn: true });
  }
  const showInternal = !!(hasFullVision(world) || world.allied(me, e.side));
  if (e.kind === 'building' && e.prodPaused && !e.poweredOff && showInternal) {
    tags.push({ text: en ? '⏸ On Hold' : '⏸ 生产暂挂', warn: true });
  }
  if (e.kind === 'unit' && def.armor) {
    const aMap = en ? { light: 'Light', heavy: 'Heavy', air: 'Air' } : { light: '轻甲', heavy: '重甲', air: '空中' };
    tags.push({ text: aMap[def.armor] || def.armor });
  }
  if (e.weapon && WEAPONS[e.weapon]) {
    const wep = WEAPONS[e.weapon];
    const effRng = +effectiveRange(e, wep, world).toFixed(1);
    tags.push({ text: `${en ? 'DMG' : '火力'} ${wep.dmg} · ${en ? 'RNG' : '射程'} ${effRng}` });
    if (wep.airOnly) tags.push({ text: en ? 'Anti-Air' : '专职防空' });
    else {
      const m = DAMAGE_MULT[wep.dtype];
      if (m?.heavy >= 1.25) tags.push({ text: en ? 'Vs Heavy' : '克制重甲' });
      else if (m?.light >= 1.25) tags.push({ text: en ? 'Vs Infantry' : '克制轻甲' });
    }
  }
  if ((e.level || 0) > 0) tags.push({ text: `★Lv${e.level + 1}`, warn: true });
  if (e.kind === 'unit' && (e.level || 0) >= 2 && showInternal) {
    tags.push({ text: en ? '✚ Ace Auto-Repair' : '✚ 王牌脱战自修' });
  }
  if (e.kind === 'unit' && showInternal && hasCombinedArmsSupport(world, e)) {
    const isInf = def?.armor === 'light';
    tags.push({ text: isInf ? (en ? '⚔ Combined Arms +12% DMG' : '⚔ 步坦协同 +12% 火力') : (en ? '⚔ Combined Arms -10% DMG' : '⚔ 步坦协同 -10% 承伤') });
  }
  if ((e.scrapLevel || 0) > 0) tags.push({ text: en ? `⚙ Scrap Lv${e.scrapLevel} (+${e.scrapLevel * 10}% DMG)` : `⚙ 废料改装 Lv${e.scrapLevel}（火力+${e.scrapLevel * 10}%）`, warn: true });
  if (e.kind === 'building' && (e.overcharged || 0) > 0) tags.push({ text: en ? '⚡ Overcharged (+35% DMG · +2 RNG)' : '⚡ 英雄超频（+35%火力 · +2射程 · 无视断电）', warn: true });
  if (e.kind === 'unit' && world.hostile(me, e.side)) {
    const bounty = computeAceBounty(e);
    if (bounty > 0) {
      tags.push({
        text: e.isBoss
          ? (en ? `👑 Boss Bounty +$${bounty}` : `👑 Boss 悬赏 +$${bounty}`)
          : (en ? `💰 Bounty +$${bounty}` : `💰 猎头悬赏 +$${bounty}`),
        warn: true,
      });
    }
  }
  if (e.carriedVeteran) tags.push({ text: en ? `Tour #${e.missionsServed || 2} Vet` : `跨幕王牌·第${e.missionsServed || 2}战` });
  if (e.bossPhase >= 2) tags.push({ text: en ? '☠ Phase 2' : '☠ 二阶段', warn: true });
  if (e.telegraph) tags.push({ text: en ? '⚡ Charging!' : '⚡ 蓄力可打断', warn: true });
  if ((e.shred || 0) >= 3) {
    tags.push({ text: en ? '🔥 Shred ×3 (+30% · Shatter Ready!)' : '🔥 熔甲 ×3（+30% · 可引爆破甲!）', warn: true });
  } else if ((e.shred || 0) > 0) {
    tags.push({ text: en ? `🔥 Shred +${e.shred * 10}%` : `🔥 破甲 ×${e.shred}`, warn: true });
  }
  if ((e.cripple || 0) > 0) {
    const cSec = Math.ceil(e.cripple / TICK_RATE);
    tags.push({ text: en ? `⚙ Crippled ${cSec}s` : `⚙ 断履减速 ${cSec}s`, warn: true });
  }
  if ((e.suppressed || 0) > 0) tags.push({ text: en ? '⚠ Pinned' : '⚠ 火力压制', warn: true });
  if (e.kind === 'building' && e.repairSelf && showInternal) tags.push({ text: en ? '🔧 Repairing' : '🔧 抢修中' });
  if (e.kind === 'building' && e.poweredOff && showInternal) {
    tags.push({ text: en ? '⏻ Powered Off' : '⏻ 已断电待机', warn: true });
  } else if (e.kind === 'building' && e.weapon && world.power?.[e.side]?.low && !(e.overcharged > 0) && !(e.stun > 0)) {
    tags.push({ text: en ? 'Low Power' : '低电停机', warn: true });
  }
  if (e.repeatLoop && showInternal) tags.push({ text: en ? '∞ Loop' : '∞ 循环造兵' });
  if (isHarvester(e) && showInternal) tags.push({ text: `${en ? 'Ore' : '载矿'} ${Math.round(e.load || 0)}/${ECON.loadAmount}` });
  if (isGarrisonBunker(e)) tags.push({ text: `${en ? 'Garrison' : '驻军'} ${e.garrison?.length || 0}/${BUILDINGS[e.type]?.garrisonCap || 6}` });
  if (e.kind === 'unit' && isTransportUnit(e) && showInternal) {
    const cap = UNITS[e.type].transportCap;
    const used = (e.cargo || []).reduce((s, c) => s + (c.weight || 1), 0);
    tags.push({ text: `${en ? '⚓ Cargo' : '⚓ 载员'} ${used}/${cap}` });
  }
  if (e.kind === 'unit' && UNITS[e.type]?.stealth) {
    const cloaked = !(e.cloak > 0);
    if (cloaked && (world.spectating || world.replaying || world.allied(me, e.side))) {
      tags.push({ text: e.type === 'mirage' ? (en ? 'Stealthed · 150% Ambush' : '光学伪装 · 伏击就绪') : (en ? 'Stealthed' : '光学隐形中') });
    } else if (!cloaked) {
      tags.push({ text: en ? `Exposed ${Math.ceil(e.cloak / TICK_RATE)}s` : `已现形 ${Math.ceil(e.cloak / TICK_RATE)}s`, warn: true });
    }
  }

  const NOTES = {
    fuel_depot: en ? 'Shoot to trigger 270 AoE blast, wildfire & chain detonation' : '集火点爆触发 270 范围热压巨爆与连锁殉爆',
    derrick: en ? 'Capture for +$500 bonus & +$75/5s passive income' : '占领即奖 +$500 · 持续产出 +$75/5s 军费',
    hospital: en ? 'Grants global +6 HP/s infantry regen (+18/s within 6 tiles)' : '占领后全军步兵自愈 +6 HP/s（院区 +18/s）',
    uplink: en ? '13-tile radar · -20% power cooldown · +10% army speed' : '13 格视野 · 支援冷却 -20% · 全军移速 +10%',
    bridge_hut: en ? 'Send an Engineer here to rebuild the destroyed bridge' : '派工程师抵达可瞬间重建已炸毁大桥',
    bunker_civ: en ? 'Right-click with Infantry to garrison (+2.2 RNG · -35% DMG)' : '步兵右键进驻控场（射程 +2.2 · 减伤 35%）',
    repair: en ? `Auto-repairs allied vehicles within ${ECON.repair.radius} tiles` : `自动焊修 ${ECON.repair.radius} 格内受损友方载具`,
    kirov: en ? 'Heavy Air Flagship · Deploy SAM or Anti-Air interceptors' : '重型空中旗舰 · 速调防空火力高空拦截',
    carrier: en ? 'Orbital Carrier Flagship · Deploys strike drone swarms' : '空天航母旗舰 · 持续释放自爆无人机群',
  };
  let note = NOTES[e.type] || '';
  if (!note && e.kind === 'building' && showInternal && !e.poweredOff && (e.queue?.length || 0) > 0) {
    const q0 = e.queue[0];
    const qDef = defOfItem(q0);
    const qName = locItemName(q0, qDef?.name || q0, en);
    const pct = Math.max(0, Math.min(99, Math.round(((e.progress || 0) * 100) / Math.max(1, buildTicks(qDef || { buildTime: 10 })))));
    const more = e.queue.length > 1 ? ` (+${e.queue.length - 1})` : '';
    note = e.prodPaused
      ? (en ? `⏸ On Hold: ${qName} (${pct}%)${more} · Press [Alt+P] to resume` : `⏸ 暂挂中：${qName} (${pct}%)${more} · 按 [Alt+P] 续产`)
      : (en ? `⚙ Producing: ${qName} (${pct}%)${more}` : `⚙ 正在生产：${qName} (${pct}%)${more}`);
  } else if (!note && e.kind === 'unit' && isTransportUnit(e) && showInternal && (e.cargo?.length || 0) > 0) {
    const names = e.cargo.slice(0, 3).map(c => locItemName(c.type, UNITS[c.type]?.name || c.type, en)).join(', ');
    const more = e.cargo.length > 3 ? ` +${e.cargo.length - 3}` : '';
    note = en ? `⚓ Onboard: ${names}${more} · Press [D] on shore to unload` : `⚓ 舱内载员：${names}${more} · 靠岸按 [D] 卸载`;
  } else if (!note && e.kind === 'unit' && HERO_SKILLS[e.type] && showInternal) {
    const sk = locHeroSkill(e.type, HERO_SKILLS[e.type], en);
    const cdSec = Math.ceil((e.skillCd || 0) / TICK_RATE);
    note = cdSec <= 0 && !(e.stun > 0)
      ? (en ? `⚡ [W] ${sk.name}: READY` : `⚡ [W] ${sk.name}：已就绪`)
      : (en ? `⏱ [W] ${sk.name}: CD ${cdSec}s` : `⏱ [W] ${sk.name}：冷却 ${cdSec}s`);
  } else if (!note && e.kind === 'building' && world.hostile(me, e.side)) {
    if (isRefinery(e)) note = en ? '🔑 Engineer Infiltration: Steal 25% enemy credits' : '🔑 工程师渗透：瞬间窃取敌军 25% 国库军费';
    else if (isPowerPlant(e)) note = en ? '⚡ Engineer Sabotage: Trigger 8s enemy base blackout' : '⚡ 工程师渗透：引发敌军全基地 8 秒短路断电';
    else if (isTechCenter(e) || isUnitProducer(e)) note = en ? '★ Engineer Espionage: Steal 3× Veteran Blueprints' : '★ 工程师渗透：窃取 3 份王牌老兵蓝图（新车直晋老兵）';
  }
  if (!note && e.sieged) note = en ? 'Siege Mode: +2.5 range, -20% reload' : '架设阵地：射程 +2.5 · 装填 -20%';
  else if (!note && e.kind === 'unit' && (e.kills || 0) > 0) note = en ? `Combat Kills: ${e.kills}` : `本局击毁战果：${e.kills} 敌`;

  const matchup = selectedUnits?.length ? evaluateSquadMatchup(world, selectedUnits, e, { en }) : null;
  const matchupChip = matchup && matchup.kind !== 'even' ? matchup : null;
  return { name, relLabel, color, hpPct, hpText, shieldPct, tags: tags.slice(0, 6), note, matchup: matchupChip };
}

export function collectSuperTimers(world, en = false, binds = DEFAULT_KEYBINDS) {
  if (!world || world.winner) return [];
  const me = world.localSide;
  const swK = keyLabel(binds, 'superweapon');
  const out = [];
  for (const s of world.sideIds || []) {
    if (!world.upgrades?.[s]?.owned?.has('super')) continue;
    if (world.sides?.[s]?.defeated) continue;
    const isNuke = world.sides?.[s]?.faction === 'enemy';
    const hostile = !world.spectating && world.hostile(me, s);
    const mine = !world.observing && !world.replaying && s === me;
    const cdSec = Math.max(0, Math.ceil((world.superCd?.[s] || 0) / TICK_RATE));
    const ready = cdSec === 0;
    const urgent = cdSec <= 15;
    const mm = String(Math.floor(cdSec / 60)).padStart(2, '0');
    const ss = String(cdSec % 60).padStart(2, '0');
    const wepName = isNuke ? (en ? 'Tactical Nuke' : '战术核导弹') : (en ? 'Ion Cannon' : '天基离子炮');
    const prefix = hostile ? (en ? 'Enemy ' : '敌方') : (mine ? '' : (en ? 'Allied ' : '友军'));
    const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
    const clock = ready
      ? (mine ? (isMob ? (en ? 'READY' : '就绪') : (en ? `READY [${swK}]` : `就绪 [${swK}]`)) : (en ? 'READY!' : '已就绪!'))
      : `${mm}:${ss}`;
    out.push({
      side: s, isNuke, hostile, mine, ready, urgent, cdSec,
      color: hostile ? '#ff5e4d' : (SIDE_COLORS[world.paint(s)] || '#58ecff'),
      label: `${prefix}${wepName}`, clock,
    });
  }
  out.sort((a, b) => (b.mine - a.mine) || (a.cdSec - b.cdSec));
  return out.slice(0, 4);
}

export function resolveSuperTimerTarget(world, side) {
  if (!world || !side || !world.upgrades?.[side]?.owned?.has('super')) return null;
  if (!world.observing && !world.replaying && side === world.localSide && (world.superCd?.[side] ?? 0) <= 0) {
    return { action: 'aim' };
  }
  const blds = world.buildingsOf(side);
  const anchor = blds.find(b => isTechCenter(b)) || blds.find(b => isCommandHub(b)) || blds[0];
  if (!anchor) return null;
  const isObs = hasFullVision(world);
  if (!isObs && !world.allied(world.localSide, side) && !visibleToPlayer(world, anchor)) return null;
  return { action: 'focus', x: anchor.x, y: anchor.y, id: anchor.id };
}

export function resolveHudHoverSpotlightIds(world, selection, groups, { uid = null, utype = null, groupKey = null } = {}) {
  if (!world) return [];
  const me = world.localSide;
  if (uid != null) {
    const e = world.entities.get(Number(uid));
    return (e && !e.dead && (world.observing || world.replaying || e.side === me)) ? [e.id] : [];
  }
  if (utype) {
    const out = [];
    for (const id of selection || []) {
      const e = world.entities.get(id);
      if (e && !e.dead && e.type === utype) out.push(e.id);
    }
    return out;
  }
  if (groupKey && groups?.[groupKey]?.length) {
    const out = [];
    for (const id of groups[groupKey]) {
      const e = world.entities.get(id);
      if (e && !e.dead && e.side === me) out.push(e.id);
    }
    return out;
  }
  return [];
}

export function computeTabSubgroupState(world, selection, tabPool, en = false) {
  if (!world || !selection?.size || !Array.isArray(tabPool) || tabPool.length < 2) return null;
  const me = world.localSide;
  const livePool = tabPool
    .map(id => world.entities.get(id))
    .filter(u => u && !u.dead && u.kind === 'unit' && u.side === me);
  if (livePool.length < 2 || selection.size >= livePool.length) return null;
  const poolIdSet = new Set(livePool.map(u => u.id));
  const selUnits = [...selection].map(id => world.entities.get(id)).filter(u => u && !u.dead);
  if (!selUnits.length || !selUnits.every(u => poolIdSet.has(u.id))) return null;

  const prio = type => {
    if (UNITS[type]?.uniqueHero) return 0;
    if (HERO_SKILLS[type]) return 1;
    if (UNIT_SKILLS.siege.units.includes(type)) return 2;
    if (isEngineer(type) || isTransportUnit(type) || isGarrisonClearer(type)) return 3;
    if (!UNITS[type]?.inf) return 4;
    return 5;
  };
  const counts = new Map();
  for (const u of livePool) counts.set(u.type, (counts.get(u.type) || 0) + 1);
  if (counts.size < 2) return null;

  const selTypes = new Set(selUnits.map(u => u.type));
  const activeType = selTypes.size === 1 ? [...selTypes][0] : null;
  const types = [...counts.keys()]
    .sort((a, b) => prio(a) - prio(b) || a.localeCompare(b))
    .map(type => {
      const def = UNITS[type];
      const fullName = en ? (EN_ITEMS[type] || def?.name || type) : (def?.name || type);
      const shortName = fullName.length > 10 ? fullName.split(' ')[0] : fullName;
      return { type, label: shortName, count: counts.get(type), active: type === activeType };
    });
  return { poolCount: livePool.length, activeType, types };
}

export function collectActiveBoss(world, side = world?.localSide, en = false) {
  if (!world || world.rift || world.winner || !side) return null;
  let best = null, bestScore = -1;
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !world.hostile(side, e.side)) continue;
    if (!e.isBoss && !(e.bossPhase >= 2) && !e.telegraph) continue;
    if (!hasFullVision(world) && !visibleToPlayer(world, e)) continue;
    const score = (e.telegraph ? 4000 : 0) + ((e.bossPhase || 0) >= 2 ? 2000 : 0) + (e.isBoss ? 1000 : 0) + (e.maxHp || 0);
    if (score > bestScore) { bestScore = score; best = e; }
  }
  if (!best) return null;
  const def = UNITS[best.type];
  const uName = en ? (EN_ITEMS[best.type] || def?.name || best.type) : (def?.name || best.type);
  const title = best.type === 'volkov'
    ? (en ? 'MARSHAL VOLKOV · IRON DREADNOUGHT' : '沃尔科夫元帅 · 磁暴终极战甲')
    : (en ? `HOSTILE FLAGSHIP · ${uName.toUpperCase()}` : `敌方旗舰 · ${uName}`);
  const hp = Math.max(0, Math.round(best.hp));
  const maxHp = Math.max(1, Math.round(best.maxHp));
  const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
  const maxShield = Math.round(best.maxShield || 0);
  const shield = Math.max(0, Math.round(best.shield || 0));
  const shieldPct = maxShield > 0 ? Math.max(0, Math.min(100, Math.round((shield / maxShield) * 100))) : 0;
  let telegraph = null;
  if (best.telegraph) {
    const tg = best.telegraph;
    const frac = Math.max(0, Math.min(1, 1 - (tg.ttl / Math.max(1, tg.max || 54))));
    const remSec = Math.max(0.1, tg.ttl / TICK_RATE).toFixed(1);
    telegraph = {
      label: en ? (tg.labelEn || 'BOSS STRIKE') : (tg.labelZh || '旗舰蓄力大招'),
      frac, pct: Math.round(frac * 100), remSec,
    };
  }
  const canQuickEmp = !world.observing && !world.replaying && !!telegraph && canCastPower(world, side, 'emp').ok;
  return {
    id: best.id, unitType: best.type, title, phase: (best.bossPhase || 0) >= 2 ? 2 : 1,
    hp, maxHp, hpPct, shield, maxShield, shieldPct,
    shred: best.shred || 0, stunned: (best.stun || 0) > 0, telegraph, canQuickEmp, x: best.x, y: best.y,
  };
}

export function collectAceSquad(world, side = world?.localSide, en = false) {
  if (!world || world.rift || world.winner || world.observing || world.replaying || !side) return [];
  const scored = [];
  for (const u of world.unitsOf(side)) {
    if (u.dead || !u.weapon) continue;
    const def = UNITS[u.type];
    const isHero = !!def?.uniqueHero;
    const isCarry = !!u.carriedVeteran;
    const isAce = (u.level || 0) >= 2;
    const isVet = (u.level || 0) >= 1;
    const isVetFlag = isVet && isHeroUltUnit(u) && !isHero;
    if (!isCarry && !isHero && !isAce && !isVet) continue;
    const prio = (isCarry ? 3000 : isHero ? 2500 : isAce ? 2000 : isVetFlag ? 1600 : 1200) + (u.kills || 0) * 18;
    scored.push({ u, def, isHero, isCarry, prio });
  }
  if (!scored.length) return [];
  scored.sort((a, b) => b.prio - a.prio || a.u.id - b.u.id);
  return scored.slice(0, 4).map(({ u, def, isHero, isCarry }) => {
    const p = u.customPersona || unitPersona(u, world);
    const unitLabel = en ? (EN_ITEMS[u.type] || def?.name || u.type) : (def?.name || u.type);
    const name = p ? (en ? p.en : p.zh) : unitLabel;
    const hpPct = Math.max(0, Math.min(100, Math.round((u.hp / Math.max(1, u.maxHp)) * 100)));
    const shieldPct = u.maxShield > 0 ? Math.max(0, Math.min(100, Math.round(((u.shield || 0) / u.maxShield) * 100))) : null;
    const tag = isCarry ? `★T${u.missionsServed || 2}` : isHero ? (en ? '★HERO' : '★英雄') : (u.level >= 2 ? '★★Lv3' : '★Lv2');
    const heroSkill = HERO_SKILLS[u.type];
    const stunSec = (u.stun || 0) > 0 ? Math.ceil(u.stun / TICK_RATE) : 0;
    const ironSec = (u.ironCurtain || 0) > 0 ? Math.ceil(u.ironCurtain / TICK_RATE) : 0;
    const skillReady = !!(heroSkill && !(u.skillCd > 0) && stunSec === 0);
    const skillName = heroSkill ? (locHeroSkill(u.type, heroSkill, en)?.name || heroSkill.name) : '';
    return {
      id: u.id, name, unitLabel,
      portrait: p?.portrait || (isHero ? (world.sides?.[side]?.faction === 'enemy' ? 'hero_soviet' : 'hero_ally') : 'armor'),
      tag, hpPct, shieldPct, critical: hpPct <= 45,
      shred: u.shred || 0, suppressed: (u.suppressed || 0) > 0, stunSec, ironSec,
      skillReady, skillName, kills: u.kills || 0, x: u.x, y: u.y,
    };
  });
}

const TICKER_TONES = {
  ace: '#ffd85e', miracle: '#ffd85e', crate: '#ffd85e',
  revenge: '#ff6a56', bridge: '#ff8a42', wildfire: '#ff8a42',
  capture: '#5effb8', vet: '#68ecff',
};

export function collectBattleTicker(world, en = false, windowTicks = 14 * TICK_RATE) {
  if (!world || world.winner || !world.chronicle?.length) return [];
  const minTick = (world.tickCount || 0) - windowTicks;
  const recent = [];
  for (let i = world.chronicle.length - 1; i >= 0 && recent.length < 3; i--) {
    const c = world.chronicle[i];
    if ((c.tick ?? 0) < minTick) break;
    recent.push({
      tick: c.tick, clock: c.clock, kind: c.kind,
      color: TICKER_TONES[c.kind] || '#68ecff',
      text: en ? c.en : c.zh,
      ...(Number.isFinite(c.x) && Number.isFinite(c.y) ? { x: c.x, y: c.y } : {}),
    });
  }
  return recent.reverse();
}

export function unitVetProgress(e, en = false) {
  if (!e || e.kind !== 'unit' || !e.weapon) return null;
  const lv = e.level || 0;
  const xp = Math.max(0, Math.round(e.xp || 0));
  const th = VET.thresholds || [240, 640];
  if (lv >= th.length) {
    return { level: lv, xp, next: th[th.length - 1], pct: 100, maxed: true, label: en ? '★★ Lv3 ACE · MAX' : '★★ Lv3 战区王牌 · 满级' };
  }
  const prev = lv > 0 ? th[lv - 1] : 0;
  const next = th[lv];
  const pct = Math.max(0, Math.min(100, Math.round(((xp - prev) / Math.max(1, next - prev)) * 100)));
  const rank = lv === 0 ? (en ? 'Lv1' : 'Lv1 新兵') : (en ? '★ Lv2 Vet' : '★ Lv2 老兵');
  return { level: lv, xp, next, pct, maxed: false, label: `${rank} · XP ${xp}/${next}` };
}

export function collectCasterSummary(world, en = false) {
  if (!world || !(world.spectating || world.replaying) || world.rift || world.winner) return null;
  const teams = world.teams || [];
  if (teams.length < 2) return null;
  const multiTeam = teams.length > 2;
  const entries = teams.map(tm => {
    const members = (world.sideIds || []).filter(s => world.teamOf(s) === tm);
    const lead = members[0];
    const color = SIDE_COLORS[world.paint(lead)] || '#58ecff';
    const isEnemyFac = world.sides?.[lead]?.faction === 'enemy';
    const teamNum = world.sides?.[lead]?.team ?? tm;
    const alive = members.some(s => !world.eliminated?.has(s));
    const name = members.length === 1
      ? (multiTeam
        ? (en ? `TEAM ${teamNum} · ${isEnemyFac ? 'SOV' : 'ALL'}` : `${teamNum}队 · ${isEnemyFac ? '红军' : '蓝军'}`)
        : (isEnemyFac ? (en ? 'RED SOVIET' : '红军重装') : (en ? 'BLUE ALLIED' : '蓝军科技')))
      : (en ? `TEAM ${teamNum}` : `${teamNum} 队联军`);
    let credits = 0, killsValue = 0, armyValue = 0, harvs = 0, aces = 0, landmarks = 0;
    let swOwned = false, minSwCd = Infinity;
    const qCounts = new Map();
    for (const s of members) {
      credits += world.credits?.[s] || 0;
      killsValue += world.stats?.[s]?.killsValue || 0;
      if (!world.noSuperweapons && world.upgrades?.[s]?.owned?.has('super')) {
        swOwned = true;
        minSwCd = Math.min(minSwCd, Math.max(0, world.superCd?.[s] ?? 0));
      }
      for (const u of world.unitsOf(s)) {
        if (isHarvester(u)) harvs++;
        else if (u.weapon) {
          armyValue += UNITS[u.type]?.cost || 0;
          if ((u.level || 0) >= 2) aces++;
        }
      }
      for (const b of world.buildingsOf(s)) {
        if (isOilDerrick(b) || isTechUplink(b) || isFieldHospital(b)) landmarks++;
        if (!b.queue?.length) continue;
        const item = b.queue[0];
        qCounts.set(item, (qCounts.get(item) || 0) + b.queue.length);
      }
    }
    const superStatus = swOwned ? {
      ready: minSwCd <= 0,
      sec: Math.ceil(minSwCd / TICK_RATE),
      isNuke: isEnemyFac,
      label: minSwCd <= 0
        ? (isEnemyFac ? (en ? '☢ READY' : '☢ 就绪') : (en ? '⚡ READY' : '⚡ 就绪'))
        : (isEnemyFac ? `☢ ${Math.ceil(minSwCd / TICK_RATE)}s` : `⚡ ${Math.ceil(minSwCd / TICK_RATE)}s`),
    } : null;
    const queues = [...qCounts.entries()].slice(0, 2).map(([item, n]) => {
      const def = defOfItem(item);
      const nm = en ? (EN_ITEMS[item] || def?.name || item) : (def?.name || item);
      return `${nm}×${n}`;
    });
    return { team: tm, leadSide: lead, alive, name, color, credits: Math.round(credits), harvs, aces, landmarks, superStatus, armyValue: Math.round(armyValue), killsValue: Math.round(killsValue), queues };
  });
  const aliveEntries = entries.filter(e => e.alive);
  const rankPool = multiTeam ? (aliveEntries.length >= 2 ? aliveEntries : entries) : entries;
  const scoreOf = e => e.armyValue + e.credits * 0.25 + e.killsValue * 0.5;
  const picked = entries.length === 2
    ? entries
    : rankPool.slice().sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 2);
  const [left, right] = picked;
  const rawShare = Math.round(((left.armyValue + 200) * 100) / Math.max(1, left.armyValue + right.armyValue + 400));
  const leftShare = Math.max(12, Math.min(88, rawShare));
  const modeTag = world.replaying
    ? (en ? 'REPLAY' : '录像回放')
    : multiTeam
      ? (en ? `${aliveEntries.length}/${entries.length}P FFA TOP 2` : `${aliveEntries.length}/${entries.length}方混战前二`)
      : (en ? 'LIVE SPEC' : '赛事观战');
  return {
    modeTag,
    left, right, leftShare,
  };
}

const PROD_TAB_META = {
  yard: { tab: 'buildings', order: 0, action: 'tabBuildings' },
  barracks: { tab: 'infantry', order: 1, action: 'tabInfantry' },
  factory: { tab: 'vehicles', order: 2, action: 'tabVehicles' },
  radar: { tab: 'tech', order: 3, action: 'tabTech' },
};

export function collectProductionQueues(world, en = false, binds = DEFAULT_KEYBINDS) {
  if (!world || world.observing || world.replaying || world.winner) return [];
  const me = world.localSide;
  const placing = world.sides?.[me]?.placing || null;
  const lowPower = !!world.power?.[me]?.low;
  const out = [];
  for (const b of world.buildingsOf(me)) {
    const meta = PROD_TAB_META[b.type];
    if (!meta || !b.queue?.length) continue;
    const item = b.queue[0];
    const def = defOfItem(item);
    if (!def) continue;
    const total = Math.max(1, buildTicks(def));
    const ready = isCommandHub(b) && placing === item && (b.progress || 0) >= total;
    const pct = ready ? 100 : Math.max(0, Math.min(99, Math.round(((b.progress || 0) * 100) / total)));
    const remFrac = Math.max(0, 1 - (b.progress || 0) / total);
    const bt = (!ready && !b.poweredOff && !b.prodPaused) ? computeEffectiveBuildTimeSec(world, me, item) : null;
    const etaSec = bt ? Math.max(1, Math.ceil(bt.effSec * remFrac)) : null;
    const name = en ? (EN_ITEMS[item] || def.name || item) : (def.name || item);
    const headCount = b.queue.filter(q => q === item).length;
    out.push({
      id: b.id, bType: b.type, tab: meta.tab, badge: keyLabel(binds, meta.action), order: meta.order,
      item, name, count: b.queue.length, headCount, pct, etaSec, loop: !!b.repeatLoop,
      ready, lowPower, poweredOff: !!b.poweredOff, onHold: !!b.prodPaused, paused: !!(b.poweredOff || b.prodPaused),
    });
  }
  out.sort((a, b) => (a.order - b.order) || (a.id - b.id));
  return out.slice(0, 4);
}

export function buildAimBannerData(world, game, input = null, en = false) {
  if (!world || !game || world.observing || world.replaying || world.winner) return null;
  const me = world.localSide;
  const mt = game.mouseTile;
  const countInRadius = (r, pred) => {
    if (!mt) return 0;
    const cx = mt.tx + 0.5, cy = mt.ty + 0.5;
    let n = 0;
    for (const e of world.entities.values()) {
      if (e.dead || !visibleToPlayer(world, e)) continue;
      const pad = e.kind === 'building' ? Math.max(e.w || 2, e.h || 2) * 0.45 : (UNITS[e.type]?.r || 0.4);
      if (Math.hypot(e.x - cx, e.y - cy) <= r + pad && pred(e)) n++;
    }
    return n;
  };

  if (game.superTargeting) {
    const isNuke = world.sides?.[me]?.faction === 'enemy';
    const hits = countInRadius(ECON.super.radius, e => world.hostile(me, e.side));
    return {
      mode: 'super', icon: isNuke ? '☢' : '⚡', tone: isNuke ? 'danger' : 'cyan',
      title: isNuke ? (en ? 'TACTICAL NUKE · TARGETING' : '战术核导弹 · 核打击瞄准') : (en ? 'ION CANNON · ORBITAL LOCK' : '天基离子炮 · 轨道锁定'),
      badge: hits > 0 ? (en ? `${hits} HOSTILES LOCKED` : `杀伤圈锁定 ${hits} 敌目标`) : (en ? 'LEFT-CLICK LAUNCH' : '左键发射打击'),
      hot: hits > 0, hits,
      hint: en ? 'Left-Click Strike · Right-Click / Esc Cancel' : '左键引爆打击 · 右键 / Esc 取消',
    };
  }

  if (game.powerTarget && POWERS[game.powerTarget]) {
    const pid = game.powerTarget;
    const pdef = POWERS[pid];
    const pName = en ? (EN_POWERS[pid]?.name || pdef.name) : pdef.name;
    let hits = 0;
    let badge = '';
    if (pid === 'ironcurtain') {
      hits = countInRadius(pdef.radius, e => e.kind === 'unit' && world.allied(me, e.side) && !UNITS[e.type]?.inf && !UNITS[e.type]?.fly);
      badge = hits > 0 ? (en ? `${hits} ALLIES IN SHIELD` : `覆盖 ${hits} 台友军载具`) : (en ? 'SELECT ALLIED ARMOR' : '瞄准友方装甲群');
    } else if (pid === 'emp') {
      hits = countInRadius(pdef.radius, e => world.hostile(me, e.side) && ((e.kind === 'unit' && !UNITS[e.type]?.inf) || (e.kind === 'building' && !!e.weapon)));
      badge = hits > 0 ? (en ? `${hits} EMP TARGETS` : `可瘫痪 ${hits} 敌装甲/炮塔`) : (en ? 'AIMS VEHICLES & TURRETS' : '瞄准敌方装甲与炮塔');
    } else if (pid === 'airstrike' || pid === 'barrage') {
      hits = countInRadius(pdef.radius, e => world.hostile(me, e.side));
      badge = hits > 0 ? (en ? `${hits} HOSTILES IN ZONE` : `打击区锁定 ${hits} 敌目标`) : (en ? 'LEFT-CLICK STRIKE' : '左键呼唤火力覆盖');
    } else if (pid === 'scan') {
      badge = en ? '10-TILE RECON & ANTI-STEALTH' : '10 格视野揭示 + 反隐形';
    } else if (pid === 'paradrop') {
      badge = en ? 'DROP 6 SHOCK TROOPERS' : '空降 6 名先锋突击队';
    }
    const icoMap = { scan: '📡', emp: '⚡', airstrike: '✈', paradrop: '🪂', ironcurtain: '🛡', barrage: '🚀' };
    return {
      mode: 'power', icon: icoMap[pid] || '◎',
      tone: (pid === 'barrage' || pid === 'ironcurtain' || pid === 'paradrop') ? 'warn' : 'cyan',
      title: `${pName} [${pdef.hotkey || ''}]`, badge,
      hot: hits > 0 && pid !== 'ironcurtain', hits,
      hint: en ? 'Left-Click Deploy · Right-Click / Esc Cancel' : '左键释放支援 · 右键 / Esc 取消',
    };
  }

  if (game.formationDrag?.slots?.length > 0) {
    const drag = game.formationDrag;
    const n = drag.slots.length;
    const isAttack = drag.mode === 'attackmove';
    const isArc = !!drag.arc;
    const title = isAttack && isArc
      ? (en ? 'FLANK-ARC ATTACK FORMATION' : '包抄弧阵 · 攻击移动')
      : isArc
        ? (en ? 'FLANK-ARC FORMATION' : '包抄弧阵展开')
        : isAttack
          ? (en ? 'ATTACK-MOVE LINE' : '攻击移动战线')
          : (en ? 'TACTICAL LINE FORMATION' : '战术横队展开');
    return {
      mode: 'formation', icon: isAttack ? '⚔' : isArc ? '⌒' : '➤',
      tone: isAttack ? 'danger' : isArc ? 'warn' : 'cyan',
      title, badge: en ? `${n} UNITS` : `${n} 支单位`,
      hot: isAttack || isArc, hits: n,
      hint: en ? 'Release Right-Click to Deploy · Ctrl: A-Move · Alt: Flank Arc' : '松开右键部署 · Ctrl 攻移 · Alt 包抄弧阵',
    };
  }

  if (input?.attackMove) {
    return {
      mode: 'attackmove', icon: '⚔', tone: 'danger',
      title: en ? 'ATTACK-MOVE MODE' : '攻击移动模式', badge: en ? 'ENGAGE ON SIGHT' : '遇敌自动开火',
      hot: false, hits: 0, hint: en ? 'Left-Click Destination · Right-Click / Esc Cancel' : '左键点击目标区攻推 · 右键 / Esc 取消',
    };
  }
  if (input?.patrolMode) {
    return {
      mode: 'patrol', icon: '↺', tone: 'cyan',
      title: en ? 'PATROL ROUTE MODE' : '巡逻航线模式', badge: en ? 'LOOP SWEEP' : '往返警戒巡逻',
      hot: false, hits: 0, hint: en ? 'Left-Click Patrol Endpoint · Right-Click / Esc Cancel' : '左键指定巡逻折返点 · 右键 / Esc 取消',
    };
  }
  if (input?.forceFireMode) {
    return {
      mode: 'forceFire', icon: '💣', tone: 'danger',
      title: en ? 'FORCE-FIRE BOMBARDMENT [Alt+G]' : '强制炮击地面坐标 [Alt+G]', badge: en ? 'FLUSH STEALTH · CLEAR MINES' : '盲炸扫雷 · 焚林逼隐',
      hot: true, hits: 0, hint: en ? 'Left-Click Ground to Bombard · Right-Click / Esc Cancel' : '左键点击目标坐标持续炮击 · 右键 / Esc 取消',
    };
  }
  if (input?.reverseMode) {
    return {
      mode: 'reverse', icon: '⏪', tone: 'warn',
      title: en ? 'REVERSE ARMOR MOVE' : '装甲倒车护前甲', badge: en ? 'FRONT ARMOR LOCKED' : '正甲迎敌免侧爆',
      hot: false, hits: 0, hint: en ? 'Left-Click Retreat Point · Right-Click / Esc Cancel' : '左键指定倒车撤退点 · 右键 / Esc 取消',
    };
  }

  const placing = !world.rift && world.sides?.[me]?.placing;
  if (placing && BUILDINGS[placing]) {
    const bName = en ? (EN_ITEMS[placing] || BUILDINGS[placing].name) : BUILDINGS[placing].name;
    const syn = computePlacementSynergy(world, me, placing, mt?.tx, mt?.ty);
    const valid = syn ? syn.valid : (!mt || world.canPlace(me, placing, mt.tx, mt.ty));
    const tags = [];
    if (syn?.hostileTurrets?.length) tags.push(en ? `⚠ Under Enemy Fire ×${syn.hostileTurrets.length}` : `⚠ 敌塔射程覆盖 ×${syn.hostileTurrets.length}`);
    if (syn?.prismLinks?.length) tags.push(en ? `✦ Relay ×${syn.prismLinks.length} (+${syn.prismBonusPct}%)` : `✦ 串联×${syn.prismLinks.length}(+${syn.prismBonusPct}%)`);
    if (syn?.oreLink) {
      tags.push(en ? `⛏ Ore ${syn.oreLink.d}t (${syn.oreLink.optimal ? 'Optimal' : 'Far'})` : `⛏ 矿距 ${syn.oreLink.d}格(${syn.oreLink.optimal ? '佳' : '远'})`);
    }
    if (syn?.highGround) tags.push(en ? '⛰ High Ground +15%' : '⛰ 高地+15%射程');
    if (syn?.overchargeLinks?.length) tags.push(en ? '⚡ Boost +35%' : '⚡ 超频+35%');
    if (syn?.power?.restoresPower) tags.push(en ? `⚡ Restores Power (${syn.power.newDemand}/${syn.power.newSupply})` : `⚡ 恢复供电(${syn.power.newDemand}/${syn.power.newSupply})`);
    else if (syn?.power?.willLow && syn.power.delta < 0) tags.push(en ? `⚠ Low Pwr ${syn.power.newDemand}/${syn.power.newSupply}⚡` : `⚠ 缺电 ${syn.power.newDemand}/${syn.power.newSupply}⚡`);
    else if (syn?.power?.delta > 0) tags.push(en ? `⚡ +${syn.power.delta} (${syn.power.newDemand}/${syn.power.newSupply})` : `⚡ +${syn.power.delta}(${syn.power.newDemand}/${syn.power.newSupply})`);
    const powerWarn = !!(valid && syn?.power?.willLow && syn.power.delta < 0);
    const threatWarn = !!(valid && syn?.hostileTurrets?.length);
    const badge = !valid
      ? (en ? 'SITE BLOCKED' : '区域受阻不可建')
      : (tags.length ? tags.slice(0, 2).join(' · ') : (en ? 'VALID SITE' : '可落基 · 左键建造'));
    return {
      mode: 'place', icon: threatWarn ? '⚠️' : '🏗',
      tone: !valid ? 'danger' : ((threatWarn || powerWarn) ? 'warn' : 'ok'),
      title: en ? `DEPLOY · ${bName}` : `选址部署 · ${bName}`, badge,
      hot: !valid || threatWarn || powerWarn, hits: syn?.prismLinks?.length || 0,
      hint: en ? 'Left-Click Green Grid · [L] Quick-Place · Right-Click Cancel' : '左键点击绿色网格落基 · [L] 基地快建 · 右键取消',
    };
  }
  return null;
}

export function describeMode(mode, difficulty, graceMul) {
  if (mode.rift) return mode.desc;
  const settings = DIFFS[difficulty] ?? DIFFS.normal;
  const seconds = Math.ceil(firstWaveTicks(settings, mode, graceMul) / TICK_RATE);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const timing = seconds ? `保护至 ${time}，集齐后出发` : '集齐即出发';
  return `${mode.desc} · 敌军首波 ${settings.waveBase} 个单位，${timing}`;
}

export function collectTheaterEventPill(world, en = isEn()) {
  if (!world || world.winner) return null;
  if ((world.blizzardTicks || 0) > 0) {
    const secs = Math.max(1, Math.ceil(world.blizzardTicks / TICK_RATE));
    return {
      kind: 'blizzard', icon: '❄',
      title: en ? 'ARCTIC BLIZZARD' : '极地暴风雪', clock: `${secs}s`,
      effect: en ? '-2 Vision · Stealth Window' : '全军视野 -2 格 · 潜行奇袭窗口',
    };
  }
  if ((world.ionStormTicks || 0) > 0) {
    const secs = Math.max(1, Math.ceil(world.ionStormTicks / TICK_RATE));
    return {
      kind: 'ion', icon: '⚡',
      title: en ? 'CANYON ION STORM' : '峡谷离子风暴', clock: `${secs}s`,
      effect: en ? 'Energy +15% DMG · Air -20% Spd' : '能量火力 +15% · 空中航速 -20%',
    };
  }
  if (world.activeObjective) {
    const ob = world.activeObjective;
    const secs = Math.max(1, Math.ceil((ob.ttl || 0) / TICK_RATE));
    const pct = Math.round((ob.progress / Math.max(1, ob.goal)) * 100);
    const rwName = en ? ob.rewardEn : ob.rewardZh;
    const status = ob.contested
      ? (en ? '⚔ CONTESTED!' : '⚔ 激战争夺中!')
      : pct > 0
        ? `${pct}% · ${rwName}`
        : rwName;
    return {
      kind: 'objective', icon: '✦',
      title: en ? 'DROP ZONE' : '战略空投热点', clock: `${secs}s`,
      effect: status,
      x: ob.x, y: ob.y,
    };
  }
  if (!world.activeObjective && Number.isFinite(world.nextObjectiveAt)) {
    const rem = world.nextObjectiveAt - world.tickCount;
    if (rem > 0 && rem <= 10 * TICK_RATE) {
      const secs = Math.max(1, Math.ceil(rem / TICK_RATE));
      return {
        kind: 'objective', icon: '📡',
        title: en ? 'DROP ZONE INBOUND' : '战略空投即将落地', clock: `${secs}s`,
        effect: en ? 'Move strike forces toward midfield!' : '中场空投倒计时 · 部队速向中线集结!',
        x: world.w * 0.5, y: world.h * 0.5,
      };
    }
  }
  return null;
}

export function buildBuildingQueueChips(world, b, en = false, maxChips = 6) {
  if (!world || !b || b.dead || b.kind !== 'building' || !b.queue?.length) return [];
  return b.queue.slice(0, maxChips).map((item, idx) => {
    const def = defOfItem(item);
    const label = locItemName(item, def?.name || item, en);
    let pct = 0;
    if (idx === 0 && def) {
      const total = Math.max(1, buildTicks(def));
      const ready = isCommandHub(b) && world.sides?.[b.side]?.placing === item && (b.progress || 0) >= total;
      pct = ready ? 100 : Math.max(0, Math.min(99, Math.round(((b.progress || 0) * 100) / total)));
    }
    return { item, label, pct, active: idx === 0, index: idx };
  });
}

export function computeControlGroupSummary(world, groups, selection, localSide = world?.localSide) {
  if (!world || !groups) return [];
  const sel = selection instanceof Set ? selection : new Set(selection || []);
  const out = [];
  for (let i = 1; i <= 9; i++) {
    const k = String(i);
    const raw = groups[k];
    if (!raw?.length) continue;
    const alive = raw.map(id => world.entities.get(id)).filter(e => e && !e.dead && e.side === localSide);
    if (!alive.length) continue;
    const hpPct = Math.round(alive.reduce((s, e) => s + e.hp, 0) * 100 / Math.max(1, alive.reduce((s, e) => s + e.maxHp, 0)));
    const selMatch = alive.length === sel.size && alive.every(e => sel.has(e.id));
    const underFire = alive.some(e => (e.flash || 0) > 0 || ((world.tickCount ?? 0) - (e.lastHitTick ?? -9999)) <= 90);
    const allBlds = alive.every(e => e.kind === 'building');
    const prods = allBlds ? alive.filter(b => BUILDINGS[b.type]?.produces) : [];
    let prodState = null;
    if (prods.length) {
      const online = prods.filter(b => !b.poweredOff);
      if (!online.length) prodState = 'offline';
      else if (online.some(b => (!b.prodPaused && (b.queue?.length || 0) > 0) || (isCommandHub(b) && world.sides?.[localSide]?.placing))) prodState = 'busy';
      else if (online.some(b => b.prodPaused && (b.queue?.length || 0) > 0)) prodState = 'hold';
      else prodState = 'idle';
    }
    const armedUnits = alive.filter(e => e.kind === 'unit' && e.weapon);
    const aaCount = alive.filter(e => e.weapon && WEAPONS[e.weapon]?.canAir).length;
    const holdFireCnt = armedUnits.filter(e => e.holdFire).length;
    const scrapCnt = alive.filter(e => e.kind === 'unit' && (e.scrapLevel || 0) > 0).length;
    const allHoldFire = armedUnits.length > 0 && holdFireCnt === armedUnits.length;
    const lead = alive.find(e => isHeroUltUnit(e) || e.type === 'prism') || alive[0];
    const icon = lead.kind === 'building'
      ? (isCommandHub(lead) ? '🏛' : isTechCenter(lead) ? '📡' : BUILDINGS[lead.type]?.produces ? '🏭' : '🗼')
      : lead.type === 'titan' ? '🤖' : UNITS[lead.type]?.fly ? '✈'
      : UNITS[lead.type]?.inf ? '⚔' : '🛡';
    out.push({
      k, ids: alive.map(e => e.id), count: alive.length, hpPct, selMatch, underFire, prodState,
      aaCount, holdFireCnt, scrapCnt, allHoldFire, icon,
      leadName: locItemName(lead.type, world.defOf(lead)?.name || lead.type),
    });
  }
  return out;
}

export function collectWoundedUnitIds(world, selection, hpThreshold = 0.5) {
  if (!world || !selection) return [];
  const me = world.localSide;
  const ids = [];
  for (const id of selection) {
    const u = world.entities.get(id);
    if (!u || u.dead || u.kind !== 'unit' || u.side !== me) continue;
    if (u.hp <= u.maxHp * hpThreshold) ids.push(u.id);
  }
  return ids;
}

export function collectMultiBuildingActions(world, sel, en = false) {
  if (!world || !sel || sel.length < 2) return null;
  const me = world.localSide;
  if (!sel.every(e => e && !e.dead && e.kind === 'building' && e.side === me)) return null;
  const holdTargets = sel.filter(b => !b.poweredOff && BUILDINGS[b.type]?.produces && ((b.queue?.length || 0) > 0 || b.prodPaused));
  const loopTargets = sel.filter(b => isUnitProducer(b));
  const powerTargets = sel.filter(b => !isCommandHub(b) && (BUILDINGS[b.type]?.power || 0) < 0);
  const repairTargets = sel.filter(b => b.hp < b.maxHp - 0.5);
  const actions = [];
  if (holdTargets.length) {
    const anyHeld = holdTargets.some(b => b.prodPaused);
    const ids = (anyHeld ? holdTargets.filter(b => b.prodPaused) : holdTargets).map(b => b.id);
    actions.push({
      kind: 'hold', active: anyHeld, ids,
      label: anyHeld ? (en ? `▶ Resume (${ids.length})` : `▶ 恢复 (${ids.length})`) : (en ? `⏸ Hold (${ids.length})` : `⏸ 暂挂 (${ids.length})`),
      tip: en ? 'Toggle ON HOLD on selected producers [Alt+P]' : '批量暂挂/恢复所选产线进度 [Alt+P]',
    });
  }
  if (loopTargets.length) {
    const allLoop = loopTargets.every(b => b.repeatLoop);
    const ids = (allLoop ? loopTargets : loopTargets.filter(b => !b.repeatLoop)).map(b => b.id);
    actions.push({
      kind: 'loop', active: allLoop, ids,
      label: allLoop ? (en ? '🔁 Loop ON' : '🔁 循环 · 开') : (en ? `🔁 Loop (${ids.length})` : `🔁 循环 (${ids.length})`),
      tip: en ? 'Toggle auto-repeat loop on selected factories/barracks [D]' : '批量开关所选兵营/工厂循环造兵 [D]',
    });
  }
  if (powerTargets.length) {
    const anyOff = powerTargets.some(b => b.poweredOff);
    const targets = anyOff ? powerTargets.filter(b => b.poweredOff) : powerTargets;
    const drain = targets.reduce((s, b) => s + Math.abs(BUILDINGS[b.type]?.power || 0), 0);
    actions.push({
      kind: 'power', active: anyOff, ids: targets.map(b => b.id),
      label: anyOff ? (en ? `⏻ Restore (+${drain}⚡)` : `⏻ 复电 (+${drain}⚡)`) : (en ? `⏻ Power Off (-${drain}⚡)` : `⏻ 断电 (-${drain}⚡)`),
      tip: en ? 'Bulk toggle power on selected structures [U]' : '批量切换所选建筑供电以节能保塔 [U]',
    });
  }
  if (repairTargets.length) {
    const allRep = repairTargets.every(b => b.repairSelf);
    const targets = allRep ? repairTargets : repairTargets.filter(b => !b.repairSelf);
    actions.push({
      kind: 'repair', active: allRep, ids: targets.map(b => b.id),
      label: allRep ? (en ? `🔧 Fixing ×${repairTargets.length}` : `🔧 维修中 ×${repairTargets.length}`) : (en ? `🔧 Repair ×${targets.length}` : `🔧 维修 ×${targets.length}`),
      tip: en ? 'Toggle self-repair on damaged selected structures [R]' : '批量开启/暂停受损建筑挂机维修 [R]',
    });
  }
  return { count: sel.length, header: en ? `Structures ${sel.length}` : `建筑群 ${sel.length}`, actions };
}

export function collectSelectionStatusBadges(world, e, en = false) {
  if (!world || !e || e.dead) return [];
  const out = [];
  if ((e.stun || 0) > 0) {
    const s = Math.ceil(e.stun / TICK_RATE);
    out.push({ color: '#68c8ff', text: en ? `⚡ EMP ${s}s` : `⚡ EMP 瘫痪 ${s}s` });
  }
  if ((e.ironCurtain || 0) > 0) {
    const s = Math.ceil(e.ironCurtain / TICK_RATE);
    out.push({ color: '#ff667e', text: en ? `🛡 Iron Curtain ${s}s (-70%)` : `🛡 铁幕 ${s}s (-70%)` });
  }
  if ((e.juggernaut || 0) > 0) {
    const s = Math.ceil(e.juggernaut / TICK_RATE);
    out.push({ color: '#ff6a42', text: en ? `🔥 Fusion Rush ${s}s` : `🔥 聚变冲锋 ${s}s` });
  }
  if ((e.overclock || 0) > 0) {
    const s = Math.ceil(e.overclock / TICK_RATE);
    out.push({ color: '#ffd866', text: en ? `⚡ Overclock ${s}s` : `⚡ 超频 ${s}s` });
  }
  if (e.kind === 'unit' && (hasFullVision(world) || world.allied(world.localSide, e.side))) {
    if ((e.level || 0) >= 2 && !(e.stun > 0)) {
      out.push({ color: '#ffd866', text: en ? `★ Ace Aura (${ACE_AURA_RULES.radius}t)` : `★ 王牌指挥光环 (${ACE_AURA_RULES.radius}格)` });
    } else if (isInspiredByAce(world, e)) {
      out.push({ color: '#ffe074', text: en ? '★ Ace Inspired (+10% DMG/+8% SPD)' : '★ 王牌鼓舞 (+10%火力/+8%移速)' });
    }
    if ((e.level || 0) >= 2) {
      out.push({ color: '#78f5ad', text: en ? '✚ Ace Auto-Repair' : '✚ 王牌脱战自修' });
    }
    if (hasCombinedArmsSupport(world, e)) {
      const isInf = UNITS[e.type]?.armor === 'light';
      out.push({
        color: '#63f2c8',
        text: isInf
          ? (en ? '⚔ Combined Arms (+12% DMG)' : '⚔ 步坦协同 (+12%火力)')
          : (en ? '⚔ Combined Arms (-10% DMG)' : '⚔ 步坦协同 (-10%承伤)'),
      });
    }
  }
  if (e.kind === 'building' && e.poweredOff) out.push({ color: '#ffbe4d', text: en ? '⏻ Powered Off' : '⏻ 已断电' });
  else if (e.kind === 'building' && e.prodPaused) out.push({ color: '#ffd166', text: en ? '⏸ On Hold' : '⏸ 生产暂挂' });
  if (entityOnHighGround(world, e)) out.push({ color: '#7ef7b2', text: en ? '⛰ High Ground (+15% RNG / +12% DMG)' : '⛰ 高地优势 (+15%射程 / +12%伤)' });
  if (unitInCraterCover(world, e)) out.push({ color: '#5effb8', text: en ? '🕳 Crater Cover (-25% DMG / -35% Pin)' : '🕳 弹坑掩体 (-25%伤 / -35%压制)' });
  if (e.sieged) out.push({ color: '#ffbe4d', text: en ? '⚙ Sieged' : '⚙ 已架设' });
  if ((e.overcharged || 0) > 0) out.push({ color: '#6df2ff', text: en ? '⚡ Turret Boost +35%' : '⚡ 高压超频 +35%' });
  if ((e.scrapLevel || 0) > 0) out.push({ color: '#ffcb52', text: en ? `⚙ Scrap Lv${e.scrapLevel}` : `⚙ 废料改装 Lv${e.scrapLevel}` });
  if ((e.shred || 0) > 0) out.push({ color: '#ff7b4a', text: en ? `🔥 Shred ×${e.shred}` : `🔥 破甲 ×${e.shred}` });
  if ((e.suppressed || 0) > 0) out.push({ color: '#ffd166', text: en ? '▼ Suppressed' : '▼ 火力压制' });
  return out;
}

export function computeBuildGridCardMeta(world, side = world?.localSide) {
  const counts = new Map();
  const progress = new Map();
  const lowestQueuedPower = new Map();
  const itemStates = new Map();
  if (!world || !side) return { sparePower: 0, counts, progress, lowestQueuedPower, holdState: new Map() };
  const buildings = world.buildingsOf(side);
  let sparePower = buildings.reduce((total, b) => (b.poweredOff ? total : total + (BUILDINGS[b.type]?.power || 0)), 0);
  for (const building of buildings) {
    for (const item of building.queue || []) {
      counts.set(item, (counts.get(item) ?? 0) + 1);
      const st = itemStates.get(item) || { active: false, hold: false, offline: false };
      if (building.poweredOff) st.offline = true;
      else if (building.prodPaused) st.hold = true;
      else st.active = true;
      itemStates.set(item, st);
      if (BUILDINGS[item] && !building.poweredOff) {
        sparePower += BUILDINGS[item].power;
        lowestQueuedPower.set(item, Math.min(lowestQueuedPower.get(item) ?? Infinity, sparePower));
      }
    }
    const current = building.queue?.[0];
    if (current) {
      const pct = Math.min(100, building.progress * 100 / buildTicks(defOfItem(current)));
      if (!progress.has(current) || (!building.poweredOff && !building.prodPaused)) {
        progress.set(current, pct);
      }
    }
  }
  const holdState = new Map();
  for (const [item, st] of itemStates) {
    holdState.set(item, st.active ? 'active' : st.hold ? 'hold' : 'offline');
  }
  return { sparePower, counts, progress, lowestQueuedPower, holdState };
}

export function buildPassengerChips(world, e, en = false) {
  if (!world || !e || e.dead) return [];
  if (!hasFullVision(world) && !world.allied(world.localSide, e.side)) return [];
  const list = e.kind === 'building' ? e.garrison : e.cargo;
  if (!list?.length) return [];
  return list.map((snap, index) => {
    const def = UNITS[snap.type];
    const label = locItemName(snap.type, def?.name || snap.type, en);
    const hpPct = Math.max(1, Math.min(100, Math.round((snap.hp * 100) / Math.max(1, snap.maxHp || def?.hp || 1))));
    return { index, type: snap.type, label, hpPct, level: snap.level || 0, kills: snap.kills || 0, weight: snap.weight || 1 };
  });
}

export function formatDockMultiStatus(world, sel, en = false) {
  if (!world || !sel || sel.length < 2) return { title: '', meta: '', hpPct: 100 };
  const hpSum = sel.reduce((s, e) => s + e.hp, 0);
  const maxSum = sel.reduce((s, e) => s + e.maxHp, 0) || 1;
  const hpPct = Math.max(0, Math.min(100, Math.round(hpSum * 100 / maxSum)));
  const allBlds = sel.every(e => e.kind === 'building');
  if (allBlds) {
    const prods = sel.filter(b => BUILDINGS[b.type]?.produces).length;
    const turrets = sel.filter(b => b.weapon).length;
    const held = sel.filter(b => b.prodPaused && !b.poweredOff).length;
    const off = sel.filter(b => b.poweredOff).length;
    const parts = [];
    if (held > 0) parts.push(en ? `⏸ Hold ${held}` : `⏸ 暂挂 ${held}`);
    if (off > 0) parts.push(en ? `⏻ Off ${off}` : `⏻ 断电 ${off}`);
    if (prods > 0) parts.push(en ? `Prod ${prods}` : `产线 ${prods}`);
    else if (turrets > 0) parts.push(en ? `Turrets ${turrets}` : `炮塔 ${turrets}`);
    parts.push(en ? `HP ${hpPct}%` : `耐久 ${hpPct}%`);
    return { title: en ? `STRUCTURES ×${sel.length}` : `建筑集群 ×${sel.length}`, meta: parts.join(' · '), hpPct };
  }
  const units = sel.filter(e => e.kind === 'unit');
  const combat = units.filter(u => u.weapon).length;
  const aaCount = sel.filter(e => !e.dead && e.weapon && WEAPONS[e.weapon]?.canAir).length;
  const wounded = units.filter(u => u.hp <= u.maxHp * 0.5).length;
  const aaSuffix = combat > 0
    ? (aaCount > 0 ? (en ? ` · AA ${aaCount}` : ` · 防空 ${aaCount}`) : (combat >= 3 ? (en ? ' · No AA' : ' · 无防空') : ''))
    : '';
  const meta = wounded > 0
    ? (en ? `Combat ${combat}${aaSuffix} · Hurt ${wounded} · ${hpPct}%` : `作战 ${combat}${aaSuffix} · 残血 ${wounded} · ${hpPct}%`)
    : (en ? `Combat ${combat}${aaSuffix} · Avg HP ${hpPct}%` : `作战单位 ${combat}${aaSuffix} · 整体耐久 ${hpPct}%`);
  return { title: en ? `SQUAD ×${sel.length}` : `战术编队 ×${sel.length}`, meta, hpPct, aaCount, wounded };
}

export function formatDockSingleStatus(world, e, en = false) {
  if (!world || !e || e.dead) return { title: '', meta: '' };
  const def = world.defOf(e);
  if (!def) return { title: '', meta: '' };
  const eName = locItemName(e.type, def.name, en);
  const hgTag = entityOnHighGround(world, e) ? (en ? ' [⛰ HIGH]' : ' [⛰高地]') : '';
  const loopTag = e.kind === 'building' && e.repeatLoop ? (en ? ' [🔁 LOOP]' : ' [🔁循环]') : '';
  const pwrOffTag = e.kind === 'building' && e.poweredOff ? (en ? ' [⏻ OFF]' : ' [⏻断电]') : '';
  const holdTag = e.kind === 'building' && e.prodPaused && !e.poweredOff ? (en ? ' [⏸ HOLD]' : ' [⏸暂挂]') : '';
  const csTag = e.kind === 'unit' ? ` · ${unitCallsign(e, en)}` : '';
  const title = `${eName}${csTag}${(e.level || 0) > 0 ? ` ★Lv${e.level + 1}` : ''}${e.sieged ? (en ? ' [SIEGE]' : ' [架设]') : ''}${loopTag}${pwrOffTag}${holdTag}${hgTag}`;
  const stunSec = (e.stun || 0) > 0 ? Math.ceil(e.stun / TICK_RATE) : 0;
  const ironSec = e.kind === 'unit' && (e.ironCurtain || 0) > 0 ? Math.ceil(e.ironCurtain / TICK_RATE) : 0;
  const urgent = [
    stunSec > 0 ? `⚡ ${en ? `EMP ${stunSec}s` : `EMP瘫痪 ${stunSec}s`}` : '',
    ironSec > 0 ? `🛡 ${en ? `IRON ${ironSec}s` : `铁幕 ${ironSec}s`}` : '',
  ].filter(Boolean).join(' · ');
  const baseMeta = `HP ${Math.ceil(e.hp)}/${Math.ceil(e.maxHp)}`
    + (e.maxShield > 0 ? ` · ${en ? 'SHD' : '护盾'} ${Math.ceil(e.shield || 0)}` : '')
    + (e.kind === 'unit' && e.weapon ? ` · ${en ? 'DMG' : '火力'} ${WEAPONS[e.weapon]?.dmg ?? 0}` : isHarvester(e) ? ` · ${en ? 'ORE' : '载矿'} ${Math.round(e.load || 0)}` : '')
    + (e.kind === 'unit' && (e.kills || 0) > 0 ? ` · ${en ? 'KILLS' : '战果'} ${e.kills}` : '')
    + (e.kind === 'building' && e.rally ? ` · ${e.rally.attackMove ? (en ? '⚔ Assault Rally' : '⚔ 攻击集结') : (en ? '⚑ Rally' : '⚑ 集结点')}` : '')
    + (e.kind === 'building' && e.weapon && world.power?.[e.side]?.low && stunSec === 0 ? ` · ⚡ ${en ? 'LOW POWER' : '低电停机'}` : '');
  const meta = urgent ? `${urgent} · ${baseMeta}` : baseMeta;
  return { title, meta };
}
