// Events (races, goals): cached on the device, stored in the Supabase "events" table.
import { ctx, cache, says } from './db.js';
import { merge } from './state.js';
import * as Dt from './dates.js';

let list = cache.get('ev', []);
const subs = new Set();
const why = says;
const need = () => { if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.'); };

export const STATUS = { considering: 'Considering', signed_up: 'Signed up', done: 'Done', skipped: "Didn't go" };
const byDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name);
export const all = () => [...list].sort(byDate);
export const byId = id => list.find(e => e.id == id);
export const onDate = d => all().filter(e => e.date == d);
export const upcoming = () => all().filter(e => !e.date || e.date >= Dt.today());
export const past = () => all().filter(e => e.date && e.date < Dt.today()).reverse();
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
let edits = 0, last = Promise.resolve();
const emit = () => { edits++; cache.set('ev', list); subs.forEach(f => f()); };
// saves go one after another, so a quick second tick can't overtake the first
const inLine = f => (last = last.then(f, f));
let lastLoadError = '';
export const loadError = () => lastLoadError;

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  await last.catch(() => {});
  const at = edits, { data, error } = await ctx.sb.from('events').select('*');
  if (at != edits) return refresh();   // something changed here meanwhile, so this answer is already old
  if (error) { lastLoadError = why(error); emit(); return false; }
  lastLoadError = ''; list = data; emit(); return true;
}

const items = l => (l || []).map(x => ({ t: String(x.t || '').trim(), done: !!x.done })).filter(x => x.t);
const clean = e => ({
  id: e.id || crypto.randomUUID(),
  name: (e.name || '').trim(),
  date: Dt.isDate(e.date) ? e.date : null,
  location: (e.location || '').trim(),
  distance: (e.distance || '').trim(),
  status: STATUS[e.status] ? e.status : 'considering',
  description: e.description || '',
  training_plan: e.training_plan || '',
  equipment: items(e.equipment),
  tasks: items(e.tasks),
  links: (e.links || []).map(l => ({ title: (l.title || '').trim(), url: (l.url || '').trim() })).filter(l => l.url),
  result: e.result || '',
  updated_at: new Date().toISOString(),
});

// was: the event as it was when its form opened, so that what has changed since then, on another device too, stays
export async function save(e, was) {
  need();
  const row = clean(was && byId(e.id) ? merge(was, e, byId(e.id)) : e);
  if (!row.name) throw new Error('Give the event a name.');
  const at = edits, { data, error } = await inLine(() => ctx.sb.from('events').upsert(row).select().single());
  if (error) throw new Error(`Could not save: ${why(error)}`);
  const i = list.findIndex(x => x.id == data.id);
  if (i < 0) list.push(data); else if (at == edits) list[i] = data;   // unless more was ticked meanwhile
  emit(); return data;
}

// Tick an equipment or task item: shows at once, saves in the background. Only that list goes to the server.
export async function toggle(id, key, i) {
  const e = byId(id); if (!e?.[key]?.[i]) return;
  e[key][i].done = !e[key][i].done; emit();
  try {
    need(); const { error } = await inLine(() => ctx.sb.from('events').update({ [key]: items(byId(id)?.[key]), updated_at: new Date().toISOString() }).eq('id', id));
    if (error) throw new Error(`Could not save: ${why(error)}`);
  } catch (err) { const x = byId(id)?.[key]?.[i]; if (x) x.done = !x.done; emit(); throw err; }
}

export async function remove(id) {
  need();
  const { error } = await inLine(() => ctx.sb.from('events').delete().eq('id', id));
  if (error) throw new Error(`Could not delete: ${why(error)}`);
  list = list.filter(e => e.id != id); emit();
}

export function countdown(d) {
  if (!d) return 'No date yet';
  const n = Math.round((Dt.parse(d) - Dt.parse(Dt.today())) / 864e5);
  return n == 0 ? 'Today' : n == 1 ? 'Tomorrow' : n == -1 ? 'Yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`;
}
export const daysTo = d => (d ? Math.round((Dt.parse(d) - Dt.parse(Dt.today())) / 864e5) : null);
