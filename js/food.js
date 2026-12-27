// What was eaten, with its calories and macros. It shows on Workout › Body (foodview.js) and in the Overview.
// A meal is one row of the Supabase table "meals" (supabase/010_food.sql). What was typed about it and its photos go to the server part
// (worker/index.js), which has Claude count them and puts the foods in the row.
//
//   { id, date, at: 'HH:MM', name, said, photos: [id], items: [food], note, sources: [{ title, url }], run, kcal, protein, carbs, fat, fiber }
//     items  the foods, see macros.js; the five numbers are what they add up to. null: not counted yet. []: Claude can't tell and asks, in `note`
//     run    which count the foods are from. "hand:<count>:…": changed by hand since that count, or typed in (then there's no count in it)
//   state.S.f = { kcal, protein, carbs, fat }: what to aim for in a day, each of them optional. A workout plan with its own goals comes first (fuel.js)
//   state.S.mp = [{ id, name, items, note }]: presets, meals to add with one tap. Their foods are like a meal's
import { ctx, cache, everything, says } from './db.js';
import * as state from './state.js';
import { rows, refused } from './rows.js';
import { PARTS, total } from './macros.js';
import * as Pics from './pics.js';
import * as Dt from './dates.js';

const uid = () => crypto.randomUUID(), byHand = m => /^hand:/.test(m?.run || ''), count0 = m => (byHand(m) ? m.run.split(':')[1] : m?.run || ''), hand = m => `hand:${count0(m)}:${uid().slice(0, 8)}`;

const clean = m => ({
  id: m.id || uid(),
  date: m.date,
  at: m.at || null,
  name: (m.name || '').trim(),
  said: (m.said || '').trim(),
  photos: m.photos || [],
  items: m.items || null,
  note: m.note || '',
  sources: m.sources || [],
  run: m.run || null,
  ...total(m.items),
  updated_at: new Date().toISOString(),
});
// Two versions of a meal together (rows.js says of what). Its foods belong together: two counts never end up side by side in one meal.
// A newer count takes the place of the one before, and what was changed by hand stands.
export function mix(was, here, there, older = []) {
  const has = (m, x) => m?.items?.some(y => y.id == x.id);
  // One of ours can have arrived without us knowing. A food that was put in then, and taken out again here, isn't new from elsewhere
  const back = (there.items || []).filter(x => !has(here, x) && !has(was, x) && older.some(o => o?.items?.some(y => state.same(x, y))));
  const out = state.merge({ ...was, items: [...(was?.items || []), ...back] }, here, there); if (here.run === there.run) return { ...out, ...total(out.items) };
  const known = [was, ...older].some(x => x && x.run === there.run && state.same(x.items, there.items)), mine = byHand(here) && here.run !== was?.run;   // known: what's there is what it was before here
  if (mine && !known && byHand(there) && count0(here) == count0(there)) return { ...out, run: here.run, ...total(out.items) };   // both changed the same count by hand: food by food
  const from = known || mine ? here : there;
  for (const k of ['run', 'name', 'items', 'note', 'sources', ...PARTS]) out[k] = structuredClone(from[k]);
  return out;
}

// The last five weeks are on the device, meal by meal. Of what's older it has each day's sum, and the days that were looked at.
const since = () => Dt.addDays(Dt.today(), -35), older = new Set(), loaded = new Set();
const R = rows({ table: 'meals', key: 'meals', clean, mix, only: q => (older.size ? q.or(`date.gte.${since()},date.in.(${[...older]})`) : q.gte('date', since())) });
let sums = cache.get('meal-days', []);
const subs = new Set(), emit = () => subs.forEach(f => f());
R.onChange(emit);
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
export const byId = R.byId;
export const unsynced = () => R.unsynced() + Pics.unsent();
export const flush = () => R.flush();

export const here = d => d >= since() || loaded.has(d);
export const on = d => R.all().filter(m => m.date == d).sort((a, b) => (a.at || '99').localeCompare(b.at || '99') || String(a.created_at || '~').localeCompare(String(b.created_at || '~')));
// Every day with something counted: { date, kcal, protein, carbs, fat, fiber }
export function days() {
  const by = new Map(sums.filter(x => !here(x.date)).map(x => [x.date, x]));
  for (const m of R.all()) if (m.kcal != null && here(m.date)) { const x = by.get(m.date) || by.set(m.date, { date: m.date, ...Object.fromEntries(PARTS.map(k => [k, 0])) }).get(m.date); for (const k of PARTS) x[k] += +m[k] || 0; }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}
export const goals = () => state.S.f || {};
export function setGoals(g) { state.S.f = g; state.save(); emit(); }

const missing = e => /^(PGRST205|42P01)$/.test(e?.code || '') || /bucket not found/i.test(e?.message || '');
export const trouble = () => (missing(R.error()) ? 'setup' : R.why());

