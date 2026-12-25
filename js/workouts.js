// Planned workouts: cached on the device, stored in the Supabase "workouts" table.
import { ctx, cache, everything, says } from './db.js';
import { waiting, merge, same } from './state.js';
import * as X from './exercises.js';
import { esc } from './util.js';

let list = cache.get('wo', []);
// ids of workouts changed on this device and not yet saved to the server
const outbox = new Set(cache.get('wo-outbox', []));
// What was changed here is told from what was changed on another device by what it was before. `there` is every workout as the server last
// had it (as text: pages change the ones in `list` in place). For one in the outbox, `from` keeps the one that was changed here, and the
// saves that got no answer: { was, tries: [[when, what it was like here]] }.
const there = new Map(), from = new Map(Object.entries(cache.get('wo-from', {})));
const know = rows => rows.forEach(r => there.set(r.id, JSON.stringify(r)));
know(list.filter(w => !outbox.has(w.id)));
const gone = new Set(cache.get('wo-gone', []));   // deleted here, and the server may not know yet
export const unsynced = () => outbox.size + gone.size;
const sent = id => { outbox.delete(id); from.delete(id); gone.delete(id); if (!unsynced()) waiting('workouts', false); };
// all of it goes to the device together, once whatever is being done is done
let due = false;
const keep = () => { if (!due) { due = true; queueMicrotask(() => { due = false; cache.set('wo', list); cache.set('wo-outbox', [...outbox]); cache.set('wo-from', Object.fromEntries(from)); cache.set('wo-gone', [...gone]); }); } };
// Every change made here gets a number. On a slow signal an answer can be older than what has changed since it was asked for,
// and must not undo it.
let count = 0, asked = 0, latest = 0;
const changed = new Map(), touch = id => changed.set(id, ++count);
const subs = new Set();
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0) || String(a.created_at).localeCompare(String(b.created_at));
const why = err => /person/.test(err?.message || '') ? 'workouts for two people need a database update. Run supabase/009_people.sql in Supabase.' : says(err);
const need = () => { if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.'); };

export const all = () => list;
export const byId = id => list.find(w => w.id == id);

// Two people share one account: each workout is for 'me' or 'her' (older ones are 'me').
// Which of them the workout pages show is remembered per device: 'me', 'her' or 'both'.
export const PEOPLE = [['me', 'Me'], ['her', 'Hers']];
export const personOf = w => (w?.person == 'her' ? 'her' : 'me');
export const who = () => cache.get('who', 'me');
export function setWho(v) { cache.set('who', v); subs.forEach(f => f()); }
// the person a new workout is for, and whose records a page uses
export const defaultPerson = () => (who() == 'her' ? 'her' : 'me');
export const shows = w => who() == 'both' || personOf(w) == who();
export const shown = () => list.filter(shows);
export const onDate = d => list.filter(w => w.date == d && shows(w)).sort(bySort);
const onDateAll = (d, p) => list.filter(w => w.date == d && personOf(w) == p);
// a small "Hers" tag beside a workout when both people are on screen
export const whoTag = w => (who() == 'both' && personOf(w) == 'her' ? '<span class="whot">Hers</span>' : '');
// the database column comes from 009_people.sql; until it exists, only 'me' workouts can be saved
const hasPerson = () => list.some(r => 'person' in r);
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
const emit = () => { keep(); subs.forEach(f => f()); };
let lastLoadError = '';
export const loadError = () => lastLoadError;

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  const at = count, turn = ++asked, { data: all, error } = await everything('workouts', '*', 'id');
  if (error) { lastLoadError = why(error); emit(); if (unsynced()) again(15000); return false; }
  if (turn < latest) return true;   // overtaken by a later answer
  latest = turn; lastLoadError = ''; const data = all.filter(r => !gone.has(r.id));
  // keep what hasn't reached the server yet, and what changed here while the answer was on its way
  const mine = id => outbox.has(id) || changed.get(id) > at, here = new Map(list.map(w => [w.id, w])), had = new Set(data.map(r => r.id));
  for (const id of [...there.keys()]) if (!mine(id)) there.delete(id);
  know(data.filter(r => !mine(r.id)));
  list = [...data.map(r => (mine(r.id) ? here.get(r.id) : r)).filter(Boolean), ...list.filter(w => !had.has(w.id) && mine(w.id))];
  emit(); flush(); return true;
}

