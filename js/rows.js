// The rows of one Supabase table, for things that are written down anywhere, signal or not (meals, see food.js). Every change is kept on the
// device at once and sent afterwards, and only over the copy it was changed from: if another device was faster, the two are put together first.
// Workouts are kept the same way, by their own copy of this in workouts.js, so that nothing done here can touch them.
//
//   rows({ table, key, clean, mix, only })
//     key    what it's called on the device: `key` has the rows as the server last had them, `key`-out what it doesn't have yet
//     clean  a row the way the table takes it, with a new updated_at
//     mix    (was, here, there, older) => the two together. older: what it was like here when it was saved and no answer came
//     only   q => q, to ask for some of the rows. The others aren't kept on this device
import { ctx, cache, everything, says } from './db.js';
import { waiting, merge, same } from './state.js';

// Every window of the app has its own part of `key`-out, and holds a lock while it's open. What a closed one still had to send is taken over.
const me = crypto.randomUUID().slice(0, 8), lock = w => 'hub-rows-' + w;
navigator.locks?.request(lock(me), () => new Promise(() => {})).catch(() => {});
const closed = w => new Promise(done => {
  if (!navigator.locks) return done(true);
  setTimeout(() => done(true), 4000);   // no answer: better sent twice than not at all
  navigator.locks.request(lock(w), { ifAvailable: true }, l => done(!!l)).catch(() => done(true));
});
const parse = t => JSON.parse(t || 'null'), when = r => Date.parse(r?.updated_at) || 0;
export const refused = e => /^(22|23|42(?!501)|PGRST[12])/.test(e?.code || '');   // the server won't have it. Anything else can pass

