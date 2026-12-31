// L4 App Shell — Match Quick-Save, Multi-Slot Snapshots & Lobby Resume Controller
// Acyclic controller communicating strictly through the shared `app` runtime context.

import { GAME_MODES } from '../config.js';
import {
  deserializeMatch, loadSnapshotFromStorage,
  saveSnapshotToSlot, loadSnapshotFromSlot, deleteSnapshotSlot, listSnapshotSlots,
} from '../sim/snapshot.js';
import { escapeHtml } from '../ui/html.js';
import { isEn, locMapName, locModeName, locText } from '../i18n/i18n.js';

export function createSaveController(app) {
  const { game, camera } = app;
  const resumeBtn = document.getElementById('resumeBtn');

  function quickSaveMatch(silent = false, slotId = 'quick') {
    const { match, world, lockstep, input, sound } = app;
    if (!match || !world || world.winner || world.observing || world.replaying) return false;
    if (lockstep) {
      if (!silent) {
        world.messages.push({
          side: world.localSide,
          text: isEn() ? 'LAN match auto-saves replay on finish' : '局域网联机暂不支持本地快存，完局自动归档录像',
          ttl: 140,
        });
      }
      return false;
    }
    const snap = saveSnapshotToSlot(slotId, match, camera, null, {
      groups: input?.groups || null,
      camBookmarks: input?.camBookmarks || null,
    });
    if (!snap) return false;
    renderSaveSlots();
    if (!silent) {
      const slotTag = slotId === 'quick' ? '' : ` [${slotId.toUpperCase()}]`;
      const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      world.messages.push({
        side: world.localSide,
        text: isEn()
          ? (isMob ? `💾 Match saved${slotTag} (${snap.meta.clock})` : `💾 Match saved${slotTag} (${snap.meta.clock} · press F9 anytime to quick-save)`)
          : (isMob ? `💾 战局已保存${slotTag}（${snap.meta.label} · ${snap.meta.clock}）` : `💾 战局已保存${slotTag}（${snap.meta.label} · ${snap.meta.clock}，按 F9 随时快存）`),
        ttl: 160,
      });
      sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
    }
    return true;
  }

  function quickLoadMatch(slotId = 'quick') {
    if (app.lockstep) return false;
    const raw = loadSnapshotFromSlot(slotId);
    if (!raw) return false;
    const restored = deserializeMatch(raw);
    if (!restored) return false;
    app.startGame(restored);
    app.world?.messages.push({
      side: app.world.localSide,
      text: isEn()
        ? `📂 Match snapshot restored (${restored.meta.clock})`
        : `📂 已读取战局存档（${restored.meta.label} · ${restored.meta.clock}）`,
      ttl: 160,
    });
    app.sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
    return true;
  }

  function renderSaveSlots() {
    const host = document.getElementById('saveSlotList');
    if (!host) return;
    const en = isEn();
    const { match, world, lockstep } = app;
    const canSaveNow = !!(match && world && !world.winner && !world.observing && !world.replaying && !lockstep);
    const slots = listSnapshotSlots().filter(s => s.slotId !== 'quick');
    host.innerHTML = slots.map((s, idx) => {
      const label = en ? `Slot ${idx + 1}` : `存档位 ${idx + 1}`;
      const mapTag = s.map ? ` · ${locMapName(s.map, s.map, en)}` : '';
      const info = s.exists
        ? `${en ? locModeName(s.modeKey, locText(s.meta?.label || '')) : (s.meta?.label || '')}${mapTag} · ${s.meta?.clock || '00:00'}`
        : (en ? 'Empty' : '空槽位');
      return `<div class="save-slot-row" data-slot="${escapeHtml(s.slotId)}">`
        + `<div class="save-slot-meta"><b>${escapeHtml(label)}</b><small>${escapeHtml(info)}</small></div>`
        + `<div class="save-slot-btns">`
        + `<button type="button" data-act="save"${canSaveNow ? '' : ' disabled'} title="${en ? 'Save to slot' : '保存到此槽位'}">💾</button>`
        + `<button type="button" data-act="load"${s.exists && !lockstep ? '' : ' disabled'} title="${en ? 'Load slot' : '读取此槽位'}">📂</button>`
        + `<button type="button" class="del" data-act="del"${s.exists ? '' : ' disabled'} title="${en ? 'Clear slot' : '清空槽位'}">×</button>`
        + `</div></div>`;
    }).join('');
    for (const row of host.querySelectorAll('.save-slot-row[data-slot]')) {
      const sid = row.dataset.slot;
      row.querySelector('[data-act="save"]').onclick = () => quickSaveMatch(false, sid);
      row.querySelector('[data-act="load"]').onclick = () => {
        if (quickLoadMatch(sid)) document.getElementById('settings')?.classList.add('hidden');
      };
      const delBtn = row.querySelector('[data-act="del"]');
      delBtn.onclick = () => {
        if (document.body?.classList?.contains('is-mobile') && delBtn.dataset.armed !== '1') {
          delBtn.dataset.armed = '1';
          delBtn.textContent = en ? 'Sure?' : '确认?';
          setTimeout(() => {
            if (delBtn.isConnected && delBtn.dataset.armed === '1') {
              delete delBtn.dataset.armed;
              delBtn.textContent = '×';
            }
          }, 3000);
          return;
        }
        deleteSnapshotSlot(sid);
        renderSaveSlots();
      };
    }
  }

  function syncResumeMeta() {
    const snap = loadSnapshotFromStorage();
    if (resumeBtn) resumeBtn.hidden = !snap;
    const metaEl = document.getElementById('resumeMeta');
    if (!metaEl || !snap) return;
    const modeDef = GAME_MODES[snap.modeKey];
    const modeLabel = isEn()
      ? locModeName(snap.modeKey, modeDef?.name ? locText(modeDef.name) : 'SAVED MATCH')
      : (snap.meta?.label || modeDef?.name || '未完成战局');
    metaEl.textContent = `${modeLabel} · ${snap.meta?.clock || '00:00'}`;
  }

  game.onQuickSave = () => quickSaveMatch(false);
  game.onQuickLoad = () => quickLoadMatch();
  document.getElementById('gearBtn')?.addEventListener('click', () => renderSaveSlots());

  if (resumeBtn) {
    resumeBtn.onclick = e => {
      try {
        if (e.isTrusted) app.sound?.unlock?.();
        if (!quickLoadMatch()) app.startGame();
      } catch (err) { app.showFatal(err.message); console.error(err); }
    };
    syncResumeMeta();
  }

  return { quickSaveMatch, quickLoadMatch, renderSaveSlots, syncResumeMeta };
}
