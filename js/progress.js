// Progress: every time you did an exercise, how it compared to the plan,
// personal records, and what to aim for next time.
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as Dt from './dates.js';
import { isCardio } from './plan.js';
import { esc } from './util.js';

export const num = v => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);
export const max = a => (a.length ? Math.max(...a) : null);
export const sum = a => (a.length ? a.reduce((x, y) => x + y, 0) : null);

const doneRows = it => [...(it.actual?.sets || []), ...(it.actual?.segs || [])].filter(a => a.done);
export const isDone = w => w.completed || w.items.some(it => it.status != 'skipped' && doneRows(it).length);

// ---------- FTP ----------
// A ride marked item.test = 'ftp' is a 20-minute FTP test. What it found is item.actual.ftp, or 95% of the 20-minute
// average (item.actual.p20) when only that was written down. Any ride can also keep the heart rate over the whole of it
// (actual.hr) and over its hard parts (actual.whr), and the FTP its zones were set from (actual.ftp). All optional.
export const isFtpTest = it => it?.test == 'ftp';
export const ftpOf = it => num(it?.actual?.ftp) ?? (num(it?.actual?.p20) ? Math.round(num(it.actual.p20) * .95) : null);
export function ftpTests(person) {
  const out = [];
  for (const w of W.all()) if ((!person || W.personOf(w) == person) && w.items.some(isFtpTest)) {
    const it = w.items.find(isFtpTest);
    out.push({ w, date: w.date, it, ftp: it.status == 'skipped' ? null : ftpOf(it), skipped: it.status == 'skipped' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
// the FTP you had on a day: the last test before it that found one
export const ftpOn = (person, d = '9999') => ftpTests(person).filter(t => t.ftp && t.date <= d).at(-1) || null;

// ---------- comparing what you did to the plan ----------
// Lifts are judged on total work, weight × reps added up over all sets (reps alone for
// bodyweight), so fewer sets, a lighter dumbbell with more reps, etc. still count if the work is there.
// below: less total work than the plan (ranges count from their low end)
// exceeded: more work than the top of the plan
// met: everything else
// Holds are judged on total seconds the same way; runs and rides on total distance.
const work = (r, w) => (r || 0) * (w > 0 ? w : 1);
export function judge(plan, act, cardio) {
  const did = act.filter(a => a.done);
  if (cardio) {
    const pmin = sum(plan.map(s => num(s.dist)).filter(v => v != null));
    const pmax = sum(plan.map(s => num(s.dmax) ?? num(s.dist)).filter(v => v != null));
    const d = sum(did.map(a => num(a.dist)).filter(v => v != null));
    if (pmin == null || d == null) return did.length < plan.length ? 'below' : 'met';
    return d < pmin - 0.01 ? 'below' : d > pmax + 0.01 ? 'exceeded' : 'met';
  }
  let lo = 0, hi = 0, got = 0, pH = 0, aH = 0, reps = false;
  for (const p of plan) {
    const r = num(p.reps), h = num(p.hold);
    if (r != null) { reps = true; lo += work(r, num(p.weight)); hi += work(num(p.rmax) ?? r, num(p.wmax) ?? num(p.weight)); }
    if (h) pH += h;
  }
  did.forEach((a, j) => {
    const p = plan[j] || plan.at(-1) || {};   // a number left blank counts as the planned one
    const r = num(a.reps) ?? num(p.reps), w = num(a.weight) ?? num(p.weight), h = num(a.hold) ?? num(p.hold);
    if (r != null) got += work(r, w);
    if (h) aH += h;
  });
  if (reps) return got < lo - 0.01 || (pH && aH < pH) ? 'below' : got > hi + 0.01 ? 'exceeded' : 'met';
  if (pH) return aH < pH ? 'below' : aH > pH ? 'exceeded' : 'met';
  return did.length < plan.length ? 'below' : did.length > plan.length ? 'exceeded' : 'met';
}

// Every time each exercise shows up in a workout (several entries in one workout count once).
// `person` is 'me' or 'her'; leave it out for everyone.
export function sessions(person) {
  const td = Dt.today(), out = new Map();
  for (const w of W.all()) {
    if (person && W.personOf(w) != person) continue;
    const by = new Map();
    for (const it of w.items || []) { if (!it.ex) continue; if (!by.has(it.ex)) by.set(it.ex, []); by.get(it.ex).push(it); }
    for (const [ex, its] of by) {
      const cardio = isCardio(X.byId(ex)), key = cardio ? 'segs' : 'sets';
      const plan = [], act = [];
      for (const it of its) {
        if (it.status == 'skipped') continue;
        const p = it[key] || [], a = it.actual?.[key] || [];
        const per = !cardio && w.is_circuit ? 1 : Math.max(p.length, a.length);
        plan.push(...p.slice(0, !cardio && w.is_circuit ? 1 : p.length));
        for (let j = 0; j < per; j++) act.push(a[j] || { done: false });
      }
      const planned = its.filter(it => !it.unplanned);
      const did = act.some(a => a.done);
      const status = did ? 'done' : its.every(it => it.status == 'skipped') ? 'skipped' : w.date > td || (w.date == td && !w.completed) ? 'planned' : 'missed';
      const result = status != 'done' ? null : !planned.length ? 'extra' : judge(plan, act, cardio);
      const s = { w, date: w.date, ex, cardio, plan: planned.length ? plan : [], act, done: act.filter(a => a.done), status, result };
      if (!out.has(ex)) out.set(ex, []);
      out.get(ex).push(s);
    }
  }
  for (const l of out.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// ---------- personal records ----------
const paceMin = p => { const m = String(p || '').match(/(\d+)(?::(\d\d))?/); return m ? +m[1] + (m[2] ? +m[2] / 60 : 0) : null; };
const mmss = v => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`.replace(/:60$/, ':59');
// Epley estimate of a one-rep max, only from sets of 12 reps or fewer with real weight
export const e1rm = s => { const w = num(s.weight), r = num(s.reps); return !s.bw && w > 0 && r >= 1 && r <= 12 ? Math.round(r == 1 ? w : w * (1 + r / 30)) : null; };
export const PR = {
  top:  { label: 'Heaviest', f: d => max(d.map(s => num(s.weight)).filter(v => v > 0)), fmt: v => `${v} lb` },
  e1rm: { label: 'Est. 1-rep max', f: d => max(d.map(e1rm).filter(Boolean)), fmt: v => `${v} lb` },
  reps: { label: 'Most reps', f: d => max(d.filter(s => !(num(s.weight) > 0)).map(s => num(s.reps)).filter(v => v > 0)), fmt: v => `${v} reps` },
  hold: { label: 'Longest hold', f: d => max(d.map(s => num(s.hold)).filter(v => v > 0)), fmt: v => `${v}s` },
  dist: { label: 'Longest', f: d => sum(d.map(s => num(s.dist)).filter(v => v > 0)) || null, fmt: v => `${+v.toFixed(2)} mi` },
  pace: { label: 'Fastest pace', f: d => (p => p.length ? Math.min(...p) : null)(d.map(s => paceMin(s.pace)).filter(Boolean)), fmt: v => `${mmss(v)}/mi`, low: true },
};
// For one exercise: the best of each kind, and which sessions set a new record.
// The first time you do something is a starting point, not a record.
export function records(list) {
  const best = {}, prs = new Map();
  // for a weighted lift, "most reps" only counts bodyweight sets, not sets logged without a weight
  const weighted = list.some(s => s.done.some(x => num(x.weight) > 0 && !x.bw));
  for (const s of list.filter(s => s.status == 'done')) {
    const got = [];
    for (const [k, P] of Object.entries(PR)) {
      const v = P.f(k == 'reps' && weighted ? s.done.filter(x => x.bw) : s.done); if (v == null) continue;
      const b = best[k];
      if (!b || (P.low ? v < b.v - 1e-9 : v > b.v + 1e-9)) { if (b) got.push({ k, v, was: b.v }); best[k] = { v, date: s.date }; }
    }
    if (got.length) prs.set(s.w.id, got);
  }
  return { best, prs };
}
export const prText = l => l.map(p => `${PR[p.k].label} ${PR[p.k].fmt(p.v)}`).join(' · ');

// ---------- last time, and what to aim for ----------
const clone = s => ({ reps: num(s.reps), rmax: num(s.rmax), weight: num(s.weight), wmax: num(s.wmax), bw: !!s.bw, hold: num(s.hold) });
const INC = 5;
// The most recent time this exercise was done before `date` (leaving out workout `skip`).
export function lastTime(exId, date, skip, person = 'me') {
  const l = (sessions(person).get(exId) || []).filter(s => s.status == 'done' && s.w.id != skip && s.date <= date);
  const s = l.at(-1); if (!s) return null;
  const notes = s.w.items.filter(it => it.ex == exId).map(it => it.lognote).filter(Boolean);
  const did = s.cardio ? s.done.map(x => ({ dist: num(x.dist), pace: x.pace || '', zone: x.zone || '', time: x.time || '' })) : s.done.map(x => ({ reps: num(x.reps), weight: num(x.weight), bw: !!x.bw, hold: num(x.hold) }));
  return { s, did, date: s.date, days: Math.round((Dt.parse(date) - Dt.parse(s.date)) / 864e5), notes, ...suggest(s) };
}
const RES = { exceeded: ['▲', 'Beat the plan'], met: ['✓', 'Met the plan'], below: ['▼', 'Under the plan'], extra: ['+', 'Added on the day'] };
// The one-line "last time" strip shown in Today and the planner:
//   LAST  Dec 3 · 2 wk   3 × 5 @ 225 ▲   Next +5 lb  [Use]
// mode true (planner): Use puts next time's targets in the plan.
// mode 'log' (Today):  Same puts last time's numbers into the empty boxes.
export function lastBox(lt, mode) {
  if (!lt) return '';
  const txt = sets => lt.s.cardio ? W.segsText(sets) : W.setsText(sets, false);
  const step = txt(lt.s.cardio ? lt.segs : lt.sets), did = txt(lt.did) || 'Done';
  const r = RES[lt.s.result];
  const btn = mode === 'log' ? `<button type="button" class="sm" data-uselast title="Fill in ${esc(did)}">Same</button>`
    : mode && step && step != did ? `<button type="button" class="sm" data-usesug title="Plan ${esc(step)}">Use</button>` : '';
  return `<div class="lt" title="${esc(`Last time, ${Dt.fmt(lt.date, { weekday: 'short', month: 'short', day: 'numeric' })}: ${did}${r ? ` (${r[1].toLowerCase()})` : ''}. Next: ${lt.tip}${step && step != did ? ` (${step})` : ''}`)}">
<span class="ltk">Last</span><span class="ltd">${Dt.fmt(lt.date, { month: 'short', day: 'numeric' })} · ${agoShort(lt.days)}</span><b class="ltv">${esc(did)}${r ? ` <i class="r-${lt.s.result}">${r[0]}</i>` : ''}</b><span class="ltn">Next <b>${esc(lt.tip)}</b></span>${btn}${lt.notes.length ? `<span class="ltq">“${esc(lt.notes.join(' · '))}”</span>` : ''}</div>`;
}
const agoShort = n => n <= 0 ? 'today' : n == 1 ? '1 day' : n < 14 ? `${n} days` : n < 60 ? `${Math.round(n / 7)} wk` : `${Math.round(n / 30)} mo`;
export const ago = n => n <= 0 ? 'today' : n == 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : `${Math.round(n / 30)} months ago`;

// Next time: repeat if you came in under; otherwise step up.
//  - rep range and every set hit the top  -> +5 lb, back to the bottom of the range
//  - rep range, not at the top yet         -> same weight, one more rep than last time
//  - fixed reps with weight                -> +5 lb
//  - bodyweight                            -> +1 rep
//  - holds only                            -> +5 seconds
export function suggest(s) {
  if (s.cardio) {
    const segs = (s.plan.length ? s.plan : s.done).map(x => ({ dist: num(x.dist), dmax: num(x.dmax), pace: x.pace || '', zone: x.zone || '', time: x.time || '' }));
    return { sets: null, segs, tip: s.result == 'below' ? 'same again' : 'same distance' };
  }
  const did = s.done, plan = (s.plan.length ? s.plan : did).map(clone);
  if (s.result == 'below') return { sets: plan, tip: 'same again' };
  // carry over a heavier weight you actually used
  plan.forEach((p, j) => { const a = did[j] || did.at(-1) || {}, aw = num(a.weight); if (aw > (p.weight || 0) && !(p.wmax && aw <= p.wmax)) { p.weight = aw; p.wmax = null; } });
  const hasReps = plan.some(p => p.reps), weighted = plan.some(p => p.weight > 0);
  if (!hasReps && plan.some(p => p.hold)) return { sets: plan.map(p => ({ ...p, hold: p.hold ? p.hold + 5 : p.hold })), tip: '+5 s' };
  if (!hasReps) return { sets: plan, tip: 'same again' };
  const range = plan.some(p => p.rmax);
  const top = plan.every((p, j) => { const a = did[j]; return a && num(a.reps) >= (p.rmax || p.reps || 0); });
  if (range && !top) {
    const best = max(did.map(a => num(a.reps)).filter(Boolean)) || 0;
    return { sets: plan, tip: `${Math.min(best + 1, max(plan.map(p => p.rmax || p.reps)))} reps` };
  }
  if (weighted && !plan.every(p => p.bw && !p.weight)) {
    return { sets: plan.map(p => p.weight > 0 ? { ...p, weight: p.weight + INC, wmax: p.wmax ? p.wmax + INC : null } : p), tip: `+${INC} lb${range ? ', ' + plan[0].reps + ' reps' : ''}` };
  }
  return { sets: plan.map(p => ({ ...p, reps: p.reps ? p.reps + 1 : p.reps, rmax: p.rmax ? p.rmax + 1 : p.rmax })), tip: '+1 rep' };
}
