// The to-do list (#planner/list): your own unstructured list, and beside it everything open from every section.
// Filter with #planner/list/<section>. Anything here can be given a time.
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as W from './workouts.js';
import * as Wo from './worship.js';
import { cache } from './db.js';
import { $, esc, sheet, toast, cap } from './util.js';
import { ic } from './icons.js';
import { paint, paintItem, planChip, checkItem, checkPart, partRows } from './plansheet.js';
import { taskSheet, nest } from './under.js';
import { create, say, tags } from './quick.js';
import { parse } from './quickparse.js';

const FILTERS = [['', 'Everything'], ['mine', 'My list'], ['budget', 'Budget'], ['workout', 'Workout'], ['worship', 'Worship'], ['journal', 'Journal'], ['study', 'Study']];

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

// One open thing in a list: tick it, open it, give it a time. What's under it stands below it, and folds away.
// The page around it needs rowClicks(el, draw).
const openKids = it => { const v = cache.get('plkid', {})[it.key]; return v ?? (D.isParent(it.own) ? 1 : 0); };
export function itemRow(it) {
  const td = Dt.today(), t = it.own, late = !it.done && it.when && it.when < td, st = t && it.parts || [], on = st.filter(s => s.done).length, kids = st.length && !it.done, open = kids && openKids(it);
  const bits = [it.when ? `<em class="${late ? 'late' : ''}">${cap(`${late ? 'was ' : ''}${it.due ? 'due ' : ''}${D.relShort(it.when)}`)}</em>` : '', it.deadline && it.deadline != it.when ? `<em>Due ${D.relShort(it.deadline)}</em>` : '', it.sub ? `<span>${esc(it.sub)}</span>` : '', it.amt ? `<span>${So.amount(it)}</span>` : '', it.rep ? `<span>${D.repText(it.rep, it.when)}</span>` : '', it.wk ? `<span>${D.dur(So.weekMins(it, td))} of ${D.dur(it.wk)} planned this week</span>` : ''].filter(Boolean).join('');
  const body = `<b>${it.pri ? `<i class="pri p${it.pri}">${ic('flag')}</i>` : ''}${esc(it.title)}</b>${bits ? `<span class="meta">${bits}</span>` : ''}${t?.notes ? `<small>${esc(t.notes)}</small>` : ''}`, day = it.round ? it.when : td;
  return `<div class="todo${it.done ? ' done' : ''}" style="${paintItem(it)}"${it.done || it.kind == 'daily' && !t ? '' : ` draggable="true" data-k="${esc(it.key)}"`}${t && !it.done ? ` data-id="${t.id}"` : ''}>${it.kind == 'going' ? '<i class="tsq"></i>' : `<button class="tick" data-tick="${esc(it.key)}" data-td="${day}" aria-pressed="${it.done}" aria-label="${it.done ? 'Not done' : 'Done'}: ${esc(it.title)}"></button>`}${t ? `<button class="todob" data-edit="${t.id}">${body}</button>` : `<a class="todob" href="${it.href}" draggable="false">${body}</a>`}${kids ? `<button class="tix" data-kids="${esc(it.key)}" data-on="${+!!open}" aria-expanded="${!!open}" aria-label="What’s in ${esc(it.title)}: ${on} of ${st.length} done">${on}/${st.length}${ic('down')}</button>` : ''}${it.done ? '' : planChip(it.key)}</div>${open ? `<div class="kids" data-kd="${day}">${partRows(it.key, it)}</div>` : ''}`;
}
// What the rows do when they're pressed. Returns true when it was for them.
export function rowClick(e, draw) {
  const q = s => e.target.closest(s); let x;
  if ((x = q('[data-tick]'))) { const it = So.resolve(x.dataset.tick, x.dataset.td); checkItem(x.dataset.tick, x.dataset.td); if (it?.round && it.often && !it.done) toast(it.when == Dt.today() ? 'Done for today.' : 'Done.', ['Undo', () => D.undo()]); return true; }
  if ((x = q('[data-edit]'))) { taskSheet(x.dataset.edit, draw); return true; }
  if ((x = q('[data-kids]'))) { cache.set('plkid', { ...cache.get('plkid', {}), [x.dataset.kids]: x.dataset.on == '1' ? 0 : 1 }); draw(); return true; }
  return false;
}
export const rowPart = e => { const t = e.target, k = t.dataset.part && t.closest('.kids'); if (k) checkPart(t.dataset.part, t.value, k.dataset.kd); return !!k; };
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
    const all = So.everything(), mineT = D.tasks(), get = l => l.map(So.asUp), own = t => !t.sec || t.sec == 'mine' || !So.SEC[t.sec];
    // what's under another to-do stands there; what's in a section stands in that section
    const my = get(mineT.filter(t => !t.done && !t.some && own(t)).sort(ord)).filter(x => !So.cover(x, x.round ? x.when : td)), some = get(mineT.filter(t => !t.done && t.some).sort(ord)), done = get(mineT.filter(t => t.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))).slice(0, 60));
    // a section's things for the next two weeks come first; the rest of a long plan waits behind a button
    const sec = s => [...all.once.filter(x => x.sec == s && !x.some).sort(by), ...all.daily.filter(x => x.sec == s && !x.done), ...all.going.filter(x => x.sec == s)], near = l => l.filter(x => !x.when || x.when <= soon);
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
    if (r.block) toast(`Planned ${D.relShort(r.block.d)} at ${D.clock(r.block.at)}.`, ['Show', () => { location.hash = `#planner/day/${r.block.d}/${r.block.id}`; }]); else if (p.date || (p.tag && p.tag.sec != 'mine')) toast(r.msg, r.act);
  });
  el.addEventListener('click', e => {
    const q = s => e.target.closest(s);
    if (rowClick(e, draw)) return;
    if (q('[data-later]')) { showLater = !showLater; draw(); }
    if (q('[data-areas]')) return areasSheet(draw);
    if (q('[data-done]')) { showDone = !showDone; draw(); }
    if (q('[data-some]')) { showSome = !showSome; draw(); }
  });
  el.addEventListener('change', rowPart);
  // put your own list in the order you want; anything dropped on the middle of a to-do goes under it
  let from = null, at = null; const mark = (r, c) => { if (at?.r == r && at?.c == c) return; at?.r.classList.remove(at.c); at = r ? { r, c } : null; r?.classList.add(c); };
  el.addEventListener('dragstart', e => { const r = e.target.closest?.('.todo[data-k]'); if (!r) return; from = r; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.querySelector('b').textContent.trim()); r.classList.add('lift'); });
  el.addEventListener('dragover', e => {
    const r = from && e.target.closest?.('.todo[data-id]'); if (!r || r == from) return mark(null); const b = r.getBoundingClientRect(), y = (e.clientY - b.top) / b.height, sort = r.closest('[data-mine]') && from.closest('[data-mine]');
    const c = D.canHold(r.dataset.id, from.dataset.k) && (!sort || (y > .27 && y < .73)) ? 'into' : sort ? (y < .5 ? 'above' : 'below') : null; if (!c) return mark(null); e.preventDefault(); mark(r, c);
  });
  el.addEventListener('dragend', () => { mark(null); from?.classList.remove('lift'); from = null; });
  el.addEventListener('drop', e => {
    if (!from || !at) return; e.preventDefault(); const { r, c } = at, id = from.dataset.id; if (c == 'into') return nest(from.dataset.k, r.dataset.id);
    const ids = [...el.querySelectorAll('[data-mine] [data-id]')].map(y => y.dataset.id).filter(y => y != id); ids.splice(ids.indexOf(r.dataset.id) + (c == 'below' ? 1 : 0), 0, id);
    D.change('List reordered', () => ids.forEach((x, i) => { const y = D.taskById(x); if (y) y.ord = i; }));
  });
  const offs = [D.onChange(re), W.onChange(re)];
  function re() { if (!el.isConnected) return offs.forEach(f => f()); draw(); }
  draw(); cache.set('plseen', td);
  Wo.load().then(() => el.isConnected && !el.contains(document.activeElement) && draw()).catch(() => {});   // the Confession's section by name
}
