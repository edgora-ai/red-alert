// PR #15 + PR #22 持久化生涯进度、指挥官军功天赋树、每日挑战记录与战区勋章系统（纯数据层，无 DOM 依赖）

import { COMMANDER_TALENTS, TALENT_MAP, sanitizeTalents, talentUpgradeCost, totalSpentMerit } from './sim/talents.js';
import { CAMPAIGN_PROFILE_KEY, createEmptyCampaignProfile } from './sim/campaignCarry.js';

const STORAGE_KEY = 'fw-career-v1';
const RANK_ORDER = { S: 4, A: 3, B: 2, C: 1 };

export const CAREER_MEDALS = [
  { id: 'first_win', icon: '★', name: '首战告捷', desc: '赢得任意一场战斗胜利' },
  { id: 'ace_rank', icon: '✦', name: '百战王牌', desc: '单局内任意单位晋升至 Lv3 精英王牌' },
  { id: 'combo_king', icon: '🔥', name: '连杀战神', desc: '单局达成 5 连杀「钢铁洪流」' },
  { id: 'prologue_clear', icon: '⚡', name: '破晓先锋', desc: '通关序章《破晓突围》' },
  { id: 'act1_clear', icon: '🌉', name: '桥头堡垒', desc: '通关第 I 幕《晨雾桥头》' },
  { id: 'act2_clear', icon: '☢', name: '核灾终结者', desc: '通关第 II 幕《黑曜石核灾》' },
  { id: 'campaign_all', icon: '👑', name: '未来统帅', desc: '通关经典三幕战役（第 I–III 幕）' },
  { id: 'urban_clear', icon: '🏙', name: '废墟清道夫', desc: '通关第 IV 幕《废墟清剿》' },
  { id: 'arctic_clear', icon: '❄', name: '极地破冰者', desc: '通关第 V 幕《极地决战》' },
  { id: 'grand_campaign', icon: '🎖', name: '全战区传奇', desc: '通关全部六幕史诗战役（序章 + I–V 幕）' },
  { id: 's_legend', icon: '🏆', name: 'S 级传奇', desc: '任意战局斩获 S 级统帅评级' },
  { id: 'survival_5', icon: '🛡', name: '铁壁守望者', desc: '无尽生存模式成功守过第 5 波' },
  { id: 'prism_architect', icon: '💎', name: '光棱大师', desc: '建造蓝军光棱防御塔并赢下战局' },
  { id: 'tesla_master', icon: '⚡', name: '磁暴统帅', desc: '指挥红军或磁暴步兵 / 恐怖蜘蛛赢下战局' },
  { id: 'storm_commander', icon: '🌪', name: '天象主宰', desc: '在雪原要塞或玄武峡谷动态天象战区赢下遭遇战' },
  { id: 'sandbox_architect', icon: '🧪', name: '规则造物主', desc: '启用至少 1 项自定义变异规则并赢下遭遇战' },
];

export const MEDAL_MAP = Object.fromEntries(CAREER_MEDALS.map(m => [m.id, m]));

function defaultCareer() {
  return {
    wins: 0,
    matches: 0,
    bestCombo: 0,
    bestSurvivalWave: 0,
    survivalBoard: [],
    missionRanks: {},
    medals: [],
    merit: 0,
    talents: {},
    dailyRecords: {},
  };
}

export function loadCareer(storage = null) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const base = defaultCareer();
  if (!store) return base;
  try {
    const raw = JSON.parse(store.getItem(STORAGE_KEY) || '{}');
    const dailyRecords = {};
    if (raw.dailyRecords && typeof raw.dailyRecords === 'object') {
      for (const [k, v] of Object.entries(raw.dailyRecords)) {
        if (v && typeof v === 'object') {
          dailyRecords[k] = {
            wave: Number(v.wave) || 0,
            score: Number(v.score) || 0,
            kills: Number(v.kills) || 0,
            at: Number(v.at) || 0,
          };
        }
      }
    }
    return {
      wins: Number(raw.wins) || 0,
      matches: Number(raw.matches) || 0,
      bestCombo: Number(raw.bestCombo) || 0,
      bestSurvivalWave: Number(raw.bestSurvivalWave) || 0,
      survivalBoard: Array.isArray(raw.survivalBoard) ? raw.survivalBoard.slice(0, 5) : [],
      missionRanks: raw.missionRanks && typeof raw.missionRanks === 'object' ? { ...raw.missionRanks } : {},
      medals: Array.isArray(raw.medals) ? raw.medals.filter(id => MEDAL_MAP[id]) : [],
      merit: Math.max(0, Math.floor(Number(raw.merit) || 0)),
      talents: sanitizeTalents(raw.talents),
      dailyRecords,
    };
  } catch {
    return base;
  }
}

