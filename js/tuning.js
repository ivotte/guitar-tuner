/** Standard guitar tuning helpers. Pure functions, testable in Node. */

export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'H'];

/** Standard tuning, low to high. German note naming (B = H). */
export const STANDARD_TUNING = [
  { id: 'E2', name: 'E', octave: 2, midi: 40, string: 6 },
  { id: 'A2', name: 'A', octave: 2, midi: 45, string: 5 },
  { id: 'D3', name: 'D', octave: 3, midi: 50, string: 4 },
  { id: 'G3', name: 'G', octave: 3, midi: 55, string: 3 },
  { id: 'H3', name: 'H', octave: 3, midi: 59, string: 2 },
  { id: 'E4', name: 'e', octave: 4, midi: 64, string: 1 },
];

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq, a4 = 440) {
  return 69 + 12 * Math.log2(freq / a4);
}

export function centsBetween(freq, refFreq) {
  return 1200 * Math.log2(freq / refFreq);
}

/** Nearest chromatic note for a frequency. */
export function nearestNote(freq, a4 = 440) {
  const midi = Math.round(freqToMidi(freq, a4));
  return {
    midi,
    name: NOTE_NAMES[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
    cents: centsBetween(freq, midiToFreq(midi, a4)),
  };
}

/** String of the standard tuning that is closest (in cents) to freq. */
export function nearestString(freq, a4 = 440) {
  let best = null;
  let bestAbs = Infinity;
  for (const s of STANDARD_TUNING) {
    const cents = centsBetween(freq, midiToFreq(s.midi, a4));
    if (Math.abs(cents) < bestAbs) {
      bestAbs = Math.abs(cents);
      best = { string: s, cents };
    }
  }
  return best;
}
