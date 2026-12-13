// Studying: Weber State course loads (a calendar plan and courses) and personal topics.
// Everything lives in the synced blob as S.st:
//   loads:  [{ id, name, start, end, courses: [{ id, name, desc, color, links: [{ id, title, url }] }],
//              tasks: [{ id, course, date, title, notes, done, doneAt }] }]
//   topics: [{ id, name, books: [{ id, title, author, status }], tasks: [{ id, title, notes, done, doneAt }] }]
import * as state from './state.js';
import { configured, cache } from './db.js';
import * as Dt from './dates.js';
import { $, esc, sheet, toast, safeUrl } from './util.js';

const base = '#study';
const COLORS = ['#5ccbb9', '#f2b866', '#8fb3ff', '#ff9c86', '#c39bff', '#93d98f', '#ff8fc4', '#e6d77a'];
const uid = () => crypto.randomUUID();
const save = () => state.save();
const day = (d, o = { month: 'short', day: 'numeric' }) => Dt.fmt(d, o);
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
const st = () => state.S.st;
const loadById = id => st().loads.find(l => l.id == id);
const courseOf = (l, id) => l.courses.find(c => c.id == id);
// the course load to open: the last one looked at, else the one under way, else the next to start
function pickLoad() {
  const ls = st().loads, td = Dt.today();
  return loadById(cache.get('stload')) || ls.find(l => l.start <= td && td <= l.end)
    || [...ls].filter(l => l.start > td).sort((a, b) => a.start.localeCompare(b.start))[0] || ls.at(-1);
}

export default function study(el, [sub, ...rest]) {
  const personal = sub == 'personal';
  el.innerHTML = `<div class="subnav"><a href="${base}" class="${personal ? '' : 'on'}">Weber State</a><a href="${base}/personal" class="${personal ? 'on' : ''}">Personal</a></div><div class="sec"></div>`;
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = '<p class="mut">Loading…</p>'; return; }
  if (personal) return rest[0] ? topic(sec, rest[0]) : topics(sec);
  const l = sub == 'l' ? loadById(rest[0]) : pickLoad();
  if (!l) return noLoads(sec);
  cache.set('stload', l.id);
  const [view, a, b] = sub == 'l' ? rest.slice(1) : [];
  if (view == 'day' && Dt.isDate(a)) return dayView(sec, l, a);
  if (view == 'courses') return courses(sec, l);
  if (view == 'c' && courseOf(l, a)) return course(sec, l, courseOf(l, a));
  return planView(sec, l, /^\d{4}-\d{2}$/.test(a || '') ? a : null);
}

// ---------- course loads ----------
const lbase = l => `${base}/l/${l.id}`;
const loadHead = (l, on) => `<div class="hrow"><h1>Weber State</h1><button class="sm" data-newload>+ Course load</button></div>
<div class="chips">${st().loads.map(x => `<a class="chip btn${x.id == l.id ? ' on' : ''}" href="${lbase(x)}">${esc(x.name)}<small>${span(x)}</small></a>`).join('')}</div>
<div class="sthd"><div class="seg vt"><a class="btn${on == 'plan' ? ' on' : ''}" href="${lbase(l)}">Plan</a><a class="btn${on == 'courses' ? ' on' : ''}" href="${lbase(l)}/courses">Courses</a></div>
<span class="mut small">${span(l)} · ${weeks(l)} weeks · ${l.courses.length} course${l.courses.length == 1 ? '' : 's'}</span><button class="sm" data-editload>Edit</button></div>`;

function noLoads(sec) {
  sec.innerHTML = `<h1>Weber State</h1><div class="card restday"><p><b>No course loads yet.</b><br><span class="mut">A course load is a semester: its dates, its courses and a plan.</span></p><button class="p" data-newload>+ Course load</button></div>`;
  sec.addEventListener('click', e => { if (e.target.closest('[data-newload]')) loadSheet(); });
}

