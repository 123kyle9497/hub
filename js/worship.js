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

// The three readings for today: what's next, or what you already checked off today
export function readings(d) {
  const w = Wd(), out = [];
  for (const [k, label] of [['b', 'Book'], ['ps', 'Psalm'], ['pr', 'Proverbs']]) {
    const done = doneToday(d, k);
    const ref = done ? done.ref : k == 'b' ? (chapters(w.book) == 1 ? w.book : `${w.book} ${w.ch}`) : k == 'ps' ? `Psalm ${w.ps}` : `Proverbs ${w.pr}`;
    out.push({ k, label, ref, done });
  }
  return out;
}
export function advance(d, k) {
  const w = Wd(), prev = k == 'b' ? { book: w.book, ch: w.ch } : { [k]: w[k] }, r = readings(d).find(x => x.k == k);
  let msg = '';
  if (k == 'b') { if (w.ch >= chapters(w.book)) { msg = `Finished ${w.book}! Next up: ${nextBook(w.book)}. Change it under “Change where I am”.`; w.book = nextBook(w.book); w.ch = 1; } else w.ch++; }
  else if (k == 'ps') w.ps = w.ps % 150 + 1;
  else w.pr = w.pr % 31 + 1;
  day(d).push({ k, ref: r.ref, prev });
  return msg;
}
export function undo(d, k) {
  const l = Wd().log[d] || [], i = l.findIndex(e => e.k == k); if (i < 0) return;
  const e = l[i];
  if (e.prev) Object.assign(Wd(), e.prev);
  l.splice(i, 1); if (!l.length) delete Wd().log[d];
}
export function streak(td = Dt.today()) {
  const has = d => (Wd().log[d] || []).length;
  let n = 0, d = has(td) ? td : Dt.addDays(td, -1);
  while (has(d)) { n++; d = Dt.addDays(d, -1); }
  return n;
}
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

