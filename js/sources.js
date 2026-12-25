// What the planner knows about: every section's own things, seen as one list of items to plan.
// Each section keeps its data and features; this file only reads them and checks them off where they live.
//
// A key points at a thing:   my:<task>            your own to-do list (S.p.tasks)
//   bt:<task>                money to-do          bl:<yyyy-mm>:<line>   a bill with a due day
//   wo:<workout>             workout              ev:<event>:<text>     something to do for an event
//   wd | wd2                 a standing workout time: whatever is planned that day (wd2 = the second one, on days with two)
//   rd | wsc | wcf           today's reading, catechism, confession (no date in the key: the day it is planned on decides)
//   jr:<journal>             a journal entry      st:<load>:<task>      coursework
//   tt:<topic>:<task>        personal study task  co:<load>:<course>, bk:<topic>:<book>, tp:<topic>   ongoing study
//
// An item: { key, sec, kind, title, sub, est, when, due, late, done, href, dot, amt, parts, wk, own, round }
//   kind: once (has an end) | daily (comes round again) | going (ongoing: any number of sessions)
//   when: the day it belongs to; due: true when that day is a deadline rather than the day to do it
//   own: the to-do behind one of your own; round: it's one that repeats, and this is it on one of its days (`when`)
//   parts: what's in it, to check off one by one: [{ id, t, sub, done, sec, href }]
//
// A thing can be under one of your to-dos (its `refs`). Then that to-do is what gets the time, and the thing isn't asked for on
// its own any more: cover(it, day) is the to-do that takes care of it. What a day holds without a set time is strip(day).
import * as state from './state.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as Wo from './worship.js';
import * as Jo from './journal.js';
import * as U from './studyutil.js';
import * as Mo from './money.js';
import { isDone as logged } from './progress.js';
import { minutes } from './charts.js';
import * as Pg from './program.js';
import { money, ink } from './util.js';

