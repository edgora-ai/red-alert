// L2 Reusable RTS Engine Core — Spatial 3D WebAudio Mixer, Acoustic DSP & Bus Graph
// Zero game-specific literals or imports; 100% deterministic seeded DSP via L1 `mulberry32`.

import { mulberry32 } from './prng.js';

export function makeSoftClipCurve(amount = 1.25) {
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

function smoothLoopSeam(out, fadeSamples = 256) {
  const n = Math.min(fadeSamples, Math.floor(out.length / 4));
  if (n < 4) return;
  const anchor = out[0];
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / n;
    const endIdx = out.length - n + i;
    out[endIdx] = out[endIdx] * (1 - t) + anchor * t;
  }
}

export function makeWhiteNoiseBuffer(ctx, seconds = 2.0, seed = 104729) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(64, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  const rng = mulberry32(seed);
  for (let i = 0; i < len; i++) out[i] = rng() * 2 - 1;
  smoothLoopSeam(out);
  return buf;
}

export function makePinkNoiseBuffer(ctx, seconds = 2.5, seed = 224737) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(64, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  const rng = mulberry32(seed);
  // Paul Kellet pink noise filter for warm outdoor ambience / wind / water beds
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
    b6 = white * 0.115926;
  }
  smoothLoopSeam(out);
  return buf;
}

export function makeAcousticIR(ctx, seconds = 2.0, seed = 350377) {
  // Stereo outdoor acoustic impulse response: discrete early taps + progressive air high-frequency absorption
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(64, Math.floor(sr * seconds));
  const ir = ctx.createBuffer(2, len, sr);
  const rng = mulberry32(seed);
  const earlyTaps = [
    [0.011, 0.72, 0.35], [0.017, 0.32, 0.68], [0.024, 0.56, 0.44],
    [0.031, 0.40, 0.52], [0.039, 0.48, 0.30], [0.047, 0.28, 0.42],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const white = rng() * 2 - 1;
      const alpha = Math.max(0.035, 0.42 * Math.pow(1 - k, 1.8));
      lp += alpha * (white - lp);
      const decay = Math.pow(1 - k, 2.85);
      d[i] = lp * decay * 0.58;
    }
    for (const [sec, gL, gR] of earlyTaps) {
      const idx = Math.floor(sec * sr);
      if (idx > 0 && idx < len) d[idx] += (ch === 0 ? gL : gR) * 0.42;
    }
  }
  return ir;
}

/**
 * Pure 3D camera-aware spatial attenuation, stereo pan, air-absorption lowpass & reverb send solver.
 */
export function computeSpatialMix(x, y, cam, { biomeSend = 0.48, maxFreq = 19000 } = {}) {
  const safeMaxFreq = Number.isFinite(maxFreq) ? Math.max(800, maxFreq) : 19000;
  let vol = 1, pan = 0, cutoff = safeMaxFreq, reverbSend = 0.35;
  if (cam && Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(cam.x) && Number.isFinite(cam.y)) {
    const dx = x - cam.x;
    const dy = y - cam.y;
    const camDist = Number.isFinite(cam.dist) ? cam.dist : 22;
    const altRatio = Math.max(0, Math.min(1, (camDist - 24) / 42));
    const camAlt = altRatio * 18;
    const dHoriz = Math.hypot(dx, dy);
    const d3d = Math.hypot(dHoriz, camAlt);
    const yaw = Number.isFinite(cam.yaw) ? cam.yaw : 0;
    const right = dx * Math.cos(yaw) - dy * Math.sin(yaw);
    vol = Math.max(0.11, 1 - d3d / 58) * (1 - altRatio * 0.22);
    const panSpan = 22 + altRatio * 18;
    pan = Math.max(-0.86, Math.min(0.86, right / panSpan));
    const horizMuffle = Math.max(0.18, 1 - dHoriz / 68);
    const altMuffle = 1 - altRatio * 0.62;
    cutoff = Math.min(safeMaxFreq, Math.round(500 + 18500 * horizMuffle * altMuffle));
    const distRatio = Math.min(1, d3d / 44);
    reverbSend = biomeSend * vol * (0.78 + distRatio * 0.52 + altRatio * 0.45);
  } else {
    reverbSend = biomeSend * 0.78;
  }
  return { vol, pan, cutoff, reverbSend };
}

