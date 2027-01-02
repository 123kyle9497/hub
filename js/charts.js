// History › Charts: one small chart per exercise, joining what you did to what's planned next.
// Lifts are lines (weight, or reps when the weight doesn't change); runs and rides are bars.
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as Dt from './dates.js';
import { cache } from './db.js';
import { sessions, num, max, sum, isFtpTest, ftpOf } from './progress.js';
import { esc, catColor } from './util.js';

const base = '#workout/history';
const DAY = 864e5, t = d => Dt.parse(d).getTime();
const short = d => Dt.fmt(d, { month: 'short', day: 'numeric' });
const RANGES = [['plan', 'Plan ahead'], ['past', 'Last 6 months'], ['all', 'All']];

// ---------- one number per session ----------
const secs = p => { const m = String(p || '').match(/(\d+):(\d\d)/); return m ? +m[1] * 60 + +m[2] : null; };
// "1hr 30min", "90min", "2hr", "30-45 min" (the top of a range), "1:30:00", "45:00" -> minutes
export function minutes(s) {
  s = String(s || '').toLowerCase().trim();
  const c = s.match(/^(\d+):(\d\d)(?::(\d\d))?$/);
  if (c) return c[3] ? +c[1] * 60 + +c[2] + +c[3] / 60 : +c[1] + +c[2] / 60;
  const h = s.match(/(\d+(?:\.\d+)?)\s*h/), m = s.match(/(\d+(?:\.\d+)?)\s*m/);
  return h || m ? (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0) : null;
}
const hm = v => { const m = Math.round(v); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ' ' + m % 60 + 'm' : ''}`; };
const mmss = v => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
// miles run at the fast pace of an interval or tempo run: every part within 30 s/mi of the fastest
const fast = segs => {
  const p = segs.filter(s => secs(s.pace) && num(s.dist)), best = Math.min(...p.map(s => secs(s.pace)));
  if (segs.length < 2 || !p.length) return null;
  const q = p.filter(s => secs(s.pace) <= best + 30), l = mmss(best), d = q.map(s => num(s.dist)), same = d.every(x => x == d[0]);
  return { v: sum(d), l, best, txt: `${same && d.length > 1 ? `${d.length} × ${d[0]}` : `${+sum(d).toFixed(2)}`} mi @ ${l}` };
};
// minutes of the parts marked "hard", for intervals planned by time and heart rate instead of pace
const hard = segs => {
  const m = segs.filter(s => /^hard$/i.test(String(s.pace || '').trim())).map(s => minutes(s.time)).filter(Boolean);
  if (!m.length) return null;
  const l = m.every(x => x == m[0]) ? `${m.length}×${+m[0].toFixed(1)}` : `${+sum(m).toFixed(1)}`;
  return { v: sum(m), l, txt: `${l} min hard` };
};
const loaded = s => num(s.weight) > 0;
const topW = l => { const v = max(l.filter(loaded).map(s => num(s.weight))); return v == null ? null : { v }; };
const topR = l => { const v = max(l.map(s => num(s.reps)).filter(r => r > 0)); return v == null ? null : { v }; };
const reps = v => `${v} rep${v == 1 ? '' : 's'}`;
export const KIND = {
  weight: { unit: 'lb', fmt: v => `${+v.toFixed(1)} lb`, f: topW },
  added: { unit: 'lb added', fmt: v => `+${+v.toFixed(1)} lb`, f: l => topW(l.filter(s => s.bw)) },
  reps: { unit: 'reps per set', fmt: reps, f: topR },
  hold: { unit: 'seconds', fmt: v => `${v} s`, f: l => { const v = max(l.map(s => num(s.hold)).filter(Boolean)); return v == null ? null : { v }; } },
  bwreps: { unit: 'reps per set', fmt: reps, f: l => topR(l.filter(s => s.bw && !loaded(s))) },
  miles: { unit: 'miles', bar: true, fmt: v => `${+v.toFixed(2)} mi`, f: l => { const v = sum(l.map(s => num(s.dist)).filter(d => d > 0)); return v ? { v } : null; } },
  fast: { unit: 'miles at pace', bar: true, fmt: v => `${+v.toFixed(2)} mi`, f: fast },
  hard: { unit: 'hard minutes', bar: true, fmt: v => `${+v.toFixed(1)} min`, f: hard },
  ftp: { unit: 'watts', fmt: v => `${v} W`, f: () => null },
  time: { unit: 'hours', bar: true, fmt: hm, f: l => { const v = sum(l.map(s => minutes(s.time)).filter(Boolean)); return v ? { v } : null; } },
};
const points = (l, k, td) => l.map(s => {
  const done = s.status == 'done', plan = s.status == 'planned';
  // a number left blank while logging counts as the planned one, as it does everywhere else
  const rows = done ? s.act.map((a, j) => { const p = s.plan[j] || {}; return { ...a, reps: a.reps ?? p.reps, weight: a.weight ?? p.weight, dist: a.dist ?? p.dist, time: a.time || p.time, pace: a.pace || p.pace, zone: a.zone || p.zone }; }).filter(a => a.done) : s.plan;
  const r = (done || plan) && KIND[k].f(rows);
  return r ? { d: s.date, t: t(s.date), v: r.v, l: r.l, best: r.best, done, txt: r.txt ? r.txt : s.cardio ? W.segsText(rows) : W.setsText(rows, s.w.is_circuit) } : null;
}).filter(Boolean);
const flat = p => p.every(x => x.v == p[0].v);

// Which charts an exercise gets
function chartsFor(ex, l, td) {
  const e = X.byId(ex), mk = (k, name = e.name) => ({ ex, e, k, name, pts: points(l, k, td) });
  if (e.category == 'Bike' && l.some(s => s.w.items.some(i => i.ex == ex && isFtpTest(i)))) {
    // FTP tests: what each one found, the ones to come as hollow dots at the last FTP
    const pts = [], last = () => pts.filter(p => p.done).at(-1);
    for (const s of l) { const it = s.w.items.find(i => i.ex == ex && isFtpTest(i)), v = it && ftpOf(it); if (v) pts.push({ d: s.date, t: t(s.date), v, done: true, txt: `${v} W FTP` }); else if (s.status == 'planned' && last()) pts.push({ d: s.date, t: t(s.date), v: last().v, done: false, txt: 'FTP test' }); }
    return [{ ex, e, k: 'ftp', name: 'FTP', pts }];
  }
  if (e.category == 'Bike') {
    const a = mk('time'), b = mk('miles'), m = a.pts.length >= b.pts.length ? a : b;
    const long = l.filter(s => /\blong\b/i.test(W.title(s.w)) || sum((s.done.length ? s.done : s.plan).map(r => minutes(r.time)).filter(Boolean)) >= LONG_RIDE);
    return [{ ...m, name: 'Long ride', pts: points(long, m.k, td) }, { ...m, name: `${e.name}, every one` }];
  }
  if (e.category == 'Run') {
    const h = mk('hard'), f = mk('fast'), m = mk('miles'); if (h.pts.length && h.pts.length >= f.pts.length) return [h];
    if (f.pts.length > m.pts.length / 2) return [f];
    const long = l.filter(s => /\blong\b/i.test(W.title(s.w)) || sum((s.done.length ? s.done : s.plan).map(r => num(r.dist)).filter(Boolean)) >= LONG);
    return [{ ...m, name: 'Long run', pts: points(long, 'miles', td) }, { ...m, name: `${e.name}, every one` }];
  }
  const a = mk('added', `${e.name}, weighted`), b = mk('bwreps', `${e.name}, bodyweight`);
  if (a.pts.length) return [a, b];
  const w = mk('weight'), ahead = w.pts.filter(p => !p.done), look = ahead.length > 1 ? ahead : w.pts;
  return [w.pts.length < 2 || flat(look) || l.filter(s => s.status == 'planned').length > ahead.length * 2 ? mk('reps') : w];
}

// The charts on the page, in this order. Every other exercise shows up only when searched for.
export const LONG = 8;   // a run this many miles or more is a long run, whatever the workout is called
export const LONG_RIDE = 75;   // minutes
const PINNED = ['pin squat', 'zercher squat', 'pin bench', 'pull ups, weighted', 'pull ups, bodyweight', 'barbell row', 'incline db press', 'incline barbell bench',
  'single leg extension', 'single leg curl', 'long run', 'tempo run', 'long ride', 'ftp'];
export const pinRank = name => PINNED.indexOf(name.toLowerCase());
const pin = c => pinRank(c.name);
const ALSO = { Run: 'running cardio', Bike: 'bike biking cycling cardio' };
const words = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const squash = s => words(s).join('');
// "pull", "pullups", "leg cu" and "squat" match names; "upper", "lower" and "cardio" match the page's own charts
const matches = (c, q) => {
  const ts = words(q), name = c.name.replace(/\bDB\b/i, 'DB dumbbell');
  if (!ts.length) return c.pin;
  const ws = words(`${name} ${ALSO[c.e.category] || ''} ${c.pin ? c.title : ''}`);
  return ts.every(x => ws.some(w => w.startsWith(x))) || squash(c.name).includes(squash(q));
};
let lastQ = '';

export default function charts(el) {
  let range = cache.get('chart-range', 'plan'), person = W.defaultPerson(), list = [];
  if (!RANGES.some(r => r[0] == range)) range = 'plan';
  const top = document.createElement('div'), body = document.createElement('div'); el.append(top, body);
  top.className = 'bar hsearch pgq';
  top.innerHTML = `<input type="search" id="cq" placeholder="Search charts: squat, pull, run, upper" aria-label="Search charts" value="${esc(lastQ)}" autocomplete="off" enterkeyhint="search">`;
  const build = () => {
    const td = Dt.today(), from = range == 'plan' ? Dt.addDays(td, -56) : range == 'past' ? Dt.addDays(td, -182) : '0000', to = range == 'past' ? td : '9999';
    const S = [...sessions(person)].filter(([ex]) => X.byId(ex) && X.byId(ex).category != 'Rehab')
      .map(([ex, l]) => [ex, l.filter(s => s.date >= from && s.date <= to)]).filter(([, l]) => l.length);
    const out = [];
    for (const [ex, l] of S) for (const c of chartsFor(ex, l, td)) {
      if (c.k == 'ftp' ? c.pts.filter(p => p.done).length < 2 : c.pts.length < 3 || flat(c.pts)) continue;   // nothing to see yet
      out.push({ ...c, pin: pin(c) >= 0, title: W.title(l.at(-1).w) });
    }
    // none of the usual charts (Hers, or a new library): show whatever there is
    if (!out.some(c => c.pin)) out.forEach(c => (c.pin = true));
    return out.sort((a, b) => b.pin - a.pin || pin(a) - pin(b) || b.pts.length - a.pts.length);
  };
  // "Now 100 lb. Plan reaches 120 lb on May 1."
  const say = c => {
    const K = KIND[c.k], now = c.pts.filter(p => p.done).at(-1), next = c.pts.filter(p => !p.done), top = next.length ? next.reduce((a, p) => (p.v > a.v ? p : a)) : null;
    if (c.k == 'fast') {
      const f = next.length ? next.reduce((a, p) => (p.best < a.best ? p : a)) : null;
      return `${now ? `Last <b>${esc(now.txt)}</b>` : 'Not done yet'}${f && f.best < (now?.best ?? 1e9) ? ` · plan reaches <b>${f.l}/mi</b> ${short(f.d)}` : ''}`;
    }
    return `${now ? `Last <b>${K.fmt(now.v)}</b>${now.l ? ` (${now.l})` : ''}` : 'Not done yet'}${top && top.v > (now?.v ?? -1) ? ` · plan reaches <b>${K.fmt(top.v)}</b> ${short(top.d)}` : ''}`;
  };
  const draw = () => {
    list = build();
    body.innerHTML = `<div class="chips rng">${RANGES.map(([k, l]) => `<button class="chip${k == range ? ' on' : ''}" data-cr="${k}">${l}</button>`).join('')}</div>
