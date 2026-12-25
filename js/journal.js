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
//                             prayers:  [{ id, kind, text, ans, how }],              // optional: ans = the day it was answered, how
//                             sections: [{ id, title, text }] }] }]
// Where a reading is up to is worked out from the finished entries (the latest one written after `set`,
// the time its place was last changed by hand), so nothing has to be kept in step.
// All fields are optional for old data; entries keep their own copy of part titles so they still read
// the same after the template changes.
import * as state from './state.js';
import { configured, cache } from './db.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as Bi from './bible.js';
import { BOOKS } from './bible.js';
import { planChip, planStrip } from './plansheet.js';
import { grow } from './worship.js';
import { $, $$, esc, toast, sheet, ink, COLORS } from './util.js';
import { ic } from './icons.js';

const base = '#journal';
const CADENCES = [['daily', 'Every day'], ['days', 'Certain days'], ['weekly', 'Once a week'], ['monthly', 'Once a month']];
const PRAYERS = ['Adoration', 'Confession', 'Thanksgiving', 'Supplication', 'Intercession', 'Lament', 'Praise', 'Petition'];
const uid = () => crypto.randomUUID();
const save = () => { state.save(); D.emit(); };
const col = j => ink(j.color || COLORS[4]);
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
// The first and last day of the stretch an entry covers, for a weekly or monthly journal (null for a daily one)
export function periodDays(j, d) {
  if (j.cadence == 'weekly') { const m = Dt.mondayOf(d); return [m, Dt.addDays(m, 6)]; }
  if (j.cadence == 'monthly') { const m = d.slice(0, 7); return [m + '-01', Dt.addDays(Dt.addMonths(m, 1) + '-01', -1)]; }
  return null;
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
// #journal · #journal/prayers · #journal/new · #journal/j/<id> · #journal/j/<id>/edit · #journal/e/<id>/<date>[/edit] · #journal/history[/<yyyy-mm>[/<date>]]
export default function journal(el, [sub, a, b, c]) {
  el.innerHTML = `<div class="sec"></div>`;
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = '<h1>Journal</h1><p class="mut loading">Syncing…</p>'; return; }
  if (sub == 'history') return history(sec, /^\d{4}-\d{2}$/.test(a || '') ? a : Dt.today().slice(0, 7), Dt.isDate(b) ? b : null);
  if (sub == 'prayers') return prayers(sec);
  if (sub == 'new') return templateEditor(sec, null);
  if (sub == 'j' && byId(a)) return b == 'edit' ? templateEditor(sec, byId(a)) : journalPage(sec, byId(a));
  if (sub == 'e' && byId(a) && Dt.isDate(b)) {
    const j = byId(a);
    if (c == 'edit' || !entryOn(j, b)) return entryForm(sec, j, b);
    return entryView(sec, j, b);
  }
  return home(sec);
}

// ---------- shared pieces ----------
const stamp = (j, st, d) => {
  const e = forPeriod(j, d), other = e && e.date != d ? ` ${Dt.fmt(e.date, { weekday: 'short' })}` : '';
  return st == 'done' ? `<span class="jst done">${ic('check')}Written${other}</span>` : st == 'draft' ? '<span class="jst draft">Draft started</span>' : st == 'due' ? `<span class="jst due">${j.cadence == 'weekly' ? 'This week' : j.cadence == 'monthly' ? 'This month' : 'Today'}</span>` : '<span class="jst">Not today</span>';
};
const all = () => list().flatMap(j => entries(j).map(e => ({ j, e }))).sort((a, b) => b.e.date.localeCompare(a.e.date) || (b.e.at || 0) - (a.e.at || 0));
const refs = e => [...(e.readings || []).map(refText), ...(e.prayers || []).map(p => p.kind || 'Prayer')].filter(Boolean).map(esc).join(', ');
const when = d => D.relShort(d).replace(/^./, c => c.toUpperCase());
// The last n times it was due, oldest first: written or not
function lately(j, td, n) {
  const out = []; let p = periodOf(j, td);
  for (let i = 0; out.length < n && i < 400; i++, p = prevPeriod(j, p)) {
    if (j.cadence == 'days' && !scheduled(j, p)) continue;
    const e = entries(j).find(e => e.done && periodOf(j, e.date) == p); out.unshift({ p, e, now: p == periodOf(j, td), before: j.created && p < periodOf(j, j.created) });
  }
  return out;
}
const dots = (j, td, n = 14) => { const l = lately(j, td, n); return `<span class="jdots" role="img" aria-label="${l.filter(x => x.e).length} of the last ${l.length} written">${l.map(x => `<i class="${x.e ? 'on' : ''}${x.now ? ' now' : ''}${x.before && !x.e ? ' pre' : ''}" title="${j.cadence == 'monthly' ? Dt.monthName(x.p) : j.cadence == 'weekly' ? `Week of ${Dt.fmt(x.p, { month: 'short', day: 'numeric' })}` : shortDate(x.p)}${x.e ? '' : x.now ? ', not yet' : ', missed'}"></i>`).join('')}</span>`; };
// One entry in a list: its day, which journal, how it starts
const entryRow = ({ j, e }, opt = {}) => `<a class="fdi" href="${base}/e/${j.id}/${e.date}" style="--c:${col(j)}"><span class="fdd"><b>${+e.date.slice(8)}</b><small>${Dt.fmt(e.date, { month: 'short' })}</small></span><span class="fdb">${opt.plain ? '' : `<small class="fdj">${esc(j.name)}${e.done ? '' : ', draft'}</small>`}<span class="srf">${opt.q ? hit(e, opt.q) : esc(excerpt(e)) || 'Nothing written yet'}</span><small>${opt.plain ? `${Dt.fmt(e.date, { weekday: 'long' })}${e.done ? '' : ', draft'}${refs(e) ? `, ${refs(e)}` : ''}` : refs(e)}</small></span></a>`;
const writeLink = (j, td) => { const st = status(j, td), e = forPeriod(j, td); return st == 'done' ? [`${base}/e/${j.id}/${e.date}`, 'Read'] : st == 'draft' ? [`${base}/e/${j.id}/${e.date}/edit`, 'Keep writing'] : [`${base}/e/${j.id}/${td}/edit`, st == 'due' ? 'Write' : 'Write anyway']; };