/**
 * Create a single 3D spatialized audio output node feeding `sfxBus` + optional `verbIn` reverb send.
 * Exposes `node.disposeChain()` to disconnect all downstream filter/panner/reverb-send nodes on voice end.
 */
export function createSpatialOutputNode(ctx, sfxBus, verbIn, x, y, cam, { biomeSend = 0.48 } = {}) {
  const maxFreq = Math.min(19000, Math.floor((ctx?.sampleRate || 44100) * 0.45));
  const g = ctx.createGain();
  const mix = computeSpatialMix(x, y, cam, { biomeSend, maxFreq });
  g.gain.value = mix.vol;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = mix.cutoff;
  lp.Q.value = 0.45;
  g.connect(lp);
  let panner = null;
  if (ctx.createStereoPanner) {
    panner = ctx.createStereoPanner();
    panner.pan.value = mix.pan;
    lp.connect(panner).connect(sfxBus);
  } else {
    lp.connect(sfxBus);
  }
  let send = null;
  if (verbIn) {
    send = ctx.createGain();
    send.gain.value = mix.reverbSend;
    lp.connect(send).connect(verbIn);
  }
  g._refs = 0;
  g._disposed = false;
  g.disposeChain = () => {
    if (g._disposed) return;
    g._disposed = true;
    try { g.disconnect?.(); } catch { /* ignore */ }
    try { lp.disconnect?.(); } catch { /* ignore */ }
    try { panner?.disconnect?.(); } catch { /* ignore */ }
    try { send?.disconnect?.(); } catch { /* ignore */ }
  };
  g.retain = () => {
    if (!g._disposed) g._refs++;
  };
  g.release = () => {
    if (g._disposed) return;
    g._refs = Math.max(0, g._refs - 1);
    if (g._refs === 0) g.disposeChain();
  };
  return g;
}

/**
 * Build a complete 4-bus commercial RTS WebAudio mastering graph:
 * SFX (soft-clip + lowpass) / Ambience / Music (lowpass + delay) / Voice + Convolution Reverb → Master Compressor.
 */
