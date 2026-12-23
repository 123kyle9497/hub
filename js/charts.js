// History › Charts: one small chart per exercise, joining what you did to what's planned next.
// Lifts are lines (weight, or reps when the weight doesn't change); runs and rides are bars.
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as Dt from './dates.js';
import { cache } from './db.js';
import { sessions, num, max, sum } from './progress.js';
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
const loaded = s => num(s.weight) > 0;
const topW = l => { const v = max(l.filter(loaded).map(s => num(s.weight))); return v == null ? null : { v }; };
const topR = l => { const v = max(l.map(s => num(s.reps)).filter(r => r > 0)); return v == null ? null : { v }; };
const KIND = {
  weight: { unit: 'lb', fmt: v => `${+v.toFixed(1)} lb`, f: topW },
  added: { unit: 'lb added', fmt: v => `+${+v.toFixed(1)} lb`, f: l => topW(l.filter(s => s.bw)) },
  reps: { unit: 'reps per set', fmt: v => `${v} reps`, f: topR },
  bwreps: { unit: 'reps per set', fmt: v => `${v} reps`, f: l => topR(l.filter(s => s.bw && !loaded(s))) },
  miles: { unit: 'miles', bar: true, fmt: v => `${+v.toFixed(2)} mi`, f: l => { const v = sum(l.map(s => num(s.dist)).filter(d => d > 0)); return v ? { v } : null; } },
  fast: { unit: 'miles at pace', bar: true, fmt: v => `${+v.toFixed(2)} mi`, f: fast },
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
  if (e.category == 'Bike') { const a = mk('time'), b = mk('miles'); return [a.pts.length >= b.pts.length ? a : b]; }
  if (e.category == 'Run') { const f = mk('fast'), m = mk('miles'); return [f.pts.length > m.pts.length / 2 ? f : m]; }
  const a = mk('added', `${e.name}, weighted`), b = mk('bwreps', `${e.name}, bodyweight`);
  if (a.pts.length) return [a, b];
  const w = mk('weight'), ahead = w.pts.filter(p => !p.done), look = ahead.length > 1 ? ahead : w.pts;
  return [w.pts.length < 2 || flat(look) || l.filter(s => s.status == 'planned').length > ahead.length * 2 ? mk('reps') : w];
}

