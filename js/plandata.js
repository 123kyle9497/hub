// Planner data: time blocks, repeating blocks and your own to-do list. Lives in the synced blob as S.p:
//   tasks:  [{ id, title, notes, area, date, due, est, pri: 1-3, sub: [{ id, t, done }], rep, done, doneAt,
//              hist: { date: 1 }, some, ord, at }]                 // date = the day to do it, due = its deadline, some = someday
//   areas:  [{ id, name, color }]                                  // your own colors for things outside the five sections
//   blocks: [{ id, d, at, len, title, sec, refs: [key], todo: [{ id, t, done }], notes, place, url,
//              done,                                               // one-off blocks
//              rep: { f: day|week|month, n, days: [0-6], until }, skip: { date: 1 }, dn: { date: 1 }, ck: { date: { id: 1 } },
//              fit: 1,                                            // as long as what's in it that day takes; len is the usual
//              of, od }]                                           // a changed day of a repeating block: which one, and which day
//   len:    { kind: minutes }                                      // the length you last gave each kind of thing
// at and len are minutes; a block never runs past midnight. A repeating block is one record, not one per day.
// refs point at things in the other sections (see sources.js), so a block can hold several of them.
// All fields added later are optional.
import * as state from './state.js';
import { configured } from './db.js';
import * as Dt from './dates.js';

export const DAY = 1440;
export const uid = () => crypto.randomUUID().slice(0, 13);
export const dow = d => (Dt.parse(d).getDay() + 6) % 7;
export const daysBetween = (a, b) => Math.round((Dt.parse(b) - Dt.parse(a)) / 864e5);
const clone = v => JSON.parse(JSON.stringify(v));

export const AREA_COLORS = ['#4B5468', '#3E5C8A', '#C92C6D', '#9A5B34', '#5B6B1F', '#3D4FC4', '#0779A8', '#2E7D4F'];
const AREAS = [['home', 'Home', '#9A5B34'], ['family', 'Family', '#C92C6D'], ['work', 'Work', '#3E5C8A'], ['errands', 'Errands', '#5B6B1F']];

export function setup() {
  const S = state.S;
  if (S.p) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  // fixed ids, so two devices setting this up at once end up with one of each
  S.p = { tasks: [], blocks: [], areas: AREAS.map(([id, name, color]) => ({ id, name, color })), len: {} };
  state.save(); return true;
}
export const P = () => state.S.p;
export const tasks = () => P()?.tasks || [];
export const blocks = () => P()?.blocks || [];
export const areas = () => P()?.areas || [];
export const areaOf = id => areas().find(a => a.id == id);
export const taskById = id => tasks().find(t => t.id == id);
export const blockById = id => blocks().find(b => b.id == id);