function resolveHumanSide(world) {
  if (!world || world.spectating) return null;
  if (world.humanSide !== undefined) return world.humanSide;
  return world.observing ? null : 'player';
}

export function computeMatchMerit(world, rank) {
  const me = resolveHumanSide(world);
  if (!world || !me) return 0;
  const myTeam = typeof world.teamOf === 'function' ? world.teamOf(me) : me;
  let merit = 40;
  if (world.winner === myTeam) merit += 80;
  if (rank?.grade === 'S') merit += 60;
  else if (rank?.grade === 'A') merit += 35;
  else if (rank?.grade === 'B') merit += 15;
  const kills = world.stats?.[me]?.kills || 0;
  merit += Math.min(60, kills * 2);
  if (world.mode?.survival && world.survivalState) {
    merit += (Number(world.survivalState.wavesCleared) || 0) * 30;
  }
  if (world.dailyChallenge) {
    merit += 50;
    if ((Number(world.survivalState?.wavesCleared) || 0) >= 3) merit += 40;
  }
  return Math.round(merit);
}

export function upgradeTalent(id, storage = null) {
  const career = loadCareer(storage);
  const def = TALENT_MAP[id];
  if (!def) return { ok: false, reason: 'invalid', career };
  const cur = career.talents[id] || 0;
  if (cur >= def.maxLevel) return { ok: false, reason: 'maxed', career };
  const cost = talentUpgradeCost(id, cur);
  if (cost == null || career.merit < cost) return { ok: false, reason: 'merit', cost, career };
  career.merit -= cost;
  career.talents = { ...career.talents, [id]: cur + 1 };
  saveCareer(career, storage);
  return { ok: true, level: cur + 1, cost, career };
}

export function resetTalents(storage = null) {
  const career = loadCareer(storage);
  const refunded = totalSpentMerit(career.talents);
  if (refunded <= 0) return { ok: false, refunded: 0, career };
  career.merit += refunded;
  career.talents = {};
  saveCareer(career, storage);
  return { ok: true, refunded, career };
}

export { COMMANDER_TALENTS };

export function saveCareer(career, storage = null) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(career));
  } catch {
    /* 隐私模式忽略 */
  }
}

