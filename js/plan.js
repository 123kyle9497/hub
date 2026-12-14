import * as W from './workouts.js';
import * as E from './events.js';
import * as X from './exercises.js';
import * as Dt from './dates.js';
import { cache } from './db.js';
import { picker } from './picker.js';
import * as P from './progress.js';
import { importOldPlan, hasOldPlan } from './import-old.js';
import { $, $$, esc, catDot, catColor, toast } from './util.js';

const base = '#workout/plan';
// '8' -> [8, null];  '5-8' or '5 to 8' -> [5, 8]
export function parseRange(v) {
  const n = String(v).replace(/,/g, '.').match(/\d+(\.\d+)?/g)?.map(Number) || [];
  return [n[0] ?? null, n[1] != null && n[1] != n[0] ? n[1] : null];
}
export const isCardio = ex => !!ex && (ex.category == 'Run' || ex.category == 'Bike');

export default function plan(el, [mode, arg, extra]) {
  if (mode == 'w') return edit(el, W.byId(arg), arg);
  if (mode == 'new') return edit(el, null, null, Dt.isDate(arg) ? arg : Dt.today(), extra);
  if (mode == 'day') return day(el, Dt.isDate(arg) ? arg : Dt.today());
  if (mode == 'week') return week(el, Dt.mondayOf(Dt.isDate(arg) ? arg : Dt.today()));
  if (mode == 'month') return month(el, /^\d{4}-\d{2}$/.test(arg || '') ? arg : Dt.today().slice(0, 7));
  // remember Month or Week as the default view
  return cache.get('plan-view', 'month') == 'week' ? week(el, Dt.mondayOf(Dt.today())) : month(el, Dt.today().slice(0, 7));
}

function live(el, draw) {
  const offs = [W.onChange(() => (el.isConnected ? draw() : offs.forEach(f => f()))), X.onChange(() => (el.isConnected ? draw() : offs.forEach(f => f())))];
}

const viewToggle = (on, date) => `<div class="seg vt"><a class="btn${on == 'month' ? ' on' : ''}" href="${base}/month/${date.slice(0, 7)}">Month</a><a class="btn${on == 'week' ? ' on' : ''}" href="${base}/week/${date}">Week</a></div>`;
const wcard = w => {
  const c = W.category(w);
  return `<a class="wcard" href="${base}/w/${w.id}" style="--c:${catColor(c)}"><div class="wct"><b>${w.completed ? '<span class="ok">✓</span> ' : ''}${esc(W.title(w))}</b>${W.whoTag(w)}${evChip(w)}${w.is_circuit ? `<span class="badge" style="--c:var(--circuit)">Circuit${w.rounds ? ` · ${w.rounds} rounds` : ''}</span>` : ''}</div>${w.items.length ? `<div class="wci">${w.items.map(i => `<div>${catDot(X.byId(i.ex)?.category)}${W.itemLine(i, w)}</div>`).join('')}</div>` : '<div class="wci mut">No exercises yet</div>'}</a>`;
};
const evChip = w => { const e = w.event_id && E.byId(w.event_id); return e ? `<span class="evtag">⚑ ${esc(e.name)}</span>` : ''; };
const evBanner = d => E.onDate(d).map(e => `<a class="evban" href="#workout/events/e/${e.id}">⚑ <b>${esc(e.name)}</b>${e.distance ? ` <span class="mut">${esc(e.distance)}</span>` : ''}</a>`).join('');
const loadWarn = () => W.loadError() ? `<div class="warn">Couldn't load workouts from the database: ${esc(W.loadError())}</div>` : '';