// ---------- repeating ----------
const gap = r => Math.max(1, +r?.n || 1);
// does a repeat rule that starts on `from` land on d?
export function lands(rep, from, d) {
  if (d < from || (rep.until && d > rep.until)) return false;
  if (rep.f == 'day') return daysBetween(from, d) % gap(rep) == 0;
  if (rep.f == 'week') {
    const days = rep.days?.length ? rep.days : [dow(from)];
    return days.includes(dow(d)) && Math.round(daysBetween(Dt.mondayOf(from), Dt.mondayOf(d)) / 7) % gap(rep) == 0;
  }
  if (rep.f == 'month') {
    const [y, m] = from.split('-').map(Number), [y2, m2] = d.split('-').map(Number);
    if (((y2 - y) * 12 + m2 - m) % gap(rep)) return false;
    // the 31st falls on the last day of a shorter month
    const want = rep.dom || +from.slice(8), last = new Date(y2, m2, 0).getDate();
    return +d.slice(8) == Math.min(want, last);
  }
  if (rep.f == 'year') return d.slice(5) == from.slice(5) && (+d.slice(0, 4) - +from.slice(0, 4)) % gap(rep) == 0;
  return false;
}
export function nextOn(rep, from, after) {
  let d = after < from ? from : Dt.addDays(after, 1);
  for (let i = 0; i < 800; i++, d = Dt.addDays(d, 1)) { if (rep.until && d > rep.until) return null; if (lands(rep, from, d)) return d; }
  return null;
}
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const ord = n => n + (n % 10 == 1 && n != 11 ? 'st' : n % 10 == 2 && n != 12 ? 'nd' : n % 10 == 3 && n != 13 ? 'rd' : 'th');
export function repText(rep, from) {
  if (!rep) return '';
  const n = gap(rep), days = [...(rep.days || [])].sort((a, b) => a - b);
  let t = rep.f == 'day' ? (n == 1 ? 'Every day' : n == 2 ? 'Every other day' : `Every ${n} days`)
    : rep.f == 'week' ? `${n == 1 ? 'Every' : n == 2 ? 'Every other' : `Every ${n} weeks on`} ${days.join() == '0,1,2,3,4' ? 'weekday' : days.join() == '5,6' ? 'weekend day' : days.length == 7 ? 'day' : list((days.length ? days : [from ? dow(from) : 0]).map(i => Dt.DOW[i]))}`
    : rep.f == 'month' ? `${n == 1 ? 'Every month' : `Every ${n} months`}${from || rep.dom ? ` on the ${ord(rep.dom || +from.slice(8))}` : ''}`
    : 'Every year';
  if (rep.until) t += ` until ${Dt.fmt(rep.until, { month: 'short', day: 'numeric' })}`;
  return t;
}

// ---------- occurrences ----------
// What a day holds: one entry per block, repeating ones included.
//   { id, b, d, at, len, rep, done, title, … }; id is stable for a block on a day
let fits = () => 0;
export const setFit = f => { fits = f; };
const occ = (b, d) => {
  const len = Math.min(b.len, DAY - b.at), o = { id: b.rep ? `${b.id}@${d}` : b.id, b, d, at: b.at, end: b.at + len, len, rep: !!b.rep, done: b.rep ? !!b.dn?.[d] : !!b.done };
  // worked out when it's asked for: what takes how long can depend on what else is planned that day
  if (b.fit && b.rep) { let n; const get = () => (n ??= Math.min(fits(b, d) || b.len, DAY - b.at)); Object.defineProperties(o, { len: { get, enumerable: true }, end: { get: () => b.at + get(), enumerable: true } }); }
  return o;
};
// checked off here, or everything in it was finished in its own section
let finished = () => false;
export const setFinished = f => { finished = f; };
export const isDone = o => (o.b.rep ? !!o.b.dn?.[o.d] : !!o.b.done) || finished(o);
export const itemDone = (o, t) => (o.b.rep ? !!o.b.ck?.[o.d]?.[t.id] : !!t.done);
// A standing workout time (wd, and wd2 on days with two workouts). Is one set for that day? It counts even when it's
// taken off that day: what was in it then needs a time again, instead of sliding into the other one.
export const isSlot = k => k == 'wd' || k == 'wd2';
export const holds = (key, d) => blocks().some(b => b.refs?.includes(key) && (b.rep ? lands(b.rep, b.d, d) : b.d == d));
// A standing time for something that isn't there that day (a workout time on a rest day) stays out of the way
let empty = () => false;
export const setEmpty = f => { empty = f; };
export const on = d => blocks().filter(b => (b.rep ? lands(b.rep, b.d, d) && !b.skip?.[d] : b.d == d) && !(b.refs?.length == 1 && empty(b.refs[0], d))).map(b => occ(b, d)).sort((a, b) => a.at - b.at || b.len - a.len);
export function byOccId(id) {
  const [bid, d] = String(id).split('@'), b = blockById(bid);
  return b ? (b.rep ? (d && lands(b.rep, b.d, d) && !b.skip?.[d] ? occ(b, d) : null) : occ(b, b.d)) : null;
}

