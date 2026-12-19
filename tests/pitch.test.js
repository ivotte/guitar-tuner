import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch } from '../js/pitch.js';
import { STANDARD_TUNING, midiToFreq, nearestString, nearestNote } from '../js/tuning.js';

const SR = 48000;
const N = 2048; // matches FFT_SIZE in js/app.js

/** Plucked-string-like signal: fundamental plus decaying harmonics and a little noise. */
function guitarLike(freq, { harmonics = [1, 0.6, 0.4, 0.25, 0.15], noise = 0.01, seed = 1 } = {}) {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const buf = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let v = 0;
    harmonics.forEach((a, k) => { v += a * Math.sin(2 * Math.PI * freq * (k + 1) * i / SR + k); });
    buf[i] = 0.3 * v + noise * rand();
  }
  return buf;
}

const cents = (f, ref) => 1200 * Math.log2(f / ref);

for (const s of STANDARD_TUNING) {
  const f = midiToFreq(s.midi);
  test(`erkennt ${s.id} (${f.toFixed(2)} Hz) auf ±1 Cent`, () => {
    const r = detectPitch(guitarLike(f), SR);
    assert.ok(r, 'keine Tonhöhe erkannt');
    assert.ok(Math.abs(cents(r.freq, f)) < 1, `Abweichung ${cents(r.freq, f).toFixed(2)} Cent`);
  });
}

test('starker 2. Oberton führt nicht zum Oktavfehler (tiefe E-Saite)', () => {
  const f = midiToFreq(40);
  const r = detectPitch(guitarLike(f, { harmonics: [0.4, 1, 0.5, 0.3] }), SR);
  assert.ok(r);
  assert.ok(Math.abs(cents(r.freq, f)) < 2, `erkannt: ${r.freq}`);
});

test('verstimmte Saite wird mit korrekter Abweichung erkannt', () => {
  const f = midiToFreq(45) * Math.pow(2, 15 / 1200); // A +15 Cent
  const r = detectPitch(guitarLike(f), SR);
  const ns = nearestString(r.freq);
  assert.equal(ns.string.id, 'A2');
  assert.ok(Math.abs(ns.cents - 15) < 1);
});

test('Stille liefert null', () => {
  assert.equal(detectPitch(new Float32Array(N), SR), null);
});

test('Rauschen liefert null', () => {
  let s = 7;
  const buf = new Float32Array(N).map(() => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5);
  assert.equal(detectPitch(buf, SR), null);
});

test('nearestNote nutzt deutsche Notennamen', () => {
  assert.equal(nearestNote(midiToFreq(59)).name, 'H');
  assert.equal(nearestNote(440).name, 'A');
  assert.equal(nearestNote(440).octave, 4);
});

test('Kammerton-Einstellung wird berücksichtigt', () => {
  const ns = nearestString(midiToFreq(45, 442), 442);
  assert.equal(ns.string.id, 'A2');
  assert.ok(Math.abs(ns.cents) < 0.01);
});

test('tiefe E-Saite auch bei 44,1 kHz Abtastrate', () => {
  const f = midiToFreq(40);
  const sr = 44100;
  const buf = new Float32Array(N).map((_, i) => 0.3 * (Math.sin(2 * Math.PI * f * i / sr) + 0.6 * Math.sin(4 * Math.PI * f * i / sr)));
  const r = detectPitch(buf, sr);
  assert.ok(r);
  assert.ok(Math.abs(cents(r.freq, f)) < 1, `erkannt: ${r.freq}`);
});
