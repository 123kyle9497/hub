// The workout plan: what you're working toward, how each lift and run climbs, and what to do when a day doesn't go
// as planned. The workouts in the calendar are the plan. This file reads the progressions out of them, so nothing is
// kept twice and a change made anywhere shows up here.
//
// S.wp: { plans: [{ id, person, name, start, end, focus, notes, created, auto,       // auto = read from the calendar, not checked yet
//                   goals: [{ id, kind, title, ex, target, reps, by, event, start, note, done, doneAt }],
//                   tracks: { key: { name, note, hide } } }],
//         log:  [{ id, at, plan, key, date, how, say }],                              // changes made to the plan
//         seen: { '<workout>:<exercise>': 1 } }                                       // misses already dealt with
// A goal's kind: lift | reps | dist | time | pace | body | event | free
// An exercise whose numbers were changed keeps the ones it started with in item.plan0 = { sets | segs }.
import * as state from './state.js';
import { configured } from './db.js';
import * as Dt from './dates.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as D from './plandata.js';
import { sessions, num, max, sum } from './progress.js';
import { KIND, minutes, LONG, LONG_RIDE, pinRank } from './charts.js';

const clone = v => JSON.parse(JSON.stringify(v));
const short = d => Dt.fmt(d, { month: 'short', day: 'numeric' });
export const day = d => Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
const wp = () => { const w = (state.S.wp ||= {}); w.plans ||= []; w.log ||= []; w.seen ||= {}; return w; };
const seen = () => state.S.wp?.seen || {};
const daysBetween = D.daysBetween;

// ---------- plans ----------
export const plans = (person = W.defaultPerson()) => (state.S.wp?.plans || []).filter(p => (p.person || 'me') == person).sort((a, b) => a.start.localeCompare(b.start));
export const planById = id => (state.S.wp?.plans || []).find(p => p.id == id);
export function current(person = W.defaultPerson()) {
  const td = Dt.today(), l = plans(person);
  return l.find(p => p.start <= td && td <= p.end) || l.find(p => p.start > td) || l.at(-1) || null;
}
export const nextPlan = p => plans(p.person).find(x => x.start > p.start) || null;
export const weeksOf = p => Math.max(1, Math.ceil((daysBetween(Dt.mondayOf(p.start), p.end) + 1) / 7));
export const weekNo = (p, d = Dt.today()) => Math.floor(daysBetween(Dt.mondayOf(p.start), d) / 7) + 1;
export const inPlan = (p, w) => W.personOf(w) == (p.person || 'me') && w.date >= p.start && w.date <= p.end;
export const workoutsIn = p => W.all().filter(w => inPlan(p, w)).sort((a, b) => a.date.localeCompare(b.date) || (a.sort || 0) - (b.sort || 0));

// what a week trains, to tell one plan from the next
const titleKey = w => W.title(w).toLowerCase().replace(/\s+/g, ' ').trim();
const sign = ws => {
  const s = new Map(), add = (k, n) => s.set(k, (s.get(k) || 0) + n);
  for (const w of ws) { add('w ' + titleKey(w), 1); for (const i of w.items) if (!i.unplanned) { add('x ' + i.ex, 2); if (i.sets?.[0]?.reps) add(`r ${i.ex} ${i.sets.length}x${i.sets[0].reps}`, .5); } }
  return s;
};
const blend = l => { const s = new Map(); for (const a of l) for (const [k, n] of a) s.set(k, (s.get(k) || 0) + n / l.length); return s; };
const alike = (a, b) => { let lo = 0, hi = 0; for (const k of new Set([...a.keys(), ...b.keys()])) { const x = a.get(k) || 0, y = b.get(k) || 0; lo += Math.min(x, y); hi += Math.max(x, y); } return hi ? lo / hi : 1; };
const topW = (ws, ex) => max(ws.flatMap(w => w.items.filter(i => i.ex == ex && !i.unplanned).flatMap(i => (i.sets || []).map(s => num(s.weight)))).filter(v => v > 0));
export const planName = (a, z) => {
  const m = d => Dt.fmt(d, { month: 'long' }), n = daysBetween(a, z), x = m(Dt.addDays(a, n > 20 ? 7 : 0)), y = m(Dt.addDays(z, n > 20 ? -7 : 0));
  return x == y ? `${x} plan` : `${x} to ${y}`;
};
// Find where one plan stops and the next begins: the week when the exercises change, most lifts start over lower,
// or training picks up again after a break.
export function readPlans(person = 'me', from = Dt.addDays(Dt.today(), -364), to = '9999') {
  const by = new Map();
  for (const w of W.all()) if (W.personOf(w) == person && w.date >= from && w.date <= to) { const k = Dt.mondayOf(w.date); if (!by.has(k)) by.set(k, []); by.get(k).push(w); }
  const keys = [...by.keys()].sort(), td = Dt.today(); if (!keys.length) return [];
  const wk = []; for (let d = keys[0]; d <= keys.at(-1); d = Dt.addDays(d, 7)) { const ws = by.get(d) || []; wk.push({ d, ws, s: sign(ws) }); }
  const score = wk.map((w, i) => {
    if (!i || !w.ws.length) return 0;
    if (!wk[i - 1].ws.length && (i < 2 || !wk[i - 2].ws.length)) return 1;
    const a = wk.slice(Math.max(0, i - 3), i).filter(x => x.ws.length), b = wk.slice(i, i + 3).filter(x => x.ws.length); if (!a.length || !b.length) return 0;
    const A = a.flatMap(x => x.ws), B = b.flatMap(x => x.ws), both = [...new Set(A.flatMap(x => x.items.map(y => y.ex)))].map(ex => [topW(A, ex), topW(B, ex)]).filter(([x, y]) => x && y);
    const down = both.length >= 3 ? both.filter(([x, y]) => y < x * .9).length / both.length : 0;
    return Math.max(1 - alike(blend(a.map(x => x.s)), blend(b.map(x => x.s))), down * .8);
  });
  const cuts = [0];
  score.forEach((v, i) => { if (v >= .42 && v == Math.max(...score.slice(Math.max(0, i - 3), i + 4)) && i - cuts.at(-1) >= (v == 1 ? 1 : 3)) cuts.push(i); });
  return cuts.map((c, i) => {
    const l = wk.slice(c, cuts[i + 1] ?? wk.length); while (l.length && !l.at(-1).ws.length) l.pop(); if (!l.length) return null;
    const start = l[0].d, end = Dt.addDays(l.at(-1).d, 6);
    return { id: `p-${person}-${start}`, person, name: planName(start, end), start, end, n: l.reduce((n, x) => n + x.ws.length, 0), weeks: l.length };
  }).filter(p => p && p.end >= td && p.n >= 3 && l3(p));
}
const l3 = p => p.weeks >= 2;
// The first time: keep what was read, so goals and notes have something to hang on. The ids are made from the dates,
// so two devices doing this at once end up with one of each.
export function ensure(person = W.defaultPerson()) {
  if (plans(person).length || !X.all().length || (configured() && !state.isReady())) return;
  const l = readPlans(person); if (!l.length) return;
  wp().plans.push(...l.map(({ n, weeks, ...p }) => ({ ...p, goals: [], tracks: {}, auto: 1, created: Dt.today() }))); state.save();
}
// Workouts after the last plan ends
export function loose(person = W.defaultPerson()) {
  const l = plans(person), after = l.at(-1)?.end || Dt.addDays(Dt.today(), -1);
  return W.all().filter(w => W.personOf(w) == person && w.date > after && w.date >= Dt.today());
}
export function savePlan(p) {
  const w = wp(), i = w.plans.findIndex(x => x.id == p.id), row = { goals: [], tracks: {}, ...p }; delete row.auto;
  if (i < 0) w.plans.push({ created: Dt.today(), ...row }); else { Object.assign(w.plans[i], row); delete w.plans[i].auto; }
  state.save();
}
export const addPlan = p => { const n = { id: D.uid(), person: W.defaultPerson(), goals: [], tracks: {}, ...p }; savePlan(n); return n; };
export function removePlan(id) { const w = wp(); w.plans = w.plans.filter(p => p.id != id); state.save(); }
export function setTrack(p, key, patch) {
  const t = ((p.tracks ||= {})[key] ||= {}); for (const [k, v] of Object.entries(patch)) (v === '' || v == null || v === false ? delete t[k] : (t[k] = v));
  if (!Object.keys(t).length) delete p.tracks[key]; state.save();
}

