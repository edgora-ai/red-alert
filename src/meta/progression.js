// PR #15 + PR #22 持久化生涯进度、指挥官军功天赋树、每日挑战记录与战区勋章系统（纯数据层，无 DOM 依赖）

import {
  COMMANDER_TALENTS, COMMANDER_KEYSTONES, MERIT_UNLOCKS,
  TALENT_MAP, KEYSTONE_MAP, MERIT_UNLOCK_MAP,
  sanitizeTalents, talentUpgradeCost, totalSpentMerit,
} from '../sim/talents.js';
import { evaluateDailyParMedal } from '../sim/daily.js';
import { CAMPAIGN_PROFILE_KEY, createEmptyCampaignProfile } from '../sim/campaignCarry.js';
import { createStorageAdapter } from '../platform/storage.js';

const STORAGE_KEY = 'fw-career-v1';
const RANK_ORDER = { S: 4, A: 3, B: 2, C: 1 };
const PAR_ORDER = { bronze: 1, silver: 2, gold: 3, ace: 4 };

export const CAREER_MEDALS = [
  { id: 'first_win', icon: '★', name: '首战告捷', desc: '赢得任意一场战斗胜利', reward: 60 },
  { id: 'ace_rank', icon: '✦', name: '百战王牌', desc: '单局内任意单位晋升至 Lv3 精英王牌', reward: 80 },
  { id: 'combo_king', icon: '🔥', name: '连杀战神', desc: '单局达成 5 连杀「钢铁洪流」', reward: 90 },
  { id: 'prologue_clear', icon: '⚡', name: '破晓先锋', desc: '通关序章《破晓突围》', reward: 80 },
  { id: 'act1_clear', icon: '🌉', name: '桥头堡垒', desc: '通关第 I 幕《晨雾桥头》', reward: 100 },
  { id: 'act2_clear', icon: '☢', name: '核灾终结者', desc: '通关第 II 幕《黑曜石核灾》', reward: 120 },
  { id: 'campaign_all', icon: '👑', name: '未来统帅', desc: '通关经典三幕战役（第 I–III 幕）', reward: 180 },
  { id: 'urban_clear', icon: '🏙', name: '废墟清道夫', desc: '通关第 III 幕《废墟清剿》', reward: 120 },
  { id: 'arctic_clear', icon: '❄', name: '极地破冰者', desc: '通关第 V 幕《极地决战》', reward: 150 },
  { id: 'grand_campaign', icon: '🎖', name: '全战区传奇', desc: '通关全部六幕史诗战役（序章 + I–V 幕）', reward: 220 },
  { id: 's_legend', icon: '🏆', name: 'S 级传奇', desc: '任意战局斩获 S 级统帅评级', reward: 120 },
  { id: 'survival_5', icon: '🛡', name: '铁壁守望者', desc: '无尽生存模式成功守过第 5 波', reward: 120 },
  { id: 'prism_architect', icon: '💎', name: '光棱大师', desc: '建造蓝军光棱防御塔并赢下战局', reward: 80 },
  { id: 'tesla_master', icon: '⚡', name: '磁暴统帅', desc: '指挥红军或磁暴步兵 / 恐怖蜘蛛赢下战局', reward: 80 },
  { id: 'storm_commander', icon: '🌪', name: '天象主宰', desc: '在雪原要塞或玄武峡谷动态天象战区赢下遭遇战', reward: 90 },
  { id: 'sandbox_architect', icon: '🧪', name: '规则造物主', desc: '启用至少 1 项自定义变异规则并赢下遭遇战', reward: 90 },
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
    unlockedKeystones: [],
    activeKeystone: null,
    meritUnlocks: [],
    fairMode: false,
    dailyRecords: {},
    dailyStreak: 0,
    lastDailyDate: null,
  };
}

function dayDiff(dateA, dateB) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateA || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateB || ''))) return null;
  const a = Date.parse(`${dateA}T00:00:00Z`), b = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

