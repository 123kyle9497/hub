// Worship: daily Bible reading (a book a chapter at a time, plus a psalm and a proverb),
// the Westminster Shorter Catechism, and a reading plan through the Westminster Confession.
// Progress lives in the synced blob as S.w.
import * as state from './state.js';
import { ctx, configured } from './db.js';
import * as Dt from './dates.js';
import { esc, toast, sheet, toTop } from './util.js';

export const BOOKS = [['Genesis', 50], ['Exodus', 40], ['Leviticus', 27], ['Numbers', 36], ['Deuteronomy', 34], ['Joshua', 24], ['Judges', 21], ['Ruth', 4], ['1 Samuel', 31], ['2 Samuel', 24], ['1 Kings', 22], ['2 Kings', 25], ['1 Chronicles', 29], ['2 Chronicles', 36], ['Ezra', 10], ['Nehemiah', 13], ['Esther', 10], ['Job', 42], ['Psalms', 150], ['Proverbs', 31], ['Ecclesiastes', 12], ['Song of Solomon', 8], ['Isaiah', 66], ['Jeremiah', 52], ['Lamentations', 5], ['Ezekiel', 48], ['Daniel', 12], ['Hosea', 14], ['Joel', 3], ['Amos', 9], ['Obadiah', 1], ['Jonah', 4], ['Micah', 7], ['Nahum', 3], ['Habakkuk', 3], ['Zephaniah', 3], ['Haggai', 2], ['Zechariah', 14], ['Malachi', 4],
  ['Matthew', 28], ['Mark', 16], ['Luke', 24], ['John', 21], ['Acts', 28], ['Romans', 16], ['1 Corinthians', 16], ['2 Corinthians', 13], ['Galatians', 6], ['Ephesians', 6], ['Philippians', 4], ['Colossians', 4], ['1 Thessalonians', 5], ['2 Thessalonians', 3], ['1 Timothy', 6], ['2 Timothy', 4], ['Titus', 3], ['Philemon', 1], ['Hebrews', 13], ['James', 5], ['1 Peter', 5], ['2 Peter', 3], ['1 John', 5], ['2 John', 1], ['3 John', 1], ['Jude', 1], ['Revelation', 22]];
const chapters = b => BOOKS.find(x => x[0] == b)?.[1] || 1;
const nextBook = b => BOOKS[(BOOKS.findIndex(x => x[0] == b) + 1) % BOOKS.length][0];
const link = ref => `https://www.esv.org/${encodeURIComponent(ref).replace(/%20/g, '+')}/`;
const base = '#worship';
// 'Rom.1.19-Rom.1.20' -> 'Rom 1:19-20'
const proof = r => { const [a, b] = r.split('-'), [bk, c, v] = a.split('.'); let t = v ? `${bk} ${c}:${v}` : `${bk} ${c}`; if (b) { const [, c2, v2] = b.split('.'); t += c2 == c ? `-${v2}` : `-${c2}${v2 ? ':' + v2 : ''}`; } return t; };

let WSC = null, WCF = null;
export const load = async () => {
  if (WSC) return;
  const [a, b] = await Promise.all(['data/wsc.json', 'data/wcf.json'].map(u => fetch(u).then(r => r.json())));
  WSC = a; WCF = b.flatMap(ch => ch.s.map(s => ({ ...s, c: ch.c, t: ch.t, ref: `${ch.c}.${s.n}` })));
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
const nextRef = k => { const w = Wd(); return k == 'b' ? (chapters(w.book) == 1 ? w.book : `${w.book} ${w.ch}`) : k == 'ps' ? `Psalm ${w.ps}` : `Proverbs ${w.pr}`; };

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
const canUndo = e => latestOf(e.k) === e;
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
    if (!['b', 'ps', 'pr'].includes(e.k)) continue;
    const x = /^(.+?)(?: (\d+))?$/.exec(e.ref || ''); if (!x) continue;
    const b = x[1] == 'Psalm' ? 'Psalms' : x[1];
    if (!BOOKS.some(x => x[0] == b)) continue;
    (m[b] ||= new Set()).add(+(x[2] || 1));
  }
  return m;
}
const CATCHUP = 14;   // how many days back you can log a missed reading
// Highlight a search term in already-escaped text
const mark = (html, q) => q ? html.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : html;
const norm = s => String(s || '').toLowerCase();