async function sumUp() {
  const { data } = await everything('meal_days', 'date,' + PARTS, 'date', q => q.gte('date', Dt.addDays(Dt.today(), -400)));
  if (data) { sums = data; cache.set('meal-days', sums); }
}
export async function refresh() {
  if (!ctx.sb || !ctx.user) return;
  const [ok] = await Promise.all([R.refresh(), sumUp()]);
  if (ok) older.forEach(d => loaded.add(d));
  // what was waiting for a signal, or for the key, gets another chance
  const l = asks(); for (const a of Object.values(l)) if (a.last == 'net' || KEY.test(a.code)) Object.assign(a, { at: 0, code: null }); cache.set('meal-asks', l);
  emit(); work(); Pics.tidy();
  const loose = R.all().filter(m => !(m.id in l)).flatMap(m => m.photos); if (loose.length) Pics.send(loose).catch(() => {});
}
// An older day isn't on the device yet. It comes along from now on: at once, or when there's a signal
export function look(d) { if (here(d) || older.has(d)) return; older.add(d); refresh(); }

// ---------- having it counted ----------
// What's still to be counted is remembered on the device: { id: { was, at, n, last, code, text } }. was: the count the meal has now, so
// however a new one gets here (the answer, a refresh, another window), it's off the list. at: not before then. n: the tries so far, by what
// went wrong. code and text: given up, and why.
const asks = () => cache.get('meal-asks', {}), setAsk = (id, a) => { const l = asks(); if (a) l[id] = a; else delete l[id]; cache.set('meal-asks', l); };
const busy = new Map();   // being counted from this window: { step }
// Seconds until the next try, by what went wrong. With no signal it goes on for as long as it takes; anything else gives up in the end.
// (cut: the line broke while it was being counted. That goes on without us, so asking again gives what came out of it.)
const WAIT = { net: [2, 5, 15, 30, 60], cut: [1, 3, 10, 30, 60], busy: [20, 60, 180], server: [5, 20, 60], save: [3, 30], photo: [1], signin: [1] };
const SAYS = { cut: 'The connection broke each time.', server: 'Hub’s server had a problem.', photo: 'One of the photos hasn’t arrived yet. It’s still on the device that took it.', setup: 'The food tables aren’t in Supabase yet.' };
const KEY = /^(no|bad)_key$/;   // nothing gets counted until there's a (new) key in Cloudflare
let timer = null;
function ask(m) { setAsk(m.id, { was: m.run || '' }); work(); emit(); }
export const again = id => { const m = byId(id); if (m) ask(m); };
export function work() {
  clearTimeout(timer); let next = Infinity;
  for (const [id, a] of Object.entries(asks())) {
    const m = byId(id), wait = (a.at || 0) - Date.now(); if (busy.has(id)) continue;
    if (!m || (m.run || '') != a.was) setAsk(id);
    else if (a.code || !ctx.user || busy.size > 1) continue;
    else if (wait > 0) next = Math.min(next, wait); else count(id, a);
  }
  if (next < Infinity) timer = setTimeout(work, next);
}
async function count(id, a) {
  const b = { step: '' }, say = s => { if (b.step != s) { b.step = s; emit(); } }, { photos } = byId(id); busy.set(id, b); let end;
  try {
    if (photos.length) { say(`Sending the photo${photos.length > 1 ? 's' : ''}`); await Pics.send(photos); }
    say('Sending it'); await R.sent(id); end = await listen(id, a.was, say);
    if (end.code == 'photo' && !await Pics.resend(photos)) a.n = { ...a.n, photo: 9 };
    if (end.code == 'signin') await ctx.sb.auth.refreshSession();
  } catch (e) { end = missing(e) ? { code: 'setup' } : refused(e) || e?.status >= 400 && e.status < 500 ? { code: 'save', text: `It couldn’t be saved: ${says(e)}` } : { code: e?.cut ? 'cut' : 'net' }; }
  busy.delete(id);
  if (end.meal) { setAsk(id); R.arrived(end.meal); if (!here(end.meal.date)) sumUp().then(emit); }
  else if (end.code == 'gone') { setAsk(id); R.refresh(); }
  else {
    const c = end.code, n = a.n?.[c] || 0, s = c == 'net' ? WAIT.net[Math.min(n, 4)] : WAIT[c]?.[n];
    setAsk(id, { was: a.was, n: { ...a.n, [c]: n + 1 }, last: c, ...(s ? { at: Date.now() + s * 1000 } : { code: c, text: SAYS[c] || end.text || 'Something went wrong while counting.' }) });
  }
  emit(); work();
}
// Asks the server part and follows how it's going. Comes back with { meal } or { code, text }
async function listen(id, was, say) {
  const { data: { session } } = await ctx.sb.auth.getSession(); if (!session) throw new Error('no signal');
  const stop = new AbortController(); let quiet, begun = false; const heard = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), 25000); }; heard();   // it says something every 10 seconds
  try {
    const r = await fetch(`api/meal/${id}?was=${encodeURIComponent(was)}`, { method: 'POST', headers: { authorization: `Bearer ${session.access_token}` }, signal: stop.signal });
    const from = r.body.getReader(), text = new TextDecoder(); let rest = '';
    for (;;) {
      const { value, done } = await from.read(), l = (rest + text.decode(value, { stream: !done })).split('\n'); rest = done ? '' : l.pop(); heard();
      for (const t of l) { let o; try { o = JSON.parse(t); } catch (e) { continue; } begun = true; if (o.step) say(o.step); if (o.meal || o.code) return o; }
      if (done) break;
    }
    if (begun) throw new Error('cut short');
    return r.status >= 500 ? { code: 'server' } : { code: 'none', text: 'The part of Hub that counts isn’t on the server yet.' };
  } catch (e) { throw Object.assign(e, { cut: begun }); } finally { clearTimeout(quiet); }
}
// How it's going with a meal: { doing }, { wait }, { code, text, key } if it didn't work (key: for lack of one that works), { open } if nobody has asked, null if it's counted
export function status(m) {
  const b = busy.get(m.id), a = asks()[m.id];
  if (b) return { doing: b.step || 'One moment' };
  if (!a || (m.run || '') != a.was) return m.items ? null : { open: true };
  if (a.code) return { code: a.code, text: a.text, key: KEY.test(a.code) };
  return { wait: a.last == 'busy' ? 'Claude is busy, trying again soon' : a.last && a.last != 'net' ? 'Trying again' : a.last || !ctx.user || !navigator.onLine ? 'Waiting for a signal' : 'Next in line' };
}

