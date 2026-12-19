/**
 * Pitch detection using the McLeod Pitch Method (MPM).
 *
 * P. McLeod and G. Wyvill, "A Smarter Way to Find Pitch", ICMC 2005.
 *
 * Pure function, no browser APIs, so it can be unit-tested in Node.
 */

/**
 * @param {Float32Array} buf   mono audio samples in [-1, 1]
 * @param {number} sampleRate  samples per second
 * @param {object} [opts]
 * @returns {{freq: number, clarity: number} | null}
 */
export function detectPitch(buf, sampleRate, opts = {}) {
  const {
    minFreq = 60,
    maxFreq = 1000,
    rmsThreshold = 0.01,
    clarityThreshold = 0.8,
    peakRatio = 0.9,
  } = opts;

  const n = buf.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += buf[i] * buf[i];
  if (Math.sqrt(sumSq / n) < rmsThreshold) return null;

  const minLag = Math.max(1, Math.floor(sampleRate / maxFreq));
  const maxLag = Math.min(n >> 1, Math.ceil(sampleRate / minFreq));

  // Normalised square difference function (NSDF).
  const nsdf = new Float32Array(maxLag + 2);
  for (let tau = 0; tau <= maxLag + 1; tau++) {
    let acf = 0;
    let m = 0;
    for (let i = 0, len = n - tau; i < len; i++) {
      const a = buf[i];
      const b = buf[i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
  }

  // Collect the highest maximum between each pair of positive zero crossings.
  const peaks = [];
  let tau = 1;
  while (tau <= maxLag && nsdf[tau] > 0) tau++; // skip the initial lobe at lag 0
  while (tau <= maxLag) {
    while (tau <= maxLag && nsdf[tau] <= 0) tau++;
    let best = -1;
    while (tau <= maxLag && nsdf[tau] > 0) {
      if (tau >= minLag && (best < 0 || nsdf[tau] > nsdf[best])) best = tau;
      tau++;
    }
    if (best > 0) peaks.push(best);
  }
  if (peaks.length === 0) return null;

  let highest = 0;
  for (const p of peaks) highest = Math.max(highest, nsdf[p]);
  const threshold = peakRatio * highest;
  const chosen = peaks.find((p) => nsdf[p] >= threshold);

  // Parabolic interpolation around the chosen peak for sub-sample accuracy.
  const y0 = nsdf[chosen - 1];
  const y1 = nsdf[chosen];
  const y2 = nsdf[chosen + 1];
  const denom = y0 - 2 * y1 + y2;
  let shift = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
  if (!Number.isFinite(shift) || Math.abs(shift) > 1) shift = 0;
  const period = chosen + shift;
  const clarity = y1 - 0.25 * (y0 - y2) * shift;

  if (clarity < clarityThreshold) return null;
  const freq = sampleRate / period;
  if (freq < minFreq || freq > maxFreq) return null;
  return { freq, clarity };
}
