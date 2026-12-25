// Worship: daily Bible reading (a book a chapter at a time, plus a psalm and a proverb), the Westminster Shorter
// Catechism, and a reading plan through the Westminster Confession. Progress lives in the synced blob as S.w:
//   book, ch, ps, pr = the next chapters · wsc, wscPace, wscNext, known {n: date} · wcf (sections read), wcfPace
//   log { date: [{ k: b | ps | pr | wcf | x, ref, prev, t, note }] }      // x = a chapter read outside the plan
// Optional: miss, seen (catechism review), prac { date: 1 } (practised that day), hide { rd | wsc | wcf } (see sources.js).
// Pages: #worship · #worship/today/<date> · #worship/go[/<part>[/<date>]] (one part at a time) · #worship/catechism
//        #worship/confession[/<chapter>] · #worship/bible[/<book>/<chapter>]
import * as state from './state.js';
import { configured } from './db.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as Bi from './bible.js';
import { BOOKS, chapters, refOf, parseRef, slug, esv } from './bible.js';
import { dueToday } from './journal.js';
import { resolve } from './sources.js';
import { planStrip, partRows, checkPart } from './plansheet.js';
import { taskSheet, familyInvite } from './under.js';
import { $, $$, esc, toast, sheet, toTop, ink } from './util.js';
import { ic } from './icons.js';

const nextBook = b => BOOKS[(BOOKS.findIndex(x => x[0] == b) + 1) % BOOKS.length][0];
const base = '#worship';
const save = () => { state.save(); D.emit(); };
const plural = (n, w) => `${n} ${w}${n == 1 ? '' : 's'}`;
const ver = ref => `<p class="rdv">World English Bible <a href="${esv(ref)}" target="_blank" rel="noopener">Read it in the ESV</a></p>`;
const rname = e => String(e.ref || '').replace(/^WCF/, 'Confession');
const bref = ref => { const x = parseRef(ref); return x ? `${base}/bible/${slug(x[0])}/${x[1]}` : esv(ref); };

