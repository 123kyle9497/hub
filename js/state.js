// Budget, earmarks and worship progress, kept as one synced bundle in hub_state.
//
// Several devices edit the same bundle. To keep one device's stale copy from wiping out
// another's changes, each device remembers the last copy it got from the server ("base").
// Before saving, it checks the server: if someone else saved since, it combines the two
// (your changes since base, laid over the server's copy) instead of overwriting.
// A save only goes through if the server still has the copy it was made from. Which copy that is shows in updated_at:
// every save makes it later, whatever the clock of the device says.
import { ctx } from './db.js';

const KEY = 'hub2';
const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const blank = () => ({ m: thisMonth(), months: { [thisMonth()]: { cash: 0, bills: [], alloc: [] } }, ear: { cash: 0, items: [] }, ses: [], log: {}, _t: 0 });
const read = k => { try { return localStorage.getItem(KEY + k); } catch (e) { return null; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(KEY + k) : localStorage.setItem(KEY + k, v); return true; } catch (e) { return false; } };
const parse = t => { try { return JSON.parse(t); } catch (e) { return null; } };
const flag = (k, v) => (v === undefined ? read('-' + k) : write('-' + k, v));
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const when = s => Date.parse(s) || 0;

// This device's copy, as this window last wrote or read it. Every copy says which write of each open window it has in it (_k: { window: time }).
// So it shows when two windows wrote at the same moment, and which copy they last had in common (one of `past`).
const me = Math.random().toString(36).slice(2, 8);
const unpack = t => { const v = parse(t); if (!v) return null; const { _k = {}, ...rest } = v; return [rest, _k]; };
const has = (k, q) => { const l = Object.values(k), old = l.length > 7 ? Math.min(...l) : 0; return Object.entries(q).every(([w, n]) => (k[w] || old) >= n); };   // only the last 8 windows are kept in it
let kept = read(''), wrote = 0;
export let S; let seen; [S, seen] = unpack(kept) || [blank(), {}];
let past = kept ? [[seen, kept]] : [];
const keep = (k, t) => { seen = k; kept = t; past = [...past.slice(-5), [k, t]]; };
let base = parse(read('-base')), baseAt = flag('at') || '';   // the last copy this device got from (or saved to) the server, and its updated_at
// Saves whose answer hasn't come, or never will: { by, data }. S._v tells which save of each opened window a copy builds on. So it shows
// when one of these did arrive after all, and what was changed since can be told apart from what others changed.
const stamp = x => x.data._v[x.by];
let sentT = read('-sent'), sent = [parse(sentT)].filter(Boolean);
let dirty = flag('dirty') == '1', ready = false, timer = null, statusText = '', busy = null, takes = 0, tick = 0, again = 0;
export let onRemote = () => {};
export const setOnRemote = f => (onRemote = f);

export const isReady = () => ready;
export const unsaved = () => dirty;
const late = new Set();   // what else hasn't reached the server yet
export const getStatus = () => (late.size && statusText == 'Synced' ? 'Not synced yet, will retry' : statusText);
export function status(t) { statusText = t; document.querySelectorAll('[data-sync]').forEach(x => { x.textContent = getStatus(); }); }
export function waiting(what, on) { if (on != late.has(what)) { on ? late.add(what) : late.delete(what); status(statusText); } }
const setDirty = v => { dirty = v; flag('dirty', v && kept ? '1' : '0'); };
// The copy, its base and what was sent belong together. With no room left for all of it: rather nothing than an old one, which would look like a change
const keepBase = () => { if (!kept) return; if (!write('-base', JSON.stringify(base))) write('-base'); write('-at', baseAt); };
const setBase = (v, at) => { base = clone(v); baseAt = at; sent = []; write('-sent'); keepBase(); };
export function store() {
  look(); wrote = Math.max(Date.now(), wrote + 1);
  const k = Object.fromEntries(Object.entries({ ...seen, [me]: wrote }).sort((a, b) => b[1] - a[1]).slice(0, 8)), t = JSON.stringify({ ...S, _k: k }), had = kept;
  if (write('', t)) { keep(k, t); if (!had) { keepBase(); setDirty(dirty); } }
  else { kept = null; for (const k of ['', '-base', '-at', '-sent', '-dirty']) write(k); }
}
// Another window of the app on this device kept something: take that in
function look() {
  const t = read(''), o = t && t !== kept && unpack(t), x = read('-sent');
  if (o) {
    const [l, k] = o, from = past.findLast(p => has(k, p[0]))?.[1], both = kept && from !== kept;   // both: it was written without knowing what this window wrote last
    S = into(S, kept || dirty ? merge(from ? unpack(from)[0] : undefined, S, l) : l); keep(k, t); takes++; dirty ||= flag('dirty') == '1';
    if (both) store();
    setTimeout(() => onRemote());   // not in the middle of whatever is being saved here
  }
  if (t && t === kept && when(flag('at')) > when(baseAt)) { const b = parse(read('-base')); if (b) { base = b; baseAt = flag('at'); } }
  if (x && x !== sentT) { sentT = x; sent = [...sent.slice(-4), parse(x)]; }
}
addEventListener('storage', e => { if (e.key?.startsWith(KEY)) look(); });
export function save() { S._t = Date.now(); setDirty(true); store(); clearTimeout(timer); timer = setTimeout(push, 800); }

