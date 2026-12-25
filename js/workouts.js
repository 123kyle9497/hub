// Planned workouts: cached on the device, stored in the Supabase "workouts" table.
import { ctx, cache, everything, says } from './db.js';
import { waiting } from './state.js';
import * as X from './exercises.js';
import { esc } from './util.js';

let list = cache.get('wo', []);
// ids of workouts changed on this device and not yet saved to the server
const outbox = new Set(cache.get('wo-outbox', []));
const keepOutbox = () => cache.set('wo-outbox', [...outbox]);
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
const emit = () => { cache.set('wo', list); subs.forEach(f => f()); };
let lastLoadError = '';
export const loadError = () => lastLoadError;

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  const at = count, turn = ++asked, { data, error } = await everything('workouts', '*', 'id');
  if (error) { lastLoadError = why(error); emit(); if (outbox.size) again(15000); return false; }
  if (turn < latest) return true;   // overtaken by a later answer
  latest = turn; lastLoadError = '';
  // keep what hasn't reached the server yet, and what changed here while the answer was on its way
  const mine = id => outbox.has(id) || changed.get(id) > at, here = new Map(list.map(w => [w.id, w])), there = new Set(data.map(r => r.id));
  list = [...data.map(r => (mine(r.id) ? here.get(r.id) : r)).filter(Boolean), ...list.filter(w => !there.has(w.id) && mine(w.id))];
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
// at: the count when these rows were sent. One that has changed here since then stays as it is here.
const put = (rows, at = count) => { for (const r of rows) { if (changed.get(r.id) > at) continue; const i = list.findIndex(x => x.id == r.id); if (i < 0) list.push(r); else list[i] = r; touch(r.id); } emit(); };

export async function save(w) {
  need();
  const row = clean(w);
  if (!row.date) throw new Error('Pick a date.');
  const at = count, { data, error } = await ctx.sb.from('workouts').upsert(row).select().single();
  if (error) throw new Error(`Could not save: ${why(error)}`);
  put([data], at); return data;
}

// Logging saves to the device first and syncs in the background, so it works with no signal.
let flushTimer = null, flushing = false;
waiting('workouts', outbox.size > 0);
const again = ms => { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); };
export const unsynced = () => outbox.size;
export function saveSoon(w) {
  const row = clean(w), cur = byId(row.id);
  if (cur) Object.assign(cur, row); else list.push(row);
  cache.set('wo', list); touch(row.id);
  outbox.add(row.id); keepOutbox(); again(700);
  return cur || row;
}
export async function flush() {
  if (flushing || !ctx.sb || !ctx.user || !outbox.size) return;
  flushing = true; let bad = false;
  try {
    for (const id of [...outbox]) {
      const w = byId(id), at = changed.get(id);
      if (!w) { outbox.delete(id); continue; }
      const { error } = await ctx.sb.from('workouts').upsert(clean(w));
      if (error) { bad = true; break; }
      if (changed.get(id) === at) outbox.delete(id);   // if it changed again meanwhile, it goes once more
    }
  } catch (e) { bad = true; } finally { flushing = false; keepOutbox(); }
  if (outbox.size) again(bad ? 15000 : 300);
  if (bad || !outbox.size) waiting('workouts', bad);
}

export async function remove(id) {
  need();
  const { error } = await ctx.sb.from('workouts').delete().eq('id', id);
  if (error) throw new Error(`Could not delete: ${why(error)}`);
  list = list.filter(w => w.id != id); touch(id); emit();
}

const dupe = (w, date) => clean({ ...structuredClone(w), id: null, date, sort: undefined,
  items: w.items.map(i => ({ ...structuredClone(i), id: crypto.randomUUID() })) });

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
  need();
  if (!ws.length) return [];
  const rows = [];
  for (const w of ws) { const r = dupePlan(w, date); r.sort = (rows.at(-1)?.sort ?? Math.max(0, ...onDateAll(date, personOf(w)).map(x => x.sort || 0))) + 1; rows.push(r); }
  const { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) throw new Error(`Could not copy: ${why(error)}`);
  put(data); return data;
}

// Move workouts to another date, keeping everything logged. Shows the move at once.
export async function moveTo(ws, date) {
  need();
  const before = ws.map(w => structuredClone(w));
  const ids = new Set(ws.map(w => w.id)), top = {};
  const rows = ws.map(w => {
    const p = personOf(w);
    top[p] ??= Math.max(0, ...onDateAll(date, p).filter(x => !ids.has(x.id)).map(x => x.sort || 0));
    return clean({ ...w, date, sort: w.date == date ? w.sort : ++top[p] });
  });
  put(rows);
  const at = count, { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) { put(before, at); throw new Error(`Could not move: ${why(error)}`); }
  put(data, at); return data;
}

export async function copyMany(ws, dayShift) {
  need();
  if (!ws.length) return [];
  const { addDays } = await import('./dates.js');
  const rows = ws.map(w => dupe(w, addDays(w.date, dayShift)));
  const { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) throw new Error(`Could not copy: ${why(error)}`);
  put(data); return data;
}

// Switch every workout from one exercise to another, keeping plans and what was logged.
export const usesExercise = exId => list.filter(w => (w.items || []).some(i => i.ex == exId));
export async function replaceExercise(from, to) {
  need();
  const rows = usesExercise(from).map(w => clean({ ...w, items: w.items.map(i => (i.ex == from ? { ...i, ex: to } : i)) }));
  if (!rows.length) return [];
  const { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) throw new Error(`Could not merge: ${why(error)}`);
  put(data); return data;
}

// Tag (or untag, with null) several workouts to an event at once.
export async function tagMany(ids, eventId) {
  need();
  const rows = ids.map(byId).filter(Boolean).map(w => clean({ ...w, event_id: eventId || null }));
  if (!rows.length) return [];
  const { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) throw new Error(`Could not tag: ${why(error)}`);
  put(data); return data;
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
