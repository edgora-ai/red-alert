// L2/L4 Pure HUD Tooltip HTML Builders & Tech Icons (zero DOM dependencies)
// Extracted from monolithic `src/render/ui.js`.

import {
  UNITS, BUILDINGS, UPGRADES, WEAPONS, ECON, UNIT_SKILLS, HERO_SKILLS, TICK_RATE, buildTicks,
} from '../config.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { hasTechUplink } from '../sim/terrainOps.js';
import { isEn, locArmor, locHeroSkill, locItemName, locPower, locUpgradeDesc } from '../i18n.js';
import { EN_ITEMS } from '../i18nCatalog.js';
import { isHarvester, isRefinery, isOilDerrick } from '../data/entityTraits.js';
import { computeEntityCombatStats } from './hudSelectors.js';

export function defOfItem(item) { return UNITS[item] || BUILDINGS[item] || UPGRADES[item]; }

export const TABS = { buildings: 'yard', infantry: 'barracks', vehicles: 'factory', tech: 'radar' };
export function playerProducts(producer, faction = 'player') {
  return BUILDINGS[producer].produces.filter(item => !defOfItem(item).side || defOfItem(item).side === faction);
}
export const ARMOR_NAMES = { light: '轻甲', heavy: '重甲', air: '空中' };