let WSC = null, WCF = null;
export const load = async () => {
  if (WSC) return;
  const [a, b] = await Promise.all(['data/wsc.json', 'data/wcf.json'].map(u => fetch(u).then(r => r.json())));
  const c = s => s.replace(/'/g, '’');   // proper apostrophes; a search finds either kind
  WSC = a.map(x => ({ ...x, q: c(x.q), a: c(x.a) })); WCF = b.flatMap(ch => ch.s.map(s => ({ ...s, x: c(s.x), c: ch.c, t: c(ch.t), ref: `${ch.c}.${s.n}` })));
};

export function setup() {
  const S = state.S;
  if (S.w) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  S.w = { book: 'Genesis', ch: 1, ps: 1, pr: 1, wsc: 1, wscPace: 7, known: {}, wcf: 0, wcfPace: 1, log: {} };
  state.save(); return true;
}
const Wd = () => state.S.w;
const day = d => (Wd().log[d] ||= []);
const doneToday = (d, k) => (Wd().log[d] || []).find(e => e.k == k);
const KINDS = [['b', 'Book'], ['ps', 'Psalm'], ['pr', 'Proverbs']];
const nextRef = k => { const w = Wd(); return k == 'b' ? refOf(w.book, w.ch) : k == 'ps' ? `Psalm ${w.ps}` : `Proverbs ${w.pr}`; };

// The three readings for a day: what's next, or what you already checked off that day
export function readings(d) {
  return KINDS.map(([k, label]) => { const done = doneToday(d, k); return { k, label, ref: done ? done.ref : nextRef(k), done }; });
}
// Check off the next reading of kind k on day d (today, or a missed day you're catching up on).
// Entries get t, the time they were logged, so the latest one can be undone even when it was logged for an earlier day.
export function advance(d, k) {
  const w = Wd(), prev = k == 'b' ? { book: w.book, ch: w.ch } : { [k]: w[k] }, ref = nextRef(k);
  let msg = '';
  if (k == 'b') { if (w.ch >= chapters(w.book)) { msg = `Finished ${w.book}! Next up: ${nextBook(w.book)}. Change it under “Change where I am”.`; w.book = nextBook(w.book); w.ch = 1; } else w.ch++; }
  else if (k == 'ps') w.ps = w.ps % 150 + 1;
  else w.pr = w.pr % 31 + 1;
  day(d).push({ k, ref, prev, t: Date.now() });
  return msg;
}
// The most recently logged entry of a kind. Only that one can be undone, because undoing moves your place back.
const latestOf = k => {
  let best = null, key = null;
  for (const [dd, l] of Object.entries(Wd().log)) l.forEach((e, i) => {
    if (e.k != k) return;
    const kk = [e.t || 0, dd, i];
    if (!key || kk[0] > key[0] || (kk[0] == key[0] && (kk[1] > key[1] || (kk[1] == key[1] && kk[2] > key[2])))) { best = e; key = kk; }
  });
  return best;
};
const canUndo = e => e.k == 'x' || latestOf(e.k) === e;
function undoEntry(d, e) {
  const w = Wd(), l = w.log[d] || [], i = l.indexOf(e);
  if (i < 0 || !canUndo(e)) return false;
  if (e.k == 'wcf') w.wcf = e.from; else if (e.prev) Object.assign(w, e.prev);
  l.splice(i, 1); if (!l.length) delete w.log[d];
  return true;
}
export function undo(d, k) {
  const l = (Wd().log[d] || []).filter(e => e.k == k);
  return l.length ? undoEntry(d, l.at(-1)) : false;
}
// A chapter read outside the plan is kept as x and never moves your place; the next one in the plan is checked off as usual.
function logRead(d, ref) {
  const k = KINDS.map(x => x[0]).find(k => nextRef(k) == ref);
  if (k) advance(d, k); else day(d).push({ k: 'x', ref, t: Date.now() });
  return day(d).at(-1);
}
const hasDay = d => (Wd().log[d] || []).length;
export function streak(td = Dt.today()) {
  let n = 0, d = hasDay(td) ? td : Dt.addDays(td, -1);
  while (hasDay(d)) { n++; d = Dt.addDays(d, -1); }
  return n;
}
// Every chapter logged, as { book: Set(chapters) }. Refs look like 'Genesis 3', 'Obadiah', 'Psalm 23'.
function chaptersRead() {
  const m = {};
  for (const l of Object.values(Wd().log)) for (const e of l) {
    const x = e.k == 'wcf' ? null : parseRef(e.ref); if (!x) continue;
    (m[x[0]] ||= new Set()).add(x[1]);
  }
  return m;
}
const CATCHUP = 14;   // how many days back you can log a missed reading
// Highlight a search term in already-escaped text
const mark = (html, q) => q ? html.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&#39;|['’]/g, "(?:&#39;|['’])"), 'gi'), m => `<mark>${m}</mark>`) : html;
const norm = s => String(s || '').toLowerCase().replace(/’/g, "'");

// catechism: which question is "this week's", by pace (days per new question) from a start date
export const wscQuestion = () => WSC?.[wscDue() - 1];
export const wcfNext = () => WCF?.[Wd().wcf];
const wscDue = () => { const w = Wd(); return Math.min(107, Math.max(w.wsc, 1)); };
const known = () => Object.keys(Wd().known).length;

// ---------- for the planner ----------
// Practising a question is kept apart from learning it: S.w.prac { date: 1 } (optional).
// wait: the next question isn't up yet, so until then it's a short review of the ones already learned.
export function wscState(d) {
  const w = state.S.w; if (!w || known() >= 107) return null;
  const n = wscDue(), q = WSC?.[n - 1], learned = Object.values(w.known).includes(d), wait = !learned && w.wscNext > d && known() > 0 && !w.known[n] ? w.wscNext : null;
  return { n, q: q?.q, wait, done: !!w.prac?.[d] || learned };
}
export function practiced(d, v) { const w = Wd(); v ? ((w.prac ||= {})[d] = 1) : w.prac && delete w.prac[d]; state.save(); }
export function wcfState(d) {
  const w = state.S.w; if (!w) return null;
  const e = doneToday(d, 'wcf'); if (!e && w.wcf >= 172) return null;
  const s = d <= Dt.today() ? WCF?.[e ? e.from : w.wcf] : null;
  return { ref: s?.ref, t: s?.t, done: !!e };
}
export function wcfToggle(d) {
  const w = Wd(), done = doneToday(d, 'wcf');
  if (done) undoEntry(d, done);
  else { const to = Math.min(172, w.wcf + w.wcfPace); day(d).push({ k: 'wcf', from: w.wcf, to, ref: `WCF ${WCF?.[w.wcf]?.ref || ''}`.trim(), t: Date.now() }); w.wcf = to; }
  state.save();
}

// ---------- the parts of a day, in order ----------
// A to-do of yours can hold them (family worship, say): then they come in its order, with whatever else is in it
export const groupOn = d => ['rd', 'wsc', 'wcf'].map(k => D.parentOf(k)).find(t => t && D.comes(t, d)) || null;
const SHORT = { b: 'Book', ps: 'Psalm', pr: 'Proverbs', wsc: 'Catechism', wcf: 'Confession' };
export function parts(d) {
  const q = d == Dt.today() ? wscState(d) : null, c = wcfState(d);
  const l = groupOn(d)?.refs || [], at = k => { const i = l.indexOf(k.length < 3 ? 'rd' : k); return i < 0 ? 99 : i; };
  return [...readings(d).map(r => ({ k: r.k, ref: r.ref, done: !!r.done })),
    q && { k: 'wsc', ref: q.wait ? 'Catechism review' : `Question ${q.n}`, done: q.done },
    c && { k: 'wcf', ref: `Confession ${c.ref || ''}`.trim(), done: c.done }].filter(Boolean).map((p, i) => ({ ...p, i, name: SHORT[p.k] })).sort((a, b) => at(a.k) - at(b.k) || a.i - b.i);
}
// what else is in the to-do: a hymn, a journal
const others = (t, d) => (resolve('my:' + t.id, d)?.parts || []).filter(p => !/^(rd\||wsc$|wcf$)/.test(p.id));
const first = () => Dt.addDays(Dt.today(), -CATCHUP);
const dayOf = d => (Dt.isDate(d) && d < Dt.today() && d >= first() ? d : Dt.today());
const goTo = (k, d) => `${base}/go${k ? '/' + k : ''}${d && d != Dt.today() ? `${k ? '' : '/next'}/${d}` : ''}`;
const dayLink = d => (d == Dt.today() ? base : `${base}/today/${d}`);

export default function worship(el, [sub = 'today', ...rest]) {
  const VIEWS = { today, go, catechism, confession, bible };
  if (!VIEWS[sub]) sub = 'today';
  el.innerHTML = `<div class="sec"><p class="mut loading">Loading…</p></div>`;
  const sec = el.querySelector('.sec');
  if (!setup()) { sec.innerHTML = `<h1>Worship</h1><p class="mut loading">Syncing…</p>`; return; }
  load().then(() => { if (sec.isConnected) VIEWS[sub](sec, rest); }).catch(e => { console.error(e); sec.innerHTML = `<h1>Worship</h1><p class="mut">Couldn't load the catechism and confession. Check your connection and try again.</p>`; });
}

// The last four weeks: how much was done each day
function monthBars(d) {
  const td = Dt.today(), days = Array.from({ length: 28 }, (_, i) => Dt.addDays(td, i - 27)), l = days.map(x => Wd().log[x] || []);
  return `<div class="pwks" aria-label="The last four weeks">${days.map((x, i) => `<a href="${x >= first() ? dayLink(x) : `${base}/bible`}" class="${x == d ? 'now' : ''}" title="${Dt.fmt(x, { weekday: 'short', month: 'short', day: 'numeric' })}: ${l[i].map(e => esc(e.ref)).join(', ') || 'nothing yet'}"><i style="height:${l[i].length ? Math.min(100, 28 + l[i].length * 18) : 6}%">${l[i].length ? '<b style="height:100%"></b>' : ''}</i></a>`).join('')}</div>`;
}

// ---------- Today (or a recent day you're catching up on: #worship/today/<date>) ----------
function today(el, [dArg]) {
  const td = Dt.today(), d = dayOf(dArg), isToday = d == td;
  let more = false, reveal = false, noteFor = null;   // noteFor: the entry whose note is being written
  for (const [b] of KINDS.map(([k]) => parseRef(nextRef(k)))) Bi.ready(b);   // so the next readings open at once
  // what the to-do around it holds can change from elsewhere: the planner, another device
  const about = () => { const g = groupOn(d); return JSON.stringify([g?.title, g && others(g, d), ['rd', 'wsc', 'wcf'].map(k => D.parentOf(k)?.id)]); }; let seen;
  const off = D.onChange(() => { if (!el.isConnected) off(); else if (about() != seen) draw(); });
  const draw = () => {
    seen = about();
    const w = Wd(), list = w.log[d] || [], n = streak(td), ps = parts(d), left = ps.filter(p => !p.done), q = WSC[wscDue() - 1], qs = wscState(d);
    const wcfDone = list.find(e => e.k == 'wcf'), secs = WCF.slice(wcfDone ? wcfDone.from : w.wcf, wcfDone ? wcfDone.to : w.wcf + w.wcfPace);
    const prev = Dt.addDays(d, -1), nxt = Dt.addDays(d, 1), yest = Dt.addDays(td, -1), nm = x => (x == td ? 'Today' : x == yest ? 'Yesterday' : Dt.fmt(x, { weekday: 'short', month: 'short', day: 'numeric' }));
    const grp = groupOn(d), also = grp ? others(grp, d) : [], missed = isToday && !hasDay(yest) && hasDay(Dt.addDays(td, -2)), rows = [];
    const note = (e, i) => (noteFor === e ? `<form class="rnote" data-note="${i}"><input class="t" name="n" value="${esc(e.note || '')}" placeholder="What stood out? (optional)" aria-label="Note on ${esc(e.ref)}" autocomplete="off"><button class="sm">Save</button></form>` : e.note ? `<button class="rnotet" data-editnote="${i}" aria-label="Edit note">${esc(e.note)}</button>` : '');
    const doneRow = (e, label) => { const i = list.indexOf(e), ok = canUndo(e); return `<div class="rdr on"><button class="tick" data-undo="${i}" aria-pressed="true" ${ok ? `aria-label="Undo: ${esc(e.ref)}"` : `disabled title="Undo the readings you logged after this one first" aria-label="Read: ${esc(e.ref)}"`}></button><a class="rdm" href="${bref(e.ref)}"><b>${esc(e.ref)}</b><small>${label}</small></a>${e.note || noteFor === e ? '' : `<button class="sm" data-editnote="${i}">${ic('note')}Note</button>`}</div>${note(e, i)}`; };
    const at = { b: `${w.ch} of ${chapters(w.book)}`, ps: `${w.ps} of 150`, pr: `${w.pr} of 31` };
    for (const [k, label] of KINDS) {
      const done = list.filter(e => e.k == k); rows.push(...done.map(e => doneRow(e, label)));
      if (!done.length || more) { const ref = nextRef(k); rows.push(`<div class="rdr"><button class="tick" data-read="${k}" aria-pressed="false" aria-label="Mark read: ${esc(ref)}"></button><a class="rdm" href="${goTo(k, d)}"><b>${esc(ref)}</b><small>${done.length ? 'Next' : label}${chapters(w.book) == 1 && k == 'b' ? '' : `, ${at[k]}`}</small></a><a class="btn sm${done.length ? '' : ' p'}" href="${goTo(k, d)}">Read</a></div>`); }
    }
    rows.push(...list.filter(e => e.k == 'x').map(e => doneRow(e, 'Also read')));
    const notes = Object.keys(w.log).sort().reverse().flatMap(x => (x == d ? [] : w.log[x].filter(e => e.note).map(e => ({ e, x })))).slice(0, 4);
    el.innerHTML = `<section class="phero"><div class="phh"><div><small>${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}${isToday ? '' : ', catching up'}</small><h1>${!left.length ? `Done for ${isToday ? 'today' : 'the day'}` : left.length == ps.length ? (isToday ? esc(grp?.title || 'Today’s worship') : 'Nothing logged yet') : `${left.length} left ${isToday ? 'today' : 'to do'}`}</h1></div>
<div class="pha">${left.length ? `<a class="btn" href="${goTo('', d)}">${ic('play')}${left.length == ps.length ? 'Start' : 'Carry on'}</a>` : `<a class="btn" href="${goTo('b', d)}">Read another chapter</a>`}${grp ? `<button type="button" class="btn icon" data-ge="${grp.id}" aria-label="What’s in ${esc(grp.title)}" title="What’s in ${esc(grp.title)}">${ic('under')}</button>` : ''}<a class="btn icon" ${prev >= first() ? `href="${dayLink(prev)}"` : 'aria-disabled="true"'} aria-label="${nm(prev)}">${ic('left')}</a>${isToday ? '' : `<a class="btn icon" href="${dayLink(nxt)}" aria-label="${nm(nxt)}">${ic('right')}</a>`}</div></div>
<div class="wparts">${ps.map(p => `<a href="${goTo(p.k, d)}" class="${p.done ? 'on' : ''}">${p.done ? ic('check') : ''}${esc(p.ref)}</a>`).join('')}</div>
${monthBars(d)}<div class="phn"><span><b>${n}</b>${n == 1 ? 'day' : 'days'} in a row</span><a href="${base}/bible"><b>${chapters(w.book) == 1 ? '1' : `${w.ch} of ${chapters(w.book)}`}</b><span>in ${esc(w.book)}</span></a><a href="${base}/catechism"><b>${known()}</b><span>of 107 learned</span></a><a href="${base}/confession"><b>${Math.min(w.wcf, 172)}</b><span>of 172 sections</span></a></div></section>${isToday ? planStrip('worship') + familyInvite() : ''}
${missed ? `<p class="notice"><span>Nothing logged yesterday. Read it but forgot to check it off? <a href="${dayLink(yest)}">Log yesterday</a></span></p>` : ''}
${isToday ? '' : `<p class="notice"><span>You’re logging readings for ${Dt.fmt(d, { weekday: 'long', month: 'short', day: 'numeric' })}. Each check-off takes the next chapter in your plan.</span></p>`}
<div class="cols"><div class="c1"><section class="sect" style="order:1"><div class="shead"><h2>Read</h2>${KINDS.some(([k]) => list.some(e => e.k == k)) ? `<button class="shr" data-more>${more ? 'Done for now' : `${ic('plus')}Read more`}</button>` : ''}</div><div class="card rds">${rows.join('')}</div></section>
${isToday ? `<section class="sect" style="order:2"><div class="shead"><h2>Catechism</h2><small>${known()} of 107 learned</small><a class="shr" href="${base}/catechism">All questions</a></div>${qcard(q, qs, reveal)}</section>` : ''}
${also.length ? `<section class="sect" style="order:2"><div class="shead"><h2>Also in ${esc(grp.title)}</h2></div><div class="card rds">${partRows('my:' + grp.id, { parts: also, sec: 'worship' })}</div></section>` : ''}
${notes.length ? `<section class="sect" style="order:4"><div class="shead"><h2>What stood out</h2><a class="shr" href="${base}/bible">All notes</a></div><div class="wnotes">${notes.map(({ e, x }) => `<a class="wnt" href="${bref(e.ref)}"><p>${esc(e.note)}</p><small>${esc(e.ref)}, ${D.relShort(x)}</small></a>`).join('')}</div></section>` : ''}</div>
<div class="c2"><section class="sect" style="order:3"><div class="shead"><h2>Confession</h2><small>${Math.min(w.wcf, 172)} of 172</small><a class="shr" href="${base}/confession">Chapters</a></div>
<div class="card wcfc">${secs.length ? secs.map(s => `<small>${s.ref} ${esc(s.t)}</small><p class="srf">${esc(s.x)}</p>`).join('') : '<p>You finished the Confession. Start again on its own page.</p>'}
${secs.length ? `<button class="${wcfDone ? '' : 'p '}wide" data-wcf ${wcfDone && !canUndo(wcfDone) ? 'disabled title="Undo the sections you logged after this one first"' : ''}>${wcfDone ? 'Read. Undo' : 'Mark read'}</button>` : ''}</div></section></div></div>`;
    if (noteFor) el.querySelector('.rnote input')?.focus();
  };
  el.addEventListener('submit', e => {
    const f = e.target.closest('[data-note]'); if (!f) return;
    e.preventDefault();
    const x = (Wd().log[d] || [])[+f.dataset.note], v = f.n.value.trim();
    if (x) { if (v) x.note = v; else delete x.note; save(); }
    noteFor = null; draw();
  });
  el.addEventListener('change', e => { if (e.target.dataset.part) { checkPart(e.target.dataset.part, e.target.value, d); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.closest('.rnote')) return;
    const X = b.dataset, w = Wd(), list = () => w.log[d] || [];
    noteFor = null;
    if (X.ge) return taskSheet(X.ge, draw);
    if (X.read) { const m = advance(d, X.read); if (m) toast(m); noteFor = list().at(-1); save(); }
    else if (X.undo) { if (undoEntry(d, list()[+X.undo])) save(); }
    else if (X.editnote) noteFor = list()[+X.editnote] || null;
    else if ('more' in X) more = !more;
    else if ('show' in X) reveal = true;
    else if (X.know) { learn(+X.know, d); reveal = false; }
    else if ('prac' in X) { practiced(d, true); D.emit(); reveal = false; }
    else if ('startq' in X) { w.wscNext = d; save(); }
    else if ('wcf' in X) { wcfToggle(d); D.emit(); }
    else return;
    draw();
  });
  draw();
}
function learn(n, d) { const w = Wd(); w.known[n] = d; if (w.wsc < 107) w.wsc++; w.wscNext = Dt.addDays(d, w.wscPace); save(); toast(`Question ${n} learned. The next one comes ${D.relMid(w.wscNext)}.`); }

// The question being learned: what it asks, its answer, and saying you know it
function qcard(q, s, reveal) {
  const w = Wd();
  if (known() == 107) return `<div class="wqc"><p>You’ve learned all 107. Keep them fresh with a review.</p><a class="btn" href="${base}/catechism">Review</a></div>`;
  if (s?.wait) return `<div class="wqc"><small>Question ${q.n} comes ${D.relMid(s.wait)}</small><p>${s.done ? 'Reviewed today. The next question is on its way.' : `Until then, keep the ${known() == 1 ? 'one' : known()} you know fresh.`}</p><div class="acts">${s.done ? '' : `<a class="btn" href="${goTo('wsc')}">Quick review</a>`}<button data-startq>Start question ${q.n} now</button></div></div>`;
  if (w.known[q.n]) return `<div class="wqc"><small>Question ${q.n}</small><p>${esc(q.q)}</p><p class="srf">${esc(q.a)}</p></div>`;
  return `<div class="wqc"><small>Question ${q.n} of 107${s?.done ? ', practised today' : ''}</small><p>${esc(q.q)}</p>${reveal ? `<p class="srf">${esc(q.a)}</p><div class="acts"><button data-know="${q.n}">I know it</button><button data-prac>Still learning it</button></div>` : `<div class="acts"><button data-show>Show the answer</button></div>`}</div>`;
}

// ---------- one part at a time: #worship/go/<b|ps|pr|wsc|wcf|done>[/<date>] ----------
function go(el, [k, dArg]) {
  const d = dayOf(dArg), td = Dt.today(), all = parts(d);
  if (!k || k == 'next' || !(k == 'done' || KINDS.some(x => x[0] == k) || all.some(p => p.k == k))) { const p = all.find(p => !p.done); location.replace(goTo(p ? p.k : 'done', d)); return; }
  const next = () => { const l = parts(d), i = l.findIndex(p => p.k == k); return [...l.slice(i + 1), ...l.slice(0, i)].find(p => !p.done); };
  const on = () => { const nx = next(); location.hash = goTo(nx ? nx.k : 'done', d); };
  const top = () => `<header class="rdtop"><a class="icb" href="${dayLink(d)}" aria-label="Back to Worship">${ic('x')}</a><nav class="rdseg" aria-label="${d == td ? 'Today' : 'The day'}, part by part">${parts(d).map(p => `<a href="${goTo(p.k, d)}" class="${p.done ? 'on' : ''}${p.k == k ? ' cur' : ''}"${p.k == k ? ' aria-current="step"' : ''} title="${esc(p.ref)}"><i></i><span>${p.name}</span></a>`).join('')}</nav>${Bi.sizeBtns()}</header>`;
  const then = () => { const nx = next(); return nx ? `, next ${esc(nx.ref.replace(/^Question/, 'question').replace(/^Catechism/, 'catechism'))}` : ''; };

  if (k == 'done') {
    const list = Wd().log[d] || [], n = streak(td), t = groupOn(d), more = t ? others(t, d).filter(p => !p.done || p.id.startsWith('s:')) : [], js = d == td ? dueToday().filter(j => !more.some(p => p.id == 'jr:' + j.id)) : [], left = all.filter(p => !p.done);
    el.innerHTML = `${top()}<div class="rdart wdone"><span class="okc">${ic('check')}</span><h1>${left.length ? `${plural(left.length, 'part')} left` : `Done for ${d == td ? 'today' : D.relMid(d)}`}</h1><p class="mut">${n > 1 ? `${n} days in a row.` : 'A good start.'}</p>
${list.length ? `<div class="card rds">${list.map(e => `<div class="rdr on"><span class="okd">${ic('check')}</span><span class="rdm"><b>${esc(rname(e))}</b>${e.note ? `<small class="srf">${esc(e.note)}</small>` : ''}</span></div>`).join('')}</div>` : ''}
${more.length ? `<h3 class="sub3">Also in ${esc(t.title)}</h3><div class="card rds">${partRows('my:' + t.id, { parts: more.filter(p => !p.id.startsWith('jr:')), sec: 'worship' })}${more.filter(p => p.id.startsWith('jr:')).map(p => `<div class="rdr"><i class="sq" style="--k:var(--c-journal)"></i><span class="rdm"><b>${esc(p.t)}</b></span><a class="btn sm" href="${p.href}">Write</a></div>`).join('')}</div>` : ''}
${js.length ? `<h3 class="sub3">Still to write today</h3><div class="card rds">${js.map(j => `<div class="rdr"><i class="sq" style="--k:${ink(j.color)}"></i><span class="rdm"><b>${esc(j.name)}</b></span><a class="btn sm" href="#journal/e/${j.id}/${td}/edit">Write</a></div>`).join('')}</div>` : ''}
<div class="acts">${left.length ? `<a class="btn p" href="${goTo('', d)}">Carry on</a>` : '<a class="btn p" href="#planner">Back to the planner</a>'}<a class="btn" href="${goTo('b', d)}">Read another chapter</a></div></div>`;
    el.addEventListener('change', e => { if (e.target.dataset.part) checkPart(e.target.dataset.part, e.target.value, d); });
    return;
  }
  if (k == 'wsc') {
    const s = wscState(d), w = Wd();
    if (s?.wait || known() == 107) return drill(el, Object.keys(w.known).map(Number).sort(byWeak).slice(0, 3), { top, finish: () => { practiced(d, true); D.emit(); on(); } });
    let flip = false; const q = WSC[s.n - 1];
    const draw = () => { el.innerHTML = `${top()}<div class="rdart"><div class="wqc lg"><small>Question ${q.n} of 107</small><p>${esc(q.q)}</p>${flip ? `<p class="srf">${esc(q.a)}</p>` : ''}</div>
<div class="acts rdacts">${flip ? `<button class="p" data-prac>Still learning it${then()}</button><button data-know>I know it by heart</button>` : '<button class="p" data-flip>Show the answer</button>'}</div></div>`; };
    el.addEventListener('click', e => { const X = e.target.closest('button')?.dataset; if (!X) return; if ('flip' in X) { flip = true; draw(); } else if ('prac' in X) { practiced(d, true); D.emit(); on(); } else if ('know' in X) { learn(q.n, d); on(); } });
    return draw();
  }
  if (k == 'wcf') {
    const w = Wd(), had = doneToday(d, 'wcf'), secs = WCF.slice(had ? had.from : w.wcf, had ? had.to : w.wcf + w.wcfPace);
    el.innerHTML = `${top()}<article class="rdart">${secs.map((s, i) => `${!i || secs[i - 1].c != s.c ? `<small>Confession, chapter ${s.c}</small><h1>${esc(s.t)}</h1>` : ''}<div class="scr"><p><sup>${s.n}</sup>${esc(s.x)}</p></div>${proofs(s)}`).join('')}</article>
<div class="acts rdacts"><button class="p" data-ok>${had ? 'Next' : `Done${then()}`}</button></div>`;
    el.addEventListener('click', e => { proofClick(e); if (e.target.closest('[data-ok]')) { if (!had) { wcfToggle(d); D.emit(); } on(); } });
    return;
  }
  const ref = nextRef(k), [b, c] = parseRef(ref), had = doneToday(d, k), many = chapters(b);
  el.innerHTML = `${top()}<article class="rdart"><small>${many > 1 ? `${b == 'Psalms' ? 'Psalm' : 'Chapter'} ${c} of ${many}` : 'One chapter'}</small><h1>${esc(ref)}</h1>${ver(ref)}${had ? `<p class="mut">You’ve already read ${esc(had.ref)} ${d == td ? 'today' : 'that day'}. This is the next one.</p>` : ''}<div data-txt></div></article>
<form class="rdfoot"><textarea name="n" rows="2" placeholder="What stood out? (optional)" aria-label="A note on ${esc(ref)}"></textarea><div class="acts rdacts"><button class="p">Done${then()}</button></div></form>`;
  Bi.show($('[data-txt]', el), b, c); grow(el);
  $('.rdfoot', el).addEventListener('submit', e => {
    e.preventDefault(); const v = e.target.n.value.trim();
    if (nextRef(k) != ref) { toast(`${ref} was already checked off on another device.`); return on(); }
    const m = advance(d, k); if (m) toast(m);
    if (v) day(d).at(-1).note = v;
    save(); on();
  });
}
// text boxes grow with what's written in them
export function grow(el) {
  const fit = t => { t.style.height = 'auto'; t.style.height = Math.min(900, t.scrollHeight + 2) + 'px'; };
  $$('textarea', el).forEach(t => { t.classList.add('grow-t'); if (t.value) fit(t); });
  el.addEventListener('input', e => { if (e.target.matches('textarea')) fit(e.target); });
}

// ---------- Catechism ----------
// Optional fields on S.w: miss { n: times missed in review }, seen { n: date last reviewed }
const weight = n => { const w = Wd(); return [-(w.miss?.[n] || 0), w.seen?.[n] || '', Math.random()]; };
const byWeak = (a, b) => { const x = weight(a), y = weight(b); return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2] - y[2]; };

