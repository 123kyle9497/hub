// Your usual week: one sheet that gives each thing its days and times once. Saving it makes repeating blocks, so every
// week ahead fills in, and any single day can still be moved on its own. The first time, it starts from what the app
// already knows (planned workouts, readings, journals, courses, books). After that it shows what repeats on the
// planner, so the shape of the week can be changed in one place.
// Opened by anything with data-usual on it.
import * as state from './state.js';
import { cache } from './db.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as U from './studyutil.js';
import * as W from './workouts.js';
import { cadText } from './journal.js';
import { paint, paintBlock, blockTitle, nowMins } from './plansheet.js';
import { $, $$, esc, sheet, toast } from './util.js';
import { ic } from './icons.js';

const ALL = [0, 1, 2, 3, 4, 5, 6], q15 = n => Math.ceil(n / 15) * 15;
const list = a => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const names = (l, n = 3) => (l.length > n ? `${l.slice(0, n - 1).join(', ')} and ${l.length - n + 1} more` : list(l));
const weekly = b => b.rep && ['day', 'week'].includes(b.rep.f) && (b.rep.n || 1) == 1 && !(b.rep.until && b.rep.until < Dt.today());
export const isSet = () => D.blocks().some(b => b.rep);

// ---------- the rows ----------
// A row: { b: the repeating block it came from, on, refs, title, name, sub, sec, k, days, at, len, want, from, until }
function build(first) {
  const td = Dt.today(), s = state.S, soon = Dt.addDays(td, 45), rows = [];
  for (const b of D.blocks().filter(weekly)) {
    const days = b.rep.f == 'day' ? ALL : b.rep.days?.length ? b.rep.days : [D.dow(b.d)];
    rows.push({ b, on: true, refs: b.refs || [], title: b.title || '', days: new Set(days), at: b.at, len: b.len, k: paintBlock(b) });
  }
  const used = new Set(rows.flatMap(r => r.refs)), called = re => rows.some(r => !r.refs.length && re.test(r.title));
  const add = o => rows.push({ on: false, refs: [], title: '', at: null, len: 30, days: new Set(), ...o });
  // yours
  if (!called(/work|job|office|shift/i)) { const a = D.areas().find(x => x.id == 'work' || /^work$/i.test(x.name)); add({ title: 'Work', sub: 'Or school, or a shift', area: a?.id, days: new Set([0, 1, 2, 3, 4]), at: 480, len: 540 }); }
  if (s.w && !called(/church|worship|service|mass\b/i)) add({ title: 'Church', sub: 'Sunday morning', days: new Set([6]), at: 600, len: 90 });
  // workouts: the days that have one, together when they take about as long
  const ahead = W.all().filter(w => W.personOf(w) == 'me' && !w.completed && w.date >= td && w.date <= Dt.addDays(td, 63));
  if (!used.has('wd') && ahead.length) {
    const mid = l => [...l].sort((a, b) => a - b)[l.length >> 1], per = ALL.map(i => { const l = ahead.filter(w => D.dow(w.date) == i); return { i, l, len: l.length ? Math.max(30, q15(mid(l.map(w => So.resolve('wo:' + w.id).est)))) : 0 }; }).filter(x => x.l.length);
    for (const end of [false, true]) {
      let g = null; const gs = [];
      for (const x of per.filter(x => (x.i > 4) == end).sort((a, b) => a.len - b.len)) { if (!g || x.len - g.min > 15) gs.push(g = { min: x.len, len: x.len, days: [] }); g.len = Math.max(g.len, x.len); g.days.push(x.i); }
      for (const g of gs.sort((a, b) => Math.min(...a.days) - Math.min(...b.days))) add({ on: first, refs: ['wd'], days: new Set(g.days), len: g.len, want: end ? 480 : 360 });
    }
  }
  // worship: one sitting for whatever of it isn't on the planner yet
  const wo = s.w ? ['rd', 'wsc', 'wcf'].filter(k => !used.has(k) && !(s.w.hide || {})[k]).map(k => So.resolve(k)).filter(Boolean) : [];
  if (wo.length) add({ on: first, refs: wo.map(x => x.key), days: new Set(ALL), len: wo.reduce((n, x) => n + So.lenFor(x), 0), want: 390 });
  for (const j of s.j?.journals || []) {
    const key = 'jr:' + j.id; if (used.has(key) || j.cadence == 'monthly') continue;
    const early = /morning|devotion|quiet time/i.test(`${j.name} ${j.topic}`);
    add({ on: first, refs: [key], days: new Set(j.cadence == 'days' ? j.days || [] : j.cadence == 'weekly' ? [6] : ALL), len: So.lenFor(So.resolve(key)), want: early ? 390 : 1260 });
  }
  // study: courses this term, books being read, topics with an aim or nothing else to go by
  for (const l of (s.st?.loads || []).filter(l => l.end >= td && l.start <= soon)) for (const c of l.courses) {
    const key = `co:${l.id}:${c.id}`; if (used.has(key)) continue;
    const after = (c.days || []).map(i => i + 1).filter(i => i < 6), cls = U.classTime(c);
    add({ refs: [key], days: new Set(after.length ? after : [1, 3]), len: +c.ses || So.lenFor(So.resolve(key)), want: 1140, from: l.start, until: l.end, sub: `Study time${cls && c.days?.length ? `, besides class ${c.days.map(i => Dt.DOW[i]).join(' ')}` : ''}` });
  }
  for (const t of s.st?.topics || []) {
    const bs = t.books.filter(b => b.status == 'reading'); for (const b of bs) { const key = `bk:${t.id}:${b.id}`; if (!used.has(key)) add({ refs: [key], days: new Set(ALL), len: +b.ses || So.lenFor(So.resolve(key)), want: 1290, sub: `Reading · ${t.name}` }); }
    if ((t.wk || !bs.length) && !used.has('tp:' + t.id)) add({ refs: ['tp:' + t.id], days: new Set([5]), len: +t.ses || So.lenFor(So.resolve('tp:' + t.id)), want: 600, sub: 'Topic' });
  }
  rows.forEach(dress);
  const ord = ['mine', 'workout', 'worship', 'journal', 'study', 'budget'];
  return rows.map((r, i) => [r, i]).sort((a, b) => ord.indexOf(a[0].sec) - ord.indexOf(b[0].sec) || (b[0].on - a[0].on) || a[1] - b[1]).map(x => x[0]);
}
// what a row is called, and its color
function dress(r) {
  const its = r.refs.map(k => So.resolve(k)).filter(Boolean), one = its[0];
  r.sec = r.b?.sec || one?.sec || (r.refs[0] == 'wd' ? 'workout' : 'mine'); r.k ||= paint(r.sec, r.area);
  if (r.refs[0] == 'wd') { r.name = r.title || 'Workout'; r.sub = null; }
  else if (r.refs.length > 1 && its.every(i => i.sec == 'worship')) { r.name = r.title || 'Worship'; r.sub = names(r.refs.map(k => ({ rd: 'Bible reading', wsc: 'Catechism', wcf: 'Confession' }[k]))).toLowerCase().replace(/^bible/, 'Bible').replace(/^c/, 'C'); }
  else if (one && !r.title) { r.name = ['rd', 'wsc', 'wcf'].includes(one.key) ? { rd: 'Bible reading', wsc: 'Catechism', wcf: 'Confession' }[one.key] : one.title; const j = one.key.startsWith('jr:') && state.S.j.journals.find(x => 'jr:' + x.id == one.key); r.sub ??= j ? cadText(j) : one.sub; }
  else { r.name = r.title || (r.b ? blockTitle({ b: r.b, d: r.b.d }) : ''); r.sub ??= ''; }
}
const work = r => { const td = Dt.today(), n = new Map(); for (const w of W.all()) if (W.personOf(w) == 'me' && !w.completed && w.date >= td && w.date <= Dt.addDays(td, 63) && r.days.has(D.dow(w.date))) n.set(W.title(w), (n.get(W.title(w)) || 0) + 1); return names([...n].sort((a, b) => b[1] - a[1]).map(x => x[0])) || 'No workouts planned on these days'; };