// catechism: which question is "this week's", by pace (days per new question) from a start date
export const wscQuestion = () => WSC?.[wscDue() - 1];
export const wcfNext = () => WCF?.[Wd().wcf];
const wscDue = () => { const w = Wd(); return Math.min(107, Math.max(w.wsc, 1)); };
const known = () => Object.keys(Wd().known).length;

export default function worship(el, [sub = 'today', ...rest]) {
  const TABS = [['today', 'Today'], ['catechism', 'Catechism'], ['confession', 'Confession'], ['bible', 'Bible']];
  if (!TABS.some(t => t[0] == sub)) sub = 'today';
  el.innerHTML = `<div class="subnav">${TABS.map(([k, n]) => `<a href="${base}/${k}" class="${k == sub ? 'on' : ''}">${n}</a>`).join('')}</div><div class="sec"><p class="mut loading">Loading…</p></div>`;
  const sec = el.querySelector('.sec');
  if (!setup()) { sec.innerHTML = `<h1>Worship</h1><p class="mut loading">Syncing…</p>`; return; }
  load().then(() => {
    if (!sec.isConnected) return;
    ({ today, catechism, confession, bible })[sub](sec, rest);
  }).catch(() => { sec.innerHTML = `<h1>Worship</h1><p class="mut">Couldn't load the catechism and confession. Check your connection and try again.</p>`; });
}

