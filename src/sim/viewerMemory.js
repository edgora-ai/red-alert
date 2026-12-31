// Red Alert L4 Persistent Viewer Memory & Preference Learning Engine (Pure Isomorphic JS — Zero DOM/fs/Math.random)
// Remembers every follower's loyalty tier, favorite faction, favorite unit, chaos-vs-order taste,
// prediction streaks, sponsored-unit kills, and viewer-vs-viewer rivalries across matches.

import { UNITS } from '../config.js';

export const VIEWER_LOYALTY_TIERS = [
  { level: 1, minPts: 0,   zh: '新兵粉',   en: 'Recruit Fan',   icon: '🔹', vetBonus: 0 },
  { level: 2, minPts: 40,  zh: '铁杆粉',   en: 'Core Fan',      icon: '⚡', vetBonus: 0 },
  { level: 3, minPts: 120, zh: '战区老兵', en: 'Theater Vet',   icon: '★',  vetBonus: 0 },
  { level: 4, minPts: 260, zh: '荣誉将官', en: 'Honor Officer', icon: '✦',  vetBonus: 1 },
  { level: 5, minPts: 500, zh: '传奇金主', en: 'Legend Patron', icon: '👑', vetBonus: 1 },
];

// Natural Chinese + English danmaku aliases -> canonical unit key
export const VIEWER_UNIT_ALIASES = {
  '光棱': 'prism', '光棱坦克': 'prism', prism: 'prism',
  '泰坦': 'titan', '泰坦机甲': 'titan', '机甲': 'titan', titan: 'titan',
  '天启': 'apoc', '天启重坦': 'apoc', apoc: 'apoc', apocalypse: 'apoc',
  '基洛夫': 'kirov', '飞艇': 'kirov', kirov: 'kirov',
  '航母': 'carrier', '陨星': 'carrier', '陨星航母': 'carrier', carrier: 'carrier',
  '炮艇': 'gunship', '晨曦': 'gunship', '晨曦炮艇': 'gunship', gunship: 'gunship',
  '暴君': 'tyrant', '暴君重坦': 'tyrant', tyrant: 'tyrant',
  '猎豹': 'cheetah', '主战': 'cheetah', cheetah: 'cheetah',
  '幻影': 'mirage', '幻影坦克': 'mirage', mirage: 'mirage',
  '极光': 'aurora', '极光重坦': 'aurora', aurora: 'aurora',
  '蜘蛛': 'terror_drone', '恐怖蜘蛛': 'terror_drone', '自爆蜘蛛': 'terror_drone', spider: 'terror_drone', terror_drone: 'terror_drone',
  '磁暴': 'tesla_trooper', '磁暴步兵': 'tesla_trooper', tesla: 'tesla_trooper', tesla_trooper: 'tesla_trooper',
  '喷火': 'flamer', '喷火兵': 'flamer', flamer: 'flamer',
  '狙击': 'sniper', '狙击手': 'sniper', sniper: 'sniper',
  '防空': 'hunter', '猎手': 'hunter', hunter: 'hunter',
  '火箭炮': 'mlrs', mlrs: 'mlrs',
  '长剑': 'longsword', longsword: 'longsword',
  '无人机': 'reaper', '死神': 'reaper', reaper: 'reaper',
  '幽灵': 'ghost', ghost: 'ghost',
  '工程': 'engineer', '工程师': 'engineer', engineer: 'engineer',
};

const ALLIED_DROP_POOL = ['cheetah', 'prism', 'aurora', 'mirage', 'hunter', 'longsword', 'reaper', 'ghost', 'titan', 'gunship', 'sniper', 'flamer'];
const SOVIET_DROP_POOL = ['tyrant', 'terror_drone', 'tesla_trooper', 'hunter', 'mlrs', 'apoc', 'kirov', 'carrier', 'flamer'];