// Flash cards: a question, its answer, got it or missed it. Missed ones come back at the end.
// Keys: space shows the answer, 1 got it, 2 missed it.
function drill(el, deck, { top, finish, title = '' }) {
  let i = 0, flip = false, got = 0; const n = deck.length;
  const draw = () => {
    const x = WSC[deck[i] - 1], m = Wd().miss?.[x.n];
    el.innerHTML = `${top()}<div class="rdart">${title}<div class="wdots" aria-label="${i + 1} of ${deck.length}">${deck.map((_, j) => `<i class="${j < i ? 'on' : j == i ? 'cur' : ''}"></i>`).join('')}</div>
<button type="button" class="wqc lg tapc" data-flip><small>Question ${x.n}${i >= n ? ', once more' : m ? `, missed ${plural(m, 'time')} before` : ''}</small><p>${esc(x.q)}</p>${flip ? `<p class="srf">${esc(x.a)}</p>` : '<em>Say it, then tap to check</em>'}</button>
<div class="acts rdacts">${flip ? '<button class="p" data-got>Got it</button><button data-miss>Missed it</button>' : '<button class="p" data-flip>Show the answer</button>'}</div></div>`;
  };
  const act = X => {
    if ('flip' in X) { if (flip) return; flip = true; return draw(); }
    if (!('got' in X || 'miss' in X)) return;
    const w = Wd(), q = deck[i]; (w.seen ||= {})[q] = Dt.today();
    if ('miss' in X) { (w.miss ||= {})[q] = (w.miss[q] || 0) + 1; deck.push(q); }
    else { got++; if (w.miss?.[q]) { if (--w.miss[q] <= 0) delete w.miss[q]; } }
    state.save(); i++; flip = false;
    if (i >= deck.length) { removeEventListener('keydown', key); el.removeEventListener('click', click); return finish(got); }
    draw();
  };
  const click = e => { const b = e.target.closest('button'); if (b) act(b.dataset); };
  const key = e => {
    if (!el.isConnected) return removeEventListener('keydown', key);
    if (e.metaKey || e.ctrlKey || e.target.matches('input,textarea,select') || $('.sheetbg')) return;
    if (e.key == ' ' || e.key == 'Enter') { if (!flip) { e.preventDefault(); act({ flip: 1 }); } } else if (flip && e.key == '1') act({ got: 1 }); else if (flip && e.key == '2') act({ miss: 1 });
  };
  el.addEventListener('click', click); addEventListener('keydown', key); draw(); toTop();
}

