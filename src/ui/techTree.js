// V95 交互式阵营科技树与兵种定位图谱（蓝军 / 红军双线实时解锁态，支持卡片点击直排生产或跳转缺失前置）
import { BUILDINGS, UNITS, UPGRADES } from '../config.js';
import { isEn, locItemName } from '../i18n/i18n.js';

const ROLE_TAGS = {
  // Buildings
  yard:        ['核心建造中心', 'Core HQ'],
  power:       ['+100 电力供给', '+100 Power'],
  refinery:    ['采矿与免费矿车', 'Ore + Harvester'],
  barracks:    ['步兵与英雄营房', 'Infantry & Hero'],
  factory:     ['装甲与空军产线', 'Armor & Air'],
  repair:      ['载具维修站', 'Auto-Repair Bay'],
  radar:       ['小地图与 T2 科技', 'Radar & T2 Tech'],
  npower:      ['+250 电力 · T3', '+250 Power · T3'],
  laser:       ['全能激光防线', 'Laser Defense'],
  sam:         ['对空导弹防线', 'Anti-Air SAM'],
  prism_tower: ['串联折射增幅塔', 'Linked Prism Tower'],
  tesla:       ['链电麻痹 · 可充能', 'Chain Tesla Coil'],
  railgun:     ['重甲穿刺炮塔', 'Anti-Armor Rail'],
  // Infantry
  rifle:         ['廉价占楼/前哨', 'Light Line'],
  rocket:        ['反甲防空步兵', 'Anti-Armor / AA'],
  flamer:        ['清楼 ×2 · 克步兵', 'Bunker Clearer'],
  engineer:      ['占油井 · 劫车 · 焊修', 'Capture & Hijack'],
  sniper:        ['隐身超远点杀', 'Stealth Sniper'],
  tesla_trooper: ['免疫碾压 · 充能塔', 'Uncrushable · Charge'],
  vanguard:      ['唯一英雄 · 攻速环', 'Hero · +15% ROF'],
  volkov:        ['唯一英雄 · 减伤环', 'Hero · -15% DMG'],
  // Vehicles & Air
  harvester:    ['核心经济采矿', 'Ore Economy'],
  hunter:       ['高速防空防轻甲', 'Fast Anti-Air'],
  hovercraft:   ['两栖跨河运兵 6 格', 'Amphibious 6-Slot'],
  cheetah:      ['高机动主战坦克', 'Fast Main Tank'],
  tyrant:       ['重甲高血主力坦', 'Heavy Main Tank'],
  mcv:          ['展开分矿基地', 'Expand Base'],
  prism:        ['折射串联光束坦', 'Refracting Prism'],
  mirage:       ['伪装树林伏击', 'Stealth Ambush'],
  aurora:       ['2×破盾 + 瘫痪破甲', '2× Shield Breaker'],
  longsword:    ['11.5 射程拆楼', '1.45× Siege MLRS'],
  mlrs:         ['6 连齐射面杀伤', '6-Salvo Artillery'],
  terror_drone: ['3.4 极速断履反甲', '3.4 Fast Anti-Armor'],
  ghost:        ['高速突袭无人机', 'Fast Strike UAV'],
  reaper:       ['双发地狱火精准打', 'Twin Hellfire UAV'],
  titan:        ['250 护盾 · 贯穿[W]', 'Shield + Rail [W]'],
  apoc:         ['四履带 · 冲锋[W]', 'Fusion Rush [W]'],
  gunship:      ['220 护盾 · 等离子[W]', 'Shield + Broadside [W]'],
  kirov:        ['毯式轰炸 · 坠毁爆', 'Carpet Bomb [W]'],
  carrier:      ['450 护盾 · 蜂群[W]', '6-Drone Swarm [W]'],
  // Tech Upgrades
  ap:        ['全军火力 +20%', '+20% All DMG'],
  composite: ['全军承伤 -17%', '-17% DMG Taken'],
  engine:    ['全军机动 +25%', '+25% All Speed'],
  mining:    ['采矿效率 +30%', '+30% Ore Yield'],
  bunker:    ['建筑承伤 -23%', '-23% Bldg DMG'],
  lens:      ['光学武器 +25%', '+25% Prism/Beam'],
  overload:  ['磁暴系武器 +25%', '+25% Tesla DMG'],
  super:     ['解锁超级武器 [V]', 'Superweapon [V]'],
};