// ---------- what's done with a meal ----------
export function add({ text, photos, date, at }) { Pics.use(photos); const m = R.put({ date, at, said: text, photos }); ask(m); return m; }
// Something more about it: it's counted again with that
export function tell(id, text, photos = []) { Pics.use(photos); const m = byId(id); ask(R.put({ ...m, said: [m.said, text.trim()].filter(Boolean).join('\n\n'), photos: [...m.photos, ...photos] })); }
// From its form, or typed in by hand. `was` is the meal as it was when the form opened, so that what has changed since then stays
export function save(m, was) {
  const x = was && state.same([m.name, m.items], [was.name, was.items]) ? m : { ...m, run: hand(m) }, cur = m.id && byId(m.id);
  return R.put(cur && was ? mix(was, x, cur) : x);
}
// a meal of before, or a preset
export const eatAgain = (m, date, at) => R.put({ date, at, name: m.name, said: m.said, items: m.items.map(x => ({ ...x, id: uid().slice(0, 8) })), note: m.note, sources: m.sources, run: hand() });
// Comes back with what brings it back
export function remove(id) {
  const m = structuredClone(byId(id)), a = asks()[id]; R.remove(id); setAsk(id); Pics.drop(m.photos);
  return () => { Pics.undrop(m.photos); R.put(m); if (a) ask(m); };
}
// What's eaten often, most of all around this time of the day
export function usual(now) {
  const by = new Map(), h = t => (t ? +t.slice(0, 2) + t.slice(3) / 60 : 12), td = Dt.today();
  for (const m of R.all()) if (m.items?.length && m.name) {
    const k = m.name.toLowerCase(), x = by.get(k) || by.set(k, { m, n: 0 }).get(k), far = Math.abs(h(m.at) - h(now)), ago = (Dt.parse(td) - Dt.parse(m.date)) / 864e5;
    x.n += (Math.min(far, 24 - far) < 2.5 ? 1 : .3) * .96 ** ago; if (m.date + (m.at || '') > x.m.date + (x.m.at || '')) x.m = m;
  }
  const had = new Set([...on(td), ...presets()].map(m => m.name.toLowerCase()));   // (a preset has its own button)
  return [...by].filter(([k]) => !had.has(k)).map(([, x]) => x).sort((a, b) => b.n - a.n).slice(0, 8).map(x => x.m);
}

// ---------- presets ----------
export const presets = () => (state.S.mp || []).filter(p => p.items?.length).sort((a, b) => a.name.localeCompare(b.name));
export const preset = id => (state.S.mp || []).find(p => p.id == id);
// Comes back with what undoes it
export function savePreset({ id, name, items, note = '' }) {
  const l = (state.S.mp ||= []), row = structuredClone({ name: name.trim(), items, note }), old = l.find(p => p.id == id), was = old && structuredClone(old), key = id || uid();
  if (old) Object.assign(old, row); else l.push({ id: key, ...row });
  state.save(); emit(); return () => (was ? savePreset(was) : removePreset(key));
}
export function removePreset(id) { const was = structuredClone(preset(id)); state.S.mp = (state.S.mp || []).filter(p => p.id != id); state.save(); emit(); return () => was && savePreset(was); }

// What's being written: kept on the device until it's sent off
export const draft = () => ({ text: '', photos: [], ...cache.get('meal-draft', {}) });
export const setDraft = d => cache.set('meal-draft', d);