function loadSheet(l) {
  const isNew = !l, td = Dt.today();
  sheet(isNew ? 'New course load' : 'Edit course load', `<label class="fl">Name<input class="t" name="name" value="${esc(l?.name || '')}" placeholder="e.g. Fall 2027" required autocapitalize="words"></label>
<div class="two"><label class="fl">Starts<input class="t" type="date" name="start" value="${esc(l?.start || td)}" required></label><label class="fl">Ends<input class="t" type="date" name="end" value="${esc(l?.end || Dt.addDays(td, 111))}" required></label></div>
${isNew ? '' : `<label class="fl delchk"><input type="checkbox" name="del"> Delete this course load, its courses and tasks</label>`}`, f => {
    if (!isNew && f.del.checked) {
      if (!confirm(`Delete ${l.name}? Its ${l.courses.length} course${l.courses.length == 1 ? '' : 's'} and ${l.tasks.length} task${l.tasks.length == 1 ? '' : 's'} go with it.`)) return false;
      st().loads = st().loads.filter(x => x.id != l.id); save(); location.hash = base; dispatchEvent(new HashChangeEvent('hashchange')); return;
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
  });
}
const toggle = k => { k.done = !k.done; k.doneAt = k.done ? now() : null; };
const taskRow = (k, opt = {}) => `<div class="trow"><button type="button" class="cli${k.done ? ' on' : ''}" data-tg="${k.id}" aria-pressed="${!!k.done}"><span class="box">${k.done ? '✓' : ''}</span><span class="tt">${opt.course ? `<i class="cdot" style="--c:${opt.course.color}"></i>` : ''}${esc(k.title)}${opt.when ? `<small>${opt.when}</small>` : ''}${k.notes ? `<small>${esc(k.notes)}</small>` : ''}</span></button>${opt.noEdit ? '' : `<button type="button" class="tedit" data-te="${k.id}" aria-label="Edit task">⋯</button>`}</div>`;

function taskSheet(l, k, after) {
  sheet('Edit task', `<label class="fl">Task<input class="t" name="title" value="${esc(k.title)}" required></label>
${l ? `<div class="two"><label class="fl">Course<select name="course">${l.courses.map(c => `<option value="${c.id}"${c.id == k.course ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><label class="fl">Day<input class="t" type="date" name="date" value="${esc(k.date)}" required></label></div>` : ''}
<label class="fl">Notes <small>(optional)</small><textarea name="notes" rows="2">${esc(k.notes || '')}</textarea></label>
<label class="fl delchk"><input type="checkbox" name="del"> Delete this task</label>`, f => {
    const list = l ? l.tasks : null;
    if (f.del.checked) { if (l) l.tasks = l.tasks.filter(x => x.id != k.id); else after.remove(k); save(); after.draw ? after.draw() : after(); return; }
    const title = f.title.value.trim(); if (!title) { toast('Name the task.'); return false; }
    k.title = title; k.notes = f.notes.value.trim();
    if (list) { if (!Dt.isDate(f.date.value)) { toast('Pick a day.'); return false; } k.course = f.course.value; k.date = f.date.value; }
    save(); after.draw ? after.draw() : after();
  });
}

// What one course has on one day: opened from its entry on the calendar.
function courseDay(l, c, d, draw) {
  if (!c) return;
  const f = sheet(`${c.name} · ${day(d, { weekday: 'short', month: 'short', day: 'numeric' })}`, `<div class="cdsheet" style="--c:${c.color}"><div class="cdl"></div>
<label class="fl">Add a task<input class="t" name="title" placeholder="e.g. Read chapter 3" autocomplete="off"></label>
<p class="small"><a href="${lbase(l)}/day/${d}">Everything on this day ›</a> · <a href="${lbase(l)}/c/${c.id}">${esc(c.name)} course page ›</a></p></div>`, f => {
    const title = f.title.value.trim();
    if (title) { l.tasks.push({ id: uid(), course: c.id, date: d, title, notes: '', done: false, doneAt: null }); save(); draw(); }
  }, 'Done');
  const list = () => { $('.cdl', f).innerHTML = l.tasks.filter(k => k.course == c.id && k.date == d).map(k => taskRow(k, { noEdit: true })).join('') || '<p class="mut">Nothing yet.</p>'; };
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
      const pills = cs.map(c => { const mine = ks.filter(k => k.course == c.id), done = mine.every(k => k.done); return `<button type="button" class="pill stp${done ? ' dn2' : ''}" style="--c:${c.color}" data-pill="${c.id}" data-d="${d}" title="${esc(c.name)}: ${mine.map(k => esc(k.title)).join(', ')}">${done ? '✓ ' : ''}${esc(c.name)}${mine.length > 1 ? ` · ${mine.length}` : ''}</button>`; }).join('');
      const mk = d == l.start ? '<span class="mk">Start</span>' : d == l.end ? '<span class="mk">End</span>' : '';
      return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}${d < l.start || d > l.end ? ' off' : ''}${mk ? ' edge' : ''}" href="${lbase(l)}/day/${d}"><span class="dn">${+d.slice(8)}</span>${mk}${pills}</a>`;
    };
    const soon = l.tasks.filter(k => !k.done && k.date >= td).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    const late = l.tasks.filter(k => !k.done && k.date < td).sort((a, b) => a.date.localeCompare(b.date));
    const when = k => (k.date == td ? 'Today' : k.date == Dt.addDays(td, 1) ? 'Tomorrow' : day(k.date, { weekday: 'short', month: 'short', day: 'numeric' }));
    sec.innerHTML = `${loadHead(l, 'plan')}<div class="cols"><div class="c1"><section style="order:1">
<div class="calhead"><a class="btn icon" href="${lbase(l)}/plan/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h2>${Dt.monthName(m)}</h2><a class="btn icon" href="${lbase(l)}/plan/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${lbase(l)}/plan/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal stcal">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(cell).join('')}</div>
${l.courses.length ? `<p class="legend">${l.courses.map(c => `<a href="${lbase(l)}/c/${c.id}"><i class="cdot" style="--c:${c.color}"></i>${esc(c.name)}</a>`).join('')}</p>` : ''}
<p class="mut small">Tap a day to plan it. Tap a course on the calendar to see what's due for it that day.</p></section></div>
<div class="c2"><section style="order:2">${late.length ? `<h2>Not done yet</h2><div class="card tl">${late.map(k => taskRow(k, { course: courseOf(l, k.course), when: when(k) })).join('')}</div>` : ''}
<h2>Coming up</h2><div class="card tl">${soon.map(k => taskRow(k, { course: courseOf(l, k.course), when: when(k) })).join('') || `<p class="mut">${l.courses.length ? 'Nothing planned. Tap a day to add a task.' : `Add your courses first, under <a href="${lbase(l)}/courses">Courses</a>.`}</p>`}</div></section></div></div>`;
  };
  loadClicks(sec, l, draw); draw();
}

// ---------- one day of a course load ----------
function dayView(sec, l, d) {
  const draw = () => {
    const ks = l.tasks.filter(k => k.date == d), mk = d == l.start ? 'First day of the course load' : d == l.end ? 'Last day of the course load' : d < l.start || d > l.end ? 'Outside this course load' : '';
    const last = cache.get('stcourse');
    sec.innerHTML = `<a class="back" href="${lbase(l)}/plan/${d.slice(0, 7)}">‹ ${esc(l.name)}</a>
<div class="calhead"><a class="btn icon" href="${lbase(l)}/day/${Dt.addDays(d, -1)}" aria-label="Previous day">‹</a><h1 style="margin:0">${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}</small></h1><a class="btn icon" href="${lbase(l)}/day/${Dt.addDays(d, 1)}" aria-label="Next day">›</a></div>
${mk ? `<p class="stmk">${mk}</p>` : ''}
${l.courses.filter(c => ks.some(k => k.course == c.id)).map(c => `<div class="card stc" style="--c:${c.color}"><a class="stch" href="${lbase(l)}/c/${c.id}"><i class="cdot" style="--c:${c.color}"></i><b>${esc(c.name)}</b><span class="chev">›</span></a>${ks.filter(k => k.course == c.id).map(k => taskRow(k)).join('')}</div>`).join('') || '<p class="mut">Nothing planned for this day.</p>'}
${l.courses.length ? `<form class="card addt"><h2>Add a task</h2><div class="addrow"><select name="course" aria-label="Course">${l.courses.map(c => `<option value="${c.id}"${c.id == last ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select><input class="t" name="title" placeholder="e.g. Read chapter 3" autocomplete="off" aria-label="Task"></div><input class="t" name="notes" placeholder="Notes (optional)" autocomplete="off" aria-label="Notes"><button class="p">Add</button></form>`
    : `<div class="card"><p class="mut" style="margin-top:0">Add your courses first, then plan tasks for them here.</p><a class="btn p" href="${lbase(l)}/courses">Courses</a></div>`}`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    l.tasks.push({ id: uid(), course: f.course.value, date: d, title, notes: f.notes.value.trim(), done: false, doneAt: null });
    cache.set('stcourse', f.course.value); save(); draw(); $('[name=title]', sec)?.focus();
  });
  draw();
}

// ---------- courses ----------
function courses(sec, l) {
  const td = Dt.today();
  const draw = () => {
    sec.innerHTML = `${loadHead(l, 'courses')}<div class="stgrid">${l.courses.map(c => {
      const ks = l.tasks.filter(k => k.course == c.id), open = ks.filter(k => !k.done).sort((a, b) => a.date.localeCompare(b.date)), next = open.find(k => k.date >= td) || open[0];
      return `<a class="card stcard" href="${lbase(l)}/c/${c.id}" style="--c:${c.color}"><b>${esc(c.name)}</b>${c.desc ? `<p class="mut">${esc(c.desc)}</p>` : ''}
${ks.length ? `<span class="stprog" title="${ks.length - open.length} of ${ks.length} done"><i style="width:${(ks.length - open.length) / ks.length * 100}%"></i></span>` : ''}<small>${open.length} to do · ${ks.length - open.length} done${(c.links || []).length ? ` · ${c.links.length} link${c.links.length == 1 ? '' : 's'}` : ''}</small>${next ? `<span class="stnext">Next: ${esc(next.title)} · ${day(next.date)}</span>` : ''}</a>`;
    }).join('')}<button class="card stcard stadd" data-newcourse>+ Add a course</button></div>`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('click', e => { if (e.target.closest('[data-newcourse]')) courseSheet(l, null, draw); });
  draw();
}

function courseSheet(l, c, after) {
  const isNew = !c, used = new Set(l.courses.map(x => x.color)), col = c?.color || COLORS.find(x => !used.has(x)) || COLORS[l.courses.length % COLORS.length];
  sheet(isNew ? 'New course' : 'Edit course', `<label class="fl">Course<input class="t" name="name" value="${esc(c?.name || '')}" placeholder="e.g. MATH 1210 Calculus I" required></label>
<label class="fl">Description <small>(optional)</small><textarea name="desc" rows="3" placeholder="Professor, meeting times, what it covers">${esc(c?.desc || '')}</textarea></label>
<div class="fl">Color<div class="swatches">${COLORS.map(x => `<label style="--c:${x}"><input type="radio" name="color" value="${x}"${x == col ? ' checked' : ''}><span></span></label>`).join('')}</div></div>
${isNew ? '' : `<label class="fl delchk"><input type="checkbox" name="del"> Delete this course and its tasks</label>`}`, f => {
    if (!isNew && f.del.checked) {
      if (!confirm(`Delete ${c.name} and its ${l.tasks.filter(k => k.course == c.id).length} tasks?`)) return false;
      l.courses = l.courses.filter(x => x.id != c.id); l.tasks = l.tasks.filter(k => k.course != c.id); save(); location.hash = `${lbase(l)}/courses`; return;
    }
    const name = f.name.value.trim(); if (!name) { toast('Name the course.'); return false; }
    const v = { name, desc: f.desc.value.trim(), color: f.color.value || col };
    if (isNew) l.courses.push({ id: uid(), ...v, links: [] }); else Object.assign(c, v);
    save(); after();
  }, isNew ? 'Add' : 'Save');
}

function course(sec, l, c) {
  const td = Dt.today();
  c.links ||= [];
  const draw = () => {
    const ks = l.tasks.filter(k => k.course == c.id), open = ks.filter(k => !k.done).sort((a, b) => a.date.localeCompare(b.date));
    const done = ks.filter(k => k.done).sort((a, b) => String(b.doneAt || b.date).localeCompare(String(a.doneAt || a.date)));
    const when = k => `${k.date < td && !k.done ? 'Was due ' : ''}${day(k.date, { weekday: 'short', month: 'short', day: 'numeric' })}`;
    sec.innerHTML = `<a class="back" href="${lbase(l)}/courses">‹ ${esc(l.name)} courses</a>
<div class="hrow sth1" style="--c:${c.color}"><h1><i class="cdot" style="--c:${c.color}"></i>${esc(c.name)}</h1><button class="sm" data-editcourse>Edit</button></div>
${c.desc ? `<p class="stdesc">${esc(c.desc)}</p>` : ''}
<div class="cols"><div class="c1"><section style="order:2"><h2>To do</h2><div class="card tl">${open.map(k => taskRow(k, { when: when(k) })).join('') || '<p class="mut">Nothing to do. Plan tasks from a day on the calendar, or add one here.</p>'}</div>
<form class="card addt" data-addtask><div class="addrow"><input class="t" type="date" name="date" value="${td >= l.start && td <= l.end ? td : l.start}" aria-label="Day"><input class="t" name="title" placeholder="Add a task" autocomplete="off" aria-label="Task"></div><button class="p">Add</button></form></section>
<section style="order:3"><h2>Completed <small class="mut">${done.length}</small></h2><div class="card tl">${done.map(k => taskRow(k, { when: `${day(k.date)}${k.doneAt ? ` · done ${day(Dt.iso(new Date(k.doneAt)))}` : ''}` })).join('') || '<p class="mut">Tasks you check off show up here.</p>'}</div></section></div>
<div class="c2"><section style="order:1"><h2>Links & resources</h2><div class="card">${c.links.map(x => `<div class="row stlink"><a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.title || x.url)}<small>${esc(x.url.replace(/^https?:\/\//, ''))}</small></a><button class="sm" data-rmlink="${x.id}" aria-label="Remove link">✕</button></div>`).join('') || '<p class="mut" style="margin-top:0">Syllabus, Canvas, textbook, anything you open a lot.</p>'}
<form class="addlink" data-addlink><input class="t" name="title" placeholder="Name, e.g. Syllabus" autocomplete="off" aria-label="Link name"><input class="t" name="url" placeholder="Link" inputmode="url" autocapitalize="off" autocomplete="off" aria-label="Link address"><button>Add link</button></form></div></section></div></div>`;
  };
  loadClicks(sec, l, draw);
  sec.addEventListener('click', e => {
    if (e.target.closest('[data-editcourse]')) return courseSheet(l, c, draw);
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
    l.tasks.push({ id: uid(), course: c.id, date: f.date.value, title, notes: '', done: false, doneAt: null }); save(); draw();
    $('[data-addtask] [name=title]', sec)?.focus();
  });
  draw();
}

// ---------- personal topics ----------
const tbase = `${base}/personal`;
const STATUS = [['reading', 'Reading'], ['next', 'Up next'], ['done', 'Finished']];

function topics(sec) {
  const draw = () => {
    const ts = st().topics;
    sec.innerHTML = `<div class="hrow"><h1>Personal</h1><button class="sm" data-newtopic>+ Topic</button></div>
<p class="mut small" style="margin-top:-6px">Subjects you're studying on your own. Their tasks stay with the topic and don't go on a calendar.</p>
<div class="stgrid">${ts.map(t => {
      const open = t.tasks.filter(k => !k.done).length, reading = t.books.filter(b => b.status == 'reading');
      return `<a class="card stcard" href="${tbase}/${t.id}" style="--c:var(--acc)"><b>${esc(t.name)}</b>${reading.length ? `<p class="mut">Reading ${reading.map(b => `<i>${esc(b.title)}</i>`).join(', ')}</p>` : ''}<small>${t.books.length} book${t.books.length == 1 ? '' : 's'} · ${open} task${open == 1 ? '' : 's'} to do</small></a>`;
    }).join('')}<button class="card stcard stadd" data-newtopic>+ New topic</button></div>`;
  };
  sec.addEventListener('click', e => {
    if (!e.target.closest('[data-newtopic]')) return;
    sheet('New topic', '<label class="fl">Topic<input class="t" name="name" placeholder="e.g. Greek, Church history" required autocapitalize="words"></label>', f => {
      const name = f.name.value.trim(); if (!name) return false;
      const t = { id: uid(), name, books: [], tasks: [] }; st().topics.push(t); save(); location.hash = `${tbase}/${t.id}`;
    }, 'Create');
  });
  draw();
}

function topic(sec, id) {
  const t = st().topics.find(x => x.id == id);
  if (!t) { sec.innerHTML = `<a class="back" href="${tbase}">‹ Personal</a><h1>Topic not found</h1><p class="mut">It may have been deleted.</p>`; return; }
  const draw = () => {
    const open = t.tasks.filter(k => !k.done), done = t.tasks.filter(k => k.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
    const books = [...t.books].sort((a, b) => STATUS.findIndex(s => s[0] == a.status) - STATUS.findIndex(s => s[0] == b.status));
    sec.innerHTML = `<a class="back" href="${tbase}">‹ Personal</a>
<div class="hrow"><h1>${esc(t.name)}</h1><button class="sm" data-edittopic>Edit</button></div>
<div class="cols"><div class="c1"><section style="order:2"><h2>Tasks</h2>
<form class="card addt" data-addtask><div class="addrow"><input class="t" name="title" placeholder="Add a task" autocomplete="off" aria-label="Task"><button class="p">Add</button></div></form>
<div class="card tl">${open.map(k => taskRow(k)).join('') || '<p class="mut">Nothing to do right now.</p>'}</div>
${done.length ? `<details class="stdone"><summary>Completed · ${done.length}</summary><div class="card tl">${done.map(k => taskRow(k, { when: k.doneAt ? `Done ${day(Dt.iso(new Date(k.doneAt)))}` : '' })).join('')}</div></details>` : ''}</section></div>
<div class="c2"><section style="order:1"><h2>Books</h2><div class="card">${books.map(b => `<div class="row stbook"><span><b>${esc(b.title)}</b>${b.author ? `<small>${esc(b.author)}</small>` : ''}</span><select data-bs="${b.id}" aria-label="Status">${STATUS.map(([k, n]) => `<option value="${k}"${b.status == k ? ' selected' : ''}>${n}</option>`).join('')}</select><button class="sm" data-rmbook="${b.id}" aria-label="Remove book">✕</button></div>`).join('') || '<p class="mut" style="margin-top:0">No books yet.</p>'}
<form class="addlink" data-addbook><input class="t" name="title" placeholder="Title" autocomplete="off" aria-label="Book title"><input class="t" name="author" placeholder="Author (optional)" autocomplete="off" aria-label="Author"><button>Add book</button></form></div></section></div></div>`;
  };
  const after = { draw, remove: k => { t.tasks = t.tasks.filter(x => x.id != k.id); } };
  sec.addEventListener('click', e => {
    const x = e.target;
    const tg = x.closest('[data-tg]');
    if (tg) { const k = t.tasks.find(y => y.id == tg.dataset.tg); if (k) { toggle(k); save(); draw(); } return; }
    const te = x.closest('[data-te]');
    if (te) { const k = t.tasks.find(y => y.id == te.dataset.te); if (k) taskSheet(null, k, after); return; }
    const rb = x.closest('[data-rmbook]');
    if (rb) { const b = t.books.find(y => y.id == rb.dataset.rmbook); if (b && confirm(`Remove ${b.title}?`)) { t.books = t.books.filter(y => y != b); save(); draw(); } return; }
    if (x.closest('[data-edittopic]')) sheet('Edit topic', `<label class="fl">Topic<input class="t" name="name" value="${esc(t.name)}" required></label><label class="fl delchk"><input type="checkbox" name="del"> Delete this topic, its books and tasks</label>`, f => {
      if (f.del.checked) { if (!confirm(`Delete ${t.name}?`)) return false; st().topics = st().topics.filter(y => y != t); save(); location.hash = tbase; return; }
      const name = f.name.value.trim(); if (!name) return false; t.name = name; save(); draw();
    });
  });
  sec.addEventListener('change', e => {
    const b = t.books.find(y => y.id == e.target.dataset.bs); if (!b) return;
    b.status = e.target.value; save(); draw();
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    if ('addbook' in f.dataset) t.books.push({ id: uid(), title, author: f.author.value.trim(), status: t.books.some(b => b.status == 'reading') ? 'next' : 'reading' });
    else t.tasks.push({ id: uid(), title, notes: '', done: false, doneAt: null });
    save(); draw(); $(`[data-${'addbook' in f.dataset ? 'addbook' : 'addtask'}] [name=title]`, sec)?.focus();
  });
  draw();
}
