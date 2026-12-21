// Journal: journals kept on a rhythm. Each journal has one template that says what an entry needs:
// readings (a chapter of the Bible or of a book, with thoughts on it), prayers of a stated kind, and
// the journal text itself, about a stated topic and broken into sections. Lives in the synced blob as S.j:
//   journals: [{ id, name, color, created,
//                cadence: daily | days | weekly | monthly, days: [0-6, Mon=0],       // days = only on these weekdays
//                readings: [{ id, kind: bible | book, book, start, count, chapters, prompt, set }],
//                prayers:  [{ id, kind, prompt }],
//                topic, sections: [{ id, title, prompt }],
//                entries:  [{ id, date, at, done, doneAt,
//                             readings: [{ id, kind, book, from, to, thoughts }],     // id = the template part's id
//                             prayers:  [{ id, kind, text }],
//                             sections: [{ id, title, text }] }] }]
// Where a reading is up to is worked out from the finished entries (the latest one written after `set`,
// the time its place was last changed by hand), so nothing has to be kept in step.
// All fields are optional for old data; entries keep their own copy of part titles so they still read
// the same after the template changes.
import * as state from './state.js';
import { configured, cache } from './db.js';
import * as Dt from './dates.js';
import { BOOKS } from './worship.js';
import { $, $$, esc, toast, toTop } from './util.js';

const base = '#journal';
const COLORS = ['#7A5A80', '#2F6B5E', '#B8573A', '#45607C', '#B07D22', '#5E7F4F', '#A84865', '#8A6A3F'];
const CADENCES = [['daily', 'Every day'], ['days', 'Certain days'], ['weekly', 'Once a week'], ['monthly', 'Once a month']];
const PRAYERS = ['Adoration', 'Confession', 'Thanksgiving', 'Supplication', 'Intercession', 'Lament', 'Praise', 'Petition'];
const uid = () => crypto.randomUUID();
const save = () => state.save();
const plural = (n, w) => `${n} ${n == 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's'}`;
const clone = v => JSON.parse(JSON.stringify(v));
const dow = d => (Dt.parse(d).getDay() + 6) % 7;
const longDate = d => Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = d => Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });

export function setup() {
  const S = state.S;
  if (S.j) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  S.j = { journals: [] };
  save(); return true;
}
const list = () => state.S.j.journals;
const byId = id => list().find(j => j.id == id);
const entries = j => (j.entries ||= []);
const entryOn = (j, d) => entries(j).find(e => e.date == d);

// ---------- cadence ----------
export const cadText = j => j.cadence == 'days' ? ((j.days || []).length ? [...j.days].sort().map(i => Dt.DOW[i]).join(', ') : 'No days chosen') : (CADENCES.find(c => c[0] == j.cadence) || CADENCES[0])[1];
const periodOf = (j, d) => j.cadence == 'weekly' ? Dt.mondayOf(d) : j.cadence == 'monthly' ? d.slice(0, 7) : d;
const prevPeriod = (j, p) => j.cadence == 'weekly' ? Dt.addDays(p, -7) : j.cadence == 'monthly' ? Dt.addMonths(p, -1) : Dt.addDays(p, -1);
const periodWord = j => j.cadence == 'weekly' ? 'week' : j.cadence == 'monthly' ? 'month' : 'day';
const scheduled = (j, d) => j.cadence != 'days' || (j.days || []).includes(dow(d));
// The entry that counts for d's day, week or month: a finished one if there is one
const forPeriod = (j, d) => { const p = periodOf(j, d), es = entries(j).filter(e => periodOf(j, e.date) == p); return es.find(e => e.done) || es.find(e => e.date == d) || es[0]; };
// done | draft | due | off, for the period that d falls in
export function status(j, d) {
  const e = forPeriod(j, d);
  if (e?.done) return 'done';
  if (e) return 'draft';
  return scheduled(j, d) ? 'due' : 'off';
}
export function streak(j, td = Dt.today()) {
  const doneP = new Set(entries(j).filter(e => e.done).map(e => periodOf(j, e.date)));
  let p = periodOf(j, td), n = 0;
  if (!doneP.has(p)) p = prevPeriod(j, p);
  for (let guard = 0; guard < 1500; guard++) {
    if (j.cadence == 'days' && !scheduled(j, p)) { p = prevPeriod(j, p); continue; }
    if (!doneP.has(p)) break;
    n++; p = prevPeriod(j, p);
  }
  return n;
}
// How many journals still need writing today (for Home)
export const dueToday = (td = Dt.today()) => (state.S.j?.journals || []).filter(j => ['due', 'draft'].includes(status(j, td)));

