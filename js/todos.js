// The to-do list (#planner/list): your own unstructured list, and beside it everything open from every section.
// Filter with #planner/list/<section>. Anything here can be given a time.
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as W from './workouts.js';
import { cache } from './db.js';
import { $, esc, sheet, toast, cap } from './util.js';
import { ic } from './icons.js';
import { paint, paintItem, planChip, repFields, bindRep, readRep, lenField, readLen, checkItem } from './plansheet.js';
import { create, say, tags } from './quick.js';
import { parse } from './quickparse.js';

const FILTERS = [['', 'Everything'], ['mine', 'My list'], ['budget', 'Budget'], ['workout', 'Workout'], ['worship', 'Worship'], ['journal', 'Journal'], ['study', 'Study']];

export function taskSheet(id, after = () => {}) {
  const t = D.taskById(id); if (!t) return;
  let sub = structuredClone(t.sub || []);
  const f = sheet('To-do', `<label class="fl">What<input class="t" name="title" value="${esc(t.title)}" required autocomplete="off"></label>
<div class="two"><label class="fl">Day <small>(when you’ll do it)</small><input class="t" type="date" name="date" value="${t.date || ''}"></label><label class="fl">Deadline<input class="t" type="date" name="due" value="${t.due || ''}"></label></div>
<div class="two"><label class="fl">Area<select name="area"><option value="">Personal</option>${D.areas().map(a => `<option value="${a.id}"${a.id == t.area ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>${lenField(t.est)}</div>
<div class="fl">Priority<div class="picks">${[['', 'None'], [1, 'High'], [2, 'Medium'], [3, 'Low']].map(([v, n]) => `<label><input type="radio" name="pri" value="${v}"${(t.pri || '') == v ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
${repFields(t.rep, { year: true })}
<div class="fl">Steps<div class="cl" data-steps></div><input class="t" name="step" placeholder="Add a step" autocomplete="off" aria-label="Add a step"></div>
<label class="fl">Notes<textarea name="notes" rows="3">${esc(t.notes || '')}</textarea></label>
<label class="check"><input type="checkbox" name="some"${t.some ? ' checked' : ''}> Someday: keep it off the list to plan</label>
<label class="fl delchk"><input type="checkbox" name="del"> Delete this to-do</label>`, () => {
    if (f.del.checked) { D.removeTask(id); toast('Deleted.', ['Undo', () => { D.undo(); after(); }]); after(); return; }
    if (f.step.value.trim()) sub.push({ id: D.uid(), t: f.step.value.trim(), done: false });
    const title = f.title.value.trim(); if (!title) return false;
    const date = Dt.isDate(f.date.value) ? f.date.value : null, due = Dt.isDate(f.due.value) ? f.due.value : null, rep = readRep(f, date || due || Dt.today());
    D.editTask(id, { title, date: date || (rep && !due ? Dt.today() : null), due, area: f.area.value, est: readLen(f), pri: +f.querySelector('[name=pri]:checked')?.value || null, rep, sub, notes: f.notes.value.trim(), some: f.some.checked ? 1 : null }); after();
  });
  const steps = () => { f.querySelector('[data-steps]').innerHTML = sub.map((s, i) => `<div class="cli2"><label><input type="checkbox" data-s="${i}"${s.done ? ' checked' : ''}><span>${esc(s.t)}</span></label><button type="button" class="icb" data-sx="${i}" aria-label="Remove ${esc(s.t)}">${ic('x')}</button></div>`).join(''); };
  f.addEventListener('keydown', e => { if (e.target.name == 'step' && e.key == 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { sub.push({ id: D.uid(), t: v, done: false }); e.target.value = ''; steps(); } } });
  f.addEventListener('change', e => { if (e.target.dataset.s) sub[+e.target.dataset.s].done = e.target.checked; });
  f.addEventListener('click', e => { const x = e.target.closest('[data-sx]'); if (x) { sub.splice(+x.dataset.sx, 1); steps(); } });
  bindRep(f); steps();
}

export function areasSheet(after = () => {}) {
  let l = structuredClone(D.areas());
  const f = sheet('My areas', `<p class="mut">Colors for the things that aren’t budget, workouts, worship, journals or study.</p><div data-areas></div><button type="button" class="more" data-newarea>Add an area</button>`, () => {
    l.forEach((a, i) => { a.name = f[`n${i}`]?.value.trim() || a.name; }); D.saveAreas(l.filter(a => a.name)); after();
  });
  const draw = () => { f.querySelector('[data-areas]').innerHTML = l.map((a, i) => `<div class="arow"><input class="t" name="n${i}" value="${esc(a.name)}" aria-label="Name" placeholder="Name"><div class="acols">${D.AREA_COLORS.slice(1).map(c => `<button type="button" data-ac="${i}" data-c="${c}" class="${a.color == c ? 'on' : ''}" style="--k:${c}" aria-label="Color"></button>`).join('')}</div><button type="button" class="icb" data-ax="${i}" aria-label="Remove ${esc(a.name)}">${ic('x')}</button></div>`).join(''); };
  const read = () => l.forEach((a, i) => { a.name = f[`n${i}`]?.value ?? a.name; });
  f.addEventListener('click', e => {
    const c = e.target.closest('[data-ac]'), x = e.target.closest('[data-ax]');
    if (c) { read(); l[+c.dataset.ac].color = c.dataset.c; draw(); }
    if (x) { read(); l.splice(+x.dataset.ax, 1); draw(); }
    if (e.target.closest('[data-newarea]')) { read(); l.push({ id: D.uid(), name: '', color: D.AREA_COLORS[1 + l.length % (D.AREA_COLORS.length - 1)] }); draw(); f[`n${l.length - 1}`].focus(); }
  });
  draw();
}

// One open thing in a list: tick it, open it, give it a time. Needs data-tick and data-edit handled around it.
export function itemRow(it) {
  const td = Dt.today();
  const mine = it.key.startsWith('my:'), t = mine ? D.taskById(it.key.slice(3)) : null, late = !it.done && it.when && it.when < td, st = (t?.sub || []), on = st.filter(s => s.done).length;
  const bits = [it.when ? `<em class="${late ? 'late' : ''}">${cap(`${late ? 'was ' : ''}${it.due ? 'due ' : ''}${D.relShort(it.when)}`)}</em>` : '', it.deadline && it.deadline != it.when ? `<em>Due ${D.relShort(it.deadline)}</em>` : '', it.sub ? `<span>${esc(it.sub)}</span>` : '', it.amt ? `<span>${So.amount(it)}</span>` : '', it.rep ? `<span>${D.repText(it.rep, it.when)}</span>` : '', st.length ? `<span>${on} of ${st.length} steps</span>` : '', it.wk ? `<span>${D.dur(So.weekMins(it, td))} of ${D.dur(it.wk)} planned this week</span>` : ''].filter(Boolean).join('');
  const body = `<b>${it.pri ? `<i class="pri p${it.pri}">${ic('flag')}</i>` : ''}${esc(it.title)}</b>${bits ? `<span class="meta">${bits}</span>` : ''}${t?.notes ? `<small>${esc(t.notes)}</small>` : ''}`;
  return `<div class="todo${it.done ? ' done' : ''}" style="${paintItem(it)}"${mine && !it.done ? ` draggable="true" data-id="${t.id}"` : ''}>${it.kind == 'going' ? '<i class="tsq"></i>' : `<button class="tick" data-tick="${esc(it.key)}" aria-pressed="${it.done}" aria-label="${it.done ? 'Not done' : 'Done'}: ${esc(it.title)}"></button>`}${mine ? `<button class="todob" data-edit="${t.id}">${body}</button>` : `<a class="todob" href="${it.href}">${body}</a>`}${it.done ? '' : planChip(it.key)}</div>`;
}
const row = it => itemRow(it);
const SHOW = 5;

export default function todos(el, only = '') {
  if (!FILTERS.some(f => f[0] == only)) only = '';
  let showDone = false, showSome = false, showLater = false;
  el.className = 'page';
  const td = Dt.today(), soon = Dt.addDays(td, 14);
  // new things first, then the order you dragged them into
  const ord = (a, b) => (a.ord == null) != (b.ord == null) ? (a.ord == null ? -1 : 1) : a.ord != null ? a.ord - b.ord : (b.at ?? 0) - (a.at ?? 0);
  const by = (a, b) => String(a.when || '9').localeCompare(String(b.when || '9'));
  const draw = () => {
    if (!el.isConnected) return;
    const all = So.everything(), mineT = D.tasks(), get = l => l.map(t => So.resolve('my:' + t.id));
    const my = get(mineT.filter(t => !t.done && !t.some).sort(ord)), some = get(mineT.filter(t => !t.done && t.some).sort(ord)), done = get(mineT.filter(t => t.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))).slice(0, 60));
    // a section's things for the next two weeks come first; the rest of a long plan waits behind a button
    const sec = s => [...all.once.filter(x => x.sec == s).sort(by), ...all.daily.filter(x => x.sec == s && !x.done), ...all.going.filter(x => x.sec == s)], near = l => l.filter(x => !x.when || x.when <= soon);
    const count = s => (s == 'mine' ? my.length : s ? near(sec(s)).length : 0);
    const head = (s, n) => `<h2 class="gh" style="${paint(s)}"><i class="sq"></i>${So.SEC[s].name} <small>${n || ''}</small><a href="#${s == 'budget' ? 'budget/tasks' : s}">Open ${So.SEC[s].name}</a></h2>`;
    const card = l => `<div class="card todos">${l.map(row).join('')}</div>`;
    const sect = s => { const l = near(sec(s)), more = l.length - SHOW; return l.length ? `<section>${head(s, count(s))}${card(l.slice(0, more == 1 ? SHOW + 1 : SHOW))}${more > 1 ? `<a class="morel" href="#planner/list/${s}">${more} more</a>` : ''}</section>` : ''; };
    const single = s => { const l = sec(s), n = near(l), late = n.filter(x => x.when && x.when < td), now = n.filter(x => !late.includes(x)), far = l.filter(x => !n.includes(x));
      return `<section>${head(s, count(s))}${late.length ? `<h3 class="sub3 late">Overdue</h3>${card(late)}` : ''}${now.length ? `${late.length ? '<h3 class="sub3">Next two weeks</h3>' : ''}${card(now)}` : late.length ? '' : `<div class="empty"><p>Nothing open in ${So.SEC[s].name} right now.</p></div>`}
${far.length ? `<button class="fold" data-later aria-expanded="${showLater}">Further out <small>${far.length}</small></button>${showLater ? card(far.slice(0, 60)) + (far.length > 60 ? `<p class="mut">And ${far.length - 60} more after that.</p>` : '') : ''}` : ''}</section>`; };
    const mineH = `<section class="mylist"><h2 class="gh" style="${paint('mine')}"><i class="sq"></i>My list <small>${my.length || ''}</small><button class="lnk" data-areas>Areas</button></h2>
<div class="card todos" data-mine><form class="nq">${ic('plus')}<input name="nq" placeholder="Add something to do" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" aria-label="Add something to do"><button class="p sm" hidden>Add</button><small hidden></small></form>${my.map(row).join('') || '<p class="ovr">Errands, calls, ideas. No date needed. When you’re ready, give one a time and it moves onto a day.</p>'}</div>
${some.length ? `<button class="fold" data-some aria-expanded="${showSome}">Someday <small>${some.length}</small></button>${showSome ? card(some) : ''}` : ''}
${done.length ? `<button class="fold" data-done aria-expanded="${showDone}">Done <small>${done.length}</small></button>${showDone ? card(done) : ''}` : ''}</section>`;
    const old = $('.nq', el), typing = old?.contains(document.activeElement);   // the box being typed in outlives a redraw
    el.innerHTML = `<div class="phead"><div><h1>To-dos</h1><p>Your own list, and what your sections are waiting on.</p></div></div>
<div class="secf big" role="group" aria-label="Show">${FILTERS.map(([k, n]) => { const c = count(k); return `<a href="#planner/list${k ? '/' + k : ''}" class="${k == only ? 'on' : ''}" style="${k ? paint(k) : '--k:var(--ink);--on:#fff'}"${k == only ? ' aria-current="page"' : ''}>${k ? '<i></i>' : ''}${n}${c ? `<small>${c}</small>` : ''}</a>`; }).join('')}</div>
${only == 'mine' ? mineH : only ? single(only) : `<div class="tdg"><div>${mineH}</div><div>${sect('budget')}${sect('workout')}</div><div>${sect('study')}${sect('worship')}${sect('journal')}</div></div>`}`;
    if (old && $('.nq', el)) { $('.nq', el).replaceWith(old); if (typing) old.nq.focus({ preventScroll: true }); }
  };
  // type, Enter, type, Enter: dates, times and #names are understood here too
  const read = f => parse(f.nq.value, { tags: tags(), keep: [], tag: null });
  el.addEventListener('input', e => {
    const f = e.target.closest('.nq'); if (!f) return; const p = read(f), t = p.tag, words = [t && t.sec != 'mine' ? t.name : t?.name, say(p)].filter(Boolean).join(' · ');
    f.querySelector('button').hidden = !f.nq.value.trim(); const s = f.querySelector('small'); s.hidden = !words; s.textContent = words;
  });
  el.addEventListener('submit', e => {
    const f = e.target.closest('.nq'); if (!f) return; e.preventDefault(); const p = read(f); if (!p.title && !p.tag) return;
    if (p.at != null) p.date ||= td;
    const r = create(p); f.nq.value = ''; f.querySelector('button').hidden = f.querySelector('small').hidden = true; draw(); $('.nq', el)?.nq.focus({ preventScroll: true });
    if (r.block) toast(`Planned ${D.relShort(r.block.d)} at ${D.clock(r.block.at)}.`, ['Show', () => { location.hash = `#planner/day/${r.block.d}/${r.block.id}`; }]); else if (p.tag && p.tag.sec != 'mine') toast(r.msg);
  });
  el.addEventListener('click', e => {
    const q = s => e.target.closest(s); let x;
    if ((x = q('[data-tick]'))) return checkItem(x.dataset.tick, td);
    if ((x = q('[data-edit]'))) return taskSheet(x.dataset.edit, draw);
    if (q('[data-later]')) { showLater = !showLater; draw(); }
    if (q('[data-areas]')) return areasSheet(draw);
    if (q('[data-done]')) { showDone = !showDone; draw(); }
    if (q('[data-some]')) { showSome = !showSome; draw(); }
  });
  // put your own list in the order you want
  let from = null;
  el.addEventListener('dragstart', e => { const r = e.target.closest?.('[data-mine] [data-id]'); if (!r) return; from = r.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.textContent.trim()); r.classList.add('lift'); });
  el.addEventListener('dragover', e => { const r = e.target.closest?.('[data-mine] [data-id]'); if (!from || !r) return; e.preventDefault(); const b = r.getBoundingClientRect(); el.querySelectorAll('.above,.below').forEach(y => y.classList.remove('above', 'below')); if (r.dataset.id != from) r.classList.add(e.clientY < b.top + b.height / 2 ? 'above' : 'below'); });
  el.addEventListener('dragend', () => { from = null; el.querySelectorAll('.lift,.above,.below').forEach(y => y.classList.remove('lift', 'above', 'below')); });
  el.addEventListener('drop', e => {
    const r = el.querySelector('.above,.below'); if (!from || !r) return; e.preventDefault();
    const ids = [...el.querySelectorAll('[data-mine] [data-id]')].map(y => y.dataset.id).filter(y => y != from); ids.splice(ids.indexOf(r.dataset.id) + (r.classList.contains('below') ? 1 : 0), 0, from);
    D.change('List reordered', () => ids.forEach((id, i) => { D.taskById(id).ord = i; }));
  });
  const offs = [D.onChange(re), W.onChange(re)];
  function re() { if (!el.isConnected) return offs.forEach(f => f()); draw(); }
  draw(); cache.set('plseen', td);
}
