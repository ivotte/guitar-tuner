import { detectPitch } from './pitch.js';

/**
 * Turns per-frame pitch detections into a stable reading.
 *
 * Hysteresis: a new note needs a clear, reasonably loud signal. Once a note
 * is locked, the tracker keeps following it at much lower levels as the
 * string rings out, as long as the pitch stays near the locked note.
 */
export const DEFAULTS = {
  start: { rmsThreshold: 0.001, clarityThreshold: 0.8 },
  confirmCents: 30,         // a new note must be seen twice in a row within this range
  sustain: { rmsThreshold: 0.0008, clarityThreshold: 0.8 },
  sustainRangeCents: 100,   // locked note may drift this far before it counts as a new note
  jumpCents: 50,            // larger jumps reset the median history
  medianFrames: 3,
  holdMs: 1500,             // keep the last reading this long after the signal is lost
  shortWindow: 2048,        // fast window for mid/high strings
  lowFreq: 130,             // below this, analyse the full (longer) buffer for stability
  harmonicCents: 30,        // tolerance for treating a reading as a harmonic of the locked note
  onsetRatio: 1.8,          // level jump that marks a new pluck
};

const centsBetween = (a, b) => 1200 * Math.log2(a / b);

function rmsOf(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
}

export class PitchTracker {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.prevRms = 0;
    this.reset();
  }

  reset() {
    this.history = [];
    this.locked = null; // frequency of the locked note
    this.lastHit = -Infinity;
    this.pending = null; // candidate for a new note, awaiting confirmation
  }

  /**
   * Detect with the short window for responsiveness; low notes (and anything the
   * short window misses) use the whole buffer, which holds more periods of low E.
   */
  detect(buf, sampleRate, rules) {
    const n = Math.min(buf.length, this.o.shortWindow);
    const short = buf.length > n ? buf.subarray(buf.length - n) : buf;
    // Not locked yet: use the long window so a quiet low E gets enough periods.
    const useLong = this.locked === null || this.locked < this.o.lowFreq;
    if (!useLong) {
      const r = detectPitch(short, sampleRate, rules);
      if (r && r.freq >= this.o.lowFreq) return r;
      if (short === buf) return r;
    }
    return detectPitch(buf, sampleRate, rules);
  }

  /** Map a reading that is a 2nd to 4th harmonic of the locked note back onto it. */
  foldHarmonic(r) {
    for (let k = 2; k <= 4; k++) {
      if (Math.abs(centsBetween(r.freq / k, this.locked)) <= this.o.harmonicCents) {
        return { ...r, freq: r.freq / k };
      }
    }
    return r;
  }

  /**
   * @returns {{state: 'tone', freq: number, isNew: boolean} | {state: 'hold'} | {state: 'idle'}}
   */
  process(buf, sampleRate, now) {
    const n = Math.min(buf.length, this.o.shortWindow);
    const level = rmsOf(buf.subarray(buf.length - n));
    const onset = level > this.o.onsetRatio * this.prevRms && level >= this.o.start.rmsThreshold;
    this.prevRms = level;

    let r = null;
    if (this.locked !== null) {
      r = this.detect(buf, sampleRate, this.o.sustain);
      // A ringing low string often flips briefly to its 2nd/3rd harmonic; without a
      // new pluck, treat that as the same note instead of jumping to another string.
      if (r && !onset) r = this.foldHarmonic(r);
      if (r && Math.abs(centsBetween(r.freq, this.locked)) > this.o.sustainRangeCents) {
        // Different note: only accept it under the stricter start rules.
        r = this.detect(buf, sampleRate, this.o.start);
      }
    } else {
      r = this.detect(buf, sampleRate, this.o.start);
      // Confirm a new note on two consecutive frames: allows lower thresholds
      // (quiet low strings) without letting random noise through.
      if (r) {
        const confirmed = this.pending !== null
          && Math.abs(centsBetween(r.freq, this.pending)) <= this.o.confirmCents;
        this.pending = r.freq;
        if (!confirmed) r = null;
      } else {
        this.pending = null;
      }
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
    if (this.pending !== null) return { state: 'idle' };
    this.reset();
    return { state: 'idle' };
  }
}