// ---------- Today (or a recent day you're catching up on: #worship/today/<date>) ----------
function today(el, [dArg]) {
  const td = Dt.today(), first = Dt.addDays(td, -CATCHUP);
  const d = Dt.isDate(dArg) && dArg < td && dArg >= first ? dArg : td, isToday = d == td;
  let reveal = false, more = false, noteFor = null;   // noteFor: the entry whose note is being written
  const dayLink = x => x == td ? base : `${base}/today/${x}`;
  const draw = () => {
    const w = Wd(), list = w.log[d] || [], n = streak(td), q = WSC[wscDue() - 1];
    const wcfDone = list.find(e => e.k == 'wcf'), secs = WCF.slice(wcfDone ? wcfDone.from : w.wcf, wcfDone ? wcfDone.to : w.wcf + w.wcfPace);
    const prev = Dt.addDays(d, -1), yest = Dt.addDays(td, -1);
    const missed = isToday && !hasDay(yest) && hasDay(Dt.addDays(td, -2));
    const rows = [];
    for (const [k, label] of KINDS) {
      const done = list.filter(e => e.k == k);
      for (const e of done) {
        const i = list.indexOf(e), ok = canUndo(e);
        rows.push(`<div class="rd on"><span class="rdl"><small class="mut">${label}</small><a href="${link(e.ref)}" target="_blank" rel="noopener"><b>${esc(e.ref)}</b> ↗</a></span><button class="chk" data-undo="${i}" ${ok ? `aria-label="Undo: ${esc(e.ref)}"` : `disabled title="Undo the readings you logged after this one first" aria-label="Read: ${esc(e.ref)}"`}>✓</button></div>
${noteFor === e ? `<form class="rnote" data-note="${i}"><input class="t" name="n" value="${esc(e.note || '')}" placeholder="What stood out? (optional)" aria-label="Note on ${esc(e.ref)}" autocomplete="off"><button class="sm">Save</button></form>`
  : e.note ? `<button class="rnotet" data-editnote="${i}" aria-label="Edit note">“${esc(e.note)}”</button>` : `<button class="sm ghostb rnoteadd" data-editnote="${i}">+ Note</button>`}`);
      }
      if (!done.length || more) { const ref = nextRef(k); rows.push(`<div class="rd${done.length ? ' rmore' : ''}"><span class="rdl"><small class="mut">${done.length ? `${label} · next` : label}</small><a href="${link(ref)}" target="_blank" rel="noopener"><b>${esc(ref)}</b> ↗</a></span><button class="chk" data-read="${k}" aria-label="Mark read: ${esc(ref)}">✓</button></div>`); }
    }
    const anyDone = KINDS.some(([k]) => list.some(e => e.k == k));
    el.innerHTML = `<div class="cols"><div class="c1"><section style="order:1"><div class="eyebrow">${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}${isToday ? '' : ' · catching up'}</div><h1>Worship</h1>
<p class="daynav">${prev >= first ? `<a href="${dayLink(prev)}">‹ ${prev == yest ? 'Yesterday' : Dt.fmt(prev, { weekday: 'short', month: 'short', day: 'numeric' })}</a>` : '<span></span>'}${isToday ? '' : `<a href="${dayLink(Dt.addDays(d, 1))}">${Dt.addDays(d, 1) == td ? 'Today' : Dt.fmt(Dt.addDays(d, 1), { weekday: 'short', month: 'short', day: 'numeric' })} ›</a>`}</p>
${n ? `<p class="streak">🔥 ${n} day${n == 1 ? '' : 's'} in a row</p>` : ''}
${missed ? `<p class="notice"><span>Nothing logged yesterday. Read it but forgot to check it off? <a href="${dayLink(yest)}">Log yesterday</a></span></p>` : ''}
${isToday ? '' : `<p class="notice"><span>You're logging readings for ${Dt.fmt(d, { weekday: 'long', month: 'short', day: 'numeric' })}. Each check-off takes the next chapter in your plan.</span></p>`}
<h2>Read</h2>
<div class="card">${rows.join('')}
${anyDone ? `<button class="more" data-more>${more ? 'Done for now' : '+ Read more'}</button>` : ''}</div>
${isToday ? `<h2>Catechism</h2>
${w.wscNext > d && !w.known[q.n] ? `<div class="card wq"><p style="margin-top:0">✓ ${known()} of 107 learned. <b>Question ${q.n}</b> comes up ${Dt.fmt(w.wscNext, { weekday: 'long', month: 'short', day: 'numeric' })}.</p><div class="two"><a class="btn" href="${base}/catechism" style="margin:0">Review</a><button data-startq>Start it now</button></div></div>`
  : known() == 107 ? `<div class="card wq"><p style="margin-top:0">🎉 You've learned all 107. Keep them fresh with a review.</p><a class="btn" href="${base}/catechism">Review</a></div>`
  : `<div class="card wq"><small class="mut">Question ${q.n} of 107 · ${known()} learned</small><p class="q">${esc(q.q)}</p>
${reveal ? `<p class="a">${esc(q.a)}</p><div class="two"><button data-know="${q.n}" class="p">I know it</button><button data-hide>Not yet</button></div>` : `<button data-show>Show answer</button>`}</div>`}` : ''}
</section></div><div class="c2"><section style="order:2"><h2 class="first">Confession</h2>
<div class="card wcf">${secs.length ? secs.map(s => `<div class="wcs"><small class="mut">Chapter ${s.c} · ${esc(s.t)} · ${s.n}</small><p>${esc(s.x)}</p></div>`).join('') : '<p>You finished the Confession. 🎉 Start again under the Confession tab.</p>'}
${secs.length ? `<button class="${wcfDone ? '' : 'p'} wide" data-wcf ${wcfDone && !canUndo(wcfDone) ? 'disabled title="Undo the sections you logged after this one first"' : ''}>${wcfDone ? '✓ Read · Undo' : 'Mark read'}</button>` : ''}
<p class="mut small" style="margin:8px 0 0">${Math.min(w.wcf, 172)} of 172 sections read</p></div></section></div></div>`;
    if (noteFor) el.querySelector('.rnote input')?.focus();
  };
  el.addEventListener('submit', e => {
    const f = e.target.closest('[data-note]'); if (!f) return;
    e.preventDefault();
    const x = (Wd().log[d] || [])[+f.dataset.note], v = f.n.value.trim();
    if (x) { if (v) x.note = v; else delete x.note; state.save(); }
    noteFor = null; draw();
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.closest('.rnote')) return;
    const D = b.dataset, w = Wd(), list = () => w.log[d] || [];
    noteFor = null;
    if (D.read) { const m = advance(d, D.read); if (m) toast(m); noteFor = list().at(-1); state.save(); }
    else if (D.undo) { if (undoEntry(d, list()[+D.undo])) state.save(); }
    else if (D.editnote) noteFor = list()[+D.editnote] || null;
    else if ('more' in D) more = !more;
    else if ('show' in D) reveal = true;
    else if ('hide' in D) reveal = false;
    else if (D.know) { w.known[D.know] = d; if (w.wsc < 107) w.wsc++; w.wscNext = Dt.addDays(d, w.wscPace); reveal = false; state.save(); toast(`Q${D.know} learned`); }
    else if ('startq' in D) { w.wscNext = d; state.save(); }
    else if ('wcf' in D) {
      const done = list().find(x => x.k == 'wcf');
      if (done) undoEntry(d, done);
      else { const to = Math.min(172, w.wcf + w.wcfPace); day(d).push({ k: 'wcf', from: w.wcf, to, ref: `WCF ${WCF[w.wcf].ref}`, t: Date.now() }); w.wcf = to; }
      state.save();
    }
    else return;
    draw();
  });
  draw();
}

