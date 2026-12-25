// Exercise library data: cached on the device, stored in the Supabase "exercises"
// table, photos in the private "exercise-images" storage bucket.
import { ctx, cache, says } from './db.js';
import { merge } from './state.js';

export const BUCKET = 'exercise-images';
let list = cache.get('ex', []);
let groups = cache.get('exg', []);
const subs = new Set();
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export const all = () => list.filter(e => !e.archived);
export const byId = id => list.find(e => e.id == id);
export const archivedList = () => list.filter(e => e.archived).sort(byName);
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
let edits = 0;
const emit = () => { edits++; cache.set('ex', list); cache.set('exg', groups); subs.forEach(f => f()); };
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0) || byName(a, b);

// ---- dividers (exercise groups) ----
export const allGroups = () => [...groups].sort(bySort);
export const groupById = id => groups.find(g => g.id == id);
// exercises in a divider (null = not in any divider), in their dragged order
export const inGroup = (gid, items = all()) => items.filter(e => (e.group_id || null) == (gid || null)).sort(bySort);

// Words can come in any order and match the start of any word: "squat b" finds "Back squat".
// Names rank first; description and cues are searched too.
const words = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function search(q = '', cat = '') {
  q = q.trim().toLowerCase();
  const terms = words(q);
  const score = e => {
    if (!terms.length) return 1;
    const n = e.name.toLowerCase(), nw = words(e.name), cw = words(e.category);
    if (n == q) return 100;
    const inName = t => nw.some(w => w.startsWith(t)) || n.includes(t);
    if (terms.every(t => inName(t) || cw.includes(t))) return n.startsWith(q) ? 50 : 20 + terms.filter(t => nw.some(w => w.startsWith(t))).length;
    const more = words(`${e.description} ${e.cues}`);
    return terms.every(t => inName(t) || cw.includes(t) || more.some(w => w.startsWith(t))) ? 5 : 0;
  };
  return all().filter(e => !cat || e.category == cat).map(e => [e, score(e)]).filter(x => x[1] > 0)
    .sort((a, b) => b[1] - a[1] || byName(a[0], b[0])).map(x => x[0]);
}

let lastLoadError = '';
export const loadError = () => lastLoadError;
const why = says;

const need = () => { if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.'); };

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  const at = edits, [r1, r2] = await Promise.all([ctx.sb.from('exercises').select('*'), ctx.sb.from('exercise_groups').select('*')]);
  if (at != edits) return refresh();   // something changed here meanwhile, so this answer is already old
  if (r1.error) { lastLoadError = why(r1.error); emit(); return false; }
  lastLoadError = r2.error ? `dividers: ${why(r2.error)}` : '';
  list = r1.data.sort(byName); if (!r2.error) groups = r2.data;
  emit(); return true;
}

// was: the exercise as it was when its form opened, so that what has changed since then, on another device too, stays
export async function save(e, was) {
  need(); if (was && byId(e.id)) e = merge(was, e, byId(e.id));
  const row = {
    id: e.id || crypto.randomUUID(),
    name: (e.name || '').trim(),
    category: e.category || 'Lift',
    description: e.description || '',
    cues: e.cues || '',
    resources: (e.resources || []).filter(r => (r.url || '').trim()),
    images: e.images || [],
    group_id: e.group_id || null,
    sort: e.sort || 0,
    archived: !!e.archived,
    updated_at: new Date().toISOString(),
  };
  if (!row.name) throw new Error('Give the exercise a name.');
  const { data, error } = await ctx.sb.from('exercises').upsert(row).select().single();
  if (error) throw new Error(error.code == '23505' ? `"${row.name}" is already in your library.` : `Could not save: ${why(error)}`);
  const i = list.findIndex(x => x.id == data.id);
  if (i < 0) list.push(data); else list[i] = data;
  list.sort(byName); emit();
  return data;
}

// Deleting hides the exercise but keeps it, so past workouts that used it still make sense.
export async function archive(id) {
  need();
  const { error } = await ctx.sb.from('exercises').update({ archived: true, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(`Could not delete: ${why(error)}`);
  const e = byId(id); if (e) e.archived = true; emit();
}

// ---- photos ----
export async function compress(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not read that photo.'))), 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}

export async function uploadPhoto(exId, file) {
  need();
  const blob = await compress(file);
  const path = `${ctx.user.id}/${exId}/${crypto.randomUUID()}.jpg`;
  const { error } = await ctx.sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(`Photo upload failed: ${why(error)}`);
  return path;
}

export async function removePhotos(paths) {
  if (!paths.length || !ctx.sb) return;
  await ctx.sb.storage.from(BUCKET).remove(paths);
}

const urlCache = new Map();
export async function photoUrls(paths) {
  const now = Date.now();
  const missing = paths.filter(p => !(urlCache.get(p)?.exp > now));
  if (missing.length && ctx.sb) {
    const { data } = await ctx.sb.storage.from(BUCKET).createSignedUrls(missing, 3600);
    (data || []).forEach(d => d.signedUrl && urlCache.set(d.path, { u: d.signedUrl, exp: now + 3500e3 }));
  }
  return paths.map(p => urlCache.get(p)?.u || '');
}

export async function saveGroup(g) {
  need();
  const row = { id: g.id || crypto.randomUUID(), name: (g.name || '').trim(), sort: g.sort ?? (Math.max(0, ...groups.map(x => x.sort || 0)) + 1) };
  if (!row.name) throw new Error('Give the divider a name.');
  const { data, error } = await ctx.sb.from('exercise_groups').upsert(row).select().single();
  if (error) throw new Error(`Could not save the divider: ${why(error)}`);
  const i = groups.findIndex(x => x.id == data.id);
  if (i < 0) groups.push(data); else groups[i] = data;
  emit(); return data;
}

// Removing a divider keeps its exercises; they move back to "not in a divider".
export async function deleteGroup(id) {
  need();
  const { error } = await ctx.sb.from('exercise_groups').delete().eq('id', id);
  if (error) throw new Error(`Could not delete the divider: ${why(error)}`);
  groups = groups.filter(g => g.id != id);
  list.forEach(e => { if (e.group_id == id) e.group_id = null; });
  emit();
}

// Put exercise `id` into divider `gid` at position `index`, renumbering that divider.
export async function move(id, gid, index) {
  need();
  const e = byId(id); if (!e) return;
  const others = inGroup(gid).filter(x => x.id != id);
  others.splice(Math.max(0, Math.min(index, others.length)), 0, e);
  const changes = [];
  others.forEach((x, i) => {
    const sort = (i + 1) * 10;
    if (x.sort != sort || (x.group_id || null) != (gid || null)) { x.sort = sort; x.group_id = gid || null; changes.push(x); }
  });
  emit(); // show the new order straight away
  const res = await Promise.all(changes.map(x => ctx.sb.from('exercises').update({ group_id: x.group_id, sort: x.sort }).eq('id', x.id)));
  const bad = res.find(r => r.error); edits++;
  if (bad) { await refresh(); throw new Error(`Could not move it: ${why(bad.error)}`); }
}