// ---------- month ----------
function month(el, m) {
  cache.set('plan-view', 'month');
  const draw = () => {
    const first = m + '-01', start = Dt.mondayOf(first), td = Dt.today();
    const last = Dt.addDays(Dt.addMonths(m, 1) + '-01', -1);
    const days = []; for (let d = start; d <= last || days.length % 7; d = Dt.addDays(d, 1)) days.push(d);
    el.innerHTML = `<div class="hrow"><h1>Plan</h1>${viewToggle('month', m == td.slice(0, 7) ? Dt.mondayOf(td) : Dt.mondayOf(first))}</div>${loadWarn()}
${hasOldPlan() ? `<div class="notice"><span>Bring this week's sessions from the old view into the planner?</span><button class="p" data-import>Import</button></div>` : ''}
<div class="calhead"><a class="btn icon" href="${base}/month/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h2>${Dt.monthName(m)}</h2><a class="btn icon" href="${base}/month/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${base}/month/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(d => {
      const ws = W.onDate(d);
      return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}" href="${base}/day/${d}"><span class="dn">${+d.slice(8)}</span>${E.onDate(d).map(e => `<span class="pill evp">⚑ ${esc(e.name)}</span>`).join('')}${ws.map(w => `<span class="pill" style="--c:${catColor(W.category(w))}">${W.who() == 'both' && W.personOf(w) == 'her' ? '<i class="pw">H</i>' : ''}${esc(W.title(w))}</span>`).join('')}</a>`;
    }).join('')}</div>
<p class="mut" style="font-size:13px;margin-top:10px">Tap a day to see or add workouts.</p>`;
  };
  el.addEventListener('click', async e => {
    if (!e.target.closest('[data-import]')) return;
    try { const n = await importOldPlan(); toast(`Imported ${n} workout${n == 1 ? '' : 's'}`); } catch (err) { toast(err.message); }
  });
  live(el, draw); draw();
}

// ---------- week ----------
function week(el, mon) {
  cache.set('plan-view', 'week');
  const draw = () => {
    const td = Dt.today(), days = Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i)), sun = days[6];
    el.innerHTML = `<div class="hrow"><h1>Plan</h1>${viewToggle('week', mon)}</div>${loadWarn()}
