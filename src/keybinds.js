// PR #18 自定义快捷键映射系统（纯数据与逻辑层，无 DOM 依赖，支持标准/经典预设与冲突自动互换）

export const DEFAULT_KEYBINDS = {
  attackmove: 'a',
  patrol: 'r',
  hold: 'g',
  stop: 's',
  idle: 'f',
  deploy: 'd',
  sell: 'x',
  home: 'h',
  heroSkill: 'w',
  surge: 't',
  superweapon: 'v',
  pause: 'p',
  tabBuildings: 'b',
  tabInfantry: 'n',
  tabVehicles: 'c',
  tabTech: 'k',
};

export const KEYBIND_PRESETS = {
  standard: { ...DEFAULT_KEYBINDS },
  classic: {
    ...DEFAULT_KEYBINDS,
    attackmove: 'a',
    patrol: 'p',
    hold: 'h',
    stop: 's',
    idle: 'f',
    deploy: 'd',
    sell: 'x',
    home: 'b',
    heroSkill: 'w',
    surge: 't',
    superweapon: 'v',
    pause: 'g',
    tabBuildings: 'r',
    tabInfantry: 'n',
    tabVehicles: 'c',
    tabTech: 'k',
  },
};

export const KEYBIND_META = [
  { id: 'attackmove', zh: '攻击移动', en: 'Attack-Move' },
  { id: 'patrol', zh: '巡逻 / 建筑维修', en: 'Patrol / Repair' },
  { id: 'hold', zh: '固守 ⇄ 警戒', en: 'Hold / Guard' },
  { id: 'stop', zh: '停止并清队列', en: 'Stop Orders' },
  { id: 'idle', zh: '定位空闲战斗兵', en: 'Next Idle Unit' },
  { id: 'deploy', zh: '展开基地 / 火炮架设', en: 'Deploy / Siege' },
  { id: 'sell', zh: '变卖选中建筑', en: 'Sell Building' },
  { id: 'home', zh: '镜头返回基地', en: 'Center on Base' },
  { id: 'heroSkill', zh: '旗舰主动大招', en: 'Hero Ultimate' },
  { id: 'surge', zh: '激活战术狂热', en: 'Tactical Surge' },
  { id: 'superweapon', zh: '释放超级武器', en: 'Superweapon' },
  { id: 'pause', zh: '暂停 / 继续', en: 'Pause / Resume' },
  { id: 'tabBuildings', zh: '切至建筑页', en: 'Buildings Tab' },
  { id: 'tabInfantry', zh: '切至步兵页', en: 'Infantry Tab' },
  { id: 'tabVehicles', zh: '切至载具页', en: 'Armor Tab' },
  { id: 'tabTech', zh: '切至科技页', en: 'Tech Tab' },
];

const VALID_KEY_RE = /^[a-z0-9]$/;
const RESERVED_KEYS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'q', 'e', 'z', 'u', 'm', 'i', 'j', 'l', 'y', 'o']);

export function normalizeKeybinds(raw = null) {
  const out = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return out;
  const used = new Set();
  const pending = [];
  for (const [action, defKey] of Object.entries(DEFAULT_KEYBINDS)) {
    const cand = typeof raw[action] === 'string' ? raw[action].trim().toLowerCase() : '';
    const valid = VALID_KEY_RE.test(cand) && !/^[0-9]$/.test(cand);
    const key = valid ? cand : defKey;
    if (!used.has(key)) {
      out[action] = key;
      used.add(key);
    } else {
      pending.push([action, defKey]);
    }
  }
  const pool = Object.values(DEFAULT_KEYBINDS);
  for (const [action, defKey] of pending) {
    const pick = !used.has(defKey) ? defKey : pool.find(k => !used.has(k));
    if (pick) {
      out[action] = pick;
      used.add(pick);
    }
  }
  return out;
}

export function isValidBindKey(key) {
  const k = String(key || '').trim().toLowerCase();
  if (!VALID_KEY_RE.test(k)) return false;
  if (/^[0-9]$/.test(k)) return false; // 保留给 1-9 编队
  return true;
}

export function rebindAction(binds, action, newKey) {
  const next = normalizeKeybinds(binds);
  if (!Object.hasOwn(next, action)) return next;
  const k = String(newKey || '').trim().toLowerCase();
  if (!isValidBindKey(k)) return next;
  const prevKey = next[action];
  if (prevKey === k) return next;
  // 若新键已被另一动作占用，自动对调避免双动作冲突
  for (const [otherAction, otherKey] of Object.entries(next)) {
    if (otherAction !== action && otherKey === k) {
      next[otherAction] = prevKey;
      break;
    }
  }
  next[action] = k;
  return next;
}

export function resolveKeyAction(binds, key) {
  const k = String(key || '').toLowerCase();
  const map = binds || DEFAULT_KEYBINDS;
  for (const [action, bound] of Object.entries(map)) {
    if (bound === k) return action;
  }
  return null;
}

export function keyLabel(binds, action) {
  const k = (binds || DEFAULT_KEYBINDS)[action] || DEFAULT_KEYBINDS[action] || '';
  return k.toUpperCase();
}

const KEYBINDS_STORAGE_KEY = 'fw-keybinds-v1';

export function loadKeybinds(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return { ...DEFAULT_KEYBINDS };
  try {
    const raw = JSON.parse(storage.getItem(KEYBINDS_STORAGE_KEY) || 'null');
    return normalizeKeybinds(raw);
  } catch {
    return { ...DEFAULT_KEYBINDS };
  }
}

export function saveKeybinds(binds, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const clean = normalizeKeybinds(binds);
  if (storage) {
    try { storage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(clean)); } catch { /* 隐私模式忽略 */ }
  }
  return clean;
}

export { RESERVED_KEYS };
