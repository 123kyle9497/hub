// Study: Weber State course loads (a calendar plan and courses) and personal topics.
// The first page, Studying, is in studying.js: what you're taking and reading, with the aims the planner works from.
// Everything lives in the synced blob as S.st:
//   loads:  [{ id, name, start, end, courses: [{ id, name, desc, prof, meets, color, links: [{ id, title, url }] }],
//              tasks: [{ id, course, date, title, kind, notes, done, doneAt }] }]
//   topics: [{ id, name, books: [{ id, title, author, status, page, pages, notes }], tasks: [{ id, title, kind, notes, done, doneAt }],
//              log: [{ id, date, text }] }]
// kind is task, reading, assignment, quiz or exam (missing means task). Fields added later are optional: est (minutes) on any
// task, date on a topic's task, wk and ses (weekly aim, session length) on a course, book or topic, by and color on a book;
// see CLAUDE.md for the full shape (grades, class days, repeats, journal kinds, reading sessions).
import * as state from './state.js';
import { configured, cache } from './db.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import { $, $$, esc, sheet, toast, safeUrl, ink, COLORS } from './util.js';
import { ic } from './icons.js';
import { planChip, planStrip, lenField, readLen } from './plansheet.js';
import * as U from './studyutil.js';
import studying, { bookPage, bhref, cover, coverOf, bookBar, shelf, aimRow, dueText, exams, allTasks, taskClicks, newBook, setStatus } from './studying.js';

const base = '#study';
const KINDS = [['task', 'Task'], ['reading', 'Reading'], ['assignment', 'Assignment'], ['quiz', 'Quiz'], ['exam', 'Exam']];
const kindOf = k => k.kind || 'task';
const kindName = k => KINDS.find(x => x[0] == kindOf(k))[1];
export const big = k => ['quiz', 'exam'].includes(kindOf(k));
export const stamp = k => kindOf(k) == 'task' ? '' : `<span class="kd kd-${kindOf(k)}">${KINDS.find(x => x[0] == kindOf(k))[1]}</span>`;
const kindSel = (v = 'task') => `<select name="kind" aria-label="Kind">${KINDS.map(([k, n]) => `<option value="${k}"${k == v ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
export const plural = (n, w) => `${n} ${n == 1 ? w : w.endsWith('y') && !w.endsWith('day') ? w.slice(0, -1) + 'ies' : w + 's'}`;
export const uid = () => crypto.randomUUID();
export const save = () => { state.save(); D.emit(); };
export const day = (d, o = { month: 'short', day: 'numeric' }) => Dt.fmt(d, o);
const span = l => `${day(l.start)} – ${day(l.end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
const weeks = l => Math.max(1, Math.round((Dt.parse(l.end) - Dt.parse(l.start)) / 6048e5));
const now = () => new Date().toISOString();

function setup() {
  const S = state.S;
  if (S.st) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  // a fixed id, so two devices setting this up at once end up with one Spring 2027
  S.st = { loads: [{ id: 'spring-2027', name: 'Spring 2027', start: '2027-01-11', end: '2027-04-30', courses: [], tasks: [] }], topics: [] };
  save(); return true;
}
export const st = () => state.S.st;
const loadById = id => st().loads.find(l => l.id == id);
const courseOf = (l, id) => l.courses.find(c => c.id == id);
// the course load to open: the last one looked at, else the one under way, else the next to start
export function pickLoad() {
  const ls = st().loads, td = Dt.today();
  return loadById(cache.get('stload')) || ls.find(l => l.start <= td && td <= l.end)
    || [...ls].filter(l => l.start > td).sort((a, b) => a.start.localeCompare(b.start))[0] || ls.at(-1);
}

export default function study(el, [sub, ...rest]) {
  el.innerHTML = '<div class="sec"></div>';
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = '<p class="mut loading">Loading…</p>'; return; }
  if (sub == 'personal') return rest[0] ? topic(sec, rest[0]) : topics(sec);
  if (sub == 'b') return bookPage(sec, rest[0], rest[1]);
  if (['week', 'w'].includes(sub)) return overview(sec, sub == 'w' && Dt.isDate(rest[0]) ? Dt.mondayOf(rest[0]) : Dt.mondayOf(Dt.today()));
  if (!['weber', 'l'].includes(sub)) return studying(sec);
  const l = sub == 'l' ? loadById(rest[0]) : pickLoad();
  if (!l) return noLoads(sec);
  cache.set('stload', l.id);
  const [view, a] = sub == 'l' ? rest.slice(1) : [];
  if (view == 'day' && Dt.isDate(a)) return dayView(sec, l, a);
  if (view == 'courses') return courses(sec, l);
  if (view == 'c' && courseOf(l, a)) return course(sec, l, courseOf(l, a));
  return planView(sec, l, /^\d{4}-\d{2}$/.test(a || '') ? a : null);
}

// ---------- course loads ----------
export const lbase = l => `${base}/l/${l.id}`;
const loadHead = (l, on) => `${st().loads.length > 1 ? `<div class="chips">${st().loads.map(x => `<a class="chip btn${x.id == l.id ? ' on' : ''}" href="${lbase(x)}">${esc(x.name)}<small>${day(x.start)} – ${day(x.end)}</small></a>`).join('')}</div>` : ''}
<div class="sthd"><div class="grow"><h1>${esc(l.name)}</h1><p class="mut">${span(l)} · ${plural(weeks(l), 'week')} · ${plural(l.courses.length, 'course')}</p></div><div class="acts"><div class="vt"><a class="btn${on == 'plan' ? ' on' : ''}" href="${lbase(l)}">Calendar</a><a class="btn${on == 'courses' ? ' on' : ''}" href="${lbase(l)}/courses">Courses</a></div><button class="sm" data-editload>Edit</button><button class="sm" data-newload>${ic('plus')}Course load</button></div></div>`;

function noLoads(sec) {
  sec.innerHTML = `<h1>Weber State</h1><div class="empty"><b>No course loads yet</b><p>A course load is a semester: its dates, its courses and a plan.</p><button class="p" data-newload>Add a course load</button></div>`;
  sec.addEventListener('click', e => { if (e.target.closest('[data-newload]')) loadSheet(); });
}

export function loadSheet(l) {
  const isNew = !l, td = Dt.today();
  sheet(isNew ? 'New course load' : 'Edit course load', `<label class="fl">Name<input class="t" name="name" value="${esc(l?.name || '')}" placeholder="e.g. Fall 2027" required autocapitalize="words"></label>
<div class="two"><label class="fl">Starts<input class="t" type="date" name="start" value="${esc(l?.start || td)}" required></label><label class="fl">Ends<input class="t" type="date" name="end" value="${esc(l?.end || Dt.addDays(td, 111))}" required></label></div>
${isNew ? '' : `<label class="fl delchk"><input type="checkbox" name="del"> Delete this course load, its courses and tasks</label>`}`, f => {
    if (!isNew && f.del.checked) {
      if (!confirm(`Delete ${l.name}? Its ${l.courses.length} course${l.courses.length == 1 ? '' : 's'} and ${l.tasks.length} task${l.tasks.length == 1 ? '' : 's'} go with it.`)) return false;
      st().loads = st().loads.filter(x => x.id != l.id); save(); location.hash = `${base}/weber`; dispatchEvent(new HashChangeEvent('hashchange')); return;
    }
    const name = f.name.value.trim(), start = f.start.value, end = f.end.value;
    if (!name || !Dt.isDate(start) || !Dt.isDate(end)) { toast('Give it a name and both dates.'); return false; }
    if (end < start) { toast('The end date is before the start.'); return false; }
    if (isNew) { const n = { id: uid(), name, start, end, courses: [], tasks: [] }; st().loads.push(n); save(); location.hash = lbase(n); return; }
    Object.assign(l, { name, start, end }); save(); dispatchEvent(new HashChangeEvent('hashchange'));
  }, isNew ? 'Create' : 'Save');
}

// One handler for what every course-load page shares: new / edit load, task check-offs and edits.
function loadClicks(sec, l, draw) {
  sec.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-newload]')) return loadSheet();
    if (t.closest('[data-editload]')) return loadSheet(l);
    const tg = t.closest('[data-tg]');
    if (tg) { const k = l.tasks.find(x => x.id == tg.dataset.tg); if (k) { toggle(k); save(); draw(); } return; }
    const te = t.closest('[data-te]');
    if (te) { const k = l.tasks.find(x => x.id == te.dataset.te); if (k) taskSheet(l, k, draw); return; }
    const p = t.closest('[data-pill]');
    if (p) { e.preventDefault(); return courseDay(l, courseOf(l, p.dataset.pill), p.dataset.d, draw); }
    const sc = t.closest('[data-score]');
    if (sc) { const k = l.tasks.find(x => x.id == sc.dataset.score); if (k) scoreSheet(k, draw); return; }
    const la = t.closest('[data-lateall]');
    if (la) { const td = Dt.today(), ks = l.tasks.filter(k => !k.done && k.date < td); ks.forEach(k => { k.date = td; }); save(); draw(); toast(`Moved ${plural(ks.length, 'task')} to today.`); }
  });
  const find = id => l.tasks.find(x => x.id == id); find.list = () => l.tasks;
  dnd(sec, find, draw);
}

// Drag a task (or a course's tasks for a day, from its calendar pill) onto another day to move it there.
// Hold Option/Alt while dropping to copy instead.
function dnd(sec, find, draw) {
  const T = 'application/x-hub-study';
  let over = null;
  const clear = () => { over?.classList.remove('drop'); over = null; };
  sec.addEventListener('dragstart', e => {
    const p = e.target.closest?.('[data-ids],[data-dk]'); if (!p) return;
    e.dataTransfer.setData(T, p.dataset.ids || p.dataset.dk); e.dataTransfer.setData('text/plain', p.textContent.trim());
    e.dataTransfer.effectAllowed = 'copyMove'; p.classList.add('dragging');
  });
  sec.addEventListener('dragend', e => { e.target.closest?.('.dragging')?.classList.remove('dragging'); clear(); });
  sec.addEventListener('dragover', e => {
    const c = e.target.closest('[data-day]'); if (!c || !e.dataTransfer.types.includes(T)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move';
    if (over != c) { clear(); over = c; c.classList.add('drop'); }
  });
  sec.addEventListener('dragleave', e => { if (over && !over.contains(e.relatedTarget)) clear(); });
  sec.addEventListener('drop', e => {
    const c = e.target.closest('[data-day]'), ids = e.dataTransfer.getData(T); clear();
    if (!c || !ids) return;
    e.preventDefault();
    const d = c.dataset.day, ks = ids.split(',').map(find).filter(Boolean);
    if (!ks.length || ks.every(k => k.date == d && !e.altKey)) return;
    if (e.altKey) { for (const k of ks) { const r = find.list?.(k); if (r) { const n = { ...k, id: uid(), date: d, done: false, doneAt: null }; delete n.rep; delete n.score; delete n.max; r.push(n); } } }
    else ks.forEach(k => { k.date = d; });
    save(); draw(); toast(`${e.altKey ? 'Copied' : 'Moved'} ${ks.length == 1 ? `“${ks[0].title}”` : plural(ks.length, 'task')} to ${day(d, { weekday: 'short', month: 'short', day: 'numeric' })}.`);
  });
}
export const toggle = k => { k.done = !k.done; k.doneAt = k.done ? now() : null; };
const scoreTag = k => U.graded(k) ? `<span class="kd kd-score">${+k.score}/${+k.max}</span>` : '';
// One task: its tick, what it is, when, and its time on the planner. key is its planner key (st:… or tt:…).
export const taskRow = (k, opt = {}) => {
  const m = [big(k) || kindOf(k) == 'task' ? '' : kindName(k), opt.course && opt.name ? esc(opt.course.name) : '', opt.when || '', k.rep ? 'Repeats' : '', k.est ? D.dur(k.est) : ''].filter(Boolean);
  return `<div class="todo tkr${k.done ? ' done' : ''}${big(k) ? ' exm' : ''}" style="--k:${opt.course ? ink(opt.course.color) : 'var(--c-study)'}"${opt.drag && !k.done ? ` draggable="true" data-dk="${k.id}"` : ''}><button type="button" class="tick" data-tg="${k.id}" aria-pressed="${!!k.done}" aria-label="${k.done ? 'Not done' : 'Done'}: ${esc(k.title)}"></button>
<button type="button" class="todob" ${opt.noEdit ? `data-tg="${k.id}"` : `data-te="${k.id}"`}><b>${esc(k.title)}${big(k) ? stamp(k) : ''}${scoreTag(k)}</b>${m.length ? `<span class="meta">${m.map(x => (x.startsWith('<span') ? x : `<span>${x}</span>`)).join('')}</span>` : ''}${k.notes ? `<small>${esc(k.notes)}</small>` : ''}</button>${k.done || !opt.key ? '' : planChip(opt.key)}</div>`;
};
const skey = (l, k) => `st:${l.id}:${k.id}`;
const lrow = (l, k, opt = {}) => taskRow(k, { key: skey(l, k), course: courseOf(l, k.course), ...opt });

export function taskSheet(l, k, after) {
  const td = Dt.today(), series = l && k.rep ? l.tasks.filter(x => x.rep == k.rep && x.date > k.date && x.id != k.id) : [];
  const quick = l ? `<div class="qdates">${[['Today', td], ['Tomorrow', Dt.addDays(td, 1)], ['+1 day', Dt.addDays(k.date, 1)], ['+1 week', Dt.addDays(k.date, 7)]].map(([n, d]) => `<button type="button" class="sm" data-qd="${d}">${n}</button>`).join('')}</div>` : '';
  const f = sheet('Edit task', `<label class="fl">Task<input class="t" name="title" value="${esc(k.title)}" required></label>
${l ? `<div class="two"><label class="fl">Course<select name="course">${l.courses.map(c => `<option value="${c.id}"${c.id == k.course ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><label class="fl">Day<input class="t" type="date" name="date" value="${esc(k.date)}" required></label></div>${quick}` : `<label class="fl">Day <small>(optional)</small><input class="t" type="date" name="date" value="${esc(k.date || '')}"></label>`}
<div class="two"><label class="fl">Kind${kindSel(kindOf(k))}</label>${lenField(k.est)}</div>
${l ? `<div class="two"><label class="fl">Score <small>(optional)</small><input class="t" name="score" inputmode="decimal" value="${k.score ?? ''}" placeholder="e.g. 18"></label><label class="fl">Out of<input class="t" name="max" inputmode="decimal" value="${k.max ?? ''}" placeholder="e.g. 20"></label></div>` : ''}
<label class="fl">Notes <small>(optional)</small><textarea name="notes" rows="2">${esc(k.notes || '')}</textarea></label>
<label class="fl delchk"><input type="checkbox" name="del"> Delete this task</label>
${series.length ? `<label class="fl delchk"><input type="checkbox" name="delrest"> Delete the ${plural(series.length, 'later repeat')} too</label>` : ''}`, f => {
    const list = l ? l.tasks : null;
    if (f.del.checked) {
      if (l) { const gone = new Set([k.id, ...(f.delrest?.checked ? series.map(x => x.id) : [])]); l.tasks = l.tasks.filter(x => !gone.has(x.id)); }
      else after.remove(k);
      save(); after.draw ? after.draw() : after(); return;
    }
    const title = f.title.value.trim(); if (!title) { toast('Name the task.'); return false; }
    if (list) {
      if (!Dt.isDate(f.date.value)) { toast('Pick a day.'); return false; }
      const num = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : null; };
      const sc = num(f.score.value), mx = num(f.max.value);
      if ((sc == null) != (mx == null) && f.score.value.trim() + f.max.value.trim()) { toast('Give both the score and what it’s out of.'); return false; }
      if (sc != null && mx > 0) { k.score = sc; k.max = mx; if (!k.done) { k.done = true; k.doneAt = now(); } }
      else { delete k.score; delete k.max; }
      k.course = f.course.value; k.date = f.date.value;
    }
    if (!l) Dt.isDate(f.date.value) ? (k.date = f.date.value) : delete k.date;
    const est = readLen(f); est ? (k.est = est) : delete k.est;
    k.title = title; k.notes = f.notes.value.trim(); k.kind = f.kind.value;
    save(); after.draw ? after.draw() : after();
  });
  f.addEventListener('click', e => { const q = e.target.closest('[data-qd]'); if (q) { f.date.value = q.dataset.qd; $$('[data-qd]', f).forEach(b => b.classList.toggle('on', b == q)); } });
}