export function recordMatchResult(world, rank, storage = null) {
  const career = loadCareer(storage);
  const me = resolveHumanSide(world);
  if (!world || !me) return { career, newlyUnlocked: [], meritEarned: 0 };

  const myTeam = typeof world.teamOf === 'function' ? world.teamOf(me) : me;
  const won = world.winner === myTeam;
  career.matches++;
  if (won) career.wins++;

  const bestCombo = (world.rewardsBySide?.[me]?.streak?.best ?? world.rewards?.streak?.best) || 0;
  if (bestCombo > career.bestCombo) career.bestCombo = bestCombo;

  const hasAce = [...(world.entities?.values?.() || [])].some(e => e.kind === 'unit' && e.side === me && (e.level || 0) >= 2)
    || (world.stats?.[me]?.kills || 0) >= 15;

  const missionId = world.campaignState?.missionId;
  if (won && missionId && rank?.grade) {
    const prev = career.missionRanks[missionId];
    if (!prev || (RANK_ORDER[rank.grade] || 0) > (RANK_ORDER[prev] || 0)) {
      career.missionRanks[missionId] = rank.grade;
    }
  }

  const owned = new Set(career.medals);
  const newlyUnlocked = [];
  const grant = id => {
    if (!owned.has(id) && MEDAL_MAP[id]) {
      owned.add(id);
      newlyUnlocked.push(MEDAL_MAP[id]);
    }
  };

  if (won) grant('first_win');
  if (hasAce) grant('ace_rank');
  if (bestCombo >= 5) grant('combo_king');
  if (career.missionRanks.first_contact) grant('prologue_clear');
  if (career.missionRanks.bridge_hold) grant('act1_clear');
  if (career.missionRanks.obsidian_core) grant('act2_clear');
  if (career.missionRanks.bridge_hold && career.missionRanks.obsidian_core && career.missionRanks.orbital_endgame) {
    grant('campaign_all');
  }
  if (career.missionRanks.urban_purge) grant('urban_clear');
  if (career.missionRanks.arctic_citadel) grant('arctic_clear');
  if (career.missionRanks.first_contact && career.missionRanks.bridge_hold && career.missionRanks.obsidian_core
    && career.missionRanks.orbital_endgame && career.missionRanks.urban_purge && career.missionRanks.arctic_citadel) {
    grant('grand_campaign');
  }
  if (won && rank?.grade === 'S') grant('s_legend');
  if (won) {
    const ents = [...(world.entities?.values?.() || [])];
    if (ents.some(e => !e.dead && e.side === me && e.type === 'prism_tower')) {
      grant('prism_architect');
    }
    if (world.sides?.[me]?.faction === 'enemy'
      || ents.some(e => !e.dead && e.side === me && (e.type === 'tesla_trooper' || e.type === 'terror_drone' || e.type === 'tesla'))) {
      grant('tesla_master');
    }
    if (!world.campaignState && (world.mapType === 'arctic' || world.mapType === 'maze')) {
      grant('storm_commander');
    }
    if (!world.campaignState && (world.mutators?.length || 0) > 0) {
      grant('sandbox_architect');
    }
  }

  // 无尽生存模式最高波次与本地 Top-5 榜单记录
  if (world.mode?.survival && world.survivalState) {
    const cleared = Number(world.survivalState.wavesCleared) || 0;
    const score = Number(world.survivalState.score) || 0;
    const kills = world.stats?.[me]?.kills || 0;
    if (cleared > career.bestSurvivalWave) career.bestSurvivalWave = cleared;
    if (cleared >= 5) grant('survival_5');
    if (cleared > 0 || kills > 0) {
      career.survivalBoard = [
        ...career.survivalBoard,
        { wave: cleared, kills, score, faction: world.sides?.[me]?.faction || 'player', at: Date.now() },
      ].sort((a, b) => b.wave - a.wave || b.score - a.score).slice(0, 5);
    }
    if (world.dailyChallenge?.dateKey) {
      const dk = world.dailyChallenge.dateKey;
      const prev = career.dailyRecords[dk];
      if (!prev || score > prev.score || (score === prev.score && cleared > prev.wave)) {
        career.dailyRecords[dk] = { wave: cleared, score, kills, at: Date.now() };
      }
    }
  }

  const meritEarned = computeMatchMerit(world, rank);
  career.merit = (career.merit || 0) + meritEarned;

  career.medals = [...owned];
  saveCareer(career, storage);
  return { career, newlyUnlocked, meritEarned };
}

// V47 战役跨幕王牌连队与指挥官路线档案持久化（严格置于表现/存储边缘，保持 src/sim/ 零 DOM 纯净）
export function loadCampaignProfile(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return createEmptyCampaignProfile();
    const raw = store.getItem(CAMPAIGN_PROFILE_KEY);
    if (!raw) return createEmptyCampaignProfile();
    return { ...createEmptyCampaignProfile(), ...JSON.parse(raw) };
  } catch {
    return createEmptyCampaignProfile();
  }
}

