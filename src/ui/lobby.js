import { DIFFS } from '../config.js';
import { PAINTS, SPAWNS, presetSeats, resolveSeats } from '../sim/roster.js';
import { isEn } from '../i18n/i18n.js';

const named = values => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.name]));
const EN_DIFFS = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const EN_PAINTS = {
  player: 'Azure', enemy: 'Crimson', green: 'Emerald', violet: 'Violet',
  gold: 'Amber', cyan: 'Cyan', pink: 'Rose', orange: 'Orange',
};
const EN_ROSTER_ERRORS = {
  '参战席位须为 2～8 个': 'Roster requires 2–8 seats',
  '本地对局最多支持一名真人': 'Local match supports at most 1 human player',
  '请选择席位类型和电脑难度': 'Select valid seat role and AI difficulty',
  '请选择阵营': 'Select a valid faction',
  '请选择 1～8 队': 'Select team 1–8',
  '每个席位需要不同的颜色': 'Each seat must have a unique color',
  '请选择不同的出生点': 'Each seat must have a unique spawn',
  '至少需要两支不同的队伍': 'At least two opposing teams are required',
};
const EN_SPAWNS = ['Auto', 'SW', 'NE', 'NW', 'SE', 'West', 'East', 'North', 'South'];

function getFields(en) {
  if (en) {
    return {
      role: ['Role', { human: 'Human', ai: 'AI' }],
      difficulty: ['Diff', EN_DIFFS],
      personality: ['General', { auto: 'Random', iron: 'Iron', guerrilla: 'Raider', tech: 'Tech', air: 'Sky' }],
      faction: ['Faction', { player: 'Allies', enemy: 'Soviet' }],
      team: ['Team', Object.fromEntries(SPAWNS.map((_, index) => [index + 1, `T${index + 1}`]))],
      color: ['Color', Object.fromEntries(Object.keys(PAINTS).map(k => [k, EN_PAINTS[k] || k]))],
      spawn: ['Spawn', Object.fromEntries([0, ...SPAWNS.map((_, i) => i + 1)].map((k, i) => [k, EN_SPAWNS[i] || `#${k}`]))],
    };
  }
  return {
    role: ['控制', { human: '真人', ai: '电脑' }],
    difficulty: ['难度', named(DIFFS)],
    personality: ['流派', { auto: '随机', iron: '铁血', guerrilla: '游击', tech: '科技', air: '空天' }],
    faction: ['阵营', { player: '蓝军', enemy: '红军' }],
    team: ['队伍', Object.fromEntries(SPAWNS.map((_, index) => [index + 1, `${index + 1} 队`]))],
    color: ['颜色', named(PAINTS)],
    spawn: ['出生点', named([{ name: '自动' }, ...SPAWNS])],
  };
}

export function describeSeats(seats) {
  const en = isEn();
  const sizes = new Map();
  for (const seat of seats) sizes.set(seat.team, (sizes.get(seat.team) ?? 0) + 1);
  const format = sizes.size === seats.length && seats.length > 2
    ? (en ? `${seats.length}P FFA` : `${seats.length} 人混战`)
    : [...sizes.values()].join('v');
  return seats.some(seat => seat.role === 'human') ? format : (en ? `Spectate · ${format}` : `观战 · ${format}`);
}

export function editSeat(seats, index, field, value) {
  const seat = seats[index];
  if (field === 'team' || field === 'spawn') value = Number(value);
  if (field === 'color' || (field === 'spawn' && value) || (field === 'role' && value === 'human')) {
    const other = seats.find(row => row !== seat && row[field] === value);
    if (other) other[field] = seat[field];
  }
  seat[field] = value;
}

function seatRow(seat, index) {
  const en = isEn();
  const fields = getFields(en);
  const controls = Object.entries(fields).map(([field, [label, values]]) => {
    const options = Object.entries(values).map(([key, text]) =>
      `<option value="${key}" ${String(seat[field] ?? (field === 'personality' ? 'auto' : '')) === key ? 'selected' : ''}>${text}</option>`).join('');
    const disabled = (field === 'difficulty' || field === 'personality') && seat.role === 'human';
    const aria = en ? `Seat ${index + 1} ${label}` : `席位 ${index + 1} ${label}`;
    return `<label><span>${label}</span><select data-field="${field}" aria-label="${aria}" ${disabled ? 'disabled' : ''}>${options}</select></label>`;
  });
  return `<div class="seat-row" data-index="${index}" style="--paint:${PAINTS[seat.color].color}"><b>${index + 1}</b>${controls.join('')}</div>`;
}

