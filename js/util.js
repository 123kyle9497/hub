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

// Money: $1,234 or $62.50; negatives as −$40.
export const money = n => { const v = Math.round((+n || 0) * 100) / 100; return (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
export const num2 = v => Math.round((parseFloat(String(v ?? '').replace(/[$,\s]/g, '')) || 0) * 100) / 100;

// A small form that slides up from the bottom. onSubmit(form) returns false to keep it open.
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
  setTimeout(() => { const x = f.querySelector('input:not([type=radio]):not([type=checkbox]),select,textarea'); x?.focus(); x?.select?.(); }, 50);
  return f;
}

// Course colors were first picked for a dark screen; show each as its paper-friendly ink.
const INKS = { '#5ccbb9': '#2F6B5E', '#f2b866': '#B07D22', '#8fb3ff': '#45607C', '#ff9c86': '#B8573A', '#c39bff': '#7D5A86', '#93d98f': '#5E7F4F', '#ff8fc4': '#A84865', '#e6d77a': '#8A6A3F' };
export const ink = c => INKS[String(c || '').toLowerCase()] || c || 'var(--acc)';
