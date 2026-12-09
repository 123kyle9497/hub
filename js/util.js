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

let toastTimer;
export function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

export function lightbox(src) {
  const d = document.createElement('div');
  d.className = 'lb'; d.innerHTML = `<img src="${esc(src)}" alt="">`;
  d.addEventListener('click', () => d.remove());
  document.body.append(d);
}