<div class="calhead"><a class="btn icon" href="${base}/week/${Dt.addDays(mon, -7)}" aria-label="Previous week">‹</a><h2>${Dt.fmt(mon, { month: 'short', day: 'numeric' })} – ${Dt.fmt(sun, mon.slice(5, 7) == sun.slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}</h2><a class="btn icon" href="${base}/week/${Dt.addDays(mon, 7)}" aria-label="Next week">›</a>${mon != Dt.mondayOf(td) ? `<a class="btn sm" href="${base}/week/${Dt.mondayOf(td)}">Today</a>` : ''}</div>
${days.map(d => {
      const ws = W.onDate(d);
      return `<div class="wday${d == td ? ' today' : ''}"><div class="wdh"><a href="${base}/day/${d}"><b>${Dt.fmt(d, { weekday: 'short' })}</b> ${Dt.fmt(d, { month: 'short', day: 'numeric' })}</a><a class="btn sm" href="${base}/new/${d}">+ Add</a></div>${evBanner(d)}${ws.map(wcard).join('') || '<div class="rest">Rest</div>'}</div>`;
    }).join('')}
<div class="actions"><button data-copyweek ${days.some(d => W.onDate(d).length) ? '' : 'disabled'}>Copy this week to next week</button></div>`;
  };
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-copyweek]'); if (!b) return;
    const ws = W.shown().filter(w => w.date >= mon && w.date <= Dt.addDays(mon, 6));
    const next = Dt.addDays(mon, 7);
    const already = W.shown().filter(w => w.date >= next && w.date <= Dt.addDays(next, 6)).length;
    if (!confirm(`Copy ${ws.length} workout${ws.length == 1 ? '' : 's'} to the week of ${Dt.fmt(next, { month: 'short', day: 'numeric' })}?${already ? `\n\nThat week already has ${already}; they'll be kept.` : ''}`)) return;
    try { await W.copyMany(ws, 7); location.hash = `${base}/week/${next}`; } catch (err) { toast(err.message); }
  });
  live(el, draw); draw();
}

// ---------- day ----------
function day(el, d) {
  const draw = () => {
    const ws = W.onDate(d), mon = Dt.mondayOf(d);
    el.innerHTML = `<div class="hrow"><a class="back" href="${base}/week/${mon}">‹ Week</a><a class="back" href="${base}/month/${d.slice(0, 7)}">Month ›</a></div>
<div class="calhead"><a class="btn icon" href="${base}/day/${Dt.addDays(d, -1)}" aria-label="Previous day">‹</a><h1 style="margin:0">${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}</small></h1><a class="btn icon" href="${base}/day/${Dt.addDays(d, 1)}" aria-label="Next day">›</a></div>
<div class="strip">${Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i)).map(x => `<a href="${base}/day/${x}" class="${x == d ? 'on' : ''}${x == Dt.today() ? ' today' : ''}"><small>${Dt.fmt(x, { weekday: 'narrow' })}</small>${+x.slice(8)}<i>${W.onDate(x).map(w => `<b style="--c:${catColor(W.category(w))}"></b>`).join('')}</i></a>`).join('')}</div>
${loadWarn()}${evBanner(d)}${ws.map(wcard).join('') || '<p class="mut">Nothing planned. Rest day, or add a workout.</p>'}
<div class="two" style="margin-top:16px"><a class="btn p wide" style="margin:0" href="${base}/new/${d}">+ Add workout</a>${ws.length ? `<a class="btn wide" style="margin:0" href="#workout/today/${d}">Log this day</a>` : ''}</div>`;
  };
  live(el, draw); draw();
}

// ---------- create / edit ----------
function blankSet() { return { reps: null, weight: null, bw: false, hold: null }; }
function blankSeg() { return { dist: null, pace: '', zone: '', time: '' }; }

function edit(el, orig, id, date, eventId) {
  if (id && !orig) {
    el.innerHTML = `<a class="back" href="${base}">‹ Plan</a><p class="mut loading">Loading…</p>`;
    const off = W.onChange(() => { off(); if (el.isConnected) plan(el, ['w', id]); });
    setTimeout(() => { if (el.isConnected && !W.byId(id)) el.innerHTML = `<a class="back" href="${base}">‹ Plan</a><p class="mut">That workout wasn't found.</p>`; }, 4000);
    return;
  }
  const isNew = !orig;
  const w = orig ? structuredClone(orig) : { id: null, date, person: W.defaultPerson(), name: '', notes: '', is_circuit: false, rounds: null, items: [], event_id: E.byId(eventId) ? eventId : null };
  let busy = false, copying = false;
  const back = () => `${base}/day/${(orig || w).date}`;

  el.innerHTML = `<a class="back" href="${back()}">‹ Cancel</a>
<h1>${isNew ? 'New workout' : 'Edit workout'}</h1>
<div class="fl">For<div class="seg wseg">${W.PEOPLE.map(([k, l]) => `<button type="button" data-person="${k}" class="${W.personOf(w) == k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
<div class="two"><label class="fl">Date<input class="t" type="date" data-f="date" value="${esc(w.date)}"></label>
<label class="fl">Name <small>(optional)</small><input class="t" data-f="name" value="${esc(w.name)}" placeholder="e.g. Lower" autocapitalize="words"></label></div>
<div class="fl circ"><label class="switch"><input type="checkbox" data-circ ${w.is_circuit ? 'checked' : ''}><span></span>Circuit</label><label class="rounds" ${w.is_circuit ? '' : 'hidden'}>Rounds <input type="number" inputmode="numeric" min="1" data-f="rounds" value="${w.rounds ?? ''}" placeholder="3"></label></div>
<div class="fl">Exercises<div class="items"></div><div class="pick" style="margin-top:8px"></div></div>
${E.all().length || w.event_id ? `<label class="fl">Event <small>(optional)</small><select class="evsel" data-f="event_id"><option value="">None</option>${E.all().filter(e => e.id == w.event_id || e.status != 'skipped' && (!e.date || e.date >= Dt.addDays(Dt.today(), -60))).map(e => `<option value="${e.id}"${e.id == w.event_id ? ' selected' : ''}>${esc(e.name)}${e.date ? ` · ${Dt.fmt(e.date, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</option>`).join('')}</select></label>` : ''}
<label class="fl">Notes<textarea data-f="notes" rows="2" placeholder="Anything to remember">${esc(w.notes)}</textarea></label>
<div class="actions"><button class="p" data-save>Save</button>${isNew ? '' : '<button data-copy>Copy to…</button><button class="danger" data-del>Delete</button>'}</div>
<div class="copyto" hidden><label class="fl">Copy this workout to<input class="t" type="date" data-copydate></label></div>`;

  const setRow = (it, ex, s, j) => {
    const rehab = ex?.category == 'Rehab' || (it.sets || []).some(x => x.hold);
    return `<div class="setrow" data-s="${j}">${w.is_circuit ? '<span class="sn wide">Per round</span>' : `<span class="sn">${j + 1}</span>`}
<input data-k="reps" placeholder="reps" value="${W.rng(s.reps, s.rmax)}" title="A number, or a range like 5-8"><span class="x">×</span>
<input data-k="weight" placeholder="lb" value="${W.rng(s.weight, s.wmax)}" title="A number, or a range like 255-275">
<label class="bw"><input type="checkbox" data-k="bw" ${s.bw ? 'checked' : ''}>BW</label>
${rehab ? `<input data-k="hold" inputmode="numeric" inputmode="numeric" placeholder="hold s" value="${s.hold ?? ''}">` : ''}
${w.is_circuit ? '' : `<button type="button" data-rmset aria-label="Remove set">✕</button>`}</div>`;
  };
  const segRow = (s, j) => `<div class="setrow seg2" data-s="${j}"><input data-k="dist" placeholder="mi" value="${W.rng(s.dist, s.dmax)}"><span class="x">mi</span>
<input data-k="pace" placeholder="pace e.g. 7:30–8:30" value="${esc(s.pace || '')}" class="pace">
<select data-k="zone"><option value="">Zone</option>${[1, 2, 3, 4, 5].map(z => `<option${s.zone == z ? ' selected' : ''}>${z}</option>`).join('')}</select>
<input data-k="time" placeholder="time" value="${esc(s.time || '')}" class="tm">
<button type="button" data-rmset aria-label="Remove segment">✕</button></div>`;

  const drawItems = () => {
    $('.items', el).innerHTML = w.items.length ? w.items.map((it, i) => {
      const ex = X.byId(it.ex), cardio = isCardio(ex);
      const rows = cardio ? (it.segs || []).map(segRow).join('') : (w.is_circuit ? [it.sets?.[0] || blankSet()] : it.sets || []).map((s, j) => setRow(it, ex, s, j)).join('');
      return `<div class="item" data-i="${i}" style="--c:${catColor(ex?.category)}"><div class="ihead">${catDot(ex?.category)}<b>${esc(ex?.name || 'Removed exercise')}</b><button type="button" data-mv="-1" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button type="button" data-mv="1" aria-label="Move down"${i < w.items.length - 1 ? '' : ' disabled'}>↓</button><button type="button" data-rmit aria-label="Remove exercise">✕</button></div>
${P.lastBox(P.lastTime(it.ex, w.date || Dt.today(), w.id, W.personOf(w)), true)}${rows}${w.is_circuit && !cardio ? '' : `<button type="button" class="sm addset" data-addset>${cardio ? '+ Segment' : '+ Set'}</button>`}
<input class="t note" data-note placeholder="Note (optional)" value="${esc(it.note || '')}"></div>`;
    }).join('') : '<p class="mut" style="margin:8px 0 0;font-weight:400">Add exercises from your library below.</p>';
  };
  drawItems();

  picker($('.pick', el), {
    placeholder: 'Add exercise…',
    onPick: ex => {
      // start from what you actually did last time; fall back to the last plan
      const lt = P.lastTime(ex.id, w.date, w.id, W.personOf(w)), last = lt ? { sets: lt.did, segs: lt.did } : W.lastPlanFor(ex.id, w.date, W.personOf(w));
      const it = { id: crypto.randomUUID(), ex: ex.id, sets: [], segs: [], note: '' };
      if (isCardio(ex)) it.segs = last?.segs?.length ? structuredClone(last.segs) : [blankSeg()];
      else it.sets = last?.sets?.length ? structuredClone(last.sets) : (w.is_circuit ? [blankSet()] : [blankSet(), blankSet(), blankSet()]);
      w.items.push(it); drawItems();
    },
  });

  const item = t => w.items[+t.closest('[data-i]')?.dataset.i];
  el.addEventListener('input', ev => {
    const t = ev.target, D = t.dataset;
    if (D.f) { w[D.f] = t.value; return; }
    const it = item(t); if (!it) return;
    if ('note' in D) { it.note = t.value; return; }
    if (D.k) {
      const ex = X.byId(it.ex), arr = isCardio(ex) ? it.segs : it.sets, s = arr[+t.closest('[data-s]').dataset.s];
      if (!s) return;
      if (D.k == 'bw') s.bw = t.checked;
      else if (['reps', 'weight', 'dist'].includes(D.k)) { const [a, b] = parseRange(t.value); s[D.k] = a; s[{ reps: 'rmax', weight: 'wmax', dist: 'dmax' }[D.k]] = b; }
      else if (D.k == 'hold') s.hold = t.value === '' ? null : +t.value.replace(',', '.') || null;
      else s[D.k] = t.value;
    }
  });
  el.addEventListener('change', async ev => {
    const t = ev.target;
    if ('circ' in t.dataset) {
      w.is_circuit = t.checked;
      $('.rounds', el).hidden = !t.checked;
      if (t.checked) w.items.forEach(it => { if (!it.sets.length && !isCardio(X.byId(it.ex))) it.sets = [blankSet()]; });
      drawItems();
    }
    else if (t.dataset.f == 'event_id') w.event_id = t.value || null;
    else if (t.dataset.k == 'zone' || t.dataset.k == 'bw') t.dispatchEvent(new Event('input', { bubbles: true }));
    else if ('copydate' in t.dataset && Dt.isDate(t.value) && !copying) {
      const to = t.value; copying = true;
      try { await W.copy(w, to); toast(`Copied to ${Dt.fmt(to, { weekday: 'short', month: 'short', day: 'numeric' })}`); $('.copyto', el).hidden = true; t.value = ''; }
      catch (err) { toast(err.message); }
      copying = false;
    }
  });
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset, it = item(b), i = +b.closest('[data-i]')?.dataset.i;
    if (D.mv) { const j = i + +D.mv; [w.items[i], w.items[j]] = [w.items[j], w.items[i]]; drawItems(); }
    else if ('rmit' in D) { w.items.splice(i, 1); drawItems(); }
    else if ('addset' in D) {
      const cardio = isCardio(X.byId(it.ex)), arr = cardio ? it.segs : it.sets;
      arr.push(arr.length ? structuredClone(arr.at(-1)) : cardio ? blankSeg() : blankSet()); drawItems();
    }
    else if (D.person) { w.person = D.person; $$('[data-person]', el).forEach(x => x.classList.toggle('on', x == b)); drawItems(); }
    else if ('usesug' in D) { const lt = P.lastTime(it.ex, w.date || Dt.today(), w.id, W.personOf(w)); if (lt) { if (isCardio(X.byId(it.ex))) it.segs = structuredClone(lt.segs); else it.sets = structuredClone(lt.sets); } drawItems(); }
    else if ('rmset' in D) { const arr = isCardio(X.byId(it.ex)) ? it.segs : it.sets; arr.splice(+b.closest('[data-s]').dataset.s, 1); drawItems(); }
    else if ('copy' in D) { $('.copyto', el).hidden = false; $('[data-copydate]', el).focus(); }
    else if ('save' in D) {
      if (busy) return;
      if (!Dt.isDate(w.date)) { toast('Pick a date.'); return; }
      busy = true; b.disabled = true; b.textContent = 'Saving…';
      try { const saved = await W.save(w); location.hash = `${base}/day/${saved.date}`; }
      catch (err) { toast(err.message); busy = false; b.disabled = false; b.textContent = 'Save'; }
    }
    else if ('del' in D) {
      if (!confirm('Delete this workout?')) return;
      try { await W.remove(w.id); location.hash = back(); } catch (err) { toast(err.message); }
    }
  });
}