// Where every linked thing is planned: key -> [{ d, at, len, done, id }]. Rebuilt after each change.
let idx = null, idxFor = null;
const HORIZON = 120;
export function planned(key) {
  const p = P(); if (!p) return [];
  const stamp = `${p.blocks.length}|${state.S._t}|${Dt.today()}`;
  if (!idx || idxFor != stamp) {
    idx = new Map(); idxFor = stamp;
    const td = Dt.today(), from = Dt.addDays(td, -35);
    const put = (k, o) => { if (!idx.has(k)) idx.set(k, []); idx.get(k).push(o); };
    for (const b of p.blocks) {
      if (!b.refs?.length) continue;
      if (!b.rep) { for (const k of b.refs) put(k, occ(b, b.d)); continue; }
      let d = b.d > from ? b.d : from;
      for (let i = 0; i < HORIZON + 35; i++, d = Dt.addDays(d, 1)) if (lands(b.rep, b.d, d) && !b.skip?.[d]) for (const k of b.refs) put(k, occ(b, d));
    }
    for (const l of idx.values()) l.sort((x, y) => x.d.localeCompare(y.d) || x.at - y.at);
  }
  return idx.get(key) || [];
}
export const dropIndex = () => { idx = null; };

// ---------- changing things, with undo ----------
const subs = new Set();
// The minutes each block of a day has to itself. Where two overlap, the shorter one counts (lunch at work is lunch), so no minute counts twice.
export function own(d) {
  const l = on(d), cuts = [...new Set(l.flatMap(o => [o.at, o.at + o.len]))].sort((a, b) => a - b), m = new Map(l.map(o => [o, 0]));
  for (let i = 1; i < cuts.length; i++) { const o = l.filter(o => o.at <= cuts[i - 1] && o.at + o.len >= cuts[i]).sort((a, b) => a.len - b.len)[0]; if (o) m.set(o, m.get(o) + cuts[i] - cuts[i - 1]); }
  return m;
}
export const total = d => [...own(d).values()].reduce((n, x) => n + x, 0);
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
export const emit = () => { dropIndex(); subs.forEach(f => f()); };
const undos = [];
let last = 0;
// Every change to the planner goes through here. Undo puts back just the records that changed,
// so it never disturbs what another device added in the meantime.
export function change(label, fn) {
  const p = P(), snap = k => new Map((p[k] || []).map(x => [x.id, JSON.stringify(x)]));
  const before = { blocks: snap('blocks'), tasks: snap('tasks') };
  const r = fn(p);
  const diff = [];
  for (const k of ['blocks', 'tasks']) {
    const now = snap(k);
    for (const [id, was] of before[k]) if (now.get(id) !== was) diff.push([k, id, was]);
    for (const id of now.keys()) if (!before[k].has(id)) diff.push([k, id, null]);
  }
  if (diff.length) { undos.push({ label, diff }); if (undos.length > 40) undos.shift(); last = Date.now(); state.save(); }
  emit(); return r;
}
export const canUndo = () => undos.at(-1);
export const lastChange = () => last;
export function undo() {
  const u = undos.pop(); if (!u) return null;
  const p = P();
  for (const [k, id, was] of u.diff) {
    const i = p[k].findIndex(x => x.id == id);
    if (was == null) { if (i >= 0) p[k].splice(i, 1); }
    else if (i >= 0) p[k][i] = JSON.parse(was); else p[k].push(JSON.parse(was));
  }
  state.save(); emit(); return u.label;
}

