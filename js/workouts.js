// Planned workouts: cached on the device, stored in the Supabase "workouts" table.
import { ctx, cache } from './db.js';
import * as X from './exercises.js';
import { esc } from './util.js';

let list = cache.get('wo', []);
const subs = new Set();
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0) || String(a.created_at).localeCompare(String(b.created_at));
const why = err => err?.message || 'unknown error';
const need = () => { if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.'); };

export const all = () => list;
export const byId = id => list.find(w => w.id == id);
export const onDate = d => list.filter(w => w.date == d).sort(bySort);
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
const emit = () => { cache.set('wo', list); subs.forEach(f => f()); };
let lastLoadError = '';
export const loadError = () => lastLoadError;

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  const { data, error } = await ctx.sb.from('workouts').select('*');
  if (error) { lastLoadError = why(error); emit(); return false; }
  lastLoadError = ''; list = data; emit(); return true;
}

const clean = w => ({
  id: w.id || crypto.randomUUID(),
  date: w.date,
  name: (w.name || '').trim(),
  notes: w.notes || '',
  is_circuit: !!w.is_circuit,
  rounds: w.is_circuit ? (+w.rounds || null) : null,
  items: (w.items || []).filter(i => i.ex),
  sort: w.sort ?? (Math.max(0, ...onDate(w.date).filter(x => x.id != w.id).map(x => x.sort || 0)) + 1),
  event_id: w.event_id || null,
  updated_at: new Date().toISOString(),
});
const put = rows => { for (const r of rows) { const i = list.findIndex(x => x.id == r.id); if (i < 0) list.push(r); else list[i] = r; } emit(); };

export async function save(w) {
  need();
  const row = clean(w);
  if (!row.date) throw new Error('Pick a date.');
  const { data, error } = await ctx.sb.from('workouts').upsert(row).select().single();
  if (error) throw new Error(`Could not save: ${why(error)}`);
  put([data]); return data;
}

export async function remove(id) {
  need();
  const { error } = await ctx.sb.from('workouts').delete().eq('id', id);
  if (error) throw new Error(`Could not delete: ${why(error)}`);
  list = list.filter(w => w.id != id); emit();
}

const dupe = (w, date) => clean({ ...structuredClone(w), id: null, date, sort: undefined,
  items: w.items.map(i => ({ ...structuredClone(i), id: crypto.randomUUID() })) });

export async function copy(w, date) { return save(dupe(w, date)); }

export async function copyMany(ws, dayShift) {
  need();
  if (!ws.length) return [];
  const { addDays } = await import('./dates.js');
  const rows = ws.map(w => dupe(w, addDays(w.date, dayShift)));
  const { data, error } = await ctx.sb.from('workouts').upsert(rows).select();
  if (error) throw new Error(`Could not copy: ${why(error)}`);
  put(data); return data;
}

// The most recent plan for an exercise, used to pre-fill it when you add it again.
export function lastPlanFor(exId, before = '9999') {
  const ws = list.filter(w => w.date <= before).sort((a, b) => b.date.localeCompare(a.date) || bySort(b, a));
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
function load(s) {
  const w = num(s.weight);
  if (s.bw) return w ? `BW+${w}` : 'BW';
  return w ? `${w}` : '';
}
export function setsText(sets = [], perRound = false) {
  if (perRound) sets = sets.slice(0, 1);
  const groups = [];
  for (const s of sets) {
    const key = [num(s.reps), load(s), num(s.hold)].join('|'), g = groups.at(-1);
    if (g && g.key == key) g.n++; else groups.push({ key, n: 1, s });
  }
  const one = g => {
    const r = num(g.s.reps), l = load(g.s), h = num(g.s.hold);
    let t = perRound ? (r ? `${r}` : '') : (r ? `${g.n}×${r}` : `${g.n} set${g.n > 1 ? 's' : ''}`);
    if (h) t += ` · ${h}s hold`;
    if (l) t += ` @ ${l}`;
    return t.trim();
  };
  if (groups.length == 1 && !perRound) { const g = groups[0], r = num(g.s.reps); if (r) return `${g.n} × ${r}${num(g.s.hold) ? ` · ${num(g.s.hold)}s hold` : ''}${load(g.s) ? ` @ ${load(g.s)}` : ''}`; }
  return groups.map(one).filter(Boolean).join(', ');
}
export function segsText(segs = []) {
  return segs.map(s => [num(s.dist) ? `${num(s.dist)} mi` : '', s.time ? s.time : '', s.pace ? `@ ${s.pace}` : '', s.zone ? `Z${s.zone}` : ''].filter(Boolean).join(' ')).filter(Boolean).join(' · ');
}
export function itemText(it, w) {
  const ex = X.byId(it.ex);
  const t = ex && (ex.category == 'Run' || ex.category == 'Bike') ? segsText(it.segs) : setsText(it.sets, w?.is_circuit);
  return t;
}
export const itemLine = (it, w) => { const ex = X.byId(it.ex); return `${esc(ex?.name || 'Removed exercise')}${itemText(it, w) ? ` <span class="mut">${esc(itemText(it, w))}</span>` : ''}`; };
