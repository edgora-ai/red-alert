// L3 Red Alert Declarative Audio Event Pack — Plugs into L2 `AudioEventRegistry`
// Pure data/rule table operating exclusively on the L2 `AudioHost` interface (zero upward imports to `src/audio/audio.js`).

import { createAudioEventRegistry } from '../engine/audioRegistry.js';

export const RED_ALERT_AUDIO_EVENTS = {
  shot(a, e, S) { return a.bankShot(e.w, S(e.x, e.y), e.vet || 0, e.techBoost || null); },
  hitMat(a, e, S) { return a.bankHitMat(e, S(e.x, e.y)); },
  shieldHit(a, e, S) { return a.shieldHit(S(e.x, e.y)); },
  thunder(a, e, S, cam) { return a.thunder(S(e.x, e.y), e.x, e.y, cam); },
  eva(a, e) {
    a.evaComms(e.tone || 'ally');
    if (e.voiceId) a.playVoice(e.voiceId, { urgent: e.tone === 'danger' });
  },
  characterComms(a, e) { return a.characterRadio(e); },
  bossAlert(a, e, S) { a.bossAlert(S(e.x, e.y)); a.playVoice('boss_alert', { urgent: true }); },
  dramaBanner(a, e) { return a.dramaBanner(e.level || 'info'); },
  objective(a) { return a.objectivePing(); },
  turretLock(a) { return a.objectivePing(); },
  combo(a, e) { return a.comboChime(e.tier || 1); },
  surgeReady(a) { a.fanfare([523, 784, 1046, 1568], 0.08, 'triangle'); a.playVoice('surge_ready'); },
  surge(a, e, S) { a.surgeActivate(S(e.x, e.y)); a.playVoice('surge_active', { urgent: true }); },
  choiceReady(a) { a.choicePrompt(); a.playVoice('choice_ready'); },
  shift(a) { a.fanfare([440, 659, 880, 659], 0.105, 'triangle'); },
  blink(a, e, S) {
    const out = S(e.x, e.y);
    a.whoosh(0.19, 3200, 240, 0.4, out);
    a.tone({ freq: 220, slideTo: 1320, dur: 0.21, gain: 0.2, out });
  },
  field(a, e, S) {
    const out = S(e.x, e.y);
    for (const freq of [196, 294, 392]) a.tone({ freq, slideTo: freq * 1.5, dur: 0.74, type: 'triangle', gain: 0.13, out });
  },
  release(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(124, 0.48, 0.65, out, 0);
    a.whoosh(0.38, 490, 3000, 0.55, out);
    if (e.echo) {
      a.tone({ freq: 1760, slideTo: 440, dur: 0.17, type: 'triangle', gain: 0.2, out });
      a.tone({ freq: 880, slideTo: 660, dur: 0.46, gain: 0.1, delay: 0.09, out });
    }
  },
  novaReady(a) { a.fanfare([523, 659, 784, 1046], 0.085, 'triangle'); },
  novaCast(a, e, S) {
    const out = S(e.x, e.y);
    a.whoosh(0.52, 220, 2600, 0.5, out);
    a.tone({ freq: 180, slideTo: 920, dur: 0.58, type: 'sawtooth', gain: 0.14, out });
    a.tone({ freq: 440, slideTo: 1320, dur: 0.55, type: 'triangle', gain: 0.15, out });
  },
  novaHit(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(86, 0.72, 0.85, out, 0);
    a.whoosh(0.48, 3200, 180, 0.62, out);
    a.tone({ freq: 1320, slideTo: 330, dur: 0.34, type: 'triangle', gain: 0.22, out });
    a.tone({ freq: 660, slideTo: 440, dur: 0.56, gain: 0.14, delay: 0.08, out });
  },
  orbSpawn(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 880, slideTo: 1320, dur: 0.24, type: 'sine', gain: 0.14, out });
  },
  orbPickup(a, e, S) {
    const out = S(e.x, e.y);
    a.fanfare([587, 880, 1175], 0.065, 'sine');
    a.whoosh(0.18, 600, 2400, 0.25, out);
  },
  streak(a, e) {
    const base = [440, 523, 587, 659, 784][Math.min(4, Math.max(0, (e.tier || 2) - 1))];
    a.fanfare([base, base * 1.25, base * 1.5, base * 2], 0.075, 'triangle');
  },
  boom(a, e, S) { return a.bankBoom(e, S(e.x, e.y)); },
  fuelBlast(a, e, S) {
    const out = S(e.x, e.y);
    const pitch = e.chain ? 1.14 : 1.0;
    a.playSample('boom_big', { out, gain: 0.94, rate: pitch * 0.96, transientBoost: 0.22 });
    a.playSample('hit_debris', { out, gain: 0.62, delay: 0.10 });
    a.thump(68 * pitch, 0.56, 0.78, out, 0);
    a.noise({ dur: 0.46, type: 'lowpass', freq: 1180 * pitch, freqEnd: 150, gain: 0.56, out, pink: true });
    a.whoosh(0.38, 2200 * pitch, 240, 0.42, out, 0.03);
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.32);
    a.duckBuses(0.45, 0.58, 0.5, 0.55);
  },
  craterFormed(a, e, S) {
    const out = S(e.x, e.y);
    const scale = Math.min(1.25, Math.max(0.75, (e.r || 1.6) / 1.8));
    a.thump(54, 0.28 * scale, 0.34 * scale, out, 0.02);
    a.noise({ dur: 0.24 * scale, type: 'bandpass', freq: 520, freqEnd: 180, gain: 0.22 * scale, delay: 0.05, out, pink: true });
  },
  doctrineProtocol(a, e, S) {
    const out = S(e.x, e.y);
    const p = e.protocol || 'prism_overdrive';
    if (p === 'prism_overdrive') {
      [523, 659, 784, 1046].forEach((fr, i) => a.tone({ freq: fr, slideTo: fr * 1.06, dur: 0.34, type: 'triangle', gain: 0.20, delay: i * 0.045, out }));
      a.whoosh(0.32, 1600, 3400, 0.26, out, 0.02);
    } else if (p === 'nanite_dome') {
      a.tone({ freq: 260, slideTo: 520, dur: 0.36, type: 'sine', gain: 0.28, out });
      a.tone({ freq: 390, slideTo: 780, dur: 0.32, type: 'triangle', gain: 0.20, delay: 0.06, out });
    } else if (p === 'orbital_wing') {
      a.whoosh(0.45, 2800, 460, 0.42, out, 0);
      a.tone({ freq: 880, slideTo: 1320, dur: 0.22, type: 'sine', gain: 0.20, delay: 0.08, out });
    } else if (p === 'steel_curtain') {
      a.thump(72, 0.48, 0.65, out, 0);
      a.tone({ freq: 110, slideTo: 146, dur: 0.46, type: 'sawtooth', gain: 0.24, delay: 0.03, out });
      a.tone({ freq: 220, slideTo: 293, dur: 0.38, type: 'triangle', gain: 0.18, delay: 0.08, out });
    } else if (p === 'thermobaric') {
      a.playSample('boom_big', { out, gain: 0.92, rate: 0.92, transientBoost: 0.24 });
      a.thump(62, 0.56, 0.74, out, 0);
      a.noise({ dur: 0.44, type: 'lowpass', freq: 1200, freqEnd: 140, gain: 0.52, out, pink: true });
    } else {
      a.whoosh(0.34, 1800, 320, 0.36, out, 0);
      a.noise({ dur: 0.28, type: 'bandpass', freq: 920, freqEnd: 380, gain: 0.32, out, pink: true });
      a.tone({ freq: 440, slideTo: 660, dur: 0.20, type: 'triangle', gain: 0.18, delay: 0.06, out });
    }
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.28);
  },
  flankCrit(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(155, 0.14, 0.55, out);
    a.noise({ dur: 0.08, type: 'bandpass', freq: 2450, gain: 0.42, out });
    a.tone({ freq: 1920, slideTo: 1420, dur: 0.11, type: 'triangle', gain: 0.18, delay: 0.01, out });
    a.tone({ freq: 2880, slideTo: 2150, dur: 0.08, type: 'sine', gain: 0.11, delay: 0.025, out });
  },
  armorShatter(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(118, 0.19, 0.68, out);
    a.noise({ dur: 0.14, type: 'bandpass', freq: 3650, gain: 0.48, out });
    a.tone({ freq: 2640, slideTo: 1320, dur: 0.16, type: 'sawtooth', gain: 0.14, delay: 0.008, out, lp: 4200 });
    a.tone({ freq: 3520, slideTo: 2210, dur: 0.13, type: 'sine', gain: 0.13, delay: 0.022, out });
  },
  harvDistress(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 988, slideTo: 1175, dur: 0.08, type: 'triangle', gain: 0.16, out });
    a.tone({ freq: 784, slideTo: 988, dur: 0.10, type: 'triangle', gain: 0.18, delay: 0.10, out });
    a.tone({ freq: 1175, slideTo: 880, dur: 0.11, type: 'sine', gain: 0.14, delay: 0.21, out });
  },
  crush(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(86, 0.18, 0.58, out);
    a.noise({ dur: 0.12, type: 'lowpass', freq: 620, freqEnd: 160, gain: 0.48, out, pink: true });
  },
  deposit(a, e, S) { a.coin(S(e.x, e.y)); },
  place(a, e, S) { a.place(S(e.x, e.y)); },
  sell(a, e, S) { a.sell(S(e.x, e.y)); },
  buildStart(a, e) { a.buildStart(e.kind || 'building'); },
  repair(a, e, S) { a.repair(e.on !== false, S(e.x, e.y)); },
  weld(a, e, S) {
    const out = S(e.x, e.y);
    a.noise({ dur: e.patch ? 0.14 : 0.08, type: 'bandpass', freq: 2150 + Math.random() * 450, gain: e.patch ? 0.16 : 0.085, out });
    a.tone({ freq: e.patch ? 780 : 980, slideTo: e.patch ? 1120 : 820, dur: e.patch ? 0.12 : 0.055, type: 'triangle', gain: e.patch ? 0.075 : 0.04, out, lp: 2200 });
    if (e.patch) a.tone({ freq: 523, slideTo: 784, dur: 0.14, type: 'sine', gain: 0.08, delay: 0.05, out });
  },
  minePlant(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 920, slideTo: 620, dur: 0.05, type: 'triangle', gain: 0.12, out });
    a.tone({ freq: 1480, slideTo: 1820, dur: 0.07, type: 'sine', gain: 0.11, delay: 0.07, out });
  },
  mineBlast(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('boom_med', { out, gain: 0.95, delay: 0.02, transientBoost: 0.22 });
    a.playSample('hit_debris', { out, gain: 0.68, delay: 0.08 });
    a.tone({ freq: 2100, slideTo: 1200, dur: 0.03, type: 'square', gain: 0.14, out });
    a.thump(74, 0.42, 0.72, out, 0.02);
    a.noise({ dur: 0.30, type: 'lowpass', freq: 1350, freqEnd: 180, gain: 0.48, out, delay: 0.02, pink: true });
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.22);
  },
  airstrike(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 1420, slideTo: 1880, dur: 0.09, type: 'sine', gain: 0.12, out });
    a.whoosh(0.85, 3400, 320, 0.62, out, 0.08);
    a.noise({ dur: 0.72, type: 'bandpass', freq: 920, freqEnd: 260, gain: 0.42, out, delay: 0.12, pink: true });
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.28);
  },
  barrage(a, e, S) {
    const out = S(e.x, e.y);
    for (let i = 0; i < 6; i++) {
      a.whoosh(0.24, 1950 - i * 80, 420, 0.32, out, i * 0.11);
      a.tone({ freq: 680 + i * 35, slideTo: 240, dur: 0.16, type: 'sawtooth', gain: 0.08, delay: i * 0.11, out, lp: 2200 });
    }
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.28);
  },
  ready(a, e) {
    const k = e.kind || 'building';
    a.ready(k);
    if (!e.silentVoice) a.playVoice(k === 'inf' ? 'unit_ready' : k === 'veh' ? 'veh_ready' : 'building_ready');
  },
  error(a) { a.error(); },
  move(a, e) {
    a.ack(e.heavy ? 310 : 540, 0.055, 0.065, !!e.heavy, true, e.unitClass || null);
    if (e.unitClass) a.playVoice(`${e.unitClass}_move`);
  },
  select(a, e) {
    a.ack(e.heavy ? 520 : 880, 0.042, 0.052, !!e.heavy, false, e.unitClass || null);
    if (e.unitClass) a.playVoice(`${e.unitClass}_sel`);
  },
  capture(a) { a.fanfare([523, 659, 784, 1046], 0.12, 'sine'); },
  promote(a, e) { a.promote(e.level || 1); if ((e.level || 1) >= 2) a.playVoice('ace_promoted'); },
  underAttack(a, e, S) {
    const out = S(e.x, e.y);
    if (e.isBase) {
      a.klaxon(out);
      a.playVoice('under_attack', { urgent: true });
    } else {
      a.tone({ freq: 720, slideTo: 540, dur: 0.09, type: 'triangle', gain: 0.14, out, vary: false });
      a.playVoice('under_attack', { urgent: false });
    }
  },
  superLaunch(a, e, S) { a.superCharge(S(e.x, e.y), e.kind); a.playVoice('super_launch', { urgent: true }); },
  superHit(a, e, S) { a.superBoom(S(e.x, e.y), e.kind); },
  railbeam(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 210, slideTo: 2300, dur: 0.22, type: 'sawtooth', gain: 0.24, out, lp: 4200 });
    a.noise({ dur: 0.14, type: 'highpass', freq: 2600, gain: 0.8, out, delay: 0.14 });
    a.thump(72, 0.65, 1.0, out, 0.14);
    a.tone({ freq: 1180, slideTo: 140, dur: 0.45, type: 'triangle', gain: 0.22, delay: 0.16, out });
  },
  juggernaut(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 62, slideTo: 165, dur: 0.68, type: 'sawtooth', gain: 0.34, out, lp: 960 });
    a.thump(76, 0.55, 0.95, out, 0);
    a.whoosh(0.5, 300, 1800, 0.48, out, 0.05);
  },
  swarm(a, e, S) {
    const out = S(e.x, e.y);
    for (let i = 0; i < 6; i++) {
      a.tone({ freq: 1480 - i * 80, slideTo: 360, dur: 0.14, type: 'triangle', gain: 0.18, delay: i * 0.045, out });
    }
    a.whoosh(0.35, 900, 3200, 0.36, out, 0.02);
  },
  podLand(a, e, S) {
    const out = S(e.x, e.y);
    a.whoosh(0.24, 2800, 220, 0.55, out);
    a.thump(62, 0.52, 1.0, out, 0.04);
    a.noise({ dur: 0.26, type: 'lowpass', freq: 520, freqEnd: 110, gain: 0.78, out, delay: 0.04, pink: true });
    a.tone({ freq: 1120, slideTo: 640, dur: 0.07, type: 'triangle', gain: 0.12, delay: 0.18, out });
  },
  siren(a, e, S) { a.strikeSiren(S(e.x, e.y)); },
  killConfirm(a) { a.killConfirm(); },
  lowPower(a) { a.lowPowerAlarm(); a.playVoice('low_power'); },
  techDone(a) { a.techDone(); a.playVoice('tech_done'); },
  scan(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 880, slideTo: 1760, dur: 0.28, type: 'sine', gain: 0.14, out, vary: false });
    a.tone({ freq: 1320, slideTo: 1980, dur: 0.32, type: 'triangle', gain: 0.1, delay: 0.14, out, vary: false });
  },
  emp(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(92, 0.65, 0.85, out, 0);
    a.whoosh(0.42, 3400, 180, 0.62, out);
    a.tone({ freq: 1480, slideTo: 110, dur: 0.45, type: 'sawtooth', gain: 0.22, out, lp: 2800 });
  },
  ping(a, e) {
    const freqs = { attack: [980, 1320], defend: [620, 880], rally: [740, 1108], danger: [1180, 920] }[e.kind] || [880, 1180];
    a.tone({ freq: freqs[0], dur: 0.11, type: 'triangle', gain: 0.20, vary: false });
    a.tone({ freq: freqs[1], dur: 0.17, type: 'sine', gain: 0.22, delay: 0.08, vary: false });
  },
  smoke(a, e, S) {
    const out = S(e.x, e.y);
    a.thump(128, 0.14, 0.58, out);
    a.noise({ dur: 0.52, type: 'bandpass', freq: 1450, freqEnd: 520, gain: 0.46, out, delay: 0.04, pink: true });
  },
  paradrop(a, e, S) {
    const out = S(e.x, e.y);
    a.whoosh(0.65, 260, 1400, 0.45, out);
    a.noise({ dur: 0.22, type: 'bandpass', freq: 1500, gain: 0.30, delay: 0.25, out });
    a.fanfare([330, 440, 587], 0.08, 'triangle');
    a.playVoice('reinf_arrived');
  },
  ironCurtain(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 110, slideTo: 72, dur: 0.72, type: 'sawtooth', gain: 0.28, out, lp: 900 });
    a.tone({ freq: 220, slideTo: 165, dur: 0.65, type: 'triangle', gain: 0.18, delay: 0.04, out });
    a.thump(68, 0.5, 0.7, out, 0);
  },
  crateDrop(a) { a.fanfare([659, 880, 1175], 0.09, 'sine'); },
  cratePickup(a, e, S) {
    const out = S(e.x, e.y);
    a.fanfare([523, 659, 784, 1046], 0.075, 'triangle');
    a.whoosh(0.2, 700, 2600, 0.26, out);
  },
  siege(a, e, S) {
    const out = S(e.x, e.y);
    a.noise({ dur: 0.12, type: 'lowpass', freq: 520, freqEnd: 160, gain: 0.45, out });
    a.tone({ freq: 240, slideTo: 95, dur: 0.16, type: 'triangle', gain: 0.22, out, vary: false });
    a.tone({ freq: 560, dur: 0.06, type: 'square', gain: 0.08, delay: 0.12, out, vary: false });
  },
  kirovAlert(a, e, S) {
    a.duckBuses(0.46, 0.58, 0.85, 0.65);
    a.tone({ freq: 82.4, slideTo: 76, dur: 0.96, type: 'sawtooth', gain: 0.24, lp: 640, vary: false });
    a.tone({ freq: 123.5, slideTo: 114, dur: 0.86, type: 'sawtooth', gain: 0.17, delay: 0.18, lp: 880, vary: false });
    a.strikeSiren(S(e.x, e.y));
    a.playVoice('boss_kirov', { urgent: true });
  },
  bossPhase(a, e, S) {
    a.setMusicTheme('boss');
    a.duckBuses(0.48, 0.54, 0.95, 0.6);
    const out = S(e.x, e.y);
    a.thump(54, 0.75, 0.96, out, 0);
    a.tone({ freq: 73.4, slideTo: 68, dur: 1.05, type: 'sawtooth', gain: 0.28, lp: 620, out, vary: false });
    a.tone({ freq: 146.8, slideTo: 138, dur: 0.9, type: 'sawtooth', gain: 0.16, delay: 0.08, lp: 1080, out, vary: false });
    a.whoosh(0.55, 420, 2600, 0.44, out, 0.04);
    a.eventHeat = 1.25;
    a.playVoice('boss_phase2', { urgent: true });
  },
  bossTelegraph(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('ui_alarm', { out, gain: 0.56, rate: 1.12 });
    a.tone({ freq: 480, slideTo: 1320, dur: 0.55, type: 'sawtooth', gain: 0.14, lp: 2400, out, vary: false });
    a.tone({ freq: 1040, dur: 0.075, type: 'square', gain: 0.10, delay: 0.06, lp: 2800, out, vary: false });
    a.tone({ freq: 1280, dur: 0.085, type: 'square', gain: 0.11, delay: 0.20, lp: 3000, out, vary: false });
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.22);
  },
  bossInterrupt(a, e, S) {
    a.duckBuses(0.58, 0.7, 0.65, 0.4);
    const out = S(e.x, e.y);
    a.playSample('foley_electric', { out, gain: 0.88, rate: 1.08 });
    a.playSample('hit_metal', { out, gain: 0.78, rate: 0.84, delay: 0.04 });
    a.noise({ dur: 0.14, type: 'highpass', freq: 2900, gain: 0.36, out });
    a.tone({ freq: 1620, slideTo: 150, dur: 0.36, type: 'sawtooth', gain: 0.20, lp: 3200, out, vary: false });
    a.fanfare([523, 659, 784, 1046], 0.065, 'triangle');
    a.killConfirm();
    a.playVoice('boss_interrupt', { urgent: true });
  },
  shatterCrit(a, e, S) {
    const out = S(e.x, e.y);
    a.noise({ dur: 0.09, type: 'highpass', freq: 3400, gain: 0.44, out });
    a.tone({ freq: 1740, slideTo: 260, dur: 0.16, type: 'sawtooth', gain: 0.16, lp: 3800, out });
    a.thump(96, 0.22, 0.62, out, 0.01);
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.14);
    a.playVoice('shatter_crit');
  },
  doctrineShift(a, e) {
    if (e.doctrine === 'guardian') {
      a.fanfare([523.25, 659.25, 783.99, 1046.5], 0.095, 'sine');
      a.tone({ freq: 261.6, dur: 0.55, type: 'triangle', gain: 0.14, vary: false });
      a.playVoice('doctrine_guardian', { urgent: true });
    } else {
      a.thump(62, 0.48, 0.85, a.sfxBus, 0);
      a.tone({ freq: 82.4, slideTo: 78, dur: 0.56, type: 'sawtooth', gain: 0.22, lp: 780, vary: false });
      a.tone({ freq: 123.5, slideTo: 118, dur: 0.48, type: 'sawtooth', gain: 0.14, delay: 0.06, lp: 1020, vary: false });
      a.noise({ dur: 0.12, type: 'bandpass', freq: 1650, gain: 0.34, delay: 0.02 });
      a.playVoice('doctrine_iron', { urgent: true });
    }
  },
  retreatRepair(a, e, S) {
    const out = S(e.x, e.y);
    a.tone({ freq: 560, slideTo: 420, dur: 0.08, type: 'triangle', gain: 0.14, out, vary: false });
    a.tone({ freq: 560, slideTo: 420, dur: 0.09, type: 'triangle', gain: 0.14, delay: 0.11, out, vary: false });
    a.playVoice('retreat_repair', { urgent: true });
  },
  autoMacro(a, e) {
    const on = !!(e.on ?? e.enabled);
    a.tone({ freq: on ? 620 : 480, slideTo: on ? 940 : 320, dur: 0.12, type: 'triangle', gain: 0.13, vary: false });
    if (on) a.playVoice('auto_macro');
  },
  suddenDeath(a) {
    a.duckBuses(0.52, 0.62, 0.85, 0.5);
    a.thump(58, 0.65, 0.9, a.sfxBus, 0);
    a.tone({ freq: 92.5, slideTo: 110, dur: 0.85, type: 'sawtooth', gain: 0.22, lp: 900, vary: false });
    a.fanfare([392, 523.25, 659.25, 783.99], 0.075, 'triangle');
    a.eventHeat = 1.25;
    a.playVoice('sudden_death', { urgent: true });
  },
  hijack(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('foley_mech', { out, gain: 0.88, rate: 1.06 });
    a.playSample('foley_electric', { out, gain: 0.76, delay: 0.06 });
    a.tone({ freq: 380, slideTo: 920, dur: 0.22, type: 'sawtooth', gain: 0.15, lp: 2800, out, vary: false });
    a.fanfare([523.25, 659.25, 783.99, 1046.5], 0.06, 'triangle');
    a.playVoice('veh_ready', { urgent: true });
  },
  scrapUpgrade(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('foley_metal', { out, gain: 0.80, rate: e.level >= 2 ? 1.12 : 0.96 });
    a.playSample('foley_mech', { out, gain: 0.65, delay: 0.05 });
    const base = e.level >= 2 ? 660 : 520;
    a.tone({ freq: base, slideTo: base * 1.5, dur: 0.16, type: 'triangle', gain: 0.14, out, vary: false });
    a.tone({ freq: base * 1.5, dur: 0.12, type: 'sine', gain: 0.12, delay: 0.09, out, vary: false });
  },
  overcharge(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('foley_electric', { out, gain: 0.78, rate: 1.15 });
    a.tone({ freq: 320, slideTo: 880, dur: 0.24, type: 'triangle', gain: 0.14, out, vary: false });
    a.tone({ freq: 880, slideTo: 1320, dur: 0.18, type: 'sine', gain: 0.10, delay: 0.08, out, vary: false });
  },
  aceBounty(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('ui_coin', { out, gain: 0.84, rate: e.boss ? 1.08 : 1.0 });
    if (e.boss) a.playSample('foley_cheer', { out, gain: 0.62, delay: 0.12 });
    a.tone({ freq: 987.7, dur: 0.08, type: 'sine', gain: 0.13, out, vary: false });
    a.tone({ freq: 1318.5, dur: 0.09, type: 'sine', gain: 0.14, delay: 0.065, out, vary: false });
    a.tone({ freq: 1568.0, dur: 0.16, type: 'triangle', gain: 0.14, delay: 0.13, out, vary: false });
  },
  weatherShift(a, e) {
    const w = e.weather || 'clear';
    if (w === 'storm' || w === 'rain') {
      a.playSample('foley_thunder', { out: a.ambienceBus, gain: w === 'storm' ? 0.58 : 0.34, rate: 0.94 });
      a.whoosh(0.9, 680, 220, 0.22, a.ambienceBus, 0.05);
    } else if (w === 'snow') {
      a.whoosh(1.1, 1450, 520, 0.24, a.ambienceBus, 0.02);
      a.tone({ freq: 587.3, slideTo: 523.25, dur: 0.55, type: 'sine', gain: 0.05, out: a.ambienceBus, vary: false });
    } else {
      a.tone({ freq: 440, slideTo: 659.25, dur: 0.42, type: 'sine', gain: 0.055, out: a.ambienceBus, vary: false });
    }
  },
  cameraFocus(a) {
    a.playSample('ui_click', { out: a.sfxBus, gain: 0.42, rate: 1.18 });
    a.whoosh(0.18, 420, 1680, 0.14, a.sfxBus, 0);
  },
  suppressed(a, e, S) {
    const out = S(e.x, e.y);
    a.noise({ dur: 0.06, type: 'bandpass', freq: 2200, freqEnd: 900, gain: 0.16, out });
  },
  powerToggle(a, e, S) {
    const out = e.x != null ? S(e.x, e.y) : a.sfxBus;
    if (e.on) {
      a.noise({ dur: 0.04, type: 'bandpass', freq: 1400, gain: 0.14, out });
      a.tone({ freq: 120, slideTo: 460, dur: 0.22, type: 'triangle', gain: 0.14, delay: 0.02, out, vary: false });
      a.tone({ freq: 660, dur: 0.08, type: 'sine', gain: 0.09, delay: 0.16, out, vary: false });
    } else {
      a.noise({ dur: 0.06, type: 'lowpass', freq: 920, gain: 0.18, out });
      a.tone({ freq: 310, slideTo: 82, dur: 0.24, type: 'sawtooth', gain: 0.13, lp: 960, out, vary: false });
    }
  },
  prodHold(a, e) {
    if (e.paused) {
      a.tone({ freq: 540, dur: 0.06, type: 'triangle', gain: 0.11, vary: false });
      a.tone({ freq: 360, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.06, vary: false });
    } else {
      a.tone({ freq: 380, dur: 0.06, type: 'triangle', gain: 0.11, vary: false });
      a.tone({ freq: 620, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.06, vary: false });
    }
  },
  holdFire(a, e) {
    if (e.on) {
      a.noise({ dur: 0.025, type: 'bandpass', freq: 1600, gain: 0.10 });
      a.tone({ freq: 640, slideTo: 420, dur: 0.075, type: 'sine', gain: 0.09, vary: false });
    } else {
      a.noise({ dur: 0.025, type: 'highpass', freq: 2400, gain: 0.10 });
      a.tone({ freq: 480, slideTo: 840, dur: 0.075, type: 'triangle', gain: 0.10, vary: false });
    }
  },
  unloadAt(a, e, S) {
    const out = e.x != null ? S(e.x, e.y) : a.sfxBus;
    a.tone({ freq: 240, slideTo: 340, dur: 0.14, type: 'triangle', gain: 0.13, out, vary: false });
    a.noise({ dur: 0.09, type: 'bandpass', freq: 1100, freqEnd: 520, gain: 0.12, delay: 0.04, out });
  },
  bridgeCollapse(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('hit_metal', { out, gain: 0.86, rate: 0.68 });
    a.thump(48, 0.72, 0.94, out, 0);
    a.tone({ freq: 148, slideTo: 52, dur: 0.68, type: 'sawtooth', gain: 0.22, lp: 520, out, vary: false });
    a.whoosh(0.82, 260, 1450, 0.42, out, 0.12);
    a.noise({ dur: 0.65, type: 'bandpass', freq: 720, freqEnd: 280, gain: 0.34, delay: 0.18, out, pink: true });
    a.eventHeat = Math.min(1.25, a.eventHeat + 0.32);
  },
  bridgeRepair(a, e, S) {
    const out = S(e.x, e.y);
    a.playSample('foley_mech', { out, gain: 0.84, rate: 1.04 });
    a.playSample('foley_metal', { out, gain: 0.72, rate: 1.12, delay: 0.06 });
    a.noise({ dur: 0.24, type: 'bandpass', freq: 2200, freqEnd: 920, gain: 0.18, delay: 0.05, out });
    if (e.rebuilt) {
      a.tone({ freq: 440, dur: 0.09, type: 'triangle', gain: 0.13, delay: 0.10, out, vary: false });
      a.tone({ freq: 659.25, dur: 0.11, type: 'triangle', gain: 0.14, delay: 0.18, out, vary: false });
      a.tone({ freq: 880, dur: 0.18, type: 'sine', gain: 0.13, delay: 0.26, out, vary: false });
    }
  },
  hvKill(a, e) {
    if (e.killerSide && e.killerSide === a.humanSide) {
      a.tone({ freq: 1174.6, dur: 0.065, type: 'triangle', gain: 0.075, vary: false });
      a.tone({ freq: 1568.0, dur: 0.095, type: 'sine', gain: 0.07, delay: 0.055, vary: false });
    }
  },
  click(a) {
    if (!a.playSample('ui_click', { gain: 0.55, rate: 1.06, priority: true })) {
      a.tone({ freq: 1120, slideTo: 1380, dur: 0.035, type: 'triangle', gain: 0.075, vary: false });
    }
  },
  order(a, e) {
    a.ack(620, 0.06, 0.14, !!e.heavy, true, e.unitClass || null);
  },
  win(a) { a.jingle(true); a.playVoice('victory', { urgent: true }); },
  lose(a) { a.jingle(false); a.playVoice('defeat', { urgent: true }); },
};

export function createRedAlertAudioRegistry() {
  return createAudioEventRegistry(RED_ALERT_AUDIO_EVENTS);
}
