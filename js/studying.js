// Study › Studying: the courses you're taking, the books you're reading and what you're learning on your own, each with
// its weekly aim, its regular times and what's next for it. This is what the planner is fed from.
// Also the page for one book (#study/b/<topic>/<book>). The records are described in study.js.
// Optional fields used here: wk (minutes a week to aim for) and ses (minutes a session) on a course, a book or a topic;
// by (the day to finish) and color on a book.
import * as state from './state.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as U from './studyutil.js';
import { cache } from './db.js';
import { planStrip, planChip, aimSheet, nowMins } from './plansheet.js';
import { st, taskRow, stamp, big, plural, day, uid, save, courseSheet, syllabusSheet, loadSheet, newTopic, entryHtml, entrySheet, reviewCard, reviewClicks, allLog, readSheet, bookSheet, scoreSheet, toggle, taskSheet, stars, pickLoad, lbase, tbase, STATUS } from './study.js';
import { $, $$, esc, sheet, toast, ink } from './util.js';
import { ic } from './icons.js';

const rel = D.relShort;
const hm = () => D.hm(nowMins());

// ---------- books, drawn as covers and spines ----------
const COVERS = ['#1F3A5F', '#7A2E3A', '#23594B', '#8A4B12', '#43366E', '#1B5B70', '#6B2D5C', '#4A5327', '#2B2F3A'];
export const coverOf = b => b.color || COVERS[[...String(b.title)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COVERS.length];
export const cover = (b, cls = '') => `<span class="cov${cls ? ' ' + cls : ''}" style="--k:${coverOf(b)}" aria-hidden="true"><b>${esc(b.title)}</b>${b.author ? `<small>${esc(b.author)}</small>` : ''}</span>`;
export const bhref = (t, b) => `#study/b/${t.id}/${b.id}`;
// Finished books standing on a shelf: thicker with more pages
export const shelf = l => `<div class="shelfw"><div class="shelf">${l.map(({ b, t }) => `<a class="spine" href="${bhref(t, b)}" style="--k:${coverOf(b)};--w:${Math.round(34 + Math.min(700, b.pages || 250) / 26)}px;--h:${168 + (b.title.length * 7) % 34}px" title="${esc(b.title)}${b.author ? `, ${esc(b.author)}` : ''}${b.rating ? `, ${b.rating} of 5` : ''}"><b>${esc(b.title)}</b></a>`).join('')}</div></div>`;
export const bookBar = b => (b.pages ? `<span class="pbar"><i style="width:${Math.min(100, (b.page || 0) / b.pages * 100)}%"></i></span>` : '');

// ---------- aims ----------
// This week's time for something ongoing: done (solid), planned (light), the aim. With the button that sets them.
export function aimRow(key, d = Dt.today()) {
  const it = So.resolve(key, d); if (!it) return '';
  const w = So.weekSplit(it, d), of = Math.max(it.wk, w.all, 1), next = So.plan(it, d).next;
  return `<div class="aimr" data-aimr="${esc(key)}"><div class="aimx"><span class="aimb" aria-hidden="true"><i style="width:${w.done / of * 100}%"></i><i class="pl" style="width:${(w.all - w.done) / of * 100}%"></i></span>
<small>${it.wk || w.all ? `<b>${D.dur(w.all)}</b>${it.wk ? ` of ${D.dur(it.wk)}` : ''} planned this week${next ? ` · next ${rel(next.d)} ${D.clock(next.at, true)}` : ''}` : 'No study time set'}</small></div><button type="button" class="pchip${it.wk && w.all >= it.wk ? ' on' : ''}" data-aim="${esc(key)}">${ic('clock')}${it.wk || w.all ? 'Times' : 'Set time'}</button></div>`;
}
D.onChange(() => $$('[data-aimr]').forEach(x => { x.outerHTML = aimRow(x.dataset.aimr); }));
document.addEventListener('click', e => { const b = e.target.closest('[data-aim]'); if (b) { e.preventDefault(); aimSheet(b.dataset.aim, () => dispatchEvent(new CustomEvent('hubstudy'))); } });

// ---------- the page ----------
function hero(l) {
  const td = Dt.today(), ws = U.termWeeks(l), i = ws.findIndex(w => td >= w.d && td <= w.z), before = td < l.start, over = td > l.end, max = Math.max(3, ...ws.map(w => w.n));
  const next = l.courses.map(c => ({ c, d: U.nextClass(l, c, td, hm()) })).filter(x => x.d).sort((a, b) => a.d.localeCompare(b.d) || String(a.c.time || '99').padStart(5, '0').localeCompare(String(b.c.time || '99').padStart(5, '0')))[0];
  const exam = l.tasks.filter(k => big(k) && !k.done && k.date >= td).sort((a, b) => a.date.localeCompare(b.date))[0], wk = ws[i], left = D.daysBetween(td, exam?.date || td);
  const mins = l.courses.reduce((n, c) => n + So.weekMins(So.resolve(`co:${l.id}:${c.id}`), td), 0);
  return `<section class="phero shero"><div class="phh"><div><small>${esc(l.name)}</small><h1>${before ? `Starts in ${plural(D.daysBetween(td, l.start), 'day')}` : over ? 'Finished' : `Week ${i + 1} of ${ws.length}`}</h1><p>${next ? `Next class: ${esc(next.c.name)} ${rel(next.d)}${next.c.time ? ` at ${U.classTime({ time: next.c.time })}` : ''}` : `${day(l.start)} – ${day(l.end, { month: 'short', day: 'numeric', year: 'numeric' })}`}</p></div>
<div class="pha"><a class="btn" href="${lbase(l)}">Term calendar</a><button data-editload>Edit</button></div></div>
${ws.some(w => w.n) ? `<div class="pwks" aria-label="What’s due each week">${ws.map((w, n) => `<a href="#study/w/${w.d}" class="${n == i ? 'now' : ''}${w.big.length ? ' ex' : ''}" title="Week ${n + 1}, ${day(w.d)}: ${w.n ? `${w.n} due` : 'nothing due'}${w.big.length ? `, ${w.big.map(k => k.title).join(', ').replace(/"/g, '')}` : ''}"><i style="height:${w.n ? Math.max(14, w.n / max * 100) : 5}%"><b style="height:${w.n ? w.done / w.n * 100 : 0}%"></b></i></a>`).join('')}</div>` : ''}
<div class="phn">${wk ? `<a href="#study/week"><b>${wk.n - wk.done}</b><span>left due this week</span></a><span><b>${mins ? D.dur(mins) : '0h'}</b>planned this week</span>` : `<span><b>${l.courses.length}</b>course${l.courses.length == 1 ? '' : 's'}</span><span><b>${l.tasks.length}</b>thing${l.tasks.length == 1 ? '' : 's'} due</span>`}${exam ? `<a href="${lbase(l)}/day/${exam.date}"><b>${left ? plural(left, 'day') : 'Today'}</b><span>${left ? 'to ' : ''}${esc(exam.title)}</span></a>` : ''}</div></section>`;
}

function courseCard(l, c) {
  const td = Dt.today(), g = U.courseGrade(c, l.tasks), open = l.tasks.filter(k => k.course == c.id && !k.done).sort((a, b) => a.date.localeCompare(b.date)), nx = U.nextClass(l, c, td, hm());
  return `<article class="crs" style="--c:${ink(c.color)};--k:${ink(c.color)}"><a class="crh" href="${lbase(l)}/c/${c.id}"><b>${esc(c.name)}</b>${g ? `<em>${g.letter}<small>${Math.round(g.p)}%</small></em>` : ''}<span>${esc(U.courseLine(c)) || 'Add its days, time and professor'}</span></a>
<div class="crb">${nx ? `<p class="crn">Next class <b>${rel(nx)}${c.time ? ` at ${U.classTime({ time: c.time })}` : ''}</b></p>` : ''}<div class="crt">${open.slice(0, 3).map(k => taskRow(k, { key: `st:${l.id}:${k.id}`, course: c, when: dueText(k) })).join('') || (l.tasks.some(k => k.course == c.id) ? '<p class="mut">Nothing due.</p>' : `<p class="mut">Nothing in it yet.</p><button type="button" class="morel" data-syl="${c.id}">Paste its syllabus</button>`)}${open.length > 3 ? `<a class="morel" href="${lbase(l)}/c/${c.id}">${open.length - 3} more</a>` : ''}</div>${aimRow(`co:${l.id}:${c.id}`)}</div></article>`;
}
export const dueText = k => { const td = Dt.today(); return k.date ? `<span class="${k.date < td && !k.done ? 'late' : ''}">${k.date < td && !k.done ? 'Was due' : 'Due'} ${rel(k.date)}</span>` : ''; };

function bookCard({ b, t }) {
  const g = So.bookGoal(t, b), pc = U.pace(b, Dt.today());
  return `<article class="bkc" style="--k:${coverOf(b)}"><a href="${bhref(t, b)}" aria-label="${esc(b.title)}">${cover(b)}</a><div class="bkm"><a class="bkt" href="${bhref(t, b)}"><b>${esc(b.title)}</b><small>${esc(b.author || t.name)}</small></a>
${b.pages ? `${bookBar(b)}<small class="bkp"><b>p. ${b.page || 0}</b> of ${b.pages}${g ? (g.late ? ` · was to finish by ${day(b.by)}` : ` · to p. ${g.to(Dt.today())} today`) : pc?.eta ? ` · done around ${day(pc.eta)}` : ''}</small>` : `<small class="bkp">${b.page ? `On p. ${b.page}` : 'Add its pages to see how far along you are'}</small>`}
<div class="acts"><button type="button" class="sm" data-read="${t.id}:${b.id}">Log pages</button><button type="button" class="pchip${So.weekMins(So.resolve(`bk:${t.id}:${b.id}`), Dt.today()) ? ' on' : ''}" data-aim="bk:${t.id}:${b.id}">${ic('clock')}${b.wk || b.by ? 'Times' : 'Set time'}</button></div></div></article>`;
}

// How the week's study time is shared out, against each aim
function hours(items) {
  const td = Dt.today(), rows = items.map(it => ({ it, w: So.weekSplit(it, td) })).filter(x => x.it.wk || x.w.all), max = Math.max(60, ...rows.map(x => Math.max(x.it.wk, x.w.all)));
  if (!rows.length) return '';
  const all = rows.reduce((n, x) => n + x.w.all, 0), aim = rows.reduce((n, x) => n + x.it.wk, 0);
  return `<section class="sect"><div class="shead"><h2>Time this week</h2><small>${D.dur(all)}${aim ? ` of ${D.dur(aim)}` : ''}</small><a class="shr" href="#planner/week">Planner</a></div><div class="card hrs">${rows.map(({ it, w }) => `<button type="button" class="hrr" data-aim="${it.key}" style="--k:${it.dot || (it.book ? coverOf(it.book) : 'var(--c-study)')}"><span><b>${esc(it.title)}</b><small>${D.dur(w.all)}${it.wk ? ` of ${D.dur(it.wk)}` : ''}</small></span><span class="hrb" aria-hidden="true"><i style="width:${w.done / max * 100}%"></i><i class="pl" style="width:${(w.all - w.done) / max * 100}%"></i>${it.wk ? `<u style="left:${it.wk / max * 100}%"></u>` : ''}</span></button>`).join('')}<p class="legend"><span><i style="background:var(--c-study)"></i>Done</span><span><i class="pl"></i>Planned</span><span><i class="aimk"></i>Aim</span></p></div></section>`;
}

export function exams(all, td = Dt.today()) {
  const l = all.filter(x => big(x.k) && !x.k.done && x.k.date >= td).sort((a, b) => a.k.date.localeCompare(b.k.date)).slice(0, 5);
  return l.length ? `<section class="sect"><div class="shead"><h2>Exams and quizzes</h2></div><div class="exl">${l.map(x => { const n = D.daysBetween(td, x.k.date); return `<a href="${lbase(x.l)}/day/${x.k.date}" style="--c:${ink(x.c?.color)}"><span class="exd"><small>${Dt.fmt(x.k.date, { month: 'short' })}</small><b>${+x.k.date.slice(8)}</b></span><span class="grow"><b>${esc(x.k.title)}</b><small>${esc(x.c?.name || '')}</small></span><em>${n == 0 ? 'Today' : n == 1 ? 'Tomorrow' : `${n} days`}</em></a>`; }).join('')}</div></section>` : '';
}
export const allTasks = () => st().loads.flatMap(l => l.tasks.map(k => ({ k, l, c: l.courses.find(c => c.id == k.course) })));
const allBooks = () => st().topics.flatMap(t => t.books.map(b => ({ b, t })));

export default function studying(sec) {
  const skip = [];
  const draw = () => {
    const td = Dt.today(), l = pickLoad(), bs = allBooks(), now = bs.filter(x => x.b.status == 'reading'), next = bs.filter(x => x.b.status == 'next'), done = bs.filter(x => x.b.status == 'done').sort((a, b) => String(b.b.finished || '').localeCompare(String(a.b.finished || '')));
    const others = st().loads.filter(x => x != l), ts = st().topics, going = [...(l ? l.courses.map(c => So.resolve(`co:${l.id}:${c.id}`)) : []), ...now.map(x => So.resolve(`bk:${x.t.id}:${x.b.id}`)), ...ts.filter(t => t.wk).map(t => So.resolve(`tp:${t.id}`))];
    const own = ts.map(t => { const open = t.tasks.filter(k => !k.done), last = (t.log || []).at(-1), q = (t.log || []).filter(x => x.kind == 'question' && !x.answer).length;
      return `<div class="card own"><a class="ownh" href="${tbase}/${t.id}"><b>${esc(t.name)}</b><small>${[plural(t.books.length, 'book'), (t.log || []).length ? plural(t.log.length, 'journal entry') : '', q ? plural(q, 'open question') : ''].filter(Boolean).join(' · ')}</small>${ic('right')}</a>${last ? `<p class="ownl">${esc(last.text)}</p>` : ''}${open.slice(0, 3).map(k => taskRow(k, { key: `tt:${t.id}:${k.id}`, when: dueText(k) })).join('')}${open.length > 3 ? `<a class="morel" href="${tbase}/${t.id}">${open.length - 3} more</a>` : ''}${t.wk || !t.books.some(b => b.status == 'reading') ? aimRow(`tp:${t.id}`) : ''}</div>`; }).join('');
    const side1 = hours(going.filter(Boolean)) + exams(allTasks()), side2 = `${reviewCard(allLog(), td, skip)}${done.length ? `<section class="sect"><div class="shead"><h2>Finished</h2><small>${plural(done.length, 'book')}</small><a class="shr" href="${tbase}">All</a></div>${shelf(done.slice(0, 9))}</section>` : ''}`;
    sec.innerHTML = `${l ? hero(l) : ''}${planStrip('study')}
<div class="${side1 || side2 ? 'cols' : 'nocols'}"><div class="c1">
<section class="sect" style="order:1"><div class="shead"><h2>Courses</h2><small>${l ? `${esc(l.name)}` : ''}</small>${l ? `<button class="shr" data-newcourse>${ic('plus')}Course</button>` : `<button class="shr" data-newload>${ic('plus')}Course load</button>`}</div>
${others.length ? `<div class="chips">${st().loads.map(x => `<button type="button" class="chip${x == l ? ' on' : ''}" data-load="${x.id}">${esc(x.name)}<small>${day(x.start)} – ${day(x.end)}</small></button>`).join('')}</div>` : ''}
${l?.courses.length ? `<div class="crsg">${l.courses.map(c => courseCard(l, c)).join('')}</div>` : `<div class="empty"><b>${l ? 'What are you taking?' : 'No course load yet'}</b><p>${l ? 'Add each course with its days, times and professor. Paste the syllabus and every due date lands on the planner.' : 'A course load is a semester: its dates and its courses.'}</p><button class="p" ${l ? 'data-newcourse' : 'data-newload'}>${l ? 'Add a course' : 'Add a course load'}</button></div>`}</section>
<section class="sect" style="order:2"><div class="shead"><h2>Reading</h2><small>${now.length ? plural(now.length, 'book') : ''}</small><button class="shr" data-newbook>${ic('plus')}Book</button></div>
${now.length ? `<div class="bkg">${now.map(bookCard).join('')}</div>` : `<div class="empty"><b>${next.length ? 'Ready for the next one?' : 'What are you reading?'}</b><p>${next.length ? 'Start a book below and it moves up here.' : 'Add a book with its pages. Give it a finish date and the planner works out how far to read each time.'}</p>${next.length ? '' : '<button class="p" data-newbook>Add a book</button>'}</div>`}
${next.length ? `<h3 class="sub3">Up next</h3><div class="nxb">${next.map(({ b, t }) => `<div class="nxr" style="--k:${coverOf(b)}"><a href="${bhref(t, b)}">${cover(b, 'xs')}<span><b>${esc(b.title)}</b><small>${esc([b.author || t.name, b.pages ? plural(b.pages, 'page') : ''].filter(Boolean).join(' · '))}</small></span></a><button type="button" class="sm" data-start="${t.id}:${b.id}">Start</button></div>`).join('')}</div>` : ''}</section>
<section class="sect" style="order:4"><div class="shead"><h2>Personal</h2><button class="shr" data-newtopic>${ic('plus')}Topic</button></div>${own ? `<div class="owng">${own}</div>` : `<div class="empty"><b>Learning something else?</b><p>A topic holds its books, what’s left to do and a journal of what you learn.</p><button class="p" data-newtopic>Add a topic</button></div>`}</section></div>
${side1 || side2 ? `<div class="c2"><div style="order:3">${side1}</div><div style="order:5">${side2}</div></div>` : ''}</div>`;
  };
  const again = () => { if (!sec.isConnected) { removeEventListener('hubstudy', again); off(); return; } draw(); }, off = D.onChange(() => { if (!sec.isConnected) again(); });
  addEventListener('hubstudy', again);
  reviewClicks(sec, allLog, skip, draw);
  sec.addEventListener('click', e => {
    const q = s => e.target.closest(s), l = pickLoad(); let x;
    if (q('[data-editload]')) return loadSheet(l);
    if (q('[data-newload]')) return loadSheet();
    if (q('[data-newcourse]')) return courseSheet(l, null, draw);
    if ((x = q('[data-syl]'))) return syllabusSheet(l, l.courses.find(c => c.id == x.dataset.syl), draw);
    if (q('[data-newtopic]')) return newTopic();
    if (q('[data-newbook]')) return newBook(draw);
    if ((x = q('[data-load]'))) { cache.set('stload', x.dataset.load); return draw(); }
    if ((x = q('[data-read]'))) { const [t, b] = pick(x.dataset.read); return readSheet(t, b, draw); }
    if ((x = q('[data-start]'))) { const [, b] = pick(x.dataset.start); b.status = 'reading'; b.started ||= Dt.today(); save(); draw(); toast('Moved to Reading.', ['Set times', () => aimSheet(`bk:${x.dataset.start}`, draw)]); return; }
    taskClicks(e, draw);
  });
  draw();
}
const pick = k => { const [a, b] = k.split(':'), t = st().topics.find(x => x.id == a); return [t, t?.books.find(x => x.id == b)]; };
// Ticks and edits for tasks from anywhere in Study
export function taskClicks(e, draw) {
  const tg = e.target.closest('[data-tg]'), te = e.target.closest('[data-te]'), id = tg?.dataset.tg || te?.dataset.te; if (!id) return false;
  for (const l of st().loads) { const k = l.tasks.find(x => x.id == id); if (k) { if (tg) { toggle(k); save(); draw(); } else taskSheet(l, k, draw); return true; } }
  for (const t of st().topics) { const k = t.tasks.find(x => x.id == id); if (k) { if (tg) { toggle(k); save(); draw(); } else taskSheet(null, k, { draw, remove: y => { t.tasks = t.tasks.filter(z => z.id != y.id); } }); return true; } }
  return false;
}

export function newBook(after, topic) {
  const ts = st().topics;
  sheet('Add a book', `<label class="fl">Title<input class="t" name="title" required autocomplete="off" autocapitalize="words"></label>
<div class="two"><label class="fl">Author <small>(optional)</small><input class="t" name="author" autocomplete="off" autocapitalize="words"></label><label class="fl">Pages <small>(optional)</small><input class="t" name="pages" inputmode="numeric" autocomplete="off"></label></div>
<div class="fl">Where it goes<div class="picks">${[['reading', 'Reading now'], ['next', 'Up next']].map(([k, n], i) => `<label><input type="radio" name="status" value="${k}"${i ? '' : ' checked'}><span>${n}</span></label>`).join('')}</div></div>
${topic ? '' : `<label class="fl">Topic<select name="topic">${ts.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}<option value="">New topic…</option></select></label><label class="fl newt"${ts.length ? ' hidden' : ''}>New topic<input class="t" name="tname" value="${ts.length ? '' : 'Reading'}" autocapitalize="words"></label>`}`, f => {
    const title = f.title.value.trim(), pages = parseInt(f.pages.value); if (!title) return false;
    let t = topic || ts.find(x => x.id == f.topic.value);
    if (!t) { t = { id: uid(), name: f.tname.value.trim() || 'Reading', books: [], tasks: [], log: [] }; ts.push(t); }
    const s = f.status.value, b = { id: uid(), title, author: f.author.value.trim(), status: s, ...(pages > 0 ? { pages } : {}), ...(s == 'reading' ? { started: Dt.today() } : {}) };
    t.books.push(b); save(); after();
    if (s == 'reading') toast('Added.', ['Set times', () => aimSheet(`bk:${t.id}:${b.id}`, after)]);
  }, 'Add').addEventListener('change', e => { if (e.target.name == 'topic') e.currentTarget.querySelector('.newt').hidden = !!e.target.value; });
}

// ---------- one book ----------
const PH = { note: 'What stood out?', quote: 'A line worth keeping, word for word.', question: 'Something to look into.', word: 'The word on the first line, its meaning below.' };
export function bookPage(sec, tid, bid) {
  let kind = 'note';
  const t = st().topics.find(x => x.id == tid), get = () => t?.books.find(x => x.id == bid);
  if (!get()) { sec.innerHTML = '<a class="back" href="#study">‹ Studying</a><h1>Book not found</h1><p class="mut">It may have been removed.</p>'; return; }
  const draw = () => {
    const b = get(); if (!b) { location.hash = '#study'; return; }
    const td = Dt.today(), g = So.bookGoal(t, b), pc = U.pace(b, td), key = `bk:${t.id}:${b.id}`, it = So.resolve(key), left = Math.max(0, (b.pages || 0) - (b.page || 0)), ss = [...(b.sessions || [])].sort((x, y) => y.date.localeCompare(x.date)), es = (t.log || []).filter(x => x.book == b.id).reverse();
    const days = Array.from({ length: 28 }, (_, i) => Dt.addDays(td, i - 27)), per = days.map(d => (b.sessions || []).filter(s => s.date == d).reduce((n, s) => n + Math.max(0, s.to - s.from), 0)), max = Math.max(10, ...per), read = per.reduce((a, x) => a + x, 0);
    sec.innerHTML = `<a class="back" href="#study">‹ Studying</a>
<header class="bkhead" style="--k:${coverOf(b)}">${cover(b, 'lg')}<div class="grow"><a class="eyebrow" href="${tbase}/${t.id}">${esc(t.name)}</a><h1>${esc(b.title)}</h1>${b.author ? `<p class="bka">${esc(b.author)}</p>` : ''}
<div class="vt" role="group" aria-label="Status">${STATUS.map(([k, n]) => `<button type="button" class="btn${b.status == k ? ' on' : ''}" data-st="${k}" aria-pressed="${b.status == k}">${n}</button>`).join('')}</div>
${b.pages ? `${bookBar(b)}<p class="bkp"><b>p. ${b.page || 0}</b> of ${b.pages}${left ? ` · ${left} to go` : ''}</p>` : ''}
<div class="acts">${b.status == 'done' ? '' : '<button class="p" data-read>Log pages</button>'}<button data-aim="${key}">${ic('clock')}Times and aim</button><button data-edit>Edit</button></div></div></header>
<div class="tiles">${b.status == 'done' ? `<div class="tile"><b>${stars(b.rating) || '–'}</b><span>Your rating</span></div><div class="tile"><b class="sm">${b.finished ? day(b.finished, { month: 'short', day: 'numeric', year: 'numeric' }) : '–'}</b><span>Finished</span></div>`
      : `<button type="button" class="tile${g && !g.late ? ' hl' : ''}" data-aim="${key}"><b${g ? '' : ' class="sm"'}>${g ? (g.late ? 'Pick a new date' : `p. ${g.to(td)}`) : 'Set a date'}</b><span>${g ? (g.late ? `Was to finish by ${day(b.by)}` : 'Read to, today') : 'Finish by'}</span></button><div class="tile"><b>${g ? Math.ceil(g.per) : pc ? Math.round(pc.perDay * 10) / 10 : '–'}</b><span>${g ? `Pages a ${g.planned ? 'session' : 'day'} for ${day(b.by)}` : 'Pages a day lately'}</span></div>`}
<div class="tile"><b class="sm">${b.status == 'done' ? (b.started ? day(b.started, { month: 'short', day: 'numeric', year: 'numeric' }) : '–') : pc?.eta ? day(pc.eta) : '–'}</b><span>${b.status == 'done' ? 'Started' : 'Done, at your pace'}</span></div><div class="tile"><b>${D.dur(So.weekMins(it, td))}</b><span>Planned this week${it.wk ? ` of ${D.dur(it.wk)}` : ''}</span></div></div>
<div class="cols"><div class="c1"><section class="sect" style="order:2"><div class="shead"><h2>Notes</h2><small>${es.length ? `${es.length} in the ${esc(t.name)} journal` : ''}</small></div>
<form class="card jadd" data-note><div class="jkinds">${U.JKINDS.map(([v, nm]) => `<label><input type="radio" name="kind" value="${v}"${v == kind ? ' checked' : ''}><span>${nm}</span></label>`).join('')}</div><textarea name="text" rows="3" placeholder="${PH[kind]}" aria-label="Note"></textarea><div class="addrow"><input class="t pg" name="page" inputmode="numeric" placeholder="Page" aria-label="Page"><span class="grow"></span><button class="p">Save</button></div></form>
${es.length ? `<ol class="jl">${es.map(x => entryHtml(x, t)).join('')}</ol>` : '<p class="mut">What you write about this book shows up here and in its topic’s journal.</p>'}</section></div>
<div class="c2"><section class="sect" style="order:1"><div class="shead"><h2>Pages read</h2><small>${read ? `${read} in four weeks` : 'last four weeks'}</small></div><div class="card brs">${read ? `<div class="bars" role="img" aria-label="Pages read each day for four weeks">${per.map((n, i) => `<i class="${days[i] == td ? 'td' : ''}" style="--h:${n / max * 100}%" title="${day(days[i], { weekday: 'short', month: 'short', day: 'numeric' })}: ${n ? plural(n, 'page') : 'none'}">${n && n == max ? `<b>${n}</b>` : ''}</i>`).join('')}</div><div class="barx">${[0, 7, 14, 21].map(i => `<span>${day(days[i])}</span>`).join('')}</div>` : '<p class="mut">Log pages after you read and they add up here.</p>'}
${ss.length ? `<div class="rdlog">${ss.slice(0, 6).map(s => `<div class="row"><span>${rel(s.date).replace(/^./, c => c.toUpperCase())}</span><small>pp. ${s.from}–${s.to}</small><b>${s.to - s.from}</b></div>`).join('')}</div>${ss.length > 6 ? '<button type="button" class="morel" data-edit>Every session</button>' : ''}` : ''}</div>
${b.notes ? `<div class="shead"><h2>About it</h2></div><div class="card"><p class="bkn">${esc(b.notes)}</p></div>` : ''}</section></div></div>`;
  };
  const again = () => { if (!sec.isConnected) return removeEventListener('hubstudy', again); draw(); }; addEventListener('hubstudy', again);
  sec.addEventListener('click', e => {
    const q = s => e.target.closest(s), b = get(); let x; if (!b) return;
    if (q('[data-read]')) return readSheet(t, b, draw);
    if (q('[data-edit]')) return bookSheet(t, b, draw);
    if ((x = q('[data-st]'))) { setStatus(b, x.dataset.st); save(); draw(); return; }
    if ((x = q('[data-je]'))) { const y = t.log.find(z => z.id == x.dataset.je); if (y) entrySheet(t, y, draw); return; }
    if ((x = q('[data-jans]'))) { const y = t.log.find(z => z.id == x.dataset.jans); if (y) entrySheet(t, y, draw); }
  });
  sec.addEventListener('change', e => { if (e.target.name == 'kind') { kind = e.target.value; $('[data-note] textarea', sec).placeholder = PH[kind]; } });
  sec.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, text = f.text.value.trim(); if (!text) { f.text.focus(); return; }
    const y = { id: uid(), date: Dt.today(), text, book: bid, ...(f.kind.value != 'note' ? { kind: f.kind.value } : {}), ...(f.page.value.trim() ? { page: f.page.value.trim() } : {}) };
    (t.log ||= []).push(y); t.log.sort((a, b) => a.date.localeCompare(b.date)); save(); draw();
  });
  draw();
}
export function setStatus(b, s) { b.status = s; if (s == 'reading') b.started ||= Dt.today(); if (s == 'done') b.finished ||= Dt.today(); }
