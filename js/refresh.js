/**
 * Swipe up to refresh the app: checks for a newly deployed version
 * (service worker update), activates it and reloads the page.
 */

const TRIGGER_PX = 110;     // upward distance needed to trigger
const EDGE_GUARD_PX = 48;   // ignore swipes that start at the bottom edge (OS home gesture)
const MAX_SIDEWAYS = 0.6;   // horizontal/vertical ratio above which it is not a swipe up

export function initSwipeRefresh({ indicator, onRefresh }) {
  let startX = 0;
  let startY = 0;
  let tracking = false;
  let armed = false;

  const atBottom = () =>
    window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;

  const reset = () => {
    tracking = false;
    armed = false;
    indicator.style.setProperty('--pull', '0');
    indicator.classList.remove('visible', 'armed');
  };

  window.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.clientY > window.innerHeight - EDGE_GUARD_PX) return;
    if (!atBottom()) return;
    startX = t.clientX;
    startY = t.clientY;
    tracking = true;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const t = e.touches[0];
    const dy = startY - t.clientY;
    const dx = Math.abs(t.clientX - startX);
    if (dy <= 0 || dx > dy * MAX_SIDEWAYS + 20) {
      indicator.classList.remove('visible', 'armed');
      armed = false;
      return;
    }
    const pull = Math.min(1, dy / TRIGGER_PX);
    armed = pull >= 1;
    indicator.style.setProperty('--pull', String(pull));
    indicator.classList.add('visible');
    indicator.classList.toggle('armed', armed);
    indicator.querySelector('.label').textContent = armed ? 'Loslassen zum Aktualisieren' : 'Nach oben wischen zum Aktualisieren';
  }, { passive: true });

  window.addEventListener('touchend', () => {
    if (armed) {
      indicator.classList.add('busy');
      indicator.querySelector('.label').textContent = 'Suche nach Updates …';
      onRefresh();
    } else {
      reset();
    }
    tracking = false;
  });
  window.addEventListener('touchcancel', reset);
}

/** Ask the service worker to fetch a new version, activate it and reload. */
export async function updateAndReload() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) {
    location.reload();
    return;
  }
  let reloaded = false;
  const reload = () => { if (!reloaded) { reloaded = true; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', reload);
  try {
    await reg.update();
  } catch { /* offline: just reload from cache */ }
  const next = reg.installing || reg.waiting;
  if (!next) { reload(); return; }
  if (next.state === 'installed') next.postMessage('SKIP_WAITING');
  next.addEventListener('statechange', () => {
    if (next.state === 'installed') next.postMessage('SKIP_WAITING');
    if (next.state === 'redundant') reload();
  });
  setTimeout(reload, 8000); // safety net
}

/** Read the running app version from the active service worker. */
export function getAppVersion() {
  return new Promise((resolve) => {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) { resolve(null); return; }
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data);
    sw.postMessage('VERSION', [ch.port2]);
    setTimeout(() => resolve(null), 1000);
  });
}