// Score a finished assignment, quiz or exam without opening the whole task.
export function scoreSheet(k, after) {
  sheet(`Score · ${k.title}`, `<div class="two"><label class="fl">Score<input class="t" name="score" inputmode="decimal" value="${k.score ?? ''}" required></label><label class="fl">Out of<input class="t" name="max" inputmode="decimal" value="${k.max ?? ''}" placeholder="100" required></label></div>`, f => {
    const sc = parseFloat(f.score.value), mx = parseFloat(f.max.value || '100');
    if (!Number.isFinite(sc) || !(mx > 0)) { toast('Enter a score and what it’s out of.'); return false; }
    k.score = sc; k.max = mx; if (!k.done) { k.done = true; k.doneAt = now(); } save(); after();
  });
}

// What one course has on one day: opened from its entry on the calendar.
function courseDay(l, c, d, draw) {
  if (!c) return;
  const f = sheet(`${c.name} · ${day(d, { weekday: 'short', month: 'short', day: 'numeric' })}`, `<div class="cdsheet" style="--c:${ink(c.color)}">${U.classesOn(l, d).includes(c) ? `<p class="stclass">${ic('clock')}Class${U.classTime(c) ? ` ${U.classTime(c)}` : ''}</p>` : ''}<div class="cdl"></div>
<label class="fl">Add a task<input class="t" name="title" placeholder="e.g. Read chapter 3" autocomplete="off"></label>
<p class="acts"><a class="btn sm" href="${lbase(l)}/day/${d}" data-x>Whole day</a><a class="btn sm" href="${lbase(l)}/c/${c.id}" data-x>Course page</a></p></div>`, f => {
    const title = f.title.value.trim();
    if (title) { l.tasks.push({ id: uid(), course: c.id, date: d, title, notes: '', done: false, doneAt: null }); save(); draw(); }
  }, 'Done');
  const list = () => { $('.cdl', f).innerHTML = l.tasks.filter(k => k.course == c.id && k.date == d).map(k => lrow(l, k, { noEdit: true })).join('') || '<p class="mut">Nothing yet.</p>'; };
  list();
  f.addEventListener('click', e => { const tg = e.target.closest('[data-tg]'); if (!tg) return; const k = l.tasks.find(x => x.id == tg.dataset.tg); if (k) { toggle(k); save(); list(); draw(); } });
  f.addEventListener('keydown', e => { if (e.key == 'Enter' && e.target.name == 'title' && e.target.value.trim()) { e.preventDefault(); l.tasks.push({ id: uid(), course: c.id, date: d, title: e.target.value.trim(), notes: '', done: false, doneAt: null }); e.target.value = ''; save(); list(); draw(); } });
}