export default function charts(el) {
  let range = cache.get('chart-range', 'plan'), person = W.defaultPerson(), list = [];
  if (!RANGES.some(r => r[0] == range)) range = 'plan';
  const body = document.createElement('div'); el.append(body);
  const build = () => {
    const td = Dt.today(), from = range == 'plan' ? Dt.addDays(td, -56) : range == 'past' ? Dt.addDays(td, -182) : '0000', to = range == 'past' ? td : '9999';
    const S = [...sessions(person)].filter(([ex]) => X.byId(ex) && X.byId(ex).category != 'Rehab')
      .map(([ex, l]) => [ex, l.filter(s => s.date >= from && s.date <= to)]).filter(([, l]) => l.length);
    const ahead = range == 'plan' && S.some(([, l]) => l.some(s => s.status == 'planned'));
    const groups = new Map();
    for (const [ex, l] of S) {
      if (ahead && !l.some(s => s.status == 'planned')) continue;
      for (const c of chartsFor(ex, l, td)) {
        if (c.pts.length < 3 || flat(c.pts)) continue;   // nothing to see yet
        const cat = c.e.category, g = cat == 'Run' || cat == 'Bike' ? 'Run and ride' : W.title(l.at(-1).w);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(c);
      }
    }
    const rank = g => (g == 'Run and ride' ? 1 : 0);
    // exercises that climb in weight first, then the ones that only cycle through reps
    for (const cs of groups.values()) cs.sort((a, b) => (a.k == 'reps') - (b.k == 'reps'));
    return [...groups].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  };
  // "Now 225 lb. Plan reaches 275 lb on May 24."
  const say = c => {
    const K = KIND[c.k], now = c.pts.filter(p => p.done).at(-1), next = c.pts.filter(p => !p.done), top = next.length ? next.reduce((a, p) => (p.v > a.v ? p : a)) : null;
    if (c.k == 'fast') {
      const f = next.length ? next.reduce((a, p) => (p.best < a.best ? p : a)) : null;
      return `${now ? `Last <b>${esc(now.txt)}</b>` : 'Not done yet'}${f && f.best < (now?.best ?? 1e9) ? ` · plan reaches <b>${f.l}/mi</b> ${short(f.d)}` : ''}`;
    }
    return `${now ? `Last <b>${K.fmt(now.v)}</b>${now.l ? ` at ${now.l}` : ''}` : 'Not done yet'}${top && top.v > (now?.v ?? -1) ? ` · plan reaches <b>${K.fmt(top.v)}</b> ${short(top.d)}` : ''}`;
  };
  const draw = () => {
    const gs = build(); list = [];
    body.innerHTML = `<div class="chips rng">${RANGES.map(([k, l]) => `<button class="chip${k == range ? ' on' : ''}" data-cr="${k}">${l}</button>`).join('')}</div>
${W.who() == 'both' ? `<div class="seg wseg sm">${W.PEOPLE.map(([k, l]) => `<button data-cp="${k}" class="${k == person ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
<p class="legend pgl"><span><i class="cdot" style="background:var(--ink2)"></i>Done</span><span><i class="cdot pgo"></i>Planned</span><span class="mut">Tap a chart to see that day's sets</span></p>
${gs.map(([g, cs]) => `<h2>${esc(g)}</h2><div class="pgs">${cs.map(c => { const i = list.push(c) - 1; return `<section class="card pgc" style="--c:${catColor(c.e.category)}"><a class="pgh" href="${base}/ex/${c.ex}"><b>${esc(c.name)}</b><small>${KIND[c.k].unit}</small><span class="chev">›</span></a><p class="pgn">${say(c)}</p><div class="pgr" id="pr${i}" aria-live="polite"></div><div class="fig pgf" id="pf${i}" tabindex="0" role="img" aria-label="${esc(c.name)}, ${KIND[c.k].unit} by date. Left and right arrows step through the days."></div></section>`; }).join('')}</div>`).join('') || '<p class="mut">No charts yet. An exercise shows up here once it has three days with changing numbers.</p>'}`;
    ro.disconnect();
    list.forEach((c, i) => { const f = body.querySelector('#pf' + i); f._c = c; f._r = body.querySelector('#pr' + i); ro.observe(f); });
  };
  const ro = new ResizeObserver(es => es.forEach(x => plot(x.target)));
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
  for (const p of pts) if (p.v > best || c.k == 'fast') { const x = Xx(p.t); if (x - lx > (c.k == 'time' ? 50 : 32)) { m += `<text class="pgv" x="${Math.max(L + 10, Math.min(x, Wd - R - 6))}" y="${Y(p.v) - 8}" text-anchor="middle">${c.k == 'time' ? hm(p.v).replace(' min', 'm') : p.l || +p.v.toFixed(2)}</text>`; lx = x; } best = Math.max(best, p.v); }
  fig.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}">${g}${m}<line class="pgx" y1="${T - 4}" y2="${H - B}" style="opacity:0"/></svg>`;
  const hair = fig.querySelector('.pgx');
  const show = i => { fig._i = Math.max(0, Math.min(n - 1, i)); const p = pts[fig._i], x = Xx(p.t); hair.style.opacity = ''; hair.setAttribute('x1', x); hair.setAttribute('x2', x); fig._r.innerHTML = `<b>${short(p.d)}</b> ${esc(p.txt)}${p.done ? '' : ' <span class="mut">planned</span>'}`; };
  const next = pts.findIndex(p => !p.done), idle = next < 0 ? n - 1 : next;
  show(fig._i ?? idle); if (fig._i == idle) hair.style.opacity = 0;
  fig.onpointermove = fig.onpointerdown = e => { const x = e.clientX - fig.getBoundingClientRect().left; let k = 0; pts.forEach((p, i) => { if (Math.abs(Xx(p.t) - x) < Math.abs(Xx(pts[k].t) - x)) k = i; }); show(k); };
  fig.onkeydown = e => { if (e.key == 'ArrowLeft' || e.key == 'ArrowRight') { e.preventDefault(); show(fig._i + (e.key == 'ArrowRight' ? 1 : -1)); } };
}