const clean = w => ({
  id: w.id || crypto.randomUUID(),
  date: w.date,
  name: (w.name || '').trim(),
  notes: w.notes || '',
  is_circuit: !!w.is_circuit,
  rounds: w.is_circuit ? (+w.rounds || null) : null,
  items: (w.items || []).filter(i => i.ex),
  sort: w.sort ?? (Math.max(0, ...onDateAll(w.date, personOf(w)).filter(x => x.id != w.id).map(x => x.sort || 0)) + 1),
  event_id: w.event_id || null,
  completed: !!w.completed,
  completed_at: w.completed ? (w.completed_at || new Date().toISOString()) : null,
  log_notes: w.log_notes || '',
  rounds_done: w.is_circuit && w.rounds_done != null && w.rounds_done !== '' ? +w.rounds_done : null,
  source: w.source || null,
  ...(hasPerson() || personOf(w) == 'her' ? { person: personOf(w) } : {}),
  // only sent once the column exists (006_workout_time.sql), so older setups keep saving
  ...('duration_sec' in w ? { duration_sec: +w.duration_sec > 0 ? Math.round(+w.duration_sec) : null } : {}),
  updated_at: new Date().toISOString(),
});
// Every change goes the same way: kept on the device at once, then sent, so it works with no signal too.
let flushTimer = null, running = null;
waiting('workouts', unsynced() > 0);
const again = ms => { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); };
export function saveSoon(w) {
  const row = clean(w), cur = byId(row.id);
  if (!outbox.has(row.id)) from.set(row.id, { was: JSON.parse(there.get(row.id) || 'null') });
  if (cur) Object.assign(cur, row); else list.push(row);
  touch(row.id); outbox.add(row.id); gone.delete(row.id); keep(); again(700);
  return cur || row;
}
const saveAll = ws => { const l = ws.map(saveSoon); emit(); flush(); return l; };

// Sends one workout. It only goes through if the server still has the one that was changed here. If another device has changed that one
// since, the two are put together first: sets logged on the phone and numbers changed on the Mac both stay.
async function send(id) {
  if (gone.has(id)) {
    const { error } = await ctx.sb.from('workouts').delete().eq('id', id); if (error) throw error;
    there.delete(id); if (gone.has(id)) sent(id); else if (outbox.has(id)) from.set(id, {});   // else: brought back meanwhile
    touch(id); return keep();
  }
  const w = byId(id); if (!w) return sent(id);
  const at = changed.get(id), mine = structuredClone(clean(w)), f = from.get(id) || {}, t = () => ctx.sb.from('workouts');
  let row = mine, was = f.was, now;
  for (let n = 0; !now; n++) {
    if (gone.has(id)) return;   // deleted here meanwhile
    if (n > 9) throw new Error('it keeps changing on another device');
    const tries = f.tries || []; f.tries = [...tries.slice(-3), [row.updated_at, mine]]; from.set(id, f); keep();
    const q = was ? t().update(row).eq('id', id) : t().insert(row), { data, error } = await (was && n < 5 ? q.eq('updated_at', was.updated_at) : q).select();
    if (error && (was || error.code != '23505')) throw error;   // that code: there is one already
    if ((now = data?.[0])) break;
    const r = await t().select('*').eq('id', id).maybeSingle(); if (r.error) throw r.error;
    was = r.data; const own = was && tries.find(x => Date.parse(x[0]) == Date.parse(was.updated_at)), first = f.was?.items || [], has = (l, i) => l.some(x => x.id == i.id);
    // It can be a save of ours whose answer got lost (own), or build on one: an exercise put in and taken out again here isn't new from elsewhere then
    const back = own || !was ? [] : was.items.filter(i => !has(mine.items, i) && !has(first, i) && tries.some(([, x]) => x.items.some(y => same(y, i))));
    row = { ...(was ? merge(own ? own[1] : { ...f.was, items: [...first, ...back] }, mine, was) : mine), updated_at: new Date().toISOString() };   // gone there: what was done here brings it back
  }
  if (gone.has(id)) return;
  const cur = byId(id), more = changed.get(id) !== at, mixed = row !== mine;   // more: changed again meanwhile, so it goes once more
  know([now]); if (more) from.set(id, { was: now }); else sent(id);
  if (cur && mixed) Object.assign(cur, more ? merge(mine, clean(cur), now) : structuredClone(now)); else if (cur && !more) Object.assign(cur, now, { items: cur.items });
  touch(id); if (mixed) emit(); else keep();
}
// one at a time for each workout; comes back with what went wrong, if anything did
const going = new Map();
const go = id => {
  if (!going.has(id)) going.set(id, send(id).then(() => {}, e => e).finally(() => going.delete(id)));
  return going.get(id);
};
const refused = e => /^(22|23|42(?!501)|PGRST[12])/.test(e?.code || '');   // the server won't have it. Anything else can pass: no signal, not signed in just now
export const flush = () => (running ||= sendAll().finally(() => { running = null; }));
async function sendAll() {
  if (!ctx.sb || !ctx.user || !unsynced()) return;
  const ids = [...outbox, ...gone]; let bad = false, stop = false;
  while (ids.length && !stop) for (const e of await Promise.all(ids.splice(0, 5).map(go))) if (e) { bad = true; stop ||= !refused(e); }
  if (unsynced()) again(bad ? 15000 : 300);
  if (bad) waiting('workouts', unsynced() > 0);
}

