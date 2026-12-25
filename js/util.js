export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CATS = ['Lift', 'Run', 'Bike', 'Circuit', 'Rehab'];
export const catColor = c => `var(--${String(c || 'lift').toLowerCase()})`;
export const catDot = c => `<i class="cdot" style="--c:${catColor(c)}"></i>`;
export const catBadge = c => `<span class="badge" style="--c:${catColor(c)}">${catDot(c)}${esc(c)}</span>`;

// Only allow http(s) links; add https:// when the scheme is missing.
export const safeUrl = u => {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^[a-z]+:/i.test(u)) u = 'https://' + u;
  return /^https?:\/\//i.test(u) ? u : '';
};

// Back to the top of the page. On a phone the content area scrolls, not the window (see app.css).
export function toTop() { scrollTo(0, 0); document.getElementById('app')?.scrollTo(0, 0); }

// A short message at the bottom. act = [label, fn] adds a button to it (Undo, Record $40, …).
let toastTimer;
export function toast(msg, act) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.addEventListener('click', () => { t.hidden = true; }); document.body.append(t); }
  t.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg })); t.hidden = false;
  if (act) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: act[0] }); b.addEventListener('click', e => { e.stopPropagation(); t.hidden = true; act[1](); }); t.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), act ? 7000 : 3200);
}

export function lightbox(src) {
  const d = document.createElement('div');
  d.className = 'lb'; d.innerHTML = `<img src="${esc(src)}" alt="">`;
  d.addEventListener('click', () => d.remove());
  document.body.append(d);
}

