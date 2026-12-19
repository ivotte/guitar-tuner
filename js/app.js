import { detectPitch } from './pitch.js';
import { STANDARD_TUNING, midiToFreq, nearestString } from './tuning.js';
import { initSwipeRefresh, updateAndReload, getAppVersion } from './refresh.js';

const SOURCE_URL = 'https://github.com/ivotte/guitar-tuner';

const IN_TUNE_CENTS = 3;
const CLOSE_CENTS = 10;
const MAX_DISPLAY_CENTS = 50;
const NEEDLE_MAX_DEG = 70;
const HOLD_MS = 1200;
const FFT_SIZE = 2048; // ~43 ms analysis window: short enough to react fast, long enough for low E
const MEDIAN_FRAMES = 3;
const A4_MIN = 430;
const A4_MAX = 450;

const $ = (id) => document.getElementById(id);
const els = {
  gauge: $('gauge'), needle: $('needle'), ticks: $('ticks'),
  note: $('note'), cents: $('cents'), freq: $('freq'), hint: $('hint'),
  auto: $('auto'), strings: $('strings'), start: $('start'), play: $('play'),
  a4: $('a4'), a4Down: $('a4-down'), a4Up: $('a4-up'), source: $('source-link'),
};

const state = {
  a4: clampA4(Number(localStorage.getItem('a4')) || 440),
  auto: true,
  selected: null, // string id when in manual mode
  running: false,
  ctx: null,
  analyser: null,
  stream: null,
  buffer: null,
  raf: 0,
  history: [],
  lastHit: 0,
  smoothCents: 0,
  wakeLock: null,
};

function clampA4(v) {
  return Math.min(A4_MAX, Math.max(A4_MIN, Math.round(v)));
}

// ---------- UI setup ----------

function buildTicks() {
  const ns = 'http://www.w3.org/2000/svg';
  for (let c = -50; c <= 50; c += 10) {
    const a = ((c / MAX_DISPLAY_CENTS) * NEEDLE_MAX_DEG - 90) * (Math.PI / 180);
    const r1 = c === 0 ? 62 : 68;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', String(100 + r1 * Math.cos(a)));
    line.setAttribute('y1', String(100 + r1 * Math.sin(a)));
    line.setAttribute('x2', String(100 + 76 * Math.cos(a)));
    line.setAttribute('y2', String(100 + 76 * Math.sin(a)));
    if (c === 0) line.classList.add('center');
    els.ticks.appendChild(line);
  }
}

function buildStringButtons() {
  for (const s of STANDARD_TUNING) {
    const b = document.createElement('button');
    b.className = 'string';
    b.dataset.id = s.id;
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `${s.string}. Saite, ${s.name}`);
    b.innerHTML = `${s.name}<small>${s.string}</small>`;
    b.addEventListener('click', () => selectString(s.id));
    els.strings.appendChild(b);
  }
}

function selectString(id) {
  state.auto = false;
  state.selected = id;
  updateModeButtons();
}

function setAuto() {
  state.auto = true;
  state.selected = null;
  updateModeButtons();
}

function updateModeButtons() {
  els.auto.classList.toggle('active', state.auto);
  els.auto.setAttribute('aria-pressed', String(state.auto));
  for (const b of els.strings.children) {
    const on = b.dataset.id === state.selected;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  els.play.disabled = state.auto;
}

function renderA4() {
  els.a4.textContent = String(state.a4);
  localStorage.setItem('a4', String(state.a4));
}

// ---------- Audio ----------

async function ensureContext() {
  if (!state.ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    state.ctx = new Ctx();
  }
  if (state.ctx.state === 'suspended') await state.ctx.resume();
  return state.ctx;
}

async function start() {
  if (!navigator.mediaDevices?.getUserMedia) {
    els.hint.textContent = 'Dieser Browser unterstützt keinen Mikrofonzugriff.';
    return;
  }
  try {
    const ctx = await ensureContext();
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const source = ctx.createMediaStreamSource(state.stream);
    state.analyser = ctx.createAnalyser();
    state.analyser.fftSize = FFT_SIZE;
    source.connect(state.analyser);
    state.buffer = new Float32Array(state.analyser.fftSize);
    state.running = true;
    state.history = [];
    els.start.textContent = 'Stopp';
    els.start.classList.add('running');
    els.hint.textContent = 'Schlage eine Saite an.';
    requestWakeLock();
    loop();
  } catch (err) {
    console.error(err);
    els.hint.textContent = err.name === 'NotAllowedError'
      ? 'Mikrofonzugriff wurde verweigert. Bitte in den Browser-Einstellungen erlauben.'
      : 'Mikrofon konnte nicht gestartet werden.';
  }
}

function stop() {
  state.running = false;
  cancelAnimationFrame(state.raf);
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
  state.analyser = null;
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
  els.start.textContent = 'Start';
  els.start.classList.remove('running');
  els.hint.textContent = 'Pausiert.';
  showIdle();
}

async function requestWakeLock() {
  try {
    state.wakeLock = await navigator.wakeLock?.request('screen');
  } catch { /* not critical */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.running) requestWakeLock();
});

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
}

