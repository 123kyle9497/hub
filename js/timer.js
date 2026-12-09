// Workout timer: total time since you started, plus a rest timer you restart after each set.
// Kept as start times on the device, so it keeps counting while the phone is locked or the app is closed.
import { cache } from './db.js';
import * as W from './workouts.js';
import * as Dt from './dates.js';

let t = cache.get('timer', null);          // { start, rest } in ms since epoch
let iv = null, lock = null;
const now = () => Date.now();
const save = () => cache.set('timer', t);

export function fmt(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
export const running = () => !!t;

export function html() {
  if (!t) {
    const last = cache.get('timer-last', null);
    return `<div class="timer idle"><button class="p" data-tstart>▶ Start workout timer</button>${last ? `<small class="mut">Last workout ${fmt(last)}</small>` : ''}</div>`;
  }
  return `<div class="timer on"><div class="tv"><small>Workout</small><b data-ttot>${fmt(now() - t.start)}</b></div>
<div class="tv trs"><small>Rest</small><b data-trest>${t.rest ? fmt(now() - t.rest) : '–'}</b></div>
<button class="p trest" data-trestbtn>Rest</button><button class="tend" data-tend>End</button></div>`;
}

function tick() {
  if (!t) return stop();
  document.querySelectorAll('[data-ttot]').forEach(e => (e.textContent = fmt(now() - t.start)));
  const r = t.rest ? now() - t.rest : 0;
  document.querySelectorAll('[data-trest]').forEach(e => {
    e.textContent = t.rest ? fmt(r) : '–';
    e.classList.toggle('r60', r >= 60000 && r < 90000);
    e.classList.toggle('r90', r >= 90000);
  });
}
// keep the screen on while the timer runs (where the phone allows it)
async function wake() {
  try { if (t && !lock && 'wakeLock' in navigator && document.visibilityState == 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => (lock = null)); } } catch { }
}
function run() { if (!iv) iv = setInterval(tick, 250); wake(); tick(); }
function stop() { clearInterval(iv); iv = null; lock?.release().catch(() => { }); lock = null; }
document.addEventListener('visibilitychange', () => { if (t && document.visibilityState == 'visible') { wake(); tick(); } });
if (t) run();

// returns true when the click was a timer button
export function handle(b, redraw) {
  const D = b.dataset;
  if ('tstart' in D) { t = { start: now(), rest: null }; save(); run(); redraw(); }
  else if ('trestbtn' in D) { if (!t) return true; t.rest = now(); save(); tick(); b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
  else if ('tend' in D) {
    if (!t) return true;
    const total = now() - t.start;
    if (!confirm(`End the workout timer at ${fmt(total)}?`)) return true;
    cache.set('timer-last', total);
    cache.set('timer-pending', { date: Dt.iso(new Date(t.start)), sec: Math.round(total / 1000) });
    t = null; save(); stop(); attach(); redraw();
  }
  else return false;
  return true;
}

// Save an ended timer's time on that day's workout: the finished one, else one with logged sets, else the first.
// If the day has no workout yet, it waits and is saved once one is added.
export function attach() {
  const p = cache.get('timer-pending', null); if (!p) return false;
  const ws = W.onDate(p.date); if (!ws.length) return false;
  const logged = w => w.items.some(it => [...(it.actual?.sets || []), ...(it.actual?.segs || [])].some(a => a.done));
  const w = ws.find(x => x.completed) || ws.find(logged) || ws[0];
  W.saveSoon({ ...w, duration_sec: (+w.duration_sec || 0) + p.sec });
  cache.set('timer-pending', null);
  return true;
}
export const pending = () => cache.get('timer-pending', null);
