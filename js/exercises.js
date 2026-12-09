// Exercise library data: cached on the device, stored in the Supabase "exercises"
// table, photos in the private "exercise-images" storage bucket.
import { ctx, cache } from './db.js';

export const BUCKET = 'exercise-images';
let list = cache.get('ex', []);
const subs = new Set();
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export const all = () => list.filter(e => !e.archived);
export const byId = id => list.find(e => e.id == id);
export function onChange(f) { subs.add(f); return () => subs.delete(f); }
const emit = () => { cache.set('ex', list); subs.forEach(f => f()); };

export function search(q = '', cat = '') {
  q = q.trim().toLowerCase();
  return all()
    .filter(e => (!cat || e.category == cat) && (!q || e.name.toLowerCase().includes(q)))
    .sort((a, b) => (q ? (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) : 0) || byName(a, b));
}

let lastLoadError = '';
export const loadError = () => lastLoadError;
const why = err => err?.message || 'unknown error';

const need = () => { if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.'); };

export async function refresh() {
  if (!ctx.sb || !ctx.user) return false;
  const { data, error } = await ctx.sb.from('exercises').select('*');
  if (error) { lastLoadError = why(error); emit(); return false; }
  lastLoadError = '';
  list = data.sort(byName); emit(); return true;
}

export async function save(e) {
  need();
  const row = {
    id: e.id || crypto.randomUUID(),
    name: (e.name || '').trim(),
    category: e.category || 'Lift',
    description: e.description || '',
    cues: e.cues || '',
    resources: (e.resources || []).filter(r => (r.url || '').trim()),
    images: e.images || [],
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