function loop() {
  if (!state.running) return;
  state.raf = requestAnimationFrame(loop);
  state.analyser.getFloatTimeDomainData(state.buffer);
  const result = detectPitch(state.buffer, state.ctx.sampleRate);
  const now = performance.now();

  if (result) {
    // Drop the history if the pitch jumped (new string plucked).
    const last = state.history[state.history.length - 1];
    const jumped = !last || Math.abs(1200 * Math.log2(result.freq / last)) > 50;
    if (jumped) state.history = [];
    state.history.push(result.freq);
    if (state.history.length > MEDIAN_FRAMES) state.history.shift();
    state.lastHit = now;
    showPitch(median(state.history), jumped);
  } else if (now - state.lastHit > HOLD_MS) {
    state.history = [];
    showIdle();
  }
}

// ---------- Rendering ----------

function showPitch(freq, snap = false) {
  let target;
  let cents;
  if (state.auto) {
    const ns = nearestString(freq, state.a4);
    target = ns.string;
    cents = ns.cents;
  } else {
    target = STANDARD_TUNING.find((s) => s.id === state.selected);
    cents = 1200 * Math.log2(freq / midiToFreq(target.midi, state.a4));
  }

  // Adaptive smoothing: calm when nearly steady, follows real changes immediately.
  const diff = cents - state.smoothCents;
  const alpha = snap ? 1 : Math.min(1, 0.4 + Math.abs(diff) / 8);
  state.smoothCents += alpha * diff;
  const shown = Math.max(-MAX_DISPLAY_CENTS, Math.min(MAX_DISPLAY_CENTS, state.smoothCents));
  els.needle.style.transform = `rotate(${(shown / MAX_DISPLAY_CENTS) * NEEDLE_MAX_DEG}deg)`;

  const abs = Math.abs(state.smoothCents);
  els.gauge.dataset.state = abs <= IN_TUNE_CENTS ? 'ok' : abs <= CLOSE_CENTS ? 'close' : 'off';
  els.note.innerHTML = `${target.name}<sub>${target.octave}</sub>`;
  const rounded = Math.round(state.smoothCents);
  els.cents.textContent = `${rounded > 0 ? '+' : ''}${rounded} Cent`;
  els.freq.textContent = `${freq.toFixed(1)} Hz · Ziel ${midiToFreq(target.midi, state.a4).toFixed(1)} Hz`;
  els.hint.textContent = abs <= IN_TUNE_CENTS ? 'Gestimmt ✓'
    : state.smoothCents < 0 ? 'Zu tief, Saite höher stimmen ↑' : 'Zu hoch, Saite tiefer stimmen ↓';

  for (const b of els.strings.children) b.classList.toggle('detected', b.dataset.id === target.id);
}

function showIdle() {
  els.gauge.dataset.state = 'idle';
  els.needle.style.transform = 'rotate(0deg)';
  state.smoothCents = 0;
  els.note.textContent = '–';
  els.cents.innerHTML = '&nbsp;';
  els.freq.innerHTML = '&nbsp;';
  if (state.running) els.hint.textContent = 'Schlage eine Saite an.';
  for (const b of els.strings.children) b.classList.remove('detected');
}

// ---------- Reference tone ----------

async function playReference() {
  const s = STANDARD_TUNING.find((x) => x.id === state.selected);
  if (!s) return;
  const ctx = await ensureContext();
  const osc = ctx.createOscillator();
  // A few harmonics so low strings are audible on phone speakers.
  const real = new Float32Array([0, 1, 0.5, 0.35, 0.2, 0.1]);
  osc.setPeriodicWave(ctx.createPeriodicWave(real, new Float32Array(real.length)));
  osc.frequency.value = midiToFreq(s.midi, state.a4);
  const gain = ctx.createGain();
  const t = ctx.currentTime;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.3, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 2.5);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 2.6);
}

// ---------- Wiring ----------

buildTicks();
buildStringButtons();
updateModeButtons();
renderA4();
els.source.href = SOURCE_URL;

els.start.addEventListener('click', () => (state.running ? stop() : start()));
els.auto.addEventListener('click', setAuto);
els.play.addEventListener('click', playReference);
els.a4Down.addEventListener('click', () => { state.a4 = clampA4(state.a4 - 1); renderA4(); });
els.a4Up.addEventListener('click', () => { state.a4 = clampA4(state.a4 + 1); renderA4(); });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  });
  navigator.serviceWorker.ready.then(() => getAppVersion()).then((v) => {
    if (v) $('version').textContent = `Version ${v}`;
  });
}

initSwipeRefresh({
  indicator: $('refresh'),
  onRefresh: () => { if (state.running) stop(); updateAndReload(); },
});
