// Budget, earmarks and worship progress, kept as one synced bundle in hub_state.
//
// Several devices edit the same bundle. To keep one device's stale copy from wiping out
// another's changes, each device remembers the last copy it got from the server ("base").
// Before saving, it checks the server: if someone else saved since, it combines the two
// (your changes since base, laid over the server's copy) instead of overwriting.
import { ctx } from './db.js';

const KEY = 'hub2';
const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const blank = () => ({ m: thisMonth(), months: { [thisMonth()]: { cash: 0, bills: [], alloc: [] } }, ear: { cash: 0, items: [] }, ses: [], log: {}, _t: 0 });
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));

export let S = load(KEY) || blank();
let base = load(KEY + '-base');   // last copy this device got from (or saved to) the server

const flag = (k, v) => { try { if (v === undefined) return localStorage.getItem(KEY + '-' + k); localStorage.setItem(KEY + '-' + k, v); } catch (e) {} };
let dirty = flag('dirty') == '1', ready = false, timer = null, statusText = '', busy = null, sentN = 0;
export let onRemote = () => {};
export const setOnRemote = f => (onRemote = f);

export const isReady = () => ready;
export const unsaved = () => dirty;
const late = new Set();   // what else hasn't reached the server yet
export const getStatus = () => (late.size && statusText == 'Synced' ? 'Not synced yet, will retry' : statusText);
export function status(t) { statusText = t; document.querySelectorAll('[data-sync]').forEach(x => { x.textContent = getStatus(); }); }
export function waiting(what, on) { if (on != late.has(what)) { on ? late.add(what) : late.delete(what); status(statusText); } }
const setDirty = v => { dirty = v; flag('dirty', v ? '1' : '0'); };
const setBase = v => { base = clone(v); try { localStorage.setItem(KEY + '-base', JSON.stringify(base)); } catch (e) {} };
export const store = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
export function save() { S._t = Date.now(); store(); setDirty(true); clearTimeout(timer); timer = setTimeout(push, 800); }

// ---------- three-way merge ----------
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isObj = v => v && typeof v == 'object' && !Array.isArray(v);
const idList = a => Array.isArray(a) && a.length > 0 && a.every(x => isObj(x) && x.id != null);
// b: the common starting copy, l: this device's copy, r: the server's copy
export function merge(b, l, r) {
  if (same(l, r)) return clone(l);
  if (b !== undefined && same(l, b)) return clone(r);
  if (b !== undefined && same(r, b)) return clone(l);
  if (isObj(l) && isObj(r)) {
    const out = {}, bo = isObj(b) ? b : {};
    for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
      const inL = k in l, inR = k in r, inB = isObj(b) && k in bo;
      if (inL && inR) out[k] = merge(inB ? bo[k] : undefined, l[k], r[k]);
      else if (inL) { if (!(inB && same(l[k], bo[k]))) out[k] = clone(l[k]); }      // the server removed it: keep only if changed here
      else if (!(inB && same(r[k], bo[k]))) out[k] = clone(r[k]);                    // removed here: keep only if changed on the server
    }
    if ('_t' in out) out._t = Math.max(+l._t || 0, +r._t || 0);
    return out;
  }
  if ((idList(l) || l?.length === 0) && (idList(r) || r?.length === 0) && (idList(l) || idList(r))) {
    const bm = new Map((Array.isArray(b) ? b : []).filter(isObj).map(x => [x.id, x])), lm = new Map(l.map(x => [x.id, x])), out = [];
    for (const x of r) {
      if (lm.has(x.id)) out.push(merge(bm.get(x.id), lm.get(x.id), x));
      else if (!(bm.has(x.id) && same(x, bm.get(x.id)))) out.push(clone(x));        // removed here unless the server changed it
    }
    const rIds = new Set(r.map(x => x.id));
    for (const x of l) if (!rIds.has(x.id) && !(bm.has(x.id) && same(x, bm.get(x.id)))) out.push(clone(x)); // new here, or changed here after the server removed it
    return out;
  }
  // plain values: this device's change wins if it made one, otherwise the server's
  // (with no common copy to compare against, the server's)
  return clone(b !== undefined && !same(l, b) ? l : r);
}

async function fetchRemote() {
  const { data, error } = await ctx.sb.from('hub_state').select('data').eq('user_id', ctx.user.id).maybeSingle();
  if (error) throw error;
  const R = data && data.data; if (R) delete R.tab;
  return R;
}

export async function push() {
  if (!ctx.sb || !ctx.user || !ready || !dirty) return;
  if (busy) return busy.then(push);
  busy = (async () => {
    status('Saving…');
    try {
      const R = await fetchRemote();
      if (R && (!base || (R._t || 0) !== (base._t || 0))) {   // someone else saved since this device last synced
        S = merge(base || undefined, S, R); store(); onRemote();
      }
      const sent = clone(S);
      const { error } = await ctx.sb.from('hub_state').upsert({ user_id: ctx.user.id, data: sent, updated_at: new Date().toISOString() });
      if (error) throw error;
      setBase(sent); sentN++;
      if (same(sent, S)) { setDirty(false); status('Synced'); } else { clearTimeout(timer); timer = setTimeout(push, 300); }
    } catch (e) { status('Not synced yet, will retry'); clearTimeout(timer); timer = setTimeout(push, 15000); }
  })();
  try { await busy; } finally { busy = null; }
}

export async function pull() {
  if (!ctx.sb || !ctx.user) return;
  const at = sentN; let R;
  try { R = await fetchRemote(); } catch (e) { status('Offline, showing saved copy'); return; }
  if (at != sentN) return pull();   // this device saved meanwhile, so that answer is already old
  if (R && (!base || (R._t || 0) !== (base._t || 0))) {
    if (!dirty || flag('pulled') != '1') S = clone(R);    // a device's very first sync always takes the server's copy
    else S = merge(base || undefined, S, R);
    if (flag('pulled') != '1') setDirty(false);
    setBase(R); store(); onRemote();
  }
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
  const R = await fetchRemote();
  setBase(R);
  S = clone(data); S._t = Math.max(Date.now(), (R?._t || 0) + 1);
  store(); setDirty(true); await push(); onRemote();
}
