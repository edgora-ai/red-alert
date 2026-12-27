// L1 Reusable RTS Engine Core — Deterministic Fixed-Timestep Accumulator
// Decouples frame delta-time from fixed simulation ticks; 100% pure (zero DOM/clock globals).

export function createFixedStepAccumulator({
  tickRate = 30,
  maxSubSteps = 12,
  maxFrameDt = 0.25,
} = {}) {
  const stepSec = 1 / Math.max(1, tickRate);
  let acc = 0;

  return {
    get stepSec() { return stepSec; },
    get accumulator() { return acc; },
    reset() { acc = 0; },

    /**
     * Advance fixed-step accumulator by `rawDt` seconds.
     * `onTick()` may return `false` to halt stepping early (e.g. lockstep waiting or replay ended).
     */
    advance(rawDt, {
      paused = false,
      speed = 1,
      subStepCap = maxSubSteps,
      onTick = null,
    } = {}) {
      const clampedDt = rawDt > maxFrameDt ? maxFrameDt : (rawDt > 0 ? rawDt : 0);
      if (paused || !(speed > 0) || !onTick) {
        return { clampedDt, ticksRun: 0, alpha: acc / stepSec, halted: false };
      }
      acc += clampedDt * speed;
      let ticksRun = 0;
      let halted = false;
      const cap = Math.max(1, subStepCap | 0);
      while (acc >= stepSec && ticksRun < cap) {
        const res = onTick();
        if (res === false) {
          halted = true;
          acc = 0;
          break;
        }
        acc -= stepSec;
        ticksRun++;
      }
      if (acc > stepSec * cap) acc = 0;
      return { clampedDt, ticksRun, alpha: acc / stepSec, halted };
    },
  };
}