// For forms: comes back once the server has it. Without a signal it's kept here and goes later, so the only error is a real refusal.
// `was` is the workout as it was when the form opened, so that what has changed since then stays.
export async function save(w, was) {
  if (!w.date) throw new Error('Pick a date.');
  const cur = byId(w.id), old = cur && structuredClone(cur), had = outbox.has(w.id);
  const { id } = saveSoon(cur && was ? merge(was, w, cur) : structuredClone(w)); let e;
  if (ctx.sb && ctx.user) await Promise.race([new Promise(r => setTimeout(r, 4000)), (async () => { for (let n = 0; n < 5 && !e && outbox.has(id); n++) e = await go(id); })()]);
  if (refused(e)) {
    if (old) Object.assign(byId(id), old); else list = list.filter(x => x.id != id);
    if (!had) sent(id);
    touch(id); emit(); throw new Error(`Could not save: ${why(e)}`);
  }
  emit(); return byId(id);
}

export async function remove(id) {
  const f = from.get(id), never = outbox.has(id) && !f?.was && !f?.tries;   // made here and never sent
  list = list.filter(w => w.id != id); sent(id); if (!never) gone.add(id);
  touch(id); emit(); flush();
}

// A copy is a fresh plan: what was logged stays on the original. An exercise that was
// only added while logging becomes planned as it was done.
const planOnly = it => {
  const x = { ...structuredClone(it), id: crypto.randomUUID() };
  const did = k => (it.actual?.[k] || []).filter(a => a.done).map(({ done, ...v }) => v);
  if (it.unplanned) { x.sets = it.sets?.length ? x.sets : did('sets'); x.segs = it.segs?.length ? x.segs : did('segs'); }
  delete x.actual; delete x.status; delete x.lognote; delete x.unplanned; delete x.plan0;
  return x;
};
const dupePlan = (w, date) => {
  const x = { ...structuredClone(w), id: null, date, sort: undefined, completed: false, completed_at: null, log_notes: '', rounds_done: null,
    items: w.items.filter(i => i.status != 'skipped' || !i.unplanned).map(planOnly) };
  if ('duration_sec' in x) x.duration_sec = null;
  return clean(x);
};

export async function copy(w, date) { return save(dupePlan(w, date)); }

// Several workouts copied onto one date (paste), as plans.
export async function copyTo(ws, date) {
  const rows = [];
  for (const w of ws) { const r = dupePlan(w, date); r.sort = (rows.at(-1)?.sort ?? Math.max(0, ...onDateAll(date, personOf(w)).map(x => x.sort || 0))) + 1; rows.push(r); }
  return saveAll(rows);
}

// Move workouts to another date, keeping everything logged.
export async function moveTo(ws, date) {
  const ids = new Set(ws.map(w => w.id)), top = {};
  return saveAll(ws.map(x => {
    const w = byId(x.id) || x, p = personOf(w);
    top[p] ??= Math.max(0, ...onDateAll(date, p).filter(x => !ids.has(x.id)).map(x => x.sort || 0));
    return { ...w, date, sort: w.date == date ? w.sort : ++top[p] };
  }));
}

