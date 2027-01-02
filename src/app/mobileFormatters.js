// Pure mobile HUD copy, spec-sheet & inspect-card formatters (L4 helper extracted from mobileShell.js)

import { BUILDINGS, UNITS, UPGRADES, WEAPONS, HERO_SKILLS, UNIT_SKILLS, TICK_RATE, buildTicks } from '../config.js';
import { isHarvester, isCommandHub, isEngineer } from '../data/entityTraits.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { buildHoverCardData } from '../ui/hudSelectors.js';
import { locArmor, locItemName, locPower, locUpgradeDesc } from '../i18n/i18n.js';

export const SHORT_EN_UNIT = {
  rifle: 'Rifle', rocket: 'Rocket', flamer: 'Flamer', engineer: 'Eng', sniper: 'Sniper',
  tesla_trooper: 'Tesla', cheetah: 'Cheetah', tyrant: 'Tyrant', hunter: 'Hunter',
  hovercraft: 'Hover', harvester: 'Harv', mcv: 'MCV', prism: 'Prism', mirage: 'Mirage',
  aurora: 'Aurora', mlrs: 'MLRS', longsword: 'Missile', terror_drone: 'Spider',
  ghost: 'Drone', reaper: 'Reaper', vanguard: 'PrismCmd', volkov: 'Volkov',
  titan: 'Titan', apoc: 'Apoc', gunship: 'Gunship', kirov: 'Kirov', carrier: 'Carrier',
};

export const SHORT_EN_POWER = {
  scan: 'Scan', emp: 'EMP', airstrike: 'Strike', paradrop: 'Drop', ironcurtain: 'Iron', barrage: 'Barrage',
};