const TIER_SPEC = [
  {
    tier: 0,
    zh: 'T0 · 基地核心',
    en: 'T0 · COMMAND CORE',
    items: ['yard', 'power', 'refinery', 'harvester'],
  },
  {
    tier: 1,
    zh: 'T1 · 基础战线与防御',
    en: 'T1 · FRONTLINE & DEFENSE',
    items: ['barracks', 'rifle', 'rocket', 'flamer', 'engineer', 'sniper', 'factory', 'cheetah', 'tyrant', 'hunter', 'hovercraft', 'laser', 'sam', 'repair', 'mcv'],
  },
  {
    tier: 2,
    zh: 'T2 · 雷达精锐与阵营王牌',
    en: 'T2 · RADAR & FACTION ELITES',
    items: ['radar', 'prism_tower', 'tesla', 'railgun', 'tesla_trooper', 'terror_drone', 'vanguard', 'volkov', 'prism', 'mirage', 'aurora', 'longsword', 'mlrs', 'ghost', 'reaper', 'ap', 'engine', 'mining', 'bunker'],
  },
  {
    tier: 3,
    zh: 'T3 · 核能旗舰与超级武器',
    en: 'T3 · APEX FLAGSHIPS & SUPERWEAPON',
    items: ['npower', 'titan', 'apoc', 'gunship', 'kirov', 'carrier', 'composite', 'lens', 'overload', 'super'],
  },
];

function itemMeta(id) {
  if (BUILDINGS[id]) return { def: BUILDINGS[id], kind: 'building', tab: 'buildings' };
  if (UNITS[id]) return { def: UNITS[id], kind: 'unit', tab: UNITS[id].inf ? 'infantry' : 'vehicles' };
  if (UPGRADES[id]) return { def: UPGRADES[id], kind: 'upgrade', tab: 'tech' };
  return null;
}

