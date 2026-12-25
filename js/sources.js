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
// An item: { key, sec, kind, title, sub, est, when, due, late, done, href, dot, amt, parts, wk }
//   kind: once (has an end) | daily (comes round again) | going (ongoing: any number of sessions)
//   when: the day it belongs to; due: true when that day is a deadline rather than the day to do it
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
const lenKey = key => { const [t, a, b] = key.split(':'); if (t == 'wo' || D.isSlot(t)) return null; if (t == 'jr') return key; if (t == 'st') { const k = loadOf(a)?.tasks.find(x => x.id == b); return `st:${k?.kind || 'task'}`; } return t; };
export const lenFor = it => { const k = lenKey(it.key); return +it.est || (k && S().p?.len?.[k]) || (k && MINS[k]) || (it.key.startsWith('jr') ? MINS.jr : 30); };
export function rememberLen(key, len) {
  const k = lenKey(key), p = S().p; if (!k || !p || (p.len ||= {})[k] == len) return;
  p.len[k] = len; state.save();
}

const loadOf = id => S().st?.loads.find(l => l.id == id);
const topicOf = id => S().st?.topics.find(t => t.id == id);
const activeLoad = (l, d) => l.start <= Dt.addDays(d, 7) && d <= l.end;

// ---------- one thing ----------
const mk = (key, sec, kind, title, o = {}) => ({ key, sec, kind, title: cut(String(title || '').trim() || 'Untitled', 140), sub: '', done: false, ...o });