export function sanitizeMobilePrompt(text, en = false) {
  if (!text || typeof text !== 'string') return text;
  let s = text;
  if (en) {
    s = s
      .replace(/\s*·\s*press\s+F9[^)]*/gi, '')
      .replace(/press\s+F9[^)]*/gi, '')
      .replace(/\s*\(B\/N\/C\/K[^)]*\)/gi, '')
      .replace(/\s*\(right-click[^)]*\)/gi, ' (tap Cancel to exit)')
      .replace(/\s*\(PRESS\s*`[^)]*\)/gi, ' · Tap to Resume')
      .replace(/Click a seat to focus base,\s*Space for combat/gi, 'Tap Roster for base · Combat to jump')
      .replace(/double-press/gi, 'double-tap')
      .replace(/right-click/gi, 'tap')
      .replace(/left-click/gi, 'tap')
      .replace(/\bpress\s+\[T\]|\bpress\s+T\b/g, 'tap Surge')
      .replace(/\bpress\s+\[D\]|\bpress\s+D\b/g, 'tap Deploy')
      .replace(/\bpress\s+\[L\]|\bpress\s+L\b/g, 'tap Auto-Place')
      .replace(/\bpress\s+\[U\]|\bpress\s+U\b/g, 'tap Rally')
      .replace(/\bpress\s+\[W\]|\bpress\s+W\b/g, 'tap Ult')
      .replace(/\bpress\s+\[V\]|\bpress\s+V\b/g, 'tap Superweapon')
      .replace(/\bpress\s+\[?Tab\]?\b/gi, 'tap Nova')
      .replace(/\bpress\s+\[I\]|\bpress\s+I\b/g, 'tap Base')
      .replace(/\bpress\s+\[?`\]?/gi, 'tap 0.25×')
      .replace(/\s*\[(?:Shift\+)?(?:Alt\+)?(?:F[1-9]|Tab|Esc|Space|[A-Z`])\]/g, '')
      .replace(/\s{2,}/g, ' ');
  } else {
    s = s
      .replace(/，按\s*F9\s*随时快存/g, '')
      .replace(/按\s*F9\s*随时快存/g, '')
      .replace(/（B\/N\/C\/K[^）]*）/g, '')
      .replace(/（右键\/?Esc\s*取消）/g, '（点顶部「取消」退出）')
      .replace(/（右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（可按右键取消）/g, '（点顶部「取消」退出）')
      .replace(/（V\s*键发射）/g, '（点右下角超武发射）')
      .replace(/（I\s*键定位矿车）/g, '')
      .replace(/（[PM]\s*继续）/g, '（轻点继续）')
      .replace(/（按\s*`?\s*退出）/g, ' · 轻点恢复')
      .replace(/按\s*`?\s*退出/g, '轻点横幅退出')
      .replace(/按\s*T\s*键?/g, '点右侧「狂热」')
      .replace(/按\s*L\s*键?/g, '点顶部「自动放」')
      .replace(/按\s*\[?D\]?\s*键?/g, '点底部「展开/架设」')
      .replace(/按\s*W\s*释放/g, '选中后点底部「大招」释放')
      .replace(/按\s*\[?W\]?\s*/g, '点底部「大招」')
      .replace(/按\s*U\s*集结进圈/g, '点底部「集结」进圈')
      .replace(/按\s*U\s*集结部队/g, '点底部「集结」部队')
      .replace(/按\s*U\s*键?/g, '点底部「倒车」')
      .replace(/按\s*S\s*键?/g, '点底部「停止」')
      .replace(/按\s*Tab\s*选点释放/g, '点底部「裂变」选点释放')
      .replace(/点席位定位基地，空格跳转交战区/g, '点底部「战况」看席位，「激战」跳交战区')
      .replace(/空格跳转交战区/g, '点右侧「战况」跳转交战区')
      .replace(/空格/g, '点右侧「战况」')
      .replace(/右键/g, '轻点')
      .replace(/左键/g, '轻点')
      .replace(/鼠标/g, '手指');
  }
  return s.trim();
}

export function buildMobileHelpHtml(en, isRift = false) {
  if (en) {
    return `<div class="help-title">Touch Commander Guide <button id="closeHelp" class="help-key">Close ×</button></div>
      <div class="help-tips"><b>1. Camera &amp; Instant Orders</b><br>
      • <b>1-Finger Swipe</b>: Smooth pan with inertia glide (tap to brake)<br>
      • <b>2-Finger Pinch / Twist</b>: Smooth zoom, pan &amp; camera rotation<br>
      • <b>Tap Friendly</b>: Select unit (<b>Double-Tap</b> selects all same-type on screen)<br>
      • <b>Tap Enemy / Ground</b>: Instant Attack / Move / Harvest (zero delay!)<br>
      • <b>Hold 0.5s</b>: Force Attack-Move · Tap Minimap while aiming to cast anywhere</div>
      <div class="help-tips"><b>2. Effortless Multi-Unit Selection &amp; Groups</b><br>
      • <b>Hold 0.2s &amp; Drag</b> anywhere: Freehand box-select with live unit count!<br>
      • <b>Left Rail [VIEW / ARMY / BOX / +ADD]</b>: 1-tap screen/army select or additive multi-tap<br>
      • <b>Thumb Groups [1 / 2 / 3]</b>: Long-press to bind squad · Tap to select · Double-tap to jump<br>
      • <b>Unit Type Chips</b>: Tap chips above the bottom bar to filter tanks/prism/infantry</div>
      <div class="help-tips"><b>3. Build Drawer &amp; Smart Placement</b><br>
      • Tap bottom-right <b>Build</b> (ring shows live progress); toggle <b>×1 / ×5</b> for fast unit batching; tap <b>−</b> on queued cards to cancel; <b>Long-press</b> any card for stats.<br>
      • When a building is ready, drag terrain (footprint offsets above your finger!) or tap <b>⚡ Auto-Place</b>.</div>
      <div id="riftHelp" class="help-tips"${isRift ? '' : ' hidden'}><b>4. Star Rift Capture Mode</b><br>
      • Tap bottom deck <b>Pilot / Blink / Field / Nova / Rally</b> to control Falcon &amp; rush the active Star Core (first to 75 pts wins).<br>
      • While aiming <b>Blink / Nova</b>, tap anywhere on the map or top-right Mini Radar to cast.</div>`;
  }
  return `<div class="help-title">手机触控指挥手册 <button id="closeHelp" class="help-key">关闭 ×</button></div>
    <div class="help-tips"><b>一、丝滑镜头与一触即攻</b><br>
    • <b>单指拖动</b>：带阻尼惯性滑屏，轻触立刻刹停<br>
    • <b>双指捏合 / 扭转</b>：流畅缩放、拖屏与旋转视角<br>
    • <b>轻点友军</b>：选中单位（<b>双击</b>全选同屏同兵种）<br>
    • <b>轻点敌军 / 空地</b>：零延迟立刻集火进攻 / 移动 / 采矿<br>
    • <b>原地长按 0.5 秒</b>：攻击移动 · 瞄准技能/超武时可直接点右上角小地图施放</div>
    <div class="help-tips"><b>二、轻松群选与 3 槽拇指编队</b><br>
    • <b>长按 0.2 秒亮青环后拖动</b>：任意位置自由拉框，框顶实时显示已框人数！<br>
    • <b>左侧「屏内 / 全军 / 框选 / +加选」</b>：一键统帅屏内或全图部队，+加选支持累加点选<br>
    • <b>拇指编队 ① ② ③</b>：选好兵后<b>长按绑定</b>、<b>轻点选中</b>、<b>双击直跳前线</b><br>
    • <b>底部兵种标签</b>：混选时一指筛选坦克 / 光棱 / 步兵</div>
    <div class="help-tips"><b>三、抽屉建造与防遮挡放置</b><br>
    • 右下角<b>「建造」</b>外圈实时显示建造进度；抽屉内可切 <b>×1 / ×5</b> 批量造兵、点卡片 <b>−</b> 撤单、<b>长按卡片</b>看兵种属性克制。<br>
    • 建筑完工自动收起抽屉：支持<b>顶部「⚡ 就近自动放」</b>或手指拖动绿地放置（虚影自动上移防手指遮挡）。</div>
    <div id="riftHelp" class="help-tips"${isRift ? '' : ' hidden'}><b>四、星核争夺触控要领</b><br>
    • 点底部甲板<b>「白隼 / 折跃 / 力场 / 裂变 / 集结」</b>操控英雄并调动地面部队独占星核（先到 75 分获胜）。<br>
    • 瞄准<b>折跃 / 裂变</b>时可直接轻点战场或右上角小地图远距释放。</div>`;
}

export function buildItemInfoHtml(item, w, en, readOnly = false) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return '';
  const name = locItemName(item, def.name || item, en);
  const wep = def.weapon ? WEAPONS[def.weapon] : null;
  const stats = [];
  if (def.cost != null) stats.push(`<span>${en ? 'Cost' : '造价'} <b>$${def.cost}</b></span>`);
  if (def.hp) stats.push(`<span>${en ? 'HP' : '耐久'} <b>${def.hp}</b></span>`);
  if (def.armor) stats.push(`<span>${en ? 'Armor' : '护甲'} <b>${locArmor(def.armor, en)}</b></span>`);
  if (def.power) stats.push(`<span>${en ? 'Power' : '电力'} <b>${def.power > 0 ? `+${def.power}` : def.power}⚡</b></span>`);
  if (wep) {
    const burst = wep.burst || 1;
    const dps = Math.round(((wep.dmg * burst) / Math.max(1, wep.cooldown || 20)) * TICK_RATE);
    stats.push(`<span>${en ? 'DPS / Range' : '火力 / 射程'} <b>${dps} / ${wep.range}</b></span>`);
    if (wep.canAir || wep.airOnly) stats.push(`<span>${en ? 'Anti-Air' : '对空'} <b>★ ${en ? 'YES' : '强对空'}</b></span>`);
  }
  if (def.buildTime) stats.push(`<span>${en ? 'Time' : '耗时'} <b>${def.buildTime.toFixed(1)}s</b></span>`);
  const desc = UPGRADES[item]
    ? locUpgradeDesc(item, def.desc || '', en)
    : (def.fly ? (en ? 'Air unit — bypasses terrain & cliffs' : '空中单位 · 无视地形与悬崖')
      : def.stealth ? (en ? 'Stealth unit — invisible until close or scanned' : '隐形突袭 · 远距隐身伏击')
      : def.capture ? (en ? 'Captures structures, repairs vehicles & hijacks disabled armor' : '可占领建筑、前线焊修、排雷与劫持残血敌坦')
      : def.harvester ? (en ? 'Auto-mines ore veins and returns to Refinery' : '自动开采矿脉并回精炼厂变现')
      : (BUILDINGS[item]?.produces ? (en ? 'Production structure — expands build speed' : '生产设施 · 多座并联加速造兵') : ''));
  const me = w?.localSide;
  const queued = !readOnly && me ? (w.buildingsOf(me).reduce((s, b) => s + (b.queue || []).filter(q => q === item).length, 0)) : 0;
  const prodStatus = (!readOnly && me && typeof w?.canProduce === 'function') ? w.canProduce(me, item) : { ok: true };
  const locked = !prodStatus.ok && !prodStatus.insufficientFunds;
  const lowFunds = !prodStatus.ok && !!prodStatus.insufficientFunds;
  const missingDef = prodStatus.missing ? (BUILDINGS[prodStatus.missing] || UPGRADES[prodStatus.missing] || UNITS[prodStatus.missing]) : null;
  const missingName = prodStatus.missing ? locItemName(prodStatus.missing, missingDef?.name || prodStatus.missing, en) : '';
  const buildLbl = locked
    ? (missingName ? (en ? `🔒 Need ${missingName}` : `🔒 需先建${missingName}`) : (en ? '🔒 Locked' : '🔒 未解锁'))
    : lowFunds
      ? (en ? '💰 Low Credits' : '💰 军费不足')
      : (en ? '+ Queue' : '+ 立即建造');
  const actsHtml = readOnly
    ? `<div class="mui-acts"><button type="button" class="mui-cancel" data-mui="close">${en ? 'Close' : '关闭'}</button></div>`
    : `<div class="mui-acts">
      <button type="button" class="mui-build${!prodStatus.ok ? ' dim' : ''}" data-mui="build" data-item="${item}"${!prodStatus.ok ? ' disabled' : ''}>${buildLbl}</button>
      ${queued > 0 ? `<button type="button" class="mui-cancel" data-mui="cancel" data-item="${item}">${en ? `− Cancel (${queued})` : `− 取消排队 (${queued})`}</button>` : ''}
    </div>`;
  return `<div class="mui-head"><b>${name}</b><button type="button" data-mui="close">✕</button></div>
    <div class="mui-stats">${stats.join('')}</div>
    ${desc ? `<p class="mui-desc">${desc}</p>` : ''}
    ${actsHtml}`;
}

export function computeBestProdProgress(world, me) {
  let best = 0;
  for (const b of world.buildingsOf(me)) {
    const item = b.queue?.[0];
    if (!item) continue;
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    const total = def ? buildTicks(def) : 0;
    if (!total) continue;
    const pct = Math.max(0, Math.min(100, ((b.progress || 0) / total) * 100));
    if (pct > best) best = pct;
  }
  return best;
}

export function buildMobileInspectCard(world, ent, en = false) {
  if (!world || !ent || ent.dead) return null;
  const hc = buildHoverCardData(world, ent, en);
  if (!hc) return null;
  const tone = ent.side === 'neutral'
    ? 'neutral'
    : (world.allied?.(world.localSide, ent.side) ? 'ally' : 'enemy');
  const tagTexts = (hc.tags || []).slice(0, 2).map(t => t?.text).filter(Boolean);
  const note = hc.note ? sanitizeMobilePrompt(hc.note, en) : '';
  const meta = [hc.relLabel, hc.hpText, ...tagTexts, note].filter(Boolean).join(' · ');
  return {
    title: hc.name || ent.type || '',
    tone,
    hpPct: hc.hpPct ?? 100,
    meta,
  };
}

export function buildMobileCommandButtons({
  w, input, selUnits, selBlds, idleCombatCount = 0, en = false, sellArmedUntil = 0, sellArmedKey = '', nowMs = 0,
}) {
  const isRift = !!w?.rift;
  const buttons = [];

  if (selUnits.length > 0) {
    const hasWeapon = selUnits.some(u => !!u.weapon);
    const hasArmor = selUnits.some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
    const hasSmoke = selUnits.some(u => UNIT_SKILLS.smoke?.units?.includes(u.type));
    const heroes = selUnits.filter(u => HERO_SKILLS[u.type]);
    const loadedTransports = selUnits.filter(u => UNITS[u.type]?.transportCap && (u.cargo?.length || 0) > 0);
    const siegeUnits = selUnits.filter(u => UNIT_SKILLS.siege.units.includes(u.type));
    const engUnits = selUnits.filter(u => isEngineer(u));
    const hasMcv = selUnits.some(u => u.type === 'mcv');
    const deployable = hasMcv || selUnits.some(u => isHarvester(u) && (u.load || 0) > 0)
      || loadedTransports.length > 0 || siegeUnits.length > 0 || engUnits.length > 0;
    let deployLbl = en ? 'Deploy' : '展开';
    let deployCls = 'ready';
    if (loadedTransports.length > 0 && !hasMcv) {
      const cargoN = loadedTransports.reduce((s, u) => s + (u.cargo?.length || 0), 0);
      deployLbl = en ? `Unload ${cargoN}` : `卸员 ${cargoN}`;
    } else if (siegeUnits.length > 0 && !hasMcv) {
      const allSieged = siegeUnits.every(u => u.sieged);
      deployLbl = allSieged ? (en ? 'Pack' : '收起') : (en ? 'Siege' : '架设');
    } else if (engUnits.length > 0 && !hasMcv) {
      const minMineCd = Math.min(...engUnits.map(u => u.mineCd || 0));
      if (minMineCd > 0) {
        deployLbl = `${Math.ceil(minMineCd / TICK_RATE)}s`;
        deployCls = 'dim';
      } else {
        deployLbl = en ? 'Mine' : '埋雷';
      }
    } else if (selUnits.every(u => isHarvester(u))) {
      deployLbl = en ? 'Return' : '返矿';
    }
    const hasWounded = selUnits.some(u => u.hp < u.maxHp * 0.65);
    const isHolding = selUnits.some(u => u.order?.type === 'hold');

    if (hasWeapon) {
      buttons.push({ id: 'attackmove', icon: '🎯', lbl: en ? 'A-Move' : '攻移', cls: input?.attackMove ? 'active danger' : '' });
    }
    if (heroes.length) {
      const minCd = Math.min(...heroes.map(u => u.skillCd || 0));
      const cdStr = minCd > 0 ? `${Math.ceil(minCd / TICK_RATE)}s` : (en ? 'ULT' : '大招');
      buttons.push({ id: 'hero', icon: '⚡', lbl: cdStr, cls: minCd <= 0 ? 'ready' : 'dim' });
    }
    if (deployable) buttons.push({ id: 'deploy', icon: '⚙', lbl: deployLbl, cls: deployCls });
    if (hasSmoke) {
      const cd = Math.min(...selUnits.filter(u => UNIT_SKILLS.smoke?.units?.includes(u.type)).map(u => u.smokeCd || 0));
      buttons.push({ id: 'smoke', icon: '🌫', lbl: cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : (en ? 'Smoke' : '烟幕'), cls: cd <= 0 ? 'ready' : 'dim' });
    }
    if (hasWounded || hasWeapon) {
      buttons.push({ id: 'retreat', icon: '🩹', lbl: en ? 'Heal' : '撤修', cls: hasWounded ? 'pulse' : '' });
    }
    buttons.push({ id: 'scatter', icon: '💨', lbl: en ? 'Scatter' : '散兵', cls: '' });
    buttons.push({ id: 'stop', icon: '⏹', lbl: en ? 'Stop' : '停', cls: '' });
    if (hasWeapon && !isRift) {
      buttons.push({ id: 'hold', icon: '🛡', lbl: isHolding ? (en ? 'Guard' : '警戒') : (en ? 'Hold' : '固守'), cls: isHolding ? 'active' : '' });
      buttons.push({ id: 'patrol', icon: '🔄', lbl: en ? 'Patrol' : '巡逻', cls: input?.patrolMode ? 'active' : '' });
    }
    if (hasArmor && !isRift) {
      buttons.push({ id: 'reverse', icon: '↩', lbl: en ? 'Rev' : '倒车', cls: input?.reverseMode ? 'active' : '' });
    }
    buttons.push({ id: 'clear', icon: '✕', lbl: String(selUnits.length), cls: 'clear' });
  } else if (selBlds.length > 0) {
    const damaged = selBlds.some(b => b.hp < b.maxHp - 0.5);
    const hasGarrison = selBlds.some(b => (b.garrison?.length || 0) > 0);
    const canPackYard = !isRift && selBlds.some(b => isCommandHub(b));
    const hasProd = selBlds.some(b => (BUILDINGS[b.type]?.produces || isCommandHub(b)) && ((b.queue?.length || 0) > 0 || !!b.prodPaused));
    const isUnitProd = selBlds.some(b => b.type === 'barracks' || b.type === 'factory');
    const hasRally = selBlds.some(b => !!b.rally);
    const canPower = selBlds.some(b => !isCommandHub(b) && (BUILDINGS[b.type]?.power || 0) < 0);
    const sellable = selBlds.some(b => !BUILDINGS[b.type]?.neutral);
    const sellKey = selBlds.filter(b => !BUILDINGS[b.type]?.neutral).map(b => b.id).sort((a, b) => a - b).join(',');
    const sellArmed = sellable && nowMs <= sellArmedUntil && sellArmedKey === sellKey;

    if (hasGarrison) buttons.push({ id: 'evacuate', icon: '🚪', lbl: en ? 'Evac' : '撤兵', cls: 'ready' });
    if (canPackYard) buttons.push({ id: 'pack', icon: '🚛', lbl: en ? 'Pack' : '收车', cls: 'ready' });
    if (!selBlds.every(b => BUILDINGS[b.type]?.neutral)) {
      buttons.push({ id: 'repair', icon: '🔧', lbl: en ? 'Repair' : '维修', cls: selBlds.some(b => b.repairSelf) ? 'active' : (damaged ? 'pulse' : '') });
    }
    if (isUnitProd) {
      buttons.push({ id: 'arally', icon: '⚔', lbl: en ? 'A-Rally' : '攻集结', cls: input?.attackMove ? 'active danger' : '' });
      if (hasRally) buttons.push({ id: 'clearrally', icon: '⚑', lbl: en ? 'ClrRally' : '清集结', cls: '' });
    }
    if (hasProd) buttons.push({ id: 'holdprod', icon: '⏸', lbl: en ? 'Hold' : '暂挂', cls: selBlds.some(b => b.prodPaused) ? 'active' : '' });
    if (isUnitProd) buttons.push({ id: 'loop', icon: '🔁', lbl: en ? 'Loop' : '循环', cls: selBlds.some(b => b.repeatLoop) ? 'active' : '' });
    if (canPower) buttons.push({ id: 'power', icon: '⚡', lbl: selBlds.some(b => b.poweredOff) ? (en ? 'Power ON' : '通电') : (en ? 'Power' : '断电'), cls: selBlds.some(b => b.poweredOff) ? 'pulse' : '' });
    if (sellable) buttons.push({ id: 'sell', icon: '💰', lbl: sellArmed ? (en ? 'Confirm!' : '确认变卖!') : (en ? 'Sell' : '变卖'), cls: sellArmed ? 'danger pulse' : 'danger' });
    buttons.push({ id: 'clear', icon: '✕', lbl: en ? 'Done' : '取消', cls: 'clear' });
  } else if (!isRift && idleCombatCount > 0) {
    buttons.push({ id: 'idle', icon: '⭐', lbl: en ? `Idle ${idleCombatCount}` : `闲兵 ${idleCombatCount}`, cls: 'idle-pill' });
  }
  return buttons;
}

export function buildMobilePowerPills(w, me, en, { paused = false } = {}) {
  if (!w || w.rift || w.observing || w.replaying || w.winner) return [];
  const pills = [];
  const rw = w.rewardsBySide?.[me] || w.rewards;
  const surgePct = Math.min(100, Math.max(0, Math.floor(rw?.surge ?? 0)));
  const surgeActive = (rw?.surgeActiveUntil || 0) > w.tickCount;
  if (surgeActive) {
    const rem = Math.max(1, Math.ceil(((rw.surgeActiveUntil || 0) - w.tickCount) / TICK_RATE));
    pills.push({ id: 'surge', icon: '🔥', lbl: en ? `SURGE ${rem}s` : `狂热 ${rem}s`, cls: 'cooling surge active', cooling: true });
  } else if (surgePct >= 100) {
    pills.push({ id: 'surge', icon: '🔥', lbl: en ? 'SURGE!' : '战术狂热!', cls: 'ready pulse surge' });
  } else {
    pills.push({ id: 'surge', icon: '🔥', lbl: `${surgePct}%`, cls: 'cooling surge-charge', cooling: true });
  }
  const docSt = getDoctrineProtocol(w, me);
  if (docSt && !paused) {
    const dLbl = en ? docSt.spec.shortEn.split(/\s+/)[0].slice(0, 7) : docSt.spec.shortZh.slice(0, 4);
    if (docSt.ready && docSt.activeTicks <= 0) {
      pills.push({ id: 'doctrine', icon: docSt.spec.icon || '💎', lbl: dLbl, cls: 'ready doctrine' });
    } else {
      const sec = Math.max(1, Math.ceil((docSt.activeTicks > 0 ? docSt.activeTicks : (docSt.cdTicks || 0)) / TICK_RATE));
      pills.push({ id: 'doctrine', icon: docSt.spec.icon || '💎', lbl: `${sec}s`, cls: 'cooling doctrine', cooling: true });
    }
  }
  const powers = factionPowers(w.sides?.[me]?.faction || 'player') || [];
  powers.forEach((p, idx) => {
    const st = canCastPower(w, me, p.id);
    const shortName = en
      ? (SHORT_EN_POWER[p.id] || locPower(p, true).name.split(/\s+/)[0].slice(0, 6))
      : p.name.slice(0, 3);
    if (st?.ok) {
      pills.push({ id: `power:${idx}`, icon: '⚡', lbl: shortName, cls: 'ready' });
    } else if (st?.cd > 0) {
      pills.push({ id: `power:${idx}`, icon: '⚡', lbl: `${Math.ceil(st.cd / TICK_RATE)}s`, cls: 'cooling', cooling: true });
    }
  });
  return pills;
}