export function rows({ table, key, clean, mix = merge, only }) {
  let list = cache.get(key, []), fresh = false, wrong = null;   // fresh: `there` has something the device doesn't. wrong: why they couldn't be read
  // there: every row as the server last had it, as text. outbox and gone: what was changed and deleted here, and hasn't been sent.
  // from: for each in the outbox the row it was changed from, and the saves that got no answer: { was, tries: [[[when], what it was like here]] }
  const there = new Map(), outbox = new Set(), gone = new Set(), from = new Map(), out = key + '-out', subs = new Set();
  const byId = id => list.find(x => x.id == id), left = () => outbox.size + gone.size;
  const know = l => l.forEach(r => { const t = JSON.stringify(r); if (there.get(r.id) !== t) { there.set(r.id, t); fresh = true; } }), forget = id => { if (there.delete(id)) fresh = true; };
  const alike = (a, b) => same({ ...a, updated_at: 0 }, { ...b, updated_at: 0 });
  // `key`-del: { id: when it was deleted on this device, or minus when it was brought back }. Another window can still have something to send
  // about a row: whatever was done last on this device counts
  const marks = () => cache.get(key + '-del', {}), mark = (id, t) => { const { [id]: _, ...l } = marks(); cache.set(key + '-del', Object.fromEntries([...Object.entries(l).slice(-99), [id, t]])); };
  const dead = (id, w) => marks()[id] > when(w), back = id => marks()[id] < 0;
  const done = id => { outbox.delete(id); from.delete(id); gone.delete(id); if (!left()) waiting(table, false); };

  // what was changed here ({ w, was, tries }) on top of another copy of the row
  const onto = ({ w, was, tries = [] }, now) => {
    if (!now) return { w, was: now, tries };   // deleted there: what was done here brings it back
    const own = tries.find(([l]) => l.includes(when(now))), base = own ? own[1] : was, older = tries.map(x => x[1]);   // own: a save of ours did arrive
    return { w: mix(base, w, now, older), was: now, tries: tries.map(([l, x]) => [l, mix(base, x, now, older)]) };
  };

  // ---------- on the device ----------
  const others = () => Object.entries(cache.get(out, {})).filter(([w, o]) => w != me && o);
  const unsynced = () => left() + others().reduce((n, [, o]) => n + Object.keys(o).length, 0);
  let due = false, soon = null;
  const write = taken => {   // taken: another window whose part is ours now
    due = false; clearTimeout(soon); soon = null; const box = cache.get(out, {}), mine = {};
    for (const id of outbox) { const w = byId(id), { was, tries = [] } = from.get(id) || {}; if (w) mine[id] = { w, was, tries: tries.map(([l, x]) => [l, alike(x, w) ? 0 : x]) }; }   // 0: the same as w
    for (const id of gone) mine[id] = { w: null };
    delete box[me]; delete box[taken]; if (left()) box[me] = mine;
    if (!cache.set(out, box)) return false;
    if (fresh) fresh = !cache.text(key, `[${[...there.values()].join()}]`);
    return true;
  };
  const keep = () => { if (!due) { due = true; queueMicrotask(() => write()); } };   // all of it together, once whatever is being done is done
  const keepSoon = () => { soon ||= setTimeout(() => write(), 300); };   // what the server has can wait for the next ones
  const emit = () => { keep(); subs.forEach(f => f()); };
  const show = (id, w) => { const cur = byId(id); if (!w) list = list.filter(x => x != cur); else if (cur) Object.assign(cur, w); else list.push(w); };
  // What another window has (x), together with what's here: both on top of the newest copy from the server that either knows. Where both
  // changed the same thing, what's here stays.
  const lay = (id, { w, was, tries = [] }) => {
    const x = { w, was, tries: tries.map(([l, y]) => [l, y || structuredClone(w)]) }, ours = outbox.has(id) && { tries: [], ...from.get(id), w: structuredClone(byId(id)) }, known = ours ? ours.was : parse(there.get(id));
    const to = (when(known) > when(was) ? known : was) || null, on = y => (!to || when(y.was) == when(to) ? y : onto(y, to)), a = on(x); if (!ours) return a;
    const b = on(ours); return { w: mix(to, b.w, a.w, []), was: to, tries: [...a.tries, ...b.tries] };
  };
  async function tidy(first) {
    for (const [win] of others()) {
      let over = await closed(win); if (first && !over) { await new Promise(r => setTimeout(r, 800)); over = await closed(win); }   // after a reload, the page before this one can take a moment to go
      const o = others().find(([w]) => w == win)?.[1]; if (!o) continue;   // it has sent it all, or another window was faster
      if (over) take(win, o); else if (first) { for (const id in o) if (!outbox.has(id)) show(id, parse(there.get(id))); emit(); }   // still open: it sends those itself
    }
  }
  function take(win, o) {
    for (const [id, x] of Object.entries(o)) try {
      if (x.w ? dead(id, x.w) : back(id)) continue;
      if (x.w) { const { w, ...f } = lay(id, x); show(id, w); outbox.add(id); gone.delete(id); from.set(id, f); }
      else if (x.w === null && !outbox.has(id)) { show(id, null); gone.add(id); }
      touch(id);
    } catch (e) {}   // damaged: that one is lost, the app isn't
    write(win); waiting(table, left() > 0); emit(); again(300);
  }

  // ---------- from the server ----------
  // Every change made here gets a number: an answer can be older than what has changed since it was asked for, and must not undo it.
  let count = 0, asked = 0, latest = 0;
  const changed = new Map(), touch = id => changed.set(id, ++count);
  async function refresh() {
    if (!ctx.sb || !ctx.user) return false;
    await tidy().catch(() => {});
    const at = count, turn = ++asked, { data: all, error } = await everything(table, '*', 'id', only);
    if (error) { wrong = error; emit(); if (left()) again(15000); return false; }
    if (turn < latest) return true;   // overtaken by a later answer
    latest = turn; wrong = null; const data = all.filter(r => !gone.has(r.id));
    // keep what hasn't reached the server yet, and what changed here while the answer was on its way
    const mine = id => outbox.has(id) || changed.get(id) > at, here = new Map(list.map(w => [w.id, w])), had = new Set(data.map(r => r.id));
    for (const id of [...there.keys()]) if (!had.has(id) && !mine(id) && !gone.has(id)) forget(id);
    know(data.filter(r => !mine(r.id)));
    list = [...data.map(r => (mine(r.id) ? here.get(r.id) : r)).filter(Boolean), ...list.filter(w => !had.has(w.id) && mine(w.id))];
    emit(); flush(); return true;
  }
  // A row that something else wrote for us, and is here before the next refresh
  function arrived(row) {
    if (gone.has(row.id) || !byId(row.id) || when(row) <= when(parse(there.get(row.id)))) return;
    if (outbox.has(row.id)) return flush();   // changed here as well: the two are put together when that goes
    know([row]); show(row.id, structuredClone(row)); touch(row.id); emit();
  }

  // ---------- to the server ----------
  let timer = null, running = null;
  const again = ms => { clearTimeout(timer); timer = setTimeout(flush, ms); };
  function put(x) {
    const row = clean(x), cur = byId(row.id); if (marks()[row.id] > 0) mark(row.id, -Date.now());
    if (!outbox.has(row.id)) from.set(row.id, { was: parse(there.get(row.id)) });
    if (cur) Object.assign(cur, row); else list.push(row);
    touch(row.id); outbox.add(row.id); gone.delete(row.id); emit(); again(50); return cur || row;
  }
  function remove(id) {
    const f = from.get(id), never = outbox.has(id) && f?.was === null && !f.tries?.length;   // made here and never sent
    list = list.filter(x => x.id != id); done(id); if (!never) gone.add(id);
    mark(id, Date.now()); touch(id); emit(); again(50);
  }
  async function send(id) {
    const t = () => ctx.sb.from(table);
    if (gone.has(id)) {
      if (back(id)) return done(id);   // in another window; it comes with the next refresh
      const { error } = await t().delete().eq('id', id); if (error) throw error;
      forget(id); if (gone.has(id)) done(id); else if (outbox.has(id)) from.set(id, {});   // else: brought back meanwhile
      touch(id); return keep();
    }
    const w = byId(id); if (!w) return done(id);
    const at = changed.get(id), mine = structuredClone(clean(w)), f = from.get(id) || {};
    let row = mine, was = f.was, now;
    for (let n = 0; !now; n++) {
      if (gone.has(id)) return;   // deleted here meanwhile
      if (dead(id, byId(id))) { show(id, null); done(id); forget(id); return emit(); }   // or in another window
      if (n > 9) throw new Error('it keeps changing on another device');
      const tries = f.tries || [], last = tries.at(-1), again = last && alike(last[1], mine);   // the same once more: only when
      f.tries = again ? [...tries.slice(0, -1), [[...last[0].slice(-199), when(row)], mine]] : [...tries.slice(-5), [[when(row)], mine]]; from.set(id, f); keep();
      const q = was ? t().update(row).eq('id', id) : t().insert(row), { data, error } = await (was && n < 5 ? q.eq('updated_at', was.updated_at) : q).select();
      if (error && (was || error.code != '23505')) throw error;   // that code: there is one already
      if ((now = data?.[0])) break;
      const r = await t().select('*').eq('id', id).maybeSingle(); if (r.error) throw r.error;
      was = r.data; row = { ...clean(onto({ w: mine, was: f.was, tries }, was).w), updated_at: new Date().toISOString() };
    }
    if (gone.has(id)) return;
    const cur = byId(id), more = changed.get(id) !== at, mixed = row !== mine;   // more: changed again meanwhile, so it goes once more
    know([now]); if (more) from.set(id, { was: now }); else done(id);
    if (cur && mixed) Object.assign(cur, more ? mix(mine, clean(cur), now, []) : structuredClone(now)); else if (cur && !more) Object.assign(cur, structuredClone(now));
    touch(id); if (mixed) emit(); else keepSoon();
  }
  // one at a time for each row; comes back with what went wrong, if anything did
  const going = new Map();
  const go = id => {
    if (!going.has(id)) going.set(id, send(id).then(() => {}, e => e).finally(() => going.delete(id)));
    return going.get(id);
  };
  const flush = () => (running ||= sendAll().finally(() => { running = null; }));
  async function sendAll() {
    if (!ctx.sb || !ctx.user || !left()) return;
    const ids = [...outbox, ...gone]; let bad = false, stop = false;
    while (ids.length && !stop) for (const e of await Promise.all(ids.splice(0, 5).map(go))) if (e) { bad = true; stop ||= !refused(e); }
    if (left()) again(bad ? 15000 : 300);
    if (bad) waiting(table, left() > 0);
  }
  // comes back once the server has this row as it is here, or throws what's in the way
  async function sent(id) { for (let n = 0; n < 9 && (outbox.has(id) || gone.has(id)); n++) { const e = await go(id); if (e) { again(15000); throw e; } } }

  // What this device still had to send when the app was last closed, or has in another window, is there at once
  know(list); fresh = false;
  for (const [, o] of others()) for (const id in o) try { const x = o[id]; if (x.w ? !dead(id, x.w) : x.w === null && !back(id)) show(id, x.w && lay(id, x).w); } catch (e) {}
  tidy(true).catch(() => {});

  return { all: () => list, byId, put, remove, refresh, arrived, flush, sent, unsynced, error: () => wrong, why: () => (wrong ? says(wrong) : ''), onChange(f) { subs.add(f); return () => subs.delete(f); } };
}