// Switch every workout from one exercise to another, keeping plans and what was logged.
export const usesExercise = exId => list.filter(w => (w.items || []).some(i => i.ex == exId));
export async function replaceExercise(old, to) {
  need(); await refresh();
  const ws = saveAll(usesExercise(old).map(w => ({ ...w, items: w.items.map(i => (i.ex == old ? { ...i, ex: to } : i)) })));
  for (const w of ws) { let e; for (let n = 0; n < 5 && !e && outbox.has(w.id); n++) e = await go(w.id); if (e) throw new Error(`Could not merge: ${why(e)}`); }
  return ws;
}

// Tag (or untag, with null) several workouts to an event at once.
export async function tagMany(ids, eventId) {
  return saveAll(ids.map(byId).filter(Boolean).map(w => ({ ...w, event_id: eventId || null })));
}
export const forEvent = id => list.filter(w => w.event_id == id).sort((a, b) => a.date.localeCompare(b.date) || bySort(a, b));

// The most recent plan for an exercise, used to pre-fill it when you add it again.
export function lastPlanFor(exId, before = '9999', person = 'me') {
  const ws = list.filter(w => w.date <= before && personOf(w) == person).sort((a, b) => b.date.localeCompare(a.date) || bySort(b, a));
  for (const w of ws) { const it = w.items.find(i => i.ex == exId); if (it) return structuredClone(it); }
  return null;
}

// ---- display helpers ----
export function category(w) {
  if (w.is_circuit) return 'Circuit';
  const n = {};
  for (const i of w.items) { const c = X.byId(i.ex)?.category; if (c) n[c] = (n[c] || 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Lift';
}
export const title = w => w.name || (w.items.length ? w.items.slice(0, 2).map(i => X.byId(i.ex)?.name || '').filter(Boolean).join(' + ') : 'Workout');

const num = v => (v === null || v === undefined || v === '' ? null : +v);
export const rng = (a, b) => (a == null || a === '' ? '' : b != null && b !== '' && +b != +a ? `${+a}–${+b}` : `${+a}`);
function load(s) {
  const w = rng(num(s.weight), num(s.wmax));
  if (s.bw) return w && w != '0' ? `BW+${w}` : 'BW';
  return w;
}
export function setsText(sets = [], perRound = false) {
  if (perRound) sets = sets.slice(0, 1);
  const groups = [];
  for (const s of sets) {
    const key = [rng(num(s.reps), num(s.rmax)), load(s), num(s.hold)].join('|'), g = groups.at(-1);
    if (g && g.key == key) g.n++; else groups.push({ key, n: 1, s });
  }
  const hold = h => (h >= 60 ? `${Math.floor(h / 60)}:${String(h % 60).padStart(2, '0')}` : `${h}s`);
  const one = g => {
    const r = rng(num(g.s.reps), num(g.s.rmax)), l = load(g.s), h = num(g.s.hold);
    let t = perRound ? (r ? `${r}` : '') : (r ? `${g.n}×${r}` : `${g.n} set${g.n > 1 ? 's' : ''}`);
    if (h) t += `${r ? ' · ' : ''}${hold(h)}`;
    if (l) t += ` @ ${l}`;
    return t.trim();
  };
  if (groups.length == 1 && !perRound) { const g = groups[0], r = rng(num(g.s.reps), num(g.s.rmax)), h = num(g.s.hold); if (r || h) return `${g.n} × ${r || hold(h)}${r && h ? ` · ${hold(h)}` : ''}${load(g.s) ? ` @ ${load(g.s)}` : ''}`; }
  return groups.map(one).filter(Boolean).join(', ');
}
export function segsText(segs = []) {
  return segs.map(s => [num(s.dist) ? `${rng(num(s.dist), num(s.dmax))} mi` : '', s.time ? s.time : '', s.pace ? `@ ${s.pace}` : '', s.zone ? `Z${s.zone}` : ''].filter(Boolean).join(' ')).filter(Boolean).join(' · ');
}
export function itemText(it, w) {
  const ex = X.byId(it.ex);
  const t = ex && (ex.category == 'Run' || ex.category == 'Bike') ? segsText(it.segs) : setsText(it.sets, w?.is_circuit);
  return t;
}
export const itemLine = (it, w) => { const ex = X.byId(it.ex); return `${esc(ex?.name || 'Removed exercise')}${itemText(it, w) ? ` <span class="mut">${esc(itemText(it, w))}</span>` : ''}`; };
