import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PitchTracker } from '../js/tracker.js';

const SR = 48000;
const N = 2048;
const FRAME_MS = (N / SR) * 1000;

function makeRand(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** Plucked string: harmonics decay exponentially (higher ones faster) over a noise floor. */
function pluckFrame(freq, t0, { amp = 0.05, tau = 1.5, noise = 0.0005, rand }) {
  const buf = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = t0 + i / SR;
    let v = 0;
    [1, 0.7, 0.5, 0.3, 0.2].forEach((a, k) => {
      v += a * Math.exp((-t * (k + 1)) / tau) * Math.sin(2 * Math.PI * freq * (k + 1) * t + k);
    });
    buf[i] = amp * v + noise * rand();
  }
  return buf;
}

function run(tracker, frames, startMs = 0) {
  return frames.map((buf, i) => tracker.process(buf, SR, startMs + i * FRAME_MS));
}

test('ausklingende tiefe E-Saite wird lange verfolgt', () => {
  const rand = makeRand(5);
  const tracker = new PitchTracker();
  const seconds = 6;
  const frames = Array.from({ length: Math.round((seconds * 1000) / FRAME_MS) }, (_, i) =>
    pluckFrame(82.41, (i * N) / SR, { rand }));
  const res = run(tracker, frames);
  const lastTone = res.findLastIndex((r) => r.state === 'tone');
  const followedSec = (lastTone * FRAME_MS) / 1000;
  assert.ok(followedSec > 5, `nur ${followedSec.toFixed(1)} s verfolgt`);
  for (const r of res.filter((x) => x.state === 'tone')) {
    assert.ok(Math.abs(1200 * Math.log2(r.freq / 82.41)) < 15, `Ausreißer ${r.freq}`);
  }
});

test('leises Rauschen allein löst keinen Ton aus', () => {
  const rand = makeRand(9);
  const tracker = new PitchTracker();
  const frames = Array.from({ length: 100 }, () => new Float32Array(N).map(() => 0.01 * rand()));
  assert.ok(run(tracker, frames).every((r) => r.state !== 'tone'));
});

test('Wechsel auf eine andere Saite wird erkannt', () => {
  const rand = makeRand(3);
  const tracker = new PitchTracker();
  const a = Array.from({ length: 20 }, (_, i) => pluckFrame(110, (i * N) / SR, { rand }));
  const d = Array.from({ length: 20 }, (_, i) => pluckFrame(146.83, (i * N) / SR, { rand }));
  run(tracker, a);
  const res = run(tracker, d, 20 * FRAME_MS);
  const last = res[res.length - 1];
  assert.equal(last.state, 'tone');
  assert.ok(Math.abs(1200 * Math.log2(last.freq / 146.83)) < 2);
  assert.ok(res.some((r) => r.isNew));
});

test('nach Ende des Tons erst Halten, dann Leerlauf', () => {
  const rand = makeRand(4);
  const tracker = new PitchTracker({ holdMs: 500 });
  run(tracker, Array.from({ length: 10 }, (_, i) => pluckFrame(196, (i * N) / SR, { rand })));
  const silence = new Float32Array(N);
  const t = 10 * FRAME_MS;
  assert.equal(tracker.process(silence, SR, t).state, 'hold');
  assert.equal(tracker.process(silence, SR, t + 600).state, 'idle');
});