// ---------- the front page: what to write, your journals, and what you've written ----------
function home(sec) {
  const td = Dt.today(), js = list(), es = all(), done = es.filter(x => x.e.done), due = js.filter(j => ['due', 'draft'].includes(status(j, td)));
  const days = Array.from({ length: 28 }, (_, i) => Dt.addDays(td, i - 27)), per = days.map(d => es.filter(x => x.e.date == d).reduce((n, x) => n + words(x.e), 0)), max = Math.max(60, ...per);
  const what = j => [...(j.readings || []).map(r => refText(nextOf(j, r)) || r.book), ...(j.prayers || []).map(p => p.kind), ...(j.sections || []).map(s => s.title)].filter(Boolean);
  const card = j => {
    const st = status(j, td), n = streak(j, td), [href, act] = writeLink(j, td);
    return `<article class="crs" style="--c:${col(j)}"><a class="crh" href="${base}/j/${j.id}"><b>${esc(j.name || 'Untitled journal')}</b>${n > 1 ? `<em>${n}<small>${periodWord(j)}s in a row</small></em>` : ''}<span>${esc(cadText(j))}</span></a>
<div class="crb">${j.topic ? `<p class="stdesc">${esc(j.topic)}</p>` : ''}<p class="jwhat">${what(j).map(x => `<span>${esc(x)}</span>`).join('')}</p>${dots(j, td)}
<div class="jca">${stamp(j, st, td)}<span class="grow"></span>${['due', 'draft'].includes(st) ? planChip(`jr:${j.id}`) : ''}<a class="btn sm${['due', 'draft'].includes(st) ? ' p' : ''}" href="${href}">${act}</a></div></div></article>`;
  };
  // the same day a month, a few months or years ago; otherwise something from a while back
  const then = [1, 3, 6, 12, 24, 36, 48, 60].map(m => { const mo = Dt.addMonths(td.slice(0, 7), -m) + td.slice(7), x = done.find(x => x.e.date == mo); return x && { x, t: m < 12 ? `${plural(m, 'month')} ago` : `${plural(m / 12, 'year')} ago` }; }).filter(Boolean);
  const old = then.length ? [] : done.filter(x => x.e.date < Dt.addDays(td, -10) && filled(excerpt(x.e))); let oi = Math.floor(Math.random() * old.length);
  const back = () => (then.length ? then.slice(0, 2).map(({ x, t }) => `<p class="lbt">${t}</p>${entryRow(x)}`).join('') : `${entryRow(old[oi])}${old.length > 1 ? '<button class="sm" data-another>Show another</button>' : ''}`);
  const ps = es.flatMap(({ j, e }) => (e.prayers || []).filter(p => filled(p.text)).map(p => ({ j, e, p }))), open = ps.filter(x => !x.p.ans).slice(0, 3);
  sec.innerHTML = js.length ? `<section class="phero"><div class="phh"><div><small>${Dt.fmt(td, { weekday: 'long', month: 'long', day: 'numeric' })}</small><h1>${due.length ? `${due.length} to write` : 'All written for today'}</h1><p>${due.map(j => esc(j.name)).join(', ') || 'Nothing else is due.'}</p></div>
<div class="pha">${due.length ? `<a class="btn" href="${writeLink(due[0], td)[0]}">${writeLink(due[0], td)[1]}${due.length > 1 ? ` ${esc(due[0].name)}` : ''}</a>` : ''}<a class="btn" href="${base}/new">New journal</a></div></div>
<div class="pwks" aria-label="Words written each day for four weeks">${days.map((d, i) => `<a href="${base}/history/${d.slice(0, 7)}/${d}" class="${d == td ? 'now' : ''}" title="${shortDate(d)}: ${per[i] ? plural(per[i], 'word') : 'nothing written'}"><i style="height:${per[i] ? Math.max(14, per[i] / max * 100) : 6}%">${per[i] ? '<b style="height:100%"></b>' : ''}</i></a>`).join('')}</div>
<div class="phn"><span><b>${per.filter(Boolean).length}</b>of the last 28 days</span><span><b>${per.reduce((a, n) => a + n, 0).toLocaleString()}</b>words in four weeks</span><a href="${base}/history"><b>${done.length}</b><span>${done.length == 1 ? 'entry' : 'entries'} in all</span></a></div></section>${planStrip('journal')}${leftover().map(({ j, d }) => `<p class="notice"><span>What you typed in ${esc(j.name)} ${D.relMid(d)} isn’t saved yet.</span><a class="btn sm" href="${base}/e/${j.id}/${d}/edit">Keep writing</a></p>`).join('')}
<div class="cols"><div class="c1"><section class="sect" style="order:1"><div class="shead"><h2>Journals</h2></div><div class="crsg">${js.map(card).join('')}</div></section>
<section class="sect" style="order:3"><div class="shead"><h2>Lately</h2>${es.length > 6 ? `<a class="shr" href="${base}/history">History</a>` : ''}</div>${es.length ? `<div class="card fd">${es.slice(0, 6).map(x => entryRow(x)).join('')}</div>` : '<div class="empty"><b>Nothing written yet</b><p>What you write shows up here, newest first.</p></div>'}</section></div>
<div class="c2">${then.length || old.length ? `<section class="sect" style="order:4"><div class="shead"><h2>Looking back</h2></div><div class="card fd lbk">${back()}</div></section>` : ''}
${ps.length ? `<section class="sect" style="order:2"><div class="shead"><h2>Prayers</h2><a class="shr" href="${base}/prayers">All</a></div><div class="pryl">${open.map(x => prayerCard(x, true)).join('') || '<p class="mut">Every prayer here has been marked answered.</p>'}</div></section>` : ''}</div></div>`
    : `<div class="hrow"><h1>Journal</h1></div><div class="empty"><b>No journals yet</b><p>A journal has a rhythm and a template: what to read, what to pray, and what to write about.</p><a class="btn p" href="${base}/new">New journal</a></div>`;
  sec.addEventListener('click', e => { if (e.target.closest('[data-another]')) { oi = (oi + 1) % old.length; $('.lbk', sec).innerHTML = back(); } prayerClick(e, () => home(sec.isConnected ? fresh(sec) : sec)); });
}
// a clean copy of the page to draw on, without the last drawing's listeners
const fresh = sec => { const n = sec.cloneNode(false); sec.replaceWith(n); return n; };