export const clampAt = (at, len) => Math.max(0, Math.min(DAY - Math.min(len, DAY), Math.round(at)));
export function addBlock(b, label = 'Block added') {
  const len = Math.max(5, Math.min(DAY, Math.round(b.len) || 30));
  const n = { id: uid(), title: '', ...b, at: clampAt(b.at, len), len };
  if (!n.refs?.length) delete n.refs;
  change(label, p => p.blocks.push(n));
  return n;
}
const strip = b => { const n = clone(b); for (const k of ['rep', 'skip', 'dn', 'ck', 'of', 'od', 'fit']) delete n[k]; return n; };
// Pull one day out of a repeating block as a record of its own
function detach(p, o) {
  const n = strip(o.b); n.id = uid(); n.d = o.d; n.len = o.len; n.of = o.b.id; n.od = o.d;
  n.done = !!o.b.dn?.[o.d];
  (n.todo || []).forEach(t => { t.done = !!o.b.ck?.[o.d]?.[t.id]; });
  (o.b.skip ||= {})[o.d] = 1;
  if (o.b.dn) delete o.b.dn[o.d]; if (o.b.ck) delete o.b.ck[o.d];
  p.blocks.push(n); return n;
}
// Split a repeating block in two at a day: the old one ends the day before, the new one carries on
function split(p, o) {
  if (o.d == o.b.d) return o.b;
  const n = clone(o.b); n.id = uid(); n.d = o.d; delete n.skip; delete n.dn; delete n.ck;
  for (const k of ['skip', 'dn', 'ck']) for (const [d, v] of Object.entries(o.b[k] || {})) if (d >= o.d) { (n[k] ||= {})[d] = v; delete o.b[k][d]; }
  o.b.rep = { ...o.b.rep, until: Dt.addDays(o.d, -1) };
  if (n.rep.f == 'month') n.rep.dom ||= +o.b.d.slice(8);
  p.blocks.push(n); return n;
}
// Change a block. For a repeating one, scope says how far the change reaches: 'one' (default), 'next' or 'all'.
// Returns the occurrence id to keep selected.
export function editBlock(o, patch, scope = 'one', label = 'Block changed') {
  return change(label, p => {
    const len = patch.len != null ? Math.max(5, Math.min(DAY, Math.round(patch.len))) : scope == 'one' ? o.len : o.b.len;
    const at = clampAt(patch.at ?? o.b.at, len);
    const d = patch.d || o.d, rest = { ...patch }; delete rest.d; delete rest.at; delete rest.len;
    if (!o.b.rep) { Object.assign(o.b, rest, { d, at, len }); return o.b.id; }
    if (scope == 'one') {
      const n = detach(p, o); Object.assign(n, rest, { d, at, len });
      if (rest.rep) n.rep = rest.rep; return n.id;
    }
    const b = scope == 'next' ? split(p, o) : o.b, shift = daysBetween(o.d, d);
    Object.assign(b, rest, { at, len }); if (patch.len != null) delete b.fit;
    if (shift) {
      b.d = Dt.addDays(b.d, shift);
      if (b.rep?.f == 'week' && b.rep.days?.length) b.rep = { ...b.rep, days: b.rep.days.map(x => (((x + shift) % 7) + 7) % 7).sort((x, y) => x - y) };
      if (b.rep?.f == 'month' && b.rep.dom) b.rep = { ...b.rep, dom: +b.d.slice(8) };
      for (const k of ['skip', 'dn', 'ck']) if (b[k]) b[k] = Object.fromEntries(Object.entries(b[k]).map(([x, v]) => [Dt.addDays(x, shift), v]));
    }
    if (!b.rep) { b.d = d; b.done = !!b.dn?.[d]; delete b.skip; delete b.dn; delete b.ck; delete b.rep; return b.id; }   // made a one-off
    return `${b.id}@${d}`;
  });
}
// Turn a one-off into a repeating block, change the rule from this day on, or stop repeating
export function setRepeat(o, rep, scope = 'next') {
  return change(rep ? 'Repeat set' : 'Repeat removed', p => {
    if (!o.b.rep) {
      if (!rep) return o.b.id;
      const b = o.b, was = b.done;
      b.rep = rep; delete b.done; delete b.of; delete b.od;
      // the first day has to be one the rule lands on
      if (rep.f == 'week' && rep.days?.length && !rep.days.includes(dow(b.d))) { let d = b.d; while (!rep.days.includes(dow(d))) d = Dt.addDays(d, 1); b.d = d; }
      if (was) (b.dn ||= {})[b.d] = 1;
      for (const t of b.todo || []) if (t.done) { ((b.ck ||= {})[b.d] ||= {})[t.id] = 1; delete t.done; }
      return `${b.id}@${b.d}`;
    }
    if (!rep) {   // keep this day, drop the ones after it
      const n = detach(p, o);
      if (o.d == o.b.d) p.blocks = p.blocks.filter(x => x != o.b); else o.b.rep = { ...o.b.rep, until: Dt.addDays(o.d, -1) };
      delete n.of; delete n.od; return n.id;
    }
    const b = scope == 'all' ? o.b : split(p, o); b.rep = rep;
    if (rep.f == 'week' && rep.days?.length && !rep.days.includes(dow(b.d))) { let d = b.d; while (!rep.days.includes(dow(d))) d = Dt.addDays(d, 1); b.d = d; }
    return `${b.id}@${lands(rep, b.d, o.d) ? o.d : b.d}`;
  });
}
export function removeBlock(o, scope = 'one') {
  change('Block removed', p => {
    if (!o.b.rep || scope == 'all') { p.blocks = p.blocks.filter(x => x.id != o.b.id); return; }
    if (scope == 'next' && o.d > o.b.d) { o.b.rep = { ...o.b.rep, until: Dt.addDays(o.d, -1) }; return; }
    if (scope == 'next') { p.blocks = p.blocks.filter(x => x.id != o.b.id); return; }
    (o.b.skip ||= {})[o.d] = 1;
  });
}
export const setDone = (o, v) => change(v ? 'Marked done' : 'Marked not done', () => {
  if (o.b.rep) { o.b.dn ||= {}; v ? (o.b.dn[o.d] = 1) : delete o.b.dn[o.d]; } else o.b.done = v;
});
export const tickItem = (o, id) => change('Checklist', () => {
  const t = (o.b.todo || []).find(x => x.id == id); if (!t) return;
  if (!o.b.rep) { t.done = !t.done; return; }
  const c = ((o.b.ck ||= {})[o.d] ||= {}); c[id] ? delete c[id] : (c[id] = 1);
});
// Copy a day's blocks onto other days (as one-off blocks, nothing done). What repeats and is there anyway isn't doubled.
export function copyDay(from, dates) {
  const out = [], there = (b, d) => (b.rep && lands(b.rep, b.d, d) && !b.skip?.[d]) || (b.refs?.length == 1 && isSlot(b.refs[0]) && holds(b.refs[0], d));
  for (const d of dates) for (const o of on(from)) if (!there(o.b, d)) {
    const n = strip(o.b); Object.assign(n, { id: uid(), d, len: o.len, done: false });
    (n.todo || []).forEach(t => { delete t.done; });
    out.push(n);
  }
  if (out.length) change(`Copied ${out.length} block${out.length == 1 ? '' : 's'}`, p => { p.blocks.push(...out); });
  return out.length;
}