// ---------- readings: where each is up to ----------
const bibleCh = b => BOOKS.find(x => x[0] == b)?.[1] || 1;
const nextBook = b => BOOKS[(BOOKS.findIndex(x => x[0] == b) + 1) % BOOKS.length][0];
const span = (r, book, from) => {
  const n = Math.max(1, +r.count || 1);
  let to = from + n - 1;
  if (r.kind == 'bible') to = Math.min(to, bibleCh(book));
  else if (+r.chapters) to = Math.min(to, Math.max(from, +r.chapters));
  return { book, from, to };
};
export function nextOf(j, r) {
  let last = null;
  for (const e of entries(j)) {
    if (!e.done || (e.at || 0) <= (r.set || 0)) continue;
    const x = (e.readings || []).find(x => x.id == r.id && x.book && +x.from);
    if (x && (!last || (e.at || 0) >= last.at)) last = { at: e.at || 0, ...x };
  }
  if (!last) return span(r, r.book || (r.kind == 'bible' ? 'Genesis' : ''), Math.max(1, +r.start || 1));
  const to = +last.to || +last.from;
  if (r.kind == 'bible' && BOOKS.some(b => b[0] == last.book)) return to >= bibleCh(last.book) ? span(r, nextBook(last.book), 1) : span(r, last.book, to + 1);
  const nx = span(r, last.book, to + 1);
  if (+r.chapters && to >= +r.chapters) nx.finished = true;
  return nx;
}
const chs = x => `${x.from}${+x.to && +x.to != +x.from ? '–' + x.to : ''}`;
const refText = x => !x?.book ? '' : (BOOKS.some(b => b[0] == x.book) && bibleCh(x.book) == 1) || !+x.from ? x.book : BOOKS.some(b => b[0] == x.book) ? `${x.book} ${chs(x)}` : `${x.book}, ch. ${chs(x)}`;
const esvLink = x => `https://www.esv.org/${encodeURIComponent(`${x.book} ${x.from}${+x.to && +x.to != +x.from ? '-' + x.to : ''}`).replace(/%20/g, '+')}/`;
const isBible = x => x.kind == 'bible' || BOOKS.some(b => b[0] == x.book);

// The parts an entry is made of: what the template asks for now, plus anything an older entry
// has that the template no longer asks for (so nothing written is ever hidden).
function parts(j, e) {
  const sec = (j.sections || []).length ? j.sections : [{ id: 'text', title: 'Entry', prompt: '' }];
  const extra = (k, tl) => (e?.[k] || []).filter(x => !tl.some(t => t.id == x.id));
  return {
    readings: [...(j.readings || []), ...extra('readings', j.readings || [])],
    prayers: [...(j.prayers || []), ...extra('prayers', j.prayers || [])],
    sections: [...sec, ...extra('sections', sec)],
  };
}
const filled = s => String(s || '').trim().length > 0;
const excerpt = e => { const s = [...(e.sections || []), ...(e.prayers || [])].map(x => x.text).find(filled) || (e.readings || []).map(x => x.thoughts).find(filled) || ''; return s.length > 140 ? s.slice(0, 137).trimEnd() + '…' : s; };
const words = e => [...(e.sections || []).map(x => x.text), ...(e.prayers || []).map(x => x.text), ...(e.readings || []).map(x => x.thoughts)].join(' ').split(/\s+/).filter(Boolean).length;

// ---------- routes ----------
// #journal · #journal/new · #journal/j/<id> · #journal/j/<id>/edit · #journal/e/<id>/<date>[/edit] · #journal/history[/<yyyy-mm>[/<date>]]
export default function journal(el, [sub, a, b, c]) {
  const tab = sub == 'history' ? 'history' : 'journals';
  el.innerHTML = `<div class="subnav">${[['journals', 'Journals', base], ['history', 'History', `${base}/history`]].map(([k, n, h]) => `<a href="${h}" class="${k == tab ? 'on' : ''}">${n}</a>`).join('')}</div><div class="sec"></div>`;
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = '<h1>Journal</h1><p class="mut loading">Syncing…</p>'; return; }
  if (sub == 'history') return history(sec, /^\d{4}-\d{2}$/.test(a || '') ? a : Dt.today().slice(0, 7), Dt.isDate(b) ? b : null);
  if (sub == 'new') return templateEditor(sec, null);
  if (sub == 'j' && byId(a)) return b == 'edit' ? templateEditor(sec, byId(a)) : journalPage(sec, byId(a));
  if (sub == 'e' && byId(a) && Dt.isDate(b)) {
    const j = byId(a);
    if (c == 'edit' || !entryOn(j, b)) return entryForm(sec, j, b);
    return entryView(sec, j, b);
  }
  return home(sec);
}