// ---------- prayers: every one written, and which were answered ----------
const prayerCard = ({ j, e, p }, short, q = '') => `<article class="pry${p.ans ? ' on' : ''}" style="--c:${col(j)}"><header><b>${esc(p.kind || 'Prayer')}</b><a href="${base}/e/${j.id}/${e.date}">${when(e.date)}</a></header><p class="srf${short ? ' cut3' : ''}">${mark(esc(p.text), q).replace(/\n/g, '<br>')}</p>${p.ans ? `<p class="ansd">${ic('check')}<span>Answered ${D.relShort(p.ans)}${p.how ? `<br>${mark(esc(p.how), q)}` : ''}</span><button type="button" class="sm" data-ans="${j.id}|${e.id}|${p.id}">Edit</button></p>` : `<button type="button" class="sm" data-ans="${j.id}|${e.id}|${p.id}">Mark answered</button>`}</article>`;
function prayerClick(e, after) {
  const b = e.target.closest('[data-ans]'); if (!b) return;
  const [ji, ei, pi] = b.dataset.ans.split('|'), p = byId(ji)?.entries.find(x => x.id == ei)?.prayers.find(x => x.id == pi); if (!p) return;
  const f = sheet('Answered prayer', `<p class="srf cut3">${esc(p.text)}</p><label class="fl">When<input class="t" type="date" name="d" max="${Dt.today()}" value="${esc(p.ans || Dt.today())}"></label><label class="fl">How God answered <small>(optional)</small><textarea name="how" rows="3">${esc(p.how || '')}</textarea></label>${p.ans ? '<button type="button" class="danger" data-un>Not answered yet</button>' : ''}`, f => {
    p.ans = Dt.isDate(f.d.value) ? f.d.value : Dt.today(); const h = f.how.value.trim(); if (h) p.how = h; else delete p.how; save(); after();
  });
  f.querySelector('[data-un]')?.addEventListener('click', () => { delete p.ans; delete p.how; save(); f.closest('.sheetbg').remove(); after(); });
}
function prayers(sec) {
  let q = '', kind = '';
  const get = () => all().flatMap(({ j, e }) => (e.prayers || []).filter(p => filled(p.text)).map(p => ({ j, e, p })));
  const list = () => {
    const t = q.toLowerCase(), l = get().filter(x => (!kind || (kind == '*' ? x.p.ans : (x.p.kind || 'Prayer') == kind)) && (!t || [x.p.text, x.p.how, x.p.kind].some(y => String(y || '').toLowerCase().includes(t))));
    let m = ''; return l.map(x => { const mo = x.e.date.slice(0, 7), h = mo != m ? `<h3 class="sub3">${Dt.monthName(mo)}</h3>` : ''; m = mo; return h + prayerCard(x, false, q); }).join('') || `<p class="mut">${t ? `No prayer mentions “${esc(q)}”.` : 'None of this kind yet.'}</p>`;
  };
  const draw = () => {
    const ps = get(), kinds = [...new Set(ps.map(x => x.p.kind || 'Prayer'))], n = ps.filter(x => x.p.ans).length;
    sec.innerHTML = `<div class="phead"><div><h1>Prayers</h1><p>${ps.length ? `${plural(ps.length, 'prayer')} written${n ? `, ${n} marked answered` : ''}.` : 'Every prayer you write in a journal is kept here.'}</p></div></div>
${ps.length ? `<div class="jtools"><input class="t" type="search" data-q placeholder="Search your prayers" value="${esc(q)}" aria-label="Search your prayers" autocomplete="off"><div class="picks jkf">${[['', `All ${ps.length}`], ...kinds.map(k => [k, k]), ...(n ? [['*', `Answered ${n}`]] : [])].map(([v, t]) => `<button type="button" class="opt${v == kind ? ' on' : ''}" data-k="${esc(v)}">${esc(t)}</button>`).join('')}</div></div><div class="pryl pryg">${list()}</div>`
      : `<div class="empty"><b>No prayers yet</b><p>Give a journal a prayer to write each time, such as thanksgiving or intercession, and they collect here. Mark one answered to look back on it.</p><a class="btn p" href="${base}">Journals</a></div>`}`;
  };
  sec.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); $('.pryl', sec).innerHTML = list(); } });
  sec.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) { kind = b.dataset.k; draw(); } prayerClick(e, draw); });
  draw();
}