const fromMine = t => mk('my:' + t.id, 'mine', 'once', t.title, { sub: D.areaOf(t.area)?.name || '', est: t.est, when: t.date || t.due, due: !t.date && !!t.due, deadline: t.due, done: !!t.done, area: t.area, dot: D.areaOf(t.area)?.color, pri: t.pri, rep: t.rep, some: t.some, href: '#planner/list', at: t.at });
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
export function resolve(key, d = Dt.today()) {
  const [t, a, ...r] = String(key).split(':'), b = r.join(':');
  if (t == 'my') { const x = D.taskById(a); return x ? fromMine(x) : null; }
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

D.setEmpty((k, d) => D.isSlot(k) && !slotWorkouts(d, k).length);
// a time that follows the workouts is as long as they take, with whatever else is in it
D.setFit((b, d) => (b.refs || []).reduce((n, k) => { const it = resolve(k, d); return n + (it ? (D.isSlot(k) ? it.est : lenFor(it)) : 0); }, 0));
D.setFinished(o => !!o.b.refs?.length && o.b.refs.every(k => { const it = resolve(k, o.d); return it && it.kind != 'going' && it.done; }));
// What a thing holds, line by line, for a block tall enough to show it
export const lines = it => (it.ws || (it.w ? [it.w] : [])).flatMap(w => w.items.filter(i => i.status != 'skipped').map(i => [`${X.byId(i.ex)?.name || 'Exercise'} ${W.itemText(i, w)}`.trim(), false]));

// ---------- everything ----------
// Things with an end, done or not
function once() {
  const out = [], s = S();
  for (const t of D.tasks()) out.push(fromMine(t));
  for (const t of Mo.all()) out.push(fromMoney(t));
  for (const w of W.all()) if (W.personOf(w) == 'me' && !Pg.isSkipped(w)) out.push(fromWorkout(w));   // your own, whoever Workout is showing
  for (const e of E.upcoming()) if (e.status != 'skipped' && e.status != 'done') for (const t of e.tasks || []) out.push(fromEvent(e, t));
  for (const l of s.st?.loads || []) for (const k of l.tasks) out.push(fromStudy(l, k));
  for (const t of s.st?.topics || []) for (const k of t.tasks) out.push(fromTopicTask(t, k));
  return out;
}
const bills = d => Mo.bills(d.slice(0, 7)).map(fromBill);
const dailyKeys = () => [...(S().w ? ['rd', 'wsc', 'wcf'].filter(k => !(S().w.hide || {})[k]) : []), ...(S().j?.journals || []).map(j => 'jr:' + j.id)];
export function dailyOn(d) { return dailyKeys().map(k => daily(k, d)).filter(x => x && !x.off); }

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

// Is this already on the planner? { state: no | part | yes, mins, next: the next block for it }
export function plan(it, d = Dt.today()) {
  const td = Dt.today(); let all = D.planned(it.key);
  // a workout is also covered by the standing workout time on its day
  if (!all.length && it.key.startsWith('wo:') && it.w && W.personOf(it.w) == 'me') { const k = slotOf(it.w); all = D.on(it.when).filter(o => o.b.refs?.includes(k)); }
  if (it.kind == 'daily') {
    const [a, z] = it.period || [d, d], os = all.filter(o => o.d >= a && o.d <= z);
    return { state: os.length ? 'yes' : 'no', next: os.find(o => o.d >= td) || os[0], mins: os.reduce((n, o) => n + o.len, 0), blocks: os };
  }
  const ahead = all.filter(o => o.d >= td && !o.done), mins = all.filter(o => o.done || o.d >= td).reduce((n, o) => n + o.len, 0);
  if (it.kind == 'going') { const got = weekMins(it, d); return { state: it.wk && got < it.wk ? (got ? 'part' : 'no') : got ? 'yes' : 'no', mins: got, next: ahead[0], blocks: all }; }
  const part = ahead.length && !it.key.startsWith('wo:') && +it.est && mins < it.est;
  return { state: !ahead.length ? 'no' : part ? 'part' : 'yes', mins, next: ahead[0], blocks: all };
}
const open = it => !it.done && plan(it).state != 'yes';

// Something for a whole week or month is only pressing on its last day
const dueOn = (x, d) => !x.period || d >= x.period[1];

// The list beside a day: everything that still needs a time, most pressing first.
// Groups: [{ id, name, items }]. `all` also keeps the things that already have one.
export function toPlan(d, { ahead = 14, all = false } = {}) {
  const td = Dt.today(), one = once(), keep = it => !it.done && (all || plan(it, d).state != 'yes');
  const bl = [...new Map([...bills(td), ...bills(d), ...bills(Dt.addDays(d, ahead))].map(x => [x.key, x])).values()];
  const dated = [...one.filter(x => x.when), ...bl], end = Dt.addDays(d, ahead);
  const late = d >= td ? dated.filter(x => x.when < td && keep(x) && !(x.key.startsWith('wo:') && x.when < Dt.addDays(td, -3))).map(x => ({ ...x, late: true })) : [];
  const every = d >= td ? dailyOn(d).filter(keep) : [], day = [...dated.filter(x => x.when == d && keep(x)), ...every.filter(x => dueOn(x, d))];
  const soon = d >= td ? dated.filter(x => x.when > d && x.when <= end && (x.due || x.big || !x.dated) && !x.key.startsWith('wo:') && keep(x)) : [];
  const dl = d >= td ? one.filter(x => x.deadline && x.deadline != x.when && x.deadline > d && x.deadline <= end && keep(x) && !day.some(y => y.key == x.key)) : [];
  const aim = [...every.filter(x => !dueOn(x, d)), ...(d >= td ? going(d).filter(x => x.wk && plan(x, d).state != 'yes').map(x => ({ ...x, left: x.wk - weekMins(x, d) })) : [])];
  const any = one.filter(x => !x.when && !x.some && keep(x));
  const free = going(d).filter(x => !x.wk);
  const by = (a, b) => (a.when || '').localeCompare(b.when || '') || (b.big || 0) - (a.big || 0);
  const order = { workout: 0, worship: 1, study: 2, budget: 3, journal: 4, mine: 5 };
  return [
    { id: 'late', name: 'Overdue', items: late.sort(by) },
    { id: 'day', name: d == td ? 'Today' : D.rel(d), items: day.sort((a, b) => order[a.sec] - order[b.sec]) },
    { id: 'aim', name: 'Left for the week', items: aim },
    { id: 'soon', name: 'Coming up', items: [...soon, ...dl].sort(by) },
    { id: 'any', name: 'Any time', items: any.sort((a, b) => (a.pri || 9) - (b.pri || 9) || (a.sec == 'mine' ? 0 : 1) - (b.sec == 'mine' ? 0 : 1)) },
    { id: 'free', name: 'Keep going', items: free },
  ].filter(g => g.items.length);
}
// How many things for a day still have no time (for badges and the month)
export function countToPlan(d) {
  const td = Dt.today(); if (d < td) return 0;
  const n = [...once().filter(x => x.when == d), ...bills(d).filter(x => x.when == d), ...dailyOn(d).filter(x => dueOn(x, d))].filter(x => !x.done && plan(x, d).state == 'no');
  return n.length;
}
export function daySummary(dates) {   // the same, for many days at once
  const td = Dt.today(), one = once(), months = [...new Set(dates.map(d => d.slice(0, 7)))], bl = months.flatMap(m => bills(m + '-01'));
  const out = new Map(dates.map(d => [d, { left: [], flags: flagsOn(d, one, bl) }]));
  for (const x of [...one, ...bl]) if (x.when && out.has(x.when) && x.when >= td && !x.done && plan(x, x.when).state == 'no') out.get(x.when).left.push(x);
  for (const d of dates) if (d >= td) out.get(d).left.push(...dailyOn(d).filter(x => dueOn(x, d) && !x.done && plan(x, d).state == 'no'));
  return out;
}

// ---------- fixed on the day ----------
// Class times: shown on the day, planned around, changed in Study
export function fixed(d) {
  return (S().st?.loads || []).flatMap(l => U.classesOn(l, d).filter(c => D.fromHM(c.time) != null).map(c => { const at = D.fromHM(c.time), z = D.fromHM(c.until); return { id: `cl:${c.id}`, at, len: z > at ? z - at : 50, title: c.name, sub: c.meets || 'Class', dot: ink(c.color), href: `#study/l/${l.id}/c/${c.id}` }; })).sort((a, b) => a.at - b.at);
}
// Across the top of a day: events, deadlines, classes with no set time
function flagsOn(d, one, bl) {
  return [...E.onDate(d).filter(e => e.status != 'skipped').map(e => ({ sec: 'workout', title: e.name, tag: 'Event', href: `#workout/events/e/${e.id}` })),
    ...[...one, ...bl].filter(x => (x.when == d && x.due) || x.deadline == d).filter(x => !x.key.startsWith('ev:')).map(x => ({ sec: x.sec, key: x.key, title: x.title, tag: x.big ? x.sub.split(' · ').at(-1) : 'Due', big: x.big, done: x.done, dot: x.dot, area: x.area, href: x.href, amt: x.amt })),
    ...(S().st?.loads || []).flatMap(l => U.classesOn(l, d).filter(c => D.fromHM(c.time) == null).map(c => ({ sec: 'study', title: c.name, tag: 'Class', dot: ink(c.color), href: `#study/l/${l.id}/c/${c.id}` })))];
}
export const flags = d => flagsOn(d, once(), bills(d));

// Everything open, by section, for the list page
export function everything() {
  const td = Dt.today();
  return { once: [...once().filter(x => !(x.key.startsWith('wo:') && x.when < Dt.addDays(td, -3))), ...new Map([...bills(td), ...bills(Dt.addDays(td, 28))].map(x => [x.key, x])).values()].filter(x => !x.done), daily: dailyOn(td), going: going(td) };
}
// What a section has coming on the planner and what it still needs a time for
export function forSection(sec, days = 14) {
  const td = Dt.today(), end = Dt.addDays(td, days), next = [];
  for (let i = 0; i <= days && next.length < 30; i++) for (const o of D.on(Dt.addDays(td, i))) if (!o.done && (o.b.refs || []).some(k => resolve(k, o.d)?.sec == sec)) next.push(o);
  const left = [...once().filter(x => x.sec == sec && !x.done && (x.when ? x.when <= end : true)), ...(sec == 'budget' ? [...bills(td), ...bills(end)] : []), ...dailyOn(td).filter(x => x.sec == sec), ...(sec == 'study' ? going(td).filter(x => x.wk) : [])]
    .filter((x, i, l) => l.findIndex(y => y.key == x.key) == i && !x.done && (!x.when || x.when <= end) && !(x.key.startsWith('wo:') && x.when < td) && open(x));
  return { next, left };
}

// ---------- checking off ----------
// Marks the thing itself done (or not), in its own section. Returns { msg, act: [label, fn] } for the toast, or null.
// 'open' means it can't be ticked from here and needs its own page.
export function toggle(key, d = Dt.today()) {
  const it = resolve(key, d); if (!it) return null;
  const [t, a, ...r] = key.split(':'), b = r.join(':'), was = it.done;
  if (t == 'my') { const x = D.toggleTask(a); return x && x != 'done' && x != 'open' ? { msg: `Done. Next is ${D.relShort(x)}.` } : null; }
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
export function togglePart(key, id, d) {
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