// Money: $1,234 or $62.50; negatives as −$40.
export const money = n => { const v = Math.round((+n || 0) * 100) / 100; return (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
export const num2 = v => Math.round((parseFloat(String(v ?? '').replace(/[$,\s]/g, '')) || 0) * 100) / 100;

// Leaving a text box by pressing a button fires the box's change in the middle of the press. Redrawing right
// then would throw the button away and lose the click, so afterPress(f) runs f once the press is over.
let pressing = null, presses = 0; const waiting = new Set(), spot = e => e.clientX + ' ' + e.clientY;   // pressing: where
const flush = () => { pressing = null; const l = [...waiting]; waiting.clear(); l.forEach(f => f()); };
const over = ms => { const n = presses; setTimeout(() => { if (n == presses) flush(); }, ms); };   // unless the next press has begun by then
addEventListener('pointerdown', e => { presses++; pressing = spot(e); }, true);
addEventListener('mousedown', e => { pressing ||= spot(e); }, true);
for (const t of ['pointerup', 'mouseup', 'pointercancel', 'dragend']) addEventListener(t, () => over(0), true);
// A menu of the browser's own can take the release: then the next move has no button down. (Chrome makes up moves too, but on the spot.)
addEventListener('pointermove', e => { if (!pressing) return; if (e.buttons) pressing = spot(e); else if (spot(e) != pressing) over(0); }, true);
addEventListener('click', () => { pressing = null; }, true);
export const afterPress = f => { if (!pressing) return f(); waiting.add(f); over(5000); };

// Date and time boxes fire a change for every digit typed and every turn of an iPhone's time wheel, and replacing one
// that's in use shuts the wheel. settle(box, f) runs f once the box has been still for a moment, or is left. inUse(host)
// says whether one of them is being used in there, so a redraw can leave that part of the page alone until it's done.
export const isWhen = x => !!x?.matches?.('input[type=date],input[type=time]');
export const inUse = host => isWhen(document.activeElement) && !!host?.contains(document.activeElement);
const still = new Map();
export function settle(x, f) {
  still.get(x)?.off();
  const off = () => { clearTimeout(t); x.removeEventListener('blur', left); still.delete(x); }, go = () => { off(); f(); }, left = () => setTimeout(() => still.get(x)?.go == go && go()), t = setTimeout(go, x.type == 'date' ? 1100 : 700);
  x.addEventListener('blur', left); still.set(x, { off, go });
}
export const settleNow = () => [...still.values()].forEach(s => s.go());
// Safari says "input" for what's typed into a date or time box but keeps "change" until the box is left, and sometimes leaves
// it out altogether. So "change" is said here when the browser hasn't, and only once for the same value.
const said = new WeakMap();
addEventListener('input', e => { const x = e.target; if (!isWhen(x)) return; said.delete(x); setTimeout(() => { if (said.get(x) !== x.value) x.dispatchEvent(new Event('change', { bubbles: true })); }); }, true);
addEventListener('change', e => { const x = e.target; if (!isWhen(x)) return; if (e.isTrusted && said.get(x) === x.value) e.stopImmediatePropagation(); else said.set(x, x.value); }, true);

// A small form that slides up from the bottom. onSubmit(form) returns false to keep it open.
// On a phone the keyboard lies over the page. --kb is how much of the bottom it covers and --vt how far the page is pushed up,
// so that a form fills just what can still be seen, with its buttons on top of the keyboard and the box being typed in in view.
const vv = window.visualViewport, html = document.documentElement;
function keyboard() {
  const on = matchMedia('(max-width:859px)').matches && vv.scale < 1.02, h = on ? Math.round(Math.max(innerHeight, html.clientHeight) - vv.height - vv.offsetTop) : 0, up = h > 40;
  html.style.setProperty('--kb', (up ? h : 0) + 'px'); html.style.setProperty('--vt', (up ? Math.round(vv.offsetTop) : 0) + 'px'); html.classList.toggle('kbd', up);
  const x = document.activeElement, s = up && x?.closest?.('.sheet,.insp,.tray'); if (!s) return;
  const r = x.getBoundingClientRect(), b = s.querySelector('.actions')?.getBoundingClientRect(); if (r.bottom > (b ? b.top : vv.offsetTop + vv.height) - 6 || r.top < vv.offsetTop + 50) x.scrollIntoView({ block: 'center' });
}
vv?.addEventListener('resize', keyboard); vv?.addEventListener('scroll', keyboard);

export function sheet(title, body, onSubmit, ok = 'Save') {
  const d = document.createElement('div');
  d.className = 'sheetbg';
  d.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${body}<div class="actions"><button class="p" type="submit">${esc(ok)}</button><button type="button" data-x>Cancel</button></div></form>`;
  const f = d.querySelector('form'), close = () => { d.remove(); removeEventListener('keydown', esc_); };
  const esc_ = e => { if (e.key == 'Escape') close(); };
  addEventListener('keydown', esc_);
  d.addEventListener('click', e => { if (e.target == d || e.target.closest('[data-x]')) close(); });
  f.addEventListener('submit', e => { e.preventDefault(); if (onSubmit(f) !== false) close(); });
  document.body.append(d);
  // on a phone, only an empty text box is worth opening the keyboard for
  setTimeout(() => {
    const x = f.querySelector('[data-first]') || f.querySelector('input:not([type=radio]):not([type=checkbox]),select,textarea'); if (!x || f.contains(document.activeElement)) return;
    if (matchMedia('(pointer:coarse)').matches && !x.matches('[data-first]') && !(x.matches('input:not([type]),input[type=text],textarea') && !x.value)) return;
    x.focus(); x.select?.();
  }, 50);
  return f;
}

// The colors to pick from for courses and journals, solid enough for white text.
export const COLORS = ['#0E8074', '#C4501B', '#2563C9', '#A16207', '#7C4DCE', '#4D7C0F', '#C0306F', '#7A5C43'];
// Colors saved under the two earlier looks (dark screen, then paper) keep their place in the list.
const WAS = [['#5ccbb9', '#2f6b5e'], ['#ff9c86', '#b8573a'], ['#8fb3ff', '#45607c'], ['#f2b866', '#b07d22'], ['#c39bff', '#7d5a86', '#7a5a80'], ['#93d98f', '#5e7f4f'], ['#ff8fc4', '#a84865'], ['#e6d77a', '#8a6a3f']];
const INKS = Object.fromEntries(WAS.flatMap((l, i) => l.map(c => [c, COLORS[i]])));
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const ink = c => INKS[String(c || '').toLowerCase()] || c || 'var(--acc)';