// ---------- Today ----------
function today(el) {
  let reveal = false;
  const draw = () => {
    const d = Dt.today(), w = Wd(), rs = readings(d), n = streak(d), q = WSC[wscDue() - 1];
    const wcfDone = doneToday(d, 'wcf'), secs = WCF.slice(wcfDone ? wcfDone.from : w.wcf, wcfDone ? wcfDone.to : w.wcf + w.wcfPace);
    el.innerHTML = `<div class="cols"><div class="c1"><section style="order:1"><div class="eyebrow">${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}</div><h1>Worship</h1>
${n ? `<p class="streak">🔥 ${n} day${n == 1 ? '' : 's'} in a row</p>` : ''}
<h2>Read</h2>
<div class="card">${rs.map(r => `<div class="rd${r.done ? ' on' : ''}"><span class="rdl"><small class="mut">${r.label}</small><a href="${link(r.ref)}" target="_blank" rel="noopener"><b>${esc(r.ref)}</b> ↗</a></span><button class="chk" data-read="${r.k}" aria-label="${r.done ? 'Undo' : 'Mark read'}: ${esc(r.ref)}">✓</button></div>`).join('')}</div>
<h2>Catechism</h2>
${w.wscNext > d && !w.known[q.n] ? `<div class="card wq"><p style="margin-top:0">✓ ${known()} of 107 learned. <b>Question ${q.n}</b> comes up ${Dt.fmt(w.wscNext, { weekday: 'long', month: 'short', day: 'numeric' })}.</p><div class="two"><a class="btn" href="${base}/catechism" style="margin:0">Review</a><button data-startq>Start it now</button></div></div>`
  : known() == 107 ? `<div class="card wq"><p style="margin-top:0">🎉 You've learned all 107. Keep them fresh with a review.</p><a class="btn" href="${base}/catechism">Review</a></div>`
  : `<div class="card wq"><small class="mut">Question ${q.n} of 107 · ${known()} learned</small><p class="q">${esc(q.q)}</p>
${reveal ? `<p class="a">${esc(q.a)}</p><div class="two"><button data-know="${q.n}" class="p">I know it</button><button data-hide>Not yet</button></div>` : `<button data-show>Show answer</button>`}</div>`}
</section></div><div class="c2"><section style="order:2"><h2 class="first">Confession</h2>
<div class="card wcf">${secs.length ? secs.map(s => `<div class="wcs"><small class="mut">Chapter ${s.c} · ${esc(s.t)} · ${s.n}</small><p>${esc(s.x)}</p></div>`).join('') : '<p>You finished the Confession. 🎉 Start again under the Confession tab.</p>'}
${secs.length ? `<button class="${wcfDone ? '' : 'p'} wide" data-wcf>${wcfDone ? '✓ Read · Undo' : 'Mark read'}</button>` : ''}
<p class="mut small" style="margin:8px 0 0">${Math.min(w.wcf, 172)} of 172 sections read</p></div></section></div></div>`;
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset, d = Dt.today();
    if (D.read) { if (doneToday(d, D.read)) undo(d, D.read); else { const m = advance(d, D.read); if (m) toast(m); } state.save(); }
    else if ('show' in D) reveal = true;
    else if ('hide' in D) reveal = false;
    else if (D.know) { const w = Wd(); w.known[D.know] = d; if (w.wsc < 107) w.wsc++; w.wscNext = Dt.addDays(d, w.wscPace); reveal = false; state.save(); toast(`Q${D.know} learned`); }
    else if ('startq' in D) { Wd().wscNext = d; state.save(); }
    else if ('wcf' in D) {
      const w = Wd(), done = doneToday(d, 'wcf');
      if (done) { w.wcf = done.from; day(d).splice(day(d).indexOf(done), 1); if (!day(d).length) delete w.log[d]; }
      else { const to = Math.min(172, w.wcf + w.wcfPace); day(d).push({ k: 'wcf', from: w.wcf, to, ref: `WCF ${WCF[w.wcf].ref}` }); w.wcf = to; }
      state.save();
    }
    else return;
    draw();
  });
  draw();
}

// ---------- Catechism ----------
function catechism(el) {
  let mode = 'list', deck = [], i = 0, flip = false, open = new Set();
  const draw = () => {
    const w = Wd(), cur = wscDue();
    if (mode == 'drill') {
      const q = WSC[deck[i] - 1];
      el.innerHTML = `<a class="back" href="#" data-stop>‹ Catechism</a><h1>Review</h1><p class="mut">${i + 1} of ${deck.length}</p>
<div class="card wq flash"><small class="mut">Question ${q.n}</small><p class="q">${esc(q.q)}</p>${flip ? `<p class="a">${esc(q.a)}</p>` : ''}</div>
${flip ? `<div class="two"><button data-got class="p">Got it</button><button data-miss>Missed it</button></div>` : `<button class="p wide" data-flip>Show answer</button>`}`;
      return;
    }
    el.innerHTML = `<h1>Shorter Catechism</h1>
<div class="tiles two-t"><div class="tile"><b>${known()}</b><span>of 107 learned</span></div><div class="tile"><b>Q${cur}</b><span>Working on</span></div></div>
<div class="card"><div class="row"><span>New question every</span><select class="evsel" data-pace>${[[1, 'day'], [3, '3 days'], [7, 'week'], [14, '2 weeks']].map(([n, l]) => `<option value="${n}"${w.wscPace == n ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
<p class="mut small" style="margin:6px 0 0">At this pace you finish around ${Dt.fmt(Dt.addDays(Dt.today(), (107 - known()) * w.wscPace), { month: 'long', year: 'numeric' })}. Mark a question learned on the Today page and the next one comes up.</p></div>
${known() ? `<button class="p wide" data-drill>Review the ${known()} you've learned</button>` : ''}
<div class="card wsclist">${WSC.map(q => `<div class="wsq${w.known[q.n] ? ' on' : ''}${q.n == cur ? ' cur' : ''}"><button class="wsh" data-open="${q.n}"><span class="wn">${q.n}</span><span>${esc(q.q)}</span>${w.known[q.n] ? '<b class="ok">✓</b>' : ''}</button>${open.has(q.n) ? `<p class="a">${esc(q.a)}</p><div class="liact">${w.known[q.n] ? `<button class="sm" data-unknow="${q.n}">Mark not learned</button>` : `<button class="sm" data-know="${q.n}">Mark learned</button>`}${q.n != cur ? `<button class="sm" data-cur="${q.n}">Work on this one</button>` : ''}</div>` : ''}</div>`).join('')}</div>`;
  };
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wscPace = +e.target.value; state.save(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button,[data-stop]'); if (!b) return;
    const D = b.dataset, w = Wd();
    if ('stop' in D) { e.preventDefault(); mode = 'list'; }
    else if (D.open) { const n = +D.open; open.has(n) ? open.delete(n) : open.add(n); }
    else if (D.know) { w.known[D.know] = Dt.today(); if (+D.know == w.wsc && w.wsc < 107) w.wsc++; state.save(); }
    else if (D.unknow) { delete w.known[D.unknow]; state.save(); }
    else if (D.cur) { w.wsc = +D.cur; state.save(); }
    else if ('drill' in D) { deck = Object.keys(w.known).map(Number).sort(() => Math.random() - 0.5); i = 0; flip = false; mode = 'drill'; toTop(); }
    else if ('flip' in D) flip = true;
    else if ('got' in D || 'miss' in D) {
      if ('miss' in D) deck.push(deck[i]);   // missed ones come back at the end
      i++; flip = false;
      if (i >= deck.length) { mode = 'list'; toast('Review done'); }
    }
    else return;
    draw();
  });
  draw();
}

// ---------- Confession ----------
function confession(el) {
  let open = null;
  const draw = () => {
    const w = Wd(), left = 172 - w.wcf, days = Math.ceil(left / w.wcfPace);
    const chs = [...new Set(WCF.map(s => s.c))];
    el.innerHTML = `<h1>Westminster Confession</h1>
<div class="card"><div class="blbar"><i style="width:${w.wcf / 172 * 100}%"></i></div>
<p style="margin:8px 0 4px"><b>${w.wcf} of 172</b> sections read${left ? ` · next is ${WCF[w.wcf].ref}, ${esc(WCF[w.wcf].t)}` : ' · finished!'}</p>
<div class="row"><span>Sections a day</span><select class="evsel" data-pace>${[1, 2, 3, 5].map(n => `<option${w.wcfPace == n ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
${left ? `<p class="mut small" style="margin:6px 0 0">Done in about ${days} days, around ${Dt.fmt(Dt.addDays(Dt.today(), days), { month: 'long', day: 'numeric' })}.</p>` : `<button data-restart>Start again</button>`}</div>
<div class="card wsclist">${chs.map(c => { const ss = WCF.filter(s => s.c == c), read = ss.filter(s => WCF.indexOf(s) < w.wcf).length;
  return `<div class="wsq${read == ss.length ? ' on' : ''}"><button class="wsh" data-ch="${c}"><span class="wn">${c}</span><span>${esc(ss[0].t)}</span><small class="mut">${read}/${ss.length}</small></button>
${open == c ? ss.map(s => `<div class="wcs"><small class="mut">${s.ref}</small><p>${esc(s.x)}</p>${s.p.length ? `<p class="proofs">${s.p.map(r => `<a href="${link(proof(r))}" target="_blank" rel="noopener">${esc(proof(r))}</a>`).join(' ')}</p>` : ''}</div>`).join('') + `<div class="liact"><button class="sm" data-from="${WCF.indexOf(ss[0])}">Start reading here</button></div>` : ''}</div>`; }).join('')}</div>`;
  };
  el.addEventListener('change', e => { if ('pace' in e.target.dataset) { Wd().wcfPace = +e.target.value; state.save(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.ch) open = open == +D.ch ? null : +D.ch;
    else if (D.from) { Wd().wcf = +D.from; state.save(); toast(`Next reading: ${WCF[+D.from].ref}`); }
    else if ('restart' in D) { Wd().wcf = 0; state.save(); }
    else return;
    draw();
  });
  draw();
}

// ---------- Bible: where you are, and history ----------
function bible(el) {
  const draw = () => {
    const w = Wd(), td = Dt.today();
    const days = Object.keys(w.log).sort().reverse().slice(0, 30);
    el.innerHTML = `<h1>Bible reading</h1>
<div class="card">
<div class="row"><span>Book</span><b>${esc(w.book)} ${chapters(w.book) > 1 ? `${w.ch} of ${chapters(w.book)}` : ''}</b></div>
<div class="blbar"><i style="width:${(w.ch - 1) / chapters(w.book) * 100}%"></i></div>
<div class="row"><span>Psalms</span><b>${w.ps} of 150</b></div>
<div class="row"><span>Proverbs</span><b>${w.pr} of 31</b></div>
<button class="wide" data-set>Change where I am</button></div>
<p class="mut small">When you finish a book, the next one in the Bible comes up (after ${esc(w.book)}: ${esc(nextBook(w.book))}). Psalms and Proverbs start over when you reach the end.</p>
<h2>Last 30 days</h2>
<div class="card">${days.map(d => `<div class="row"><span>${Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}${d == td ? ' · today' : ''}</span><span class="mut small" style="text-align:right">${w.log[d].map(e => esc(e.ref)).join(' · ')}</span></div>`).join('') || '<p class="mut">Nothing yet. Check off a reading on the Today page.</p>'}</div>`;
  };
  el.addEventListener('click', e => {
    if (!e.target.closest('[data-set]')) return;
    const w = Wd();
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