// ---------- one journal ----------
function journalPage(sec, j) {
  const td = Dt.today(), st = status(j, td), es = [...entries(j)].sort((a, b) => b.date.localeCompare(a.date)), n = streak(j, td), fin = es.filter(e => e.done), nxt = (j.readings || []).map(r => ({ r, nx: nextOf(j, r) })), [href, act] = writeLink(j, td), l = lately(j, td, j.cadence == 'monthly' ? 12 : j.cadence == 'weekly' ? 12 : 28);
  let lim = 14;
  const rows = () => es.slice(0, lim).map(e => entryRow({ j, e }, { plain: 1 })).join('') + (es.length > lim ? `<button type="button" class="morel" data-older>Older entries, ${es.length - lim} more</button>` : '');
  sec.innerHTML = `<a class="back" href="${base}">‹ Journals</a>
<header class="crshead" style="--c:${col(j)}"><div class="grow"><small>${esc(cadText(j))}</small><h1>${esc(j.name || 'Untitled journal')}</h1>${j.topic ? `<p>${esc(j.topic)}</p>` : ''}</div><div class="acts"><a class="btn" href="${href}">${st == 'done' ? `Read this ${periodWord(j)}’s entry` : st == 'draft' ? 'Keep writing' : 'Write today’s entry'}</a><a class="btn" href="${base}/j/${j.id}/edit">Edit template</a></div></header>
<div class="tiles"><div class="tile"><b>${n}</b><span>${periodWord(j).replace(/^./, c => c.toUpperCase())}s in a row</span></div><div class="tile"><b>${l.filter(x => x.e).length} <small>of ${l.length}</small></b><span>The last ${l.length} ${periodWord(j)}s</span></div><div class="tile"><b>${fin.length}</b><span>${fin.length == 1 ? 'Entry' : 'Entries'}</span></div><div class="tile"><b>${fin.reduce((a, e) => a + words(e), 0).toLocaleString()}</b><span>Words written</span></div></div>
<div class="cols"><div class="c1"><section class="sect" style="order:2"><div class="shead"><h2>Entries</h2></div>${es.length ? `<div class="card fd">${rows()}</div>` : '<div class="empty"><b>No entries yet</b><p>The first one starts it off.</p></div>'}</section></div>
<div class="c2"><section class="sect" style="order:1"><div class="shead"><h2>${j.cadence == 'monthly' ? 'The last year' : j.cadence == 'weekly' ? 'The last 12 weeks' : 'The last 4 weeks'}</h2></div><div class="card jdc" style="--c:${col(j)}">${dots(j, td, l.length)}<div class="jca">${stamp(j, st, td)}<span class="grow"></span>${planChip(`jr:${j.id}`)}</div></div></section>
<section class="sect" style="order:3"><div class="shead"><h2>What goes in it</h2></div><div class="card jtpl">
${nxt.map(({ r, nx }) => `<div class="jtr"><small>Reading</small><b>${esc(refText(nx) || r.book || 'Reading')}</b><p>${nx.finished ? 'The book is finished. Choose the next one in the template.' : `Next, ${plural(Math.max(1, +r.count || 1), 'chapter')} each time`}</p></div>`).join('')}
${(j.prayers || []).map(p => `<div class="jtr"><small>Prayer</small><b>${esc(p.kind)}</b>${p.prompt ? `<p>${esc(p.prompt)}</p>` : ''}</div>`).join('')}
${parts(j).sections.map(x => `<div class="jtr"><small>Journal</small><b>${esc(x.title)}</b>${x.prompt ? `<p>${esc(x.prompt)}</p>` : ''}</div>`).join('')}</div></section>
<section class="sect" style="order:4"><div class="shead"><h2>Another day</h2></div><form class="card jother"><input class="t" type="date" name="d" max="${td}" value="${Dt.addDays(td, -1)}" required aria-label="Day"><button type="submit">Open</button></form></section></div></div>`;
  $('.jother', sec).addEventListener('submit', e => { e.preventDefault(); const d = e.target.d.value; if (Dt.isDate(d)) location.hash = `${base}/e/${j.id}/${d}${entryOn(j, d) ? '' : '/edit'}`; });
  sec.addEventListener('click', e => { if (e.target.closest('[data-older]')) { lim += 30; $('.fd', sec).innerHTML = rows(); } });
}

