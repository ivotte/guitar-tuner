import { detectPitch } from './pitch.js';

/**
 * Turns per-frame pitch detections into a stable reading.
 *
 * Hysteresis: a new note needs a clear, reasonably loud signal. Once a note
 * is locked, the tracker keeps following it at much lower levels as the
 * string rings out, as long as the pitch stays near the locked note.
 */
export const DEFAULTS = {
  start: { rmsThreshold: 0.003, clarityThreshold: 0.85 },
  sustain: { rmsThreshold: 0.0008, clarityThreshold: 0.8 },
  sustainRangeCents: 100,   // locked note may drift this far before it counts as a new note
  jumpCents: 50,            // larger jumps reset the median history
  medianFrames: 3,
  holdMs: 1500,             // keep the last reading this long after the signal is lost
};

const centsBetween = (a, b) => 1200 * Math.log2(a / b);

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
}

export class PitchTracker {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.history = [];
    this.locked = null; // frequency of the locked note
    this.lastHit = -Infinity;
  }

  /**
   * @returns {{state: 'tone', freq: number, isNew: boolean} | {state: 'hold'} | {state: 'idle'}}
   */
  process(buf, sampleRate, now) {
    let r = null;
    if (this.locked !== null) {
      r = detectPitch(buf, sampleRate, this.o.sustain);
      if (r && Math.abs(centsBetween(r.freq, this.locked)) > this.o.sustainRangeCents) {
        // Different note: only accept it under the stricter start rules.
        r = detectPitch(buf, sampleRate, this.o.start);
      }
    } else {
      r = detectPitch(buf, sampleRate, this.o.start);
    }

    if (r) {
      const last = this.history[this.history.length - 1];
      const isNew = !last || Math.abs(centsBetween(r.freq, last)) > this.o.jumpCents;
      if (isNew) this.history = [];
      this.history.push(r.freq);
      if (this.history.length > this.o.medianFrames) this.history.shift();
      this.lastHit = now;
      this.locked = median(this.history);
      return { state: 'tone', freq: this.locked, isNew };
    }
    if (now - this.lastHit <= this.o.holdMs) return { state: 'hold' };
    this.reset();
    return { state: 'idle' };
  }
}
