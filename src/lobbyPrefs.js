// V161 遭遇战大厅部署偏好持久化（纯数据校验模块，安全过滤脏存储，绝不覆盖分享链接 URL 参数）
import { GAME_MODES, DIFFS, MAP_TYPES } from './config.js';
import { SKIRMISH_MUTATORS } from './sim/mutators.js';
import { VALID_PERSONALITIES } from './sim/roster.js';

export const LOBBY_PREFS_KEY = 'fw_lobby_prefs_v1';

const VALID_MUTATORS = new Set((SKIRMISH_MUTATORS || []).map(m => m.id));
const VALID_FUNDS = new Set(['3000', '5000', '8000', '10000', '12000', '15000']);
const VALID_GRACES = new Set(['0', '0.5', '1', '1.5', '2']);

export function sanitizeLobbyPrefs(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  if (typeof raw.mode === 'string' && Object.hasOwn(GAME_MODES, raw.mode)) out.mode = raw.mode;
  if (typeof raw.map === 'string' && Object.hasOwn(MAP_TYPES, raw.map)) out.map = raw.map;
  if (typeof raw.diff === 'string' && Object.hasOwn(DIFFS, raw.diff)) out.diff = raw.diff;
  if (raw.faction === 'player' || raw.faction === 'enemy') out.faction = raw.faction;
  if (raw.fund != null && VALID_FUNDS.has(String(raw.fund))) out.fund = String(raw.fund);
  if (raw.grace != null && VALID_GRACES.has(String(raw.grace))) out.grace = String(raw.grace);
  if (typeof raw.rival === 'string' && VALID_PERSONALITIES.has(raw.rival)) out.rival = raw.rival;
  if (Array.isArray(raw.mutators)) {
    const clean = [];
    for (const m of raw.mutators) {
      if (typeof m === 'string' && VALID_MUTATORS.has(m) && !clean.includes(m)) clean.push(m);
    }
    out.mutators = clean;
  }
  return out;
}

export function loadLobbyPrefs(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage?.getItem) return {};
  try {
    const raw = storage.getItem(LOBBY_PREFS_KEY);
    if (!raw) return {};
    return sanitizeLobbyPrefs(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveLobbyPrefs(prefs, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const clean = sanitizeLobbyPrefs(prefs);
  if (!storage?.setItem) return clean;
  try {
    storage.setItem(LOBBY_PREFS_KEY, JSON.stringify(clean));
  } catch {
    /* ignore private-mode quota errors */
  }
  return clean;
}