export function getFactionTechTree(faction = 'player', world = null, side = null) {
  const f = faction === 'enemy' ? 'enemy' : 'player';
  const sameFaction = !!(world && side && world.sides?.[side]?.faction === f);
  const myBlds = sameFaction ? world.buildingsOf(side) : [];
  const myUnits = sameFaction ? world.unitsOf(side) : [];
  const ownedBuildings = new Set(myBlds.map(b => b.type));
  const onlineBuildings = new Set(myBlds.filter(b => !b.poweredOff).map(b => b.type));
  const ownedUpgrades = sameFaction ? (world.upgrades?.[side]?.owned || new Set()) : new Set();
  const ownedCounts = new Map();
  const queuedCounts = new Map();
  for (const b of myBlds) {
    ownedCounts.set(b.type, (ownedCounts.get(b.type) || 0) + 1);
    for (const q of b.queue || []) queuedCounts.set(q, (queuedCounts.get(q) || 0) + 1);
  }
  for (const u of myUnits) ownedCounts.set(u.type, (ownedCounts.get(u.type) || 0) + 1);

  return TIER_SPEC.map(col => {
    const nodes = [];
    for (const id of col.items) {
      const m = itemMeta(id);
      if (!m) continue;
      const { def, kind, tab } = m;
      if (def.side && def.side !== f) continue;

      const prereqs = [...(def.prereq || [])];
      if (def.producer && !prereqs.includes(def.producer)) prereqs.unshift(def.producer);

      let state = 'ready';
      let missing = [];
      let blockReason = null;
      if (sameFaction) {
        if (id === 'super' && world.noSuperweapons) {
          state = 'locked';
          blockReason = 'noSuperweapons';
        } else if (kind === 'building' && ownedBuildings.has(id)) {
          state = 'built';
        } else if (kind === 'upgrade' && ownedUpgrades.has(id)) {
          state = 'built';
        } else if (kind === 'unit' && def.uniqueHero && ((world.hasUnitTypeAnywhere?.(side, id) ?? (ownedCounts.get(id) || 0) > 0) || (queuedCounts.get(id) || 0) > 0)) {
          state = 'built';
        } else {
          for (const req of prereqs) {
            const has = BUILDINGS[req]
              ? ((req === 'radar' || req === 'npower') ? onlineBuildings.has(req) : ownedBuildings.has(req))
              : ownedUpgrades.has(req);
            if (!has) missing.push(req);
          }
          if (kind === 'building' && id !== 'yard' && !ownedBuildings.has('yard')) missing.unshift('yard');
          state = missing.length ? 'locked' : 'ready';
        }
      }

      const tagPair = ROLE_TAGS[id] || ['', ''];
      nodes.push({
        id,
        kind,
        tab,
        tier: col.tier,
        cost: def.cost || 0,
        powerDelta: kind === 'building' ? (def.power || 0) : 0,
        ownedCount: sameFaction ? (ownedCounts.get(id) || 0) : 0,
        queuedCount: sameFaction ? (queuedCounts.get(id) || 0) : 0,
        exclusive: def.side === f,
        prereqs,
        missing,
        blockReason,
        state,
        zhName: def.name || id,
        enName: locItemName(id, def.name || id, true),
        roleZh: tagPair[0],
        roleEn: tagPair[1],
      });
    }
    return { tier: col.tier, zh: col.zh, en: col.en, nodes };
  });
}