// ---------- Catechism ----------
// Optional fields on S.w: miss { n: times missed in review }, seen { n: date last reviewed }
function catechism(el) {
  let mode = 'list', deck = [], i = 0, flip = false, open = new Set(), q = '', got = 0;
  const weight = n => { const w = Wd(); return [-(w.miss?.[n] || 0), w.seen?.[n] || '', Math.random()]; };
  const byWeak = (a, b) => { const x = weight(a), y = weight(b); return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2] - y[2]; };
  const list = () => {
    const w = Wd(), cur = wscDue(), t = norm(q);
    const qs = t ? WSC.filter(x => String(x.n) == t || norm(x.q).includes(t) || norm(x.a).includes(t)) : WSC;
    return qs.length ? qs.map(x => { const m = w.miss?.[x.n], op = open.has(x.n) || (t && t != String(x.n) && norm(x.a).includes(t));
      return `<div class="wsq${w.known[x.n] ? ' on' : ''}${x.n == cur ? ' cur' : ''}"><button class="wsh" data-open="${x.n}"><span class="wn">${x.n}</span><span>${mark(esc(x.q), q)}</span>${m ? `<small class="tag" title="Missed in review">missed ×${m}</small>` : ''}${w.known[x.n] ? '<b class="ok">✓</b>' : ''}</button>${op ? `<p class="a">${mark(esc(x.a), q)}</p><div class="liact">${w.known[x.n] ? `<button class="sm" data-unknow="${x.n}">Mark not learned</button>` : `<button class="sm" data-know="${x.n}">Mark learned</button>`}${x.n != cur ? `<button class="sm" data-cur="${x.n}">Work on this one</button>` : ''}</div>` : ''}</div>`; }).join('')
      : `<p class="mut empty">No question or answer mentions “${esc(q)}”.</p>`;
  };
  const draw = () => {
    const w = Wd(), cur = wscDue(), k = known(), weak = Object.keys(w.miss || {}).filter(n => w.known[n]).length;
    if (mode == 'drill') {
      const x = WSC[deck[i] - 1], m = w.miss?.[x.n];
      el.innerHTML = `<a class="back" href="#" data-stop>‹ Catechism</a><h1>Review</h1><p class="mut">${i + 1} of ${deck.length}${m ? ` · missed ${m} time${m == 1 ? '' : 's'} before` : ''}</p>
<div class="card wq flash"><small class="mut">Question ${x.n}</small><p class="q">${esc(x.q)}</p>${flip ? `<p class="a">${esc(x.a)}</p>` : ''}</div>
${flip ? `<div class="two"><button data-got class="p">Got it</button><button data-miss>Missed it</button></div>` : `<button class="p wide" data-flip>Show answer</button>`}`;
      return;
    }
    el.innerHTML = `<h1>Shorter Catechism</h1>
<div class="tiles two-t"><div class="tile"><b>${k}</b><span>of 107 learned</span></div><div class="tile"><b>Q${cur}</b><span>Working on</span></div></div>
<div class="card"><div class="row"><span>New question every</span><select class="evsel" data-pace>${[[1, 'day'], [3, '3 days'], [7, 'week'], [14, '2 weeks']].map(([n, l]) => `<option value="${n}"${w.wscPace == n ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
<p class="mut small" style="margin:6px 0 0">At this pace you finish around ${Dt.fmt(Dt.addDays(Dt.today(), (107 - k) * w.wscPace), { month: 'long', year: 'numeric' })}. Mark a question learned on the Today page and the next one comes up.</p></div>
${k ? `<div class="two">${k > 5 ? `<button class="p" data-drill="5">Quick review · 5</button>` : ''}<button class="${k > 5 ? '' : 'p'}" data-drill="all">Review all ${k}</button></div>
<p class="mut small">${weak ? `${weak} you've missed before come${weak == 1 ? 's' : ''} up first.` : 'Questions you miss come back sooner next time.'}</p>` : ''}
<input class="search" type="search" data-q placeholder="Search questions and answers, or type a number" value="${esc(q)}" aria-label="Search the catechism">
<div class="card wsclist">${list()}</div>`;
  };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); el.querySelector('.wsclist').innerHTML = list(); } });
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wscPace = +e.target.value; state.save(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button,[data-stop]'); if (!b) return;
    const D = b.dataset, w = Wd(), td = Dt.today();
    if ('stop' in D) { e.preventDefault(); mode = 'list'; }
    else if (D.open) { const n = +D.open; open.has(n) ? open.delete(n) : open.add(n); el.querySelector('.wsclist').innerHTML = list(); return; }
    else if (D.know) { w.known[D.know] = td; if (+D.know == w.wsc && w.wsc < 107) w.wsc++; state.save(); }
    else if (D.unknow) { delete w.known[D.unknow]; state.save(); }
    else if (D.cur) { w.wsc = +D.cur; state.save(); }
    else if (D.drill) {
      deck = Object.keys(w.known).map(Number).sort(byWeak);
      if (D.drill != 'all') deck = deck.slice(0, +D.drill);
      i = 0; got = 0; flip = false; mode = 'drill'; toTop();
    }
    else if ('flip' in D) flip = true;
    else if ('got' in D || 'miss' in D) {
      const n = deck[i]; (w.seen ||= {})[n] = td;
      if ('miss' in D) { (w.miss ||= {})[n] = (w.miss[n] || 0) + 1; deck.push(n); }   // missed ones come back at the end
      else { got++; if (w.miss?.[n]) { if (--w.miss[n] <= 0) delete w.miss[n]; } }
      state.save();
      i++; flip = false;
      if (i >= deck.length) { mode = 'list'; toast(`Review done · ${got} right`); }
    }
    else return;
    draw();
  });
  draw();
}

// ---------- Confession ----------
function confession(el) {
  let open = null, q = '';
  const proofs = s => s.p.length ? `<p class="proofs">${s.p.map(r => `<a href="${link(proof(r))}" target="_blank" rel="noopener">${esc(proof(r))}</a>`).join(' ')}</p>` : '';
  const list = () => {
    const w = Wd(), t = norm(q);
    if (t) {
      const hits = WCF.filter(s => norm(s.x).includes(t) || norm(s.t).includes(t) || s.ref == t);
      return hits.length ? `<p class="mut small" style="margin:10px 0 4px">${hits.length} section${hits.length == 1 ? '' : 's'}</p>` + hits.map(s => `<div class="wcs"><small class="mut">${s.ref} · ${mark(esc(s.t), q)}${WCF.indexOf(s) < w.wcf ? ' · read' : ''}</small><p>${mark(esc(s.x), q)}</p>${proofs(s)}<div class="liact"><button class="sm" data-from="${WCF.indexOf(s)}">Start reading here</button></div></div>`).join('')
        : `<p class="mut empty">No section mentions “${esc(q)}”.</p>`;
    }
    return [...new Set(WCF.map(s => s.c))].map(c => { const ss = WCF.filter(s => s.c == c), read = ss.filter(s => WCF.indexOf(s) < w.wcf).length;
      return `<div class="wsq${read == ss.length ? ' on' : ''}"><button class="wsh" data-ch="${c}"><span class="wn">${c}</span><span>${esc(ss[0].t)}</span><small class="mut">${read}/${ss.length}</small></button>
${open == c ? ss.map(s => `<div class="wcs"><small class="mut">${s.ref}</small><p>${esc(s.x)}</p>${proofs(s)}</div>`).join('') + `<div class="liact"><button class="sm" data-from="${WCF.indexOf(ss[0])}">Start reading here</button></div>` : ''}</div>`; }).join('');
  };
  const draw = () => {
    const w = Wd(), left = 172 - w.wcf, days = Math.ceil(left / w.wcfPace);
    el.innerHTML = `<h1>Westminster Confession</h1>
<div class="card"><div class="blbar"><i style="width:${w.wcf / 172 * 100}%"></i></div>
<p style="margin:8px 0 4px"><b>${w.wcf} of 172</b> sections read${left ? ` · next is ${WCF[w.wcf].ref}, ${esc(WCF[w.wcf].t)}` : ' · finished!'}</p>
<div class="row"><span>Sections a day</span><select class="evsel" data-pace>${[1, 2, 3, 5].map(n => `<option${w.wcfPace == n ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
${left ? `<p class="mut small" style="margin:6px 0 0">Done in about ${days} days, around ${Dt.fmt(Dt.addDays(Dt.today(), days), { month: 'long', day: 'numeric' })}.</p>` : `<button data-restart>Start again</button>`}</div>
<input class="search" type="search" data-q placeholder="Search the Confession: a word, a phrase, or a section like 7.2" value="${esc(q)}" aria-label="Search the Confession">
<div class="card wsclist">${list()}</div>`;
  };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); el.querySelector('.wsclist').innerHTML = list(); } });
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wcfPace = +e.target.value; state.save(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.ch) { open = open == +D.ch ? null : +D.ch; el.querySelector('.wsclist').innerHTML = list(); return; }
    else if (D.from) { if (!confirm(`Move your place to ${WCF[+D.from].ref}? The Today page will start there.`)) return; Wd().wcf = +D.from; state.save(); toast(`Next reading: ${WCF[+D.from].ref}`); }
    else if ('restart' in D) { Wd().wcf = 0; state.save(); }
    else return;
    draw();
  });
  draw();
}