export function createAudioBusGraph(ctx, {
  tacticalSlow = false,
  slowSfxFreq = 2400,
  slowMusicFreq = 880,
  bpm = 98,
  irSeconds = 2.0,
} = {}) {
  const nyquistSafe = Math.min(22000, Math.floor((ctx?.sampleRate || 44100) * 0.499));
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -13;
  comp.knee.value = 18;
  comp.ratio.value = 4.5;
  comp.attack.value = 0.003;
  master.connect(comp).connect(ctx.destination);

  const sfxBus = ctx.createGain();
  let sfxOut = sfxBus;
  let warmth = null;
  if (ctx.createWaveShaper) {
    warmth = ctx.createWaveShaper();
    warmth.curve = makeSoftClipCurve(1.18);
    warmth.oversample = '2x';
    sfxOut.connect(warmth);
    sfxOut = warmth;
  }
  let sfxFilter = null;
  if (ctx.createBiquadFilter) {
    sfxFilter = ctx.createBiquadFilter();
    sfxFilter.type = 'lowpass';
    sfxFilter.frequency.value = Math.min(nyquistSafe, tacticalSlow ? slowSfxFreq : 22000);
    sfxFilter.Q.value = 0.65;
    sfxOut.connect(sfxFilter).connect(master);
  } else {
    sfxOut.connect(master);
  }

  const ambienceBus = ctx.createGain();
  ambienceBus.connect(master);

  const musicBus = ctx.createGain();
  let musicFilter = null;
  if (ctx.createBiquadFilter) {
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = Math.min(nyquistSafe, tacticalSlow ? slowMusicFreq : 22000);
    musicFilter.Q.value = 0.7;
    musicBus.connect(musicFilter).connect(master);
  } else {
    musicBus.connect(master);
  }

  const voiceBus = ctx.createGain();
  voiceBus.connect(master);

  const ir = makeAcousticIR(ctx, irSeconds);
  const verb = ctx.createConvolver();
  verb.buffer = ir;
  const verbIn = ctx.createGain();
  verbIn.gain.value = 0.40;
  const verbTone = ctx.createBiquadFilter();
  verbTone.type = 'lowpass';
  verbTone.frequency.value = Math.min(nyquistSafe, 3800);
  verbIn.connect(verb).connect(verbTone).connect(master);

  const noiseBuf = makeWhiteNoiseBuffer(ctx, 2.0);
  const pinkBuf = makePinkNoiseBuffer(ctx, 2.5);

  const safeBpm = Math.max(30, Number(bpm) || 98);
  const delaySec = 60 / safeBpm / 2;
  const delay = ctx.createDelay(Math.max(1, delaySec + 0.1));
  delay.delayTime.value = delaySec;
  const delayFb = ctx.createGain();
  delayFb.gain.value = 0.3;
  const delayTone = ctx.createBiquadFilter();
  delayTone.type = 'lowpass';
  delayTone.frequency.value = Math.min(nyquistSafe, 2200);
  delay.connect(delayFb).connect(delay);
  delay.connect(delayTone).connect(musicBus);

  const allNodes = [
    master, comp, sfxBus, warmth, sfxFilter,
    ambienceBus, musicBus, musicFilter, voiceBus,
    verb, verbIn, verbTone, delay, delayFb, delayTone,
  ];

  // Fixed 15-bin spatial audio pool (5 stereo pan bins × 3 distance/LPF tiers) — zero per-shot AudioNode allocations or leaks!
  const PAN_BINS = [-0.82, -0.42, 0, 0.42, 0.82];
  const DIST_TIERS = [
    { vol: 0.96, cutoff: Math.min(nyquistSafe, 17500), sendMul: 0.55 },
    { vol: 0.58, cutoff: Math.min(nyquistSafe, 6200), sendMul: 0.88 },
    { vol: 0.28, cutoff: Math.min(nyquistSafe, 2600), sendMul: 1.12 },
  ];
  const spatialPool = DIST_TIERS.map(tier => PAN_BINS.map(panVal => {
    const g = ctx.createGain();
    g.gain.value = tier.vol;
    let tail = g;
    if (ctx.createBiquadFilter) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = tier.cutoff;
      lp.Q.value = 0.45;
      tail.connect(lp);
      tail = lp;
      allNodes.push(lp);
    }
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = panVal;
      tail.connect(panner).connect(sfxBus);
      allNodes.push(panner);
    } else {
      tail.connect(sfxBus);
    }
    if (verbIn) {
      const send = ctx.createGain();
      send.gain.value = Math.min(0.65, 0.42 * tier.sendMul);
      tail.connect(send).connect(verbIn);
      allNodes.push(send);
      g._reverbSendNode = send;
    }
    g._panValue = panVal;
    g._reverbSendValue = Math.min(0.65, 0.42 * tier.sendMul);
    g.disposeChain = () => {};
    g.retain = () => {};
    g.release = () => {};
    allNodes.push(g);
    return g;
  }));

  return {
    master, comp, sfxBus, warmth, sfxFilter,
    ambienceBus, musicBus, musicFilter, voiceBus,
    verb, verbIn, verbTone, noiseBuf, pinkBuf,
    delay, delayFb, delayTone,
    spatialPoolSize: PAN_BINS.length * DIST_TIERS.length,
    createSpatialOutput(x, y, cam, { biomeSend = 0.48 } = {}) {
      const mix = computeSpatialMix(x, y, cam, { biomeSend, maxFreq: nyquistSafe });
      const tierIdx = mix.vol >= 0.72 ? 0 : mix.vol >= 0.40 ? 1 : 2;
      const panIdx = Math.max(0, Math.min(4, Math.round((mix.pan + 0.85) / 1.7 * 4)));
      const bin = spatialPool[tierIdx][panIdx];
      if (bin._reverbSendNode) {
        bin._reverbSendNode.gain.value = mix.reverbSend;
        bin._reverbSendValue = mix.reverbSend;
      }
      return bin;
    },
    dispose() {
      try { delayFb.gain.value = 0; } catch { /* ignore */ }
      for (const n of allNodes) {
        try { n?.disconnect?.(); } catch { /* ignore */ }
      }
      try { verb.buffer = null; } catch { /* ignore */ }
    },
  };
}