export function setupLobby(onChange) {
  const dialog = document.getElementById('rosterDialog');
  const rows = document.getElementById('seatRows');
  const count = document.getElementById('seatCount');
  const watch = document.getElementById('watchMatch');
  const limit = document.getElementById('matchLimit');
  const status = document.getElementById('rosterStatus');
  const apply = document.getElementById('applyRoster');
  const lobby = {
    seats: presetSeats(), limit: 'auto',
    setDifficulty(difficulty) {
      for (const seat of this.seats) seat.difficulty = difficulty;
    },
    setRivalPersonality(personality) {
      for (const seat of this.seats) {
        if (seat.role === 'ai') seat.personality = personality;
      }
    },
    setFaction(faction) {
      const target = this.seats.find(seat => seat.role === 'human') ?? this.seats[0];
      if (!target || target.faction === faction) return;
      target.faction = faction;
      if (this.seats.length === 2) {
        const other = this.seats.find(seat => seat !== target);
        if (other) {
          other.faction = faction === 'player' ? 'enemy' : 'player';
          // 1v1 保持默认蓝('player')/红('enemy')涂装与阵营一致，方便视觉辨识
          if ((target.color === 'player' || target.color === 'enemy') && (other.color === 'player' || other.color === 'enemy')) {
            target.color = faction;
            other.color = faction === 'player' ? 'enemy' : 'player';
          }
        }
      } else if (target.color === 'player' || target.color === 'enemy') {
        if (target.color !== faction) {
          const holder = this.seats.find(seat => seat !== target && seat.color === faction);
          if (holder) holder.color = target.color;
          target.color = faction;
        }
      }
    },
  };
  let draft;
  count.innerHTML = SPAWNS.slice(1).map((_, index) => `<option>${index + 2}</option>`).join('');
  function refresh() {
    if (!draft) return;
    count.value = String(draft.length);
    watch.checked = draft.every(seat => seat.role === 'ai');
    rows.innerHTML = draft.map(seatRow).join('');
    try {
      resolveSeats(draft);
      const aiCount = draft.filter(seat => seat.role === 'ai').length;
      status.textContent = isEn()
        ? `${describeSeats(draft)} · ${aiCount} AI Bot${aiCount === 1 ? '' : 's'}`
        : `${describeSeats(draft)} · ${aiCount} 名电脑`;
      apply.disabled = false;
    } catch (error) {
      status.textContent = isEn() ? (EN_ROSTER_ERRORS[error.message] || error.message) : error.message;
      apply.disabled = true;
    }
  }
  lobby.refresh = refresh;
  document.getElementById('rosterBtn').onclick = () => {
    draft = lobby.seats.map(seat => ({ ...seat }));
    limit.value = lobby.limit;
    refresh();
    dialog.showModal();
  };
  document.getElementById('cancelRoster').onclick = () => dialog.close();
  for (const button of dialog.querySelectorAll('[data-preset]')) {
    button.onclick = () => {
      const format = button.dataset.preset;
      if (format === 'ffa') {
        if (draft.length === 2) resize(4);
        draft.forEach((seat, index) => { seat.team = index + 1; });
      }
      else draft = presetSeats(Number(format), true, draft.find(seat => seat.role === 'ai').difficulty, watch.checked);
      refresh();
    };
  }
  function resize(size) {
    const defaults = presetSeats(size, false, draft.find(seat => seat.role === 'ai').difficulty, true);
    draft = draft.slice(0, size);
    while (draft.length < size) {
      const seat = defaults[draft.length];
      seat.color = Object.keys(PAINTS).find(key => !draft.some(row => row.color === key));
      seat.team = SPAWNS.map((_, index) => index + 1).find(team => !draft.some(row => row.team === team));
      draft.push(seat);
    }
    if (!watch.checked && !draft.some(seat => seat.role === 'human')) draft[0].role = 'human';
  }
  count.onchange = () => {
    resize(Number(count.value));
    refresh();
  };
  watch.onchange = () => {
    if (watch.checked) draft.forEach(seat => { seat.role = 'ai'; });
    else draft[0].role = 'human';
    refresh();
  };
  rows.onchange = event => {
    const control = event.target;
    const index = Number(control.closest('[data-index]').dataset.index);
    editSeat(draft, index, control.dataset.field, control.value);
    refresh();
    rows.querySelector(`[data-index="${index}"] [data-field="${control.dataset.field}"]`).focus({ preventScroll: true });
  };
  apply.onclick = () => {
    lobby.seats = draft;
    lobby.limit = limit.value;
    dialog.close();
    onChange();
  };
  return lobby;
}