function catechism(el) {
  const open = new Set(); let q = '';
  const back = () => location.hash.startsWith(`${base}/catechism`) && worship(el.parentElement, ['catechism']);
  const list = () => {
    const w = Wd(), cur = wscDue(), t = norm(q);
    const qs = t ? WSC.filter(x => String(x.n) == t || norm(x.q).includes(t) || norm(x.a).includes(t)) : WSC;
    return qs.length ? qs.map(x => { const m = w.miss?.[x.n], op = open.has(x.n) || (t && t != String(x.n) && norm(x.a).includes(t));
      return `<div class="wsq${w.known[x.n] ? ' on' : ''}${x.n == cur ? ' cur' : ''}" id="q${x.n}"><button class="wsh" data-open="${x.n}" aria-expanded="${!!op}"><span class="wn">${x.n}</span><span>${mark(esc(x.q), q)}</span>${m ? `<small class="tag" title="Missed in review">Missed ${m}</small>` : ''}${w.known[x.n] ? `<span class="okd">${ic('check')}</span>` : ''}</button>${op ? `<div class="wqa"><p class="srf">${mark(esc(x.a), q)}</p><div class="acts">${w.known[x.n] ? `<button class="sm" data-unknow="${x.n}">Mark not learned</button>` : `<button class="sm" data-know="${x.n}">Mark learned</button>`}${x.n != cur ? `<button class="sm" data-cur="${x.n}">Work on this one</button>` : ''}</div></div>` : ''}</div>`; }).join('')
      : `<p class="mut empty">No question or answer mentions “${esc(q)}”.</p>`;
  };
  const draw = () => {
    const w = Wd(), cur = wscDue(), k = known(), weak = Object.keys(w.miss || {}).map(Number).filter(n => w.known[n]).sort((a, b) => w.miss[b] - w.miss[a]);
    el.innerHTML = `<section class="phero"><div class="phh"><div><small>Westminster Shorter Catechism</small><h1>${k == 107 ? 'All 107 learned' : `${k} of 107 learned`}</h1><p>${k == 107 ? 'Keep them fresh.' : `Working on question ${cur}. At this pace, done around ${Dt.fmt(Dt.addDays(Dt.today(), (107 - k) * w.wscPace), { month: 'long', year: 'numeric' })}.`}</p></div>
${k ? `<div class="pha"><button data-drill="5">${ic('repeat')}Review ${Math.min(5, k)}</button>${k > 5 ? `<button data-drill="all">All ${k}</button>` : ''}</div>` : ''}</div>
<div class="wqmap" role="group" aria-label="All 107 questions">${WSC.map(x => `<button type="button" data-jump="${x.n}" class="${w.known[x.n] ? 'on' : ''}${x.n == cur ? ' cur' : ''}${w.miss?.[x.n] ? ' ms' : ''}" title="${x.n}. ${esc(x.q)}">${x.n}</button>`).join('')}</div></section>
<div class="cols"><div class="c1"><section class="sect" style="order:2"><div class="shead"><h2>Questions</h2></div><input class="search" type="search" data-q placeholder="Search, or type a number" value="${esc(q)}" aria-label="Search the catechism"><div class="card wsclist">${list()}</div></section></div>
<div class="c2"><section class="sect" style="order:1"><div class="shead"><h2>Pace</h2></div><div class="card"><label class="row"><span>A new question every</span><select data-pace>${[[1, 'day'], [3, '3 days'], [7, 'week'], [14, '2 weeks']].map(([n, l]) => `<option value="${n}"${w.wscPace == n ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div></section>
${weak.length ? `<section class="sect" style="order:3"><div class="shead"><h2>Worth another look</h2></div><div class="card wweak">${weak.slice(0, 6).map(n => `<button type="button" class="wsh" data-jump="${n}"><span class="wn">${n}</span><span>${esc(WSC[n - 1].q)}</span><small class="tag">Missed ${w.miss[n]}</small></button>`).join('')}</div><p class="mut small">These come up first in a review.</p></section>` : ''}</div></div>`;
  };
  const relist = () => { $('.wsclist', el).innerHTML = list(); };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); relist(); } });
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wscPace = +e.target.value; save(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const X = b.dataset, w = Wd(), td = Dt.today();
    if (X.open) { const n = +X.open; open.has(n) ? open.delete(n) : open.add(n); return relist(); }
    if (X.jump) { q = ''; open.add(+X.jump); $('[data-q]', el).value = ''; relist(); $(`#q${X.jump}`, el).scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); return; }
    if (X.drill) {
      let deck = Object.keys(w.known).map(Number).sort(byWeak); if (X.drill != 'all') deck = deck.slice(0, +X.drill);
      const fresh = el.cloneNode(false); el.replaceWith(fresh);
      return drill(fresh, deck, { top: () => `<header class="rdtop"><a class="icb" href="${base}/catechism" data-stop aria-label="Stop the review">${ic('x')}</a><b class="rdname">Review</b>${Bi.sizeBtns()}</header>`, finish: got => { practiced(td, true); D.emit(); toast(`Review done, ${got} right.`); worship(fresh.parentElement, ['catechism']); } });
    }
    if (X.know) { w.known[X.know] = td; if (+X.know == w.wsc && w.wsc < 107) w.wsc++; save(); }
    else if (X.unknow) { delete w.known[X.unknow]; save(); }
    else if (X.cur) { w.wsc = +X.cur; save(); }
    else return;
    draw();
  });
  draw();
}
document.addEventListener('click', e => { const a = e.target.closest('[data-stop]'); if (a) { e.preventDefault(); worship(a.closest('.sec').parentElement, ['catechism']); } });