// ---------- steps ----------
const RK = c => (c ? 'segs' : 'sets');
const val = (k, rows) => (rows?.length ? KIND[k].f(rows) : null);
// a number left blank while logging counts as the planned one
const filled = s => s.act.map((a, j) => { const p = s.plan[j] || {}; return { ...a, reps: a.reps ?? p.reps, weight: a.weight ?? p.weight, hold: a.hold ?? p.hold, bw: a.bw ?? p.bw, dist: a.dist ?? p.dist, time: a.time || p.time, pace: a.pace || p.pace, zone: a.zone || p.zone }; }).filter(a => a.done);
// how far under the plan a session came, as a share of the planned work
const work = r => (num(r.reps) || 0) * (num(r.weight) > 0 ? num(r.weight) : 1);
function shortBy(rows, did, cardio) {
  const f = cardio ? l => sum(l.map(r => num(r.dist)).filter(Boolean)) : l => sum(l.map(work).filter(Boolean)) || sum(l.map(r => num(r.hold)).filter(Boolean));
  const a = f(rows), b = f(did || []); return a ? Math.max(0, 1 - (b || 0) / a) : did?.length < rows.length ? .3 : 0;
}
function step(s) {
  const key = RK(s.cardio), its = s.w.items.filter(i => i.ex == s.ex && !i.unplanned), rows = its.flatMap(i => i[key] || []);
  const did = s.status == 'done' ? filled(s) : null;
  return { w: s.w, ex: s.ex, date: s.date, cardio: s.cardio, its, rows, orig: its.some(i => i.plan0) ? its.flatMap(i => (i.plan0 || i)[key] || []) : null, did,
    status: s.status, result: s.result, short: s.result == 'below' ? shortBy(rows, did, s.cardio) : 0 };
}
const has = (k, s) => val(k, s.rows) || (s.did && !s.rows.length && val(k, s.did));
const vals = (k, l) => l.map(s => val(k, s.rows)?.v).filter(v => v != null);
const flat = v => v.every(x => x == v[0]);
const spread = rows => { const p = rows.map(r => String(r.pace || '').match(/(\d+):(\d\d)/)).filter(Boolean).map(m => +m[1] * 60 + +m[2]); return p.length > 1 ? Math.max(...p) - Math.min(...p) : 0; };
const total = (rows, f) => sum((rows || []).map(f).filter(Boolean)) || 0;