export function loadCareer(storage = null) {
  const store = createStorageAdapter({ backend: storage ?? undefined });
  const base = defaultCareer();
  if (!store.available) return base;
  const raw = store.getJson(STORAGE_KEY, null);
  if (!raw || typeof raw !== 'object') return base;
  try {
    const dailyRecords = {};
    if (raw.dailyRecords && typeof raw.dailyRecords === 'object') {
      for (const [k, v] of Object.entries(raw.dailyRecords)) {
        if (v && typeof v === 'object') {
          dailyRecords[k] = {
            wave: Number(v.wave) || 0,
            score: Number(v.score) || 0,
            kills: Number(v.kills) || 0,
            at: Number(v.at) || 0,
            ...(v.medal && PAR_ORDER[v.medal] ? { medal: v.medal } : {}),
          };
        }
      }
    }
    const unlockedKeystones = Array.isArray(raw.unlockedKeystones)
      ? [...new Set(raw.unlockedKeystones.filter(id => KEYSTONE_MAP[id]))]
      : [];
    const activeKeystone = raw.activeKeystone && unlockedKeystones.includes(raw.activeKeystone)
      ? raw.activeKeystone
      : null;
    const meritUnlocks = Array.isArray(raw.meritUnlocks)
      ? [...new Set(raw.meritUnlocks.filter(id => MERIT_UNLOCK_MAP[id]))]
      : [];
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
      unlockedKeystones,
      activeKeystone,
      meritUnlocks,
      fairMode: Boolean(raw.fairMode),
      dailyRecords,
      dailyStreak: Math.max(0, Math.floor(Number(raw.dailyStreak) || 0)),
      lastDailyDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.lastDailyDate || '')) ? raw.lastDailyDate : null,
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

export function unlockOrEquipKeystone(id, storage = null) {
  const career = loadCareer(storage);
  if (id === null) {
    career.activeKeystone = null;
    saveCareer(career, storage);
    return { ok: true, equipped: null, career };
  }
  const def = KEYSTONE_MAP[id];
  if (!def) return { ok: false, reason: 'invalid', career };
  const owned = new Set(career.unlockedKeystones || []);
  if (owned.has(id)) {
    career.activeKeystone = career.activeKeystone === id ? null : id;
    saveCareer(career, storage);
    return { ok: true, equipped: career.activeKeystone, unlocked: false, career };
  }
  if ((career.merit || 0) < def.cost) return { ok: false, reason: 'merit', cost: def.cost, career };
  career.merit -= def.cost;
  owned.add(id);
  career.unlockedKeystones = [...owned];
  career.activeKeystone = id;
  saveCareer(career, storage);
  return { ok: true, equipped: id, unlocked: true, cost: def.cost, career };
}

export function purchaseMeritUnlock(id, storage = null) {
  const career = loadCareer(storage);
  const def = MERIT_UNLOCK_MAP[id];
  if (!def) return { ok: false, reason: 'invalid', career };
  const owned = new Set(career.meritUnlocks || []);
  if (owned.has(id)) return { ok: false, reason: 'owned', career };
  if ((career.merit || 0) < def.cost) return { ok: false, reason: 'merit', cost: def.cost, career };
  career.merit -= def.cost;
  owned.add(id);
  career.meritUnlocks = [...owned];
  saveCareer(career, storage);
  return { ok: true, cost: def.cost, career };
}

export function setFairMode(enabled, storage = null) {
  const career = loadCareer(storage);
  career.fairMode = Boolean(enabled);
  saveCareer(career, storage);
  return { ok: true, fairMode: career.fairMode, career };
}