// ---------- plan: the course load's calendar ----------
function planView(sec, l, m) {
  const td = Dt.today();
  m ||= (td >= l.start && td <= l.end ? td : td < l.start ? l.start : l.end).slice(0, 7);
  const draw = () => {
    const first = m + '-01', start = Dt.mondayOf(first), last = Dt.addDays(Dt.addMonths(m, 1) + '-01', -1);
    const days = []; for (let d = start; d <= last || days.length % 7; d = Dt.addDays(d, 1)) days.push(d);
    const by = new Map(); for (const k of l.tasks) { if (!by.has(k.date)) by.set(k.date, []); by.get(k.date).push(k); }
    const cell = d => {
      const ks = by.get(d) || [], cs = l.courses.filter(c => ks.some(k => k.course == c.id));
      const pills = cs.map(c => { const mine = ks.filter(k => k.course == c.id), done = mine.every(k => k.done), ex = mine.some(k => big(k) && !k.done); return `<button type="button" draggable="true" class="pill stp${done ? ' dn2' : ''}${ex ? ' pex' : ''}" style="--c:${ink(c.color)}" data-pill="${c.id}" data-d="${d}" data-ids="${mine.map(k => k.id).join(',')}" title="${esc(c.name)}: ${mine.map(k => esc(k.title)).join(', ')}">${done ? '✓ ' : ''}${mine.length == 1 || ex ? esc((mine.find(k => big(k) && !k.done) || mine[0]).title) : esc(c.name)}${mine.length > 1 ? ` · ${mine.length}` : ''}</button>`; }).join('');
      const mk = d == l.start ? '<span class="mk">Start</span>' : d == l.end ? '<span class="mk">End</span>' : '';
      const cls = U.classesOn(l, d), noc = (l.off || []).includes(d);
      const dots = cls.length ? `<span class="cls" title="Class: ${cls.map(c => esc(c.name) + (U.classTime(c) ? ' ' + U.classTime(c) : '')).join(', ')}">${cls.map(c => `<i style="--c:${ink(c.color)}"></i>`).join('')}</span>` : noc ? '<span class="cls noc" title="No classes">no class</span>' : '';
      return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}${d < l.start || d > l.end ? ' off' : ''}${mk ? ' edge' : ''}" href="${lbase(l)}/day/${d}" data-day="${d}" draggable="false"><span class="dn">${+d.slice(8)}</span>${dots}${mk}${pills}</a>`;
    };
    const soon = l.tasks.filter(k => !k.done && k.date >= td).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    const late = l.tasks.filter(k => !k.done && k.date < td).sort((a, b) => a.date.localeCompare(b.date));
    sec.innerHTML = `${loadHead(l, 'plan')}<div class="cols"><div class="c1"><section class="sect" style="order:1">
<div class="calhead"><a class="btn icon" href="${lbase(l)}/plan/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h2>${Dt.monthName(m)}</h2><a class="btn icon" href="${lbase(l)}/plan/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${lbase(l)}/plan/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal stcal">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(cell).join('')}</div>
${l.courses.length ? `<p class="legend">${l.courses.map(c => `<a href="${lbase(l)}/c/${c.id}"><i class="cdot" style="--c:${ink(c.color)}"></i>${esc(c.name)}</a>`).join('')}</p>` : ''}
<p class="mut small">${matchMedia('(hover: hover)').matches ? 'Click a day to plan it. Click something due to see that course’s day. Drag it to another day to move it, or hold Option to copy it.' : 'Tap a day to plan it. Tap something due to see that course’s day.'}</p></section></div>
<div class="c2">${late.length ? `<section class="sect" style="order:2"><div class="shead"><h2>Not done yet</h2><button class="shr" data-lateall>Move all to today</button></div><div class="card todos">${late.map(k => lrow(l, k, { name: 1, when: dueText(k), drag: true })).join('')}</div></section>` : ''}
<section class="sect" style="order:3"><div class="shead"><h2>Coming up</h2></div>${soon.length ? `<div class="card todos">${soon.map(k => lrow(l, k, { name: 1, when: dueText(k), drag: true })).join('')}</div>` : `<div class="empty"><b>Nothing coming up</b><p>${l.courses.length ? 'Click a day to add something, or paste a syllabus on a course’s page.' : `Add your courses first, under <a href="${lbase(l)}/courses">Courses</a>.`}</p></div>`}</section></div></div>`;
  };
  loadClicks(sec, l, draw); draw();
}

// ---------- one day of a course load ----------
const repeatSel = () => `<select name="rep" aria-label="Repeat"><option value="">Once</option><option value="week">Every week</option><option value="class">Every class day</option></select>`;
// Add a task, or a series of them through the end of the course load.
function addTasks(l, c, d, title, kind, notes, rep) {
  const dates = rep == 'week' ? U.repeatDates(d, l.end, [U.dow(d)]) : rep == 'class' ? U.repeatDates(d, l.end, c?.days || []) : [d];
  if (!dates.length) { toast(rep == 'class' ? 'Set this course’s class days first (Edit the course).' : 'Pick a day.'); return 0; }
  const r = dates.length > 1 ? uid() : null;
  // "Read chapter 1-12" every week makes one for each chapter
  const names = r ? U.numbered(title) : null, ds = names ? dates.slice(0, names.length) : dates;
  ds.forEach((x, i) => l.tasks.push({ id: uid(), course: c.id, date: x, title: names ? names[i] : title, kind, notes, done: false, doneAt: null, ...(r ? { rep: r } : {}) }));
  if (dates.length > 1) toast(`Added ${plural(ds.length, 'task')}, through ${day(ds.at(-1))}.${names && names.length > ds.length ? ` The term ends before ${names.at(-1)}.` : ''}`);
  return ds.length;
}