// ---------- open time ----------
// Gaps on a day between `from` and `to`, around the blocks and anything fixed (classes)
export function gaps(d, from, to, fixed = [], skipId = null) {
  const busy = [...on(d).filter(o => o.id != skipId).map(o => [o.at, o.at + o.len]), ...fixed.map(f => [f.at, f.at + f.len])].sort((a, b) => a[0] - b[0]);
  const out = []; let t = from;
  for (const [a, z] of busy) { if (a > t) out.push([t, Math.min(a, to)]); t = Math.max(t, z); if (t >= to) break; }
  if (t < to) out.push([t, to]);
  return out.filter(([a, z]) => z - a >= 5);
}
export function firstGap(d, len, from, to, fixed = []) {
  const g = gaps(d, from, to, fixed).find(([a, z]) => z - a >= len);
  return g ? g[0] : null;
}

// ---------- your own to-dos ----------
export function addTask(t, label = 'Added to your list') {
  const n = { id: uid(), title: '', done: false, at: Date.now(), ...t };
  for (const k of Object.keys(n)) if (n[k] === '' || n[k] === null || n[k] === undefined) delete n[k];
  n.title ||= 'Untitled';
  change(label, p => p.tasks.push(n)); return n;
}
export const editTask = (id, patch, label = 'To-do changed') => change(label, () => {
  const t = taskById(id); if (!t) return;
  for (const [k, v] of Object.entries(patch)) (v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length) ? delete t[k] : (t[k] = v));
});
export const removeTask = id => change('To-do deleted', p => { p.tasks = p.tasks.filter(t => t.id != id); });
// Shared by your own to-dos and money to-dos: a repeating one moves on to its next day instead of finishing
export function toggleRep(t, field) {
  if (t.done) { t.done = false; delete t.doneAt; return 'open'; }
  const from = t[field];
  if (t.rep && from) {
    const base = from < Dt.today() && t.rep.f == 'day' ? Dt.addDays(Dt.today(), -1) : from;
    const nx = nextOn({ ...t.rep, dom: t.rep.dom || (t.rep.f == 'month' ? +from.slice(8) : undefined) }, from, base < from ? from : base);
    (t.hist ||= {})[from] = 1;
    if (nx) { if (t.rep.f == 'month') t.rep.dom ||= +from.slice(8); t[field] = nx; if (t.sub) t.sub.forEach(s => { s.done = false; }); return nx; }
  }
  t.done = true; t.doneAt = new Date().toISOString(); return 'done';
}
export const toggleTask = id => change('To-do checked', () => { const t = taskById(id); return t && toggleRep(t, t.date || !t.due ? 'date' : 'due'); });