export function computeNearMissGoals(world, career, en = false) {
  const teasers = [];
  const merit = career?.merit || 0;
  // 1) 每日挑战奖牌临门一脚
  if (world?.dailyChallenge && world.survivalState) {
    const ev = evaluateDailyParMedal(world.survivalState.score || 0, world.dailyChallenge.scoreMul || 1);
    if (ev.next && ev.remaining > 0) {
      teasers.push({
        icon: ev.next.icon,
        tone: 'gold',
        text: en
          ? `${ev.remaining.toLocaleString()} pts shy of ${ev.next.nameEn} (${ev.next.target.toLocaleString()})!`
          : `距每日「${ev.next.nameZh}」仅差 ${ev.remaining.toLocaleString()} 分（目标 ${ev.next.target.toLocaleString()}）！`,
      });
    } else if (ev.achieved?.id === 'ace') {
      teasers.push({
        icon: '👑',
        tone: 'gold',
        text: en ? 'ACE PAR CLEARED! Daily Challenge perfected!' : '👑 每日挑战王牌满分通关！',
      });
    }
  } else if (world?.mode?.survival && world.survivalState) {
    // 2) 无尽生存里程碑 / 个人纪录临门一脚
    const cleared = world.survivalState.wavesCleared || 0;
    const nextMilestone = [5, 10, 15].find(m => cleared < m);
    if (nextMilestone && nextMilestone - cleared <= 2) {
      teasers.push({
        icon: '🏆',
        tone: 'gold',
        text: en
          ? `Only ${nextMilestone - cleared} wave(s) away from Wave ${nextMilestone} Extraction Victory!`
          : `距第 ${nextMilestone} 波「凯旋撤离」里程碑仅差 ${nextMilestone - cleared} 波！`,
      });
    } else if ((career?.bestSurvivalWave || 0) > 0 && cleared < career.bestSurvivalWave && career.bestSurvivalWave - cleared <= 2) {
      teasers.push({
        icon: '🔥',
        tone: 'cyan',
        text: en
          ? `Just ${career.bestSurvivalWave - cleared} wave(s) from beating your Personal Best (Wave ${career.bestSurvivalWave})!`
          : `距刷新个人最高纪录（第 ${career.bestSurvivalWave} 波）仅差 ${career.bestSurvivalWave - cleared} 波！`,
      });
    }
  }
  // 3) 指挥官天赋 / 互斥基石临门一脚或可直点提示
  const nextTalents = [];
  for (const t of COMMANDER_TALENTS) {
    const lv = career?.talents?.[t.id] || 0;
    const cost = talentUpgradeCost(t.id, lv);
    if (cost != null) nextTalents.push({ id: t.id, name: en ? t.enName : t.name, icon: t.icon, cost, lv: lv + 1 });
  }
  nextTalents.sort((a, b) => a.cost - b.cost);
  const affordable = nextTalents.filter(t => t.cost <= merit);
  if (affordable.length) {
    teasers.push({
      icon: '⚡',
      tone: 'cyan',
      text: en
        ? `${affordable.length} Talent upgrade(s) ready right now — tap below to power up before next match!`
        : `当前军功可直接升级 ${affordable.length} 项天赋，点下方按钮立即变强再开一局！`,
    });
  } else if (nextTalents.length) {
    const closest = nextTalents[0];
    const gap = closest.cost - merit;
    teasers.push({
      icon: '🎯',
      tone: 'amber',
      text: en
        ? `Only ${gap} Merit away from ${closest.name} Lv${closest.lv}!`
        : `距解锁「${closest.name} Lv${closest.lv}」仅差 ${gap} 军功点！`,
    });
  }
  return { teasers: teasers.slice(0, 2), affordable: affordable.slice(0, 2) };
}

export { COMMANDER_TALENTS, COMMANDER_KEYSTONES, MERIT_UNLOCKS };

export function saveCareer(career, storage = null) {
  createStorageAdapter({ backend: storage ?? undefined }).setJson(STORAGE_KEY, career);
}

