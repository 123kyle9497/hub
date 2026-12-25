// Events tab: races and goals, their checklists, and the workouts tagged to them.
import * as E from './events.js';
import * as W from './workouts.js';
import * as Dt from './dates.js';
import { isDone } from './history.js';
import { planChip } from './plansheet.js';
import { ic } from './icons.js';
import { $, esc, CATS, catDot, catColor, safeUrl, toast, settle, afterPress } from './util.js';

const base = '#workout/events';

export default function events(el, [mode, id, sub]) {
  if (mode == 'new') return edit(el, null);
  if (mode == 'e' && id && sub == 'edit') return edit(el, id);
  if (mode == 'e' && id) return detail(el, id);
  list(el);
}

function live(el, draw) {
  const offs = [E.onChange(go), W.onChange(go)];
  function go() { if (!el.isConnected) return offs.forEach(f => f()); if (!el.contains(document.activeElement) || document.activeElement.tagName == 'BUTTON') draw(); }
}

const when = e => (e.date ? Dt.fmt(e.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Date not set');
const statusBadge = e => `<span class="evs s-${e.status}">${E.STATUS[e.status] || ''}</span>`;
function training(e) {
  const ws = W.forEvent(e.id), td = Dt.today();
  const done = ws.filter(isDone).length, toGo = ws.filter(w => !isDone(w) && w.date >= td).length;
  return { ws, done, toGo, missed: ws.length - done - toGo };
}
const bar = (t, cls = '') => t.ws.length ? `<div class="evbar ${cls}"><i style="width:${t.done / t.ws.length * 100}%"></i></div><small class="mut">${t.done} done · ${t.toGo} to go${t.missed ? ` · ${t.missed} missed` : ''}</small>` : '';

// ---------- list ----------
function list(el) {
  const draw = () => {
    const up = E.upcoming(), past = E.past();
    const next = up.find(e => e.date && e.status != 'skipped');
    const card = e => {
      const t = training(e), eq = e.equipment.length;
      return `<a class="evc" href="${base}/e/${e.id}"><div class="evd">${e.date ? `<small>${Dt.fmt(e.date, { month: 'short' })}</small><b>${+e.date.slice(8)}</b><small>${e.date.slice(0, 4)}</small>` : '<b>?</b>'}</div>
<div class="evb"><b>${esc(e.name)}</b><small>${[e.location, e.distance].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small>
<div class="evm">${statusBadge(e)}${t.ws.length ? `<span class="mut">${t.ws.length} workout${t.ws.length == 1 ? '' : 's'}</span>` : ''}${eq ? `<span class="mut">${e.equipment.filter(x => x.done).length}/${eq} gear</span>` : ''}</div></div>
<span class="evcd">${E.countdown(e.date)}</span></a>`;
    };
    el.innerHTML = `<div class="hrow"><h1>Events</h1><a class="btn p" href="${base}/new">+ New event</a></div>
${E.loadError() ? `<div class="warn">Couldn't load events: ${esc(E.loadError())}</div>` : ''}
${next ? (() => { const t = training(next), n = E.daysTo(next.date); return `<a class="evhero" href="${base}/e/${next.id}"><span class="mut">Next up</span><h2>${esc(next.name)}</h2>
<div class="evbig"><b>${n == 0 ? 'Today' : n}</b>${n == 0 ? '' : `<span>day${n == 1 ? '' : 's'} to go</span>`}</div>
<p class="mut">${when(next)}${next.location ? ` · ${esc(next.location)}` : ''}${next.distance ? ` · ${esc(next.distance)}` : ''}</p>${bar(t)}</a>`; })() : ''}
<h2>Upcoming</h2>
<div class="evlist">${up.map(card).join('') || '<p class="mut">No upcoming events. Add a race or goal to train for.</p>'}</div>
${past.length ? `<h2>Past</h2><div class="evlist past">${past.map(card).join('')}</div>` : ''}`;
  };
  live(el, draw); draw();
}

// ---------- one event ----------
function detail(el, id) {
  let showDone = false, showAll = false;
  const tag = { from: null, to: null, cats: null };
  const draw = () => {
    const e = E.byId(id), td = Dt.today();
    if (!e) { el.innerHTML = `<a class="back" href="${base}">‹ Events</a><p class="mut">${E.all().length ? "That event wasn't found." : 'Loading…'}</p>`; return; }
    const t = training(e);
    tag.from ??= t.ws[0]?.date && t.ws[0].date < td ? t.ws[0].date : td;
    tag.to ??= e.date || Dt.addDays(td, 30);
    tag.cats ??= t.ws.length ? [...new Set(t.ws.map(W.category))] : ['Run'];
    const cand = W.all().filter(w => w.date >= tag.from && w.date <= tag.to && w.event_id != e.id && tag.cats.includes(W.category(w)));
    const moving = cand.filter(w => w.event_id && E.byId(w.event_id)).length;
    const upc = t.ws.filter(w => !isDone(w) && w.date >= td), done = t.ws.filter(w => isDone(w) || w.date < td);
    const wrow = w => `<div class="evw${isDone(w) ? ' ok' : ''}" style="--c:${catColor(W.category(w))}">${catDot(W.category(w))}<a href="${w.date <= td ? `#workout/today/${w.date}` : `#workout/plan/w/${w.id}`}"><b>${esc(W.title(w))}</b><small>${Dt.fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric' })}${isDone(w) ? ' · ✓ Done' : w.date < td ? ' · Not done' : ''}</small></a><button class="sm" data-untag="${w.id}" aria-label="Untag ${esc(W.title(w))}">✕</button></div>`;
    const check = key => `<div class="card cl">${e[key].map((x, i) => `<div class="clir"><button class="cli${x.done ? ' on' : ''}" data-tg="${key}" data-i="${i}" aria-pressed="${x.done}"><span class="box">${x.done ? '✓' : ''}</span><span>${esc(x.t)}</span></button>${key == 'tasks' && !x.done && e.status != 'skipped' && e.status != 'done' && !(e.date < td) ? planChip(`ev:${e.id}:${x.t}`) : ''}</div>`).join('')}
<form class="cladd" data-add="${key}"><input class="t" placeholder="${key == 'equipment' ? 'Add gear' : 'Add a task'}" aria-label="${key == 'equipment' ? 'Add gear' : 'Add a task'}"><button>Add</button></form></div>`;
    const cnt = key => e[key].length ? `<small class="mut">${e[key].filter(x => x.done).length} of ${e[key].length}${key == 'equipment' ? ' ready' : ' done'}</small>` : '';
    const links = e.links.map(l => ({ t: l.title || l.url, u: safeUrl(l.url) })).filter(l => l.u);
    const n = E.daysTo(e.date), left = e.date && n >= 0;
    el.innerHTML = `<a class="back" href="${base}">‹ Events</a>
<div class="evhero evone"><div class="evt"><h1>${esc(e.name)}</h1><p>${[when(e), e.location, e.distance].filter(Boolean).map(esc).join(' · ')}</p><div class="eva">${statusBadge(e)}<a class="btn" href="${base}/e/${e.id}/edit">Edit</a></div></div>
${left ? `<div class="evbig"><b>${n == 0 ? 'Today' : n}</b>${n == 0 ? '' : `<span>day${n == 1 ? '' : 's'} to go</span>`}</div>` : e.date ? `<div class="evbig past"><span>${E.countdown(e.date)}</span></div>` : ''}
${t.ws.length ? `<div class="evprog">${bar(t)}</div>` : ''}</div>
<div class="cols"><div class="c1"><section style="order:2"><h2>Training</h2>
${e.training_plan ? `<div class="card"><p class="pre evtext" style="margin:12px 0">${esc(e.training_plan)}</p></div>` : ''}
<div class="card evtrain">${t.ws.length ? '' : '<p class="mut">No workouts tagged yet. Tag them below, or plan new ones for this event.</p>'}
${(showAll ? upc : upc.slice(0, 5)).map(wrow).join('')}
${upc.length > 5 && !showAll ? `<button class="more" data-all>Show all ${upc.length} upcoming</button>` : ''}
${done.length ? (showDone ? done.slice().reverse().map(wrow).join('') : `<button class="more" data-done>Show ${done.length} past workout${done.length == 1 ? '' : 's'}</button>`) : ''}
</div>
<div class="two" style="margin-top:10px"><a class="btn wide" style="margin:0" href="#workout/plan/new/${e.date && e.date > td ? Dt.addDays(td, 1) : td}/${e.id}">+ Plan a workout</a><button class="wide" data-tagopen>Tag workouts</button></div>
<div class="card pad tagger" ${sessionStorage.getItem('tagopen') == e.id ? '' : 'hidden'}>
<p>Tag existing workouts to this event.</p>
<div class="two"><label class="fl">From<input class="t" type="date" data-tf="from" value="${tag.from}"></label><label class="fl">To<input class="t" type="date" data-tf="to" value="${tag.to}"></label></div>
<div class="seg" style="margin:10px 0">${CATS.map(c => `<button data-tc="${c}" class="${tag.cats.includes(c) ? 'on' : ''}" style="--c:${catColor(c)}">${c}</button>`).join('')}</div>
${moving ? `<p class="mut small">${moving} of these ${moving == 1 ? 'is' : 'are'} tagged to another event and will move here.</p>` : ''}
<button class="p wide" data-tagdo ${cand.length ? '' : 'disabled'} style="width:100%;justify-content:center">${cand.length ? `Tag ${cand.length} workout${cand.length == 1 ? '' : 's'}` : 'No matching workouts'}</button>
</div></section></div>
<div class="c2"><section style="order:1">${e.result ? `<h2>Result</h2><div class="card pad"><p class="pre" style="margin:0">${esc(e.result)}</p></div>` : ''}
${e.description ? `<h2>About it</h2><div class="card pad"><p class="pre" style="margin:0">${esc(e.description)}</p></div>` : ''}
<h2>To do before ${cnt('tasks')}</h2>${check('tasks')}</section>
<section style="order:3"><h2>Equipment ${cnt('equipment')}</h2>${check('equipment')}
${links.length ? `<h2>Links</h2><div class="card">${links.map(l => `<div class="row"><a href="${esc(l.u)}" target="_blank" rel="noopener">${esc(l.t)}</a></div>`).join('')}</div>` : ''}</section></div></div>`;
  };

  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset, e = E.byId(id); if (!e) return;
    if (D.tg) { try { await E.toggle(id, D.tg, +D.i); } catch (err) { toast(err.message); } }
    else if ('all' in D) { showAll = true; draw(); }
    else if ('done' in D) { showDone = true; draw(); }
    else if ('tagopen' in D) { const open = sessionStorage.getItem('tagopen') == id; sessionStorage.setItem('tagopen', open ? '' : id); draw(); }
    else if (D.tc) { tag.cats = tag.cats.includes(D.tc) ? tag.cats.filter(c => c != D.tc) : [...tag.cats, D.tc]; draw(); }
    else if (D.untag) { try { await W.tagMany([D.untag], null); } catch (err) { toast(err.message); } }
    else if ('tagdo' in D) {
      const ids = W.all().filter(w => w.date >= tag.from && w.date <= tag.to && w.event_id != id && tag.cats.includes(W.category(w))).map(w => w.id);
      b.disabled = true;
      try { await W.tagMany(ids, id); toast(`Tagged ${ids.length} workout${ids.length == 1 ? '' : 's'}`); sessionStorage.setItem('tagopen', ''); draw(); }
      catch (err) { toast(err.message); b.disabled = false; }
    }
  });
  el.addEventListener('change', ev => { const t = ev.target, k = t.dataset.tf; if (k) settle(t, () => { if (!Dt.isDate(t.value) || tag[k] == t.value) return; const on = document.activeElement == t; tag[k] = t.value; afterPress(() => { draw(); if (on) $(`[data-tf=${k}]`, el)?.focus({ preventScroll: true }); }); }); });
  el.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = ev.target, key = f.dataset.add, inp = f.querySelector('input'), e = E.byId(id);
    if (!key || !e || !inp.value.trim()) return;
    const copy = structuredClone(e); copy[key].push({ t: inp.value.trim(), done: false });
    try { await E.save(copy); draw(); el.querySelector(`[data-add=${key}] input`)?.focus(); } catch (err) { toast(err.message); }
  });
  live(el, draw); draw();
}

