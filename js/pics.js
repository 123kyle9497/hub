// Photos of meals. They're too big for where the rest is kept on the device, so they have a place of their own (IndexedDB). A photo taken
// without a signal waits there until it can go to the private "meal-photos" bucket. After that it stays for a month, like those that came
// from another device, so that it's there at once. A photo is known by its id; in the bucket it's <user>/<id>.jpg.
import { ctx, cache } from './db.js';
import { compress } from './exercises.js';

const MONTH = 30 * 864e5, path = id => `${ctx.user.id}/${id}.jpg`, bucket = () => ctx.sb.storage.from('meal-photos');

// Two lists: those that aren't in the bucket yet ({ id: 0 }, or since when it's there without belonging to a meal), and those that are to be
// taken out of it ({ id: since when })
const list = (k, f) => { const l = cache.get(k, {}); if (f) { f(l); cache.set(k, l); } return l; };
const out = f => list('pics-out', f), gone = f => list('pics-gone', f), at = (l, ids) => ids.forEach(id => { l[id] = Date.now(); }), off = (l, ids) => ids.forEach(id => { delete l[id]; });
export const unsent = () => Object.values(out()).filter(t => !t).length;
export const use = ids => ids?.length && out(l => ids.forEach(id => { if (id in l) l[id] = 0; }));   // they belong to a meal now

// ---------- on the device ----------
const mem = new Map(), urls = new Map();   // mem: what this window has seen, and all there is in a browser that won't keep it (a private window)
let opening = null;
const open = () => (opening ||= new Promise((ok, no) => {
  const r = indexedDB.open('hub-pics', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('pics', { keyPath: 'id' }).createIndex('at', 'at');
  r.onsuccess = () => { const d = r.result; d.onclose = () => { opening = null; }; d.onversionchange = () => { d.close(); opening = null; }; ok(d); };
  r.onerror = () => { opening = null; no(r.error); };
}));
// (an iPhone can drop the connection while the app is in the background: then once more, with a new one)
async function store(mode, f, again = true) {
  try {
    const t = (await open()).transaction('pics', mode), r = f(t.objectStore('pics'));
    return await new Promise((ok, no) => { t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
  } catch (e) { opening = null; if (again) return store(mode, f, false); throw e; }
}
async function keep(id, blob) {
  mem.set(id, blob); const data = await blob.arrayBuffer();   // (Safari has lost blobs that were kept as they are)
  await store('readwrite', s => s.put({ id, data, at: Date.now() })).catch(() => {});
}
async function here(id) {
  if (!mem.has(id)) { const x = await store('readonly', s => s.get(id)).catch(() => null); if (x) mem.set(id, new Blob([x.data], { type: 'image/jpeg' })); }
  return mem.get(id);
}
async function forget(ids) {
  for (const id of ids) { mem.delete(id); if (urls.has(id)) URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  await store('readwrite', s => { ids.forEach(id => s.delete(id)); }).catch(() => {});
}
export async function clear() { mem.clear(); await store('readwrite', s => s.clear()).catch(() => {}); }   // when signing out

// A new one, made small enough to send (Claude makes anything bigger smaller anyway). Comes back with its id
export async function add(file) {
  let b; try { b = await compress(file, 1568); } catch (e) { throw new Error('That photo can’t be opened here.'); }
  const id = crypto.randomUUID(); out(l => at(l, [id])); await keep(id, b); return id;
}

// ---------- to and from the bucket ----------
// Puts the ones that aren't there yet into it
export async function send(ids) {
  for (const id of ids.filter(id => id in out())) {
    const b = await here(id);
    if (b) { const { error } = await bucket().upload(path(id), b, { contentType: 'image/jpeg', upsert: true }); if (error) throw error; }
    out(l => off(l, [id]));
  }
}
// They aren't in the bucket after all: says whether they can be sent again from here
export async function resend(ids) { for (const id of ids) if (!await here(id)) return false; out(l => ids.forEach(id => { l[id] = 0; })); return true; }

// Taken out of a meal. They're really gone a little later, so that Undo can bring them back
let later = null;
export function drop(ids) { if (!ids?.length) return; gone(l => at(l, ids)); clearTimeout(later); later = setTimeout(tidy, 12000); }
export const undrop = ids => gone(l => off(l, ids));
export async function tidy() {
  // one that has belonged to no meal for a day was added somewhere and then left, unless it's in the meal that's being written (food.js)
  const draft = cache.get('meal-draft', {}).photos || [], left = Object.entries(out()).filter(([id, t]) => t && Date.now() - t > 864e5 && !draft.includes(id)).map(([id]) => id); if (left.length) gone(l => left.forEach(id => { l[id] ||= 1; }));
  const ids = Object.entries(gone()).filter(([, t]) => Date.now() - t > 10000).map(([id]) => id), never = ids.filter(id => id in out()), there = ids.filter(id => !never.includes(id));
  if (never.length) { await forget(never); out(l => off(l, never)); gone(l => off(l, never)); }
  if (there.length && ctx.sb && ctx.user) { const { error } = await bucket().remove(there.map(path)); if (!error) { await forget(there); gone(l => off(l, there)); } }
  const old = await store('readonly', s => s.index('at').getAllKeys(IDBKeyRange.upperBound(Date.now() - MONTH))).catch(() => null), l = old?.filter(id => !(id in out()));
  if (l?.length) await forget(l);
}

// ---------- to look at ----------
export const url = id => urls.get(id) || '';
const coming = new Map();
async function load(id) {
  if (urls.has(id)) return; let b = await here(id);
  if (!b) { const { data } = await bucket().download(path(id)); if (!data) return; b = data; await keep(id, b); }
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(b));
}
// Puts the picture into every <img data-pic="id"> that has none yet
export function fill(host) {
  for (const x of host.querySelectorAll('img[data-pic]:not([src])')) {
    const id = x.dataset.pic; if (!coming.has(id)) coming.set(id, load(id).catch(() => {}).finally(() => coming.delete(id)));
    coming.get(id).then(() => { if (url(id)) x.src = url(id); else x.classList.add('none'); });
  }
}