// The progressions inside one exercise: [kind, name, steps]
function lanesOf(e, l) {
  const rows = s => (s.rows.length ? s.rows : s.did || []), long = s => /\blong\b/i.test(W.title(s.w));
  if (e.category == 'Run') {
    const by = { long: [], hard: [], fast: [], miles: [] };
    for (const s of l) { const r = rows(s), mi = total(r, x => num(x.dist)); by[long(s) ? 'long' : val('hard', r) ? 'hard' : val('fast', r) && spread(r) > 30 ? 'fast' : mi >= LONG ? 'long' : 'miles'].push(s); }
    const plain = /^(run|running|easy run)$/i.test(e.name.trim()), named = (x, o) => (plain ? commonTitle(x) || o : e.name);
    return [['miles', 'Long run', by.long, 'long'], ['hard', named(by.hard, 'Intervals'), by.hard], ['fast', named(by.fast, 'Tempo run'), by.fast], ['miles', by.long.length || by.fast.length || by.hard.length ? 'Easy runs' : e.name, by.miles]];
  }
  if (e.category == 'Bike') {
    const k = l.filter(s => has('time', s)).length >= l.filter(s => has('miles', s)).length ? 'time' : 'miles';
    const far = l.filter(s => long(s) || total(rows(s), x => minutes(x.time)) >= LONG_RIDE);
    return [[k, 'Long ride', far, 'long'], [k, e.name, l.filter(s => !far.includes(s))]];
  }
  const added = l.filter(s => has('added', s)), bare = l.filter(s => !added.includes(s) && has('bwreps', s));
  if (added.length) return [['added', bare.length > 2 ? `${e.name}, weighted` : e.name, added], ['bwreps', `${e.name}, bodyweight`, bare]];
  const w = l.filter(s => has('weight', s)), r = l.filter(s => has('reps', s)), h = l.filter(s => has('hold', s));
  if (w.length > 1 && !flat(vals('weight', w))) return [['weight', e.name, w]];
  if (r.length > 1 && !flat(vals('reps', r))) return [['reps', e.name, r]];
  if (h.length > 1 && h.length >= r.length) return [['hold', e.name, h]];
  return [[w.length >= r.length ? 'weight' : 'reps', e.name, w.length >= r.length ? w : r]];
}
const commonTitle = l => { const n = new Map(); for (const s of l) { const t = W.title(s.w); n.set(t, (n.get(t) || 0) + 1); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };
// The same lift twice a week (a heavy day and a light day) is two progressions, not one that zigzags
function byDay(l) {
  const wk = new Set(l.map(s => Dt.mondayOf(s.date))).size; if (l.length < wk * 1.5 || wk < 3) return null;
  for (const f of [s => W.title(s.w), s => Dt.fmt(s.date, { weekday: 'long' })]) {
    const g = new Map(); for (const s of l) { const k = f(s); if (!g.has(k)) g.set(k, []); g.get(k).push(s); }
    const big = [...g].filter(([, x]) => x.length >= Math.max(3, wk * .4));
    if (big.length > 1 && big.length < 5 && big.reduce((n, [, x]) => n + x.length, 0) >= l.length * .85) return big;
  }
  return null;
}

// Everything that progresses in a plan
export function tracks(plan, { all = false } = {}) {
  const out = [], person = plan.person || 'me', map = sessions(person);
  for (const [ex, l] of map) {
    const e = X.byId(ex); if (!e) continue;
    const mine = l.filter(s => s.date >= plan.start && s.date <= plan.end); if (!mine.length) continue;
    for (const [k, name, st, sub = ''] of lanesOf(e, mine.map(step))) {
      if (!st.length) continue;
      const days = byDay(st), mk = (steps, day2) => {
        const key = [ex, k, sub, day2 ? day2.toLowerCase() : ''].join('|').replace(/\|+$/, '');
        const t = build({ key, ex, e, k, sub, base: name, name: day2 ? `${name}, ${day2}` : name, steps }, plan, l.filter(s => s.date < plan.start));
        if (t) out.push(t);
      };
      if (days) days.forEach(([d, x]) => mk(x, d)); else mk(st);
    }
  }
  const o = t => (t.steady ? 1000 : 0) + (t.e.category == 'Rehab' ? 500 : 0) + (pinRank(t.base) < 0 ? 100 : pinRank(t.base));
  return out.filter(t => all || !t.hide).sort((a, b) => o(a) - o(b) || b.steps.length - a.steps.length);
}
export const track = (plan, key) => tracks(plan, { all: true }).find(t => t.key == key) || null;

function build(t, plan, earlier) {
  const K = KIND[t.k], set = plan.tracks?.[t.key] || {}, st = t.steps;
  for (const s of st) { const p = val(t.k, s.rows), g = val(t.k, s.did), o = s.orig && val(t.k, s.orig); s.v = p?.v ?? null; s.l = p?.l; s.txt = p?.txt || textOf(s, s.rows); s.g = g?.v ?? null; s.gtxt = g?.txt || (s.did ? textOf(s, s.did) : ''); s.o = o && o.v != s.v ? o.v : null; }
  t.steps = st.filter(s => s.v != null || s.g != null); if (!t.steps.length) return null;
  t.name = set.name || t.name; t.note = set.note || ''; t.hide = !!set.hide; t.unit = K.unit; t.fmt = K.fmt; t.cat = t.e.category;
  mark(t.steps);
  const pv = t.steps.filter(s => s.v != null), hv = pv.filter(s => !s.easy && !s.taper), vs = pv.map(s => s.v);
  t.inc = incOf(t.k, vs); const up = hv.slice(1).map((s, i) => s.v - hv[i].v).filter(d => d > 0).sort((a, b) => a - b);
  t.typ = up.length ? up[up.length >> 1] : t.inc;
  t.steady = pv.length < 3 || flat(vs);
  t.start = hv[0] || pv[0] || null; t.peak = hv.reduce((a, s) => (!a || s.v > a.v ? s : a), null);
  const did = t.steps.filter(s => s.status == 'done' && s.g != null), before = earlier.map(step).filter(s => s.did).map(s => ({ date: s.date, g: val(t.k, s.did)?.v })).filter(s => s.g != null);
  t.done = did; t.last = did.at(-1) || null; t.best = did.reduce((a, s) => (!a || s.g > a.g ? s : a), null); t.before = before.at(-1) || null;
  t.next = t.steps.find(s => s.status == 'planned') || null; t.changed = t.steps.some(s => s.o != null);
  const a = t.start?.v, z = t.peak?.v;
  t.pct = z > a ? Math.max(0, Math.min(1, ((t.best?.g ?? a) - a) / (z - a))) : did.length / t.steps.length;
  t.count = [t.steps.filter(s => s.status == 'done').length, t.steps.length];
  t.trouble = t.steady ? null : trouble(t); t.ahead = t.steady ? null : ahead(t);
  return t;
}
const textOf = (s, rows) => (s.cardio ? W.segsText(rows) : W.setsText(rows, s.w.is_circuit));
// An easy week drops and comes back within a few steps; a taper drops and stays down
function mark(st) {
  const vs = st.map(s => s.v); let top = 0;
  st.forEach((s, i) => {
    s.easy = s.taper = false; if (s.v == null) return;
    if (top && s.v < top * .94) {
      if (vs.slice(i + 1, i + 4).some(v => v != null && v >= top * .97)) s.easy = true;
      else if (i > st.length * .5 && !vs.slice(i + 1).some(v => v != null && v >= top * .97)) s.taper = true;
    }
    if (!s.easy && !s.taper) top = Math.max(top, s.v);
  });
}
const every = (vs, n) => vs.every(v => Math.abs(v / n - Math.round(v / n)) < 1e-6);
function incOf(k, vs) {
  if (k == 'weight' || k == 'added') return every(vs, 5) ? 5 : every(vs, 2.5) ? 2.5 : 1;
  if (k == 'miles' || k == 'fast') return every(vs, 1) ? 1 : every(vs, .5) ? .5 : .1;
  if (k == 'time') return every(vs, 15) ? 15 : 5;
  return k == 'hold' ? 5 : 1;
}

// ---------- when something goes off the plan ----------
// The latest days in a row that were missed or came up short, and nobody has dealt with
function trouble(t) {
  const td = Dt.today(), past = t.steps.filter(s => s.v != null && (s.date < td || (s.date == td && s.status != 'planned'))), run = [];
  for (const s of [...past].reverse()) { if (s.status == 'done' && !(s.result == 'below' && s.short >= .04)) break; if (seen()[`${s.w.id}:${t.ex}`]) break; run.unshift(s); }
  return run.length && daysBetween(run.at(-1).date, td) <= 28 ? run : null;
}
// The last one or two went better than planned
function ahead(t) {
  const l = t.steps.filter(s => s.status == 'done' && s.v != null).slice(-2), s = l.at(-1); if (!s || t.trouble || seen()[`${s.w.id}:${t.ex}`] || daysBetween(s.date, Dt.today()) > 14) return null;
  const more = s.g != null && s.g > s.v && !s.easy; return more || (l.length == 2 && l.every(x => x.result == 'exceeded' && !x.easy)) ? s : null;
}
// the biggest step up that still counts as normal
const limit = (t, v) => Math.max(t.typ * 1.5, { weight: v * .03, added: 0, miles: Math.max(1.5, v * .15), fast: .5, time: Math.max(20, v * .2), hard: 3, reps: 1, bwreps: 1, hold: 5 }[t.k] || 0);
const rd = (t, v) => +(Math.round(v / t.inc) * t.inc).toFixed(2);

// ---------- writing a step with a new number ----------
const likeTime = (m, was) => {
  const h = Math.floor(m / 60), x = Math.round(m % 60), s = String(was || '');
  if (/^\d+:\d\d:\d\d$/.test(s)) return `${h}:${String(x).padStart(2, '0')}:00`;
  if (/^\d+:\d\d$/.test(s)) return `${Math.round(m)}:00`;
  const H = /hr/.test(s) ? 'hr' : /hour/.test(s) ? ' hr' : /\dh/.test(s) ? 'h' : 'hr', M = /\d\s*m(?!i)/.test(s) ? 'm' : /\s+min/.test(s) ? ' min' : 'min';
  return h ? `${h}${H}${x ? ` ${x}${M}` : ''}` : `${x}${M}`;
};
const longest = (rows, f) => rows.reduce((a, r) => ((f(r) || 0) > (f(a) || 0) ? r : a), rows[0]);
// the same sets, with the progression's number set to v
export function toValue(rows, t, v) {
  const r = clone(rows), was = val(t.k, rows)?.v; if (was == null || was == v) return r;
  const R = x => +(Math.round(x / t.inc) * t.inc).toFixed(2), d = v - was;
  if (t.k == 'weight' || t.k == 'added') for (const s of r) {
    const w = num(s.weight); if (!(w > 0)) continue;
    const x = w == was ? v : Math.max(t.inc, R(w * v / was)), m = num(s.wmax); s.weight = x > 0 ? x : null; s.wmax = m && x > 0 ? x + (m - w) : null;
  }
  else if (t.k == 'reps' || t.k == 'bwreps') for (const s of r) { if (num(s.reps)) s.reps = Math.max(1, num(s.reps) + d); if (num(s.rmax)) s.rmax = Math.max(1, num(s.rmax) + d); }
  else if (t.k == 'hold') for (const s of r) { if (num(s.hold)) s.hold = Math.max(5, num(s.hold) + d); }
  else if (t.k == 'miles') { const s = longest(r, x => num(x.dist)); if (num(s.dist)) { const x = Math.max(.25, num(s.dist) + d); if (num(s.dmax)) s.dmax = +(num(s.dmax) + d).toFixed(2); s.dist = +x.toFixed(2); if (s.time && !s.pace) s.time = ''; } }
  else if (t.k == 'fast') { const b = val('fast', rows).best, q = r.filter(s => { const m = String(s.pace || '').match(/(\d+):(\d\d)/); return m && num(s.dist) && +m[1] * 60 + +m[2] <= b + 30; }); q.forEach(s => { s.dist = +(num(s.dist) + d / q.length).toFixed(2); }); }
  else if (t.k == 'time') { const s = longest(r, x => minutes(x.time)); if (s?.time) s.time = likeTime(Math.max(5, minutes(s.time) + d), s.time); }
  else if (t.k == 'hard') { const q = r.filter(s => /^hard$/i.test(String(s.pace || '').trim())); q.forEach(s => { s.time = likeTime(Math.max(.5, minutes(s.time) + d / q.length), s.time); }); }
  return r;
}
const splitLike = (s, rows) => { let i = 0; return s.its.map((it, n) => { const k = (it[RK(s.cardio)] || []).length; const part = n == s.its.length - 1 ? rows.slice(i) : rows.slice(i, i + k); i += k; return part; }); };
// what a changed step would become: { v, rows, items: rows for each entry }
const asValue = (t, s, v) => { const rows = toValue(s.rows, t, v); return { v: val(t.k, rows)?.v ?? v, rows, items: splitLike(s, rows) }; };
const asStep = (t, s, src) => (s.its.length == src.its.length ? { v: src.v, rows: clone(src.rows), items: src.its.map(i => clone(i[RK(s.cardio)] || [])) } : asValue(t, s, src.v));
export const asRows = (t, s, rows) => ({ v: val(t.k, rows)?.v ?? s.v, rows, items: splitLike(s, rows) });

// "15 of 20 reps at 140 lb", "6 of 8 mi"
export function fell(t, s) {
  const n = l => sum((l || []).map(r => num(r.reps)).filter(Boolean)) || 0, d = l => sum((l || []).map(r => num(r.dist)).filter(Boolean)) || 0;
  if (s.cardio && d(s.rows)) return `${+d(s.did).toFixed(2)} of ${+d(s.rows).toFixed(2)} mi`;
  if (!s.cardio && n(s.rows) && (s.g == s.v || !(s.g > 0))) return `${n(s.did)} of ${n(s.rows)} reps${t.k == 'weight' || t.k == 'added' ? ` at ${t.fmt(s.v)}` : ''}`;
  return `${s.gtxt} against ${s.txt}`;
}

// ---------- suggestions ----------
// What to do about the plan from here. Options come best first; `need` says whether anything has to change at all.
//   missed: the steps that weren't done (or came up short), after: the date the change starts after,
//   to: a number the step on `after` was just set to by hand
export function advise(t, { missed = t.trouble || [], after = null, to = null, at = null } = {}) {
  const td = Dt.today(), F = t.steps.filter(s => s.status == 'planned' && s.v != null && s.date >= td && (!after || s.date > after) && !missed.includes(s) && s != at);
  const heavy = F.filter(s => !s.easy && !s.taper), top = max(heavy.map(s => s.v)), peakAt = heavy.reduce((a, s, i) => (s.v == top ? i : a), -1), A = heavy.slice(0, peakAt + 1), peak = A.at(-1);
  const good = t.steps.filter(s => s.status == 'done' && s.g != null && !missed.includes(s) && (!missed[0] || s.date < missed[0].date)).at(-1), lastV = to ?? good?.g ?? t.before?.g ?? null;
  const M = missed.filter(s => !s.easy && !s.taper), out = { t, need: false, why: '', next: F[0] || null, options: [], missed, peak };
  const opt = (id, name, ch, say) => {
    const set = new Map([...ch].filter(([s, n]) => JSON.stringify(n.rows) != JSON.stringify(s.rows))), v = s => set.get(s)?.v ?? s.v;
    const best = heavy.reduce((a, s) => (!a || v(s) > v(a) ? s : a), null);
    const o = { id, name, set, end: best && { v: v(best), date: best.date }, was: peak && { v: top, date: heavy.find(s => s.v == top).date } };
    o.say = say(o); o.first = F.find(s => set.has(s)); out.options.push(o); return o;
  };
  const reach = o => !o.end ? '' : o.end.v == o.was.v ? (o.end.date == o.was.date ? `Still reaches ${t.fmt(o.end.v)} on ${short(o.end.date)}.` : `Reaches ${t.fmt(o.end.v)} on ${short(o.end.date)}, not ${short(o.was.date)}.`) : `Reaches ${t.fmt(o.end.v)} instead of ${t.fmt(o.was.v)}.`;
  // keep the easy weeks where they are, at the same share of the weight around them
  const withEasy = set => { let prev = null; for (const s of F) { if (s.taper) continue; if (!s.easy) { if (A.includes(s)) prev = s; continue; } if (peak && s.date > peak.date) break; if (prev && set.has(prev)) { const v = rd(t, s.v * set.get(prev).v / prev.v); if (v < s.v) set.set(s, asValue(t, s, v)); } } return set; };
  const shiftBy = l => { const src = [...l, ...A], set = new Map(); A.forEach((s, i) => set.set(s, asStep(t, s, src[i]))); return withEasy(set); };
  const climb = (from, viaCap) => {   // from a lower number back up to the plan: evenly by the peak, or by normal steps until it meets it
    const set = new Map(), n = A.length; let prev = null;
    for (let i = 0; i < n; i++) { const s = A[i]; let v = viaCap ? Math.min(s.v, i ? prev + viaCap : from) : i == n - 1 ? s.v : rd(t, s.v * (from / A[0].v + (1 - from / A[0].v) * (n > 1 ? i / (n - 1) : 1))); if (prev != null && !viaCap && v < prev && s.v >= A[i - 1].v) v = prev; set.set(s, asValue(t, s, v)); prev = v; }
    return withEasy(set);
  };
  const steepest = set => { let m = 0; A.forEach((s, i) => { if (i) m = Math.max(m, (set.get(s)?.v ?? s.v) - (set.get(A[i - 1])?.v ?? A[i - 1].v) - Math.max(0, s.v - A[i - 1].v - t.typ)); }); return m; };
  const cap = Math.max(t.inc, rd(t, t.typ * 1.5) || t.inc), jump = A[0] && lastV != null ? A[0].v - lastV : 0, gap = good && F[0] ? daysBetween(good.date, F[0].date) : 0;
  const keep = say => opt('keep', 'Leave the plan as it is', [], () => say);
  const nextSay = A[0] ? `Next up is ${A[0].txt} on ${day(A[0].date)}${jump > 0 ? `, ${t.fmt(jump).replace(/^\+/, '')} more than you last did` : ''}.` : 'There’s nothing more of this in the plan.';
  if (!F.length) { out.why = 'That was the last one in this plan.'; keep('There’s nothing left to change.'); return out; }

  if (to != null) {   // changed by hand
    const s = at, d = to - s.v; out.at = [s, asValue(t, s, to)]; out.why = `${day(s.date)} goes from ${t.fmt(s.v)} to ${t.fmt(to)}.`;
    if (!d || !A.length || s.easy || s.taper) { keep(nextSay); return out; }
    if (d < 0) {
      out.need = jump > limit(t, to);
      const c = climb(Math.min(A[0].v, rd(t, to + t.typ)), 0), ok = A.length >= 3 && steepest(c) <= t.typ * 2;
      const O = [ok && ['catch', 'Work back up to the plan', c, o => `From ${t.fmt(o.set.get(A[0])?.v ?? A[0].v)} on ${short(A[0].date)}, a little more each time. ${reach(o)}`],
        ['shift', 'Do this step next time instead', shiftBy([s]), o => `${s.txt} moves to ${day(A[0].date)} and the rest follows. ${reach(o)}`],
        ['lower', `Take the rest down ${t.fmt(-d).replace(/^\+/, '')} too`, new Map(heavy.map(x => [x, asValue(t, x, Math.max(t.inc, rd(t, x.v + d)))])), reach]].filter(Boolean);
      if (!out.need) keep(nextSay); O.forEach(x => opt(...x)); if (out.need) keep(nextSay);
    } else {
      out.need = A[0].v <= to;
      const raise = ['raise', `Take the rest up ${t.fmt(d).replace(/^\+/, '')} too`, new Map(heavy.map(x => [x, asValue(t, x, rd(t, x.v + d))])), reach];
      if (out.need) opt(...raise); keep(A[0].v <= to ? `Next up is ${A[0].txt} on ${day(A[0].date)}, which isn’t more than this.` : nextSay); if (!out.need) opt(...raise);
    }
    return out;
  }

  const lost = missed.at(-1), under = missed.filter(s => s.status == 'done');
  if (!M.length || !A.length) { out.why = M.length ? 'The peak is already behind you.' : 'It was an easy day, so nothing is lost.'; keep(nextSay); return out; }
  const slight = M.length == 1 && lost.status == 'done' && lost.short < .08;
  out.need = !slight && (under.length ? true : jump > limit(t, lastV ?? A[0].v) || lastV == null);
  out.why = slight ? `Only just short on ${day(lost.date)}: ${fell(t, lost)}.` : M.length > 1 ? `${M.length} in a row off the plan since ${day(M[0].date)}.` : lost.status == 'done' ? `Came up short on ${day(lost.date)}: ${fell(t, lost)}.` : `${lost.txt} on ${day(lost.date)} ${lost.date >= td ? 'is skipped' : 'wasn’t done'}.`;
  const repeat = () => opt('shift', 'Pick up where you left off', shiftBy(M), o => `${M.length > 1 ? `Start with ${M[0].txt}` : `Do ${M[0].txt}`} on ${day(A[0].date)}, then carry on from there. ${reach(o)}`);
  const swap = () => { if (M.length == 1 && lost.status != 'done' && F[0]?.easy) opt('swap', 'Use the easy week', new Map([[F[0], asStep(t, F[0], M[0])]]), () => `You’ve had the rest already, so do ${M[0].txt} on ${day(F[0].date)} in place of the easy day. Nothing else changes.`); };
  const catchUp = () => { if (A.length < 4) return; const c = climb(Math.min(A[0].v, M[0].v), 0); if (steepest(c) <= t.typ * 2 + 1e-6) opt('catch', 'Catch up', c, o => `Start again at ${t.fmt(c.get(A[0]).v)} and climb a little faster. ${reach(o)}`); };
  const ease = () => {
    const from = t.last?.g ?? lastV; if (from == null || !(M.length > 1 || gap >= 14)) return;
    const s0 = Math.min(A[0].v, Math.max(t.inc, rd(t, from * (gap >= 28 ? .8 : .9)))); if (s0 >= A[0].v) return;
    opt('ease', 'Step back and rebuild', climb(s0, cap), o => { const back = A.find(s => !o.set.has(s)); return `Restart at ${t.fmt(s0)}, then add up to ${t.fmt(cap).replace(/^\+/, '')} at a time${back ? ` until you’re back on the plan on ${short(back.date)}` : ''}. ${reach(o)}`; });
  };
  if (!out.need) { keep(nextSay); repeat(); return out; }
  if (M.length > 1 || gap >= 21) { ease(); repeat(); } else { swap(); repeat(); }
  catchUp(); keep(nextSay);
  return out;
}
export function adviseUp(t) {
  const s = t.ahead; if (!s) return null;
  const F = t.steps.filter(x => x.status == 'planned' && x.v != null && !x.easy && !x.taper), d = Math.max(t.inc, Math.min(t.inc * 2, rd(t, (s.g ?? s.v) - s.v) || t.inc)); if (!F.length) return null;
  const set = new Map(F.map(x => [x, asValue(t, x, rd(t, x.v + d))])), top = F.reduce((a, x) => (x.v > a.v ? x : a));
  return { t, need: false, why: `${s.gtxt || t.fmt(s.g)} on ${day(s.date)}, against ${s.txt}.`, missed: [s], next: F[0], options: [
    { id: 'raise', name: `Move the rest up ${t.fmt(d).replace(/^\+/, '')}`, set, end: { v: rd(t, top.v + d), date: top.date }, was: { v: top.v, date: top.date }, say: `Reaches ${t.fmt(rd(t, top.v + d))} instead of ${t.fmt(top.v)}.`, first: F[0] },
    { id: 'keep', name: 'Leave the plan as it is', set: new Map(), end: { v: top.v, date: top.date }, was: { v: top.v, date: top.date }, say: `Next up is ${F[0].txt} on ${day(F[0].date)}.` }] };
}

// ---------- changing the plan ----------
const undoable = (ws, fn) => {
  const was = [...new Set(ws)].map(w => clone(w)), wpWas = JSON.stringify(state.S.wp || null);
  fn(); state.save(); D.emit();
  return () => { for (const w of was) W.saveSoon(w); state.S.wp = JSON.parse(wpWas) || {}; state.save(); D.emit(); };
};
// put new sets in a workout, remembering the ones it was first planned with
function write(w, changes) {   // changes: [[item id, sets | segs, key]]
  const x = clone(W.byId(w.id) || w);
  for (const [id, rows, key] of changes) {
    const it = x.items.find(i => i.id == id); if (!it) continue;
    const first = it.plan0 || { [key]: it[key] || [] };
    it[key] = rows; if (JSON.stringify(first[key]) == JSON.stringify(rows)) delete it.plan0; else it.plan0 = first;
  }
  W.saveSoon(x);
}
const changesFor = (s, n) => s.its.map((it, i) => [it.id, n.items[i], RK(s.cardio)]);
const settle = (t, l) => { for (const s of l) wp().seen[`${s.w.id}:${t.ex}`] = 1; };
const note = (plan, t, date, how, say) => { const l = wp().log; l.push({ id: D.uid(), at: new Date().toISOString(), plan: plan?.id, key: t?.key, date, how, say }); if (l.length > 120) wp().log = l.slice(-120); };
// Carry out one or more chosen options: [{ t, option, missed }]. Returns the undo.
export function apply(plan, picks) {
  const ws = picks.flatMap(p => [...p.option.set.keys()].map(s => s.w));
  return undoable(ws, () => {
    const by = new Map();
    for (const { t, option, missed = [] } of picks) {
      for (const [s, n] of option.set) { if (!by.has(s.w)) by.set(s.w, []); by.get(s.w).push(...changesFor(s, n)); }
      settle(t, missed);
      if (option.id != 'keep') note(plan, t, missed.at(-1)?.date || option.first?.date || Dt.today(), option.id, `${t.name}: ${option.say}`);
    }
    for (const [w, ch] of by) write(w, ch);
  });
}
// Change the numbers of single steps by hand: [{ t, s, rows }]
export function adjust(plan, list, extra = []) {
  const picks = extra.filter(p => p.option.set.size), ws = [...list.map(x => x.s.w), ...picks.flatMap(p => [...p.option.set.keys()].map(s => s.w))];
  return undoable(ws, () => {
    const by = new Map(), add = (s, n) => { if (!by.has(s.w)) by.set(s.w, []); by.get(s.w).push(...changesFor(s, n)); };
    for (const { t, s, rows } of list) { add(s, asRows(t, s, rows)); note(plan, t, s.date, 'adjust', `${t.name}: ${day(s.date)} changed from ${s.txt} to ${textOf(s, rows)}.`); }
    for (const { t, option } of picks) { for (const [s, n] of option.set) add(s, n); note(plan, t, option.first?.date || Dt.today(), option.id, `${t.name}: ${option.say}`); }
    for (const [w, ch] of by) write(w, ch);
  });
}
// Put every remaining step of a progression back to its first numbers
export function restore(plan, t) {
  const l = t.steps.filter(s => s.status == 'planned' && s.orig);
  return undoable(l.map(s => s.w), () => { for (const s of l) write(s.w, s.its.filter(i => i.plan0).map(i => [i.id, i.plan0[RK(s.cardio)], RK(s.cardio)])); note(plan, t, Dt.today(), 'restore', `${t.name}: back to the original numbers.`); });
}

// ---------- a day that isn't happening, or already did ----------
const rowsLeft = it => ![...(it.actual?.sets || []), ...(it.actual?.segs || [])].some(a => a.done);
export const isSkipped = w => w.items.length > 0 && w.items.every(i => i.status == 'skipped');
export function skip(w, on = true) {
  return undoable([w], () => { const x = clone(w); for (const i of x.items) { if (on && rowsLeft(i)) i.status = 'skipped'; else if (!on && i.status == 'skipped') i.status = null; } if (on && isSkipped(x)) { x.completed = false; x.completed_at = null; } W.saveSoon(x); });
}
export function moveDay(ws, d) {
  return undoable(ws, () => { for (const w of ws) W.saveSoon({ ...clone(w), date: d, sort: undefined }); });
}
// Checking a workout off means it went as planned: fill in the log from the plan
const asPlanned = (w, it) => {
  if (it.sets?.length) return { sets: it.sets.map(s => ({ reps: num(s.reps), weight: num(s.weight), bw: !!s.bw, hold: num(s.hold), done: true })) };
  if (it.segs?.length) return { segs: it.segs.map(s => ({ dist: num(s.dist), time: s.time || '', pace: s.pace || '', zone: s.zone || '', done: true })) };
  return null;
};
export function checkOff(w, on = true) {
  const x = clone(w);
  if (on) {
    for (const it of x.items) if (it.status != 'skipped' && rowsLeft(it)) { const a = asPlanned(x, it); if (a) it.actual = { ...it.actual, ...a }; }
    if (x.is_circuit && x.rounds && x.rounds_done == null) x.rounds_done = x.rounds;
    x.completed = true; x.completed_at = new Date().toISOString();
  } else {
    // only take the log back out where it is exactly what checking off put in
    for (const it of x.items) { const a = asPlanned(x, it); if (a && JSON.stringify(it.actual && { ...(it.actual.sets ? { sets: it.actual.sets } : { segs: it.actual.segs }) }) == JSON.stringify(a)) delete it.actual; }
    x.completed = false; x.completed_at = null;
  }
  W.saveSoon(x); return x;
}

// ---------- goals ----------
const paceSec = p => { const m = String(p || '').match(/(\d+):(\d\d)/); return m ? +m[1] * 60 + +m[2] : null; };
export const mmss = v => `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}`;
export const GOALS = { lift: 'A weight', reps: 'Reps', dist: 'A distance', time: 'A length of time', pace: 'A pace', body: 'Body weight', event: 'An event', free: 'Anything else' };
const hmText = v => { const m = Math.round(v); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
export const goalFmt = (g, v) => v == null ? '' : ({ lift: `${v} lb`, reps: `${v} reps`, dist: `${+(+v).toFixed(2)} mi`, time: hmText(v), pace: `${mmss(v)}/mi`, body: `${v} lb` }[g.kind] || '');
// the number a set of rows scores for a goal
const scores = {
  lift: (g, r) => max(r.filter(s => num(s.weight) > 0 && (num(s.rmax) || num(s.reps) || 0) >= (g.reps || 1)).map(s => num(s.weight))),
  reps: (g, r) => max(r.map(s => num(s.rmax) || num(s.reps)).filter(Boolean)),
  dist: (g, r) => sum(r.map(s => num(s.dist)).filter(Boolean)),
  time: (g, r) => sum(r.map(s => minutes(s.time)).filter(Boolean)),
  pace: (g, r) => { const p = r.filter(s => (num(s.dist) || 0) >= (g.reps || 0)).map(s => paceSec(s.pace)).filter(Boolean); return p.length ? Math.min(...p) : null; },
};
// Where a goal stands: { now, from, pct, hit, plan: { v, date } when the plan gets there, on }
export function goalState(g, plan, body = []) {
  if (g.done) return { pct: 1, hit: true };
  if (g.kind == 'free') return { pct: 0 };
  if (g.kind == 'event') { const l = workoutsIn(plan), td = Dt.today(), n = l.filter(w => w.date < td || w.completed); return { pct: l.length ? l.filter(w => w.completed).length / l.length : 0, doneN: l.filter(w => w.completed).length, all: l.length, due: n.length }; }
  if (g.kind == 'body') {
    const now = [...body].reverse().find(d => d.weight)?.weight ?? null, from = g.start ?? now, hit = now != null && (g.target < from ? now <= g.target : now >= g.target);
    return { now, from, hit, pct: now == null || from == g.target ? 0 : Math.max(0, Math.min(1, (now - from) / (g.target - from))) };
  }
  const f = scores[g.kind], low = g.kind == 'pace', better = (a, b) => (low ? a < b : a > b), l = (sessions(plan.person || 'me').get(g.ex) || []).map(step);
  let now = null, from = null, at = null;
  for (const s of l) {
    if (s.did) { const v = f(g, s.did); if (v != null) { if (now == null || better(v, now)) now = v; if (s.date < plan.start && (from == null || better(v, from))) from = v; } }
    else if (s.status == 'planned') { const v = f(g, s.rows); if (v != null && (low ? v <= g.target : v >= g.target) && !at) at = { v, date: s.date }; }
  }
  from = g.start ?? from ?? f(g, l.find(s => s.date >= plan.start && s.rows.length)?.rows || []) ?? now;
  const hit = now != null && (low ? now <= g.target : now >= g.target), best = l.filter(s => s.status == 'planned').map(s => ({ v: f(g, s.rows), date: s.date })).filter(x => x.v != null).reduce((a, x) => (!a || better(x.v, a.v) ? x : a), null);
  return { now, from, hit, pct: hit ? 1 : now == null || from == g.target ? 0 : Math.max(0, Math.min(1, (now - from) / (g.target - from))), plan: at, peak: best, on: !!at && (!g.by || at.date <= g.by) };
}
export const goalTitle = g => g.title || (g.kind == 'event' ? 'Event' : g.kind == 'body' ? `Body weight ${g.target} lb` : `${X.byId(g.ex)?.name || 'Exercise'} ${g.kind == 'lift' && g.reps > 1 ? `${g.reps} × ` : ''}${goalFmt(g, g.target)}`);
export function saveGoal(plan, g) { const l = (plan.goals ||= []), i = l.findIndex(x => x.id == g.id); if (i < 0) l.push({ id: D.uid(), ...g }); else l[i] = g; state.save(); }
export function removeGoal(plan, id) { plan.goals = (plan.goals || []).filter(g => g.id != id); state.save(); }
// The goals the plan is already heading for
export function goalIdeas(plan, ts = tracks(plan)) {
  const have = new Set((plan.goals || []).map(g => g.ex + g.kind)), kind = { weight: 'lift', added: 'lift', reps: 'reps', bwreps: 'reps', miles: 'dist', time: 'time' };
  return ts.filter(t => !t.steady && t.e.category != 'Rehab' && kind[t.k] && t.peak && t.peak.v > (t.start?.v || 0) && !have.has(t.ex + kind[t.k])).slice(0, 8).map(t => {
    const top = t.peak.rows.filter(r => t.k == 'weight' || t.k == 'added' ? num(r.weight) == t.peak.v : true)[0];
    return { kind: kind[t.k], ex: t.ex, target: t.peak.v, reps: kind[t.k] == 'lift' ? num(top?.reps) || 1 : undefined, by: t.peak.date, start: t.before?.g ?? t.start?.v, title: t.name + (kind[t.k] == 'lift' ? ` ${num(top?.reps) || 1} × ${t.fmt(t.peak.v)}` : ` ${t.fmt(t.peak.v)}`) };
  });
}

// ---------- the week and the handover ----------
export function weeks(plan) {
  const td = Dt.today(), l = workoutsIn(plan), n = weeksOf(plan), first = Dt.mondayOf(plan.start), ts = tracks(plan), easy = new Map();
  for (const t of ts) if (!t.steady) for (const s of t.steps) if (s.v != null) { const k = Dt.mondayOf(s.date), e = easy.get(k) || [0, 0]; e[s.easy ? 0 : 1]++; easy.set(k, e); }
  return Array.from({ length: n }, (_, i) => {
    const d = Dt.addDays(first, i * 7), z = Dt.addDays(d, 6), ws = l.filter(w => w.date >= d && w.date <= z), e = easy.get(d);
    return { n: i + 1, d, ws, now: td >= d && td <= z, easy: !!e && e[0] >= 2 && e[0] >= (e[0] + e[1]) * .25 };
  });
}
export const wstate = w => (w.completed || (w.date < Dt.today() && w.items.some(i => !rowsLeft(i))) ? 'done' : isSkipped(w) ? 'skipped' : w.date < Dt.today() ? 'missed' : 'planned');
export function score(plan) {
  const td = Dt.today(), l = workoutsIn(plan), due = l.filter(w => w.date < td || wstate(w) == 'done');
  return { all: l.length, due: due.length, done: due.filter(w => wstate(w) == 'done').length, missed: due.filter(w => ['missed', 'skipped'].includes(wstate(w))).length };
}
// How one plan hands over to the next: what carries on, what starts, what stops
export function handover(a, b) {
  const A = tracks(a, { all: true }).filter(t => t.e.category != 'Rehab'), B = tracks(b, { all: true }).filter(t => t.e.category != 'Rehab'), id = t => `${t.ex}|${t.k}|${t.sub}`;
  const on = [], fresh = [], stop = [];
  for (const t of B) {
    const o = A.find(x => x.key == t.key) || A.find(x => id(x) == id(t));
    if (!o) { if (!fresh.some(x => x.ex == t.ex)) fresh.push(t); continue; }
    const from = o.peak?.v ?? o.last?.g, to = t.start?.v; if (from == null || to == null || on.some(x => id(x.b) == id(t))) continue;
    on.push({ a: o, b: t, from, to, big: to - from > Math.max(o.typ * 2, from * .06) });
  }
  for (const t of A) if (!B.some(x => x.ex == t.ex) && !stop.some(x => x.ex == t.ex)) stop.push(t);
  return { on, fresh, stop };
}

// ---------- shaping a progression by hand ----------
export const planFor = w => plans(W.personOf(w)).find(p => w.date >= p.start && w.date <= p.end) || null;
// A workout outside any plan still has the weeks around it to go by
export const planAround = w => planFor(w) || { id: null, person: W.personOf(w), start: Dt.addDays(w.date, -70), end: Dt.addDays(w.date, 70), tracks: {}, goals: [] };
export const isSettled = w => !!seen()[w.id];
export const settleDays = l => { for (const w of l) wp().seen[w.id] = 1; state.save(); };
export const settleTracks = (t, steps) => { settle(t, steps); state.save(); };
const scheme = (t, v, sets, reps, rmax) => Array.from({ length: Math.max(1, Math.min(20, sets)) }, () => ({ reps: t.k == 'hold' ? null : t.k == 'reps' || t.k == 'bwreps' ? v : reps || null, rmax: rmax > reps ? rmax : null, weight: t.k == 'weight' || t.k == 'added' ? v : null, wmax: null, bw: t.k == 'added' || t.k == 'bwreps' || !!t.bw, hold: t.k == 'hold' ? v : null }));
// Numbers from a simple rule: start at `from`, add `step` every `every` times, stop at `cap`,
// and every `easy`th time go easy at `share` of the weight ('keep' leaves easy weeks where they are).
export function rule(t, F, o) {
  const set = new Map(); let h = 0;
  F.forEach((s, i) => {
    const easy = o.easy == 'keep' ? s.easy || s.taper : +o.easy > 1 && (i + 1) % +o.easy == 0, raw = o.from + o.step * Math.floor(h / Math.max(1, o.every || 1)), lvl = o.cap ? (o.step < 0 ? Math.max(o.cap, raw) : Math.min(o.cap, raw)) : raw;
    const v = Math.max(t.inc, rd(t, easy ? lvl * (o.share || .85) : lvl)); if (!easy) h++;
    set.set(s, asRows(t, s, o.sets ? scheme(t, v, o.sets, o.reps, o.rmax) : s.rows.length ? toValue(s.rows, t, v) : freshRows(t, v)));
  });
  return set;
}
const freshRows = (t, v) => (t.cardio ? [{ dist: t.k == 'miles' ? v : null, dmax: null, time: t.k == 'time' ? likeTime(v, '1hr 30min') : '', pace: '', zone: '' }] : scheme(t, v, 3, 5));
export const applyRule = (plan, t, set, say) => apply(plan, [{ t, option: { id: 'rule', set, say, first: [...set.keys()][0] }, missed: [] }]);
// A new progression: an exercise added to workouts already in the plan, or given a day of its own.
// on: { titles: [workout title] } or { days: [0-6], name }
export function newTrack(plan, { ex, k, on }) {
  const e = X.byId(ex), td = Dt.today(), from = plan.start > td ? plan.start : td, cardio = ['Run', 'Bike'].includes(e.category), steps = [];
  if (on.titles) for (const w of workoutsIn(plan)) { if (w.date >= from && !w.completed && on.titles.includes(titleKey(w)) && !w.items.some(i => i.ex == ex)) steps.push({ w, date: w.date }); }
  else for (let d = from; d <= plan.end; d = Dt.addDays(d, 1)) if (on.days.includes(D.dow(d))) steps.push({ w: null, date: d });
  const it = () => ({ id: crypto.randomUUID(), ex, sets: [], segs: [], note: '' }), key = [ex, k].join('|');
  const F = steps.map(s => ({ ...s, ex, cardio, its: [it()], rows: [], orig: null, did: null, status: 'planned', v: null }));
  return { key, ex, e, k, sub: '', base: e.name, name: e.name, cardio, unit: KIND[k].unit, fmt: KIND[k].fmt, cat: e.category, inc: { weight: 5, added: 5, miles: .5, time: 5, hold: 5 }[k] || 1, typ: 5, steps: F, done: [], steady: false };
}
export function addTrack(plan, t, set, name, say) {
  const old = [...set.keys()].filter(s => s.w).map(s => s.w), fresh = [];
  const back = undoable(old, () => {
    for (const [s, n] of set) {
      const item = { ...s.its[0], [RK(t.cardio)]: n.rows };
      if (s.w) { const w = clone(W.byId(s.w.id)); w.items.push(item); W.saveSoon(w); }
      else { const w = W.saveSoon({ id: crypto.randomUUID(), date: s.date, name: name || t.name, items: [item], person: plan.person || 'me', source: 'plan' }); fresh.push(w.id); }
    }
    note(plan, t, [...set.keys()][0]?.date, 'new', say);
  });
  return () => { back(); for (const id of fresh) W.remove(id).catch(() => {}); };
}
export const titles = plan => {
  const td = Dt.today(), m = new Map();
  for (const w of workoutsIn(plan)) if (w.date >= td && !w.completed) { const k = titleKey(w); if (!m.has(k)) m.set(k, { k, name: W.title(w), n: 0, days: new Set() }); const x = m.get(k); x.n++; x.days.add(D.dow(w.date)); }
  return [...m.values()].sort((a, b) => b.n - a.n);
};
