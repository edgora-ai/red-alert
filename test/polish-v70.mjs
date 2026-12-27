import test from 'node:test';
import assert from 'node:assert/strict';
import { setLang, applyDomLanguage } from '../src/i18n/i18n.js';
import { describeSeats } from '../src/ui/lobby.js';
import { presetSeats } from '../src/sim/roster.js';
import { LanClient } from '../src/net/lanClient.js';

const CJK = /[\u4e00-\u9fff]/;

test('V70: Roster/LAN/Career/Replay/Keybind modal i18n, describeSeats & LanClient errors achieve 100% EN zero-CJK parity', () => {
  setLang('en');
  try {
    // 1) describeSeats in EN mode (FFA & Spectator)
    const ffaSeats = presetSeats(4, false, 'normal', false);
    const ffaText = describeSeats(ffaSeats);
    assert.ok(!CJK.test(ffaText) && ffaText.includes('4P FFA'), `EN FFA text clean: ${ffaText}`);
    const specSeats = presetSeats(4, true, 'normal', true);
    const specText = describeSeats(specSeats);
    assert.ok(!CJK.test(specText) && specText.includes('Spectate'), `EN Spectator text clean: ${specText}`);

    // 2) LanClient connection error localized in EN mode
    let gotErr = '';
    const lc = new LanClient({ onError: e => { gotErr = e; } });
    // Trigger error handler path cleanly when WebSocket constructor throws
    const origWS = globalThis.WebSocket;
    globalThis.WebSocket = class { constructor() { throw new Error(''); } };
    try {
      lc.connect('ws://127.0.0.1:9/ws', 'Commander');
    } finally {
      globalThis.WebSocket = origWS;
    }
    assert.ok(gotErr && !CJK.test(gotErr), `EN LanClient error has zero CJK: ${gotErr}`);

    // 3) applyDomI18n translates all modal labels, hints, options, and aria-labels with zero CJK
    const els = {};
    const mk = (id, text = '', extra = {}) => {
      const el = {
        id,
        textContent: text,
        innerHTML: text,
        value: extra.value ?? '',
        placeholder: '',
        attrs: {},
        options: extra.options || [],
        parentElement: extra.parentText != null ? { firstChild: { nodeType: 3, textContent: extra.parentText } } : null,
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k]; },
        querySelector() { return null; },
      };
      els[id] = el;
      return el;
    };
    mk('rosterTitle', '席位与组队');
    mk('cancelRoster', '×');
    mk('closeLan', '×');
    mk('lanServerUrl', '');
    mk('closeCareer', '×');
    mk('closeReplay', '×');
    mk('replayCodeInput', '');
    mk('closeKeybinds', '×');
    mk('seatCount', '', { parentText: '参战席位 ' });
    mk('matchLimit', '', {
      parentText: '对局时限 ',
      options: [
        { value: 'auto', textContent: '自动' },
        { value: '0', textContent: '不限时' },
        { value: '10', textContent: '10 分钟' },
      ],
    });
    mk('applyRoster', '确认配置');
    mk('lanServerTip', '主机电脑运行 npm run lan');
    mk('lanCodeLabel', '房号');
    mk('lanMapLbl', '地图');
    mk('lanModeLbl', '模式');
    mk('lanFundLbl', '资金');
    mk('lanLimitLbl', '时限');
    mk('p2pStatus', '待建立直连');
    mk('lanNickInput', '', { value: '指挥官' });
    mk('careerMerit', '⚡ 120 军功点');

    const headSpans = Array.from({ length: 7 }, () => ({ textContent: '席' }));
    const hints = [{ textContent: '本机最多' }, { textContent: '自动时限' }];
    const ffaBtn = { textContent: '自由混战' };
    const doc = {
      documentElement: { lang: 'zh-CN' },
      getElementById: id => els[id] || null,
      querySelector: sel => (sel === '#rosterDialog [data-preset="ffa"]' ? ffaBtn : null),
      querySelectorAll: sel => {
        if (sel === '#rosterDialog .seat-head span') return headSpans;
        if (sel === '#rosterDialog .roster-hint') return hints;
        return [];
      },
    };
    applyDomLanguage('en', doc);

    for (const [id, el] of Object.entries(els)) {
      if (id === 'lanServerTip') assert.ok(!CJK.test(el.innerHTML), `${id}.innerHTML clean: ${el.innerHTML}`);
      else assert.ok(!CJK.test(el.textContent), `${id}.textContent clean: ${el.textContent}`);
      assert.ok(!CJK.test(el.value), `${id}.value clean: ${el.value}`);
      for (const [ak, av] of Object.entries(el.attrs)) {
        assert.ok(!CJK.test(av), `${id}[${ak}] clean: ${av}`);
      }
      for (const opt of el.options) {
        assert.ok(!CJK.test(opt.textContent), `${id}.option clean: ${opt.textContent}`);
      }
      if (el.parentElement) {
        assert.ok(!CJK.test(el.parentElement.firstChild.textContent), `${id}.label clean`);
      }
    }
    assert.ok(!CJK.test(ffaBtn.textContent), 'FFA button EN clean');
    assert.ok(headSpans.every(s => !CJK.test(s.textContent)), 'Roster table headers EN clean');
    assert.ok(hints.every(h => !CJK.test(h.textContent)), 'Roster hints EN clean');
  } finally {
    setLang('zh');
  }
});