// ---------- Confession ----------
const proofs = s => (s.p.length ? `<p class="proofs">${s.p.map(r => `<button type="button" data-proof="${r}">${esc(Bi.proof(r).name)}</button>`).join('')}</p>` : '');
// A proof text opens on top of the page, in full
function proofClick(e) {
  const b = e.target.closest('[data-proof]'); if (!b) return false;
  const p = Bi.proof(b.dataset.proof), f = sheet(p.name, `<div class="prf"><p class="mut loading">Opening…</p></div><p class="acts"><a class="btn sm" href="${base}/bible/${slug(p.b)}/${p.c}" data-x>Whole chapter</a><a class="btn sm" href="${esv(p.name.replace('–', '-'))}" target="_blank" rel="noopener">ESV</a></p>`, () => {}, 'Close');
  f.classList.add('ro'); $('.actions [data-x]', f).textContent = 'Close';
  Bi.proofHtml(b.dataset.proof).then(h => { $('.prf', f).innerHTML = h; }).catch(() => { $('.prf', f).innerHTML = '<p class="mut">Couldn’t open it without a connection.</p>'; });
  return true;
}
function confession(el, [cArg]) {
  const CH = [...new Set(WCF.map(s => s.c))].map(c => { const ss = WCF.filter(s => s.c == c); return { c, t: ss[0].t, ss, at: WCF.indexOf(ss[0]) }; });
  const from = i => { if (!confirm(`Move your place to ${WCF[i].ref}? Today’s worship will start there.`)) return false; Wd().wcf = i; save(); toast(`Next reading: ${WCF[i].ref}`); return true; };
  const one = CH.find(x => x.c == +cArg);
  if (one) {
    const draw = () => { const w = Wd(), a = CH[one.c - 2], z = CH[one.c]; el.innerHTML = `<header class="rdtop"><a class="icb" href="${base}/confession" aria-label="Back to the chapters">${ic('left')}</a><b class="rdname">Westminster Confession</b>${Bi.sizeBtns()}</header>
<article class="rdart"><small>Chapter ${one.c}</small><h1>${esc(one.t)}</h1>${one.ss.map((s, i) => `<section class="wcs${one.at + i < w.wcf ? ' on' : ''}"><div class="scr"><p><sup>${s.n}</sup>${esc(s.x)}</p></div>${proofs(s)}</section>`).join('')}</article>
<div class="acts rdacts">${z ? `<a class="btn p" href="${base}/confession/${z.c}">Next: ${esc(z.t)}</a>` : ''}${a ? `<a class="btn" href="${base}/confession/${a.c}">Previous</a>` : ''}${one.at != w.wcf ? `<button data-from="${one.at}">Read my plan from here</button>` : ''}</div>`; };
    el.addEventListener('click', e => { if (proofClick(e)) return; const b = e.target.closest('[data-from]'); if (b && from(+b.dataset.from)) draw(); });
    return draw();
  }
  let q = '';
  const list = () => {
    const w = Wd(), t = norm(q);
    if (t) {
      const hits = WCF.filter(s => norm(s.x).includes(t) || norm(s.t).includes(t) || s.ref == t);
      return hits.length ? `<p class="mut small">${plural(hits.length, 'section')}</p>` + hits.map(s => `<div class="wcs"><small class="mut">${s.ref} · ${mark(esc(s.t), q)}${WCF.indexOf(s) < w.wcf ? ' · read' : ''}</small><p class="srf">${mark(esc(s.x), q)}</p>${proofs(s)}<div class="acts"><button class="sm" data-from="${WCF.indexOf(s)}">Start reading here</button></div></div>`).join('')
        : `<p class="mut empty">No section mentions “${esc(q)}”.</p>`;
    }
    return CH.map(x => { const r = Math.max(0, Math.min(x.ss.length, w.wcf - x.at)); return `<a class="wsh${r == x.ss.length ? ' on' : ''}" href="${base}/confession/${x.c}"><span class="wn">${x.c}</span><span>${esc(x.t)}</span><small>${r ? `${r} of ${x.ss.length}` : plural(x.ss.length, 'section')}</small><span class="pbar"><i style="width:${r / x.ss.length * 100}%"></i></span></a>`; }).join('');
  };
  const draw = () => {
    const w = Wd(), left = 172 - w.wcf, days = Math.ceil(left / w.wcfPace), max = Math.max(...CH.map(x => x.ss.length)), nx = WCF[w.wcf];
    el.innerHTML = `<section class="phero"><div class="phh"><div><small>Westminster Confession of Faith</small><h1>${left > 0 ? `${w.wcf} of 172 sections read` : 'All 172 sections read'}</h1><p>${left > 0 ? `Next is ${nx.ref}, ${esc(nx.t)}. Done around ${Dt.fmt(Dt.addDays(Dt.today(), days), { month: 'long', day: 'numeric' })}.` : 'You can start again whenever you like.'}</p></div>
<div class="pha">${left > 0 ? `<a class="btn" href="${goTo('wcf')}">Read ${doneToday(Dt.today(), 'wcf') ? 'today’s again' : nx.ref}</a>` : '<button data-restart>Start again</button>'}</div></div>
<div class="pwks" aria-label="Chapters">${CH.map(x => { const r = Math.max(0, Math.min(x.ss.length, w.wcf - x.at)); return `<a href="${base}/confession/${x.c}" class="${nx?.c == x.c ? 'now' : ''}" title="${x.c}. ${esc(x.t)}: ${r} of ${x.ss.length} read"><i style="height:${Math.max(16, x.ss.length / max * 100)}%"><b style="height:${r / x.ss.length * 100}%"></b></i></a>`; }).join('')}</div></section>
<div class="cols"><div class="c1"><section class="sect" style="order:2"><div class="shead"><h2>Chapters</h2></div><input class="search" type="search" data-q placeholder="Search, or type a section like 7.2" value="${esc(q)}" aria-label="Search the Confession"><div class="card wsclist">${list()}</div></section></div>
<div class="c2"><section class="sect" style="order:1"><div class="shead"><h2>Pace</h2></div><div class="card"><label class="row"><span>Sections a day</span><select data-pace>${[1, 2, 3, 5].map(n => `<option${w.wcfPace == n ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div></section></div></div>`;
  };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); $('.wsclist', el).innerHTML = list(); } });
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wcfPace = +e.target.value; save(); draw(); } });
  el.addEventListener('click', e => {
    if (proofClick(e)) return;
    const X = e.target.closest('button')?.dataset; if (!X) return;
    if (X.from) { if (!from(+X.from)) return; } else if ('restart' in X) { Wd().wcf = 0; save(); } else return;
    draw();
  });
  draw();
}

// ---------- Bible: where you are, the whole Bible, and history ----------
const SHELVES = [['Law', 0, 5], ['History', 5, 17], ['Poetry and wisdom', 17, 22], ['Prophets', 22, 39], ['Gospels and Acts', 39, 44], ['Letters', 44, 65], ['Revelation', 65, 66]];
function reader(el, b, c) {
  const td = Dt.today(), ref = refOf(b, c), n = chapters(b), i = BOOKS.findIndex(x => x[0] == b);
  const prev = c > 1 ? [b, c - 1] : i ? [BOOKS[i - 1][0], BOOKS[i - 1][1]] : null, next = c < n ? [b, c + 1] : i < 65 ? [BOOKS[i + 1][0], 1] : null, to = x => `${base}/bible/${slug(x[0])}/${x[1]}`;
  const past = Object.entries(Wd().log).flatMap(([d, l]) => l.filter(e => e.k != 'wcf' && e.ref == ref).map(e => ({ d, e }))).sort((x, y) => y.d.localeCompare(x.d)), now = past.find(x => x.d == td);
  el.innerHTML = `<header class="rdtop"><a class="icb" href="${base}/bible" aria-label="Back to the Bible">${ic('left')}</a><b class="rdname">${esc(b)}</b>${Bi.sizeBtns()}</header>
<article class="rdart"><small>${n > 1 ? `${b == 'Psalms' ? 'Psalm' : 'Chapter'} ${c} of ${n}` : ''}${past.length ? `${n > 1 ? ', r' : 'R'}ead ${D.relShort(past[0].d)}${past.length > 1 ? ` and ${plural(past.length - 1, 'time')} before` : ''}` : ''}</small><h1>${esc(ref)}</h1>${ver(ref)}${past.filter(x => x.e.note).map(x => `<p class="wnt"><span class="srf">${esc(x.e.note)}</span><small>${Dt.fmt(x.d, { month: 'short', day: 'numeric', year: 'numeric' })}</small></p>`).join('')}<div data-txt></div></article>
<form class="rdfoot">${now ? '' : `<textarea name="n" rows="2" placeholder="What stood out? (optional)" aria-label="A note on ${esc(ref)}"></textarea>`}<div class="acts rdacts">${now ? '' : '<button class="p">Mark read</button>'}<span class="grow"></span>${prev ? `<a class="btn" href="${to(prev)}" aria-label="${esc(refOf(...prev))}">${ic('left')}</a>` : ''}${next ? `<a class="btn" href="${to(next)}">${esc(refOf(...next))}${ic('right')}</a>` : ''}</div></form>`;
  Bi.show($('[data-txt]', el), b, c); grow(el);
  $('.rdfoot', el).addEventListener('submit', e => { e.preventDefault(); const v = e.target.n?.value.trim(), x = logRead(td, ref); if (v) x.note = v; save(); toast(`${ref} marked read.`); if (next) location.hash = to(next); else reader(el, b, c); });
}
function bible(el, [bArg, cArg]) {
  const rb = Bi.fromSlug(bArg || '');
  if (rb && cArg) return reader(el, rb, Math.max(1, Math.min(chapters(rb), +cArg || 1)));
  let q = '', limit = 30, open = rb || null;
  const history = () => {
    const w = Wd(), td = Dt.today(), t = norm(q);
    let days = Object.keys(w.log).sort().reverse();
    if (t) days = days.filter(d => w.log[d].some(e => norm(rname(e)).includes(t) || norm(e.note).includes(t)));
    if (!days.length) return `<p class="mut">${t ? `Nothing matches “${esc(q)}”.` : 'Nothing yet. Check off a reading on the Today page.'}</p>`;
    let m = '';
    return days.slice(0, limit).map(d => {
      const mo = d.slice(0, 7), head = mo != m ? `<h3 class="sub3">${Dt.monthName(mo)}</h3>` : ''; m = mo;
      return `${head}<div class="hday"><div class="hdr"><b>${Dt.fmt(d, { weekday: 'short', day: 'numeric' })}${d == td ? ', today' : ''}</b><span>${w.log[d].map(e => { const h = mark(esc(rname(e)), q); return parseRef(e.ref) ? `<a href="${bref(e.ref)}">${h}</a>` : h; }).join(', ')}</span><button class="icb" data-notes="${d}" aria-label="Notes for ${Dt.fmt(d, { month: 'short', day: 'numeric' })}">${ic('note')}</button></div>
${w.log[d].filter(e => e.note).map(e => `<p class="srf">${mark(esc(e.note), q)}<small>${esc(e.ref)}</small></p>`).join('')}</div>`;
    }).join('') + (days.length > limit ? `<button class="more" data-older>Show older, ${plural(days.length - limit, 'more day')}</button>` : '');
  };
  const map = () => {
    const rd = chaptersRead(), w = Wd();
    return SHELVES.map(([name, a, z]) => { const bs = BOOKS.slice(a, z), op = open && bs.some(x => x[0] == open);
      return `<h3 class="sub3">${name}</h3><div class="bmap">${bs.map(([b, n]) => { const r = rd[b]?.size || 0; return `<button type="button" class="bkm1${r >= n ? ' on' : ''}${open == b ? ' open' : ''}${b == w.book ? ' cur' : ''}" data-book="${esc(b)}" aria-expanded="${open == b}" title="${esc(b)}: ${r} of ${n} chapters read" style="--p:${r / n * 100}%"><span>${esc(b)}</span><small>${r >= n ? ic('check') : r ? `${r}/${n}` : n}</small></button>`; }).join('')}</div>
${op ? `<div class="chmap"><p><b>${esc(open)}</b> ${rd[open]?.size || 0} of ${plural(chapters(open), 'chapter')} read</p><div class="chs">${Array.from({ length: chapters(open) }, (_, i) => `<a href="${base}/bible/${slug(open)}/${i + 1}" class="${rd[open]?.has(i + 1) ? 'on' : ''}">${i + 1}</a>`).join('')}</div></div>` : ''}`; }).join('');
  };
  const draw = () => {
    const w = Wd(), rd = chaptersRead(), total = 1189, nRead = Object.values(rd).reduce((a, s) => a + s.size, 0), fin = BOOKS.filter(([b, n]) => rd[b]?.size >= n).length;
    const place = (k, name, a, z) => `<a class="tile wpl" href="${goTo(k)}"><b>${esc(name)}</b><span>${a} of ${z}</span><span class="pbar"><i style="width:${(a - 1) / z * 100}%"></i></span></a>`;
    el.innerHTML = `<section class="phero"><div class="phh"><div><small>Bible reading</small><h1>${nRead.toLocaleString()} of ${total.toLocaleString()} chapters</h1><p>${fin ? `${plural(fin, 'book')} finished. ` : ''}${esc(nextBook(w.book))} comes after ${esc(w.book)}.</p></div><div class="pha"><a class="btn" href="${goTo('b')}">Read ${esc(nextRef('b'))}</a><button data-set>Change where I am</button></div></div><span class="pbar wtot"><i style="width:${nRead / total * 100}%"></i></span></section>
<div class="tiles wpls">${place('b', nextRef('b'), w.ch, chapters(w.book))}${place('ps', nextRef('ps'), w.ps, 150)}${place('pr', nextRef('pr'), w.pr, 31)}</div>
<div class="cols"><div class="c1"><section class="sect" style="order:1"><div class="shead"><h2>The whole Bible</h2></div><div class="wmap">${map()}</div><p class="mut small">Counts the chapters you’ve checked off in Hub. Open a book to read any chapter.</p></section></div>
<div class="c2"><section class="sect" style="order:2"><div class="shead"><h2>What you’ve read</h2></div><input class="search" type="search" data-q placeholder="Search by book or your notes" value="${esc(q)}" aria-label="Search reading history"><div class="card whist">${history()}</div></section></div></div>`;
  };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); limit = 30; $('.whist', el).innerHTML = history(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const X = b.dataset, w = Wd();
    if ('older' in X) { limit += 60; $('.whist', el).innerHTML = history(); return; }
    if (X.book) { open = open == X.book ? null : X.book; if (open) Bi.ready(open); $('.wmap', el).innerHTML = map(); return; }
    if (X.notes) {
      const d = X.notes, l = w.log[d] || [];
      sheet(`Notes, ${Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}`, l.map((e, i) => `<label class="fl">${esc(e.ref)}<input class="t" name="n${i}" value="${esc(e.note || '')}" placeholder="What stood out?" autocomplete="off"></label>`).join(''), f => {
        l.forEach((e, i) => { const v = f[`n${i}`]?.value.trim(); if (v) e.note = v; else delete e.note; });
        save(); $('.whist', el).innerHTML = history();
      });
      return;
    }
    if (!('set' in X)) return;
    sheet('Where I am', `<label class="fl">Book<select name="b">${BOOKS.filter(b => !['Psalms', 'Proverbs'].includes(b[0])).map(([b]) => `<option${b == w.book ? ' selected' : ''}>${b}</option>`).join('')}</select></label>
<div class="three"><label class="fl">Chapter<input class="t" name="c" inputmode="numeric" value="${w.ch}"></label><label class="fl">Psalm<input class="t" name="ps" inputmode="numeric" value="${w.ps}"></label><label class="fl">Proverbs<input class="t" name="pr" inputmode="numeric" value="${w.pr}"></label></div>
<p class="mut small">These are the next chapters you'll read. When you finish a book, the next one in the Bible comes up. Psalms and Proverbs start over at the end.</p>`, f => {
      const b = f.b.value, c = +f.c.value, ps = +f.ps.value, pr = +f.pr.value;
      if (!(c >= 1 && c <= chapters(b))) { toast(`${b} has ${plural(chapters(b), 'chapter')}.`); return false; }
      if (!(ps >= 1 && ps <= 150) || !(pr >= 1 && pr <= 31)) { toast('Psalms go 1–150, Proverbs 1–31.'); return false; }
      Object.assign(w, { book: b, ch: c, ps, pr }); save(); draw();
    });
  });
  draw();
}
