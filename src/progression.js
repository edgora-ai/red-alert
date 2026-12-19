// PR #15 持久化生涯进度、三幕战役评级徽章与战区成就勋章系统（纯数据层，无 DOM 依赖）

const STORAGE_KEY = 'fw-career-v1';
const RANK_ORDER = { S: 4, A: 3, B: 2, C: 1 };

export const CAREER_MEDALS = [
  { id: 'first_win', icon: '★', name: '首战告捷', desc: '赢得任意一场战斗胜利' },
  { id: 'ace_rank', icon: '✦', name: '百战王牌', desc: '单局内任意单位晋升至 Lv3 精英王牌' },
  { id: 'combo_king', icon: '🔥', name: '连杀战神', desc: '单局达成 5 连杀「钢铁洪流」' },
  { id: 'act1_clear', icon: '🌉', name: '桥头堡垒', desc: '通关第 I 幕《晨雾桥头》' },
  { id: 'act2_clear', icon: '☢', name: '核灾终结者', desc: '通关第 II 幕《黑曜石核灾》' },
  { id: 'campaign_all', icon: '👑', name: '未来统帅', desc: '通关全部三幕剧情战役' },
  { id: 's_legend', icon: '🏆', name: 'S 级传奇', desc: '任意战局斩获 S 级统帅评级' },
  { id: 'survival_5', icon: '🛡', name: '铁壁守望者', desc: '无尽生存模式成功守过第 5 波' },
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
  };
}

export function loadCareer(storage = null) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const base = defaultCareer();
  if (!store) return base;
  try {
    const raw = JSON.parse(store.getItem(STORAGE_KEY) || '{}');
    return {
      wins: Number(raw.wins) || 0,
      matches: Number(raw.matches) || 0,
      bestCombo: Number(raw.bestCombo) || 0,
      bestSurvivalWave: Number(raw.bestSurvivalWave) || 0,
      survivalBoard: Array.isArray(raw.survivalBoard) ? raw.survivalBoard.slice(0, 5) : [],
      missionRanks: raw.missionRanks && typeof raw.missionRanks === 'object' ? { ...raw.missionRanks } : {},
      medals: Array.isArray(raw.medals) ? raw.medals.filter(id => MEDAL_MAP[id]) : [],
    };
  } catch {
    return base;
  }
}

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
  if (!world || world.observing) return { career, newlyUnlocked: [] };

  const won = world.winner === 'player';
  career.matches++;
  if (won) career.wins++;

  const bestCombo = world.rewards?.streak?.best || 0;
  if (bestCombo > career.bestCombo) career.bestCombo = bestCombo;

  const hasAce = [...world.entities.values()].some(e => e.kind === 'unit' && e.side === 'player' && (e.level || 0) >= 2)
    || (world.stats?.player?.kills || 0) >= 15;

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
  if (career.missionRanks.bridge_hold) grant('act1_clear');
  if (career.missionRanks.obsidian_core) grant('act2_clear');
  if (career.missionRanks.bridge_hold && career.missionRanks.obsidian_core && career.missionRanks.orbital_endgame) {
    grant('campaign_all');
  }
  if (won && rank?.grade === 'S') grant('s_legend');

  // 无尽生存模式最高波次与本地 Top-5 榜单记录
  if (world.mode?.survival && world.survivalState) {
    const cleared = Number(world.survivalState.wavesCleared) || 0;
    const score = Number(world.survivalState.score) || 0;
    const kills = world.stats?.player?.kills || 0;
    if (cleared > career.bestSurvivalWave) career.bestSurvivalWave = cleared;
    if (cleared >= 5) grant('survival_5');
    if (cleared > 0 || kills > 0) {
      career.survivalBoard = [
        ...career.survivalBoard,
        { wave: cleared, kills, score, faction: world.sides?.player?.faction || 'player', at: Date.now() },
      ].sort((a, b) => b.wave - a.wave || b.score - a.score).slice(0, 5);
    }
  }

  career.medals = [...owned];
  saveCareer(career, storage);
  return { career, newlyUnlocked };
}