export function buildTechTreeHtml({ faction = 'player', world = null, side = null, en = isEn() } = {}) {
  const f = faction === 'enemy' ? 'enemy' : 'player';
  const sameFaction = !!(world && side && world.sides?.[side]?.faction === f);
  const cols = getFactionTechTree(f, world, side);

  const fLabel = f === 'player'
    ? (en ? 'ALLIES · PRECISION PRISM TECH' : '蓝军 · 精确光棱科技树')
    : (en ? 'SOVIET · HEAVY TESLA TECH' : '红军 · 重装磁暴科技树');

  const colsHtml = cols.map(col => {
    const cards = col.nodes.map(n => {
      const name = en ? n.enName : n.zhName;
      const role = en ? n.roleEn : n.roleZh;
      const qBadge = n.queuedCount > 0 ? ` <em class="tt-q">⏳+${n.queuedCount}</em>` : '';
      const ownSuffix = n.ownedCount > 0 ? ` ×${n.ownedCount}` : '';
      const statusTxt = !sameFaction ? ''
        : n.blockReason === 'noSuperweapons'
          ? (en ? '🚫 DISABLED' : '🚫 已禁用')
        : n.state === 'built'
          ? (n.kind === 'upgrade' ? (en ? '✓ RESEARCHED' : '✓ 已研发') : n.kind === 'unit' ? (en ? '✓ ACTIVE (1/1)' : '✓ 已编成 (1/1)') : `${en ? '✓ ONLINE' : '✓ 已建成'}${ownSuffix}${qBadge}`)
        : n.state === 'ready'
          ? `${en ? '● READY' : '● 可生产'}${ownSuffix}${qBadge}`
        : (en ? `🔒 ${n.missing.map(r => locItemName(r, BUILDINGS[r]?.name || UPGRADES[r]?.name || r, true)).join('+')}`
              : `🔒 缺 ${n.missing.map(r => BUILDINGS[r]?.name || UPGRADES[r]?.name || r).join('+')}`);
      const pwrTag = n.powerDelta !== 0
        ? `<em class="tt-pwr ${n.powerDelta > 0 ? 'pos' : 'neg'}">${n.powerDelta > 0 ? '+' : ''}${n.powerDelta}⚡</em>`
        : '';
      const excl = n.exclusive ? `<em class="tt-excl">${en ? '★ FACTION' : '★ 专属'}</em>` : '';
      return `<button type="button" class="tt-node state-${n.state}${n.exclusive ? ' exclusive' : ''} kind-${n.kind}" data-item="${n.id}" data-tab="${n.tab}" data-kind="${n.kind}" data-state="${n.state}">
        <div class="tt-n-top"><b>${name}</b><span class="tt-n-cost">${pwrTag}$${n.cost}</span></div>
        <div class="tt-n-role">${role}${excl}</div>
        ${statusTxt ? `<div class="tt-n-st">${statusTxt}</div>` : ''}
      </button>`;
    }).join('');
    return `<div class="tt-col"><div class="tt-col-head">${en ? col.en : col.zh}</div><div class="tt-col-list">${cards}</div></div>`;
  }).join('');

  const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
  const tip = sameFaction
    ? (isMob
      ? (en ? 'Tap READY/ONLINE to queue · Tap LOCKED to highlight prereq in Build Drawer'
            : '轻点「●/✓」立即排产 · 轻点「🔒」自动打开抽屉并高亮前置建筑')
      : (en ? 'Hover any node for live stats & build time · Click READY/ONLINE to queue · Shift+Click units for ×5 batch · Click LOCKED to jump prereq · F6/ESC close'
            : '悬停任意节点查看属性与实时造时 · 点击「●/✓」排产 · Shift+点击单位直排 ×5（保持面板开启）· 点击「🔒」跳前置 · F6/ESC 关闭'))
    : (isMob
      ? (en ? 'Inspect rival specs · Switch back to your faction to quick-queue production'
            : '检视敌对阵营完整参数 · 切回己方阵营即可轻点排产')
      : (en ? 'Hover any node to inspect rival specs · Switch back to your faction to quick-queue production · Press F6 or ESC to close'
            : '悬停节点检视敌对阵营完整参数 · 切回己方阵营可直接点击排产 · 按 F6 或 ESC 关闭'));

  const cleanRole = isMob ? (s => s.replace(/\s*\[[WV]\]/g, '')) : (s => s);
  const finalCols = isMob ? colsHtml.replace(/\s*\[[WV]\]/g, '') : colsHtml;
  void cleanRole;

  return `<div class="tt-card faction-${f}">
    <div class="tt-head-bar">
      <div class="tt-title-wrap">
        <span class="tt-kicker">${isMob ? (en ? 'TACTICAL BLUEPRINT' : '战区科技蓝图') : (en ? 'TACTICAL BLUEPRINT · F6' : '战区科技蓝图 · F6')}</span>
        <h2>${fLabel}</h2>
      </div>
      <div class="tt-controls">
        <div class="tt-fswitch" role="tablist">
          <button type="button" class="tt-ftab${f === 'player' ? ' active' : ''}" data-tt-faction="player">${en ? 'ALLIES' : '蓝军'}</button>
          <button type="button" class="tt-ftab${f === 'enemy' ? ' active' : ''}" data-tt-faction="enemy">${en ? 'SOVIET' : '红军'}</button>
        </div>
        <button type="button" id="ttOpenManualBtn" class="tt-sub-btn">${isMob ? (en ? '📖 GUIDE' : '📖 指南') : (en ? '📖 MANUAL (F1)' : '📖 手册 (F1)')}</button>
        <button type="button" id="closeTechTree" class="help-key">${en ? 'CLOSE ×' : '关闭 ×'}</button>
      </div>
    </div>
    <div class="tt-grid">${finalCols}</div>
    <div class="tt-foot">${tip}</div>
  </div>`;
}