// ---------- three-way merge ----------
const isObj = v => v && typeof v == 'object' && !Array.isArray(v);
// the server hands keys back in an order of its own, so that doesn't count
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a != 'object' || typeof b != 'object' || Array.isArray(a) != Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length == b.length && a.every((x, i) => same(x, b[i]));
  const has = o => Object.keys(o).filter(k => o[k] !== undefined), k = has(a);
  return k.length == has(b).length && k.every(x => b[x] !== undefined && same(a[x], b[x]));
}
const idList = a => Array.isArray(a) && a.length > 0 && a.every(x => isObj(x) && x.id != null) && new Set(a.map(x => x.id)).size == a.length;
const plain = a => Array.isArray(a) && a.every(x => typeof x == 'string' || typeof x == 'number') && new Set(a).size == a.length;
// b: the common starting copy (NONE: there is one, but this wasn't in it yet), l: this device's copy, r: the server's copy
const NONE = Symbol();
export function merge(b, l, r) {
  if (same(l, r)) return clone(l);
  if (b !== undefined && same(l, b)) return clone(r);
  if (b !== undefined && same(r, b)) return clone(l);
  if (isObj(l) && isObj(r)) {
    const out = {}, bo = isObj(b) ? b : {}, no = b === undefined ? b : NONE;
    for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
      const inL = k in l, inR = k in r, inB = isObj(b) && k in bo;
      if (inL && inR) out[k] = merge(inB ? bo[k] : no, l[k], r[k]);
      else if (inL) { if (!(inB && same(l[k], bo[k]))) out[k] = clone(l[k]); }      // the server removed it: keep only if changed here
      else if (!(inB && same(r[k], bo[k]))) out[k] = clone(r[k]);                    // removed here: keep only if changed on the server
    }
    if ('_t' in out) out._t = Math.max(+l._t || 0, +r._t || 0);
    return out;
  }
  if ((idList(l) || l?.length === 0) && (idList(r) || r?.length === 0) && (idList(l) || idList(r))) {
    const at = a => new Map((Array.isArray(a) ? a : []).filter(isObj).map(x => [x.id, x])), bm = at(b), lm = at(l), rm = at(r), no = b === undefined ? b : NONE;
    const order = (a, z) => [...a.keys()].filter(id => z.has(id)).join('\n'), first = order(lm, bm) == order(bm, lm) ? [rm, lm] : [lm, rm];   // put in another order here: that order
    const out = []; for (const id of new Set(first.flatMap(m => [...m.keys()]))) {
      const x = lm.get(id), y = rm.get(id), was = bm.has(id) ? bm.get(id) : no;
      if (x && y) out.push(merge(was, x, y));
      else if (!same(x || y, was)) out.push(clone(x || y));   // on one side only: new there, or taken out on the other. Taken out stays out, unless it was changed here
    }
    return out;
  }
  // plain lists (what was read that day, days of the week): what was added and taken out on either side
  if (plain(l) && plain(r)) { const bs = Array.isArray(b) ? b : []; return [...r.filter(x => l.includes(x) || !bs.includes(x)), ...l.filter(x => !r.includes(x) && !bs.includes(x))]; }
  // plain values: this device's change wins if it made one, otherwise the server's
  // (with no common copy to compare against, the server's)
  return clone((b === NONE ? l != null : b !== undefined && !same(l, b)) ? l : r);
}

// A copy that comes in goes into what's here already: each thing into the one with its id. So a form that's open while another device
// changes something, or an Undo that's still on the screen, keeps hold of the real one, and what it saves isn't lost.
function into(a, b) {
  if (isObj(a) && isObj(b)) { for (const k of Object.keys(a)) if (!(k in b)) delete a[k]; for (const k of Object.keys(b)) a[k] = into(a[k], b[k]); return a; }
  if (!Array.isArray(a) || !Array.isArray(b)) return b;
  const by = new Map(a.filter(x => isObj(x) && x.id != null).map(x => [x.id, x])), l = b.map(x => { const o = isObj(x) && x.id != null && by.get(x.id); if (!o) return x; by.delete(x.id); return into(o, x); });
  a.length = 0; for (const x of l) a.push(x); return a;
}