// ---------- the sheet ----------
export function usualWeek() {
  if (!D.setup()) return;
  const td = Dt.today(), first = !isSet(), rows = build(first), was = new Map(rows.filter(r => r.b).map(r => [r, JSON.stringify([r.at, r.len, [...r.days].sort()])]));
  // class times, from the two weeks after the term begins or after today
  const load = (state.S.st?.loads || []).filter(l => l.end >= td && l.start <= Dt.addDays(td, 45)).sort((a, b) => a.start.localeCompare(b.start))[0], base = load && load.start > td ? load.start : td;
  const classes = [...new Map(Array.from({ length: 14 }, (_, i) => Dt.addDays(base, i)).flatMap(d => So.fixed(d).map(f => [`${D.dow(d)} ${f.id} ${f.at}`, { ...f, day: D.dow(d) }]))).values()];
  const hits = (r, at) => rows.some(x => x != r && x.on && x.at != null && at < x.at + x.len && at + r.len > x.at && [...r.days].some(i => x.days.has(i))) || classes.some(c => r.days.has(c.day) && at < c.at + c.len && at + r.len > c.at);
  // the wanted time, or the nearest one that's free on all its days; a little later is better than earlier
  const place = r => Array.from({ length: 96 }, (_, i) => i * 15).filter(t => t >= 300 && t + r.len <= 1410 && !hits(r, t)).sort((x, y) => far(x, r) - far(y, r))[0] ?? r.want, far = (t, r) => (t < r.want ? 2 * (r.want - t) : t - r.want);
  for (const r of rows) if (r.on && r.at == null) r.at = place(r);

  const rowHtml = r => { const i = rows.indexOf(r); return `<div class="uwr${r.on ? ' on' : ''}" data-r="${i}" style="${r.k}"><div class="uwh"><i class="uwi">${ic(r.sec)}</i><span class="uwn">${r.own ? `<input class="t" name="t${i}" placeholder="What is it?" aria-label="What is it?" autocomplete="off" value="${esc(r.title)}">` : `<b>${esc(r.name)}</b><small>${esc(r.sub ?? work(r))}</small>`}</span><label class="switch"><input type="checkbox" name="on${i}"${r.on ? ' checked' : ''} aria-label="${esc(r.name || 'This')}, every week"><span></span></label></div>
<div class="uwb"><div class="wdays show">${Dt.DOW.map((d, n) => `<label><input type="checkbox" name="d${i}" value="${n}"${r.days.has(n) ? ' checked' : ''}><span>${d[0]}</span><b class="vh">${d}</b></label>`).join('')}</div>
<div class="uwt"><input type="time" name="a${i}" step="300" value="${r.at == null ? '' : D.hm(r.at)}" aria-label="Starts"><span>to</span><input type="time" name="z${i}" step="300" value="${r.at == null ? '' : D.hm(r.at + r.len)}" aria-label="Ends"><small></small><button type="button" class="icb" data-more="${i}" aria-label="Another time for ${esc(r.name || 'this')}" title="Another time, on other days">${ic('copy')}</button></div><p class="uwc" hidden></p></div></div>`; };
  const f = sheet('Your usual week', `<p class="shsub">Give each thing its days and times once and every week ahead fills in. You can still move or skip any single day.</p>
<div class="uwg"><div class="uwl">${rows.map(rowHtml).join('')}<button type="button" class="addln" data-own>${ic('plus')}Something else</button></div><div class="uws"><div class="uwp" aria-hidden="true"></div><p class="ovl" aria-live="polite"></p></div></div>`, save, first ? 'Put it on the planner' : 'Save');
  f.classList.add('uwsheet');
  const box = n => f.elements[n], host = r => $(`[data-r="${rows.indexOf(r)}"]`, f);

  // everything worked out from the rows; the boxes themselves are left alone
  function sums() {
    const on = rows.filter(r => r.on && r.at != null);
    for (const r of rows) {
      const h = host(r); if (!r.on) continue;
      const over = new Map(), put = (n, i) => over.set(n, [...(over.get(n) || []), i]);
      for (const i of r.days) { for (const x of on) if (x != r && x.days.has(i) && r.at < x.at + x.len && r.at + r.len > x.at && (r.len < x.len || (r.len == x.len && rows.indexOf(r) > rows.indexOf(x)))) put(x.name || 'something else', i); for (const c of classes) if (c.day == i && r.at < c.at + c.len && r.at + r.len > c.at && r.len < 300) put(`${c.title} class`, i); }
      const say = r.bad ? 'It has to end after it starts.' : !r.days.size ? 'Pick at least one day.' : over.size ? `Overlaps ${list([...over].map(([n, d]) => `${n} on ${list(d.sort((a, b) => a - b).map(i => Dt.DOW[i]))}`))}.` : '';
      const p = $('.uwc', h); p.hidden = !say; p.textContent = say; p.classList.toggle('bad', !!r.bad || !r.days.size);
      $('.uwt small', h).textContent = r.bad ? '' : D.dur(r.len); if (r.refs[0] == 'wd') $('.uwn small', h).textContent = work(r);
    }
    const a = Math.min(300, ...on.map(r => r.at)), z = Math.max(1380, ...on.map(r => r.at + r.len)), y = m => `${((m - a) / (z - a) * 100).toFixed(2)}%`;
    const bar = (at, len, k, n, cls = '') => `<i class="${cls}${len < 45 ? ' thin' : ''}" style="top:${y(at)};height:${(len / (z - a) * 100).toFixed(2)}%;${k}"><span>${esc(n)}</span></i>`;
    $('.uwp', f).innerHTML = `<div class="uwhr">${Array.from({ length: 25 }, (_, h) => h * 60).filter(m => m >= a && m <= z && m % 180 == 0).map(m => `<small style="top:${y(m)}">${D.clock(m).replace(':00', '').replace(' ', '')}</small>`).join('')}</div>${Dt.DOW.map((d, i) => `<div class="uwd"><b>${d[0]}</b><div>${classes.filter(c => c.day == i).map(c => bar(c.at, c.len, `--k:${c.dot}`, c.title, 'cls')).join('')}${[...on].sort((p, q) => q.len - p.len).filter(r => r.days.has(i)).map(r => bar(r.at, r.len, r.k, r.name || '')).join('')}</div></div>`).join('')}`;
    const by = new Map(); for (const r of on) { const n = r.sec == 'mine' ? r.name || 'Something else' : So.SEC[r.sec].name, x = by.get(n) || by.set(n, { n, k: r.k, m: 0 }).get(n); x.m += r.len * r.days.size; }
    $('.ovl', f).innerHTML = [...by.values()].filter(x => x.m).sort((p, q) => q.m - p.m).map(x => `<span style="${x.k}"><i></i>${esc(x.n)} <b>${D.dur(x.m)}</b></span>`).join('') || '<span>Switch something on to see your week take shape.</span>';
  }
  const fill = r => { const i = rows.indexOf(r); for (const [n, v] of [['a', r.at], ['z', r.at + r.len]]) { const b = box(n + i); if (b != document.activeElement) b.value = D.hm(v % 1440); } };
  const insert = (r, after) => { rows.push(r); dress(r); after.insertAdjacentHTML(after.matches('.uwr') ? 'afterend' : 'beforebegin', rowHtml(r)); sums(); return host(r); };

  f.addEventListener('change', e => {
    const m = e.target.name?.match(/^(on|d|a|z)(\d+)$/); if (!m) return; const r = rows[+m[2]], t = e.target;
    if (m[1] == 'on') { r.on = t.checked; if (r.on && r.at == null) { r.at = place(r); fill(r); } host(r).classList.toggle('on', r.on); }
    if (m[1] == 'd') t.checked ? r.days.add(+t.value) : r.days.delete(+t.value);
    if (m[1] == 'a') { const v = D.fromHM(t.value); if (v == null) return; r.at = v; r.len = Math.min(r.len, 1440 - v); r.bad = false; fill(r); }
    if (m[1] == 'z') { const v = D.fromHM(t.value); if (v == null) return; const end = v || 1440; r.bad = end <= r.at; if (!r.bad) r.len = end - r.at; }
    sums();
  });
  f.addEventListener('input', e => { const m = e.target.name?.match(/^t(\d+)$/); if (m) { const r = rows[+m[1]]; r.title = r.name = e.target.value.trim(); sums(); } });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-more],[data-own]'); if (!b) return;
    if (b.dataset.own != null) { const r = { on: true, own: true, refs: [], title: '', days: new Set([0, 1, 2, 3, 4]), len: 60, want: 1080, at: 1080 }; r.at = place(r); $('input', insert(r, b)).focus(); return; }
    // the same thing again, on days it doesn't have yet
    const r = rows[+b.dataset.more], h = insert({ ...r, b: null, copy: r.b, k: r.k, sub: r.sub, days: new Set() }, host(r)); $('.wdays input', h).focus(); h.scrollIntoView({ block: 'nearest' });
  });

  function save() {
    const bad = rows.find(r => r.on && (r.bad || !r.days.size || (r.own && !r.title)));
    if (bad) { toast(bad.own && !bad.title ? 'Say what it is first.' : bad.bad ? `${bad.name} has to end after it starts.` : `Pick a day for ${bad.name}, or switch it off.`); host(bad).scrollIntoView({ block: 'center' }); return false; }
    const now = nowMins(), days = []; let off = 0;
    D.change('Usual week set', p => {
      for (const r of rows) {
        const b = r.b && p.blocks.find(x => x.id == r.b.id), set = [...r.days].sort((x, y) => x - y); if (r.b && !b) continue;
        if (b ? r.on && was.get(r) == JSON.stringify([r.at, r.len, set]) : !r.on) continue;
        // from today, unless today's has already been or gone by
        let start = (r.on ? r.at : b.at) <= now || b?.dn?.[td] ? Dt.addDays(td, 1) : td;
        if (r.on) {
          const src = b || r.copy, n = src ? JSON.parse(JSON.stringify(src)) : { title: r.refs.length == 1 ? '' : r.name, ...(r.refs.length && { refs: r.refs, was: r.name }), ...(r.area && { area: r.area }) };
          const until = src ? src.rep.until : r.until; let d = [start, r.from || '', b?.d || ''].sort().at(-1); while (!set.includes(D.dow(d))) d = Dt.addDays(d, 1);
          if (!until || d <= until) {
            // days already moved, skipped or done keep what was done to them
            for (const k of ['skip', 'dn', 'ck']) { const l = b ? Object.entries(n[k] || {}).filter(([x]) => x >= start) : []; if (l.length) n[k] = Object.fromEntries(l); else delete n[k]; }
            p.blocks.push(Object.assign(n, { id: D.uid(), d, at: r.at, len: r.len, rep: { f: 'week', n: 1, days: set, ...(until && { until }) } })); days.push(d);
          }
        } else off++;
        if (b) { if (b.d >= start) p.blocks.splice(p.blocks.indexOf(b), 1); else b.rep = { ...b.rep, until: Dt.addDays(start, -1) }; }
      }
    });
    if (!days.length && !off) { toast(first ? 'Nothing was switched on, so nothing changed.' : 'Nothing changed.'); return; }
    // show it where there's something to see: the fullest of the coming days
    const best = Array.from({ length: 8 }, (_, i) => Dt.addDays(td, i)).reduce((m, d) => (D.on(d).length > D.on(m).length ? d : m)), to = days.length && `#planner/${matchMedia('(min-width:860px)').matches ? 'week' : 'day'}/${best}`;
    if (first && to) { location.hash = to; toast('Your usual week is on the planner.', ['Undo', () => D.undo()]); }
    else toast('Your usual week is saved.', to ? ['Show', () => { location.hash = to; }] : ['Undo', () => D.undo()]);
  }
  sums();
}

// ---------- the invitation ----------
// Shown on an empty planner until there's something that repeats, or it's waved away
export const invite = () => (isSet() || cache.get('nousual', false) ? '' : `<div class="usc"><i>${ic('repeat')}</i><p><b>Start with your usual week</b><span>Give work, workouts, reading and study their times once. Every week ahead fills in.</span></p><div class="acts"><button type="button" class="p" data-usual>Set it up</button><button type="button" data-nousual>Not now</button></div></div>`);
document.addEventListener('click', e => {
  if (e.target.closest('[data-usual]')) { e.preventDefault(); usualWeek(); }
  if (e.target.closest('[data-nousual]')) { cache.set('nousual', true); $$('.usc').forEach(x => x.remove()); }
});