// ---------- the template editor ----------
const swatches = c => `<div class="swatches">${COLORS.map(x => `<label style="--c:${x}"><input type="radio" name="color" value="${x}"${x == ink(c) ? ' checked' : ''}><span></span></label>`).join('')}</div>`;
const bookSel = (name, v) => `<select name="${name}" aria-label="Book of the Bible">${BOOKS.map(([b]) => `<option${b == v ? ' selected' : ''}>${b}</option>`).join('')}</select>`;
function templateEditor(sec, orig) {
  const t = orig ? clone(orig) : { id: uid(), name: '', color: COLORS[list().length % COLORS.length], cadence: 'daily', days: [], readings: [], prayers: [], topic: '', sections: [{ id: uid(), title: '', prompt: '' }], entries: [] };
  // show each reading at its next chapter, which is what you'd change to move it
  for (const r of t.readings) { const nx = orig ? nextOf(orig, r) : { book: r.book, from: r.start }; r.book = nx.book; r.start = nx.from; }
  const back = orig ? `${base}/j/${orig.id}` : base;
  const draw = () => {
    const part = (k, i, name, body) => `<div class="card jeb jpart"><div class="jebh"><b>${name}</b><span class="grow"></span>${k == 'sections' && i ? `<button type="button" class="icb" data-up="${i}" aria-label="Move up">${ic('up')}</button>` : ''}<button type="button" class="icb" data-rm="${k}" data-i="${i}" aria-label="Remove">${ic('x')}</button></div>${body}</div>`;
    sec.innerHTML = `<a class="back" href="${back}">‹ ${orig ? esc(orig.name) : 'Journals'}</a><h1>${orig ? 'Edit template' : 'New journal'}</h1>
<form class="jedit" novalidate>
<div class="card jeb"><label class="fl">Name<input class="t" name="name" value="${esc(t.name)}" placeholder="Morning devotions" required></label>
<div class="fl">Color${swatches(t.color)}</div>
<div class="fl">How often<div class="picks">${CADENCES.map(([k, n]) => `<label><input type="radio" name="cad" value="${k}"${t.cadence == k ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
<div class="dpick"${t.cadence == 'days' ? '' : ' hidden'}>${Dt.DOW.map((d, i) => `<label><input type="checkbox" name="dw" value="${i}"${(t.days || []).includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>
<p class="mut small">${t.cadence == 'weekly' ? 'One entry any day of the week (Monday to Sunday).' : t.cadence == 'monthly' ? 'One entry any day of the month.' : 'Readings move on one step with every finished entry.'}</p></div></div>

<div class="shead"><h2>Readings</h2><small>A chapter of the Bible or of a book, with your thoughts on it</small></div>
${t.readings.map((r, i) => part('readings', i, `Reading ${i + 1}`, `<div class="jgrid"><label class="fl">From<select name="rk${i}" data-redraw><option value="bible"${r.kind == 'bible' ? ' selected' : ''}>The Bible</option><option value="book"${r.kind == 'book' ? ' selected' : ''}>A book</option></select></label>
<label class="fl jwide">${r.kind == 'bible' ? 'Book of the Bible' : 'Book title'}${r.kind == 'bible' ? bookSel(`rb${i}`, r.book || 'Genesis') : `<input class="t" name="rb${i}" value="${esc(r.book || '')}" placeholder="Title">`}</label>
<label class="fl">${orig?.readings?.some(x => x.id == r.id) ? 'Next chapter' : 'Start at chapter'}<input class="t" type="number" min="1" inputmode="numeric" name="rs${i}" value="${esc(r.start || 1)}"></label>
<label class="fl">Chapters each time<input class="t" type="number" min="1" max="50" inputmode="numeric" name="rc${i}" value="${esc(r.count || 1)}"></label>
${r.kind == 'book' ? `<label class="fl">Chapters in the book <small>(optional)</small><input class="t" type="number" min="1" inputmode="numeric" name="rn${i}" value="${esc(r.chapters || '')}"></label>` : ''}</div>
<label class="fl">Thoughts prompt <small>(optional)</small><input class="t" name="rp${i}" value="${esc(r.prompt || '')}" placeholder="What does it say about God? What should I do?"></label>`)).join('')}
<button type="button" class="addb" data-add="readings">${ic('plus')}Add a reading</button>

<div class="shead"><h2>Prayer</h2><small>The kind of prayer to write each time</small></div>
${t.prayers.map((p, i) => part('prayers', i, `Prayer ${i + 1}`, `<div class="jgrid"><label class="fl">Kind of prayer<input class="t" name="pk${i}" list="jpkinds" value="${esc(p.kind || '')}" placeholder="Thanksgiving"></label>
<label class="fl jwide">Guidance <small>(optional)</small><input class="t" name="pp${i}" value="${esc(p.prompt || '')}" placeholder="For family, church, and the week ahead"></label></div>`)).join('')}
<datalist id="jpkinds">${PRAYERS.map(k => `<option value="${k}">`).join('')}</datalist>
<button type="button" class="addb" data-add="prayers">${ic('plus')}Add a prayer</button>

<div class="shead"><h2>Journal text</h2><small>What it is about, in sections to fill out</small></div>
<div class="card jeb"><label class="fl">What the entry is about<textarea name="topic" rows="2" placeholder="How God is at work in my life this week">${esc(t.topic || '')}</textarea></label></div>
${t.sections.map((x, i) => part('sections', i, `Section ${i + 1}`, `<div class="jgrid"><label class="fl">Heading<input class="t" name="sh${i}" value="${esc(x.title || '')}" placeholder="Gratitude"></label>
<label class="fl jwide">What to write <small>(optional)</small><input class="t" name="sp${i}" value="${esc(x.prompt || '')}" placeholder="Three things I'm thankful for"></label></div>`)).join('')}
<button type="button" class="addb" data-add="sections">${ic('plus')}Add a section</button>

<div class="acts jact"><button class="p" type="submit">${orig ? 'Save template' : 'Create journal'}</button><a class="btn" href="${back}">Cancel</a>${orig ? '<span class="grow"></span><button type="button" class="danger" data-deljournal>Delete journal</button>' : ''}</div>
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
      state.S.j.journals = list().filter(x => x.id != orig.id); save(); toast('Journal deleted.');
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
    save(); toast(orig ? 'Template saved.' : 'Journal created.', orig ? null : ['Set a time', () => { location.hash = `#planner/list/journal`; }]);
    location.hash = `${base}/j/${t.id}`;
  });
  draw();
}

// ---------- writing an entry ----------
// typed here and never saved: [{ j, d }]
const leftover = () => Object.entries(drafts()).map(([k, x]) => {
  const j = byId(k.slice(0, -11)), d = k.slice(-10), e = j && entryOn(j, d);
  return j && (!e || x.t > (e.savedAt || e.at || 0)) && Object.entries(x.v || {}).some(([n, v]) => !/^r[bft]-/.test(n) && filled(v)) ? { j, d } : null;
}).filter(Boolean);
const draftKey = (j, d) => `${j.id}/${d}`;
const drafts = () => cache.get('jdraft', {});
function entryForm(sec, j, d) {
  const td = Dt.today(), old = entryOn(j, d), P = parts(j, old), back = old ? `${base}/e/${j.id}/${d}` : `${base}/j/${j.id}`;
  const got = (k, id) => (old?.[k] || []).find(x => x.id == id);
  const sib = forPeriod(j, d);
  const area = (name, v, ph, label) => `<textarea name="${name}" rows="4" placeholder="${esc(ph)}" aria-label="${esc(label)}" data-need>${esc(v || '')}</textarea>`;
  const names = [];
  const box = (id, over, title, body) => { names.push([id, title]); return `<section class="jp" id="p-${id}" data-part><header><small>${over}</small><h2>${title}</h2></header>${body}</section>`; };
  const body = [
    ...P.readings.map(r => {
      const x = got('readings', r.id) || nextOf(j, r), bib = isBible({ kind: r.kind, book: x.book });
      return box(r.id, bib ? 'Bible reading' : 'Reading', `<span data-rt="${r.id}">${esc(refText(x) || r.book || 'Reading')}</span>`, `<div class="jrh">${r.kind == 'bible' ? bookSel(`rb-${r.id}`, x.book) : `<input class="t jbk" name="rb-${r.id}" value="${esc(x.book || '')}" aria-label="Book" placeholder="Book" data-need>`}
<span class="jch"><input class="t" type="number" min="1" inputmode="numeric" name="rf-${r.id}" value="${esc(x.from || '')}" aria-label="From chapter" data-need><span>to</span><input class="t" type="number" min="1" inputmode="numeric" name="rt-${r.id}" value="${esc(x.to || x.from || '')}" aria-label="To chapter"></span></div>
${x.finished ? `<p class="mut small">You've reached the end of ${esc(x.book)}. Change the book here or in the template.</p>` : ''}
${bib ? `<details class="jps" data-ps="${r.id}"><summary>${ic('worship')}Read it here</summary><div data-txt></div><a class="btn sm" target="_blank" rel="noopener" href="${esvLink(x)}" data-esv="${r.id}">Read it in the ESV</a></details>` : ''}
${area(`rn-${r.id}`, got('readings', r.id)?.thoughts, r.prompt || 'What stood out to you?', 'Thoughts')}`);
    }),
    ...P.prayers.map(p => box(p.id, 'Prayer', esc(p.kind || 'Prayer'), `${p.prompt ? `<p class="jpg">${esc(p.prompt)}</p>` : ''}${area(`p-${p.id}`, got('prayers', p.id)?.text, 'Write the prayer', p.kind || 'Prayer')}`)),
    ...P.sections.map((x, i) => box(x.id, !i && j.topic ? esc(j.topic) : 'Journal', esc(x.title), `${x.prompt ? `<p class="jpg">${esc(x.prompt)}</p>` : ''}${area(`s-${x.id}`, got('sections', x.id)?.text, 'Start writing', x.title)}`)),
  ].join('');
  sec.innerHTML = `<header class="rdtop"><a class="icb" href="${back}" aria-label="Close, and keep what you typed on this device">${ic('x')}</a><b class="rdname">${esc(j.name)}</b><span class="jprog"><span class="pbar"><i></i></span><small data-count></small></span>${Bi.sizeBtns()}</header>
<div class="jwrite" style="--acc:${col(j)};--fill:${col(j)};--onfill:#fff"><aside class="jnav"><h1>${Dt.fmt(d, { weekday: 'long' })}<small>${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}${d > td ? ', ahead of time' : ''}</small></h1><nav aria-label="Parts of this entry">${names.map(([id, n]) => `<a href="#p-${id}" data-go="${id}"><i></i>${n}</a>`).join('')}</nav><p class="mut small" data-kept></p></aside>
<form class="jform" novalidate>
${sib && sib.date != d && sib.done ? `<p class="notice"><span>This ${periodWord(j)} already has an entry, from ${shortDate(sib.date)}. <a href="${base}/e/${j.id}/${sib.date}">Read it</a></span></p>` : ''}${body}
<div class="acts jact"><button class="p" type="submit">${old?.done ? 'Save entry' : 'Finish entry'}</button><button type="button" data-draft>${old?.done ? 'Back to draft' : 'Save draft'}</button><a class="btn" href="${back}" data-cancel>Cancel</a>${old ? '<span class="grow"></span><button type="button" class="danger" data-delentry>Delete</button>' : ''}</div>
<p class="mut small jhint">Finishing needs every part filled in. A draft can be finished later, and what you type is kept on this device until you save or cancel.</p>
</form></div>`;
  const F = $('.jform', sec), key = draftKey(j, d);
  // bring back anything typed here earlier and not saved
  const kept = drafts()[key];
  if (kept && (!old || kept.t > (old.savedAt || old.at || 0))) {
    let n = 0;
    for (const [k, v] of Object.entries(kept.v || {})) { const x = F.elements[k]; if (x && x.value != v) { x.value = v; n++; } }
    if (n) toast('Brought back what you were writing.');
  }
  // which parts are filled in, and how much is written
  const count = () => {
    const ps = $$('[data-part]', F), ok = p => $$('[data-need]', p).every(x => filled(x.value)), n = ps.filter(ok).length, w = $$('textarea', F).map(x => x.value).join(' ').split(/\s+/).filter(Boolean).length;
    $('[data-count]', sec).textContent = `${n} of ${ps.length}, ${plural(w, 'word')}`; $('.jprog i', sec).style.width = n / ps.length * 100 + '%';
    ps.forEach(p => { p.classList.toggle('fin', ok(p)); $(`[data-go="${CSS.escape(p.id.slice(2))}"]`, sec)?.classList.toggle('on', ok(p)); });
  };
  count(); grow(sec);
  let tm;
  const keep = () => { clearTimeout(tm); tm = setTimeout(() => { const v = {}; for (const x of F.elements) if (x.name) v[x.name] = x.value; const all = drafts(); all[key] = { t: Date.now(), v }; cache.set('jdraft', all); $('[data-kept]', sec).textContent = 'Kept on this device'; }, 400); };
  const forget = () => { clearTimeout(tm); const all = drafts(); delete all[key]; cache.set('jdraft', all); };
  let typed = false;
  F.addEventListener('input', e => {
    typed = true; keep(); count();
    e.target.closest('[data-part]')?.classList.remove('miss');
    const id = /^r[bft]-/.test(e.target.name || '') && e.target.name.slice(3); if (!id) return;
    const x = passage(id), a = F.querySelector(`[data-esv="${CSS.escape(id)}"]`);
    $(`[data-rt="${CSS.escape(id)}"]`, F).textContent = refText(x) || 'Reading';
    if (a) { a.href = esvLink(x); const ps = a.closest('details'); if (ps.open) openText(ps); }
  });
  const passage = id => ({ book: F.elements[`rb-${id}`].value, from: F.elements[`rf-${id}`].value, to: Math.max(+F.elements[`rf-${id}`].value || 0, +F.elements[`rt-${id}`].value || 0) || '' });
  const openText = ps => { const x = passage(ps.dataset.ps); if (+x.from && +x.from <= bibleCh(x.book)) Bi.show($('[data-txt]', ps), x.book, +x.from, +x.to || +x.from); };
  F.addEventListener('toggle', e => { if (e.target.matches('.jps') && e.target.open) openText(e.target); }, true);
  F.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) return; if (e.key == 'Enter') { e.preventDefault(); write(true); } else if (e.key == 's') { e.preventDefault(); write(false); } });
  sec.addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (a) { e.preventDefault(); const p = document.getElementById('p-' + a.dataset.go); p.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); $('textarea', p)?.focus({ preventScroll: true }); } });
  const write = done => {
    if (done) {
      const miss = $$('[data-need]', F).filter(x => !filled(x.value));
      $$('[data-part]', F).forEach(p => p.classList.toggle('miss', miss.some(x => p.contains(x))));
      if (miss.length) { const n = new Set(miss.map(x => x.closest('[data-part]'))).size; toast(`${plural(n, 'part')} still to fill in.`); miss[0].focus(); return; }
    }
    const v = n => F.elements[n]?.value ?? '';
    const e = {
      date: d, done, readings: P.readings.map(r => { const from = parseInt(v(`rf-${r.id}`)) || null, to = Math.max(from || 0, parseInt(v(`rt-${r.id}`)) || 0) || from; return { ...got('readings', r.id), id: r.id, kind: r.kind || 'book', book: v(`rb-${r.id}`).trim(), from, to, thoughts: v(`rn-${r.id}`).trim() }; }),
      prayers: P.prayers.map(p => ({ ...got('prayers', p.id), id: p.id, kind: p.kind || 'Prayer', text: v(`p-${p.id}`).trim() })),
      sections: P.sections.map(s => ({ ...got('sections', s.id), id: s.id, title: s.title, text: v(`s-${s.id}`).trim() })),
      savedAt: Date.now(),
    };
    if (done && !old?.doneAt) e.doneAt = new Date().toISOString();
    if (!done) e.doneAt = null;
    if (old) Object.assign(old, e); else entries(j).push({ id: uid(), at: Date.now(), ...e });
    save(); forget();
    const more = done && !old?.done ? dueToday().find(x => x != j) : null;
    toast(done ? (old?.done ? 'Entry saved.' : 'Entry finished.') : 'Draft saved.', more ? [`Write ${more.name}`, () => { location.hash = writeLink(more, Dt.today())[0]; }] : null);
    location.hash = done ? `${base}/e/${j.id}/${d}` : `${base}/j/${j.id}`;
  };
  F.addEventListener('submit', e => { e.preventDefault(); write(true); });
  F.addEventListener('click', e => {
    if (e.target.closest('[data-draft]')) write(false);
    if (e.target.closest('[data-cancel]')) { if (typed && !confirm('Throw away what you typed here?')) return e.preventDefault(); forget(); }
    if (e.target.closest('[data-delentry]')) {
      if (!confirm('Delete this entry?')) return;
      j.entries = entries(j).filter(x => x !== old); save(); forget(); toast('Entry deleted.');
      location.hash = `${base}/j/${j.id}`;
    }
  });
}

// ---------- reading an entry ----------
function entryView(sec, j, d) {
  const e = entryOn(j, d), es = [...entries(j)].sort((a, b) => a.date.localeCompare(b.date)), i = es.indexOf(e), prev = es[i - 1], next = es[i + 1];
  const para = s => esc(s).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('') || '<p class="mut">Not written</p>';
  const draw = () => {
    sec.innerHTML = `<header class="rdtop"><a class="icb" href="${base}/j/${j.id}" aria-label="Back to ${esc(j.name)}">${ic('left')}</a><b class="rdname">${esc(j.name)}</b>${e.done ? '' : '<span class="jst draft">Draft</span>'}${Bi.sizeBtns()}<a class="btn icon" ${prev ? `href="${base}/e/${j.id}/${prev.date}"` : 'aria-disabled="true"'} aria-label="Earlier entry">${ic('left')}</a><a class="btn icon" ${next ? `href="${base}/e/${j.id}/${next.date}"` : 'aria-disabled="true"'} aria-label="Later entry">${ic('right')}</a></header>
<article class="rdart jread" style="--acc:${col(j)};--fill:${col(j)}"><small>${plural(words(e), 'word')}${j.topic ? `, ${esc(j.topic)}` : ''}</small><h1>${Dt.fmt(d, { weekday: 'long' })}<small>${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}</small></h1>
${(e.readings || []).map(r => `<section><h2><small>${isBible(r) ? 'Bible reading' : 'Reading'}</small>${isBible(r) && r.book && +r.from ? `<a href="#worship/bible/${Bi.slug(r.book)}/${r.from}">${esc(refText(r))}</a>` : esc(refText(r) || 'Reading')}</h2><div class="scr">${para(r.thoughts)}</div></section>`).join('')}
${(e.prayers || []).map(p => `<section><h2><small>Prayer</small>${esc(p.kind || 'Prayer')}</h2><div class="scr">${para(p.text)}</div>${!filled(p.text) ? '' : p.ans ? `<p class="ansd">${ic('check')}<span>Answered ${D.relShort(p.ans)}${p.how ? `<br>${esc(p.how)}` : ''}</span><button type="button" class="sm" data-ans="${j.id}|${e.id}|${p.id}">Edit</button></p>` : `<button type="button" class="sm" data-ans="${j.id}|${e.id}|${p.id}">Mark answered</button>`}</section>`).join('')}
${(e.sections || []).map(s => `<section><h2><small>Journal</small>${esc(s.title)}</h2><div class="scr">${para(s.text)}</div></section>`).join('')}</article>
<div class="acts rdacts"><a class="btn p" href="${base}/e/${j.id}/${d}/edit">${e.done ? 'Edit' : 'Keep writing'}</a><a class="btn" href="${base}/history/${d.slice(0, 7)}/${d}">See this day</a></div>`;
  };
  sec.addEventListener('click', x => prayerClick(x, draw));
  draw();
}

// ---------- search ----------
const mark = (html, q) => (q ? html.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : html);
const texts = e => [...(e.sections || []).map(x => x.text), ...(e.prayers || []).flatMap(x => [x.text, x.how]), ...(e.readings || []).map(x => x.thoughts)].filter(filled);
// the words around the first match
const hit = (e, q) => { const t = q.toLowerCase(), s = texts(e).find(x => x.toLowerCase().includes(t)); if (!s) return esc(excerpt(e)); const i = s.toLowerCase().indexOf(t), a = Math.max(0, i - 60); return `${a ? '…' : ''}${mark(esc(s.slice(a, i + 120)), q)}${s.length > i + 120 ? '…' : ''}`; };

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
    const pills = xs.map(({ j, e }) => `<span class="pill${e.done ? '' : ' jdraft'}" style="--c:${col(j)}" title="${esc(j.name)}${e.done ? '' : ' (draft)'}">${esc(j.name)}</span>`).join('');
    return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}${d == sel ? ' picked' : ''}" href="${base}/history/${m}/${d}" aria-label="${Dt.fmt(d, { month: 'long', day: 'numeric' })}: ${xs.length ? xs.map(x => esc(x.j.name)).join(', ') : 'nothing written'}"><span class="dn">${+d.slice(8)}</span>${pills}</a>`;
  };
  const inMonth = [...on.entries()].filter(([d]) => d.slice(0, 7) == m).flatMap(([, xs]) => xs).filter(x => x.e.done);
  const perJ = js.map(j => ({ j, n: inMonth.filter(x => x.j == j).length }));
  const dayPanel = d => {
    if (!d) return `<section class="sect" style="order:2"><div class="shead"><h2>A day</h2></div><p class="mut">Pick a day to see what was written.</p></section>`;
    const rows = js.map(j => {
      const e = entryOn(j, d), p = forPeriod(j, d);
      if (e) return entryRow({ j, e });
      if (p?.done) return `<a class="fdi" href="${base}/e/${j.id}/${p.date}" style="--c:${col(j)}"><span class="fdb"><small class="fdj">${esc(j.name)}</small><small>Written ${shortDate(p.date)} for the ${periodWord(j)}</small></span></a>`;
      if (!scheduled(j, d) || d > td || (j.created && d < j.created)) return '';
      return `<div class="fdi" style="--c:${col(j)}"><span class="fdb"><small class="fdj">${esc(j.name)}</small><small>Not written</small></span><a class="btn sm" href="${base}/e/${j.id}/${d}/edit">Write</a></div>`;
    }).join('');
    return `<section class="sect" style="order:2"><div class="shead"><h2>${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h2></div>${rows ? `<div class="card fd">${rows}</div>` : '<p class="mut">Nothing to write this day.</p>'}</section>`;
  };
  sec.innerHTML = `<input class="search" type="search" data-q placeholder="Search everything you’ve written" aria-label="Search your journals" autocomplete="off"><div data-res hidden></div>
<div class="cols" data-cal><div class="c1"><section class="sect" style="order:1">
<div class="calhead"><a class="btn icon" href="${base}/history/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h1>${Dt.monthName(m)}</h1><a class="btn icon" href="${base}/history/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${base}/history/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal jcal">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(cell).join('')}</div>
${js.length ? `<p class="legend">${perJ.map(({ j, n }) => `<a href="${base}/j/${j.id}"><i class="cdot" style="--c:${col(j)}"></i>${esc(j.name)}, ${plural(n, 'entry')}</a>`).join('')}</p><p class="mut small">Solid when finished, faded while it’s a draft.</p>` : `<p class="mut">No journals yet. <a href="${base}/new">Start one</a>.</p>`}
</section></div><div class="c2">${dayPanel(sel)}</div></div>`;
  sec.addEventListener('input', e => {
    if (!('q' in e.target.dataset)) return;
    const q = e.target.value.trim(), t = q.toLowerCase(), r = $('[data-res]', sec), on = t.length > 1; r.hidden = !on; $('[data-cal]', sec).hidden = on; if (!on) return;
    const hits = all().filter(({ j, e }) => texts(e).some(x => x.toLowerCase().includes(t)) || refs(e).toLowerCase().includes(t));
    r.innerHTML = `<p class="mut small">${hits.length ? plural(hits.length, 'entry') : `Nothing mentions “${esc(q)}”.`}</p>${hits.length ? `<div class="card fd">${hits.slice(0, 60).map(x => entryRow(x, { q })).join('')}</div>` : ''}`;
  });
}