function techSvg(inner, accent = '#5ae8ff', accent2 = '#ffbe4d') {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56'>` +
    `<defs><radialGradient id='g' cx='50%' cy='46%' r='54%'><stop offset='0%' stop-color='${accent}' stop-opacity='0.28'/><stop offset='100%' stop-color='#08131f' stop-opacity='0'/></radialGradient></defs>` +
    `<rect width='64' height='56' fill='url(#g)'/>` +
    `<path d='M6 10V4h8M58 10V4h-8M6 46v6h8M58 46v6h-8' fill='none' stroke='${accent}' stroke-opacity='0.4' stroke-width='1.5'/>` +
    inner.replaceAll('$A', accent).replaceAll('$B', accent2) +
    `</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

export const TECH_ICONS = {
  ap: techSvg(`<circle cx='32' cy='28' r='16' fill='none' stroke='$A' stroke-width='2' stroke-dasharray='5 3'/><path d='M32 7v8M32 41v8M11 28h8M45 28h8' stroke='$A' stroke-width='2'/><path d='M25 38 35 16l5 2-10 22z' fill='$B' stroke='#fff' stroke-width='1'/><path d='M35 16l4-6 1 8z' fill='#fff'/>`, '#ff9c42', '#ffd46b'),
  composite: techSvg(`<path d='M32 6 50 14v14c0 12-7.5 18-18 22-10.5-4-18-10-18-22V14z' fill='$A' fill-opacity='0.18' stroke='$A' stroke-width='2.4'/><path d='M32 13 44 19v9c0 8-5 12-12 15-7-3-12-7-12-15v-9z' fill='none' stroke='$B' stroke-width='1.8'/><path d='M24 27h16M32 19v16' stroke='#fff' stroke-width='2'/>`, '#5ae8ff', '#a8f2ff'),
  engine: techSvg(`<path d='M10 28h12M14 20h10M14 36h10' stroke='$B' stroke-width='2.4' stroke-linecap='round'/><path d='M24 14 38 28 24 42h8l14-14-14-14z' fill='$A'/><path d='M37 14 51 28 37 42h7l14-14-14-14z' fill='$B' fill-opacity='0.9'/>`, '#4dd4ff', '#ffc94d'),
  mining: techSvg(`<polygon points='32,8 46,18 42,38 22,38 18,18' fill='$B' fill-opacity='0.24' stroke='$B' stroke-width='2.2'/><polygon points='32,14 40,22 36,34 28,34 24,22' fill='$B'/><path d='M16 44h32M22 49h20' stroke='$A' stroke-width='2.4' stroke-linecap='round'/>`, '#63e696', '#ffcf54'),
  bunker: techSvg(`<path d='M12 42V22l8-10h24l8 10v20z' fill='$A' fill-opacity='0.22' stroke='$A' stroke-width='2.2'/><rect x='24' y='24' width='16' height='7' fill='$B'/><path d='M10 44h44' stroke='#fff' stroke-width='2.6'/><path d='M22 12v10M42 12v10' stroke='$A' stroke-width='1.8'/>`, '#7fb8e8', '#ffc94d'),
  super: techSvg(`<path d='M32 4v32' stroke='#fff' stroke-width='3.5'/><path d='M32 4v32' stroke='$A' stroke-width='9' stroke-opacity='0.32'/><ellipse cx='32' cy='41' rx='18' ry='6' fill='$B' fill-opacity='0.28' stroke='$B' stroke-width='2'/><ellipse cx='32' cy='41' rx='9' ry='3' fill='none' stroke='#fff' stroke-width='1.6'/><path d='M18 11 26 17M46 11 38 17' stroke='$A' stroke-width='2'/>`, '#67f0ff', '#ff8c42'),
  lens: techSvg(`<polygon points='32,9 48,43 16,43' fill='$A' fill-opacity='0.22' stroke='$A' stroke-width='2.4'/><path d='M6 30h21' stroke='#fff' stroke-width='2.5'/><path d='M36 27 58 17M38 31 58 31M36 35 58 45' stroke='$B' stroke-width='2.2' stroke-linecap='round'/><circle cx='32' cy='30' r='3.5' fill='#fff'/>`, '#59eeff', '#ffd666'),
  overload: techSvg(`<path d='M36 6 19 30h12l-5 20 19-26H33z' fill='$B' stroke='#fff' stroke-width='1.5' stroke-linejoin='round'/><circle cx='32' cy='28' r='20' fill='none' stroke='$A' stroke-width='1.5' stroke-dasharray='4 4'/>`, '#ff6259', '#7ef4ff'),
};

export function buildPowerTooltipHtml(world, en = false) {
  if (!world) return '';
  const me = world.localSide;
  const p = world.power?.[me] || { supply: 0, demand: 0, low: false };
  const net = p.supply - p.demand;
  const loadPct = p.supply > 0 ? Math.min(100, Math.round((p.demand * 100) / p.supply)) : (p.demand > 0 ? 100 : 0);
  const supplyMap = new Map();
  const drainMap = new Map();
  let armedCount = 0;
  let offlineCount = 0;
  let offlineSaved = 0;
  for (const b of world.buildingsOf(me)) {
    const def = BUILDINGS[b.type];
    if (!def) continue;
    if (b.poweredOff) {
      offlineCount++;
      if ((def.power || 0) < 0) offlineSaved += -def.power;
      continue;
    }
    if (b.weapon) armedCount++;
    if (!def.power) continue;
    const nm = en ? (EN_ITEMS[b.type] || def.name) : def.name;
    const map = def.power > 0 ? supplyMap : drainMap;
    const rec = map.get(b.type) || { name: nm, n: 0, total: 0 };
    rec.n++;
    rec.total += def.power;
    map.set(b.type, rec);
  }
  const fmtList = (map) => [...map.values()]
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total))
    .slice(0, 3)
    .map(r => `${r.name}×${r.n} (${r.total > 0 ? `+${r.total}` : r.total}⚡)`)
    .join(' · ');
  const supLine = fmtList(supplyMap);
  const drnLine = fmtList(drainMap);
  const sabSec = (world.powerSabotage?.[me] || 0) > 0 ? Math.ceil(world.powerSabotage[me] / TICK_RATE) : 0;
  const netCol = p.low ? '#ff6a58' : '#6ef4a8';
  const statusNote = sabSec > 0
    ? (en
      ? `⚠ POWER SABOTAGED (${sabSec}s remaining): ${armedCount} defense turrets OFFLINE · Production & build speed halved (-50%).`
      : `⚠ 电网遭渗透瘫痪（剩余 ${sabSec}s）：${armedCount} 座防御炮塔停机 · 建造与造兵速度减半（50%）！`)
    : p.low
      ? (en
        ? `⚠ LOW POWER: ${armedCount} defense turrets OFFLINE · Production & build speed halved (-50%). Build a Power Plant!`
        : `⚠ 电力不足：${armedCount} 座防御炮塔停机 · 建造与造兵速度减半（50%）！请立即补建电厂`)
      : (en
        ? '✓ Power grid optimal · All turrets online & factories at 100% speed'
        : '✓ 电网充裕 · 全线防御炮塔在线、产线保持 100% 满速运转');
  const offLine = offlineCount > 0
    ? `<div class="tt-note" style="color:#ffbe4d">${en ? `⏻ Powered Off: ${offlineCount} building${offlineCount > 1 ? 's' : ''} (saved +${offlineSaved}⚡) · press [U] to toggle` : `⏻ 已断电待机：${offlineCount} 座建筑（节能 +${offlineSaved}⚡）· 按 [U] 切换供电`}</div>`
    : '';
  return `<div class="tt-head"><span class="tt-name">${en ? '⚡ BASE POWER GRID' : '⚡ 基地电网遥测'}</span><span class="tt-cost" style="color:${netCol}">${net >= 0 ? `+${net}` : net}⚡</span></div>`
    + `<div class="tt-tags"><span>${en ? 'Supply' : '发电'} +${p.supply}⚡</span><span>${en ? 'Load' : '负荷'} -${p.demand}⚡</span><span>${en ? 'Prod' : '产速'} ${p.low ? '50%' : '100%'}</span></div>`
    + `<div class="tt-bars"><div class="tt-bar"><span>${en ? 'LOAD' : '负载'}</span><i><b class="${p.low ? 'dmg' : 'hp'}" style="width:${Math.max(4, loadPct)}%"></b></i><em>${p.demand}/${p.supply}</em></div></div>`
    + (supLine ? `<div class="tt-note">${en ? 'Generators: ' : '发电设施：'}${supLine}</div>` : '')
    + (drnLine ? `<div class="tt-note">${en ? 'Top Drains: ' : '主要耗电：'}${drnLine}</div>` : '')
    + offLine
    + `<div class="tt-sub" style="color:${netCol}">${statusNote}</div>`;
}

export function buildEconomyTooltipHtml(world, en = false) {
  if (!world) return '';
  const me = world.localSide;
  const creds = Math.floor(world.credits?.[me] || 0);
  const mined = Math.floor(world.stats?.[me]?.mined || 0);
  const harvs = world.unitsOf(me).filter(u => isHarvester(u) && !u.dead);
  const idleHarvs = harvs.filter(u => (!u.order || u.order.type === 'idle') && (!u.harvest || u.harvest.state === 'idle')).length;
  const blds = world.buildingsOf(me);
  const refs = blds.filter(b => isRefinery(b)).length;
  const derricks = blds.filter(b => isOilDerrick(b)).length;
  const activeQueues = blds.filter(b => b.queue?.length > 0 && !b.poweredOff && !b.prodPaused).length;
  const pausedQueues = blds.filter(b => b.queue?.length > 0 && (b.poweredOff || b.prodPaused)).length;
  const warnHarv = !world.rift && harvs.length === 0
    ? (en ? '⚠ No active Harvesters! Build one at War Factory ($900).' : '⚠ 采矿车已全损！请立即在战车工厂补造驮马采矿车（$900）')
    : idleHarvs > 0
      ? (en ? `⚠ ${idleHarvs} idle Harvester(s) — press [I] to locate` : `⚠ 当前有 ${idleHarvs} 台矿车闲置 — 按 [I] 键一键定位`)
      : (en ? 'Press [I] to focus Harvesters · Capture Oil Derricks for +$75/5s passive income' : '按 [I] 定位矿车 · 占领中立战略油井可享 +$75/5s 持续被动军费');
  const pausedTag = pausedQueues > 0
    ? ` <span style="color:#ffd166">(⏸ ${pausedQueues} ${en ? 'on hold' : '暂挂/断电'})</span>`
    : '';
  return `<div class="tt-head"><span class="tt-name">${en ? '💰 WAR ECONOMY' : '💰 战区经济遥测'}</span><span class="tt-cost">$${creds.toLocaleString()}</span></div>`
    + `<div class="tt-tags"><span>${en ? 'Harvesters' : '矿车'} ×${harvs.length}</span><span>${en ? 'Refineries' : '精炼厂'} ×${refs}</span>${derricks > 0 ? `<span>${en ? 'Derricks' : '油井'} ×${derricks}</span>` : ''}</div>`
    + `<div class="tt-note">${en ? 'Total Harvested: ' : '本局累计采矿：'}<b>$${mined.toLocaleString()}</b> · ${en ? 'Active Lines: ' : '运转产线：'}<b>${activeQueues}</b>${pausedTag}</div>`
    + (derricks > 0 ? `<div class="tt-note" style="color:#ffd866">${en ? `Oil Derrick Passive Income: +$${derricks * 75} / 5s` : `战略油井被动产出：+$${derricks * 75} / 5s`}</div>` : '')
    + `<div class="tt-sub" style="color:${idleHarvs > 0 || (!world.rift && !harvs.length) ? '#ffbe4d' : '#8ec4e2'}">${warnHarv}</div>`;
}

export function computeEffectiveBuildTimeSec(world, side, item) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def || !def.buildTime) return null;
  const baseSec = def.buildTime;
  if (!world || !side) return { baseSec, effSec: baseSec, rate: 1, lowPower: false, lines: 1 };
  const lowPower = !!world.power?.[side]?.low;
  let rate = lowPower ? 0.5 : 1;
  const prodType = def.producer ?? (UNITS[item] ? null : 'yard');
  let lines = 1;
  if (prodType === 'barracks' || prodType === 'factory') {
    const cnt = world.buildingsOf(side).filter(b => b.type === prodType && !b.dead && !b.poweredOff).length;
    lines = Math.max(1, cnt);
    rate *= Math.min(ECON.prodSpeed.cap, 1 + (lines - 1) * ECON.prodSpeed.bonus);
  }
  rate *= (world.prodSpeedMul || 1);
  const effSec = Math.max(0.5, Math.round((baseSec / Math.max(0.1, rate)) * 10) / 10);
  return { baseSec, effSec, rate: Math.round(rate * 100) / 100, lowPower, lines };
}

export function computeTooltipPosition(clientX, clientY, tipW = 244, tipH = 160, vw = 1280, vh = 720, anchorTop = null) {
  const rawX = clientX + 14;
  const rawY = clientY + 10;
  const flipUp = rawY + tipH > vh - 12;
  const x = flipUp && typeof anchorTop === 'number'
    ? Math.max(12, Math.min(Math.round(clientX - tipW * 0.5), vw - tipW - 12))
    : (rawX + tipW > vw - 12 ? Math.max(12, clientX - tipW - 14) : Math.max(12, rawX));
  const y = flipUp
    ? Math.max(12, Math.round((typeof anchorTop === 'number' ? anchorTop - 10 : clientY - 18) - tipH))
    : Math.max(12, rawY);
  return { x, y };
}

export function buildItemTooltipHtml(world, item, en = false, factionOverride = null) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return '';
  const itemName = locItemName(item, def.name, en);
  const w = UNITS[item]?.weapon ? WEAPONS[UNITS[item].weapon] : (BUILDINGS[item]?.weapon ? WEAPONS[BUILDINGS[item].weapon] : null);
  const statBar = (label, val, max, text, cls = '') =>
    `<div class="tt-bar"><span>${label}</span><i><b class="${cls}" style="width:${Math.min(100, Math.max(4, Math.round(val * 100 / max)))}%"></b></i><em>${text}</em></div>`;
  const bars = [];
  const tags = [];
  const notes = [];
  const me = world?.localSide;
  const faction = factionOverride || world?.sides?.[me]?.faction || 'player';
  if (UPGRADES[item]) {
    tags.push(def.side ? (def.side === 'player' ? (en ? 'Allied Tech' : '蓝军专属') : (en ? 'Soviet Tech' : '红军专属')) : (en ? 'Global Tech' : '全军科技'));
    notes.push(locUpgradeDesc(item, def.desc, en));
    notes.push(en ? 'Permanent army-wide upgrade once researched' : '研发完成后对全军永久生效');
  } else if (UNITS[item]) {
    tags.push(locArmor(def.armor, en));
    if (w?.canAir) tags.push(en ? 'Anti-Air' : '可对空');
    if (def.fly) tags.push(en ? 'Air' : '空中');
    if (def.stealth) tags.push(en ? 'Stealth' : '隐形');
    if (def.capture) tags.push(en ? 'Capture' : '占领');
    if (def.harvester) tags.push(en ? 'Harvester' : '采矿');
    if (def.deploys) tags.push(en ? 'Deploys' : '可展开');
    if (UNIT_SKILLS.siege.units.includes(item)) tags.push(en ? 'Siege Mode' : '可架设');
    if (item === 'titan') tags.push(en ? 'Shield 250' : '护盾 250', en ? 'Rail Pierce [W]' : '贯穿炮[W]');
    if (item === 'apoc') tags.push(en ? 'Quad-Track' : '四履带', en ? 'Fusion Rush [W]' : '聚变冲锋[W]');
    if (item === 'aurora') tags.push(en ? '2× vs Shield' : '双倍破盾', en ? 'Slow + Shred' : '减速破甲');
    if (item === 'longsword') tags.push(en ? 'Siege +45% Bldg' : '拆建 +45%', en ? 'Big Crater' : '重坑轰炸');
    if (item === 'gunship') tags.push(en ? 'Shield 220' : '护盾 220', en ? 'Air & Ground' : '制空压制');
    if (item === 'carrier') tags.push(en ? 'Shield 450' : '护盾 450', en ? '6 Drones' : '6 无人机', en ? 'Swarm [W]' : '蜂群突袭[W]');
    if (item === 'kirov') tags.push(en ? 'Siege +35%' : '拆建 +35%', en ? 'Carpet [W]' : '毯式轰炸[W]', en ? 'Crash Blast' : '坠毁巨爆');
    if (item === 'vanguard') tags.push(en ? 'Unique Hero' : '唯一英雄', en ? '+15% ROF Aura' : '攻速光环 +15%', en ? 'Prism Nova [W]' : '光棱新星[W]');
    if (item === 'volkov') tags.push(en ? 'Unique Hero' : '唯一英雄', en ? '-15% DMG Aura' : '减伤光环 -15%', en ? 'Tesla Storm [W]' : '磁暴风暴[W]');
    if (item === 'flamer') tags.push(en ? 'Clear Bunker ×2' : '烈焰清楼 ×2', en ? '150% vs Inf' : '步兵克星');
    if (item === 'hovercraft') tags.push(en ? 'Amphibious' : '两栖跨河', en ? 'Carry 6 Slots' : '载员 6 格', en ? 'Unload [D]' : '抢滩卸载[D]');
    if (item === 'tesla_trooper') tags.push(en ? 'Uncrushable' : '免疫碾压', en ? 'Boosts Tesla' : '充能磁暴塔');
    if (item === 'terror_drone') tags.push(en ? 'Ultra-Fast' : '极速猎杀', en ? 'Cripple + Shred' : '断履破甲');
    bars.push(statBar(en ? 'HP' : '耐久', def.hp, 1200, def.hp, 'hp'));
    if (w) {
      const dps = Math.round((w.dmg * (w.burst || 1)) * 30 / w.cooldown);
      bars.push(statBar(en ? 'DMG' : '火力', dps, 120, `${w.dmg}${w.burst ? `×${w.burst}` : ''}`, 'dmg'));
      bars.push(statBar(en ? 'RNG' : '射程', w.range, 14, w.range, 'rng'));
    }
    bars.push(statBar(en ? 'SPD' : '机动', def.speed, 6.5, def.speed.toFixed(1), 'spd'));
    if (w?.chain) notes.push(en ? `Chain arc ×${w.chain + 1} targets` : `链式跳跃 ×${w.chain + 1}`);
    if (w?.stun) notes.push(en ? 'Applies EMP stun on hit' : '命中附加电磁麻痹');
    if (UNIT_SKILLS.siege.units.includes(item)) {
      notes.push(en ? `Deploy to enter Siege Mode: +${UNIT_SKILLS.siege.rangeBonus} range, -20% reload` : `按 D 切换架设模式：射程 +${UNIT_SKILLS.siege.rangeBonus}、装填 -20%`);
    }
    if (item === 'mirage') notes.push(en ? 'First strike from stealth deals 150% ambush crit' : '隐形状态下首击触发 150% 伏击暴击');
    if (item === 'titan') notes.push(en ? '250 3D energy shield · Active [W] Rail Pierce beam + stun' : '内置 250 3D 能量护盾，主动技[W]「电磁贯穿炮」直线高伤+瘫痪');
    if (item === 'apoc') notes.push(en ? 'Active [W] Fusion Rush: +75% speed, -55% dmg taken, ram blasts' : '主动技[W]「聚变冲锋」加速 75%、减伤 55% 并碾压撞击周身敌军');
    if (item === 'aurora') notes.push(en ? 'Tactical support tank: 2× damage to energy shields, applies 1.5s slow & instant Armor Shred' : '战术破甲支援坦：对护盾造成 200% 伤害，命中即附带 1.5s 减速与 1 层熔甲破防');
    if (item === 'reaper') notes.push(en ? 'Stand-off strike UAV: fires twin Hellfire salvo (8.5 range, +35% vs structures + Armor Shred)' : '超视距精准察打无人机：发射双联地狱火齐射（8.5 射程、对防御塔与建筑 +35% 伤害并附加破甲）');
    if (item === 'longsword') notes.push(en ? 'Bunker & base buster: +45% siege damage to structures and carves wide blast craters' : '超视距拆建专精：对防御塔与建筑伤害 +45%，轰击留下大范围弹坑');
    if (item === 'gunship') notes.push(en ? '220 energy shield · dual-purpose plasma cannon dominates both air & ground formations' : '配备 220 能量护盾与高射速空地双用等离子炮，全面压制敌方空地集群');
    if (item === 'carrier') notes.push(en ? '450 energy shield & -28% AA missile resistance · 4-drone salvo + Active [W] Swarm Strike laser barrage' : '配备 450 能量护盾与近防拦截网（防空导弹减伤 28%）、4 连自爆机群与主动技[W]「蜂群突袭」');
    if (item === 'kirov') notes.push(en ? 'Global launch alert · 135% vs buildings · 360 AoE crash blast' : '升空触发全图警报，对建筑伤害 135%，主动技[W]「地狱毯式轰炸 ×5」，坠毁触发 360 范围巨爆');
    if (item === 'vanguard') notes.push(en ? 'Max 1 per commander · Aura: allies within 5.5 tiles gain +15% fire rate · Active [W] Prism Nova (190 AoE dmg + 1.2s stun + 110 ally heal & 4s overclock)' : '每方限编 1 名史诗英雄 · 光环：5.5 格内友军攻速 +15% · 主动技[W]「光棱超载新星」360° 高伤麻痹并急救超频友军');
    if (item === 'volkov') notes.push(en ? 'Max 1 per commander · Aura: allies within 5.5 tiles take -15% damage · Active [W] Tesla Storm (6-target lightning 210 dmg + 1.8s stun + 3s Iron Curtain)' : '每方限编 1 名史诗英雄 · 光环：5.5 格内友军承伤 -15% · 主动技[W]「高压磁暴风暴」6 连高压落雷并获 3s 个人铁幕');
    if (item === 'flamer') notes.push(en ? 'Urban clearing specialist: flame stream ignores cover & clears 2 enemy garrisoned troops per burst' : '城市巷战清楼专家：高压烈焰无视堡垒掩体，每次喷射直接清除 2 名驻军并灼烧步兵群');
    if (item === 'hovercraft') notes.push(en ? 'Amphibious assault transport: glides over rivers & lakes bypassing blown bridges (carries up to 6 slots: inf=1, tank=2; press [D] near shore to land)' : '两栖气垫登陆艇：无视断桥直接横渡水域奇袭敌后（载员 6 格：步兵占 1、载具占 2；右键登艇，靠岸按 D 抢滩卸载）');
    if (item === 'tesla_trooper') notes.push(en ? 'Heavy power-armored Soviet infantry: immune to tank crush, chains Tesla arcs with micro-stun, and overcharges nearby allied Tesla Coils!' : '红军绝缘重甲步兵：免疫重坦碾压、发射链式磁暴电弧附带麻痹，驻守己方磁暴线圈旁可为其高压超频充能（停电照常开火）！');
    if (item === 'terror_drone') notes.push(en ? 'Blazing-fast Soviet arachnid flanker: shreds armor & cripples enemy tanks and harvesters in melee!' : '红军极速机械蛛奇袭兵：高移速撕咬敌方坦克与采矿车，命中瞬间断履减速 2s 并叠加熔甲破防！');
    if (def.stealth && item !== 'mirage') notes.push(en ? 'Cloaked while stationary; revealed on firing' : '静止隐形/伪装，开火现形');
    if (def.deploys) notes.push(en ? 'Deploy to unpack into a Construction Yard' : '按 D 就地展开为建造厂');
  } else {
    if (def.power) tags.push(def.power > 0 ? `${en ? 'Power' : '供电'} +${def.power}⚡` : `${en ? 'Drain' : '耗电'} ${-def.power}⚡`);
    if (w?.canAir) tags.push(en ? 'Anti-Air' : '防空');
    if (def.repair) tags.push(en ? 'Auto-Repair' : '自动维修');
    bars.push(statBar(en ? 'HP' : '耐久', def.hp, 2000, def.hp, 'hp'));
    if (w) {
      const dps = Math.round(w.dmg * 30 / w.cooldown);
      bars.push(statBar(en ? 'DMG' : '火力', dps, 120, `${w.dmg}`, 'dmg'));
      bars.push(statBar(en ? 'RNG' : '射程', w.range, 14, w.range, 'rng'));
    }
    if (def.produces) {
      notes.push((en ? 'Produces: ' : '可产：') + playerProducts(item, faction).map(key => locItemName(key, defOfItem(key).name, en)).join(en ? ', ' : '、'));
    }
    if (def.power < 0) notes.push(en ? 'Low power disables defenses and halves build speed' : '缺电时防御塔停机、产速减半');
    if (def.repair) notes.push(en ? 'Auto-repairs nearby allied vehicles ($0.5/HP)' : '自动维修范围内友方载具（$0.5/HP）');
    if (item === 'prism_tower') notes.push(en ? 'Allied Prism Relay Array: up to 3 nearby allied Prism Towers channel beams into the shooter (+40% DMG per relay, max +120%) + refracts to 2 targets!' : '蓝军串联光棱网：周边最多 3 座在线友方光棱塔自动汇聚增幅光束（每座 +40% 伤害，最高 +120%）并折射弹射 2 个目标！');
  }
  const prereq = def.prereq ? `<div class="tt-sub">${en ? 'Requires: ' : '前置：'}${def.prereq.map(key => locItemName(key, defOfItem(key).name, en)).join(' / ')}</div>` : '';
  const sameFaction = !factionOverride || !me || world?.sides?.[me]?.faction === factionOverride;
  const shortBy = (sameFaction && me && world?.credits?.[me] != null && world.credits[me] < def.cost)
    ? Math.ceil(def.cost - world.credits[me])
    : 0;
  const costHtml = shortBy > 0
    ? `<span class="tt-cost low">$${def.cost} <small class="tt-short">(${en ? `-$${shortBy}` : `缺 $${shortBy}`})</small></span>`
    : `<span class="tt-cost">$${def.cost}</span>`;
  const queueHint = !UPGRADES[item] && item !== 'yard'
    ? `<div class="tt-sub">${en ? 'Shift+Click: Queue ×5 · Right-click: Cancel (Shift ×5)' : 'Shift+左键排产 ×5 · 右键取消（Shift 批量撤 ×5）'}</div>`
    : '';
  const bt = computeEffectiveBuildTimeSec(sameFaction ? world : null, sameFaction ? me : null, item);
  const timeTag = bt && Math.abs(bt.rate - 1) >= 0.05
    ? `<span style="color:${bt.rate > 1 ? '#5effb8' : '#ffbe4d'}">⏱ ${bt.effSec}s (${bt.rate > 1 ? `⚡×${bt.rate}` : `⚠ ×${bt.rate}`})</span>`
    : `<span>⏱ ${def.buildTime}s</span>`;
  return `<div class="tt-head"><span class="tt-name">${itemName}</span>${costHtml}</div>`
    + `<div class="tt-tags">${timeTag}${tags.map(t => `<span>${t}</span>`).join('')}</div>`
    + (bars.length ? `<div class="tt-bars">${bars.join('')}</div>` : '')
    + notes.map(n => `<div class="tt-note">${n}</div>`).join('')
    + prereq + queueHint;
}

export function buildControlGroupTooltipHtml(world, k, ids, en = false) {
  if (!world || !Array.isArray(ids) || !ids.length) return '';
  const me = world.localSide;
  const alive = ids.map(id => world.entities.get(id)).filter(e => e && !e.dead && e.side === me);
  if (!alive.length) return '';
  const hpSum = alive.reduce((s, e) => s + e.hp, 0);
  const maxHpSum = Math.max(1, alive.reduce((s, e) => s + e.maxHp, 0));
  const hpPct = Math.max(0, Math.min(100, Math.round(hpSum * 100 / maxHpSum)));
  let totalDps = 0, underFire = 0, empCnt = 0, ironCnt = 0, holdCnt = 0, offCnt = 0, woundedCnt = 0, vetCnt = 0;
  let aaCnt = 0, holdFireCnt = 0, scrapCnt = 0, combatUnitCnt = 0;
  const counts = new Map();
  const activeProds = [];
  for (const e of alive) {
    const def = world.defOf(e);
    const label = locItemName(e.type, def?.name || e.type, en);
    counts.set(e.type, { label, count: (counts.get(e.type)?.count || 0) + 1 });
    const st = computeEntityCombatStats(world, e);
    if (st?.dps) totalDps += st.dps;
    if ((e.flash || 0) > 0 || ((world.tickCount ?? 0) - (e.lastHitTick ?? -9999)) <= 90) underFire++;
    if ((e.stun || 0) > 0) empCnt++;
    if (e.kind === 'unit' && (e.ironCurtain || 0) > 0) ironCnt++;
    if (e.kind === 'unit' && e.weapon) {
      combatUnitCnt++;
      if (e.holdFire) holdFireCnt++;
    }
    if (e.weapon && WEAPONS[e.weapon]?.canAir) aaCnt++;
    if (e.kind === 'unit' && (e.scrapLevel || 0) > 0) scrapCnt++;
    if (e.kind === 'building' && e.poweredOff) offCnt++;
    else if (e.kind === 'building' && e.prodPaused && (e.queue?.length || 0) > 0) holdCnt++;
    if (e.hp <= e.maxHp * 0.5) woundedCnt++;
    if ((e.level || 0) > 0) vetCnt++;
    if (e.kind === 'building' && !e.poweredOff && !e.prodPaused && e.queue?.length) {
      const q0 = e.queue[0];
      const qDef = defOfItem(q0);
      const totalT = Math.max(1, buildTicks(qDef || { buildTime: 10 }));
      const pct = Math.max(0, Math.min(99, Math.round(((e.progress || 0) * 100) / totalT)));
      activeProds.push(`${locItemName(q0, qDef?.name || q0, en)} ${pct}%`);
    }
  }
  const tags = [];
  if (underFire > 0) tags.push(en ? `⚠ UNDER FIRE (${underFire})` : `⚠ 受击警报 (${underFire})`);
  if (empCnt > 0) tags.push(en ? `⚡ EMP ${empCnt}` : `⚡ EMP 瘫痪 ${empCnt}`);
  if (ironCnt > 0) tags.push(en ? `🛡 Iron ${ironCnt}` : `🛡 铁幕 ${ironCnt}`);
  if (holdFireCnt > 0) tags.push(en ? `🔇 Hold-Fire ${holdFireCnt}` : `🔇 静默停火 ${holdFireCnt}`);
  if (holdCnt > 0) tags.push(en ? `⏸ On Hold ${holdCnt}` : `⏸ 产线暂挂 ${holdCnt}`);
  if (offCnt > 0) tags.push(en ? `⏻ Off ${offCnt}` : `⏻ 已断电 ${offCnt}`);
  if (woundedCnt > 0) tags.push(en ? `🔧 Wounded ${woundedCnt}` : `🔧 残血 ${woundedCnt}`);
  if (totalDps > 0) tags.push(`⚔ ${totalDps}/s`);
  if (combatUnitCnt > 0 && aaCnt > 0) tags.push(en ? `✈ AA ${aaCnt}` : `✈ 防空 ${aaCnt}`);
  else if (combatUnitCnt >= 3 && aaCnt === 0) tags.push(en ? '⚠ No AA' : '⚠ 无防空');
  if (scrapCnt > 0) tags.push(en ? `⚙ Scrap ${scrapCnt}` : `⚙ 废料 ${scrapCnt}`);
  if (vetCnt > 0) tags.push(en ? `★ Vet ${vetCnt}` : `★ 老兵 ${vetCnt}`);

  const sorted = [...counts.values()].sort((a, b) => b.count - a.count);
  const roster = sorted.slice(0, 4).map(r => `${r.label} ×${r.count}`).join(' · ')
    + (sorted.length > 4 ? (en ? ` +${sorted.length - 4} more` : ` 等 +${sorted.length - 4} 类`) : '');
  const prodLine = activeProds.length
    ? `<div class="tt-note" style="color:#7ef4ff">⚙ ${en ? 'Producing: ' : '在产：'}${activeProds.slice(0, 2).join(' · ')}${activeProds.length > 2 ? ` +${activeProds.length - 2}` : ''}</div>`
    : holdCnt > 0
      ? `<div class="tt-note" style="color:#ffd866">⏸ ${en ? `${holdCnt} production line(s) ON HOLD · Select + [Alt+P] to resume` : `${holdCnt} 条产线暂挂中 · 选中按 [Alt+P] 一键续产`}</div>`
      : '';
  const allBlds = alive.every(e => e.kind === 'building');
  const title = en ? `GROUP ${k} · ${allBlds ? 'STRUCTURES' : 'SQUAD'}` : `第 ${k} 编队 · ${allBlds ? '建筑群' : '作战编队'}`;
  const hpCls = hpPct <= 35 ? 'dmg' : 'hp';
  const hint = en
    ? 'Click select · Shift+Click combine · Double-click focus · Right-click clear'
    : '单击选中 · Shift+单击合并 · 双击定位 · 右键清空编队';
  return `<div class="tt-head"><span class="tt-name">${title}</span><span class="tt-cost">×${alive.length}</span></div>`
    + (tags.length ? `<div class="tt-tags">${tags.slice(0, 5).map(t => `<span>${t}</span>`).join('')}</div>` : '')
    + `<div class="tt-bars"><div class="tt-bar"><span>HP</span><i><b class="${hpCls}" style="width:${Math.max(4, hpPct)}%"></b></i><em>${hpPct}%</em></div></div>`
    + `<div class="tt-note">${roster}</div>`
    + prodLine
    + `<div class="tt-sub">${hint}</div>`;
}

export function buildDoctrineTooltipHtml(world, side, en = isEn()) {
  const st = getDoctrineProtocol(world, side);
  if (!st) return '';
  const { spec, doctrine, cdTicks, activeTicks, ready } = st;
  const name = en ? spec.nameEn : spec.nameZh;
  const docName = en ? doctrine.nameEn : doctrine.nameZh;
  const desc = en ? spec.descEn : spec.descZh;
  const uplink = hasTechUplink(world, side);
  const cdSec = Math.round(spec.cooldown / TICK_RATE);
  const statusBadge = activeTicks > 0
    ? `<span class="tt-badge good">${en ? `ACTIVE ${Math.ceil(activeTicks / TICK_RATE)}s` : `生效中 ${Math.ceil(activeTicks / TICK_RATE)}s`}</span>`
    : ready
      ? `<span class="tt-badge good">${en ? 'READY · [Alt+Q]' : '就绪 · [Alt+Q]'}</span>`
      : `<span class="tt-badge warn">${en ? `Cooldown ${Math.ceil(cdTicks / TICK_RATE)}s` : `冷却 ${Math.ceil(cdTicks / TICK_RATE)}s`}</span>`;
  return `<div class="tt-head"><b>${spec.icon} ${name}</b><span class="tt-cost">[Alt+Q]</span></div>`
    + `<div class="tt-meta">${en ? 'Doctrine' : '子阵营'} · ${docName} · ${en ? `CD ${cdSec}s` : `冷却 ${cdSec}s`}${uplink ? (en ? ' · 🛰 Uplink -20%' : ' · 🛰 卫星站 -20%') : ''}</div>`
    + `<div class="tt-badges">${statusBadge}</div>`
    + `<div class="tt-desc">${desc}</div>`;
}

export function buildSurgeTooltipHtml(world, hotkey = 'T', en = false) {
  const rw = world?.rewards;
  const pct = Math.max(0, Math.min(100, Math.floor(rw?.surge || 0)));
  const activeLeft = rw ? Math.max(0, (rw.surgeActiveUntil || 0) - (world?.tickCount || 0)) : 0;
  const activeSec = Math.ceil(activeLeft / TICK_RATE);
  const ready = activeLeft <= 0 && pct >= 100;
  const statusCol = activeSec > 0 ? '#ff944d' : ready ? '#6ef4a8' : '#7ec8f0';
  const statusTxt = activeSec > 0
    ? (en ? `🔥 SURGE ACTIVE: ${activeSec}s remaining` : `🔥 狂热爆发中：剩余 ${activeSec}s`)
    : ready
      ? (en ? `✓ READY · Click or press [${hotkey}] to unleash army surge!` : `✓ 能量已满 · 点击或按 [${hotkey}] 触发全军狂热！`)
      : (en ? `Charge ${pct}% · Earn kills & captures to fill Surge` : `充能 ${pct}% · 击杀敌军与占领据点加速充能`);
  return `<div class="tt-head"><span class="tt-name">${en ? '🔥 TACTICAL SURGE' : '🔥 战术狂热爆发'}</span><span class="tt-cost">[${hotkey}]</span></div>`
    + `<div class="tt-tags"><span>${en ? 'Overclock 10s' : '全军超频 10s'}</span><span>${en ? 'Heal +22%' : '急救 +22%'}</span><span>${en ? '100% Shield' : '满盾恢复'}</span><span>+$400</span></div>`
    + `<div class="tt-bars"><div class="tt-bar"><span>${en ? 'CHG' : '能量'}</span><i><b class="${ready || activeSec > 0 ? 'dmg' : 'rng'}" style="width:${Math.max(4, activeSec > 0 ? 100 : pct)}%"></b></i><em>${activeSec > 0 ? `${activeSec}s` : `${pct}%`}</em></div></div>`
    + `<div class="tt-note">${en ? 'Overclocks all combat units for 10s, restores +22% HP & full energy shields, and awards +$400 instant war funds.' : '令全军作战单位超频 10 秒、全员急救 +22% 耐久与满额能量护盾，并立刻入账 +$400 军费。'}</div>`
    + `<div class="tt-sub" style="color:${statusCol}">${statusTxt}</div>`;
}

export function buildSuperweaponTooltipHtml(world, hotkey = 'V', en = false) {
  if (!world) return '';
  const me = world.localSide;
  const isNuke = world.sides?.[me]?.faction === 'enemy';
  const uplink = hasTechUplink(world, me);
  const baseCd = Math.round((ECON.super.cooldown || 5400) / TICK_RATE);
  const effCd = uplink ? Math.round(baseCd * 0.8) : baseCd;
  const cdSec = Math.ceil((world.superCd?.[me] ?? 0) / TICK_RATE);
  const ready = cdSec <= 0;
  const mm = String(Math.floor(cdSec / 60)).padStart(2, '0');
  const ss = String(cdSec % 60).padStart(2, '0');
  const name = isNuke ? (en ? '☢ TACTICAL NUKE' : '☢ 战术核导弹') : (en ? '⚡ ION CANNON' : '⚡ 天基离子炮');
  const tags = [
    `⏱ CD ${effCd}s${uplink ? ' (-20%)' : ''}`,
    `${en ? 'DMG' : '中心伤'} ${ECON.super.dmg}`,
    `${en ? 'Radius' : '半径'} ${ECON.super.radius}t`,
    isNuke ? (en ? `Fallout 12s (${ECON.nukeFallout.dps}/s)` : `辐射 12s (${ECON.nukeFallout.dps}/s)`) : (en ? 'EMP Disable + Shield Wipe' : 'EMP 瘫痪 + 清盾'),
  ];
  const note = isNuke
    ? (en ? 'Launches an ICBM warhead creating a massive shockwave and 12s radioactive fallout zone (4.4t radius).' : '发射战术核弹引爆蘑菇云巨爆，并留下持续 12 秒的 4.4 格高危辐射沾染区。')
    : (en ? 'Converges 8 orbital laser beams into a precision plasma pillar with heavy armor damage & EMP disruption.' : '汇聚 8 束天顶激光轰击目标区，造成毁灭性能量穿甲与范围 EMP 瘫痪。');
  const statusCol = ready ? '#6ef4a8' : '#ffbe4d';
  const statusTxt = ready
    ? (en ? `✓ READY · Click or press [${hotkey}] then target map/minimap` : `✓ 充能完毕 · 点击或按 [${hotkey}] 在地图/小地图选点发射`)
    : (en ? `⏳ Charging: ${mm}:${ss} remaining` : `⏳ 充能倒计时：剩余 ${mm}:${ss}`);
  return `<div class="tt-head"><span class="tt-name">${name}</span><span class="tt-cost">[${hotkey}]</span></div>`
    + `<div class="tt-tags">${tags.map(t => `<span>${t}</span>`).join('')}</div>`
    + `<div class="tt-note">${note}</div>`
    + `<div class="tt-sub" style="color:${statusCol}">${statusTxt}</div>`;
}

export function buildCmdPowerTooltipHtml(world, rawPower, en = false) {
  if (!rawPower) return '';
  const me = world?.localSide;
  const p = locPower(rawPower, en);
  const uplink = !!(world && me && hasTechUplink(world, me));
  const baseCd = Math.round((p.cooldown || 0) / TICK_RATE);
  const effCd = uplink ? Math.round(baseCd * 0.8) : baseCd;
  const cdTicks = (world && me) ? (world.powerCd?.[me]?.[p.id] ?? 0) : 0;
  const cdSec = Math.ceil(cdTicks / TICK_RATE);
  const tags = [
    `⏱ CD ${effCd}s${uplink ? ' (-20%)' : ''}`,
    p.radius ? `${en ? 'Radius' : '半径'} ${p.radius}t` : '',
    p.dmg ? `${en ? 'DMG' : '火力'} ${p.dmg}${p.bombs ? `×${p.bombs}` : p.shells ? `×${p.shells}` : ''}` : '',
    p.stun ? `${en ? 'EMP Stun' : '瘫痪'} ${(p.stun / TICK_RATE).toFixed(1)}s` : '',
    p.duration ? `${en ? 'Duration' : '持续'} ${Math.round(p.duration / TICK_RATE)}s` : '',
    p.units?.length ? `${en ? 'Drop' : '空降'} ×${p.units.length}` : '',
  ].filter(Boolean);
  const readyCol = cdSec <= 0 ? '#6ef4a8' : '#ffbe4d';
  const statusTxt = cdSec <= 0
    ? (en ? `✓ READY · Click or press [${p.hotkey}] then target map/minimap` : `✓ 就绪 · 点击或按 [${p.hotkey}] 在地图/小地图选点施放`)
    : (en ? `⏳ Recharging: ${cdSec}s remaining` : `⏳ 充能中：剩余 ${cdSec}s`);
  return `<div class="tt-head"><span class="tt-name">${p.name}</span><span class="tt-cost">[${p.hotkey}]</span></div>`
    + `<div class="tt-tags">${tags.map(t => `<span>${t}</span>`).join('')}</div>`
    + `<div class="tt-note">${p.desc}</div>`
    + `<div class="tt-sub" style="color:${readyCol}">${statusTxt}</div>`;
}

export function buildHeroSkillTooltipHtml(world, hero, hotkey = 'W', en = false) {
  if (!hero || !HERO_SKILLS[hero.type]) return '';
  const raw = HERO_SKILLS[hero.type];
  const spec = locHeroSkill(hero.type, raw, en);
  const uName = locItemName(hero.type, UNITS[hero.type]?.name || hero.type, en);
  const cdTicks = hero.skillCd || 0;
  const cdSec = Math.ceil(cdTicks / TICK_RATE);
  const stunSec = (hero.stun || 0) > 0 ? Math.ceil(hero.stun / TICK_RATE) : 0;
  const activeSec = (hero.juggernaut || 0) > 0 ? Math.ceil(hero.juggernaut / TICK_RATE) : 0;
  const tags = [
    uName,
    `⏱ CD ${Math.round((raw.cooldown || 0) / TICK_RATE)}s`,
    raw.range ? `${en ? 'Range' : '射程'} ${raw.range}t` : raw.radius ? `${en ? 'Radius' : '半径'} ${raw.radius}t` : '',
    raw.dmg ? `${en ? 'DMG' : '伤害'} ${raw.dmg}${raw.strikes ? `×${raw.strikes}` : raw.bombs ? `×${raw.bombs}` : ''}` : raw.ramDmg ? `${en ? 'Ram DMG' : '撞击'} ${raw.ramDmg}` : '',
    raw.stun ? `${en ? 'Stun' : '瘫痪'} ${(raw.stun / TICK_RATE).toFixed(1)}s` : '',
    raw.heal ? `${en ? 'Heal' : '急救'} +${raw.heal}` : '',
    raw.duration ? `${en ? 'Duration' : '持续'} ${Math.round(raw.duration / TICK_RATE)}s` : '',
  ].filter(Boolean);
  let statusCol = '#6ef4a8';
  let statusTxt = en ? `✓ READY · Click or press [${hotkey}] to unleash` : `✓ 就绪 · 点击或按 [${hotkey}] 释放终极技`;
  if (activeSec > 0) {
    statusCol = '#ff944d';
    statusTxt = en ? `🔥 ACTIVE: ${activeSec}s remaining` : `🔥 激活中：剩余 ${activeSec}s`;
  } else if (stunSec > 0) {
    statusCol = '#68c8ff';
    statusTxt = en ? `⚡ EMP Stunned (${stunSec}s) — Cannot cast` : `⚡ EMP 瘫痪中（${stunSec}s）· 暂无法施放`;
  } else if (cdSec > 0) {
    statusCol = '#ffbe4d';
    statusTxt = en ? `⏳ Cooldown: ${cdSec}s remaining` : `⏳ 冷却中：剩余 ${cdSec}s`;
  }
  return `<div class="tt-head"><span class="tt-name">${spec.name}</span><span class="tt-cost">[${hotkey}]</span></div>`
    + `<div class="tt-tags">${tags.map(t => `<span>${t}</span>`).join('')}</div>`
    + `<div class="tt-note">${spec.desc}</div>`
    + `<div class="tt-sub" style="color:${statusCol}">${statusTxt}</div>`;
}