// ---------- the list of journals ----------
const stamp = (j, st, d) => {
  const e = forPeriod(j, d), other = e && e.date != d ? ` ${shortDate(e.date).split(',')[0]}` : '';
  return st == 'done' ? `<span class="jst done">✓ Written${other}</span>` : st == 'draft' ? '<span class="jst draft">Draft</span>' : st == 'due' ? `<span class="jst due">Due ${j.cadence == 'weekly' ? 'this week' : j.cadence == 'monthly' ? 'this month' : 'today'}</span>` : '<span class="jst off">Not today</span>';
};
function home(sec) {
  const td = Dt.today(), js = list();
  const card = j => {
    const st = status(j, td), e = forPeriod(j, td), n = streak(j, td);
    const act = st == 'done' ? `<a class="btn sm" href="${base}/e/${j.id}/${e.date}">Read</a>` : st == 'draft' ? `<a class="btn sm p" href="${base}/e/${j.id}/${e.date}/edit">Keep writing</a>` : st == 'due' ? `<a class="btn sm p" href="${base}/e/${j.id}/${td}/edit">Write</a>` : `<a class="btn sm" href="${base}/e/${j.id}/${td}/edit">Write anyway</a>`;
    const what = [plural((j.readings || []).length, 'reading'), plural((j.prayers || []).length, 'prayer'), plural(Math.max(1, (j.sections || []).length), 'section')].join(' · ');
    return `<div class="jcard" style="--c:${esc(j.color || COLORS[0])}"><a class="jcm" href="${base}/j/${j.id}"><span class="kick">${esc(cadText(j))}</span><b>${esc(j.name || 'Untitled journal')}</b><small>${what}${j.topic ? ` · <i>${esc(j.topic.length > 70 ? j.topic.slice(0, 67) + '…' : j.topic)}</i>` : ''}</small></a>
<div class="jca">${stamp(j, st, td)}${n ? `<span class="jstreak">${plural(n, periodWord(j))} in a row</span>` : ''}${act}</div></div>`;
  };
  sec.innerHTML = `<span class="eyebrow">${Dt.fmt(td, { weekday: 'long', month: 'long', day: 'numeric' })}</span><div class="hrow"><h1>Journal</h1><a class="btn sm" href="${base}/new">+ New journal</a></div>
${js.length ? `<div class="jlist">${js.map(card).join('')}</div>` : `<div class="card restday"><p><b>No journals yet.</b><br>A journal has a rhythm and a template: what to read, what to pray, and what to write about.</p><p style="margin-top:12px"><a class="btn p" href="${base}/new">+ New journal</a></p></div>`}
${js.length ? `<p class="mut small">Each journal's template sets what an entry needs. Open a journal to change it, or see every day's entries under <a href="${base}/history">History</a>.</p>` : ''}`;
}

// ---------- one journal ----------
function journalPage(sec, j) {
  const td = Dt.today(), st = status(j, td), cur = forPeriod(j, td), es = [...entries(j)].sort((a, b) => b.date.localeCompare(a.date)), n = streak(j, td);
  const nxt = (j.readings || []).map(r => ({ r, nx: nextOf(j, r) }));
  const act = st == 'done' ? `<a class="btn" href="${base}/e/${j.id}/${cur.date}">Read this ${periodWord(j)}'s entry</a>` : st == 'draft' ? `<a class="btn p" href="${base}/e/${j.id}/${cur.date}/edit">Keep writing</a>` : `<a class="btn p" href="${base}/e/${j.id}/${td}/edit">Write today's entry</a>`;
  sec.innerHTML = `<span class="eyebrow"><a href="${base}">Journals</a> · ${esc(cadText(j))}</span><div class="hrow"><h1 style="--acc:${esc(j.color || COLORS[0])}"><em>${esc(j.name || 'Untitled journal')}</em></h1><a class="btn sm" href="${base}/j/${j.id}/edit">Edit template</a></div>
<div class="jnow">${stamp(j, st, td)}${n ? `<span class="jstreak">${plural(n, periodWord(j))} in a row</span>` : ''}<span class="jstreak">${plural(es.filter(e => e.done).length, 'entry')}</span><span class="jgo">${act}</span></div>
<div class="cols"><div class="c1"><section style="order:2"><h2>Entries</h2>
${es.length ? `<div class="card jents">${es.map(e => `<a class="jent" href="${base}/e/${j.id}/${e.date}"><span class="jed">${shortDate(e.date)}${e.date.slice(0, 4) != td.slice(0, 4) ? ', ' + e.date.slice(0, 4) : ''}</span><span class="jex">${esc(excerpt(e)) || '<i class="mut">Nothing written yet</i>'}<small>${(e.readings || []).map(refText).filter(Boolean).map(esc).join(' · ')}${(e.prayers || []).length ? `${(e.readings || []).length ? ' · ' : ''}${(e.prayers || []).map(p => esc(p.kind || 'Prayer')).join(', ')}` : ''}</small></span>${e.done ? '<span class="jst done">✓</span>' : '<span class="jst draft">Draft</span>'}</a>`).join('')}</div>` : '<div class="card"><p class="mut">No entries yet.</p></div>'}
<form class="jother"><label class="fl">Write for another day<input class="t" type="date" name="d" max="${td}" value="${Dt.addDays(td, -1)}" required></label><button type="submit">Open</button></form></section></div>
<div class="c2"><section style="order:1"><h2>The template</h2><div class="card jtpl">
${nxt.length ? `<div class="jtr"><span class="kick">Reading</span>${nxt.map(({ r, nx }) => `<p><b>${esc(refText(nx) || r.book || 'Reading')}</b> <small class="mut">next · ${r.kind == 'bible' ? 'Bible' : 'Book'}, ${plural(Math.max(1, +r.count || 1), 'chapter')} each time${nx.finished ? ' · the book is finished, choose the next one' : ''}</small></p>`).join('')}</div>` : ''}
${(j.prayers || []).length ? `<div class="jtr"><span class="kick">Prayer</span>${j.prayers.map(p => `<p><b>${esc(p.kind)}</b>${p.prompt ? ` <small class="mut">${esc(p.prompt)}</small>` : ''}</p>`).join('')}</div>` : ''}
<div class="jtr"><span class="kick">Journal</span>${j.topic ? `<p class="jtopic">${esc(j.topic)}</p>` : ''}${parts(j).sections.map(s => `<p><b>${esc(s.title)}</b>${s.prompt ? ` <small class="mut">${esc(s.prompt)}</small>` : ''}</p>`).join('')}</div>
</div></section></div></div>`;
  $('.jother', sec).addEventListener('submit', e => { e.preventDefault(); const d = e.target.d.value; if (Dt.isDate(d)) location.hash = `${base}/e/${j.id}/${d}${entryOn(j, d) ? '' : '/edit'}`; });
}