async function fetchRemote() {
  look(); const known = baseAt;
  const { data, error } = await ctx.sb.from('hub_state').select('data,updated_at').eq('user_id', ctx.user.id).maybeSingle();
  if (error) throw error;
  look(); if (known != baseAt) return fetchRemote();   // meanwhile this device got something newer: that answer may be old
  const R = data?.data; if (R) { delete R.tab; delete R._k; }
  return { R, at: data?.updated_at || '' };
}
// take in what the server has, if that isn't the copy this device already knows
function take({ R, at }) {
  if (!R || base && when(at) == when(baseAt) && (+R._t || 0) == (+base._t || 0)) return;
  const known = flag('pulled') == '1', own = sent.findLast(x => stamp(x) > when(baseAt) && stamp(x) == R._v?.[x.by]);
  const got = known && dirty ? merge(own?.data || base || undefined, S, R) : clone(R), news = !same(S, got); S = into(S, got);   // a device's very first sync always takes the server's copy
  if (!known) setDirty(false);
  takes++; store(); setBase(R, at); if (news) onRemote();
}
const settled = () => { look(); if (!base || !same(clone(S), base)) return false; again = 0; setDirty(false); status('Synced'); return true; };

export async function push() {
  if (!ctx.sb || !ctx.user || !ready || !dirty) return;
  if (busy) return busy.then(push);
  busy = (async () => {
    status('Saving…');
    try {
      for (let n = 0; ; n++) {
        // usually the server still has the copy this device knows: then one trip does it, also when the phone goes back into a pocket right after
        look(); const got = !n && baseAt && !sent.length ? { R: base, at: baseAt } : await fetchRemote(), { R, at } = got; take(got);
        if (R && settled()) return;
        const on = tick = Math.max(Date.now(), when(at) + 1, tick + 1), k = takes, t = ctx.sb.from('hub_state');
        S._t = Math.max(+S._t || 0, (+R?._t || 0) + 1);
        S._v = Object.fromEntries(Object.entries({ ...S._v, [me]: on }).sort((a, b) => b[1] - a[1]).slice(0, 8));
        const copy = clone(S), row = { data: copy, updated_at: new Date(on).toISOString() };
        sent = [...sent.slice(-4), { by: me, data: copy }]; store(); if (kept) write('-sent', sentT = JSON.stringify(sent.at(-1)));
        const q = !at ? t.upsert({ user_id: ctx.user.id, ...row }, { ignoreDuplicates: true })
          : n < 5 ? t.update(row).eq('user_id', ctx.user.id).eq('updated_at', at) : t.upsert({ user_id: ctx.user.id, ...row });   // never stuck, whatever happens
        const { data, error } = await q.select('updated_at'); if (error) throw error;
        if (!data?.length) { sent = sent.filter(x => x.data != copy); if (n > 5) throw new Error('not saved'); continue; }   // another device saved in between: take that in first
        if (k == takes) setBase(copy, data[0].updated_at);
        if (!settled()) { clearTimeout(timer); timer = setTimeout(push, ++again < 5 ? 300 : 15000); }
        return;
      }
    } catch (e) { status('Not synced yet, will retry'); clearTimeout(timer); timer = setTimeout(push, 15000); }
  })();
  try { await busy; } finally { busy = null; }
}

export async function pull() {
  if (!ctx.sb || !ctx.user) return;
  try { take(await fetchRemote()); } catch (e) { status('Offline, showing saved copy'); return; }
  flag('pulled', '1'); const first = !ready; ready = true;
  if (dirty) push(); else status('Synced');
  if (first) onRemote();
}

// ---------- backups (needs supabase/008_backups.sql) ----------
export async function backups() {
  const { data, error } = await ctx.sb.from('hub_state_history').select('id,saved_at,data').order('saved_at', { ascending: false }).limit(60);
  if (error) throw new Error(/hub_state_history|schema cache|does not exist/i.test(error.message) ? 'Run supabase/008_backups.sql in Supabase to turn on backups.' : error.message);
  return data;
}
export async function restore(data) {
  take(await fetchRemote());
  S = { ...clone(data), _t: Date.now(), _v: S._v };
  setDirty(true); store(); await push(); onRemote();
}