// ---------- Bible: where you are, the whole Bible, and history ----------
function bible(el) {
  let q = '', limit = 30, open = null;
  const history = () => {
    const w = Wd(), td = Dt.today(), t = norm(q);
    let days = Object.keys(w.log).sort().reverse();
    if (t) days = days.filter(d => w.log[d].some(e => norm(e.ref).includes(t) || norm(e.note).includes(t)));
    if (!days.length) return `<p class="mut empty">${t ? `Nothing matches “${esc(q)}”.` : 'Nothing yet. Check off a reading on the Today page.'}</p>`;
    let m = '';
    return days.slice(0, limit).map(d => {
      const mo = d.slice(0, 7), head = mo != m ? `<div class="hmon">${Dt.monthName(mo)}</div>` : ''; m = mo;
      const notes = w.log[d].filter(e => e.note);
      return `${head}<div class="hday"><div class="row"><span>${Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}${d == td ? ' · today' : ''}</span><span class="mut small" style="text-align:right">${w.log[d].map(e => mark(esc(e.ref), q)).join(' · ')}</span><button class="sm ghostb" data-notes="${d}" aria-label="Notes for ${Dt.fmt(d, { month: 'short', day: 'numeric' })}">✎</button></div>
${notes.map(e => `<p class="hnote"><small class="mut">${esc(e.ref)}</small> ${mark(esc(e.note), q)}</p>`).join('')}</div>`;
    }).join('') + (days.length > limit ? `<button class="more" data-older>Show older (${days.length - limit} more days)</button>` : '');
  };
  const map = () => {
    const rd = chaptersRead(), total = BOOKS.reduce((a, b) => a + b[1], 0);
    const nRead = Object.values(rd).reduce((a, s) => a + s.size, 0), fin = BOOKS.filter(([b, n]) => rd[b]?.size >= n).length;
    const grid = bs => `<div class="bmap">${bs.map(([b, n]) => { const r = rd[b]?.size || 0;
      return `<button class="bk${r >= n ? ' on' : ''}${open == b ? ' open' : ''}" data-book="${esc(b)}" title="${esc(b)}: ${r} of ${n} chapters"><span>${esc(b)}</span><span class="stprog"><i style="width:${r / n * 100}%"></i></span></button>`; }).join('')}</div>`;
    const ch = open ? `<div class="chmap"><p class="small" style="margin:0 0 8px"><b>${esc(open)}</b> · ${rd[open]?.size || 0} of ${chapters(open)} chapters</p><div class="chs">${Array.from({ length: chapters(open) }, (_, i) => `<a href="${link(chapters(open) == 1 ? open : `${open == 'Psalms' ? 'Psalm' : open} ${i + 1}`)}" target="_blank" rel="noopener" class="${rd[open]?.has(i + 1) ? 'on' : ''}">${i + 1}</a>`).join('')}</div></div>` : '';
    return `<p style="margin:0 0 4px"><b>${nRead.toLocaleString()} of ${total.toLocaleString()}</b> chapters · ${fin} of 66 books finished</p>
<div class="blbar"><i style="width:${nRead / total * 100}%"></i></div>
<p class="kick" style="margin:14px 0 6px">Old Testament</p>${grid(BOOKS.slice(0, 39))}${open && BOOKS.findIndex(x => x[0] == open) < 39 ? ch : ''}
<p class="kick" style="margin:14px 0 6px">New Testament</p>${grid(BOOKS.slice(39))}${open && BOOKS.findIndex(x => x[0] == open) >= 39 ? ch : ''}
<p class="mut small" style="margin:10px 0 0">Counts the chapters you've checked off in Hub. Tap a book to see its chapters.</p>`;
  };
  const draw = () => {
    const w = Wd();
    el.innerHTML = `<h1>Bible reading</h1>
<div class="card">
<div class="row"><span>Book</span><b>${esc(w.book)} ${chapters(w.book) > 1 ? `${w.ch} of ${chapters(w.book)}` : ''}</b></div>
<div class="blbar"><i style="width:${(w.ch - 1) / chapters(w.book) * 100}%"></i></div>
<div class="row"><span>Psalms</span><b>${w.ps} of 150</b></div>
<div class="row"><span>Proverbs</span><b>${w.pr} of 31</b></div>
<button class="wide" data-set>Change where I am</button></div>
<p class="mut small">When you finish a book, the next one in the Bible comes up (after ${esc(w.book)}: ${esc(nextBook(w.book))}). Psalms and Proverbs start over when you reach the end.</p>
<h2>The whole Bible</h2>
<div class="card wmap">${map()}</div>
<h2>History</h2>
<input class="search" type="search" data-q placeholder="Search by book or your notes" value="${esc(q)}" aria-label="Search reading history">
<div class="card whist">${history()}</div>`;
  };
  el.addEventListener('input', e => { if ('q' in e.target.dataset) { q = e.target.value.trim(); limit = 30; el.querySelector('.whist').innerHTML = history(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset, w = Wd();
    if ('older' in D) { limit += 60; el.querySelector('.whist').innerHTML = history(); return; }
    if (D.book) { open = open == D.book ? null : D.book; el.querySelector('.wmap').innerHTML = map(); return; }
    if (D.notes) {
      const d = D.notes, l = w.log[d] || [];
      sheet(`Notes · ${Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}`, l.map((e, i) => `<label class="fl">${esc(e.ref)}<input class="t" name="n${i}" value="${esc(e.note || '')}" placeholder="What stood out?" autocomplete="off"></label>`).join(''), f => {
        l.forEach((e, i) => { const v = f[`n${i}`]?.value.trim(); if (v) e.note = v; else delete e.note; });
        state.save(); el.querySelector('.whist').innerHTML = history();
      });
      return;
    }
    if (!('set' in D)) return;
    sheet('Where I am', `<label class="fl">Book<select class="evsel" name="b">${BOOKS.filter(b => !['Psalms', 'Proverbs'].includes(b[0])).map(([b]) => `<option${b == w.book ? ' selected' : ''}>${b}</option>`).join('')}</select></label>
<div class="three"><label class="fl">Chapter<input class="t" name="c" inputmode="numeric" value="${w.ch}"></label><label class="fl">Psalm<input class="t" name="ps" inputmode="numeric" value="${w.ps}"></label><label class="fl">Proverbs<input class="t" name="pr" inputmode="numeric" value="${w.pr}"></label></div>
<p class="mut small">These are the next chapters you'll read.</p>`, f => {
      const b = f.b.value, c = +f.c.value, ps = +f.ps.value, pr = +f.pr.value;
      if (!(c >= 1 && c <= chapters(b))) { toast(`${b} has ${chapters(b)} chapters.`); return false; }
      if (!(ps >= 1 && ps <= 150) || !(pr >= 1 && pr <= 31)) { toast('Psalms go 1–150, Proverbs 1–31.'); return false; }
      Object.assign(w, { book: b, ch: c, ps, pr }); state.save(); draw();
    });
  });
  draw();
}
