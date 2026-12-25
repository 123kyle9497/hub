// The workout plan: what you're working toward, how each lift and run climbs, and what to do when a day doesn't go
// as planned. The workouts in the calendar are the plan. This file reads the progressions out of them, so nothing is
// kept twice and a change made anywhere shows up here.
//
// S.wp: { plans: [{ id, person, name, start, end, focus, notes, created, auto,       // auto = read from the calendar, not checked yet
//                   goals: [{ id, kind, title, ex, target, reps, sets, added, of, by, event, start, note, done, doneAt }],
//                   tracks: { key: { name, note, hide } } }],
//         log:  [{ id, at, plan, key, date, how, say }],                              // changes made to the plan
//         seen: { '<workout>:<exercise>': 1 } }                                       // misses already dealt with
// A goal's kind: lift | reps | dist | time | pace | body | event | free. sets = how many sets have to get there (missing = 1),
// added = the weight is on top of your own, of = what it's called when that isn't the exercise (Long run)
// An exercise whose numbers were changed keeps the ones it started with in item.plan0 = { sets | segs }.
import * as state from './state.js';
import { configured } from './db.js';
import * as Dt from './dates.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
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
const LIFTS = new Set(['weight', 'added']), REPS = new Set(['reps', 'bwreps']);
// a number left blank while logging counts as the planned one; j is which set it was
const filled = s => s.act.map((a, j) => { const p = s.plan[j] || {}; return { ...a, j, reps: a.reps ?? p.reps, weight: a.weight ?? p.weight, hold: a.hold ?? p.hold, bw: a.bw ?? p.bw, dist: a.dist ?? p.dist, time: a.time || p.time, pace: a.pace || p.pace, zone: a.zone || p.zone }; }).filter(a => a.done);
// how far under the plan a session came, as a share of the planned work
const work = r => (num(r.reps) || 0) * (num(r.weight) > 0 ? num(r.weight) : 1);
function shortBy(rows, did, cardio) {
  const f = cardio ? l => sum(l.map(r => num(r.dist)).filter(Boolean)) : l => sum(l.map(work).filter(Boolean)) || sum(l.map(r => num(r.hold)).filter(Boolean));
  const a = f(rows), b = f(did || []); return a ? Math.max(0, 1 - (b || 0) / a) : did?.length < rows.length ? .3 : 0;
}
function step(s) {
  const key = RK(s.cardio), its = s.w.items.filter(i => i.ex == s.ex && !i.unplanned), rows = its.flatMap(i => i[key] || []);
  const did = s.status == 'done' ? filled(s) : null;
  return { w: s.w, ex: s.ex, date: s.date, wk: Dt.mondayOf(s.date), cardio: s.cardio, its, rows, orig: its.some(i => i.plan0) ? its.flatMap(i => (i.plan0 || i)[key] || []) : null, did,
    status: s.status, result: s.result, short: s.result == 'below' ? shortBy(rows, did, s.cardio) : 0 };
}
const has = (k, s) => val(k, s.rows) || (s.did && !s.rows.length && val(k, s.did));
const vals = (k, l) => l.map(s => val(k, s.rows)?.v).filter(v => v != null);
const flat = v => v.every(x => x == v[0]);
const avg = l => (l.length ? sum(l) / l.length : null);
const best = (l, f) => l.reduce((a, s) => (!a || f(s) > f(a) + 1e-9 ? s : a), null);
const spread = rows => { const p = rows.map(r => String(r.pace || '').match(/(\d+):(\d\d)/)).filter(Boolean).map(m => +m[1] * 60 + +m[2]); return p.length > 1 ? Math.max(...p) - Math.min(...p) : 0; };
const total = (rows, f) => sum((rows || []).map(f).filter(Boolean)) || 0;
const textOf = (s, rows) => (s.cardio ? W.segsText(rows) : W.setsText(rows, s.w?.is_circuit));
export const isMain = s => !s.easy && !s.taper;

// The progressions inside one exercise: [kind, name, steps]
const commonTitle = l => { const n = new Map(); for (const s of l) { const t = W.title(s.w); n.set(t, (n.get(t) || 0) + 1); } return [...n].sort((a, b) => b[1] - a[1])[0] || [null, 0]; };
function lanesOf(e, l) {
  const rows = s => (s.rows.length ? s.rows : s.did || []), long = s => /\blong\b/i.test(W.title(s.w));
  // an exercise that is only called Run or Ride goes by the name of the workout it mostly turns up in
  const plain = /^(?:run|running|easy run|ride|riding|bike|biking|bike ride|cycling)$/i.test(e.name.trim()), named = (x, o) => { const [t, n] = commonTitle(x); return plain && n >= x.length * .6 ? t : o; };
  if (e.category == 'Run') {
    const by = { long: [], hard: [], fast: [], miles: [] };
    for (const s of l) { const r = rows(s), mi = total(r, x => num(x.dist)); by[long(s) ? 'long' : val('hard', r) ? 'hard' : val('fast', r) && spread(r) > 30 ? 'fast' : mi >= LONG ? 'long' : 'miles'].push(s); }
    return [['miles', 'Long run', by.long, 'long'], ['hard', named(by.hard, plain ? 'Intervals' : e.name), by.hard], ['fast', named(by.fast, plain ? 'Tempo run' : e.name), by.fast], ['miles', by.long.length || by.fast.length || by.hard.length ? 'Easy runs' : e.name, by.miles]];
  }
  if (e.category == 'Bike') {
    const k = l.filter(s => has('time', s)).length >= l.filter(s => has('miles', s)).length ? 'time' : 'miles';
    const far = l.filter(s => long(s) || total(rows(s), x => minutes(x.time)) >= LONG_RIDE), rest = l.filter(s => !far.includes(s));
    return [[k, 'Long ride', far, 'long'], [k, named(rest, e.name), rest]];
  }
  const added = l.filter(s => has('added', s)), bare = l.filter(s => !added.includes(s) && has('bwreps', s));
  if (added.length) return [['added', bare.length > 2 ? `${e.name}, weighted` : e.name, added], ['bwreps', `${e.name}, bodyweight`, bare]];
  const w = l.filter(s => has('weight', s)), r = l.filter(s => has('reps', s)), h = l.filter(s => has('hold', s));
  if (w.length > 1 && !flat(vals('weight', w))) return [['weight', e.name, w]];
  if (r.length > 1 && !flat(vals('reps', r))) return [['reps', e.name, r]];
  if (h.length > 1 && h.length >= r.length) return [['hold', e.name, h]];
  return [[w.length >= r.length ? 'weight' : 'reps', e.name, w.length >= r.length ? w : r]];
}
// The same exercise in different workouts can be several progressions: a heavy day and a light day, a morning and an
// evening session. It is split by workout, or by weekday, where both turn up in the same weeks or where each climbs
// steadily on its own but not together. Returns [[name, steps, by workout?]].
function byDay(l, k) {
  const wk = new Set(l.map(s => s.wk)).size; if (wk < 3) return null;
  const rough = x => { const v = vals(k, x); return v.slice(1).reduce((n, y, i) => n + Math.abs(y - v[i]), 0); }, often = l.length >= wk * 1.5;
  for (const [f, title] of [[s => W.title(s.w), true], [s => Dt.fmt(s.date, { weekday: 'long' }), false]]) {
    const g = new Map(); for (const s of l) { const n = f(s); if (!g.has(n)) g.set(n, []); g.get(n).push(s); }
    const big = [...g].filter(([, x]) => x.length >= Math.max(3, wk * (often ? .4 : .25))), n = big.reduce((a, [, x]) => a + x.length, 0);
    if (big.length < 2 || big.length > 4 || n < l.length * .85) continue;
    const weeks = big.map(([, x]) => new Set(x.map(s => s.wk))), both = [...weeks[0]].filter(d => weeks.slice(1).some(w => w.has(d))).length;
    if (!often && both < 3 && !(rough(l) > 0 && big.reduce((a, [, x]) => a + rough(x), 0) < rough(l) * .5)) continue;
    const rest = l.filter(s => !big.some(([, x]) => x.includes(s))), [t, c] = commonTitle(rest);
    return [...big.map(([d, x]) => [d, x, title]), ...(rest.length ? [[title && c == rest.length ? t : 'other days', rest, title && c == rest.length]] : [])];
  }
  return null;
}

