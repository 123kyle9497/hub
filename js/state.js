// Budget data (and the old workout week) kept as one synced bundle in hub_state.
import { ctx } from './db.js';

const KEY = 'hub2';
const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const blank = () => ({ m: thisMonth(), months: { [thisMonth()]: { cash: 0, bills: [], alloc: [] } }, ear: { cash: 0, items: [] }, ses: [], log: {}, _t: 0 });

export let S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
if (!S) S = blank();

const flag = (k, v) => { try { if (v === undefined) return localStorage.getItem(KEY + '-' + k); localStorage.setItem(KEY + '-' + k, v); } catch (e) {} };
let dirty = flag('dirty') == '1', ready = false, timer = null, statusText = '';
export let onRemote = () => {};
export const setOnRemote = f => (onRemote = f);

export const isReady = () => ready;
export const getStatus = () => statusText;
export function status(t) { statusText = t; const x = document.getElementById('sync'); if (x) x.textContent = t; }
const setDirty = v => { dirty = v; flag('dirty', v ? '1' : '0'); };
export const store = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
export function save() { S._t = Date.now(); store(); setDirty(true); clearTimeout(timer); timer = setTimeout(push, 800); }

export async function push() {
  if (!ctx.sb || !ctx.user || !ready || !dirty) return;
  status('Saving…');
  const { error } = await ctx.sb.from('hub_state').upsert({ user_id: ctx.user.id, data: S, updated_at: new Date().toISOString() });
  if (error) { status('Not synced yet, will retry'); return; }
  setDirty(false); status('Synced');
}

export async function pull() {
  if (!ctx.sb || !ctx.user) return;
  const { data, error } = await ctx.sb.from('hub_state').select('data').eq('user_id', ctx.user.id).maybeSingle();
  if (error) { status('Offline, showing saved copy'); return; }
  const R = data && data.data;
  if (R && (flag('pulled') != '1' || !dirty || (R._t || 0) > (S._t || 0))) {
    delete R.tab; S = R; store(); setDirty(false); onRemote();
  }
  flag('pulled', '1'); const first = !ready; ready = true;
  if (dirty) push(); else status('Synced');
  if (first) onRemote();
}