export function recordMatchResult(world, rank, storage = null) {
  const career = loadCareer(storage);
  const me = resolveHumanSide(world);
  if (!world || !me) return { career, newlyUnlocked: [], meritEarned: 0 };
  if (!storage && world._careerRecorded) return { career, newlyUnlocked: [], meritEarned: 0 };
  if (!storage) world._careerRecorded = true;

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
  if (career.missionRanks.bridge_hold && career.missionRanks.obsidian_core
    && (career.missionRanks.urban_purge || career.missionRanks.orbital_endgame)) {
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

  let dailyParAwarded = null;
  let dailyStreakBonus = 0;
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
      const par = evaluateDailyParMedal(score, world.dailyChallenge.scoreMul || 1);
      const bestMedal = par.achieved?.id || null;
      const prevMedalOrder = prev?.medal ? (PAR_ORDER[prev.medal] || 0) : 0;
      const nextMedalOrder = bestMedal ? (PAR_ORDER[bestMedal] || 0) : 0;
      if (nextMedalOrder > prevMedalOrder && par.achieved) {
        dailyParAwarded = par.achieved;
      }
      // 每日连续打卡统计（同日不重复叠，次日 +1，断档重置为 1）
      if (career.lastDailyDate !== dk) {
        const diff = dayDiff(career.lastDailyDate, dk);
        career.dailyStreak = diff === 1 ? (career.dailyStreak || 0) + 1 : 1;
        career.lastDailyDate = dk;
        dailyStreakBonus = 25 * Math.min(7, career.dailyStreak);
      }
      const keptMedal = nextMedalOrder >= prevMedalOrder ? bestMedal : prev?.medal;
      if (!prev || score > prev.score || (score === prev.score && cleared > prev.wave) || nextMedalOrder > prevMedalOrder) {
        career.dailyRecords[dk] = {
          wave: Math.max(cleared, prev?.wave || 0),
          score: Math.max(score, prev?.score || 0),
          kills: Math.max(kills, prev?.kills || 0),
          at: Date.now(),
          ...(keptMedal ? { medal: keptMedal } : {}),
        };
      }
    }
  }

  const medalMerit = newlyUnlocked.reduce((sum, m) => sum + (m.reward || 0), 0);
  const parMerit = dailyParAwarded?.merit || 0;
  const meritEarned = computeMatchMerit(world, rank) + medalMerit + parMerit + dailyStreakBonus;
  career.merit = (career.merit || 0) + meritEarned;

  career.medals = [...owned];
  saveCareer(career, storage);
  return { career, newlyUnlocked, meritEarned, medalMerit, dailyParAwarded, dailyStreakBonus };
}

// V47 战役跨幕王牌连队与指挥官路线档案持久化（严格置于表现/存储边缘，保持 src/sim/ 零 DOM 纯净）
export function loadCampaignProfile(storage = null) {
  const store = createStorageAdapter({ backend: storage ?? undefined });
  const parsed = store.getJson(CAMPAIGN_PROFILE_KEY, null);
  return parsed && typeof parsed === 'object'
    ? { ...createEmptyCampaignProfile(), ...parsed }
    : createEmptyCampaignProfile();
}

export function saveCampaignProfile(profile, storage = null) {
  if (!profile) return false;
  return createStorageAdapter({ backend: storage ?? undefined }).setJson(CAMPAIGN_PROFILE_KEY, profile);
}