export const SEC = {
  budget: { name: 'Budget' }, workout: { name: 'Workout' }, worship: { name: 'Worship' }, journal: { name: 'Journal' }, study: { name: 'Study' }, mine: { name: 'My list' },
};
const KIND = { task: '', reading: 'Reading', assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam' };
const cut = (s, n = 80) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const S = () => state.S;
const MINS = { my: 30, bt: 15, bl: 10, ev: 30, rd: 20, wsc: 10, wcf: 10, jr: 15, tt: 30, co: 60, bk: 30, tp: 45, 'st:task': 30, 'st:reading': 45, 'st:assignment': 60, 'st:quiz': 30, 'st:exam': 90 };

// how long a workout takes: the time or distance written down for a run or ride, else your recent times for that kind
let wmem = null, wmemFor = null;
function workoutMins(w) {
  const cat = W.category(w);
  if (wmemFor != W.all()) {
    wmemFor = W.all(); wmem = {};
    for (const x of W.all()) if (x.duration_sec > 300) (wmem[W.category(x)] ||= []).push(x);
    for (const k in wmem) { const l = wmem[k].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map(x => x.duration_sec / 60).sort((a, b) => a - b); wmem[k] = l[l.length >> 1]; }
  }
  if (cat == 'Run' || cat == 'Bike') {
    let mi = 0, min = 0; for (const s of w.items.flatMap(i => i.segs || [])) { const t = minutes(s.time); if (t) min += t; else mi += +s.dmax || +s.dist || 0; }
    if (mi || min) return Math.max(mi ? 20 : 10, Math.min(480, Math.round((min + (mi ? mi * (cat == 'Run' ? 10 : 4.2) + 10 : 0)) / 5) * 5));
  }
  return Math.max(10, Math.round((wmem[cat] || { Lift: 60, Run: 45, Bike: 60, Circuit: 45, Rehab: 20 }[cat] || 45) / 5) * 5);
}

// which memory of lengths a thing shares: one per journal, per kind of coursework, …
const lenKey = key => { const [t, a, b] = key.split(':'); if (t == 'wo' || D.isSlot(t)) return null; if (t == 'jr') return key; if (t == 'my') { const x = D.taskById(a); return x?.rep || D.isParent(x) ? key : t; } if (t == 'st') { const k = loadOf(a)?.tasks.find(x => x.id == b); return `st:${k?.kind || 'task'}`; } return t; };
export const lenFor = (it, leaf) => { const k = lenKey(it.key); return +it.est || (k && S().p?.len?.[k]) || (!leaf && D.isParent(it.own) && together(it.own)) || (k && MINS[k]) || (it.key.startsWith('jr') ? MINS.jr : 30); };
// what's under a to-do, one after the other
const together = t => Math.max(10, Math.ceil(D.refsOf(t).reduce((n, k) => { const it = k.startsWith('s:') ? null : resolve(k, undefined, true); return n + (it ? lenFor(it, true) : 5); }, 0) / 5) * 5);
export function rememberLen(key, len) {
  const k = lenKey(key), p = S().p; if (!k || !p || (p.len ||= {})[k] == len) return;
  p.len[k] = len; state.save();
}

const loadOf = id => S().st?.loads.find(l => l.id == id);
const topicOf = id => S().st?.topics.find(t => t.id == id);
const activeLoad = (l, d) => l.start <= Dt.addDays(d, 7) && d <= l.end;

// ---------- one thing ----------
const mk = (key, sec, kind, title, o = {}) => ({ key, sec, kind, title: cut(String(title || '').trim() || 'Untitled', 140), sub: '', done: false, ...o });

// Your own to-dos. One that repeats is a thing of its own on each of its days, so `d` says which.
const secOf = t => (t.sec != 'mine' && SEC[t.sec] ? t.sec : 'mine');
const round = t => !!t.rep && !!D.dayOf(t);
const DAILY = /^(rd|wsc|wcf|wd2?|jr:.*)$/;
// Does it need a time that day, or just the day? A length asks for a time, and so does a deadline that has no day yet.
// With things under it, it asks for one if any of them does.
export const needs = t => (t.plan != null ? !!t.plan : !!t.est || (!t.date && !!t.due) || !!t.refs?.some(asks));
const asks = k => { if (/^(s|co|bk|tp):/.test(k)) return false; const c = k.startsWith('my:') && D.taskById(k.slice(3)); return c ? needs({ ...c, refs: null }) : !k.startsWith('my:') && D.markOf(k, '*') != 'any'; };
// it comes so often that a missed one makes way for the next, instead of waiting to be done
const most = t => (t.rep.f == 'day' && (t.rep.n || 1) < 3) || (t.rep.f == 'week' && (t.rep.n || 1) == 1 && t.rep.days?.length > 3), often = t => most(t) || !!t.refs?.some(k => DAILY.test(k));
const key1 = t => 'my:' + t.id, skipped = (t, d) => D.markOf(key1(t), d) == 'skip';
// done on one of its days: said so, or all that's under it is (2 in hist: it was, at the time; 0: it wasn't)
const doneAs = (t, d, ps) => { const v = t.hist?.[d], gone = d < Dt.today(); if (v ? v != 2 || gone : v === 0 && gone) return !!v; ps ??= D.refsOf(t).length ? partsOf(t, d) : []; return ps.length ? ps.every(p => p.done) : !!v; };
D.setWent((t, d) => (doneAs(t, d) ? 2 : 0));
const missed = (t, d) => { if (often(t) || D.comes(t, d)) return null; const x = D.lastBefore(t, d); return x && !doneAs(t, x) && !skipped(t, x) ? x : null; };
// the one of its days that's up: today's, one that was missed, or the next
const upNext = t => { const td = Dt.today(); return D.comes(t, td) && !doneAs(t, td) && !skipped(t, td) ? td : missed(t, td) || D.nextAfter(t, td) || D.dayOf(t); };
function fromMine(t, d = Dt.today(), leaf) {
  const r = round(t), x = r ? D.occOf(t, d) : null, a = D.areaOf(t.area), sec = secOf(t), when = x || t.date || t.due;
  const it = mk(key1(t), sec, r ? 'daily' : 'once', t.title, { sub: sec == 'mine' ? a?.name || '' : '', est: t.est, when, due: !t.date && !!t.due, deadline: r ? null : t.due, done: !!t.done, area: t.area, dot: a?.color, pri: t.pri, rep: t.rep, some: t.some, href: '#planner/list', at: t.at, own: t });
  if (!leaf && D.refsOf(t).length) it.parts = partsOf(t, r ? x : when || Dt.today());
  if (r) { it.round = true; it.often = often(t); it.done = doneAs(t, x, it.parts || (leaf && D.isParent(t) ? [] : undefined)); }
  return it;
}
// What's under a to-do on one of its days. What has an end is only there the next time it comes round, and on the day it was done.
function partsOf(t, d) {
  const out = [], td = Dt.today(), r = round(t), up = !r || d <= td || D.firstFrom(t, td) == d;
  for (const k of D.refsOf(t)) {
    if (k.startsWith('s:')) { const x = t.sub.find(x => 's:' + x.id == k); out.push({ id: k, t: x.t, done: D.stepDone(t, x, d), sec: secOf(t) }); continue; }
    const it = resolve(k, d, true); if (!it || it.off) continue;
    if (it.kind == 'once' && r && (it.done ? doneDay(k) != d : !up)) continue;
    if (it.round && !D.comes(it.own, d) && it.own.hist?.[it.when] != d && !(d <= td && it.when < d && !it.done && !it.often)) continue;
    if (it.kind == 'going') it.done = didOn(it, d);
    const o = { sec: it.sec, area: it.area, href: it.href, late: it.kind == 'once' && !it.done && it.when < td };
    if (it.parts && DAILY.test(k)) out.push(...it.parts.map(p => ({ ...o, id: `${k}|${p.id}`, t: p.t, done: p.done, ...(k == 'rd' && d == td && { href: `#worship/go/${p.id}` }) })));
    else out.push({ ...o, id: k, t: it.title, sub: it.kind == 'once' ? it.sub : '', done: it.done });
  }
  return out;
}
// a book or a course has no end to tick off, but it can be done for the day
const didOn = (it, d) => D.markOf(it.key, d) == 'done' || !!it.book?.sessions?.some(x => x.date == d);
// the day something with an end was finished, if it says so
const local = v => (v ? Dt.iso(new Date(v)) : null);
function doneDay(key) { const [t, a, b] = key.split(':'); return t == 'wo' ? W.byId(a)?.date : local((t == 'my' ? D.taskById(a) : t == 'bt' ? Mo.byId(a) : t == 'st' ? loadOf(a)?.tasks.find(x => x.id == b) : t == 'tt' ? topicOf(a)?.tasks.find(x => x.id == b) : null)?.doneAt); }
// what a thing is called apart from any day: Bible reading, not Genesis 22
export const nameOf = key => ({ rd: 'Bible reading', wsc: 'Catechism', wcf: 'Confession', wd: 'The day’s workout', wd2: 'The day’s second workout' })[key] || resolve(key, undefined, true)?.title || '';
const fromMoney = t => mk('bt:' + t.id, 'budget', 'once', t.title, { sub: Mo.kindName(t.kind), est: t.est, when: t.due, due: !!t.due, done: !!t.done, amt: +t.amt || 0, rep: t.rep, href: '#budget/tasks' });
const fromBill = x => mk(`bl:${x.month}:${x.id}`, 'budget', 'once', `Pay ${x.name}`, { sub: 'Bill', when: x.due, due: true, done: x.paid, amt: x.left || x.plan, bill: x, href: '#budget' });
// a workout is done once it's finished, or once its day has passed with something logged
const workoutDone = w => !!w.completed || (w.date < Dt.today() && logged(w));
const whole = d => W.all().filter(w => w.date == d && W.personOf(w) == 'me').sort((a, b) => (a.sort || 0) - (b.sort || 0));
const mine = d => whole(d).filter(w => !Pg.isSkipped(w));
// Two workout times in a day: each workout goes where its name says, morning or evening. Without a hint the first one goes
// first and the rest go second. Where a day has only one of the two times, everything is in it.
const LATE = /\b(evening|night|afternoon|pm)\b/i, EARLY = /\b(morning|am)\b/i;
export const isLate = w => LATE.test(W.title(w));
export function halves(l) { const first = l.find(w => !isLate(w)), a = w => !isLate(w) && (w == first || EARLY.test(W.title(w))); return [l.filter(a), l.filter(w => !a(w))]; }
export const slotOf = w => (!D.holds('wd2', w.date) ? 'wd' : !D.holds('wd', w.date) || halves(whole(w.date))[1].some(x => x.id == w.id) ? 'wd2' : 'wd');
// the workouts a standing time stands for: the day's, minus any that have a time of their own
export const slotWorkouts = (d, key = 'wd') => mine(d).filter(w => slotOf(w) == key && !D.planned('wo:' + w.id).some(o => o.d == d));
const fromWorkout = w => mk('wo:' + w.id, 'workout', 'once', W.title(w), { sub: W.category(w) + (W.who() == 'both' && W.personOf(w) == 'her' ? ' · Hers' : ''), est: workoutMins(w), when: w.date, done: workoutDone(w), href: `#workout/today/${w.date}`, dated: true, w });
const fromEvent = (e, t) => mk(`ev:${e.id}:${t.t}`, 'workout', 'once', t.t, { sub: `For ${e.name}`, when: e.date, due: true, done: !!t.done, href: `#workout/events/e/${e.id}` });
const fromStudy = (l, k) => { const c = l.courses.find(x => x.id == k.course), big = ['quiz', 'exam'].includes(k.kind); return mk(`st:${l.id}:${k.id}`, 'study', 'once', k.title, { sub: [c?.name, KIND[k.kind || 'task']].filter(Boolean).join(' · '), est: k.est, when: k.date, due: !['task', undefined].includes(k.kind), big, done: !!k.done, dot: ink(c?.color), course: c?.id, href: `#study/l/${l.id}/day/${k.date}` }); };
const fromTopicTask = (t, k) => mk(`tt:${t.id}:${k.id}`, 'study', 'once', k.title, { sub: t.name, est: k.est, when: k.date, done: !!k.done, href: `#study/personal/${t.id}` });
const fromCourse = (l, c) => mk(`co:${l.id}:${c.id}`, 'study', 'going', c.name, { sub: 'Course', est: c.ses, wk: +c.wk || 0, dot: ink(c.color), href: `#study/l/${l.id}/c/${c.id}` });
export const bookGoal = (t, b) => U.readingGoal(b, Dt.today(), D.planned(`bk:${t.id}:${b.id}`).filter(o => o.d >= Dt.today() && !o.done).map(o => o.d));
const fromBook = (t, b, d = Dt.today()) => { const g = b.status == 'reading' && d >= Dt.today() && bookGoal(t, b); return mk(`bk:${t.id}:${b.id}`, 'study', 'going', b.title, { sub: g && d <= b.by ? `Read to p. ${g.to(d)}` : b.author || t.name, est: b.ses, wk: +b.wk || 0, done: b.status == 'done', book: b, href: `#study/b/${t.id}/${b.id}` }); };
const fromTopic = t => mk(`tp:${t.id}`, 'study', 'going', t.name, { sub: 'Topic', est: t.ses, wk: +t.wk || 0, href: `#study/personal/${t.id}` });

function daily(key, d) {
  const td = Dt.today();
  if (D.isSlot(key)) {
    const l = slotWorkouts(d, key), one = l.length == 1;
    return mk(key, 'workout', 'daily', l.map(W.title).join(', ') || 'Workout', { sub: one ? W.category(l[0]) : 'Workout time', est: l.reduce((n, w) => n + workoutMins(w), 0), when: d, off: !l.length, done: l.length > 0 && l.every(workoutDone), parts: one ? null : l.map(w => ({ id: w.id, t: W.title(w), done: workoutDone(w) })), ws: l, w: one ? l[0] : null, href: `#workout/today/${d}` });
  }
  if (key == 'rd') {
    if (!S().w) return null;
    const rs = Wo.readings(d), left = rs.filter(r => !r.done).length;
    const parts = d <= td ? rs.map(r => ({ id: r.k, t: r.ref, sub: r.label, done: !!r.done })) : null;
    return mk('rd', 'worship', 'daily', d <= td ? rs.map(r => r.ref).join(', ') : 'Bible reading', { sub: 'Bible reading', when: d, done: d <= td && !left, parts, href: d < td && d >= Dt.addDays(td, -14) ? `#worship/today/${d}` : d == td && left ? '#worship/go' : '#worship' });
  }
  if (key == 'wsc') { const q = Wo.wscState(d); return q && mk('wsc', 'worship', 'daily', q.wait ? 'Catechism review' : `Catechism question ${q.n}`, { sub: q.wait ? `Question ${q.n} comes ${D.relMid(q.wait)}` : q.q ? cut(q.q, 90) : 'Shorter Catechism', when: d, done: q.done, href: d == td ? '#worship/go/wsc' : '#worship/catechism' }); }
  if (key == 'wcf') { const c = Wo.wcfState(d); return c && mk('wcf', 'worship', 'daily', c.ref ? `Confession ${c.ref}` : 'Confession', { sub: c.t || 'Westminster Confession', when: d, done: c.done, href: d == td ? '#worship/go/wcf' : '#worship' }); }
  const j = S().j?.journals.find(x => 'jr:' + x.id == key); if (!j) return null;
  const st = Jo.status(j, d);
  return mk(key, 'journal', 'daily', j.name, { sub: j.topic ? cut(j.topic, 80) : Jo.cadText(j), when: d, done: st == 'done', off: st == 'off', period: Jo.periodDays(j, d), href: `#journal/e/${j.id}/${d}${st == 'done' ? '' : '/edit'}` });
}

// The thing a key points at, as of day d. null when it no longer exists.
// (leaf: without what's under it)
export function resolve(key, d = Dt.today(), leaf = false) {
  const [t, a, ...r] = String(key).split(':'), b = r.join(':');
  if (t == 'my') { const x = D.taskById(a); return x ? fromMine(x, d, leaf) : null; }
  if (t == 'bt') { const x = Mo.byId(a); return x ? fromMoney(x) : null; }
  if (t == 'bl') { const x = Mo.billBy(a, b); return x ? fromBill(x) : null; }
  if (t == 'wo') { const w = W.byId(a); return w ? fromWorkout(w) : null; }
  if (t == 'ev') { const e = E.byId(a), x = e?.tasks?.find(y => y.t == b); return x ? fromEvent(e, x) : null; }
  if (t == 'st') { const l = loadOf(a), k = l?.tasks.find(x => x.id == b); return k ? fromStudy(l, k) : null; }
  if (t == 'tt') { const p = topicOf(a), k = p?.tasks.find(x => x.id == b); return k ? fromTopicTask(p, k) : null; }
  if (t == 'co') { const l = loadOf(a), c = l?.courses.find(x => x.id == b); return c ? fromCourse(l, c) : null; }
  if (t == 'bk') { const p = topicOf(a), x = p?.books.find(y => y.id == b); return x ? fromBook(p, x, d) : null; }
  if (t == 'tp') { const p = topicOf(a); return p ? fromTopic(p) : null; }
  return daily(key, d);
}

D.setEmpty((k, d, b) => { if (D.isSlot(k)) return !slotWorkouts(d, k).length; const t = b.rep && k.startsWith('my:') && D.taskById(k.slice(3)); return !!t && d >= Dt.today() && (round(t) ? !D.comes(t, d) || skipped(t, d) : t.done && local(t.doneAt) < d); });
// a time that follows the workouts is as long as they take, with whatever else is in it
D.setFit((b, d) => (b.refs || []).reduce((n, k) => { const it = resolve(k, d); return n + (it ? (D.isSlot(k) ? it.est : lenFor(it)) : 0); }, 0));
D.setFinished(o => !!o.b.refs?.length && o.b.refs.every(k => { const it = resolve(k, o.d); return it && it.kind != 'going' && it.done; }));
// What a thing holds, line by line, for a block tall enough to show it
export const lines = it => (it.ws || (it.w ? [it.w] : [])).flatMap(w => w.items.filter(i => i.status != 'skipped').map(i => [`${X.byId(i.ex)?.name || 'Exercise'} ${W.itemText(i, w)}`.trim(), false]));

// ---------- everything ----------
// Things with an end, done or not
function once() {
  const out = [], s = S();
  for (const t of D.tasks()) if (!round(t)) out.push(fromMine(t));
  for (const t of Mo.all()) out.push(fromMoney(t));
  for (const w of W.all()) if (W.personOf(w) == 'me' && !Pg.isSkipped(w)) out.push(fromWorkout(w));   // your own, whoever Workout is showing
  for (const e of E.upcoming()) if (e.status != 'skipped' && e.status != 'done') for (const t of e.tasks || []) out.push(fromEvent(e, t));
  for (const l of s.st?.loads || []) for (const k of l.tasks) out.push(fromStudy(l, k));
  for (const t of s.st?.topics || []) for (const k of t.tasks) out.push(fromTopicTask(t, k));
  return out;
}
const bills = d => Mo.bills(d.slice(0, 7)).map(fromBill);
const dailyKeys = () => [...(S().w ? ['rd', 'wsc', 'wcf'].filter(k => !(S().w.hide || {})[k]) : []), ...(S().j?.journals || []).map(j => 'jr:' + j.id)];
export function dailyOn(d) { return dailyKeys().map(k => daily(k, d)).filter(x => x && !x.off && D.markOf(x.key, d) != 'skip'); }
// your own that repeat: the ones that come on a day, and each of them on the day that's up
const rounds = d => D.tasks().filter(t => round(t) && !t.some && D.comes(t, d) && !skipped(t, d)).map(t => fromMine(t, d));
const ups = () => D.tasks().filter(t => round(t) && !t.done).map(asUp);
// one of your own as a list shows it: a repeating one on the day that's up
export const asUp = t => { if (!round(t)) return fromMine(t); const x = upNext(t), it = fromMine(t, x); return x < Dt.today() ? { ...it, late: true } : it; };

// Ongoing things: this term's courses, the books you're reading, topics with a weekly aim
export function going(d = Dt.today()) {
  const st = S().st; if (!st) return [];
  return [...st.loads.filter(l => activeLoad(l, d)).flatMap(l => l.courses.map(c => fromCourse(l, c))),
    ...st.topics.flatMap(t => [...t.books.filter(b => b.status == 'reading').map(b => fromBook(t, b, d)), ...(+t.wk ? [fromTopic(t)] : [])])];
}
// Minutes planned in d's week toward an ongoing thing. A course counts the blocks for its tasks too.
export const weekMins = (it, d) => weekSplit(it, d).all;
// { all, done }: how much of it has a time, and how much of that is behind you
export function weekSplit(it, d) {
  const mon = Dt.mondayOf(d), [t, a, b] = it.key.split(':');
  const mine = k => k == it.key || (t == 'co' && k.startsWith(`st:${a}:`) && loadOf(a)?.tasks.find(x => `st:${a}:${x.id}` == k)?.course == b) || (t == 'tp' && (k.startsWith(`bk:${a}:`) || k.startsWith(`tt:${a}:`)));
  const r = { all: 0, done: 0 };
  for (let i = 0; i < 7; i++) for (const o of D.on(Dt.addDays(mon, i))) if ((o.b.refs || []).some(mine)) { r.all += o.len; if (D.isDone(o)) r.done += o.len; }
  return r;
}
// Study time already on the planner that day for something ongoing
export const sessions = d => D.on(d).filter(o => (o.b.refs || []).some(k => /^(co|bk|tp):/.test(k) && resolve(k, d)));
// The record behind an ongoing thing, where its weekly aim (wk) and session length (ses) are kept, and the days it runs between
export const record = key => { const [t, a, b] = key.split(':'); return t == 'co' ? loadOf(a)?.courses.find(x => x.id == b) : t == 'bk' ? topicOf(a)?.books.find(x => x.id == b) : t == 'tp' ? topicOf(a) : null; };
export const runs = key => { const [t, a] = key.split(':'), l = t == 'co' && loadOf(a), r = record(key); return l ? [l.start, l.end] : [null, t == 'bk' ? r?.by || null : null]; };

// The to-do that takes care of something on day d, because it's under it: that is what gets the time. What comes round again goes
// with it: on its days, on one that's skipped, and on the days between if it comes most days (worship on weekdays: nothing to plan
// for it on a Saturday). What has a day of its own doesn't; a deadline that falls before the to-do's day still stands on its own.
const holds = (t, x) => D.comes(t, x) || (most(t) && !!D.lastBefore(t, x) && !!D.firstFrom(t, x));
export function cover(it, d = Dt.today()) {
  const t = D.parentOf(it.key) || (it.w && it.kind == 'once' && W.personOf(it.w) == 'me' && D.parentOf(slotOf(it.w))); if (!t || D.isParent(it.own)) return null;
  const f = D.dayOf(t), td = Dt.today(), on = x => (round(t) ? D.comes(t, x) && !skipped(t, x) : f == x);
  if (it.kind == 'daily') return f && (round(t) ? holds(t, it.when) : f == it.when) ? t : null;
  if (it.kind != 'once') return f && on(d) ? t : null;
  if (!it.when) return t;
  if (!f) return null;
  if (it.dated) return on(it.when) ? t : null;
  if (!it.due) return t;
  const up = round(t) ? upNext(t) : f < td ? td : f; return up && up <= (it.when < td ? td : it.when) ? t : null;
}

// Is it looked after? { state: no | part | yes, mins, next: the next block for it, or { d, any: true } for a day without a time,
// any: it needs no time, skip: not that day, in: the to-do it's under }
export function plan(it, d = Dt.today()) {
  const td = Dt.today(), up = cover(it, d);
  if (up) { const x = fromMine(up, it.kind == 'daily' ? it.when : it.kind == 'going' ? d : round(up) ? upNext(up) : td); return { ...plan(x, x.when || td), state: 'yes', in: x }; }
  const day = (x, o) => ({ state: 'yes', any: true, mins: 0, blocks: [], next: { d: x < td && d >= td ? td : x, any: true }, ...o }), free = it.own && it.when && !needs(it.own);
  let all = D.planned(it.key), key = it.key;
  // a workout is also covered by the standing workout time on its day
  if (!all.length && it.key.startsWith('wo:') && it.w && W.personOf(it.w) == 'me') { const k = slotOf(it.w); all = D.on(it.when).filter(o => o.b.refs?.includes(k)); if (!all.length && !D.marked(key).length && it.when >= td && (D.markOf(k, it.when) == 'any' || D.markOf(k, '*') == 'any')) return day(it.when); }
  if (it.kind == 'daily') {
    const [a, z] = it.period || (it.round ? [it.when, it.when] : [d, d]); let os = all.filter(o => o.d >= a && o.d <= z);
    const x = it.round ? away(it) : []; os = [...os, ...x.filter(o => o.b)];
    if (!os.length) {
      const m = x[0] || D.marked(key).find(x => x.d >= a && x.d <= z); if (m || free || D.markOf(key, '*') == 'any') return day(m?.d || (it.round ? it.when : d));
      if (D.markOf(key, it.round ? it.when : d) == 'skip') return { state: 'yes', skip: true, mins: 0, blocks: [] };
    }
    return { state: os.length ? 'yes' : 'no', next: os.find(o => o.d >= td) || os[0], mins: os.reduce((n, o) => n + o.len, 0), blocks: os };
  }
  const ahead = all.filter(o => o.d >= td && !o.done), mins = all.filter(o => o.done || o.d >= td).reduce((n, o) => n + o.len, 0), m = ahead.length ? null : D.marked(key).find(x => x.v == 'any' && x.d >= td);
  if (it.kind == 'going') { const got = weekMins(it, d); return { state: it.wk && got < it.wk ? (got ? 'part' : 'no') : got ? 'yes' : 'no', mins: got, next: ahead[0] || (m && { d: m.d, any: true }), blocks: all }; }
  if (!ahead.length && (m || free)) return day(m?.d || it.when, { mins, blocks: all });
  const part = ahead.length && !it.key.startsWith('wo:') && +it.est && mins < it.est;
  return { state: !ahead.length ? 'no' : part ? 'part' : 'yes', mins, next: ahead[0], blocks: all };
}
const open = it => !it.done && plan(it).state != 'yes';
// One of the days of a repeating to-do can be done on another day than its own: the blocks and marks that say so
const away = it => { const t = it.own, there = o => o.d >= Dt.today() && o.d != it.when && !D.comes(t, o.d) && D.occOf(t, o.d) == it.when; return [...D.planned(it.key).filter(o => !o.rep && !o.done && there(o)), ...D.marked(it.key).filter(m => m.v == 'any' && there(m))]; };

// Something for a whole week or month is only pressing on its last day
const dueOn = (x, d) => !x.period || d >= x.period[1];

// The list beside a day: everything that still needs a time, most pressing first.
// Groups: [{ id, name, items }]. `all` also keeps the things that already have one, or need none.
export function toPlan(d, { ahead = 14, all = false } = {}) {
  const td = Dt.today(), one = once(), keep = it => { if (it.done) return false; const p = plan(it, d); return !p.in && !p.skip && (all || p.state != 'yes'); };
  const bl = [...new Map([...bills(td), ...bills(d), ...bills(Dt.addDays(d, ahead))].map(x => [x.key, x])).values()];
  const dated = [...one.filter(x => x.when), ...bl], end = Dt.addDays(d, ahead), mine = d >= td ? rounds(d) : [], next = d >= td ? ups().filter(x => !x.some && !mine.some(y => y.key == x.key)) : [];
  const late = d >= td ? [...dated.filter(x => x.when < td && keep(x) && !(x.key.startsWith('wo:') && x.when < Dt.addDays(td, -3))), ...next.filter(x => x.late && keep(x))].map(x => ({ ...x, late: true })) : [];
  const every = d >= td ? dailyOn(d).filter(keep) : [], day = [...dated.filter(x => x.when == d && keep(x)), ...mine.filter(keep), ...every.filter(x => dueOn(x, d))];
  const soon = d >= td ? [...dated.filter(x => x.when > d && x.when <= end && (x.due || x.big || !x.dated) && !x.key.startsWith('wo:') && keep(x)), ...next.filter(x => !x.often && x.when > d && x.when <= end && keep(x))] : [];
  const dl = d >= td ? one.filter(x => x.deadline && x.deadline != x.when && x.deadline > d && x.deadline <= end && keep(x) && !day.some(y => y.key == x.key)) : [];
  const aim = [...every.filter(x => !dueOn(x, d)), ...(d >= td ? going(d).filter(x => x.wk && !cover(x, d) && plan(x, d).state != 'yes').map(x => ({ ...x, left: x.wk - weekMins(x, d) })) : [])];
  const any = one.filter(x => !x.when && !x.some && keep(x));
  const free = going(d).filter(x => !x.wk && !cover(x, d));
  const by = (a, b) => (a.when || '').localeCompare(b.when || '') || (b.big || 0) - (a.big || 0);
  const order = { workout: 0, worship: 1, study: 2, budget: 3, journal: 4, mine: 5 };
  return [
    { id: 'late', name: 'Overdue', items: late.sort(by) },
    { id: 'day', name: d == td ? 'Today' : D.rel(d), items: day.sort((a, b) => order[a.sec] - order[b.sec]) },
    { id: 'aim', name: 'Left for the week', items: aim },
    { id: 'soon', name: 'Coming up', items: [...soon, ...dl].sort(by) },
    { id: 'any', name: 'No day yet', items: any.sort((a, b) => (a.pri || 9) - (b.pri || 9) || (a.sec == 'mine' ? 0 : 1) - (b.sec == 'mine' ? 0 : 1)) },
    { id: 'free', name: 'Keep going', items: free },
  ].filter(g => g.items.length);
}
// How many things for a day still have no time (for badges and the month)
export function countToPlan(d) {
  const td = Dt.today(); if (d < td) return 0;
  const n = [...once().filter(x => x.when == d), ...bills(d).filter(x => x.when == d), ...rounds(d), ...dailyOn(d).filter(x => dueOn(x, d))].filter(x => !x.done && plan(x, d).state == 'no');
  return n.length;
}
export function daySummary(dates) {   // the same, for many days at once
  const td = Dt.today(), one = once(), months = [...new Set(dates.map(d => d.slice(0, 7)))], bl = months.flatMap(m => bills(m + '-01'));
  const out = new Map(dates.map(d => [d, { left: [], ...strip(d, one, bl) }]));
  for (const x of [...one, ...bl]) if (x.when && out.has(x.when) && x.when >= td && !x.done && plan(x, x.when).state == 'no') out.get(x.when).left.push(x);
  for (const d of dates) if (d >= td) out.get(d).left.push(...[...rounds(d), ...dailyOn(d).filter(x => dueOn(x, d))].filter(x => !x.done && plan(x, d).state == 'no'));
  return out;
}

// ---------- a day without the hours ----------
// What a day holds that has no time: { flags: events, deadlines, classes; items: the things to do, open ones first, then what's
// left over from before (late), then what's done }. Items show under the day they were given, or were done on.
export function strip(d, one = once(), bl = bills(d)) {
  const td = Dt.today(), p = S().p, timed = new Set(D.on(d).flatMap(o => o.b.refs || [])), got = new Map(), mine = rounds(d);
  const put = (it, o) => { if (it && !it.off && !got.has(it.key) && !timed.has(it.key) && !cover(it, d)) got.set(it.key, { ...it, ...o }); };
  for (const [k, v] of Object.entries(p?.days?.[d] || {})) if (v != 'skip') put(resolve(k, d), v == 'done' ? { done: true } : null);
  for (const [k, v] of Object.entries(p?.days?.['*'] || {})) if (v == 'any' && D.markOf(k, d) != 'skip') { const it = resolve(k, d); if (it && (d >= td || it.done) && !elsewhere(it, d)) put(it); }
  for (const it of mine) if (!needs(it.own) && !elsewhere(it, d)) put(it);
  for (const t of D.tasks()) if (round(t)) for (const [x, v] of Object.entries(t.hist || {})) if (v === d && x != d) put(fromMine(t, d));   // done here, though it was for another day
  for (const it of one) {
    if (!it.own || !it.when || it.some) continue;
    if (it.done) { if (doneDay(it.key) == d) put(it); continue; }
    if (needs(it.own) || elsewhere(it, d)) continue;
    if (it.when == d) put(it); else if (d == td && it.when < td) put(it, { late: true });
  }
  if (d == td) for (const it of ups()) if (it.late && !it.some && !needs(it.own) && !elsewhere(it, d)) put(it);
  const items = [...got.values()], n = x => (x.done ? 2 : x.late ? 1 : 0), flags = flagsOn(d, one, bl, mine);
  for (const f of flags) if (f.key && got.has(f.key)) got.get(f.key).tag = f.tag;
  return { items: items.map((x, i) => [x, i]).sort(([a, i], [b, j]) => n(a) - n(b) || (a.pri || 9) - (b.pri || 9) || i - j).map(x => x[0]), flags: flags.filter(f => !got.has(f.key)) };
}
// it has been given another day
const elsewhere = (it, d) => (it.round ? away(it) : it.kind == 'once' ? D.planned(it.key).filter(o => !o.done && o.d >= Dt.today()) : []).some(o => o.d != d);
// Put a thing on a day without a time (inside a change). `every`: that's how it is each time it comes round (false: not any more).
export function anyTime(p, key, d, every) {
  const it = resolve(key, d, true), t = it?.own; if (!it) return;
  if (t && !it.round) { for (const o of [...D.planned(key)]) if (!o.done && o.d >= Dt.today()) D.untime(key, o.d, true); t.date = d; t.plan = 0; delete t.some; return; }
  if (it.kind == 'daily') D.untime(key, d, every);
  if (every != null) { if (t) t.plan = every ? 0 : 1; else D.say(p, key, '*', every ? 'any' : null); if (every) { if (D.markOf(key, d)) D.say(p, key, d, null); return; } }
  if (it.kind == 'once') { for (const m of D.marked(key)) if (m.v == 'any' && m.d >= Dt.today()) D.say(p, key, m.d, null); }   // it moves from the day it had
  if (it.round) for (const m of away(it)) if (!m.b) D.say(p, key, m.d, null);
  const at = D.markOf(key, d); if (t && D.comes(t, d) && !needs(t)) { if (at) D.say(p, key, d, null); } else D.say(p, key, d, 'any');
}
// Not that day after all: it comes back the next time it's due
export const notOn = (p, key, d) => { const it = resolve(key, d, true); if (it) { D.untime(key, d); D.say(p, key, it.round ? it.when : d, 'skip'); } };
export const always = key => { const t = key.startsWith('my:') && D.taskById(key.slice(3)); return t ? !needs(t) : D.markOf(key, '*') == 'any'; };

// ---------- fixed on the day ----------
// Class times: shown on the day, planned around, changed in Study
export function fixed(d) {
  return (S().st?.loads || []).flatMap(l => U.classesOn(l, d).filter(c => D.fromHM(c.time) != null).map(c => { const at = D.fromHM(c.time), z = D.fromHM(c.until); return { id: `cl:${c.id}`, at, len: z > at ? z - at : 50, title: c.name, sub: c.meets || 'Class', dot: ink(c.color), href: `#study/l/${l.id}/c/${c.id}` }; })).sort((a, b) => a.at - b.at);
}
// Across the top of a day: events, deadlines, classes with no set time
function flagsOn(d, one, bl, own = rounds(d)) {
  return [...E.onDate(d).filter(e => e.status != 'skipped').map(e => ({ sec: 'workout', title: e.name, tag: 'Event', href: `#workout/events/e/${e.id}` })),
    ...[...one, ...bl, ...own].filter(x => (x.when == d && x.due) || x.deadline == d).filter(x => !x.key.startsWith('ev:')).map(x => ({ sec: x.sec, key: x.key, title: x.title, tag: x.big ? x.sub.split(' · ').at(-1) : 'Due', it: x, big: x.big, done: x.done, dot: x.dot, area: x.area, href: x.href, amt: x.amt })),
    ...(S().st?.loads || []).flatMap(l => U.classesOn(l, d).filter(c => D.fromHM(c.time) == null).map(c => ({ sec: 'study', title: c.name, tag: 'Class', dot: ink(c.color), href: `#study/l/${l.id}/c/${c.id}` })))];
}
export const flags = d => flagsOn(d, once(), bills(d));

// Everything open, by section, for the list page
export function everything() {
  const td = Dt.today();
  const free = l => l.filter(x => !cover(x, td));   // (what's under a to-do is listed there)
  return { once: free([...once().filter(x => !(x.key.startsWith('wo:') && x.when < Dt.addDays(td, -3))), ...ups(), ...new Map([...bills(td), ...bills(Dt.addDays(td, 28))].map(x => [x.key, x])).values()].filter(x => !x.done)), daily: free(dailyOn(td)), going: free(going(td)) };
}
// What a section has coming on the planner and what it still needs a time for
export function forSection(sec, days = 14) {
  const td = Dt.today(), end = Dt.addDays(td, days), next = [];
  for (let i = 0; i <= days && next.length < 30; i++) for (const o of D.on(Dt.addDays(td, i))) if (!o.done && (o.b.refs || []).some(k => { const it = resolve(k, o.d, true); return it && (it.sec == sec || (it.own?.refs || []).some(x => resolve(x, o.d, true)?.sec == sec)); })) next.push(o);
  const left = [...[...once(), ...ups()].filter(x => x.sec == sec && !x.done && !x.some && (x.when ? x.when <= end : true)), ...(sec == 'budget' ? [...bills(td), ...bills(end)] : []), ...dailyOn(td).filter(x => x.sec == sec), ...(sec == 'study' ? going(td).filter(x => x.wk) : [])]
    .filter((x, i, l) => l.findIndex(y => y.key == x.key) == i && !x.done && (!x.when || x.when <= end) && !(x.key.startsWith('wo:') && x.when < td) && open(x));
  return { next, left };
}

// ---------- checking off ----------
// Marks the thing itself done (or not), in its own section. Returns { msg, act: [label, fn] } for the toast, or null.
// 'open' means it can't be ticked from here and needs its own page.
export function toggle(key, d = Dt.today()) {
  const it = resolve(key, d); if (!it) return null;
  const [t, a, ...r] = key.split(':'), b = r.join(':'), was = it.done;
  if (t == 'my') return tickMine(it, d);
  if (it.kind == 'going') { const v = didOn(it, d); D.change(v ? 'Not done' : 'Done for the day', p => D.say(p, key, d, v ? (D.parentOf(key) ? null : 'any') : 'done')); const act = !v && afterSession(key); return act ? { msg: 'Done for the day.', act } : v && didOn(it, d) ? { msg: 'You logged pages in it that day.' } : null; }
  if (t == 'bt') return Mo.toggle(a);
  if (t == 'bl') return was ? { open: it.href } : { pay: [a, b] };
  if (t == 'wo' || D.isSlot(t)) {
    const l = t == 'wo' ? [W.byId(a)] : it.ws; for (const w of l) if (workoutDone(w) == was) Pg.checkOff(w, !was); D.emit();
    return was ? (l.some(w => logged(W.byId(w.id))) ? { msg: 'It still has sets logged.', act: ['Open it', () => { location.hash = it.href; }] } : null) : { msg: 'Done as planned.', act: ['Change what I did', () => { location.hash = it.href; }] };
  }
  if (t == 'ev') { const e = E.byId(a), i = e.tasks.findIndex(x => x.t == b); E.toggle(a, 'tasks', i).catch(() => {}); return null; }
  if (t == 'st' || t == 'tt') { const k = (t == 'st' ? loadOf(a) : topicOf(a)).tasks.find(x => x.id == b); k.done = !k.done; k.doneAt = k.done ? new Date().toISOString() : null; state.save(); D.emit(); return null; }
  if (key == 'rd') {
    let msg = '';
    if (was) for (const k of ['pr', 'ps', 'b']) { if (Wo.readings(d).find(x => x.k == k).done) Wo.undo(d, k); }
    else for (const p of Wo.readings(d)) if (!p.done) msg = Wo.advance(d, p.k) || msg;
    state.save(); D.emit(); return msg ? { msg } : null;
  }
  if (key == 'wsc') { Wo.practiced(d, !was); D.emit(); return null; }
  if (key == 'wcf') { Wo.wcfToggle(d); D.emit(); return null; }
  if (t == 'jr') return was ? { open: it.href } : { msg: `${it.title} is done once it's written.`, act: ['Write it', () => { location.hash = it.href; }] };
  return null;
}
// Ticking a to-do ticks what's under it too, as far as that can be done from here (a bill wants its amount, a journal has to be
// written). Unticking it takes back what it ticked; if that's not known any more and everything under it is done, all of it.
const took = new Map();
function tickMine(it, d) {
  const t = it.own, r = it.round, x = r ? it.when : d, on = !it.done, id = `${t.id}|${x}`, key = it.key, ps = () => (r && x > Dt.today() ? [] : resolve(key, x)?.parts || []);
  const ahead = (D.dayOf(t) || '') > Dt.today() && !r, can = k => !/^(bl|jr):/.test(k) && !(ahead && DAILY.test(k.split('|')[0]));
  const flip = (ids, v) => { const l = []; for (const p of v ? ps() : ps().reverse()) if (p.done != v && (!ids || ids.includes(p.id)) && can(p.id)) { togglePart(key, p.id, x); l.push(p.id); } return l; };
  return D.together(() => {
    let l = [];
    D.change(on ? 'To-do checked' : 'To-do unchecked', () => {
      if (on) l = flip(null, true); else if (took.has(id)) flip(took.get(id), false);
      if (!r) { t.done = on; if (on) t.doneAt = new Date().toISOString(); else delete t.doneAt; }
      else { D.doneOn(t, x, !on ? null : x != d ? d : l.length || ps().length ? (ps().every(p => p.done) ? 2 : 1) : 1); if (!on && resolve(key, x)?.done) flip(null, false); }
    }, on ? () => flip(l, false) : null);
    if (on) took.set(id, l); else took.delete(id);
    const nx = on && r && !it.often && !t.done ? D.nextAfter(t, Dt.today()) : null; return nx ? { msg: `Done. Next is ${D.relShort(nx)}.` } : null;
  });
}
export function togglePart(key, id, d) {
  if (key.startsWith('my:')) {
    const it = resolve(key, d), t = it.own, x = it.round ? it.when : D.dayOf(t) || Dt.today(), [k, sub] = id.split('|');
    if (id.startsWith('s:')) { const s = t.sub.find(s => 's:' + s.id == id); if (s) D.change('Step checked', () => D.tickStep(t, s, x, !D.stepDone(t, s, x))); return null; }
    return sub ? togglePart(k, sub, x) : toggle(k, x);
  }
  if (D.isSlot(key)) { const w = W.byId(id); Pg.checkOff(w, !workoutDone(w)); D.emit(); return null; }
  if (key != 'rd') return null;
  const r = Wo.readings(d).find(x => x.k == id); let msg = '';
  if (r.done) { if (!Wo.undo(d, id)) msg = 'Undo the reading you logged after this one first.'; } else msg = Wo.advance(d, id);
  state.save(); D.emit(); return msg ? { msg } : null;
}
// Things to offer after a session on something ongoing
export function afterSession(key) {
  const [t, a, b] = key.split(':');
  if (t == 'bk') return ['Log pages', async () => { (await import('./study.js')).logReading(a, b); }];
  return null;
}
export const amount = it => (it.amt ? money(it.amt) : '');
export const colorOf = it => it.sec;

// ---------- what can go under a to-do ----------
// The everyday things first, then whatever else is open: [{ key, name, sub, sec, area }]
export function holdable(id, q = '') {
  const td = Dt.today(), all = everything(), keys = [...dailyKeys(), ...(W.all().some(w => w.date >= td && W.personOf(w) == 'me') ? ['wd'] : [])], seen = new Set(keys);
  const l = keys.map(k => { const s = k == 'wd' ? { sec: 'workout' } : resolve(k, td, true); return s && { key: k, name: nameOf(k), sub: '', sec: s.sec, every: true }; }).filter(Boolean);
  for (const it of [...all.once, ...all.going]) if (!seen.has(it.key)) { seen.add(it.key); l.push({ key: it.key, name: it.title, sub: [it.sub, it.when && !it.round ? `${it.due ? 'due ' : ''}${D.relShort(it.when)}` : ''].filter(Boolean).join(' · '), sec: it.sec, area: it.area }); }
  q = q.trim().toLowerCase();
  return l.filter(x => x.key != 'my:' + id && !(x.key.startsWith('my:') && D.isParent(D.taskById(x.key.slice(3)))) && (!q || `${x.name} ${x.sub}`.toLowerCase().includes(q)));
}