const CROSS_FACTION_EQUIV = {
  cheetah: 'tyrant',
  prism: 'tyrant',
  aurora: 'tyrant',
  mirage: 'terror_drone',
  longsword: 'mlrs',
  reaper: 'terror_drone',
  ghost: 'terror_drone',
  titan: 'apoc',
  gunship: 'kirov',
  sniper: 'tesla_trooper',
  tyrant: 'prism',
  terror_drone: 'mirage',
  tesla_trooper: 'sniper',
  mlrs: 'longsword',
  apoc: 'titan',
  kirov: 'gunship',
  carrier: 'gunship',
};

function sanitizeLabel(raw, maxLen = 24, fallback = 'Viewer') {
  const clean = String(raw || '').replace(/[\u0000-\u001f\u007f<>"'&]/g, '').trim().slice(0, maxLen);
  return clean || fallback;
}

export function normalizeViewerId(rawId, name = 'Viewer', platform = 'local') {
  const plat = String(platform || 'local').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'local';
  const cleanId = String(rawId || '').trim();
  // Reject Bilibili privacy-masked uid "0" so distinct anonymous viewers never collide
  if (cleanId && cleanId !== '0') {
    const expectedPrefix = `${plat}:`;
    if (cleanId.startsWith(expectedPrefix) && cleanId.length > expectedPrefix.length) {
      return `${plat}:${cleanId.slice(expectedPrefix.length).replace(/:/g, '_')}`.slice(0, 64);
    }
    // Always enforce verified platform prefix (blocks cross-platform takeover like web sending "bili:10086")
    const stripped = cleanId.replace(/:/g, '_');
    return `${plat}:${stripped}`.slice(0, 64);
  }
  const cleanName = sanitizeLabel(name, 40, 'viewer').toLowerCase().replace(/[:\s]+/g, '_') || 'viewer';
  return `${plat}:${cleanName}`;
}

export function resolveUnitAlias(raw) {
  if (!raw) return null;
  const s = String(raw).slice(0, 120).trim().toLowerCase();
  if (Object.hasOwn(VIEWER_UNIT_ALIASES, s)) return VIEWER_UNIT_ALIASES[s];
  for (const [alias, unitKey] of Object.entries(VIEWER_UNIT_ALIASES)) {
    if (s.includes(alias)) return unitKey;
  }
  return Object.hasOwn(UNITS, s) ? s : null;
}

export function resolveLoyaltyTier(points = 0) {
  let tier = VIEWER_LOYALTY_TIERS[0];
  for (const t of VIEWER_LOYALTY_TIERS) {
    if ((points || 0) >= t.minPts) tier = t;
  }
  return tier;
}

export function adaptUnitForFaction(unitKey, faction = 'player') {
  const pool = faction === 'enemy' ? SOVIET_DROP_POOL : ALLIED_DROP_POOL;
  if (unitKey && pool.includes(unitKey)) return unitKey;
  if (unitKey && CROSS_FACTION_EQUIV[unitKey] && pool.includes(CROSS_FACTION_EQUIV[unitKey])) {
    return CROSS_FACTION_EQUIV[unitKey];
  }
  return faction === 'enemy' ? 'tyrant' : 'prism';
}

export function parseDanmakuPreferences(text = '') {
  const raw = String(text || '').slice(0, 240).trim();
  if (!raw) return {};
  const out = {};
  if (/(^|\s)#?(蓝军|蓝方|蓝|挺蓝|allied|blue)(\s|$|!|！)/i.test(raw)) out.side = 'player';
  else if (/(^|\s)#?(红军|红方|红|挺红|soviet|red)(\s|$|!|！)/i.test(raw)) out.side = 'enemy';
  else if (/(^|\s)#?(混沌|乐子人|中立|chaos|neutral)(\s|$|!|！)/i.test(raw)) out.side = 'neutral';

  if (/#?(整活|天灾|混沌|搞事|chaos)/i.test(raw)) out.style = 'chaos';
  else if (/#?(护航|支援|稳健|保底|order|support)/i.test(raw)) out.style = 'order';

  const favMatch = raw.match(/(?:#最爱|#本命|#fav|#unit)\s*[:：]?\s*([^\s#@]+)/i);
  if (favMatch) {
    const u = resolveUnitAlias(favMatch[1]);
    if (u) out.unit = u;
  } else {
    const maybeUnit = resolveUnitAlias(raw);
    if (maybeUnit && /(喜欢|最爱|本命|要看|来台|空投|drop|love|fav)/i.test(raw)) {
      out.unit = maybeUnit;
    }
  }

  const tagMatch = raw.match(/(?:#称号|#tag)\s*[:：]?\s*([^\r\n#@]{2,14})/i);
  if (tagMatch) out.customTag = sanitizeLabel(tagMatch[1], 14, '');
  return out;
}

function createEmptyProfile(viewerId, name = 'Viewer', platform = 'local', now = 0) {
  return {
    viewerId,
    name: sanitizeLabel(name, 24, 'Viewer'),
    platform: String(platform || 'local').trim().replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'local',
    followed: false,
    followedAt: 0,
    firstSeenAt: now,
    lastSeenAt: now,
    loyaltyPoints: 0,
    loyaltyLevel: 1,
    matchesWatched: 0,
    totalChats: 0,
    totalVotes: 0,
    totalGifts: 0,
    totalUnitsSpawned: 0,
    totalKillsByMyUnits: 0,
    bestUnitKills: 0,
    mvpCount: 0,
    predictionWins: 0,
    predictionLosses: 0,
    predictionStreak: 0,
    bestPredictionStreak: 0,
    explicitFaction: null, // 'player' | 'enemy' | 'neutral' | null
    factionScores: { player: 0, enemy: 0, neutral: 0 },
    favoriteFaction: 'neutral',
    explicitUnit: null,
    unitCounts: {},
    favoriteUnit: null,
    chaosScore: 0,
    orderScore: 0,
    chaosStyle: 'balanced', // 'chaos' | 'order' | 'balanced'
    customTag: '',
    rivals: {}, // otherViewerId -> { name, kills, deaths }
  };
}

function recomputeDerived(p) {
  const tier = resolveLoyaltyTier(p.loyaltyPoints);
  p.loyaltyLevel = tier.level;

  if (p.explicitFaction) {
    p.favoriteFaction = p.explicitFaction;
  } else {
    const fs = p.factionScores || { player: 0, enemy: 0, neutral: 0 };
    if ((fs.player || 0) === 0 && (fs.enemy || 0) === 0) {
      p.favoriteFaction = 'neutral';
    } else if ((fs.player || 0) >= (fs.enemy || 0) + 1) {
      p.favoriteFaction = 'player';
    } else if ((fs.enemy || 0) >= (fs.player || 0) + 1) {
      p.favoriteFaction = 'enemy';
    } else {
      p.favoriteFaction = (fs.player || 0) >= (fs.enemy || 0) ? 'player' : 'enemy';
    }
  }

  if (p.explicitUnit && UNITS[p.explicitUnit]) {
    p.favoriteUnit = p.explicitUnit;
  } else {
    let bestU = null, bestC = 0;
    for (const [u, c] of Object.entries(p.unitCounts || {})) {
      if (c > bestC || (c === bestC && bestU && u < bestU)) {
        bestC = c;
        bestU = u;
      }
    }
    p.favoriteUnit = bestU;
  }

  const cs = p.chaosScore || 0;
  const os = p.orderScore || 0;
  if (cs >= os + 2) p.chaosStyle = 'chaos';
  else if (os >= cs + 2) p.chaosStyle = 'order';
  else p.chaosStyle = 'balanced';
}

export function formatViewerBadge(profile, en = false) {
  if (!profile) return '';
  const tier = resolveLoyaltyTier(profile.loyaltyPoints);
  const facZh = profile.favoriteFaction === 'player' ? '蓝军控' : profile.favoriteFaction === 'enemy' ? '红军控' : '乐子人';
  const facEn = profile.favoriteFaction === 'player' ? 'Allied Fan' : profile.favoriteFaction === 'enemy' ? 'Soviet Fan' : 'Chaos Fan';
  const uNameZh = profile.favoriteUnit ? (UNITS[profile.favoriteUnit]?.name || profile.favoriteUnit) : '';
  const uNameEn = profile.favoriteUnit ? profile.favoriteUnit.toUpperCase() : '';
  const parts = [`${tier.icon}Lv${tier.level}`];
  if (profile.customTag) parts.push(profile.customTag);
  else parts.push(en ? facEn : facZh);
  if (uNameZh) parts.push(en ? `Fav:${uNameEn}` : `本命${uNameZh}`);
  if ((profile.predictionStreak || 0) >= 2) {
    parts.push(en ? `${profile.predictionStreak}W Streak` : `押宝${profile.predictionStreak}连红`);
  }
  return parts.join('·');
}

export function createViewerMemoryStore(initial = null, { maxProfiles = 2000 } = {}) {
  const MAX_PROFILES = Math.max(8, Math.floor(Number(maxProfiles) || 2000));
  const MAX_RIVALS = 32;
  const profiles = new Map();

  function evictIfOverCap() {
    if (profiles.size < MAX_PROFILES) return;
    let victimKey = null, victimScore = Infinity;
    for (const [k, p] of profiles) {
      const score = (p.followed ? 1e6 : 0) + (p.loyaltyPoints || 0) * 10 + (p.lastSeenAt || 0) * 1e-9;
      if (score < victimScore) { victimScore = score; victimKey = k; }
    }
    if (victimKey) profiles.delete(victimKey);
  }

  function hydrate(data) {
    profiles.clear();
    const list = Array.isArray(data?.viewers) ? data.viewers
      : Array.isArray(data) ? data
        : (data && typeof data === 'object' ? Object.values(data) : []);
    for (const raw of list) {
      if (!raw || !raw.viewerId) continue;
      const base = createEmptyProfile(raw.viewerId, raw.name, raw.platform, raw.firstSeenAt || 0);
      const merged = {
        ...base,
        ...raw,
        factionScores: { player: 0, enemy: 0, neutral: 0, ...(raw.factionScores || {}) },
        unitCounts: { ...(raw.unitCounts || {}) },
        rivals: { ...(raw.rivals || {}) },
      };
      recomputeDerived(merged);
      evictIfOverCap();
      profiles.set(merged.viewerId, merged);
    }
  }

  if (initial) hydrate(initial);

  function ensure({ viewerId, name = 'Viewer', platform = 'local', now = 0 } = {}) {
    const id = normalizeViewerId(viewerId, name, platform);
    const cleanName = sanitizeLabel(name, 24, '');
    let p = profiles.get(id);
    // Seamlessly migrate legacy name-keyed profile (e.g. `bili:阿伟`) when verified numeric UID (`bili:10086`) arrives
    if (!p && viewerId && cleanName) {
      const legacyId = normalizeViewerId(null, cleanName, platform);
      if (legacyId !== id && profiles.has(legacyId)) {
        p = profiles.get(legacyId);
        profiles.delete(legacyId);
        p.viewerId = id;
        profiles.set(id, p);
      }
    }
    if (!p) {
      evictIfOverCap();
      p = createEmptyProfile(id, cleanName || 'Viewer', platform, now);
      profiles.set(id, p);
    } else {
      if (cleanName) p.name = cleanName;
      if (platform) p.platform = String(platform).trim().replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || p.platform;
      p.lastSeenAt = now;
    }
    return p;
  }

  function recordFollow({ viewerId, name, platform = 'local', now = 0 } = {}) {
    const p = ensure({ viewerId, name, platform, now });
    const wasFollowed = p.followed;
    p.followed = true;
    if (!p.followedAt) p.followedAt = now;
    if (!wasFollowed) p.loyaltyPoints += 25;
    recomputeDerived(p);
    const badgeZh = formatViewerBadge(p, false);
    const badgeEn = formatViewerBadge(p, true);
    const greetingZh = wasFollowed
      ? `欢迎老粉「@${p.name}」（${badgeZh}）重返直播间！`
      : `感谢新关注「@${p.name}」加入战区指挥部！发 #蓝/#红 与 #最爱 光棱 即可定制你的专属冠名部队！`;
    const greetingEn = wasFollowed
      ? `Welcome back VIP @${p.name} (${badgeEn})!`
      : `Thanks @${p.name} for following! Type #blue/#red and #fav prism to set your signature unit!`;
    return { profile: { ...p }, isReturningFollower: wasFollowed, greetingZh, greetingEn };
  }

  function recordPreference({ viewerId, name, platform = 'local', text = '', side = null, unit = null, style = null, customTag = null, followed = false, awardPoints = true, now = 0 } = {}) {
    const p = ensure({ viewerId, name, platform, now });
    if (followed && !p.followed) {
      p.followed = true;
      p.followedAt = now;
      p.loyaltyPoints += 25;
    }
    p.totalChats += 1;
    if (awardPoints) p.loyaltyPoints += 2;
    const parsed = parseDanmakuPreferences(text);
    const effSide = side || parsed.side || null;
    const effUnit = resolveUnitAlias(unit) || parsed.unit || null;
    const effStyle = style || parsed.style || null;
    const effTag = sanitizeLabel(customTag != null ? customTag : '', 14, '') || parsed.customTag || '';

    const changed = [];
    if (effSide && ['player', 'enemy', 'neutral'].includes(effSide)) {
      p.explicitFaction = effSide;
      p.factionScores[effSide] = (p.factionScores[effSide] || 0) + 3;
      changed.push(`faction:${effSide}`);
    }
    if (effUnit && UNITS[effUnit]) {
      p.explicitUnit = effUnit;
      p.unitCounts[effUnit] = (p.unitCounts[effUnit] || 0) + 2;
      changed.push(`unit:${effUnit}`);
    }
    if (effStyle === 'chaos') {
      p.chaosScore += 3;
      changed.push('style:chaos');
    } else if (effStyle === 'order') {
      p.orderScore += 3;
      changed.push('style:order');
    }
    if (effTag) {
      p.customTag = effTag;
      changed.push(`tag:${effTag}`);
    }
    recomputeDerived(p);
    return { profile: { ...p }, changed };
  }

  function recordVote({ viewerId, name, platform = 'local', choiceId = '', isChaos = false, awardPoints = true, now = 0 } = {}) {
    const p = ensure({ viewerId, name, platform, now });
    if (awardPoints) {
      p.totalVotes += 1;
      p.loyaltyPoints += 6;
      if (isChaos) p.chaosScore += 2;
      else p.orderScore += 2;
    }
    recomputeDerived(p);
    return { profile: { ...p }, choiceId };
  }

  function recordPrediction({ viewerId, name, platform = 'local', side = 'player', faction = null, awardPoints = true, now = 0 } = {}) {
    const p = ensure({ viewerId, name, platform, now });
    const normSide = String(side || 'player').slice(0, 24);
    const facKey = faction === 'enemy' || normSide === 'enemy' ? 'enemy' : 'player';
    if (awardPoints) {
      p.factionScores[facKey] = (p.factionScores[facKey] || 0) + 2;
      p.loyaltyPoints += 5;
    }
    recomputeDerived(p);
    return { profile: { ...p }, side: normSide };
  }

  function settlePredictions(winnerTest, predictions = []) {
    const isWin = typeof winnerTest === 'function'
      ? winnerTest
      : (side => !!winnerTest && winnerTest !== 'draw' && side === winnerTest);
    const isDraw = winnerTest === 'draw' || !winnerTest;
    const winners = [];
    const losers = [];
    for (const entry of predictions) {
      if (!entry?.viewerId || !entry?.side) continue;
      const p = profiles.get(entry.viewerId);
      if (!p) continue;
      if (!isDraw && isWin(entry.side)) {
        p.predictionWins += 1;
        p.predictionStreak += 1;
        p.bestPredictionStreak = Math.max(p.bestPredictionStreak || 0, p.predictionStreak);
        p.loyaltyPoints += 20 + Math.min(30, p.predictionStreak * 5);
        recomputeDerived(p);
        winners.push({ viewerId: p.viewerId, name: p.name, streak: p.predictionStreak, loyaltyLevel: p.loyaltyLevel });
      } else if (!isDraw) {
        p.predictionLosses += 1;
        p.predictionStreak = 0;
        recomputeDerived(p);
        losers.push({ viewerId: p.viewerId, name: p.name });
      }
    }
    winners.sort((a, b) => b.streak - a.streak || b.loyaltyLevel - a.loyaltyLevel);
    return { winners, losers, topPredictor: winners[0] || null };
  }

  function recordUnitDrop({ viewerId, name, platform = 'local', side = 'player', unitType = 'prism', giftValue = 0, now = 0 } = {}) {
    const p = ensure({ viewerId, name, platform, now });
    const normSide = side === 'enemy' ? 'enemy' : 'player';
    p.factionScores[normSide] = (p.factionScores[normSide] || 0) + 3;
    if (unitType && UNITS[unitType]) {
      p.unitCounts[unitType] = (p.unitCounts[unitType] || 0) + 1;
    }
    p.totalUnitsSpawned += 1;
    const gv = Math.max(0, Number(giftValue) || 0);
    p.totalGifts += gv;
    p.loyaltyPoints += 15 + Math.min(120, Math.round(gv * 2));
    recomputeDerived(p);
    return { profile: { ...p } };
  }

  function recordUnitKill({ killerViewerId = null, victimViewerId = null, killerUnitKills = 1 } = {}) {
    let grudge = null;
    if (killerViewerId && profiles.has(killerViewerId)) {
      const kp = profiles.get(killerViewerId);
      kp.totalKillsByMyUnits += 1;
      kp.bestUnitKills = Math.max(kp.bestUnitKills || 0, killerUnitKills || 1);
      kp.loyaltyPoints += 4;
      if (victimViewerId && victimViewerId !== killerViewerId && profiles.has(victimViewerId)) {
        const vp = profiles.get(victimViewerId);
        const touchRival = (owner, key, rivalName) => {
          if (!Object.hasOwn(owner.rivals, key)) {
            const keys = Object.keys(owner.rivals);
            if (keys.length >= MAX_RIVALS) delete owner.rivals[keys[0]];
            owner.rivals[key] = { name: rivalName, kills: 0, deaths: 0 };
          }
          owner.rivals[key].name = rivalName;
          return owner.rivals[key];
        };
        const recK = touchRival(kp, victimViewerId, vp.name);
        recK.kills += 1;
        const recV = touchRival(vp, killerViewerId, kp.name);
        recV.deaths += 1;
        grudge = {
          killerId: killerViewerId,
          killerName: kp.name,
          victimId: victimViewerId,
          victimName: vp.name,
          headToHead: `${recK.kills}:${recK.deaths}`,
        };
      }
      recomputeDerived(kp);
    }
    return grudge;
  }

  function recordMatchEnded({ activeViewerIds = [], mvpViewerId = null } = {}) {
    for (const id of activeViewerIds) {
      const p = profiles.get(id);
      if (!p) continue;
      p.matchesWatched += 1;
      p.loyaltyPoints += 8;
      if (mvpViewerId && id === mvpViewerId) {
        p.mvpCount += 1;
        p.loyaltyPoints += 30;
      }
      recomputeDerived(p);
    }
  }

  function resolvePreferredDrop(viewerId, { requestedSide = null, requestedUnit = null, factionBySide = { player: 'player', enemy: 'enemy' }, fallbackSide = 'player' } = {}) {
    const p = viewerId ? profiles.get(viewerId) : null;
    const prefSide = requestedSide
      || (p?.favoriteFaction === 'player' || p?.favoriteFaction === 'enemy' ? p.favoriteFaction : null)
      || fallbackSide;
    const side = factionBySide[prefSide] ? prefSide : fallbackSide;
    const faction = factionBySide[side] || (side === 'enemy' ? 'enemy' : 'player');
    const rawUnit = resolveUnitAlias(requestedUnit) || p?.favoriteUnit || null;
    const unitType = adaptUnitForFaction(rawUnit, faction);
    const tier = resolveLoyaltyTier(p?.loyaltyPoints || 0);
    const displayName = p?.name || 'Viewer';
    const badgeZh = p ? formatViewerBadge(p, false) : '🔹Lv1';
    const badgeEn = p ? formatViewerBadge(p, true) : '🔹Lv1';
    return {
      side,
      faction,
      unitType,
      vetBonus: tier.vetBonus,
      loyaltyLevel: tier.level,
      usedSavedPreference: !requestedUnit && !!p?.favoriteUnit,
      callsignZh: `@${displayName} · ${UNITS[unitType]?.name || unitType}`,
      callsignEn: `@${displayName} · ${unitType.toUpperCase()}`,
      badgeZh,
      badgeEn,
    };
  }

  function getRoomTastePulse(activeViewerIds = []) {
    const active = activeViewerIds.map(id => profiles.get(id)).filter(Boolean);
    const pool = active.length ? active : [...profiles.values()];
    let blue = 0, red = 0, chaos = 0, order = 0, followers = 0, returningVips = 0;
    const unitTotals = {};
    for (const p of pool) {
      if (p.followed) followers++;
      if (p.followed && p.matchesWatched >= 1) returningVips++;
      if (p.favoriteFaction === 'player') blue++;
      else if (p.favoriteFaction === 'enemy') red++;
      if (p.chaosStyle === 'chaos') chaos++;
      else if (p.chaosStyle === 'order') order++;
      if (p.favoriteUnit) unitTotals[p.favoriteUnit] = (unitTotals[p.favoriteUnit] || 0) + 1;
    }
    const facSum = blue + red;
    const styleSum = chaos + order;
    const topUnits = Object.entries(unitTotals)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([unit, count]) => ({ unit, nameZh: UNITS[unit]?.name || unit, count }));
    return {
      totalKnown: profiles.size,
      activeCount: active.length,
      followers,
      returningVips,
      blueShare: facSum ? Math.round((blue / facSum) * 100) : 50,
      redShare: facSum ? Math.round((red / facSum) * 100) : 50,
      chaosRatio: styleSum ? Math.round((chaos / styleSum) * 100) : 50,
      topUnits,
    };
  }

  function get(viewerId) {
    const p = profiles.get(viewerId);
    return p ? { ...p } : null;
  }

  function list({ sortBy = 'loyalty', limit = 30 } = {}) {
    const arr = [...profiles.values()].map(p => ({ ...p }));
    if (sortBy === 'recent') arr.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    else if (sortBy === 'streak') arr.sort((a, b) => (b.predictionStreak || 0) - (a.predictionStreak || 0) || b.loyaltyPoints - a.loyaltyPoints);
    else arr.sort((a, b) => (b.loyaltyPoints || 0) - (a.loyaltyPoints || 0) || (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    return arr.slice(0, Math.max(1, limit));
  }

  function serialize() {
    return {
      version: 1,
      viewers: [...profiles.values()],
    };
  }

  return {
    ensure,
    get,
    list,
    hydrate,
    serialize,
    recordFollow,
    recordPreference,
    recordVote,
    recordPrediction,
    settlePredictions,
    recordUnitDrop,
    recordUnitKill,
    recordMatchEnded,
    resolvePreferredDrop,
    getRoomTastePulse,
  };
}