// ---------- create / edit ----------
function edit(el, id) {
  const orig = id && E.byId(id);
  if (id && !orig) { el.innerHTML = `<a class="back" href="${base}">‹ Events</a><p class="mut loading">Loading…</p>`; const off = E.onChange(() => { off(); if (el.isConnected && E.byId(id)) edit(el, id); }); return; }
  const was = orig && structuredClone(orig), e = orig ? structuredClone(orig) : { name: '', date: '', location: '', distance: '', status: 'signed_up', description: '', training_plan: '', equipment: [], tasks: [], links: [], result: '' };
  const lines = l => l.map(x => x.t).join('\n');
  const fromLines = (txt, old) => txt.split('\n').map(t => t.trim()).filter(Boolean).map(t => ({ t, done: !!old.find(o => o.t == t)?.done }));
  let busy = false;
  const back = orig ? `${base}/e/${orig.id}` : base;
  el.innerHTML = `<a class="back" href="${back}">‹ Cancel</a>
<h1>${orig ? 'Edit event' : 'New event'}</h1>
<label class="fl">Name<input class="t" data-f="name" value="${esc(e.name)}" placeholder="e.g. Buffalo Run 25k" autocapitalize="words"></label>
<div class="two"><label class="fl">Date<input class="t" type="date" data-f="date" value="${esc(e.date || '')}"></label>
<label class="fl">Distance <small>(optional)</small><input class="t" data-f="distance" value="${esc(e.distance)}" placeholder="25k / 16.5 mi"></label></div>
<label class="fl">Where<input class="t" data-f="location" value="${esc(e.location)}" placeholder="Location"></label>
<div class="fl">Status<div class="seg" style="margin-top:7px">${Object.entries(E.STATUS).map(([k, l]) => `<button type="button" data-st="${k}" class="${e.status == k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
<label class="fl">Description<textarea data-f="description" rows="3" placeholder="What it is, start time, anything to remember">${esc(e.description)}</textarea></label>
<label class="fl">Training plan<textarea data-f="training_plan" rows="4" placeholder="How you'll get ready">${esc(e.training_plan)}</textarea></label>
<label class="fl">Equipment <small>(one per line)</small><textarea data-l="equipment" rows="5" placeholder="Running vest&#10;Trail shoes">${esc(lines(e.equipment))}</textarea></label>
<label class="fl">To do before <small>(one per line)</small><textarea data-l="tasks" rows="3" placeholder="Pick up race packet">${esc(lines(e.tasks))}</textarea></label>
<div class="fl">Links<div class="res" style="margin-top:7px"></div><button type="button" class="sm" data-addlink style="margin-top:6px">+ Link</button></div>
<label class="fl">Result <small>(after the event)</small><textarea data-f="result" rows="2" placeholder="Finish time, how it went">${esc(e.result)}</textarea></label>
<div class="actions"><button class="p" data-save>Save</button>${orig ? '<button class="danger" data-del>Delete</button>' : ''}</div>`;
  const drawLinks = () => { $('.res', el).innerHTML = e.links.map((r, i) => `<div class="rr"><input data-lt="${i}" value="${esc(r.title)}" placeholder="Title"><input class="u" data-lu="${i}" value="${esc(r.url)}" placeholder="Link" inputmode="url" autocapitalize="off"><button type="button" data-lr="${i}" aria-label="Remove link">✕</button></div>`).join(''); };
  drawLinks();
  el.addEventListener('input', ev => {
    const t = ev.target, D = t.dataset;
    if (D.f) e[D.f] = t.value;
    else if (D.l) e[D.l] = fromLines(t.value, orig?.[D.l] || []);
    else if (D.lt) e.links[D.lt].title = t.value;
    else if (D.lu) e.links[D.lu].url = t.value;
  });
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.st) { e.status = D.st; el.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x == b)); }
    else if ('addlink' in D) { e.links.push({ title: '', url: '' }); drawLinks(); $(`[data-lt="${e.links.length - 1}"]`, el).focus(); }
    else if (D.lr) { e.links.splice(+D.lr, 1); drawLinks(); }
    else if ('save' in D) {
      if (busy) return; busy = true; b.disabled = true; b.textContent = 'Saving…';
      try { const s = await E.save(e, was); location.hash = `${base}/e/${s.id}`; }
      catch (err) { toast(err.message); busy = false; b.disabled = false; b.textContent = 'Save'; }
    }
    else if ('del' in D) {
      const n = W.forEvent(orig.id).length;
      if (!confirm(`Delete ${orig.name}?${n ? `\n\nIts ${n} workout${n == 1 ? ' stays' : 's stay'} in your plan, just untagged.` : ''}`)) return;
      try { await E.remove(orig.id); await W.refresh(); location.hash = base; } catch (err) { toast(err.message); }
    }
  });
}