export function resetCampaignProfile(storage = null) {
  const empty = createEmptyCampaignProfile();
  createStorageAdapter({ backend: storage ?? undefined }).remove(CAMPAIGN_PROFILE_KEY);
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
        wave: Math.max(0, Math.floor(Number(v.wave) || 0)),
        score: Math.max(0, Math.floor(Number(v.score) || 0)),
        kills: Math.max(0, Math.floor(Number(v.kills) || 0)),
        at: Math.max(0, Math.floor(Number(v.at) || 0)),
        ...(v.medal && PAR_ORDER[v.medal] ? { medal: v.medal } : {}),
        ...(v.won !== undefined ? { won: !!v.won } : {}),
        ...(v.bestTimeSec !== undefined ? { bestTimeSec: Math.max(0, Math.floor(Number(v.bestTimeSec) || 0)) } : {}),
      };
    }
  }
  const cleanKeystones = Array.isArray(rawC.unlockedKeystones)
    ? [...new Set(rawC.unlockedKeystones.filter(id => KEYSTONE_MAP[id]))]
    : [];
  const cleanActiveKs = rawC.activeKeystone && cleanKeystones.includes(rawC.activeKeystone)
    ? rawC.activeKeystone
    : null;
  const cleanUnlocks = Array.isArray(rawC.meritUnlocks)
    ? [...new Set(rawC.meritUnlocks.filter(id => MERIT_UNLOCK_MAP[id]))]
    : [];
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
    unlockedKeystones: cleanKeystones,
    activeKeystone: cleanActiveKs,
    meritUnlocks: cleanUnlocks,
    fairMode: Boolean(rawC.fairMode),
    dailyRecords: cleanDaily,
    dailyStreak: Math.max(0, Math.floor(Number(rawC.dailyStreak) || 0)),
    lastDailyDate: /^\d{4}-\d{2}-\d{2}$/.test(String(rawC.lastDailyDate || '')) ? rawC.lastDailyDate : null,
  };
  const baseCamp = createEmptyCampaignProfile();
  const rawCamp = parsed.campaign && typeof parsed.campaign === 'object' ? parsed.campaign : {};
  const cleanVets = Array.isArray(rawCamp.veterans)
    ? rawCamp.veterans.slice(0, 12)
      .filter(v => v && typeof v === 'object' && /^[a-z0-9_]{1,24}$/i.test(String(v.type || v.unitType || '')))
      .map(v => {
        const t = String(v.type || v.unitType);
        const cz = safeStr(v.callsignZh || v.callsign || v.name, 32);
        const ce = safeStr(v.callsignEn || v.callsign || v.name, 32);
        return {
          type: t,
          ...(v.unitType ? { unitType: t } : {}),
          name: safeStr(v.name || cz, 32),
          callsign: safeStr(v.callsign || cz, 24),
          ...(v.callsignZh ? { callsignZh: cz } : {}),
          ...(v.callsignEn ? { callsignEn: ce } : {}),
          ...(v.portrait ? { portrait: safeStr(v.portrait, 24) } : {}),
          ...(v.bioZh ? { bioZh: safeStr(v.bioZh, 120) } : {}),
          ...(v.bioEn ? { bioEn: safeStr(v.bioEn, 140) } : {}),
          ...(v.bondNameZh ? { bondNameZh: safeStr(v.bondNameZh, 32) } : {}),
          ...(v.bondNameEn ? { bondNameEn: safeStr(v.bondNameEn, 32) } : {}),
          ...(Array.isArray(v.memories) ? {
            memories: v.memories.slice(0, 6).filter(m => m && typeof m === 'object').map(m => ({
              clock: safeStr(m.clock, 12),
              zh: safeStr(m.zh, 96),
              en: safeStr(m.en, 110),
            })),
          } : {}),
          level: Math.max(0, Math.min(3, Math.floor(Number(v.level) || 0))),
          xp: Math.max(0, Math.floor(Number(v.xp) || 0)),
          kills: Math.max(0, Math.floor(Number(v.kills) || 0)),
          tours: Math.max(1, Math.floor(Number(v.tours ?? v.missionsServed) || 1)),
          missionsServed: Math.max(1, Math.floor(Number(v.missionsServed ?? v.tours) || 1)),
        };
      })
    : [];
  const cleanMemorial = Array.isArray(rawCamp.memorial)
    ? rawCamp.memorial.slice(0, 20).filter(m => m && typeof m === 'object').map(m => {
      const mt = safeStr(m.unitType || m.type, 24);
      const mid = safeStr(m.missionId || m.mission, 32);
      return {
        type: mt,
        ...(m.unitType || mt ? { unitType: mt } : {}),
        name: safeStr(m.name || m.callsignZh || m.callsign, 32),
        callsign: safeStr(m.callsign || m.callsignZh || m.name, 24),
        ...(m.callsignZh ? { callsignZh: safeStr(m.callsignZh, 32) } : {}),
        ...(m.callsignEn ? { callsignEn: safeStr(m.callsignEn, 32) } : {}),
        kills: Math.max(0, Math.floor(Number(m.kills) || 0)),
        mission: mid,
        ...(m.missionId || mid ? { missionId: mid } : {}),
        ...(m.missionName ? { missionName: safeStr(m.missionName, 32) } : {}),
        ...(m.missionNameEn ? { missionNameEn: safeStr(m.missionNameEn, 32) } : {}),
      };
    })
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