// ---------- the template editor ----------
const swatches = col => `<div class="swatches">${COLORS.map(x => `<label style="--c:${x}"><input type="radio" name="color" value="${x}"${x == col ? ' checked' : ''}><span></span></label>`).join('')}</div>`;
const bookSel = (name, v) => `<select name="${name}" aria-label="Book of the Bible">${BOOKS.map(([b]) => `<option${b == v ? ' selected' : ''}>${b}</option>`).join('')}</select>`;
function templateEditor(sec, orig) {
  const t = orig ? clone(orig) : { id: uid(), name: '', color: COLORS[list().length % COLORS.length], cadence: 'daily', days: [], readings: [], prayers: [], topic: '', sections: [{ id: uid(), title: '', prompt: '' }], entries: [] };
  // show each reading at its next chapter, which is what you'd change to move it
  for (const r of t.readings) { const nx = orig ? nextOf(orig, r) : { book: r.book, from: r.start }; r.book = nx.book; r.start = nx.from; }
  const back = orig ? `${base}/j/${orig.id}` : base;
  const draw = () => {
    sec.innerHTML = `<span class="eyebrow"><a href="${base}">Journals</a> · ${orig ? 'Edit template' : 'New journal'}</span><h1>${orig ? `<em>${esc(orig.name)}</em>` : 'A new <em>journal</em>'}</h1>
<form class="jedit" novalidate>
<div class="card jeb"><label class="fl">Name<input class="t" name="name" value="${esc(t.name)}" placeholder="Morning devotions" required></label>
<div class="fl">Color${swatches(t.color)}</div>
<div class="fl">How often<div class="radios">${CADENCES.map(([k, n]) => `<label><input type="radio" name="cad" value="${k}"${t.cadence == k ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
<div class="radios jdays"${t.cadence == 'days' ? '' : ' hidden'}>${Dt.DOW.map((d, i) => `<label><input type="checkbox" name="dw" value="${i}"${(t.days || []).includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>
<small class="mut">${t.cadence == 'weekly' ? 'One entry any day of the week (Monday to Sunday).' : t.cadence == 'monthly' ? 'One entry any day of the month.' : 'Readings move on one step with every finished entry.'}</small></div></div>

<h2>Readings <small>a chapter of the Bible or of a book, with your thoughts on it</small></h2>
${t.readings.map((r, i) => `<div class="card jeb jpart" data-i="${i}"><div class="jebh"><span class="kick">Reading ${i + 1}</span><button type="button" class="sm ghostb" data-rm="readings" data-i="${i}">Remove</button></div>
<div class="jgrid"><label class="fl">From<select name="rk${i}" data-redraw><option value="bible"${r.kind == 'bible' ? ' selected' : ''}>The Bible</option><option value="book"${r.kind == 'book' ? ' selected' : ''}>A book</option></select></label>
<label class="fl jwide">${r.kind == 'bible' ? 'Book of the Bible' : 'Book title'}${r.kind == 'bible' ? bookSel(`rb${i}`, r.book || 'Genesis') : `<input class="t" name="rb${i}" value="${esc(r.book || '')}" placeholder="Title">`}</label>
<label class="fl">${orig?.readings?.some(x => x.id == r.id) ? 'Next chapter' : 'Start at chapter'}<input class="t" type="number" min="1" inputmode="numeric" name="rs${i}" value="${esc(r.start || 1)}"></label>
<label class="fl">Chapters each time<input class="t" type="number" min="1" max="50" inputmode="numeric" name="rc${i}" value="${esc(r.count || 1)}"></label>
${r.kind == 'book' ? `<label class="fl">Chapters in the book <small>optional</small><input class="t" type="number" min="1" inputmode="numeric" name="rn${i}" value="${esc(r.chapters || '')}"></label>` : ''}</div>
<label class="fl">Thoughts prompt <small>optional</small><input class="t" name="rp${i}" value="${esc(r.prompt || '')}" placeholder="What does it say about God? What should I do?"></label></div>`).join('')}
<button type="button" class="more" data-add="readings">+ Add a reading</button>

<h2>Prayer <small>the kind of prayer to write each time</small></h2>
${t.prayers.map((p, i) => `<div class="card jeb jpart"><div class="jebh"><span class="kick">Prayer ${i + 1}</span><button type="button" class="sm ghostb" data-rm="prayers" data-i="${i}">Remove</button></div>
<div class="jgrid"><label class="fl">Kind of prayer<input class="t" name="pk${i}" list="jpkinds" value="${esc(p.kind || '')}" placeholder="Thanksgiving"></label>
<label class="fl jwide">Guidance <small>optional</small><input class="t" name="pp${i}" value="${esc(p.prompt || '')}" placeholder="For family, church, and the week ahead"></label></div></div>`).join('')}
<datalist id="jpkinds">${PRAYERS.map(k => `<option value="${k}">`).join('')}</datalist>
<button type="button" class="more" data-add="prayers">+ Add a prayer</button>

<h2>Journal text <small>what it is about, in sections to fill out</small></h2>
<div class="card jeb"><label class="fl">What the entry is about<textarea name="topic" rows="2" placeholder="How God is at work in my life this week">${esc(t.topic || '')}</textarea></label></div>
${t.sections.map((s, i) => `<div class="card jeb jpart"><div class="jebh"><span class="kick">Section ${i + 1}</span><span>${i ? `<button type="button" class="sm ghostb" data-up="${i}" aria-label="Move up">↑</button>` : ''}<button type="button" class="sm ghostb" data-rm="sections" data-i="${i}">Remove</button></span></div>
<div class="jgrid"><label class="fl">Heading<input class="t" name="sh${i}" value="${esc(s.title || '')}" placeholder="Gratitude"></label>
<label class="fl jwide">What to write <small>optional</small><input class="t" name="sp${i}" value="${esc(s.prompt || '')}" placeholder="Three things I'm thankful for"></label></div></div>`).join('')}
<button type="button" class="more" data-add="sections">+ Add a section</button>

<div class="actions jact"><button class="p" type="submit">${orig ? 'Save template' : 'Create journal'}</button><a class="btn" href="${back}">Cancel</a>${orig ? '<button type="button" class="danger" data-deljournal>Delete journal</button>' : ''}</div>
</form>`;
  };
  const f = () => $('.jedit', sec);
  // read the form back into t, so adding or removing a part keeps what was typed
  const collect = () => {
    const F = f(), v = n => F.elements[n]?.value ?? '';
    t.name = v('name').trim(); t.color = F.querySelector('[name=color]:checked')?.value || t.color;
    t.cadence = F.querySelector('[name=cad]:checked')?.value || 'daily';
    t.days = $$('[name=dw]:checked', F).map(x => +x.value);
    t.readings.forEach((r, i) => {
      r.kind = v(`rk${i}`) || r.kind; r.book = v(`rb${i}`).trim(); r.start = Math.max(1, parseInt(v(`rs${i}`)) || 1); r.count = Math.max(1, parseInt(v(`rc${i}`)) || 1);
      if (r.kind == 'book') { const n = parseInt(v(`rn${i}`)); if (n > 0) r.chapters = n; else delete r.chapters; } else delete r.chapters;
      if (r.kind == 'bible' && !BOOKS.some(b => b[0] == r.book)) r.book = 'Genesis';
      const p = v(`rp${i}`).trim(); if (p) r.prompt = p; else delete r.prompt;
    });
    t.prayers.forEach((p, i) => { p.kind = v(`pk${i}`).trim(); const g = v(`pp${i}`).trim(); if (g) p.prompt = g; else delete p.prompt; });
    t.topic = v('topic').trim();
    t.sections.forEach((s, i) => { s.title = v(`sh${i}`).trim(); s.prompt = v(`sp${i}`).trim(); });
  };
  sec.addEventListener('change', e => {
    if (e.target.name == 'cad') { collect(); draw(); return; }
    if (e.target.matches('[data-redraw]')) {
      collect();
      const r = t.readings[+e.target.name.slice(2)];
      if (r) { r.book = r.kind == 'bible' ? 'Genesis' : ''; r.start = 1; }
      draw();
    }
  });
  sec.addEventListener('click', e => {
    const add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]'), up = e.target.closest('[data-up]');
    if (add) {
      collect();
      const k = add.dataset.add;
      t[k].push(k == 'readings' ? { id: uid(), kind: 'bible', book: 'Genesis', start: 1, count: 1 } : k == 'prayers' ? { id: uid(), kind: '' } : { id: uid(), title: '', prompt: '' });
      draw();
      $$('.jpart', sec).filter(p => p.querySelector(`[data-rm="${k}"]`)).at(-1)?.querySelector('input,select')?.focus();
      return;
    }
    if (rm) { collect(); t[rm.dataset.rm].splice(+rm.dataset.i, 1); draw(); return; }
    if (up) { collect(); const i = +up.dataset.up; [t.sections[i - 1], t.sections[i]] = [t.sections[i], t.sections[i - 1]]; draw(); return; }
    if (e.target.closest('[data-deljournal]')) {
      const n = entries(orig).length;
      if (!confirm(`Delete “${orig.name}”${n ? ` and its ${plural(n, 'entry')}` : ''}? Backups (at the bottom of any page) can bring it back.`)) return;
      state.S.j.journals = list().filter(x => x.id != orig.id); save(); toast('Journal deleted');
      location.hash = base;
    }
  });
  sec.addEventListener('submit', e => {
    e.preventDefault(); collect();
    if (!t.name) { toast('Give the journal a name.'); f().elements.name.focus(); return; }
    if (t.cadence == 'days' && !t.days.length) { toast('Pick the days to write.'); return; }
    if (t.readings.some(r => !r.book)) { toast('Each reading needs a book.'); return; }
    if (t.prayers.some(p => !p.kind)) { toast('Say what kind of prayer each one is.'); return; }
    t.sections = t.sections.filter(s => s.title || s.prompt);
    t.sections.forEach(s => { s.title ||= 'Notes'; if (!s.prompt) delete s.prompt; });
    // a reading whose next chapter was changed by hand starts again from there
    for (const r of t.readings) {
      const o = orig?.readings?.find(x => x.id == r.id), nx = o ? nextOf(orig, o) : null;
      if (!o) r.set = Date.now();
      else if (nx.book != r.book || nx.from != r.start || o.kind != r.kind) r.set = Date.now();
      else { r.book = o.book; r.start = o.start; if (o.set) r.set = o.set; else delete r.set; }
    }
    if (orig) {
      // keep everything else the journal holds (entries, fields added later) as it is
      const { entries: _e, ...rest } = t;
      Object.assign(orig, rest);
      for (const k of ['chapters', 'prompt']) orig.readings.forEach(r => { if (r[k] == null) delete r[k]; });
    } else { t.created = Dt.today(); list().push(t); }
    save(); toast(orig ? 'Template saved' : 'Journal created');
    location.hash = `${base}/j/${t.id}`;
  });
  draw();
}

// ---------- writing an entry ----------
const draftKey = (j, d) => `${j.id}/${d}`;
const drafts = () => cache.get('jdraft', {});
function entryForm(sec, j, d) {
  const td = Dt.today(), old = entryOn(j, d), P = parts(j, old), back = old ? `${base}/e/${j.id}/${d}` : `${base}/j/${j.id}`;
  const got = (k, id) => (old?.[k] || []).find(x => x.id == id);
  const sib = forPeriod(j, d);
  sec.innerHTML = `<span class="eyebrow"><a href="${base}/j/${j.id}">${esc(j.name)}</a> · ${esc(cadText(j))}</span>
<h1 class="jdh">${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}${d > td ? ' · ahead of time' : ''}</small></h1>
${sib && sib.date != d && sib.done ? `<p class="notice">This ${periodWord(j)} already has an entry, from ${shortDate(sib.date)}. <a href="${base}/e/${j.id}/${sib.date}">Read it</a></p>` : ''}
<form class="jform" novalidate style="--acc:${esc(j.color || COLORS[0])}">
${P.readings.length ? `<h2>Reading</h2>${P.readings.map(r => {
    const x = got('readings', r.id) || nextOf(j, r), bib = isBible({ kind: r.kind, book: x.book });
    return `<div class="card jsheet" data-part><div class="jrh"><span class="kick">${bib ? 'Bible' : 'Book'}</span>
${r.kind == 'bible' ? bookSel(`rb-${r.id}`, x.book) : `<input class="t jbk" name="rb-${r.id}" value="${esc(x.book || '')}" aria-label="Book" placeholder="Book" data-need>`}
<span class="jch"><label class="mut small">ch.</label><input class="t" type="number" min="1" inputmode="numeric" name="rf-${r.id}" value="${esc(x.from || '')}" aria-label="From chapter" data-need><span>–</span><input class="t" type="number" min="1" inputmode="numeric" name="rt-${r.id}" value="${esc(x.to || x.from || '')}" aria-label="To chapter"></span>
${bib ? `<a class="btn sm jopen" target="_blank" rel="noopener" href="${esvLink(x)}" data-esv="${r.id}">Read ↗</a>` : ''}</div>
${x.finished ? `<p class="mut small">You've reached the end of ${esc(x.book)}. Change the book here or in the template.</p>` : ''}
<label class="fl">Thoughts<textarea name="rn-${r.id}" rows="4" placeholder="${esc(r.prompt || 'What stood out to you?')}" data-need>${esc(got('readings', r.id)?.thoughts || '')}</textarea></label></div>`;
  }).join('')}` : ''}
${P.prayers.length ? `<h2>Prayer</h2>${P.prayers.map(p => `<div class="card jsheet" data-part><label class="fl"><span class="jpk">${esc(p.kind || 'Prayer')}</span>${p.prompt ? `<small class="jpg">${esc(p.prompt)}</small>` : ''}<textarea name="p-${p.id}" rows="6" placeholder="Write the prayer…" data-need>${esc(got('prayers', p.id)?.text || '')}</textarea></label></div>`).join('')}` : ''}
<h2>Journal</h2>${j.topic ? `<p class="jtopic">${esc(j.topic)}</p>` : ''}
${P.sections.map(s => `<div class="card jsheet" data-part><label class="fl"><span class="jpk">${esc(s.title)}</span>${s.prompt ? `<small class="jpg">${esc(s.prompt)}</small>` : ''}<textarea name="s-${s.id}" rows="6" data-need>${esc(got('sections', s.id)?.text || '')}</textarea></label></div>`).join('')}
<div class="actions jact"><button class="p" type="submit">${old?.done ? 'Save entry' : 'Finish entry'}</button><button type="button" data-draft>${old?.done ? 'Mark as draft' : 'Save draft'}</button><a class="btn" href="${back}" data-cancel>Cancel</a>${old ? '<button type="button" class="danger" data-delentry>Delete</button>' : ''}</div>
<p class="mut small jhint">Finishing needs every part filled in. A draft can be finished later; what you type is also kept on this device until you save.</p>
</form>`;
  const F = $('.jform', sec), key = draftKey(j, d);
  // bring back anything typed here earlier and not saved
  const kept = drafts()[key];
  if (kept && (!old || kept.t > (old.savedAt || old.at || 0))) {
    let n = 0;
    for (const [k, v] of Object.entries(kept.v || {})) { const x = F.elements[k]; if (x && x.value != v) { x.value = v; n++; } }
    if (n) toast('Brought back what you were writing.');
  }
  let tm;
  const keep = () => { clearTimeout(tm); tm = setTimeout(() => { const v = {}; for (const x of F.elements) if (x.name) v[x.name] = x.value; const all = drafts(); all[key] = { t: Date.now(), v }; cache.set('jdraft', all); }, 400); };
  const forget = () => { clearTimeout(tm); const all = drafts(); delete all[key]; cache.set('jdraft', all); };
  F.addEventListener('input', e => {
    keep();
    e.target.closest('[data-part]')?.classList.remove('miss');
    const id = e.target.name?.slice(3), a = id && F.querySelector(`[data-esv="${CSS.escape(id)}"]`);
    if (a) { const x = { book: F.elements[`rb-${id}`].value, from: F.elements[`rf-${id}`].value, to: F.elements[`rt-${id}`].value }; a.href = esvLink(x); }
  });
  const write = done => {
    if (done) {
      const miss = $$('[data-need]', F).filter(x => !filled(x.value));
      $$('[data-part]', F).forEach(p => p.classList.toggle('miss', miss.some(x => p.contains(x))));
      if (miss.length) { const n = new Set(miss.map(x => x.closest('[data-part]'))).size; toast(`${plural(n, 'part')} still to fill in.`); miss[0].focus(); return; }
    }
    const v = n => F.elements[n]?.value ?? '';
    const e = {
      date: d, done, readings: P.readings.map(r => { const from = parseInt(v(`rf-${r.id}`)) || null, to = Math.max(from || 0, parseInt(v(`rt-${r.id}`)) || 0) || from; return { id: r.id, kind: r.kind || 'book', book: v(`rb-${r.id}`).trim(), from, to, thoughts: v(`rn-${r.id}`).trim() }; }),
      prayers: P.prayers.map(p => ({ id: p.id, kind: p.kind || 'Prayer', text: v(`p-${p.id}`).trim() })),
      sections: P.sections.map(s => ({ id: s.id, title: s.title, text: v(`s-${s.id}`).trim() })),
      savedAt: Date.now(),
    };
    if (done && !old?.doneAt) e.doneAt = new Date().toISOString();
    if (!done) e.doneAt = null;
    if (old) Object.assign(old, e); else entries(j).push({ id: uid(), at: Date.now(), ...e });
    save(); forget();
    toast(done ? (old?.done ? 'Entry saved' : 'Entry finished') : 'Draft saved');
    location.hash = done ? `${base}/e/${j.id}/${d}` : `${base}/j/${j.id}`;
  };
  F.addEventListener('submit', e => { e.preventDefault(); write(true); });
  F.addEventListener('click', e => {
    if (e.target.closest('[data-draft]')) write(false);
    if (e.target.closest('[data-cancel]')) forget();
    if (e.target.closest('[data-delentry]')) {
      if (!confirm('Delete this entry?')) return;
      j.entries = entries(j).filter(x => x !== old); save(); forget(); toast('Entry deleted');
      location.hash = `${base}/j/${j.id}`;
    }
  });
}

// ---------- reading an entry ----------
function entryView(sec, j, d) {
  const e = entryOn(j, d), es = [...entries(j)].sort((a, b) => a.date.localeCompare(b.date)), i = es.indexOf(e), prev = es[i - 1], next = es[i + 1];
  const para = s => esc(s).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('') || '<p class="mut"><i>Not written</i></p>';
  sec.innerHTML = `<span class="eyebrow"><a href="${base}/j/${j.id}">${esc(j.name)}</a> · ${e.done ? `<span class="jst done">✓ Finished</span>` : '<span class="jst draft">Draft</span>'}</span>
<div class="calhead jvh"><a class="btn icon" ${prev ? `href="${base}/e/${j.id}/${prev.date}"` : 'aria-disabled="true"'} aria-label="Earlier entry">‹</a><h1>${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })} · ${plural(words(e), 'word')}</small></h1><a class="btn icon" ${next ? `href="${base}/e/${j.id}/${next.date}"` : 'aria-disabled="true"'} aria-label="Later entry">›</a></div>
<article class="jread" style="--acc:${esc(j.color || COLORS[0])}">
${(e.readings || []).length ? `<h2>Reading</h2>${e.readings.map(r => `<div class="jrr"><span class="kick">${isBible(r) ? 'Bible' : 'Book'}</span><h3>${isBible(r) && r.book ? `<a href="${esvLink(r)}" target="_blank" rel="noopener">${esc(refText(r))}</a>` : esc(refText(r) || 'Reading')}</h3>${para(r.thoughts)}</div>`).join('')}` : ''}
${(e.prayers || []).length ? `<h2>Prayer</h2>${e.prayers.map(p => `<div class="jrr jpray"><span class="kick">${esc(p.kind || 'Prayer')}</span>${para(p.text)}</div>`).join('')}` : ''}
${(e.sections || []).length ? `<h2>Journal</h2>${j.topic ? `<p class="jtopic">${esc(j.topic)}</p>` : ''}${e.sections.map(s => `<div class="jrr"><h3>${esc(s.title)}</h3>${para(s.text)}</div>`).join('')}` : ''}
</article>
<div class="actions jact"><a class="btn p" href="${base}/e/${j.id}/${d}/edit">${e.done ? 'Edit' : 'Keep writing'}</a><a class="btn" href="${base}/history/${d.slice(0, 7)}/${d}">See this day</a></div>`;
}

// ---------- history: a month of days, and what was written on each ----------
function history(sec, m, sel) {
  const td = Dt.today(), js = list();
  sel ||= td.slice(0, 7) == m ? td : null;
  const first = m + '-01', start = Dt.mondayOf(first), last = Dt.addDays(Dt.addMonths(m, 1) + '-01', -1);
  const days = []; for (let d = start; d <= last || days.length % 7; d = Dt.addDays(d, 1)) days.push(d);
  const on = new Map();
  for (const j of js) for (const e of entries(j)) { if (e.date < start || e.date > days.at(-1)) continue; if (!on.has(e.date)) on.set(e.date, []); on.get(e.date).push({ j, e }); }
  const cell = d => {
    const xs = on.get(d) || [];
    const pills = xs.map(({ j, e }) => `<span class="pill jpill${e.done ? '' : ' jdraft'}" style="--c:${esc(j.color || COLORS[0])}" title="${esc(j.name)}${e.done ? '' : ' (draft)'}">${e.done ? '✓ ' : ''}${esc(j.name)}</span>`).join('');
    return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}${d == sel ? ' picked' : ''}" href="${base}/history/${m}/${d}" aria-label="${Dt.fmt(d, { month: 'long', day: 'numeric' })}: ${xs.length ? xs.map(x => esc(x.j.name)).join(', ') : 'nothing written'}"><span class="dn">${+d.slice(8)}</span>${pills}</a>`;
  };
  const inMonth = [...on.entries()].filter(([d]) => d.slice(0, 7) == m).flatMap(([, xs]) => xs).filter(x => x.e.done);
  const perJ = js.map(j => ({ j, n: inMonth.filter(x => x.j == j).length }));
  const dayPanel = d => {
    if (!d) return `<section style="order:2"><h2>A day</h2><div class="card"><p class="mut">Tap a day to see what was written.</p></div></section>`;
    const rows = js.map(j => {
      const e = entryOn(j, d), p = forPeriod(j, d);
      if (e) return `<a class="jent" href="${base}/e/${j.id}/${d}" style="--c:${esc(j.color || COLORS[0])}"><span class="jex"><b>${esc(j.name)}</b>${esc(excerpt(e)) ? `<small>${esc(excerpt(e))}</small>` : ''}</span>${e.done ? '<span class="jst done">✓ Written</span>' : '<span class="jst draft">Draft</span>'}</a>`;
      if (p?.done) return `<a class="jent" href="${base}/e/${j.id}/${p.date}" style="--c:${esc(j.color || COLORS[0])}"><span class="jex"><b>${esc(j.name)}</b><small>Written ${shortDate(p.date)} for the ${periodWord(j)}</small></span><span class="jst done">✓</span></a>`;
      if (!scheduled(j, d) || d > td || (j.created && d < j.created)) return '';
      return `<div class="jent" style="--c:${esc(j.color || COLORS[0])}"><span class="jex"><b>${esc(j.name)}</b><small>Not written</small></span><a class="btn sm" href="${base}/e/${j.id}/${d}/edit">Write</a></div>`;
    }).join('');
    return `<section style="order:2"><h2>${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><div class="card jents">${rows || '<p class="mut">Nothing to write this day.</p>'}</div></section>`;
  };
  sec.innerHTML = `<h1>Journal <em>history</em></h1>
<div class="cols"><div class="c1"><section style="order:1">
<div class="calhead"><a class="btn icon" href="${base}/history/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h2>${Dt.monthName(m)}</h2><a class="btn icon" href="${base}/history/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${base}/history/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal jcal">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(cell).join('')}</div>
${js.length ? `<p class="legend">${perJ.map(({ j, n }) => `<a href="${base}/j/${j.id}"><i class="cdot" style="--c:${esc(j.color || COLORS[0])}"></i>${esc(j.name)} <small class="mut">${n}</small></a>`).join('')}</p>` : `<p class="mut">No journals yet. <a href="${base}/new">Start one</a>.</p>`}
<p class="mut small">Each mark is an entry: solid when finished, faded while it's a draft. The number by each journal is how many entries were finished this month.</p>
</section></div><div class="c2">${dayPanel(sel)}</div></div>`;
}