export function saveCampaignProfile(profile, storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store || !profile) return false;
    store.setItem(CAMPAIGN_PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export function resetCampaignProfile(storage = null) {
  const empty = createEmptyCampaignProfile();
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (store) store.removeItem?.(CAMPAIGN_PROFILE_KEY);
  } catch {
    /* ignore */
  }
  return empty;
}

// V110 指挥官生涯与六幕战役档案一键导出/导入备份（FWP_PROF1:... 严格校验防脏数据）
export const PROFILE_BACKUP_PREFIX = 'FWP_PROF1:';

function profToBase64Url(str) {
  if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf8').toString('base64url');
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function profFromBase64Url(code) {
  if (typeof Buffer !== 'undefined') return Buffer.from(code, 'base64url').toString('utf8');
  let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function exportCommanderProfile(storage = null) {
  const payload = {
    v: 1,
    career: loadCareer(storage),
    campaign: loadCampaignProfile(storage),
  };
  return PROFILE_BACKUP_PREFIX + profToBase64Url(JSON.stringify(payload));
}

export function importCommanderProfile(code, storage = null) {
  if (typeof code !== 'string') return { ok: false, reason: 'invalid' };
  const trimmed = code.trim();
  if (!trimmed.startsWith(PROFILE_BACKUP_PREFIX)) return { ok: false, reason: 'prefix' };
  let parsed;
  try {
    parsed = JSON.parse(profFromBase64Url(trimmed.slice(PROFILE_BACKUP_PREFIX.length)));
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
  if (!parsed || parsed.v !== 1 || !parsed.career || typeof parsed.career !== 'object') {
    return { ok: false, reason: 'schema' };
  }
  const rawC = parsed.career;
  const VALID_RANKS = new Set(['S', 'A', 'B', 'C']);
  const VALID_DOCTRINES = new Set(['guardian', 'iron', 'balanced']);
  const VALID_STYLES = new Set(['prism', 'air', 'superweapon', 'armor']);
  const safeStr = (v, max = 48) => String(v ?? '').replace(/[<>"'`&]/g, '').trim().slice(0, max);
  const safeIds = (arr, max = 20) => Array.isArray(arr)
    ? [...new Set(arr.filter(id => typeof id === 'string' && /^[a-z0-9_]{1,32}$/i.test(id)))].slice(0, max)
    : [];
  const cleanSurvival = Array.isArray(rawC.survivalBoard)
    ? rawC.survivalBoard.slice(0, 5)
      .filter(r => r && typeof r === 'object')
      .map(r => ({
        wave: Math.max(0, Math.floor(Number(r.wave) || 0)),
        score: Math.max(0, Math.floor(Number(r.score) || 0)),
        kills: Math.max(0, Math.floor(Number(r.kills) || 0)),
        ...(r.date ? { date: safeStr(r.date, 24) } : {}),
      }))
    : [];
  const cleanRanks = {};
  if (rawC.missionRanks && typeof rawC.missionRanks === 'object') {
    for (const [k, v] of Object.entries(rawC.missionRanks)) {
      if (/^[a-z0-9_]{1,32}$/i.test(k) && VALID_RANKS.has(v)) cleanRanks[k] = v;
    }
  }
  const cleanDaily = {};
  if (rawC.dailyRecords && typeof rawC.dailyRecords === 'object') {
    for (const [k, v] of Object.entries(rawC.dailyRecords)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
      cleanDaily[k] = {
        won: !!v.won,
        bestTimeSec: Math.max(0, Math.floor(Number(v.bestTimeSec) || 0)),
        kills: Math.max(0, Math.floor(Number(v.kills) || 0)),
      };
    }
  }
  const cleanCareer = {
    wins: Math.max(0, Math.floor(Number(rawC.wins) || 0)),
    matches: Math.max(0, Math.floor(Number(rawC.matches) || 0)),
    bestCombo: Math.max(0, Math.floor(Number(rawC.bestCombo) || 0)),
    bestSurvivalWave: Math.max(0, Math.floor(Number(rawC.bestSurvivalWave) || 0)),
    survivalBoard: cleanSurvival,
    missionRanks: cleanRanks,
    medals: Array.isArray(rawC.medals) ? [...new Set(rawC.medals.filter(id => MEDAL_MAP[id]))] : [],
    merit: Math.max(0, Math.floor(Number(rawC.merit) || 0)),
    talents: sanitizeTalents(rawC.talents),
    dailyRecords: cleanDaily,
  };
  const baseCamp = createEmptyCampaignProfile();
  const rawCamp = parsed.campaign && typeof parsed.campaign === 'object' ? parsed.campaign : {};
  const cleanVets = Array.isArray(rawCamp.veterans)
    ? rawCamp.veterans.slice(0, 12)
      .filter(v => v && typeof v === 'object' && /^[a-z0-9_]{1,24}$/i.test(String(v.type || v.unitType || '')))
      .map(v => {
        const t = String(v.type || v.unitType);
        return {
          type: t,
          ...(v.unitType ? { unitType: t } : {}),
          name: safeStr(v.name, 32),
          callsign: safeStr(v.callsign || v.name, 24),
          ...(v.portrait ? { portrait: safeStr(v.portrait, 24) } : {}),
          level: Math.max(0, Math.min(3, Math.floor(Number(v.level) || 0))),
          xp: Math.max(0, Math.floor(Number(v.xp) || 0)),
          kills: Math.max(0, Math.floor(Number(v.kills) || 0)),
          tours: Math.max(1, Math.floor(Number(v.tours ?? v.missionsServed) || 1)),
          missionsServed: Math.max(1, Math.floor(Number(v.missionsServed ?? v.tours) || 1)),
        };
      })
    : [];
  const cleanMemorial = Array.isArray(rawCamp.memorial)
    ? rawCamp.memorial.slice(0, 20).filter(m => m && typeof m === 'object').map(m => ({
      type: safeStr(m.type, 24),
      name: safeStr(m.name, 32),
      callsign: safeStr(m.callsign || m.name, 24),
      kills: Math.max(0, Math.floor(Number(m.kills) || 0)),
      mission: safeStr(m.mission, 32),
      ...(m.missionName ? { missionName: safeStr(m.missionName, 32) } : {}),
    }))
    : [];
  const cleanChoices = {};
  if (rawCamp.choices && typeof rawCamp.choices === 'object') {
    for (const [k, ch] of Object.entries(rawCamp.choices)) {
      if (!/^[a-z0-9_]{1,32}$/i.test(k) || !ch || typeof ch !== 'object') continue;
      cleanChoices[k] = {
        choiceId: safeStr(ch.choiceId, 32),
        doctrine: VALID_DOCTRINES.has(ch.doctrine) ? ch.doctrine : 'balanced',
        labelZh: safeStr(ch.labelZh, 48),
        labelEn: safeStr(ch.labelEn, 48),
      };
    }
  }
  const cleanCamp = {
    ...baseCamp,
    doctrine: VALID_DOCTRINES.has(rawCamp.doctrine) ? rawCamp.doctrine : baseCamp.doctrine,
    guardianPts: Math.max(0, Math.floor(Number(rawCamp.guardianPts) || 0)),
    ironPts: Math.max(0, Math.floor(Number(rawCamp.ironPts) || 0)),
    ...(rawCamp.guardianScore != null ? { guardianScore: Math.max(0, Math.floor(Number(rawCamp.guardianScore) || 0)) } : {}),
    ...(rawCamp.ironScore != null ? { ironScore: Math.max(0, Math.floor(Number(rawCamp.ironScore) || 0)) } : {}),
    lastWinStyle: VALID_STYLES.has(rawCamp.lastWinStyle) ? rawCamp.lastWinStyle : null,
    completedMissions: safeIds(rawCamp.completedMissions),
    ...(Array.isArray(rawCamp.actCleared) ? { actCleared: safeIds(rawCamp.actCleared) } : {}),
    choices: cleanChoices,
    veterans: cleanVets,
    memorial: cleanMemorial,
  };
  saveCareer(cleanCareer, storage);
  saveCampaignProfile(cleanCamp, storage);
  return { ok: true, career: cleanCareer, campaign: cleanCamp };
}