// Everything that progresses in a plan. The list also says which weeks are light ones (.light) and what the plan calls them (.word).
export function tracks(plan, { all = false } = {}) {
  const lanes = [], person = plan.person || 'me', map = sessions(person), ws = workoutsIn(plan), said = new Set(ws.filter(w => LIGHT.test(w.notes || '') || w.items.some(i => LIGHT.test(i.note || ''))).map(w => Dt.mondayOf(w.date)));
  for (const [ex, l] of map) {
    const e = X.byId(ex); if (!e) continue;
    const mine = l.filter(s => s.date >= plan.start && s.date <= plan.end); if (!mine.length) continue;
    const cardio = ['Run', 'Bike'].includes(e.category), old = lanesOf(e, l.filter(s => s.date < plan.start).map(step));
    for (const [k, name, st, sub = ''] of lanesOf(e, mine.map(step))) {
      if (!st.length) continue;
      const before = old.find(x => x[0] == k && (x[3] || '') == sub)?.[2] || [];
      const add = (steps, day, title) => { const t = prepare({ key: [ex, k, sub, day ? day.toLowerCase() : ''].join('|').replace(/\|+$/, ''), ex, e, k, sub, cardio, cat: e.category, base: name, name: !day ? name : cardio && title ? day : `${name}, ${day}`, steps, earlier: before }, plan, said); if (t) lanes.push(t); };
      const days = byDay(st, k); if (days) days.forEach(([d, x, title]) => add(x, d, title)); else add(st);
    }
  }
  const light = lightWeeks(said, lanes), word = ws.some(w => /catch-?up/i.test(w.notes || '') || w.items.some(i => /catch-?up/i.test(i.note || ''))) ? 'catch-up week' : 'easy week';
  for (const t of lanes) { t.word = word; finish(t, light); }
  const o = t => (t.steady ? 1000 : 0) + (t.cat == 'Rehab' ? 500 : 0) + (pinRank(t.base) < 0 ? 100 : pinRank(t.base));
  return Object.assign(lanes.filter(t => all || !t.hide).sort((a, b) => o(a) - o(b) || b.steps.length - a.steps.length), { light, word });
}
export const track = (plan, key) => tracks(plan, { all: true }).find(t => t.key == key) || null;

// The sets behind a progression's number, and the reps in them
const repsOf = (k, rows) => { const w = LIFTS.has(k) ? val(k, rows)?.v : null; return (rows || []).filter(r => (w != null ? num(r.weight) == w : k != 'bwreps' || (r.bw && !(num(r.weight) > 0)))).map(r => num(r.reps)).filter(r => r > 0); };
const repsSay = l => (flat(l) ? `${l[0]}` : l.length <= 4 ? l.join(', ') : `${Math.min(...l)}–${Math.max(...l)}`);
// How far along a set of numbers is, as one number. Weight counts first and reps fill the space up to the next weight,
// so 8 at 100 comes after 7 at 100 and before 6 at 110. Reps without weight are the average of the sets.
function ladder(k, st) {
  if (REPS.has(k)) return rows => avg(repsOf(k, rows));
  if (!LIFTS.has(k)) return rows => val(k, rows)?.v ?? null;
  const by = new Map();
  for (const s of st) if (s.v != null && isMain(s)) { const r = avg(repsOf(k, s.rows)); if (r == null) continue; const x = by.get(s.v) || [r, r]; by.set(s.v, [Math.min(x[0], r), Math.max(x[1], r)]); }
  const lv = [...by].sort((a, b) => a[0] - b[0]), gaps = lv.slice(1).map((x, i) => x[0] - lv[i][0]).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] || 5;
  return rows => {
    const v = val(k, rows)?.v ?? null, r = avg(repsOf(k, rows)); if (v == null || r == null || !lv.length) return v;
    const [lo, hi] = lv[Math.max(0, lv.findLastIndex(x => x[0] <= v))][1], up = lv.find(x => x[0] > v), gap = up ? Math.min(up[0] - v, usual * 2) : usual;
    return v + gap * Math.max(-.9, Math.min(.9, (r - lo) / (hi - lo + 1)));
  };
}
// Sets that come first and stay the same while the working weight climbs are a warm-up: how many there are
function warmUp(t) {
  const l = t.steps.filter(s => s.v != null && s.rows.length > 1), n = new Map(); if (!LIFTS.has(t.k) || flat(l.map(s => s.v))) return 0;
  for (const s of l) { const i = s.rows.findIndex(r => num(r.weight) == s.v); if (i > 0) { const k = s.rows.slice(0, i).map(r => num(r.weight)).join(); n.set(k, (n.get(k) || 0) + 1); } }
  const [k, c] = [...n].sort((a, b) => b[1] - a[1])[0] || ['', 0]; return c >= Math.max(3, l.length * .6) ? k.split(',').length : 0;
}
const working = (t, rows) => { const v = t.warm && val(t.k, rows)?.v; return t.warm ? rows.filter((r, i) => (r.j ?? i) >= t.warm || !(num(r.weight) < v)) : rows; };
// the working sets in words, whatever else is in the workout: "2 × 6 @ 100"
export const setsSay = (t, s, rows) => val(t.k, rows)?.txt || textOf(s, working(t, rows));
// A progression's number in words: "100 lb × 6", "+10 lb × 5", "12 reps", "1h 30m"
function told(t, rows) { const v = val(t.k, rows)?.v, r = repsOf(t.k, rows); return v == null ? '' : LIFTS.has(t.k) ? t.fmt(v) + (t.dbl && r.length ? ` × ${repsSay(r)}` : '') : REPS.has(t.k) && !flat(r) ? `${repsSay(r)} reps` : t.fmt(v); }