function dayView(sec, l, d) {
  const draw = () => {
    const ks = l.tasks.filter(k => k.date == d), mk = d == l.start ? 'First day of the course load' : d == l.end ? 'Last day of the course load' : d < l.start || d > l.end ? 'Outside this course load' : '';
    const last = cache.get('stcourse'), cls = U.classesOn(l, d), off = (l.off || []).includes(d), meets = l.courses.some(c => U.meetsOn(c, d)) && d >= l.start && d <= l.end;
    const ses = So.sessions(d);
    sec.innerHTML = `<a class="back" href="${lbase(l)}/plan/${d.slice(0, 7)}">‹ ${esc(l.name)}</a>
<div class="calhead"><a class="btn icon" href="${lbase(l)}/day/${Dt.addDays(d, -1)}" aria-label="Previous day">‹</a><h1>${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}${mk ? ` · ${mk}` : ''}</small></h1><a class="btn icon" href="${lbase(l)}/day/${Dt.addDays(d, 1)}" aria-label="Next day">›</a></div>
${meets || ses.length ? `<div class="agcls">${cls.map(c => `<a href="${lbase(l)}/c/${c.id}" style="--c:${ink(c.color)}"><b>${esc(c.name)}</b>${U.classTime(c) ? `<small>${U.classTime(c)}</small>` : ''}</a>`).join('')}${ses.map(sesHtml).join('')}${meets && !cls.length ? '<span class="mut">No classes this day.</span>' : ''}${meets ? `<button class="sm" data-noclass>${off ? 'Classes meet after all' : 'No classes this day'}</button>` : ''}</div>` : ''}
${l.courses.filter(c => ks.some(k => k.course == c.id)).map(c => `<section class="sect"><div class="shead"><h2><i class="cdot" style="--c:${ink(c.color)}"></i> ${esc(c.name)}</h2><a class="shr" href="${lbase(l)}/c/${c.id}">Course</a></div><div class="card todos">${ks.filter(k => k.course == c.id).map(k => lrow(l, k)).join('')}</div></section>`).join('') || `<div class="empty"><b>Nothing due</b><p>${l.courses.length ? 'Add what’s due this day below.' : 'Add your courses first, then plan tasks for them here.'}</p>${l.courses.length ? '' : `<a class="btn p" href="${lbase(l)}/courses">Courses</a>`}</div>`}
${l.courses.length ? `<form class="card addt"><h2>Add something due</h2><div class="addrow"><input class="t" name="title" placeholder="e.g. Read chapter 3" autocomplete="off" aria-label="Task"></div><div class="addrow"><select name="course" aria-label="Course">${l.courses.map(c => `<option value="${c.id}"${c.id == last ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>${kindSel()}${repeatSel()}<input class="t" name="notes" placeholder="Notes (optional)" autocomplete="off" aria-label="Notes"><button class="p">Add</button></div></form>` : ''}`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('click', e => {
    if (!e.target.closest('[data-noclass]')) return;
    const off = new Set(l.off || []); off.has(d) ? off.delete(d) : off.add(d); l.off = [...off].sort(); save(); draw();
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    if (!addTasks(l, courseOf(l, f.course.value), d, title, f.kind.value, f.notes.value.trim(), f.rep.value)) return;
    cache.set('stcourse', f.course.value); save(); draw(); $('[name=title]', sec)?.focus();
  });
  draw();
}

// ---------- courses ----------
function courses(sec, l) {
  const td = Dt.today();
  const draw = () => {
    sec.innerHTML = `${loadHead(l, 'courses')}<div class="stgrid">${l.courses.map(c => {
      const ks = l.tasks.filter(k => k.course == c.id), open = ks.filter(k => !k.done).sort((a, b) => a.date.localeCompare(b.date)), next = open.find(k => k.date >= td) || open[0], ex = open.find(k => big(k) && k.date >= td);
      const g = U.courseGrade(c, l.tasks);
      return `<article class="crs" style="--c:${ink(c.color)}"><a class="crh" href="${lbase(l)}/c/${c.id}"><b>${esc(c.name)}</b>${g ? `<em>${g.letter}<small>${Math.round(g.p)}%</small></em>` : ''}<span>${[[U.daysText(c), U.classTime(c)].filter(Boolean).join(', '), c.meets, c.prof].filter(Boolean).map(esc).join(' · ') || 'Add its days, time and professor'}</span></a>
<div class="crb">${c.desc ? `<p class="stdesc">${esc(c.desc)}</p>` : ''}${ks.length ? `<span class="pbar" title="${ks.length - open.length} of ${ks.length} done"><i style="width:${(ks.length - open.length) / ks.length * 100}%"></i></span>` : ''}<p class="crn"><b>${open.length}</b> to do · ${ks.length - open.length} done${(c.links || []).length ? ` · ${plural(c.links.length, 'link')}` : ''}</p>${next ? `<p class="crn">Next: <b>${esc(next.title)}</b> ${D.relShort(next.date)}</p>` : ''}${ex && ex != next ? `<p class="crn">${esc(kindName(ex))}: <b>${esc(ex.title)}</b> ${D.relShort(ex.date)}</p>` : ''}</div></article>`;
    }).join('')}<button class="stadd" data-newcourse>${ic('plus')}Add a course</button></div>`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('click', e => { if (e.target.closest('[data-newcourse]')) courseSheet(l, null, draw); });
  draw();
}

export function courseSheet(l, c, after) {
  const isNew = !c, used = new Set(l.courses.map(x => ink(x.color))), col = c?.color ? ink(c.color) : COLORS.find(x => !used.has(x)) || COLORS[l.courses.length % COLORS.length];
  sheet(isNew ? 'New course' : 'Edit course', `<label class="fl">Course<input class="t" name="name" value="${esc(c?.name || '')}" placeholder="e.g. MATH 1210 Calculus I" required></label>
<div class="two"><label class="fl">Professor <small>(optional)</small><input class="t" name="prof" value="${esc(c?.prof || '')}" placeholder="Dr. Smith" autocapitalize="words"></label><label class="fl">Meets <small>(optional)</small><input class="t" name="meets" value="${esc(c?.meets || '')}" placeholder="MWF 9:30, LH 301"></label></div>
<div class="fl">Class days <small>(optional, puts classes on the calendar)</small><div class="dpick">${Dt.DOW.map((n, i) => `<label><input type="checkbox" name="day" value="${i}"${(c?.days || []).includes(i) ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
<div class="two"><label class="fl">Starts at<input class="t" type="time" name="time" value="${esc(c?.time || '')}"></label><label class="fl">Ends at<input class="t" type="time" name="until" value="${esc(c?.until || '')}"></label></div>
<label class="fl">Description <small>(optional)</small><textarea name="desc" rows="3" placeholder="What it covers, office hours, grading">${esc(c?.desc || '')}</textarea></label>
<div class="fl">Grade weights <small>(optional, % from the syllabus; leave blank to count points)</small><div class="wpick">${U.GCATS.map(([k, n]) => `<label><span>${n}</span><input class="t" name="w_${k}" inputmode="decimal" value="${c?.weights?.[k] ?? ''}" placeholder="–"></label>`).join('')}</div></div>
<div class="fl">Color<div class="swatches">${COLORS.map(x => `<label style="--c:${x}"><input type="radio" name="color" value="${x}"${x == col ? ' checked' : ''}><span></span></label>`).join('')}</div></div>
${isNew ? '' : `<label class="fl delchk"><input type="checkbox" name="del"> Delete this course and its tasks</label>`}`, f => {
    if (!isNew && f.del.checked) {
      if (!confirm(`Delete ${c.name} and its ${l.tasks.filter(k => k.course == c.id).length} tasks?`)) return false;
      l.courses = l.courses.filter(x => x.id != c.id); l.tasks = l.tasks.filter(k => k.course != c.id); save(); location.hash = `${lbase(l)}/courses`; return;
    }
    const name = f.name.value.trim(); if (!name) { toast('Name the course.'); return false; }
    const v = { name, prof: f.prof.value.trim(), meets: f.meets.value.trim(), desc: f.desc.value.trim(), color: f.color.value || col };
    const days = $$('[name=day]:checked', f).map(x => +x.value), w = {};
    for (const [k] of U.GCATS) { const x = parseFloat(f['w_' + k].value); if (x > 0) w[k] = x; }
    if (days.length || c?.days) v.days = days;
    if (f.time.value || c?.time) v.time = f.time.value;
    if (f.until.value || c?.until) v.until = f.until.value;
    if (Object.keys(w).length || c?.weights) v.weights = w;
    if (isNew) l.courses.push({ id: uid(), ...v, links: [] }); else Object.assign(c, v);
    save(); after();
  }, isNew ? 'Add' : 'Save');
}

function gradeCard(l, c, ks) {
  const g = U.courseGrade(c, l.tasks), td = Dt.today();
  const need = ks.filter(k => ['assignment', 'quiz', 'exam'].includes(kindOf(k)) && !U.graded(k) && (k.done || k.date < td)).sort((a, b) => a.date.localeCompare(b.date));
  const scored = ks.filter(U.graded).sort((a, b) => b.date.localeCompare(a.date));
  const nd = U.needFor(c, l.tasks);
  return `<section class="sect" style="order:2"><div class="shead"><h2>Grade</h2>${g ? `<small>${plural(g.n, 'score')}, ${g.weighted ? 'weighted' : 'by points'}</small>` : ''}</div><div class="card grade" style="--c:${ink(c.color)}">${g ? `<div class="gbig"><b>${g.letter}</b><span>${U.pct(g.p)}</span></div>
<div class="gcats">${g.cats.map(x => `<div class="gcat"><span>${x.name}${x.w ? `<small>${x.w}% of the grade</small>` : ''}</span><b>${U.pct(x.p)}</b><span class="pbar"><i style="width:${Math.min(100, x.p)}%"></i></span></div>`).join('')}</div>${nd ? `<p class="gneedp">On your ${nd.what.join(' and ') || 'remaining work'}: ${nd.rows.map(x => `<span><b>${x.need}%</b> for ${/^[A]/.test(x.l) ? 'an' : 'a'} ${x.l}</span>`).join(' ')}</p>` : ''}
${g.unweighted.length ? `<p class="small mut">${g.unweighted.map(x => x.name).join(', ')} ${g.unweighted.length == 1 ? 'has' : 'have'} no weight, so ${g.unweighted.length == 1 ? 'it doesn’t' : 'they don’t'} count. Set weights under Edit.</p>` : ''}`
    : `<p class="mut">No scores yet. Score a quiz, exam or assignment and your grade shows up here.</p>`}
${need.length ? `<h3 class="sub3">Needs a score</h3>${need.map(k => `<button type="button" class="row gneed" data-score="${k.id}"><span>${esc(k.title)}${stamp(k)}</span><small>${day(k.date)}</small><span class="btn sm">Score</span></button>`).join('')}` : ''}
${scored.length ? `<details class="gall"><summary>All scores · ${scored.length}</summary>${scored.map(k => `<button type="button" class="row gneed" data-score="${k.id}"><span>${esc(k.title)}${stamp(k)}</span><small>${day(k.date)}</small><b>${+k.score}/${+k.max}</b></button>`).join('')}</details>` : ''}</div></section>`;
}

// Paste dated lines from a syllabus and turn them into tasks.
function syllabusSheet(l, c, after) {
  const f = sheet(`Paste a syllabus · ${c.name}`, `<p class="small mut" style="margin-top:0">One item per line, starting with its date. For example:<br><code>Jan 15 Read chapter 1</code><br><code>1/22 Quiz 1</code><br><code>Mon Feb 3 Midterm exam</code></p>
<label class="fl">Schedule<textarea name="text" rows="8" placeholder="Paste the dated lines here"></textarea></label><div class="sylprev"></div>`, f => {
    const rows = U.parseSyllabus(f.text.value, l).filter(x => !x.skip);
    if (!rows.length) { toast('No dated lines found.'); return false; }
    for (const x of rows) l.tasks.push({ id: uid(), course: c.id, date: x.date, title: x.title, kind: x.kind, notes: '', done: false, doneAt: null });
    save(); after(); toast(`Added ${plural(rows.length, 'task')} to ${c.name}.`);
  }, 'Add tasks');
  const prev = () => {
    const rows = U.parseSyllabus(f.text.value, l), ok = rows.filter(x => !x.skip), bad = rows.filter(x => x.skip);
    $('.sylprev', f).innerHTML = rows.length ? `<p class="kick">${plural(ok.length, 'task')} to add${bad.length ? ` · ${bad.length} skipped (no date)` : ''}</p><div class="tl">${ok.map(x => `<div class="row"><small>${day(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}</small><span>${esc(x.title)}${stamp(x)}</span></div>`).join('')}${bad.map(x => `<div class="row skip"><small>—</small><span>${esc(x.line.trim())}</span></div>`).join('')}</div>` : '';
  };
  f.text.addEventListener('input', prev);
}

function course(sec, l, c) {
  const td = Dt.today();
  c.links ||= [];
  const draw = () => {
    const ks = l.tasks.filter(k => k.course == c.id), open = ks.filter(k => !k.done).sort((a, b) => a.date.localeCompare(b.date));
    const done = ks.filter(k => k.done).sort((a, b) => String(b.doneAt || b.date).localeCompare(String(a.doneAt || a.date)));
    const sun = Dt.addDays(Dt.mondayOf(td), 6), sched = [U.daysText(c), U.classTime(c)].filter(Boolean).join(', '), key = `co:${l.id}:${c.id}`, it = So.resolve(key);
    const groups = [['Overdue', k => k.date < td], ['This week', k => k.date >= td && k.date <= sun], ['Next week', k => k.date > sun && k.date <= Dt.addDays(sun, 7)], ['Later', k => k.date > Dt.addDays(sun, 7)]].map(([n, f]) => [n, open.filter(f)]).filter(x => x[1].length);
    const g = U.courseGrade(c, l.tasks), nx = U.nextClass(l, c, td, D.hm(new Date().getHours() * 60 + new Date().getMinutes())), next = open.find(k => k.date >= td), ex = open.find(k => big(k) && k.date >= td);
    sec.innerHTML = `<a class="back" href="${base}">‹ Studying</a>
<header class="crshead" style="--c:${ink(c.color)}"><div class="grow"><small>${esc(l.name)}</small><h1>${esc(c.name)}</h1><p>${[sched, c.meets, c.prof].filter(Boolean).map(esc).join(' · ') || 'Add its days, time and professor under Edit.'}</p></div><div class="acts"><button data-aim="${key}">${ic('clock')}Times and aim</button><button data-editcourse>Edit</button></div></header>
<div class="tiles"><div class="tile"><b>${g ? g.letter : '–'}</b><span>${g ? `Grade so far, ${U.pct(g.p)}` : 'No scores yet'}</span></div><div class="tile"><b class="sm">${nx ? D.rel(nx) : '–'}</b><span>Next class${nx && c.time ? `, ${U.classTime({ time: c.time })}` : ''}</span></div><div class="tile"><b class="sm">${next ? D.rel(next.date) : '–'}</b><span>${next ? `Due: ${esc((ex && ex.date == next.date ? ex : next).title)}` : 'Nothing due'}</span></div><div class="tile"><b class="sm">${D.dur(So.weekMins(it, td))}</b><span>Study time this week${it.wk ? `, of ${D.dur(it.wk)}` : ''}</span></div></div>
<div class="cols"><div class="c1"><section class="sect" style="order:1"><div class="shead"><h2>What’s due</h2><small>${open.length ? `${open.length} open` : ''}</small><button class="shr" data-syl>Paste a syllabus</button></div>
<form class="card addt" data-addtask><div class="addrow"><input class="t" name="title" placeholder="Add something due" autocomplete="off" aria-label="Task"></div><div class="addrow">${kindSel()}<input class="t" type="date" name="date" value="${td >= l.start && td <= l.end ? td : l.start}" aria-label="Day">${repeatSel()}<button class="p">Add</button></div><p class="hint" hidden>“Read chapter 1-12” makes one for each chapter.</p></form>
${groups.map(([n, x]) => `<h3 class="sub3${n == 'Overdue' ? ' late' : ''}">${n}</h3><div class="card todos">${x.map(k => lrow(l, k, { when: `<span>${day(k.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>` })).join('')}</div>`).join('') || '<div class="empty"><b>Nothing due</b><p>Paste the dated lines from your syllabus and the whole term lands on the planner at once.</p></div>'}
${done.length ? `<details class="stdone"><summary>Completed <small>${done.length}</small></summary><div class="card todos">${done.map(k => lrow(l, k, { when: `<span>${k.doneAt ? `Done ${day(Dt.iso(new Date(k.doneAt)))}` : day(k.date)}</span>` })).join('')}</div></details>` : ''}</section></div>
<div class="c2">${gradeCard(l, c, ks)}<section class="sect" style="order:3"><div class="shead"><h2>Links</h2></div><div class="card">${c.links.map(x => `<div class="row stlink"><a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${ic('link')}<span>${esc(x.title || x.url)}<small>${esc(x.url.replace(/^https?:\/\//, ''))}</small></span></a><button class="icb" data-rmlink="${x.id}" aria-label="Remove link">${ic('x')}</button></div>`).join('') || '<p class="mut">Syllabus, Canvas, textbook, anything you open a lot.</p>'}
<form class="addlink" data-addlink><input class="t" name="title" placeholder="Name, e.g. Syllabus" autocomplete="off" aria-label="Link name"><input class="t" name="url" placeholder="Link" inputmode="url" autocapitalize="off" autocomplete="off" aria-label="Link address"><button>Add link</button></form></div></section>
${c.desc ? `<section class="sect" style="order:4"><div class="shead"><h2>About it</h2></div><div class="card"><p class="bkn">${esc(c.desc)}</p></div></section>` : ''}</div></div>`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('click', e => {
    if (e.target.closest('[data-editcourse]')) return courseSheet(l, c, draw);
    if (e.target.closest('[data-syl]')) return syllabusSheet(l, c, draw);
    const rm = e.target.closest('[data-rmlink]');
    if (rm) { c.links = c.links.filter(x => x.id != rm.dataset.rmlink); save(); draw(); }
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    if ('addlink' in f.dataset) {
      const url = safeUrl(f.url.value); if (!url) { toast('That link doesn’t look right.'); return; }
      c.links.push({ id: uid(), title: f.title.value.trim(), url }); save(); draw(); return;
    }
    const title = f.title.value.trim(); if (!title) { f.title.focus(); return; }
    if (!Dt.isDate(f.date.value)) { toast('Pick a day.'); return; }
    if (!addTasks(l, c, f.date.value, title, f.kind.value, '', f.rep.value)) return;
    save(); draw();
    $('[data-addtask] [name=title]', sec)?.focus();
  });
  sec.addEventListener('change', e => { if (e.target.name == 'rep') e.target.closest('form').querySelector('.hint').hidden = !e.target.value; });
  addEventListener('hubstudy', function f() { if (!sec.isConnected) return removeEventListener('hubstudy', f); draw(); });
  draw();
}

// ---------- personal topics ----------
export const tbase = `${base}/personal`;
export const STATUS = [['reading', 'Reading'], ['next', 'Up next'], ['done', 'Finished']];
export const allLog = () => st().topics.flatMap(t => (t.log || []).map(x => ({ x, t })));
const bookOf = (t, id) => id && t.books.find(b => b.id == id);
export const stars = n => n ? `<span class="stars" title="${n} of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>` : '';
const jkPh = { note: 'What did you learn today? A rule, a word, an idea worth keeping. Add #tags to group entries.', quote: 'A line worth keeping, word for word.', question: 'Something you want to find out.', word: 'The word on the first line, its meaning below.' };

// Twelve weeks of journal days, one square each, darker on days with more entries.
function heat(dates, td) {
  const n = new Map(); for (const d of dates) n.set(d, (n.get(d) || 0) + 1);
  const start = Dt.addDays(Dt.mondayOf(td), -77), cells = [];
  for (let d = start; d <= td; d = Dt.addDays(d, 1)) cells.push(`<i class="h${Math.min(3, n.get(d) || 0)}" title="${day(d)}${n.get(d) ? `: ${plural(n.get(d), 'entry')}` : ''}"></i>`);
  return `<div class="heat" aria-hidden="true">${cells.join('')}</div>`;
}
function journalStats(entries, td) {
  const s = U.streak(entries.map(x => x.date), td), m = entries.filter(x => x.date > Dt.addDays(td, -30)).length;
  return `<div class="jstats">${heat(entries.map(x => x.date), td)}<p>${s ? `<b>${s}-day streak</b>${entries.some(x => x.date == td) ? '' : ' <small>Write today to keep it.</small>'}<br>` : ''}<small>${plural(m, 'entry')} in the last 30 days</small></p></div>`;
}

// One journal entry, shown by its kind.
export function entryHtml(x, t, opt = {}) {
  const b = bookOf(t, x.book), k = x.kind || 'note';
  const src = b ? `<cite>${esc(b.title)}${x.page ? `, p. ${esc(x.page)}` : ''}</cite>` : x.page ? `<cite>p. ${esc(x.page)}</cite>` : '';
  const tx = esc(x.text).replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (m, a, g) => `${a}<button type="button" class="jtag" data-jtag="${esc(g.toLowerCase())}">#${g}</button>`);
  let body;
  if (k == 'quote') body = `<blockquote>${tx}</blockquote>${src}`;
  else if (k == 'word') { const [w, ...r] = tx.split('\n'); body = `<p><b class="jword">${w}</b>${r.length ? `<br>${r.join('\n')}` : ''}</p>${src}`; }
  else if (k == 'question') body = `<p>${tx}</p>${x.answer ? `<p class="jans"><span>Answer</span> ${esc(x.answer)}</p>` : opt.noEdit ? '' : `<button type="button" class="sm" data-jans="${x.id}">Answer it</button>`}${src}`;
  else body = `<p>${tx}</p>${src}`;
  return `<li class="jk-${k}${k == 'question' && !x.answer ? ' open' : ''}"><time>${day(x.date, { month: 'short', day: 'numeric', year: 'numeric' })}${k != 'note' ? `<span class="jkind">${k == 'question' && x.answer ? 'Answered' : U.JKINDS.find(y => y[0] == k)[1]}</span>` : ''}${opt.topic ? `<a href="${tbase}/${t.id}">${esc(t.name)}</a>` : ''}</time><div class="jbody">${body}</div>${opt.noEdit ? '' : `<button class="sm ghostb" data-je="${x.id}" aria-label="Edit entry">⋯</button>`}</li>`;
}

export function entrySheet(t, x, after) {
  const k = x.kind || 'note';
  sheet('Journal entry', `<div class="fl">Kind<div class="jkinds">${U.JKINDS.map(([v, n]) => `<label><input type="radio" name="kind" value="${v}"${v == k ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
<label class="fl">Entry<textarea name="text" rows="5" required>${esc(x.text)}</textarea></label>
<label class="fl">Answer <small>(for a question)</small><textarea name="answer" rows="2">${esc(x.answer || '')}</textarea></label>
<div class="two">${t.books.length ? `<label class="fl">Book<select name="book"><option value="">None</option>${t.books.map(b => `<option value="${b.id}"${b.id == x.book ? ' selected' : ''}>${esc(b.title)}</option>`).join('')}</select></label>` : ''}<label class="fl">Page<input class="t" name="page" value="${esc(x.page || '')}" inputmode="numeric"></label></div>
<label class="fl">Day<input class="t" type="date" name="date" value="${esc(x.date)}"></label>
<label class="fl delchk"><input type="checkbox" name="del"> Delete this entry</label>`, f => {
    if (f.del.checked) { t.log = t.log.filter(y => y.id != x.id); save(); after(); return; }
    const text = f.text.value.trim(); if (!text) { toast('Write something first.'); return false; }
    Object.assign(x, { text, kind: f.kind.value, date: Dt.isDate(f.date.value) ? f.date.value : x.date });
    for (const [n, v] of [['answer', f.answer.value.trim()], ['book', f.book?.value || ''], ['page', f.page.value.trim()]]) v ? (x[n] = v) : delete x[n];
    t.log.sort((a, b) => a.date.localeCompare(b.date)); save(); after();
  });
}

// "From your journal": an older entry brought back to look at again.
export function reviewCard(pairs, td, skip) {
  const pick = U.reviewPick(pairs.map(p => p.x), td, skip);
  if (!pick) return '';
  const p = pairs.find(y => y.x == pick);
  return `<section class="sect"><div class="shead"><h2>Worth remembering</h2></div><div class="review"><ol class="jl">${entryHtml(p.x, p.t, { noEdit: true, topic: pairs.some(y => y.t != p.t) })}</ol><div class="acts"><button class="sm p" data-rvok="${p.x.id}">Remembered</button><button class="sm" data-rvskip="${p.x.id}">Show another</button></div></div></section>`;
}
export function reviewClicks(sec, pairs, skip, draw) {
  sec.addEventListener('click', e => {
    const ok = e.target.closest('[data-rvok]'), sk = e.target.closest('[data-rvskip]');
    if (ok) { const p = pairs().find(y => y.x.id == ok.dataset.rvok); if (p) { p.x.rv = Dt.today(); save(); draw(); } }
    if (sk) { skip.push(sk.dataset.rvskip); draw(); }
  });
}

// Log a reading session: the pages read move the bookmark, and a note goes in the journal.
export function readSheet(t, b, after) {
  const td = Dt.today(), from = b.page || 0, g = So.bookGoal(t, b), goal = g && !g.late ? g.to(td) : 0;
  const quick = [...new Map([goal > from ? [goal, `p. ${goal}, today’s goal`] : null, ...[5, 10, 20, 30].map(n => [from + n, `+${n}`])].filter(x => x && !(b.pages && x[0] > b.pages))), ...(b.pages && b.pages > from ? [[b.pages, 'The end']] : [])];
  const f = sheet(b.title, `<div class="two"><label class="fl">From page<input class="t" name="from" inputmode="numeric" value="${from}"></label><label class="fl">To page<input class="t" name="to" inputmode="numeric" required placeholder="${b.pages ? `of ${b.pages}` : ''}"></label></div>
<div class="optrow rdq">${quick.map(([p, n]) => `<button type="button" class="opt" data-to="${p}">${n}</button>`).join('')}</div>
<label class="fl">Day<input class="t" type="date" name="date" value="${td}"></label>
<label class="fl">A note for the journal <small>(optional)</small><textarea name="note" rows="3" placeholder="What stood out?"></textarea></label>`, f => {
    const a = parseInt(f.from.value) || 0, z = parseInt(f.to.value), d = Dt.isDate(f.date.value) ? f.date.value : td;
    if (!(z > a)) { toast('The end page should be after the start page.'); return false; }
    (b.sessions ||= []).push({ id: uid(), date: d, from: a, to: z });
    b.page = Math.max(b.page || 0, z); b.started ||= b.sessions.map(x => x.date).sort()[0];
    if (b.status != 'reading' && b.status != 'done') b.status = 'reading';
    if (b.pages && b.page >= b.pages) { b.status = 'done'; b.finished ||= d; toast(`Finished ${b.title}.`); }
    const note = f.note.value.trim();
    if (note) { (t.log ||= []).push({ id: uid(), date: d, text: note, kind: 'note', book: b.id, page: String(z) }); t.log.sort((x, y) => x.date.localeCompare(y.date)); }
    save(); after();
  }, 'Log');
  const mark = () => f.querySelectorAll('[data-to]').forEach(x => x.classList.toggle('on', x.dataset.to == f.to.value));
  f.addEventListener('click', e => { const x = e.target.closest('[data-to]'); if (x) { f.to.value = x.dataset.to; mark(); } }); f.addEventListener('input', mark);
}

// Log pages for a book from outside Study (the planner, after a reading block)
export function logReading(topicId, bookId, after = () => {}) {
  const t = state.S.st?.topics.find(x => x.id == topicId), b = t?.books.find(x => x.id == bookId);
  if (b) readSheet(t, b, after);
}

export function newTopic() {
  sheet('New topic', '<label class="fl">Topic<input class="t" name="name" placeholder="e.g. Greek, Church history" required autocapitalize="words"></label>', f => {
    const name = f.name.value.trim(); if (!name) return false;
    const t = { id: uid(), name, books: [], tasks: [], log: [] }; st().topics.push(t); save(); location.hash = `${tbase}/${t.id}`;
  }, 'Create');
}

function topics(sec) {
  const skip = [], td = Dt.today();
  const draw = () => {
    const ts = st().topics, all = allLog();
    const books = ts.flatMap(t => t.books.map(b => ({ b, t })));
    const done = books.filter(x => x.b.status == 'done').sort((a, b) => String(b.b.finished || '').localeCompare(String(a.b.finished || '')));
    const sess = books.flatMap(x => (x.b.sessions || []).map(s => ({ s, ...x }))).sort((a, b) => b.s.date.localeCompare(a.s.date));
    const wk = sess.filter(x => x.s.date >= Dt.mondayOf(td)).reduce((n, x) => n + x.s.to - x.s.from, 0);
    sec.innerHTML = `<div class="hrow"><h1>Personal</h1><button data-newtopic>${ic('plus')}Topic</button></div>
<div class="cols"><div class="c1"><section class="sect" style="order:1"><div class="stgrid">${ts.map(t => {
      const open = t.tasks.filter(k => !k.done).length, reading = t.books.filter(b => b.status == 'reading'), last = (t.log || []).at(-1);
      return `<a class="card tcard" href="${tbase}/${t.id}"><b>${esc(t.name)}</b><small>${[plural(t.books.length, 'book'), open ? `${open} to do` : '', plural((t.log || []).length, 'entry')].filter(Boolean).join(' · ')}</small>${reading.map(b => `<span class="tbook" style="--k:${coverOf(b)}">${cover(b, 'xs')}<span><b>${esc(b.title)}</b>${bookBar(b)}</span></span>`).join('')}${last ? `<p class="ownl">${esc(last.text)}</p>` : ''}</a>`;
    }).join('')}${ts.length ? '' : `<button class="stadd" data-newtopic>${ic('plus')}New topic</button>`}</div></section>
${done.length ? `<section class="sect" style="order:3"><div class="shead"><h2>Finished</h2><small>${plural(done.length, 'book')}</small></div>${shelf(done)}<div class="card fin">${done.map(({ b, t }) => `<a class="row" href="${bhref(t, b)}"><span><b>${esc(b.title)}</b><small>${esc([b.author, t.name].filter(Boolean).join(' · '))}</small></span><span class="finr">${stars(b.rating)}<small>${b.finished ? day(b.finished, { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</small></span></a>`).join('')}</div></section>` : ''}</div>
<div class="c2"><div style="order:2">${all.length ? `<section class="sect"><div class="shead"><h2>Learning journal</h2></div>${journalStats(all.map(p => p.x), td)}</section>${reviewCard(all, td, skip)}` : ''}
${sess.length ? `<section class="sect"><div class="shead"><h2>Reading log</h2>${wk ? `<small>${plural(wk, 'page')} this week</small>` : ''}</div><div class="card rdlog">${sess.slice(0, 8).map(({ s, b, t }) => `<a class="row" href="${bhref(t, b)}"><span><b>${esc(b.title)}</b><small>${day(s.date)}</small></span><small>pp. ${s.from}–${s.to}</small></a>`).join('')}</div></section>` : ''}</div></div></div>`;
  };
  reviewClicks(sec, allLog, skip, draw);
  sec.addEventListener('click', e => { if (e.target.closest('[data-newtopic]')) newTopic(); });
  draw();
}

function topic(sec, id) {
  const t = st().topics.find(x => x.id == id);
  if (!t) { sec.innerHTML = `<a class="back" href="${tbase}">‹ Personal</a><h1>Topic not found</h1><p class="mut">It may have been deleted.</p>`; return; }
  const flt = { q: '', kind: '', book: '', tag: '' }, skip = [], td = Dt.today();
  let jk = 'note';
  const pairs = () => (t.log || []).map(x => ({ x, t }));
  const drawLog = () => {
    const w = $('.jlwrap', sec); if (!w) return;
    const q = flt.q.toLowerCase();
    const log = [...t.log].reverse().filter(x => (!flt.kind || (x.kind || 'note') == flt.kind || (flt.kind == 'open' && x.kind == 'question' && !x.answer)) && (!flt.book || x.book == flt.book) && (!flt.tag || U.tagsOf(x.text).includes(flt.tag))
      && (!q || `${x.text} ${x.answer || ''} ${bookOf(t, x.book)?.title || ''}`.toLowerCase().includes(q)));
    const any = flt.q || flt.kind || flt.book || flt.tag;
    w.innerHTML = `${flt.tag ? `<p class="jfil">Tagged <b>#${esc(flt.tag)}</b> <button class="sm" data-jtag="">Clear</button></p>` : ''}
${log.length ? `<ol class="jl">${log.map(x => entryHtml(x, t)).join('')}</ol>` : `<p class="mut">${any ? 'No entries match.' : 'Entries you write show up here, newest first.'}</p>`}`;
    $$('[data-jf]', sec).forEach(b => b.classList.toggle('on', b.dataset.jf == flt.kind));
  };
  const draw = () => {
    t.log ||= [];
    const open = t.tasks.filter(k => !k.done), done = t.tasks.filter(k => k.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
    const books = [...t.books].sort((a, b) => STATUS.findIndex(s => s[0] == a.status) - STATUS.findIndex(s => s[0] == b.status));
    const n = k => t.log.filter(x => (x.kind || 'note') == k).length, openQ = t.log.filter(x => x.kind == 'question' && !x.answer).length;
    const tags = [...t.log.flatMap(x => U.tagsOf(x.text)).reduce((m, g) => m.set(g, (m.get(g) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 12);
    const reading = t.books.filter(b => b.status != 'done');
    sec.innerHTML = `<a class="back" href="${tbase}">‹ Personal</a>
<div class="hrow"><h1>${esc(t.name)}</h1><button data-edittopic>Edit</button></div>
<div class="card tpaim">${aimRow(`tp:${t.id}`)}</div>
<div class="cols"><div class="c1"><section class="sect journal" style="order:3"><div class="shead"><h2>Learning journal</h2><small>${t.log.length ? plural(t.log.length, 'entry') : ''}</small></div>
<form class="card jadd" data-addlog><div class="jkinds">${U.JKINDS.map(([v, nm]) => `<label><input type="radio" name="kind" value="${v}"${v == jk ? ' checked' : ''}><span>${nm}</span></label>`).join('')}</div>
<textarea name="text" rows="3" placeholder="${jkPh[jk]}" aria-label="Journal entry"></textarea>
<div class="addrow">${reading.length ? `<select name="book" aria-label="Book"><option value="">No book</option>${reading.map(b => `<option value="${b.id}"${b.status == 'reading' && reading.filter(y => y.status == 'reading').length == 1 ? ' selected' : ''}>${esc(b.title)}</option>`).join('')}</select><input class="t pg" name="page" placeholder="Page" inputmode="numeric" aria-label="Page">` : ''}<input class="t" type="date" name="date" value="${td}" aria-label="Day"><button class="p">Save</button></div></form>
${t.log.length ? `<div class="jtools"><input class="t" type="search" name="jq" placeholder="Search the journal" value="${esc(flt.q)}" aria-label="Search the journal" autocomplete="off">
<div class="seg jseg"><button type="button" data-jf="">All</button>${U.JKINDS.filter(([k]) => n(k)).map(([k, nm]) => `<button type="button" data-jf="${k}">${nm}s <small>${n(k)}</small></button>`).join('')}${openQ ? `<button type="button" data-jf="open">Open questions <small>${openQ}</small></button>` : ''}</div>
${t.log.some(x => x.book) ? `<select name="jb" aria-label="Book"><option value="">Any book</option>${t.books.filter(b => t.log.some(x => x.book == b.id)).map(b => `<option value="${b.id}"${b.id == flt.book ? ' selected' : ''}>${esc(b.title)}</option>`).join('')}</select>` : ''}
${tags.length ? `<div class="jtags">${tags.map(([g, c]) => `<button type="button" class="jtag${g == flt.tag ? ' on' : ''}" data-jtag="${esc(g)}">#${esc(g)} <small>${c}</small></button>`).join('')}</div>` : ''}</div>` : ''}
<div class="jlwrap"></div></section></div>
<div class="c2"><section class="sect" style="order:1"><div class="shead"><h2>Books</h2><button class="shr" data-newbook>${ic('plus')}Book</button></div>${books.length ? `<div class="card bkl">${books.map(b => `<div class="bkrow" style="--k:${coverOf(b)}"><a href="${bhref(t, b)}">${cover(b, 'xs')}<span class="grow"><b>${esc(b.title)}</b><small>${esc([b.author, b.status == 'reading' ? '' : STATUS.find(x => x[0] == b.status)[1]].filter(Boolean).join(' · '))}</small>${b.status == 'done' ? stars(b.rating) : b.pages ? `${bookBar(b)}<small class="bkp">p. ${b.page || 0} of ${b.pages}</small>` : ''}</span></a>${b.status == 'reading' ? `<button class="sm" data-read="${b.id}">Log pages</button>` : b.status == 'next' ? `<button class="sm" data-stread="${b.id}">Start</button>` : ''}</div>`).join('')}</div>` : '<div class="empty"><b>No books yet</b><p>Add what you’re reading for this topic.</p></div>'}</section>
<section class="sect" style="order:2"><div class="shead"><h2>To do</h2></div><form class="card addt" data-addtask><div class="addrow"><input class="t" name="title" placeholder="Add something to do" autocomplete="off" aria-label="Task"></div><div class="addrow">${kindSel()}<input class="t" type="date" name="date" aria-label="Day (optional)"><button class="p">Add</button></div></form>
${open.length ? `<div class="card todos">${open.map(k => taskRow(k, { key: `tt:${t.id}:${k.id}`, when: dueText(k).replace('Due', 'For').replace('Was due', 'Was for') })).join('')}</div>` : ''}
${done.length ? `<details class="stdone"><summary>Completed <small>${done.length}</small></summary><div class="card todos">${done.map(k => taskRow(k, { when: k.doneAt ? `Done ${day(Dt.iso(new Date(k.doneAt)))}` : '' })).join('')}</div></details>` : ''}</section>
<div style="order:4">${t.log.length ? `<section class="sect">${journalStats(t.log, td)}</section>` : ''}${reviewCard(pairs(), td, skip)}</div></div></div>`;
    drawLog();
  };
  const after = { draw, remove: k => { t.tasks = t.tasks.filter(x => x.id != k.id); } };
  addEventListener('hubstudy', function f() { if (!sec.isConnected) return removeEventListener('hubstudy', f); draw(); });
  reviewClicks(sec, pairs, skip, draw);
  sec.addEventListener('click', e => {
    const x = e.target;
    const tg = x.closest('[data-tg]');
    if (tg) { const k = t.tasks.find(y => y.id == tg.dataset.tg); if (k) { toggle(k); save(); draw(); } return; }
    const te = x.closest('[data-te]');
    if (te) { const k = t.tasks.find(y => y.id == te.dataset.te); if (k) taskSheet(null, k, after); return; }
    const je = x.closest('[data-je]');
    if (je) { const y = t.log.find(z => z.id == je.dataset.je); if (y) entrySheet(t, y, draw); return; }
    const ja = x.closest('[data-jans]');
    if (ja) { const y = t.log.find(z => z.id == ja.dataset.jans); if (y) sheet('Answer', `<p class="small mut" style="margin-top:0">${esc(y.text)}</p><label class="fl">What you found<textarea name="a" rows="4" required></textarea></label>`, f => { const a = f.a.value.trim(); if (!a) return false; y.answer = a; save(); draw(); }); return; }
    const jt = x.closest('[data-jtag]');
    if (jt) { flt.tag = flt.tag == jt.dataset.jtag ? '' : jt.dataset.jtag; draw(); return; }
    const jf = x.closest('[data-jf]');
    if (jf) { flt.kind = jf.dataset.jf; drawLog(); return; }
    const rd = x.closest('[data-read]');
    if (rd) { const b = t.books.find(y => y.id == rd.dataset.read); if (b) readSheet(t, b, draw); return; }
    const sr = x.closest('[data-stread]');
    if (sr) { setStatus(t.books.find(y => y.id == sr.dataset.stread), 'reading'); save(); draw(); return; }
    if (x.closest('[data-newbook]')) return newBook(draw, t);
    if (x.closest('[data-edittopic]')) sheet('Edit topic', `<label class="fl">Topic<input class="t" name="name" value="${esc(t.name)}" required></label><label class="fl delchk"><input type="checkbox" name="del"> Delete this topic, its books and tasks</label>`, f => {
      if (f.del.checked) { if (!confirm(`Delete ${t.name}?`)) return false; st().topics = st().topics.filter(y => y != t); save(); location.hash = tbase; return; }
      const name = f.name.value.trim(); if (!name) return false; t.name = name; save(); draw();
    });
  });
  sec.addEventListener('input', e => { if (e.target.name == 'jq') { flt.q = e.target.value; drawLog(); } });
  sec.addEventListener('change', e => {
    if (e.target.name == 'jb') { flt.book = e.target.value; drawLog(); return; }
    if (e.target.name == 'kind' && e.target.closest('[data-addlog]')) { jk = e.target.value; $('[data-addlog] textarea', sec).placeholder = jkPh[jk]; }
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    if ('addlog' in f.dataset) {
      const text = f.text.value.trim(); if (!text) { f.text.focus(); return; }
      const y = { id: uid(), date: Dt.isDate(f.date.value) ? f.date.value : td, text, kind: f.kind.value };
      if (y.kind == 'note') delete y.kind;
      if (f.book?.value) y.book = f.book.value;
      if (f.page?.value.trim()) y.page = f.page.value.trim();
      t.log.push(y); t.log.sort((a, b) => a.date.localeCompare(b.date));
      save(); draw(); return;
    }
    const title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    t.tasks.push({ id: uid(), title, kind: f.kind.value, notes: '', done: false, doneAt: null, ...(Dt.isDate(f.date.value) ? { date: f.date.value } : {}) });
    save(); draw(); $('[data-addtask] [name=title]', sec)?.focus();
  });
  draw();
}

// A book's details: where you are in it, its reading history and what you wrote about it
export function bookSheet(t, b, after) {
  const td = Dt.today(), ss = [...(b.sessions || [])].sort((x, y) => y.date.localeCompare(x.date)), es = (t.log || []).filter(x => x.book == b.id).reverse(), pc = U.pace(b, td);
  const f = sheet('Book', `<label class="fl">Title<input class="t" name="title" value="${esc(b.title)}" required></label>
<label class="fl">Author <small>(optional)</small><input class="t" name="author" value="${esc(b.author || '')}"></label>
<div class="two"><label class="fl">On page<input class="t" name="page" inputmode="numeric" value="${b.page ?? ''}"></label><label class="fl">Pages<input class="t" name="pages" inputmode="numeric" value="${b.pages ?? ''}"></label></div>
<label class="fl">Finish by <small>(optional)</small><input class="t" type="date" name="by" value="${esc(b.by || '')}"></label>
<div class="two"><label class="fl">Started<input class="t" type="date" name="started" value="${esc(b.started || '')}"></label><label class="fl">Finished<input class="t" type="date" name="finished" value="${esc(b.finished || '')}"></label></div>
<div class="fl">Rating <small>(optional)</small><div class="jkinds rate">${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="rating" value="${n}"${b.rating == n ? ' checked' : ''}><span>${'★'.repeat(n)}</span></label>`).join('')}</div></div>
<label class="fl">Notes <small>(optional)</small><textarea name="notes" rows="3" placeholder="Quotes, chapters worth rereading">${esc(b.notes || '')}</textarea></label>
${ss.length ? `<div class="fl">Reading sessions${pc ? ` <small>· ${Math.round(pc.perDay * 10) / 10} pages a day lately${pc.eta ? `, done around ${day(pc.eta)}` : ''}</small>` : ''}<div class="tl rlog">${ss.map(s => `<div class="row"><small>${day(s.date, { month: 'short', day: 'numeric', year: 'numeric' })}</small><span>pp. ${s.from}–${s.to}</span><button type="button" class="icb" data-rmss="${s.id}" aria-label="Remove session">${ic('x')}</button></div>`).join('')}</div></div>` : ''}
${es.length ? `<div class="fl">From your journal<ol class="jl">${es.map(x => entryHtml(x, t, { noEdit: true })).join('')}</ol></div>` : ''}
<label class="fl delchk"><input type="checkbox" name="del"> Remove this book</label>`, f => {
    if (f.del.checked) { if (!confirm(`Remove ${b.title}?`)) return false; t.books = t.books.filter(y => y != b); save(); after(); return; }
    const title = f.title.value.trim(); if (!title) { toast('Give it a title.'); return false; }
    const n = v => (/^\d+$/.test(v.trim()) ? +v.trim() : null);
    Object.assign(b, { title, author: f.author.value.trim(), page: n(f.page.value), pages: n(f.pages.value), notes: f.notes.value.trim() });
    for (const k of ['by', 'started', 'finished']) Dt.isDate(f[k].value) ? (b[k] = f[k].value) : delete b[k];
    const r = f.querySelector('[name=rating]:checked'); if (r) b.rating = +r.value;
    if (b.pages && b.page >= b.pages) { b.status = 'done'; b.finished ||= td; }
    if (b.finished && b.status != 'done') b.status = 'done';
    save(); after();
  });
  f.addEventListener('click', e => {
    const r = e.target.closest('[data-rmss]'); if (!r) return;
    b.sessions = b.sessions.filter(s => s.id != r.dataset.rmss); r.closest('.row').remove(); save(); after();
  });
}

// ---------- this week: classes and learning on my own, side by side ----------
// Study time for something ongoing (a course, a book, a topic) already on the planner that day
const sesHtml = o => { const it = So.resolve(o.b.refs.find(k => So.resolve(k, o.d)?.kind == 'going'), o.d); return `<a class="ses${D.isDone(o) ? ' done' : ''}" href="#planner/day/${o.d}/${o.id}" style="--c:${it.dot || (it.book ? coverOf(it.book) : 'var(--c-study)')}"><b>${esc(o.b.title || it.title)}</b><small>${D.range(o.at, o.end)}</small></a>`; };
function overview(sec, mon) {
  const td = Dt.today(), skip = [];
  const draw = () => {
    const days = Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i)), sun = days[6], cur = mon == Dt.mondayOf(td), all = allTasks();
    const wk = all.filter(x => x.k.date >= mon && x.k.date <= sun), late = cur ? all.filter(x => !x.k.done && x.k.date < mon).sort((a, b) => a.k.date.localeCompare(b.k.date)) : [];
    const ts = st().topics, l0 = pickLoad(), where = cache.get('stwhere'), mine = ts.flatMap(t => t.tasks.filter(k => k.date >= mon && k.date <= sun).map(k => ({ k, t })));
    const opts = [...st().loads.filter(l => l.courses.length).map(l => `<optgroup label="${esc(l.name)}">${l.courses.map(c => { const v = `c:${l.id}:${c.id}`; return `<option value="${v}"${v == where ? ' selected' : ''}>${esc(c.name)}</option>`; }).join('')}</optgroup>`),
      ts.length ? `<optgroup label="Personal">${ts.map(t => `<option value="t:${t.id}"${'t:' + t.id == where ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>` : ''].join('');
    const range = `${day(mon, { month: 'long', day: 'numeric' })} – ${day(sun, mon.slice(5, 7) == sun.slice(5, 7) ? { day: 'numeric' } : { month: 'long', day: 'numeric' })}`;
    const cls = d => st().loads.flatMap(l => U.classesOn(l, d).map(c => ({ l, c })));
    const dn = wk.filter(x => x.k.done).length;
    const rows = d => [...wk.filter(x => x.k.date == d).sort((a, b) => big(b.k) - big(a.k)).map(x => lrow(x.l, x.k, { name: 1, drag: true })), ...mine.filter(x => x.k.date == d).map(x => taskRow(x.k, { key: `tt:${x.t.id}:${x.k.id}`, when: esc(x.t.name) }))];
    sec.innerHTML = `<div class="calhead"><a class="btn icon" href="${base}/w/${Dt.addDays(mon, -7)}" aria-label="Previous week">‹</a><h1>${range}<small>${wk.length ? `${dn} of ${wk.length} done` : cur ? 'This week' : ''}</small></h1><a class="btn icon" href="${base}/w/${Dt.addDays(mon, 7)}" aria-label="Next week">›</a>${cur ? '' : `<a class="btn sm" href="${base}/week">This week</a>`}</div>
${opts ? `<form class="card addt qadd" data-qadd><div class="addrow"><input class="t" name="title" placeholder="Add something due or to do" autocomplete="off" aria-label="What"></div><div class="addrow"><select name="where" aria-label="For">${opts}</select>${kindSel()}<input class="t" type="date" name="date" value="${cur ? td : mon}" aria-label="Day"><button class="p">Add</button></div></form>`
      : `<div class="empty"><b>Nothing to plan yet</b><p>Add your courses and books under Studying and they show up here.</p><a class="btn p" href="${base}">Studying</a></div>`}
<div class="cols"><div class="c1"><section class="sect" style="order:1">
${late.length ? `<div class="shead"><h2 class="late">Carried over</h2><small>${late.length} not done</small><button class="shr" data-lateall>Move all to today</button></div><div class="card todos lateb">${late.map(x => lrow(x.l, x.k, { name: 1, drag: true, when: dueText(x.k) })).join('')}</div>` : ''}
<div class="card agl">${days.map(d => { const xs = rows(d), cs = cls(d), ss = So.sessions(d); return `<div class="agday${d == td ? ' today' : ''}${d < td ? ' past' : ''}" data-day="${d}"><a class="agd" href="${l0 ? `${lbase(l0)}/day/${d}` : '#study/weber'}"><small>${Dt.fmt(d, { weekday: 'short' })}</small><b>${+d.slice(8)}</b></a><div class="agb">${cs.length || ss.length ? `<div class="agcls">${cs.map(({ l, c }) => `<a href="${lbase(l)}/c/${c.id}" style="--c:${ink(c.color)}"><b>${esc(c.name)}</b>${U.classTime(c) ? `<small>${U.classTime(c)}</small>` : ''}</a>`).join('')}${ss.map(sesHtml).join('')}</div>` : ''}${xs.length ? xs.join('') : cs.length || ss.length ? '' : '<p class="agnone">Nothing due</p>'}</div></div>`; }).join('')}</div>
</section></div>
<div class="c2"><div style="order:2">${exams(all, td)}
<section class="sect"><div class="shead"><h2>Personal</h2>${ts.length ? `<button class="shr" data-log>${ic('note')}Write</button>` : ''}</div>
${ts.map(t => { const open = t.tasks.filter(k => !k.done && !(k.date >= mon && k.date <= sun)), rb = t.books.filter(b => b.status == 'reading');
  return `<div class="card own"><a class="ownh" href="${tbase}/${t.id}"><b>${esc(t.name)}</b>${ic('right')}</a>
${rb.map(b => `<a class="tbook" href="${bhref(t, b)}" style="--k:${coverOf(b)}">${cover(b, 'xs')}<span><b>${esc(b.title)}</b>${b.pages ? `${bookBar(b)}<small>p. ${b.page || 0} of ${b.pages}</small>` : ''}</span></a>`).join('')}
${open.slice(0, 3).map(k => taskRow(k, { key: `tt:${t.id}:${k.id}`, when: dueText(k) })).join('')}${open.length > 3 ? `<a class="morel" href="${tbase}/${t.id}">${open.length - 3} more</a>` : ''}</div>`; }).join('') || `<p class="mut">No topics yet. Start one under <a href="${base}">Studying</a> for something you’re learning on your own.</p>`}</section>
${reviewCard(allLog(), td, skip)}</div></div></div>`;
  };
  const find = id => { for (const l of st().loads) { const k = l.tasks.find(x => x.id == id); if (k) return { k, l }; } for (const t of st().topics) { const k = t.tasks.find(x => x.id == id); if (k) return { k, t }; } return null; };
  const fk = id => { const r = find(id); return r?.l ? r.k : null; }; fk.list = k => find(k.id)?.l?.tasks;
  dnd(sec, fk, draw); reviewClicks(sec, allLog, skip, draw);
  sec.addEventListener('click', e => {
    const x = e.target, tg = x.closest('[data-tg]'), te = x.closest('[data-te]');
    if (tg) { const r = find(tg.dataset.tg); if (r) { toggle(r.k); save(); draw(); } return; }
    if (x.closest('[data-lateall]')) { const ks = st().loads.flatMap(l => l.tasks).filter(k => !k.done && k.date < td); ks.forEach(k => { k.date = td; }); save(); draw(); toast(`Moved ${plural(ks.length, 'task')} to today.`); return; }
    if (te) { const r = find(te.dataset.te); if (r) taskSheet(r.l || null, r.k, r.l ? draw : { draw, remove: k => { r.t.tasks = r.t.tasks.filter(y => y.id != k.id); } }); return; }
    if (x.closest('[data-log]')) {
      const ts = st().topics, last = cache.get('stlogt');
      sheet('Learning journal', `<label class="fl">Topic<select name="t">${ts.map(t => `<option value="${t.id}"${t.id == last ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><div class="fl">Kind<div class="jkinds">${U.JKINDS.map(([v, n]) => `<label><input type="radio" name="kind" value="${v}"${v == 'note' ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div><label class="fl">What did you learn?<textarea name="text" rows="5" required placeholder="Add #tags to group entries"></textarea></label>`, f => {
        const t = ts.find(y => y.id == f.t.value), text = f.text.value.trim(); if (!t || !text) { toast('Write something first.'); return false; }
        const k = f.querySelector('[name=kind]:checked')?.value;
        (t.log ||= []).push({ id: uid(), date: td, text, ...(k && k != 'note' ? { kind: k } : {}) }); t.log.sort((a, b) => a.date.localeCompare(b.date)); cache.set('stlogt', t.id); save(); draw();
      }, 'Save');
    }
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, title = f.title.value.trim(), [kind, a, b] = f.where.value.split(':');
    if (!title) { f.title.focus(); return; }
    cache.set('stwhere', f.where.value);
    if (kind == 't') { const t = st().topics.find(y => y.id == a); if (!t) return; t.tasks.push({ id: uid(), title, kind: f.kind.value, notes: '', done: false, doneAt: null, ...(Dt.isDate(f.date.value) ? { date: f.date.value } : {}) }); }
    else {
      const l = loadById(a); if (!l || !Dt.isDate(f.date.value)) { toast('Pick a day.'); return; }
      l.tasks.push({ id: uid(), course: b, date: f.date.value, title, kind: f.kind.value, notes: '', done: false, doneAt: null });
    }
    save(); draw(); $('[data-qadd] [name=title]', sec)?.focus();
  });
  draw();
}