${W.who() == 'both' ? `<div class="seg wseg sm">${W.PEOPLE.map(([k, l]) => `<button data-cp="${k}" class="${k == person ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
<p class="legend pgl"><span><i class="cdot" style="background:var(--ink2)"></i>Done</span><span><i class="cdot pgo"></i>Planned</span><span class="mut">Tap a chart to see that day's sets</span></p>
<p class="mut pgm" aria-live="polite"></p>
<div class="pgs">${list.map((c, i) => `<section class="card pgc" hidden style="--c:${catColor(c.e.category)}"><a class="pgh" href="${base}/ex/${c.ex}"><b>${esc(c.name)}</b><small>${KIND[c.k].unit}</small><span class="chev">›</span></a><p class="pgn">${say(c)}</p><div class="pgr" id="pr${i}" aria-live="polite"></div><div class="fig pgf" id="pf${i}" tabindex="0" role="img" aria-label="${esc(c.name)}, ${KIND[c.k].unit} by date. Left and right arrows step through the days."></div></section>`).join('')}</div>`;
    ro.disconnect();
    list.forEach((c, i) => { const f = body.querySelector('#pf' + i); f._c = c; f._r = body.querySelector('#pr' + i); ro.observe(f); });
    filter(false);
  };
  // Show the cards that match. The rest fade out and the ones left slide into place.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const filter = (move = true) => {
    const grid = body.querySelector('.pgs'), cards = [...grid.querySelectorAll('.pgc:not(.gone)')], on = list.map(c => matches(c, lastQ));
    const n = on.filter(Boolean).length, box = grid.getBoundingClientRect();
    move = move && !calm.matches;
    const was = cards.map(k => (k.hidden ? null : k.getBoundingClientRect()));
    grid.querySelectorAll('.gone').forEach(g => g.remove());
    cards.forEach((k, i) => {
      if (move && was[i] && !on[i]) {
        const g = k.cloneNode(true), r = was[i];
        g.classList.add('gone'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
        g.style.cssText += `;left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px`;
        grid.append(g); g.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }], { duration: 170, easing: 'ease-out', fill: 'forwards' }).onfinish = () => g.remove();
      }
      k.hidden = !on[i];
    });
    grid.classList.toggle('one', n == 1);
    if (move) cards.forEach((k, i) => {
      if (!on[i]) return;
      const r = k.getBoundingClientRect(), o = was[i], opt = { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' };
      if (!o) k.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], opt);
      else if (o.left != r.left || o.top != r.top) k.animate([{ transform: `translate(${o.left - r.left}px,${o.top - r.top}px)` }, { transform: 'none' }], opt);
    });
    const q = lastQ.trim();
    body.querySelector('.pgm').textContent = !list.length ? 'No charts yet. An exercise shows up here once it has three days with changing numbers.'
      : !q ? '' : n ? `${n} chart${n == 1 ? '' : 's'}` : `No chart matches “${q}”.`;
  };
  const inp = top.querySelector('input');
  inp.oninput = () => { lastQ = inp.value; filter(); };
  inp.onkeydown = e => { if (e.key == 'Escape') { inp.value = lastQ = ''; filter(); } else if (e.key == 'Enter') inp.blur(); };
  const slash = e => { if (!el.isConnected) return removeEventListener('keydown', slash); if (e.key == '/' && !e.target.closest('input,textarea,select')) { e.preventDefault(); inp.focus(); inp.select(); } };
  addEventListener('keydown', slash);
  const ro = new ResizeObserver(es => es.forEach(x => { if (x.target.isConnected && x.target._c) plot(x.target); }));   // Safari may let go of _c once the page is left
  body.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cr) { range = b.dataset.cr; cache.set('chart-range', range); draw(); }
    else if (b.dataset.cp) { person = b.dataset.cp; draw(); }
  });
  draw();
  const off = [W.onChange(redraw), X.onChange(redraw)];
  function redraw() { if (!el.isConnected) { ro.disconnect(); return off.forEach(f => f()); } draw(); }
}

function plot(fig) {
  const c = fig._c, K = KIND[c.k], pts = c.pts, Wd = fig.clientWidth, H = fig.clientHeight; if (!Wd) return;
  const L = K.bar && c.k == 'time' ? 44 : 34, R = 12, T = 26, B = 24, n = pts.length;
  let x0 = pts[0].t, x1 = pts.at(-1).t; if (x1 - x0 < DAY * 14) { x0 -= DAY * 7; x1 += DAY * 7; }
  const vs = pts.map(p => p.v); let y0 = K.bar ? 0 : Math.min(...vs), y1 = Math.max(...vs);
  if (K.bar) y1 *= 1.1;
  else { const pad = (y1 - y0) * .12; y0 = Math.max(0, y0 - pad); y1 += pad; }
  const gap = Math.min(...pts.slice(1).map((p, i) => p.t - pts[i].t).filter(Boolean), DAY * 14) / (x1 - x0) * (Wd - L - R);
  const bw = K.bar ? Math.max(3, Math.min(18, gap * .7)) : 0, inn = K.bar ? bw / 2 + 2 : 6;
  const Xx = v => L + inn + (v - x0) / (x1 - x0) * (Wd - L - R - inn * 2), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const step = (c.k == 'time' ? [15, 30, 60, 120, 240] : [.5, 1, 2, 5, 10, 20, 25, 50, 100, 200]).find(s => (y1 - y0) / s <= 4.5) || 500;
  let g = '';
  for (let v = Math.ceil(y0 / step) * step; v <= y1 + 1e-9; v += step) g += `<line x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${c.k == 'time' ? `${+(v / 60).toFixed(2)}h` : +v.toFixed(1)}</text>`;
  const ms = []; { const d = new Date(x0); d.setDate(1); d.setHours(12); if (+d < x0) d.setMonth(d.getMonth() + 1); for (; +d <= x1; d.setMonth(d.getMonth() + 1)) ms.push(+d); }
  const every = Math.ceil(ms.length / Math.max(1, Math.floor((Wd - L - R) / 40)));
  ms.forEach((v, i) => { if (i % every == 0) g += `<text x="${Math.min(Xx(v), Wd - 12)}" y="${H - 5}" text-anchor="middle">${new Date(v).toLocaleDateString('en-US', { month: 'short' })}</text>`; });
  const mark = (v, l, cls) => `<line x1="${Xx(v)}" x2="${Xx(v)}" y1="${T - 8}" y2="${H - B}" class="${cls}"/><text x="${Math.max(L + 20, Math.min(Xx(v), Wd - 24))}" y="${T - 13}" text-anchor="middle">${esc(l)}</text>`;
  const now = t(Dt.today()), used = [];
  if (now > x0 && now < x1) { g += mark(now, 'Today', 'today'); used.push(Xx(now)); }
  for (const e of E.all().filter(e => e.date && e.status == 'signed_up' && t(e.date) > Math.max(x0, now) && t(e.date) <= x1)) {
    const x = Xx(t(e.date)), name = e.name.split(' ').slice(0, 2).join(' ');
    if (used.every(u => Math.abs(u - x) > 70) && x > 90) { g += mark(t(e.date), name, 'pgev'); used.push(x); }
  }
  let m = '';
  if (K.bar) {
    for (const p of pts) { const x = Xx(p.t) - bw / 2, h = Y(0) - Y(p.v), r = Math.min(3, bw / 2, h); m += `<path class="pgb${p.done ? '' : ' pln'}" d="M${x} ${Y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; }
  } else {
    const path = l => l.map((p, i) => (i ? `H${Xx(p.t).toFixed(1)}V` : `M${Xx(p.t).toFixed(1)} `) + Y(p.v).toFixed(1)).join('');
    const did = pts.filter(p => p.done), plan = pts.filter(p => !p.done);
    if (plan.length) m += `<path class="pgl2 pln" d="${path([...did.slice(-1), ...plan])}"/>`;
    m += `<path class="pgl2" d="${path(did)}"/>` + pts.map(p => `<circle class="pgd${p.done ? '' : ' pln'}" cx="${Xx(p.t)}" cy="${Y(p.v)}" r="${n > 30 && Wd < 500 ? 3 : 4}"/>`).join('');
  }
  // name each new best, where there is room
  let best = -1, lx = -99;
  for (const p of pts) if (p.v > best || c.k == 'fast' || c.k == 'hard') { const x = Xx(p.t); if (x - lx > (c.k == 'time' ? 50 : 32)) { m += `<text class="pgv" x="${Math.max(L + 10, Math.min(x, Wd - R - 6))}" y="${Y(p.v) - 8}" text-anchor="middle">${c.k == 'time' ? hm(p.v).replace(' min', 'm') : p.l || +p.v.toFixed(2)}</text>`; lx = x; } best = Math.max(best, p.v); }
  fig.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}">${g}${m}<line class="pgx" y1="${T - 4}" y2="${H - B}" style="opacity:0"/></svg>`;
  const hair = fig.querySelector('.pgx');
  const show = i => { fig._i = Math.max(0, Math.min(n - 1, i)); const p = pts[fig._i], x = Xx(p.t); hair.style.opacity = ''; hair.setAttribute('x1', x); hair.setAttribute('x2', x); fig._r.innerHTML = `<b>${short(p.d)}</b> ${esc(p.txt)}${p.done ? '' : ' <span class="mut">planned</span>'}`; };
  const next = pts.findIndex(p => !p.done), idle = next < 0 ? n - 1 : next;
  show(fig._i ?? idle); if (fig._i == idle) hair.style.opacity = 0;
  fig.onpointermove = fig.onpointerdown = e => { const x = e.clientX - fig.getBoundingClientRect().left; let k = 0; pts.forEach((p, i) => { if (Math.abs(Xx(p.t) - x) < Math.abs(Xx(pts[k].t) - x)) k = i; }); show(k); };
  fig.onkeydown = e => { if (e.key == 'ArrowLeft' || e.key == 'ArrowRight') { e.preventDefault(); show(fig._i + (e.key == 'ArrowRight' ? 1 : -1)); } };
}