function prepare(t, plan, said) {
  const set = plan.tracks?.[t.key] || {}, K = KIND[t.k];
  for (const s of t.steps) { const p = val(t.k, s.rows), g = val(t.k, s.did); s.v = s.q = p?.v ?? null; s.l = p?.l; s.g = g?.v ?? null; }
  t.steps = t.steps.filter(s => s.v != null || s.g != null); if (!t.steps.length) return null;
  t.name = set.name || t.name; t.note = set.note || ''; t.hide = !!set.hide; t.unit = K.unit; t.fmt = K.fmt; t.warm = warmUp(t);
  mark(t.steps, said); t.q = ladder(t.k, t.steps); for (const s of t.steps) s.q = t.q(s.rows);
  mark(t.steps, said); t.wave = wave(t, said);
  return t;
}
// The same few numbers over and over isn't a climb: reps that keep starting again (10, 12, 15, 10, 12, 15), or two sizes
// of the same session taking turns
function wave(t, light) {
  const l = t.steps.filter(s => s.q != null && !light.has(s.wk)), q = l.map(s => s.q), top = max(q), lo = q[0] + (top - q[0]) / 3; if (l.length < 4) return false;
  if (l.filter(s => s.easy).length > l.length / 3 && max(q.slice(0, Math.ceil(q.length / 2))) >= top * .97) return true;
  if (!REPS.has(t.k)) return false;
  let been = 0, below = 0, low = false; for (const v of q) { if (v >= top * .97) { if (been && below > 1 && low) return true; been++; below = 0; low = false; } else { below++; low ||= v <= lo; } } return false;
}
// The weeks that are meant to be light: the ones the notes call that, and the ones where most lifts drop and come back
const LIGHT = /\b(?:catch-?up|de-?load|recovery|easy|light|rest|race) week\b|\bweek after the race\b|\bin after the race\b/i, EASY = /(?:^|[.;]\s*)(?:easy|light|de-?load)\s*(?:$|[.,;])/i;
const noteEasy = s => !s.cardio && s.its.some(i => EASY.test(i.note || ''));
function lightWeeks(said, lanes) {
  const out = new Set(said), n = new Map(), climbs = lanes.filter(t => !t.wave && !flat(t.steps.map(s => s.q))), lifts = climbs.filter(t => !t.cardio);
  for (const t of lifts.length > 1 ? lifts : climbs) for (const s of t.steps) if (s.v != null) { const c = n.get(s.wk) || [0, 0]; if (s.easy) c[0]++; c[1]++; n.set(s.wk, c); }
  for (const [k, [e, all]] of n) if (e > 1 && e >= all * .5) out.add(k);
  return out;
}
// What each step is: an easy one drops and comes back (or falls in a light week), a taper drops and stays down.
// After a race or a break a progression can start over lower: that's a second climb, with a top of its own.
function mark(st, light) {
  const on = st.filter(s => s.q != null), low = s => light?.has(s.wk) || (light && noteEasy(s)); let top = null, n = 0;
  for (const s of st) { s.easy = s.taper = false; s.climb = null; }
  on.forEach((s, i) => {
    const rest = on.slice(i + 1), q = s.q; s.climb = n;
    if (top == null) { const nx = rest.find(x => !low(x)); if (low(s) && nx && q < nx.q * (s.cardio ? .8 : 1)) s.easy = true; else top = q; return; }
    if (low(s) && q < top) { s.easy = true; return; }
    if (q < top * .94) {
      if (rest.filter(x => !low(x)).slice(0, 3).some(x => x.q >= top * .97)) { s.easy = true; return; }
      let up = 0, m = q; for (const x of rest) if (x.q > m) { up++; m = x.q; }
      if (up > 1) { s.climb = ++n; top = q; return; }
      if (i > on.length * .5 && !rest.some(x => x.q >= top * .97)) { s.taper = true; return; }
    }
    top = Math.max(top, q);
  });
  let c = 0; for (const s of st) s.climb = c = s.climb ?? c;
}
function finish(t, light) {
  mark(t.steps, light); t.wave = wave(t, light);
  const st = t.steps, pv = st.filter(s => s.v != null), on = pv.filter(isMain), reps = on.map(s => avg(repsOf(t.k, s.rows))).filter(r => r != null), up = on.slice(1).map((s, i) => (s.climb == on[i].climb ? s.v - on[i].v : 0)).filter(d => d > 0).sort((a, b) => a - b);
  t.dbl = LIFTS.has(t.k) && reps.length > 1 && !flat(reps); t.tell = rows => told(t, rows);
  for (const s of st) {
    s.gq = s.did ? t.q(s.did) : null; s.txt = setsSay(t, s, s.rows); s.gtxt = s.did ? setsSay(t, s, s.did) : ''; s.say = t.tell(s.rows); s.gsay = s.did ? t.tell(s.did) : '';
    const o = s.orig && JSON.stringify(s.orig) != JSON.stringify(s.rows); s.oq = o ? t.q(s.orig) : null; s.otxt = o ? setsSay(t, s, s.orig) : '';
  }
  t.inc = incOf(t.k, pv.map(s => s.v)); t.typ = up.length ? up[up.length >> 1] : t.inc;
  const qs = on.map(s => s.q), same = max(qs) - Math.min(...qs);
  t.steady = pv.length < 3 || t.wave || !(same > ({ time: 5, hard: 1 }[t.k] || 0));
  t.done = st.filter(s => s.status == 'done' && s.g != null); t.last = t.done.at(-1) || null; t.now = t.done.filter(s => !s.easy).at(-1) || t.last;
  const old = t.earlier.filter(s => s.did && val(t.k, s.did)).at(-1); t.before = old ? { date: old.date, g: val(t.k, old.did).v, gq: t.q(old.did), gsay: t.tell(old.did) } : null; delete t.earlier;
  t.next = st.find(s => s.status == 'planned') || null; t.changed = st.some(s => s.otxt);
  // the climb you're on: the one the next step belongs to
  const c = (on.find(s => s.status == 'planned') || on.at(-1))?.climb ?? 0, l = on.filter(s => s.climb == c), q = s => s.q;
  t.start = l[0] || pv[0] || null; t.peak = best(l, q); t.top = best(on, q); t.close = best(on.filter(s => s.climb == on.at(-1).climb), q); t.first = on[0] || pv[0] || null;
  const a = t.start?.q, z = t.peak?.q, got = max(t.done.filter(s => s.climb == c).map(s => s.gq));
  t.pct = z > a ? Math.max(0, Math.min(1, ((got ?? a) - a) / (z - a))) : t.done.length / st.length;
  t.count = [st.filter(s => s.status == 'done').length, st.length];
  t.trouble = t.steady ? null : trouble(t); t.ahead = t.steady ? null : ahead(t);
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
// the same sets, with the progression's number set to v (a warm-up stays as it is)
export function toValue(rows, t, v) {
  const r = clone(rows), was = val(t.k, rows)?.v; if (was == null || was == v) return r;
  const R = x => +(Math.round(x / t.inc) * t.inc).toFixed(2), d = v - was;
  if (LIFTS.has(t.k)) r.forEach((s, i) => {
    const w = num(s.weight); if (!(w > 0) || (i < (t.warm || 0) && w < was)) return;
    const x = w == was ? v : Math.max(t.inc, R(w * v / was)), m = num(s.wmax); s.weight = x > 0 ? x : null; s.wmax = m && x > 0 ? x + (m - w) : null;
  });
  else if (REPS.has(t.k)) for (const s of r) { if (num(s.reps)) s.reps = Math.max(1, num(s.reps) + d); if (num(s.rmax)) s.rmax = Math.max(1, num(s.rmax) + d); }
  else if (t.k == 'hold') for (const s of r) { if (num(s.hold)) s.hold = Math.max(5, num(s.hold) + d); }
  else if (t.k == 'miles') { const s = longest(r, x => num(x.dist)); if (num(s.dist)) { const x = Math.max(.25, num(s.dist) + d); if (num(s.dmax)) s.dmax = +(num(s.dmax) + d).toFixed(2); s.dist = +x.toFixed(2); if (s.time && !s.pace) s.time = ''; } }
  else if (t.k == 'fast') { const b = val('fast', rows).best, q = r.filter(s => { const m = String(s.pace || '').match(/(\d+):(\d\d)/); return m && num(s.dist) && +m[1] * 60 + +m[2] <= b + 30; }); q.forEach(s => { s.dist = +(num(s.dist) + d / q.length).toFixed(2); }); }
  else if (t.k == 'time') { const s = longest(r, x => minutes(x.time)); if (s?.time) s.time = likeTime(Math.max(5, minutes(s.time) + d), s.time); }
  else if (t.k == 'hard') { const q = r.filter(s => /^hard$/i.test(String(s.pace || '').trim())); q.forEach(s => { s.time = likeTime(Math.max(.5, minutes(s.time) + d / q.length), s.time); }); }
  return r;
}
const splitLike = (s, rows) => { let i = 0; return s.its.map((it, n) => { const k = (it[RK(s.cardio)] || []).length; const part = n == s.its.length - 1 ? rows.slice(i) : rows.slice(i, i + k); i += k; return part; }); };
// what a changed step would become: { v, q, say, rows, items: rows for each entry }
export const asRows = (t, s, rows, items) => ({ v: val(t.k, rows)?.v ?? s.v, q: t.q(rows) ?? s.q, say: t.tell(rows), rows, items: items || splitLike(s, rows) });
const asValue = (t, s, v) => asRows(t, s, toValue(s.rows, t, v));
const asStep = (t, s, src) => (s.its.length == src.its.length ? asRows(t, s, clone(src.rows), src.its.map(i => clone(i[RK(s.cardio)] || []))) : asValue(t, s, src.v));

// "10 of 12 reps at 140 lb", "6 of 8 mi"
export function fell(t, s) {
  const n = l => sum((l || []).map(r => num(r.reps)).filter(Boolean)) || 0, d = l => sum((l || []).map(r => num(r.dist)).filter(Boolean)) || 0;
  if (s.cardio && d(s.rows)) return `${+d(s.did).toFixed(2)} of ${+d(s.rows).toFixed(2)} mi`;
  if (!s.cardio && n(s.rows) && (s.g == s.v || !(s.g > 0))) return `${n(working(t, s.did))} of ${n(working(t, s.rows))} reps${LIFTS.has(t.k) ? ` at ${t.fmt(s.v)}` : ''}`;
  return `${s.gtxt} against ${s.txt}`;
}

// ---------- suggestions ----------
// What to do about the plan from here. Options come best first; `need` says whether anything has to change at all.
// One missed lift goes in the next light day and the rest carries on; two or more restart the block they were in; a missed
// run, ride or interval day is simply skipped, unless the next one would be a big jump.
//   missed: the steps that weren't done (or came up short), after: the date the change starts after,
//   to: a number the step on `after` was just set to by hand
export function advise(t, { missed = t.trouble || [], after = null, to = null, at = null } = {}) {
  const td = Dt.today(), F = t.steps.filter(s => s.status == 'planned' && s.v != null && s.date >= td && (!after || s.date > after) && !missed.includes(s) && s != at);
  // H: the real steps of this climb still ahead. A: up to the first time it tops out. all: up to the last time.
  const H = F.filter(s => isMain(s) && s.climb == F.find(isMain).climb), top = max(H.map(s => s.q)), tops = s => s.q >= top - 1e-9, A = H.slice(0, H.findIndex(tops) + 1), all = H.slice(0, H.findLastIndex(tops) + 1), peak = A.at(-1) || null;
  const before = t.steps.filter(s => s.status == 'done' && s.g != null && !missed.includes(s) && (!missed[0] || s.date < missed[0].date)), good = before.filter(s => !s.easy).at(-1) || before.at(-1), lastV = to ?? good?.g ?? t.before?.g ?? null;
  const held = s => s.easy && s.orig && t.q(s.orig) < s.q - 1e-9;   // a light day already given to something missed
  const M = missed.filter(s => isMain(s) || held(s)), out = { t, need: false, why: '', next: F[0] || null, options: [], missed, peak };
  const opt = (id, name, ch, say) => {
    const set = new Map([...ch].filter(([s, n]) => JSON.stringify(n.rows) != JSON.stringify(s.rows))), b = best(H, s => set.get(s)?.q ?? s.q), x = b && (set.get(b) || b);
    const o = { id, name, set, end: b && { v: x.v, q: x.q, say: x.say, date: b.date }, was: peak && { v: peak.v, q: peak.q, say: peak.say, date: peak.date } };
    o.say = say(o); o.first = F.find(s => set.has(s)); out.options.push(o); return o;
  };
  const reach = o => (!o.end ? '' : Math.abs(o.end.q - o.was.q) < 1e-6 ? (o.end.date == o.was.date ? `Still reaches ${o.end.say} on ${short(o.end.date)}.` : `Reaches ${o.end.say} on ${short(o.end.date)}, not ${short(o.was.date)}.`) : `Reaches ${o.end.say} instead of ${o.was.say}.`);
  // keep the easy weeks where they are, at the same share of the weight around them
  const withEasy = set => { let prev = null; for (const s of F) { if (s.taper) continue; if (!s.easy) { if (all.includes(s)) prev = s; continue; } if (peak && s.date > peak.date) break; if (prev && set.has(prev) && !held(s)) { const v = rd(t, s.v * set.get(prev).v / prev.v); if (v < s.v) set.set(s, asValue(t, s, v)); } } return set; };
  const shiftBy = l => { const src = [...l, ...all], set = new Map(); all.forEach((s, i) => set.set(s, asStep(t, s, src[i]))); return withEasy(set); };
  const climb = (from, viaCap) => {   // from a lower number back up to the plan: evenly by the peak, or by normal steps until it meets it
    const set = new Map(), n = A.length; let prev = null;
    for (let i = 0; i < n; i++) { const s = A[i]; let v = viaCap ? Math.min(s.v, i ? prev + viaCap : from) : i == n - 1 ? s.v : rd(t, s.v * (from / A[0].v + (1 - from / A[0].v) * (n > 1 ? i / (n - 1) : 1))); if (prev != null && !viaCap && v < prev && s.v >= A[i - 1].v) v = prev; set.set(s, asValue(t, s, v)); prev = v; }
    return withEasy(set);
  };
  const steepest = set => { let m = 0; A.forEach((s, i) => { if (i) m = Math.max(m, (set.get(s)?.v ?? s.v) - (set.get(A[i - 1])?.v ?? A[i - 1].v) - Math.max(0, s.v - A[i - 1].v - t.typ)); }); return m; };
  const cap = Math.max(t.inc, rd(t, t.typ * 1.5) || t.inc), jump = A[0] && lastV != null ? A[0].v - lastV : 0, gap = good && F[0] ? daysBetween(good.date, F[0].date) : 0, less = d => t.fmt(d).replace(/^\+/, '');
  const keep = say => opt('keep', 'Leave the plan as it is', [], () => say);
  const nextSay = A[0] ? `Next up is ${A[0].txt} on ${day(A[0].date)}${jump > 0 ? `, ${less(jump)} more than you last did` : ''}.` : 'There’s nothing more of this in the plan.';
  if (!F.length) { out.why = 'That was the last one in this plan.'; keep('There’s nothing left to change.'); return out; }

  if (to != null) {   // changed by hand
    const s = at, d = to - s.v; out.at = [s, asValue(t, s, to)]; out.why = `${day(s.date)} goes from ${t.fmt(s.v)} to ${t.fmt(to)}.`;
    if (!d || !A.length || !isMain(s)) { keep(nextSay); return out; }
    const all2 = v => new Map(H.map(x => [x, asValue(t, x, Math.max(t.inc, rd(t, x.v + v)))]));
    if (d < 0) {
      out.need = jump > limit(t, to);
      const c = climb(Math.min(A[0].v, rd(t, to + t.typ)), 0), ok = !t.dbl && A.length >= 3 && steepest(c) <= t.typ * 2;
      const O = [ok && ['catch', 'Work back up to the plan', c, o => `From ${o.set.get(A[0])?.say ?? A[0].say} on ${short(A[0].date)}, a little more each time. ${reach(o)}`],
        ['shift', 'Do this step next time instead', shiftBy([s]), o => `${s.txt} moves to ${day(A[0].date)} and the rest follows. ${reach(o)}`],
        ['lower', `Take the rest down ${less(-d)} too`, all2(d), reach]].filter(Boolean);
      if (!out.need) keep(nextSay); O.forEach(x => opt(...x)); if (out.need) keep(nextSay);
    } else {
      out.need = A[0].v <= to && !t.dbl;
      const raise = ['raise', `Take the rest up ${less(d)} too`, all2(d), reach];
      if (out.need) opt(...raise); keep(A[0].v <= to ? `Next up is ${A[0].txt} on ${day(A[0].date)}, which isn’t ${A[0].v < to ? 'as heavy as' : 'more than'} this.` : nextSay); if (!out.need) opt(...raise);
    }
    return out;
  }

  const lost = missed.at(-1), under = missed.filter(s => s.status == 'done');
  if (!M.length || !all.length) { out.why = M.length ? 'The peak is already behind you.' : 'It was an easy day, so nothing is lost.'; keep(nextSay); return out; }
  const one = M.length == 1, slight = one && lost.status == 'done' && lost.short < .08, blocks = t.steps.some(s => s.easy);
  // the light day that can take one missed lift: the next one, if it's near and still free
  const spare = !one ? null : t.cardio ? (F[0].easy && !held(F[0]) ? F[0] : null) : F.find(s => s.easy && !held(s) && daysBetween(lost.date, s.date) <= 42) || null;
  const jumpy = t.cardio ? lastV != null && jump > (one ? Math.max(limit(t, lastV), lastV * .35) : limit(t, lastV)) : lastV == null || jump > limit(t, lastV);
  out.need = !slight && (t.cardio ? jumpy : !!spare || !one || under.length > 0 || jumpy);
  out.why = slight ? `Only just short on ${day(lost.date)}: ${fell(t, lost)}.` : !one ? `${M.length} in a row off the plan since ${day(M[0].date)}.` : lost.status == 'done' ? `Came up short on ${day(lost.date)}: ${fell(t, lost)}.` : `${lost.txt} on ${day(lost.date)} ${lost.date >= td ? 'is skipped' : 'wasn’t done'}.`;
  const swap = () => {
    if (!spare) return; const m = M[0], on = all[0];
    opt('swap', t.cardio ? 'Do it next time' : t.word == 'easy week' ? 'Use the easy week' : `Do it in the ${t.word}`, new Map([[spare, asStep(t, spare, m)]]),
      () => (spare == F[0] && lost.status != 'done' ? `You’ve had the rest already, so do ${m.txt} on ${day(spare.date)} in place of the light day. Nothing else changes.` : spare == F[0] ? `Do ${m.txt} again on ${day(spare.date)} in place of the light day. Nothing else changes.` : `Carry on with ${on.txt} on ${day(on.date)}, then do ${m.txt} on ${day(spare.date)} in place of the light day.`));
  };
  const shift = () => opt('shift', one && lost.status == 'done' ? 'Repeat it next time' : 'Pick up where you left off', shiftBy(M), o => `${one ? `Do ${M[0].txt}` : `Start with ${M[0].txt}`} on ${day(all[0].date)}, then carry on from there. ${reach(o)}`);
  // back to the first step after the last light week
  const block = () => {
    const l = t.steps.filter(x => x.v != null), from = []; for (let j = l.indexOf(M[0]) - 1; j >= 0 && isMain(l[j]) && l[j].climb == M[0].climb; j--) from.unshift(l[j]);
    const o = opt('block', 'Restart the block', shiftBy([...from, ...M]), o => `Go back to ${(from[0] || M[0]).txt} on ${day(all[0].date)} and carry on from there. ${reach(o)}`); return from.length ? o : null;
  };
  const catchUp = () => { if (t.dbl || A.length < 4) return; const c = climb(Math.min(A[0].v, M[0].v), 0); if (steepest(c) <= t.typ * 2 + 1e-6) opt('catch', 'Catch up', c, o => `Start again at ${t.fmt(c.get(A[0]).v)} and climb a little faster. ${reach(o)}`); };
  const ease = () => {
    const from = t.last?.g ?? lastV; if (t.dbl || from == null || !(M.length > 1 || gap >= 14)) return;
    const s0 = Math.min(A[0].v, Math.max(t.inc, rd(t, from * (gap >= 28 ? .8 : .9)))); if (s0 >= A[0].v) return;
    opt('ease', 'Step back and rebuild', climb(s0, cap), o => { const back = A.find(s => !o.set.has(s)); return `Restart at ${t.fmt(s0)}, then add up to ${less(cap)} at a time${back ? ` until you’re back on the plan on ${short(back.date)}` : ''}. ${reach(o)}`; });
  };
  if (!out.need) { keep(nextSay); swap(); shift(); return out; }
  if (one) { swap(); if (gap >= 21 && !spare) ease(); shift(); }
  else if (under.length == M.length) { shift(); if (blocks) block(); }
  else if (blocks && !t.cardio) { if (block()) shift(); ease(); }
  else { ease(); shift(); }
  catchUp(); keep(nextSay);
  return out;
}
export function adviseUp(t) {
  const s = t.ahead; if (!s) return null;
  const F = t.steps.filter(x => x.status == 'planned' && x.v != null && isMain(x)), H = F.filter(x => x.climb == F[0].climb), d = Math.max(t.inc, Math.min(t.inc * 2, rd(t, (s.g ?? s.v) - s.v) || t.inc)); if (!H.length) return null;
  const top = best(H, x => x.q), was = { v: top.v, q: top.q, say: top.say, date: top.date }, up = new Map(H.map(x => [x, asValue(t, x, rd(t, x.v + d))])), more = t.fmt(d).replace(/^\+/, '');
  const O = [{ id: 'raise', name: `Move the rest up ${more}`, set: up, end: { ...up.get(top), date: top.date }, was, say: `Reaches ${up.get(top).say} instead of ${top.say}.`, first: H[0] }];
  // reps go up between the weights, so being ahead can also mean leaving a step out: straight to the first one that asks for more
  const n = H.indexOf(top), k = H.findIndex(x => x.q > H[0].q + 1e-9);
  if (t.dbl && k > 0 && n > k) { const set = new Map(H.slice(0, n - k + 1).map((x, i) => [x, asStep(t, x, H[i + k])]).filter(([x, y]) => JSON.stringify(x.rows) != JSON.stringify(y.rows))), z = H[n - k]; O.unshift({ id: 'skip', name: 'Skip a step', set, end: { v: top.v, q: top.q, say: top.say, date: z.date }, was, say: `${H[k].txt} next, then carry on from there. Reaches ${top.say} on ${short(z.date)}, not ${short(top.date)}.`, first: H[0] }); }
  O.push({ id: 'keep', name: 'Leave the plan as it is', set: new Map(), end: was, was, say: `Next up is ${H[0].txt} on ${day(H[0].date)}.` });
  return { t, need: false, why: `${s.gtxt || s.gsay} on ${day(s.date)}, against ${s.txt}.`, missed: [s], next: H[0], options: O };
}

// ---------- changing the plan ----------
// A copy of a workout to change. A page or a sheet can still hold it as it was before the last sync, so it's always taken from the list.
export const latest = w => clone(W.byId(w.id) || w);
const undoable = (ws, fn) => {
  const was = [...new Map(ws.map(w => [w.id, latest(w)])).values()], wpWas = JSON.stringify(state.S.wp || null);
  fn(); state.save(); D.emit();
  return () => { for (const w of was) W.saveSoon(w); state.S.wp = JSON.parse(wpWas) || {}; state.save(); D.emit(); };
};
// put new sets in a workout, remembering the ones it was first planned with
function write(w, changes) {   // changes: [[item id, sets | segs, key]]
  const x = latest(w);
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
    for (const { t, s, rows } of list) { add(s, asRows(t, s, rows)); note(plan, t, s.date, 'adjust', `${t.name}: ${day(s.date)} changed from ${s.txt} to ${setsSay(t, s, rows)}.`); }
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
  return undoable([w], () => { const x = latest(w); for (const i of x.items) { if (on && rowsLeft(i)) i.status = 'skipped'; else if (!on && i.status == 'skipped') i.status = null; } if (on && isSkipped(x)) { x.completed = false; x.completed_at = null; } W.saveSoon(x); });
}
export function moveDay(ws, d) {
  return undoable(ws, () => { for (const w of ws) W.saveSoon({ ...latest(w), date: d, sort: undefined }); });
}
// Checking a workout off means it went as planned: fill in the log from the plan
const asPlanned = (w, it) => {
  if (it.sets?.length) return { sets: it.sets.map(s => ({ reps: num(s.reps), weight: num(s.weight), bw: !!s.bw, hold: num(s.hold), done: true })) };
  if (it.segs?.length) return { segs: it.segs.map(s => ({ dist: num(s.dist), time: s.time || '', pace: s.pace || '', zone: s.zone || '', done: true })) };
  return null;
};
export function checkOff(w, on = true) {
  const x = latest(w);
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
export const goalFmt = (g, v) => v == null ? '' : ({ lift: `${g.added ? '+' : ''}${v} lb`, reps: `${v} reps`, dist: `${+(+v).toFixed(2)} mi`, time: hmText(v), pace: `${mmss(v)}/mi`, body: `${v} lb` }[g.kind] || '');
// the number a set of rows scores for a goal: the best that as many sets as it asks for got to
const nth = (g, l) => l.sort((a, b) => b - a)[(g.sets || 1) - 1] ?? null;
const scores = {
  lift: (g, r) => nth(g, r.filter(s => num(s.weight) > 0 && (num(s.rmax) || num(s.reps) || 0) >= (g.reps || 1)).map(s => num(s.weight))),
  reps: (g, r) => nth(g, r.map(s => num(s.rmax) || num(s.reps)).filter(Boolean)),
  dist: (g, r) => sum(r.map(s => num(s.dist)).filter(Boolean)),
  time: (g, r) => sum(r.map(s => minutes(s.time)).filter(Boolean)),
  pace: (g, r) => { const p = r.filter(s => (num(s.dist) || 0) >= (g.reps || 0)).map(s => paceSec(s.pace)).filter(Boolean); return p.length ? Math.min(...p) : null; },
};
// Where a goal stands: { now, from, pct, hit, plan: { v, date } when the plan gets there, on }. t = the progression it's for:
// a lift is then measured on that one's own ladder, where more reps at the same weight are progress too
export function goalState(g, plan, body = [], t = null) {
  if (g.done) return { pct: 1, hit: true };
  if (g.kind == 'free') return { pct: 0 };
  if (g.kind == 'event') {   // the workouts that lead up to it
    const all = workoutsIn(plan), z = E.byId(g.event)?.date || g.by, to = all.filter(w => !z || w.date < z), l = to.length ? to : all, n = l.filter(w => wstate(w) == 'done').length;
    return { pct: l.length ? n / l.length : 0, doneN: n, all: l.length };
  }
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
  let pct = hit ? 1 : now == null || from == g.target ? 0 : Math.max(0, Math.min(1, (now - from) / (g.target - from))), say = null, fromSay = null;
  const top = g.kind == 'lift' && !hit && t?.start && t.done.filter(s => s.gq != null).reduce((a, s) => (!a || s.gq >= a.gq ? s : a), null);
  if (top) { const a = t.start.q, z = t.q(Array.from({ length: g.sets || 1 }, () => ({ weight: g.target, reps: g.reps || 1, bw: t.k == 'added' }))); if (z > a) { pct = Math.max(0, Math.min(.98, (top.gq - a) / (z - a))); say = top.gsay; fromSay = t.start.say; } }
  return { now, from, hit, pct, say, fromSay, plan: at, peak: best, on: !!at && (!g.by || at.date <= g.by) };
}
// "Squat 100 lb, 2 × 8", "Push ups 3 × 20", "Long run 10 mi"
export const goalTitle = g => g.title || (g.kind == 'event' ? 'Event' : g.kind == 'body' ? `Body weight ${g.target} lb` : `${g.of || X.byId(g.ex)?.name || 'Exercise'} ${g.kind == 'reps' && g.sets > 1 ? `${g.sets} × ${g.target}` : goalFmt(g, g.target)}${g.kind == 'lift' ? (g.sets > 1 ? `, ${g.sets} × ${g.reps || 1}` : g.reps > 1 ? ` × ${g.reps}` : '') : ''}`);
export function saveGoal(plan, g) { const l = (plan.goals ||= []), i = l.findIndex(x => x.id == g.id); if (i < 0) l.push({ id: D.uid(), ...g }); else l[i] = g; state.save(); }
export function removeGoal(plan, id) { plan.goals = (plan.goals || []).filter(g => g.id != id); state.save(); }
// The kind of goal a progression leads to, and the goal it's for (the next one, when there are several)
export const GOAL_OF = { weight: 'lift', added: 'lift', reps: 'reps', bwreps: 'reps', miles: 'dist', time: 'time' };
export const goalOf = (plan, t) => (plan.goals || []).filter(g => g.ex == t.ex && (g.kind == GOAL_OF[t.k] || (g.kind == 'pace' && t.cardio))).sort((a, b) => !!a.done - !!b.done || (a.by || '9').localeCompare(b.by || '9'))[0];
// is an exercise's weight on top of your own (pull ups, dips)?
export const onTop = (plan, ex) => workoutsIn(plan).some(w => w.items.some(i => i.ex == ex && (i.sets || []).some(s => s.bw)));
// The goals the plan is already heading for: where each progression tops out
export function goalIdeas(plan, ts = tracks(plan)) {
  const have = new Set((plan.goals || []).map(g => g.ex + g.kind)), out = [];
  for (const t of ts) {
    const k = GOAL_OF[t.k], p = t.top; if (t.steady || t.cat == 'Rehab' || !k || !p || !(p.q > t.first.q) || have.has(t.ex + k)) continue; have.add(t.ex + k);
    const r = repsOf(t.k, p.rows), g = { kind: k, ex: t.ex, target: p.v, by: p.date, start: (t.before ?? t.first)[t.before ? 'g' : 'v'] };
    if (k == 'lift') { g.reps = r.length ? Math.min(...r) : 1; if (r.length > 1) g.sets = r.length; if (t.k == 'added') g.added = true; }
    if (k == 'reps') { g.target = Math.min(...r); if (r.length > 1) g.sets = r.length; }
    if (t.cardio && t.name != t.e.name) g.of = t.name;
    out.push(g);
  }
  return out;
}

// ---------- the week and the handover ----------
export function weeks(plan, ts = tracks(plan)) {
  const td = Dt.today(), l = workoutsIn(plan), n = weeksOf(plan), first = Dt.mondayOf(plan.start);
  return Array.from({ length: n }, (_, i) => {
    const d = Dt.addDays(first, i * 7), z = Dt.addDays(d, 6), ws = l.filter(w => w.date >= d && w.date <= z);
    return { n: i + 1, d, ws, now: td >= d && td <= z, easy: ts.light.has(d) };
  });
}
export const wstate = w => (w.completed || (w.date < Dt.today() && w.items.some(i => !rowsLeft(i))) ? 'done' : isSkipped(w) ? 'skipped' : w.date < Dt.today() ? 'missed' : 'planned');
export function score(plan) {
  const td = Dt.today(), l = workoutsIn(plan), due = l.filter(w => w.date < td || wstate(w) == 'done');
  return { all: l.length, due: due.length, done: due.filter(w => wstate(w) == 'done').length, missed: due.filter(w => ['missed', 'skipped'].includes(wstate(w))).length };
}
// How one plan hands over to the next: what carries on, what starts, what stops
export function handover(a, b) {
  const use = p => tracks(p, { all: true }).filter(t => t.cat != 'Rehab'), A = use(a), B = use(b), id = t => `${t.ex}|${t.k}|${t.sub}`, title = t => commonTitle(t.steps)[0], only = (l, t) => l.filter(x => id(x) == id(t)).length == 1;
  const pair = new Map(), on = [], fresh = [];
  // the same progression, then one with the same name, then the same exercise going up the same way
  for (const f of [(x, t) => x.key == t.key, (x, t) => id(x) == id(t) && title(x) == title(t), (x, t) => id(x) == id(t) && (!t.cardio || (only(A, t) && only(B, t)))]) for (const t of B) { if (pair.has(t)) continue; const o = A.find(x => f(x, t) && ![...pair.values()].includes(x)); if (o) pair.set(t, o); }
  for (const t of B) {
    const o = pair.get(t); if (!o) { if (t.cardio ? !t.steady : !A.some(x => x.ex == t.ex) && !fresh.some(x => x.ex == t.ex)) fresh.push(t); continue; }
    if (o.steady && t.steady) continue;
    const from = o.close || o.last, to = t.first; if (!from || !to) continue;
    on.push({ a: o, b: t, from: from.say || from.gsay, to: to.say, big: to.v - from.v > Math.max(o.typ * 2, from.v * .06) });
  }
  return { on, fresh, stop: A.filter((t, i) => !B.some(x => x.ex == t.ex) && A.findIndex(x => x.ex == t.ex) == i) };
}

// ---------- shaping a progression by hand ----------
export const planFor = w => plans(W.personOf(w)).find(p => w.date >= p.start && w.date <= p.end) || null;
// A workout outside any plan still has the weeks around it to go by
export const planAround = w => planFor(w) || { id: null, person: W.personOf(w), start: Dt.addDays(w.date, -70), end: Dt.addDays(w.date, 70), tracks: {}, goals: [] };
export const isSettled = w => !!seen()[w.id];
export const settleDays = l => { for (const w of l) wp().seen[w.id] = 1; state.save(); };
export const settleTracks = (t, steps) => { settle(t, steps); state.save(); };
const scheme = (t, v, sets, reps, rmax) => Array.from({ length: Math.max(1, Math.min(20, sets)) }, () => ({ reps: t.k == 'hold' ? null : t.k == 'reps' || t.k == 'bwreps' ? v : reps || null, rmax: rmax > reps ? rmax : null, weight: t.k == 'weight' || t.k == 'added' ? v : null, wmax: null, bw: t.k == 'added' || t.k == 'bwreps' || !!t.bw, hold: t.k == 'hold' ? v : null }));
// Numbers from a simple rule: start at `from`, add `step` every `every` times, stop at `cap`, and every `easy`th time go easy
// at `share` of the weight. 'keep' leaves the easy weeks where they are, and share 'same' keeps them as light as they were.
// With r0 and r1 the reps go up first, one at a time from r0 to r1, and only then the weight; `reps0` is where they are now.
export function rule(t, F, o) {
  const set = new Map(), light = new Set(), n = o.r1 > o.r0 ? o.r1 - o.r0 + 1 : 0, keep = o.easy == 'keep'; let h = n && o.reps0 > o.r0 ? Math.min(o.reps0 - o.r0, n - 1) : 0, full = t.steps.filter(s => s.date < F[0].date && isMain(s) && s.v != null).at(-1)?.v ?? null;
  F.forEach((s, i) => {
    const easy = keep ? s.easy || s.taper : +o.easy > 1 && (i + 1) % +o.easy == 0, raw = o.from + o.step * Math.floor(h / (n || Math.max(1, o.every || 1))), lvl = o.cap ? (o.step < 0 ? Math.max(o.cap, raw) : Math.min(o.cap, raw)) : raw;
    const share = o.share == 'same' ? (keep && s.v && full ? Math.min(1, s.v / full) : .9) : o.share || .85; if (easy) light.add(s); else { h++; if (s.v != null) full = s.v; }
    const v = Math.max(t.inc, rd(t, easy ? lvl * share : lvl)), reps = !n ? o.reps : easy ? o.r0 : raw != lvl ? o.r1 : o.r0 + (h - 1) % n;
    const rows = o.sets ? scheme(t, v, o.sets, reps, n ? null : o.rmax) : s.rows.length ? toValue(s.rows, t, v) : freshRows(t, v), at = val(t.k, rows)?.v;
    if (!o.sets && reps && LIFTS.has(t.k) && !(easy && keep && o.share == 'same')) for (const r of rows) if (num(r.weight) == at) { r.reps = reps; r.rmax = n ? null : o.rmax > reps ? o.rmax : null; }
    set.set(s, asRows(t, s, rows));
  });
  // other reps at a weight change how far along each one is
  const q = ladder(t.k, t.steps.map(s => (set.has(s) ? { ...s, ...set.get(s), easy: light.has(s), taper: false } : s))); for (const x of set.values()) x.q = q(x.rows) ?? x.v;
  return set;
}
// how a lift goes up now, to start a pattern from: the reps it works between
export const repsAt = (t, s) => Math.round(avg(repsOf(t.k, s.rows)) || 0);
export const repRange = t => { const l = t.steps.filter(s => isMain(s) && s.v != null).map(s => avg(repsOf(t.k, s.rows))).filter(Boolean), f = l.filter((r, i) => !i || r < l[i - 1]).sort((a, b) => a - b); return l.length ? [Math.round(f[f.length >> 1]), Math.round(max(l))] : null; };
const freshRows = (t, v) => (t.cardio ? [{ dist: t.k == 'miles' ? v : null, dmax: null, time: t.k == 'time' ? likeTime(v, '1hr 30min') : '', pace: '', zone: '' }] : scheme(t, v, 3, 5));
export const applyRule = (plan, t, set, say) => apply(plan, [{ t, option: { id: 'rule', set, say, first: [...set.keys()][0] }, missed: [] }]);
// A new progression: an exercise added to workouts already in the plan, or given a day of its own.
// on: { titles: [workout title] } or { days: [0-6], name }
export function newTrack(plan, { ex, k, on, by }) {
  const e = X.byId(ex), td = Dt.today(), from = plan.start > td ? plan.start : td, cardio = ['Run', 'Bike'].includes(e.category), steps = [];
  if (on.titles) for (const w of workoutsIn(plan)) { if (w.date >= from && !w.completed && on.titles.includes(titleKey(w)) && !w.items.some(i => i.ex == ex)) steps.push({ w, date: w.date }); }
  else for (let d = from; d <= plan.end; d = Dt.addDays(d, 1)) if (on.days.includes(D.dow(d))) steps.push({ w: null, date: d });
  const it = () => ({ id: crypto.randomUUID(), ex, sets: [], segs: [], note: '' }), key = [ex, k].join('|');
  const F = steps.map(s => ({ ...s, ex, cardio, its: [it()], rows: [], orig: null, did: null, status: 'planned', v: null }));
  return { key, ex, e, k, sub: '', base: e.name, name: e.name, cardio, unit: KIND[k].unit, fmt: KIND[k].fmt, cat: e.category, inc: { weight: 5, added: 5, miles: .5, time: 5, hold: 5 }[k] || 1, typ: 5, steps: F, done: [], steady: false, warm: 0, dbl: by?.r1 > by?.r0, tell: rows => told({ k, fmt: KIND[k].fmt, dbl: LIFTS.has(k) }, rows), q: rows => val(k, rows)?.v ?? null };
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