// ---------- areas ----------
export const saveAreas = l => { P().areas = l; state.save(); emit(); };

// ---------- words for times ----------
export const clock = (m, short) => { m = ((m % DAY) + DAY) % DAY; const h = Math.floor(m / 60), x = m % 60, ap = h >= 12 ? 'PM' : 'AM', h2 = h % 12 || 12; return short ? `${h2}${x ? ':' + String(x).padStart(2, '0') : ''}${ap[0].toLowerCase()}` : `${h2}:${String(x).padStart(2, '0')} ${ap}`; };
// 8 AM – 4 PM, 9:30 – 10:45 AM
export const range = (a, z) => { const x = clock(a).replace(':00', ''), y = clock(z).replace(':00', ''); return x.slice(-2) == y.slice(-2) && z != DAY ? `${x.slice(0, -3)} – ${y}` : `${x} – ${z == DAY ? 'midnight' : y}`; };
export const dur = m => { m = Math.round(m); const h = Math.floor(m / 60), x = m % 60; return h ? `${h}h${x ? ` ${x}m` : ''}` : `${x}m`; };
export const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fromHM = s => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
// "1h 30m", "90", "1.5h", "45 min" -> minutes
export function parseDur(s) {
  s = String(s || '').trim().toLowerCase(); if (!s) return null;
  let m = /^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?:\s*(\d+)\s*(?:m|min|mins|minutes)?)?$/.exec(s);
  if (m) return Math.round(+m[1] * 60 + (+m[2] || 0));
  if ((m = /^(\d+):(\d{2})$/.exec(s))) return +m[1] * 60 + +m[2];
  if ((m = /^(\d+)\s*(?:m|min|mins|minutes)?$/.exec(s))) return +m[1];
  return null;
}
export const rel = (d, td = Dt.today()) => { const n = daysBetween(td, d); return n == 0 ? 'Today' : n == 1 ? 'Tomorrow' : n == -1 ? 'Yesterday' : Dt.fmt(d, n > 1 && n < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' }); };
// the same in the middle of a sentence: "comes tomorrow", "comes Friday"
export const relMid = d => rel(d).replace(/^(Today|Tomorrow|Yesterday)$/, m => m.toLowerCase());
export const relShort = (d, td = Dt.today()) => { const n = daysBetween(td, d); return n == 0 ? 'today' : n == 1 ? 'tomorrow' : n == -1 ? 'yesterday' : Dt.fmt(d, n > 1 && n < 7 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }); };
