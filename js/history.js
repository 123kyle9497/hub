// History: how much you've trained, and how each exercise is moving against the plan.
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as Dt from './dates.js';
import { cache } from './db.js';
import { isCardio } from './plan.js';
import charts from './charts.js';
import { esc, catDot, catColor, catBadge, CATS } from './util.js';

const base = '#workout/history';
const dur = s => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; };
const RES = { exceeded: ['Exceeded', '▲'], met: ['Met', '✓'], below: ['Below', '▼'] };

import { sessions, isDone, records, num, max, sum, e1rm, PR, prText } from './progress.js';
export { isDone };

// ---------- numbers to chart ----------
const paceMin = p => { const m = String(p || '').match(/(\d+)(?::(\d\d))?/); return m ? +m[1] + (m[2] ? +m[2] / 60 : 0) : null; };
const mmss = v => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`.replace(/:60$/, ':59');
const wt = s => num(s.weight) ?? (s.bw ? 0 : null);
const nz = v => (v ? v : null);
const METRICS = {
  top: { label: 'Top weight', unit: 'lb', f: s => nz(max(s.map(wt).filter(v => v != null))) },
  e1rm: { label: 'Est. 1RM', unit: 'lb', f: s => max(s.map(e1rm).filter(Boolean)) },
  reps: { label: 'Total reps', unit: 'reps', f: s => nz(sum(s.map(x => num(x.reps)).filter(v => v != null))) },
  sets: { label: 'Sets', unit: 'sets', f: s => nz(s.length) },
  vol: { label: 'Volume', unit: 'lb', f: s => nz(sum(s.map(x => (num(x.reps) || 0) * (wt(x) || 0)))) },
  hold: { label: 'Hold', unit: 's', f: s => nz(max(s.map(x => num(x.hold)).filter(v => v != null))) },
  dist: { label: 'Distance', unit: 'mi', f: s => nz(sum(s.map(x => num(x.dist)).filter(v => v != null))) },
  pace: { label: 'Pace', unit: '/mi', f: s => paceMin(s.find(x => paceMin(x.pace))?.pace), fmt: mmss },
};
const fmtV = (m, v) => (METRICS[m].fmt ? METRICS[m].fmt(v) : `${+v.toFixed(1)}`);

// ---------- views ----------
export default function history(el, [view, id]) {
  if (view == 'ex' && id) return detail(el, id);
  if (view == 'charts') { el.innerHTML = `<h1>History</h1>${tabs('charts')}`; return charts(el); }
  overview(el);
}

// History has two pages: the overview and one small chart per exercise
const tabs = on => `<div class="vt hvt">${[['', 'Overview'], ['charts', 'Charts']].map(([k, l]) => `<a class="btn${k == on ? ' on' : ''}" href="${base}${k ? '/' + k : ''}">${l}</a>`).join('')}</div>`;

const RANGES = [['4w', '4 weeks'], ['3m', '3 months'], ['1y', 'This year'], ['all', 'All']];
const rangeStart = r => { const td = Dt.today(); return r == '4w' ? Dt.addDays(Dt.mondayOf(td), -21) : r == '3m' ? Dt.addMonths(td.slice(0, 7), -2) + '-01' : r == '1y' ? td.slice(0, 4) + '-01-01' : '0000'; };

function tally(list) {
  const n = { exceeded: 0, met: 0, below: 0 };
  for (const s of list) if (n[s.result] != null) n[s.result]++;
  return `<span class="tally">${Object.entries(RES).map(([k, [l, g]]) => n[k] ? `<b class="r-${k}" title="${l}">${g} ${n[k]}</b>` : '').join('')}</span>`;
}

// ---------- search ----------
// Every word has to match somewhere in the workout: its name, an exercise, a note, the
// category, or the date ("dec", "2025", "12/3"). Words match the start of a word.
const words = s => String(s || '').toLowerCase().split(/[^a-z0-9/]+/).filter(Boolean);
function hay(w) {
  const d = Dt.parse(w.date), exs = w.items.map(i => X.byId(i.ex)).filter(Boolean);
  return words([W.title(w), w.name, w.notes, w.log_notes, W.category(w), w.completed ? 'done' : '', W.personOf(w) == 'her' ? 'hers her' : '',
    ...exs.map(e => `${e.name} ${e.category}`), ...w.items.map(i => `${i.note || ''} ${i.lognote || ''}`),
    d.toLocaleDateString('en-US', { month: 'long', weekday: 'long' }), d.toLocaleDateString('en-US', { month: 'short', weekday: 'short' }),
    w.date, `${d.getMonth() + 1}/${d.getDate()}`, `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`].join(' '));
}
const hits = (terms, text) => terms.every(t => words(text).some(x => x.startsWith(t)));
const mark = (s, terms) => {
  let h = esc(s);
  for (const t of terms) if (t.length > 1) h = h.replace(new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
  return h;
};

function results(q, cat, shown) {
  const terms = words(q), td = Dt.today();
  const ws = W.shown().filter(w => (!cat || W.category(w) == cat || w.items.some(i => X.byId(i.ex)?.category == cat)))
    .filter(w => { const h = hay(w); return terms.every(t => h.some(x => x.startsWith(t))); })
    .sort((a, b) => b.date.localeCompare(a.date));
  const S = sessions(W.who() == 'both' ? null : W.who());
  const exs = X.search(q, cat).filter(e => S.has(e.id)).slice(0, 6);
  let html = '';
  if (exs.length) html += `<h2>Exercises</h2><div class="card">${exs.map(e => {
    const l = S.get(e.id).filter(s => s.status == 'done' && s.date <= td), last = l.at(-1);
    return `<a class="hx" href="${base}/ex/${e.id}">${catDot(e.category)}<span class="hxn"><b>${mark(e.name, terms)}</b><small>${l.length}× done${last ? ` · last ${Dt.fmt(last.date, { month: 'short', day: 'numeric', year: 'numeric' })} · ${esc(last.cardio ? W.segsText(last.done) : W.setsText(last.done, false))}` : ''}</small></span><span class="chev">›</span></a>`;
  }).join('')}</div>`;
  html += `<h2>Workouts <small class="mut">${ws.length}</small></h2>`;
  let month = '';
  const rows = ws.slice(0, shown).map(w => {
    const m = w.date.slice(0, 7), headm = m != month ? `<div class="hmon">${Dt.monthName(m)}</div>` : ''; month = m;
    // the exercises that matched, with what you did (or the plan, if not logged)
    const its = w.items.filter(i => { const e = X.byId(i.ex); return !terms.length || hits(terms, `${e?.name} ${e?.category} ${i.note || ''} ${i.lognote || ''}`); });
    const show = (its.length ? its : w.items).slice(0, 4);
    const line = i => {
      const e = X.byId(i.ex), cardio = isCardio(e), did = (i.actual?.[cardio ? 'segs' : 'sets'] || []).filter(a => a.done);
      const t = did.length ? (cardio ? W.segsText(did) : W.setsText(did, false)) : W.itemText(i, w);
      return `<div>${catDot(e?.category)}${mark(e?.name || 'Removed exercise', terms)}${t ? ` <span class="mut">${esc(t)}</span>` : ''}${i.lognote ? ` <i class="mut">“${mark(i.lognote, terms)}”</i>` : ''}</div>`;
    };
    const st = isDone(w) ? '<span class="ok">✓</span>' : w.date > td ? '<span class="rbadge mut">Planned</span>' : '<span class="rbadge mut">Not done</span>';
    return `${headm}<a class="hsr" href="#workout/today/${w.date}" style="--c:${catColor(W.category(w))}"><div class="hsh"><b>${mark(W.title(w), terms)}</b>${W.whoTag(w)}${st}<small>${Dt.fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric', year: w.date.slice(0, 4) == td.slice(0, 4) ? undefined : 'numeric' })}</small></div>
<div class="wci">${show.map(line).join('')}${w.items.length > show.length ? `<div class="mut">+ ${w.items.length - show.length} more</div>` : ''}</div>${w.log_notes && hits(terms, w.log_notes) ? `<div class="mut hsn">“${mark(w.log_notes, terms)}”</div>` : ''}</a>`;
  }).join('');
  html += rows ? `<div class="card hsrs">${rows}</div>` : `<p class="mut">No workouts match${cat ? ` in ${cat}` : ''}.</p>`;
  if (ws.length > shown) html += `<button class="more" data-more>Show ${Math.min(30, ws.length - shown)} more</button>`;
  return html;
}

let lastQ = '';
function overview(el) {
  const td = Dt.today(), mon = Dt.mondayOf(td);
  let range = cache.get('hist-range', '3m'), q = lastQ, cat = '', more = false, recentN = 8, found = 30;
  el.innerHTML = `<h1>History</h1>${tabs('')}<div class="bar hsearch"><input type="search" id="hq" placeholder="Search workouts, exercises, notes, dates" value="${esc(q)}" autocomplete="off" enterkeyhint="search"></div><div class="hbody"></div>`;
  const body = el.querySelector('.hbody');
  const draw = () => {
    if (q.trim()) {
      body.innerHTML = `<div class="chips rng">${['', ...CATS].map(c => `<button class="chip${c == cat ? ' on' : ''}" data-cat="${c}">${c ? catDot(c) + ' ' : ''}${c || 'All'}</button>`).join('')}</div>${results(q, cat, found)}`;
      return;
    }
    const ws = W.shown().filter(w => w.date <= td);
    const done = ws.filter(isDone);
    const count = from => done.filter(w => w.date >= from).length;
    const from = rangeStart(range);
    const past = ws.filter(w => w.date >= from && w.date < td);
    const kept = past.filter(isDone).length;
    const skipped = past.filter(w => !isDone(w) && w.items.length && w.items.every(it => it.status == 'skipped')).length;

    // last 12 weeks, stacked by category; hollow = planned but not done
    const weeks = Array.from({ length: 12 }, (_, i) => Dt.addDays(mon, (i - 11) * 7));
    const wk = weeks.map(m => {
      const end = Dt.addDays(m, 7), inw = W.shown().filter(w => w.date >= m && w.date < end);
      const by = {}; for (const w of inw.filter(isDone)) { const c = W.category(w); by[c] = (by[c] || 0) + 1; }
      return { m, by, open: inw.filter(w => !isDone(w)).length, n: inw.filter(isDone).length };
    });
    const top = Math.max(3, ...wk.map(x => x.n + x.open));

    const byCat = {}; for (const w of done.filter(w => w.date >= from)) { const c = W.category(w); byCat[c] = (byCat[c] || 0) + 1; }
    const catMax = Math.max(1, ...Object.values(byCat));

    const S = sessions(W.who() == 'both' ? null : W.who());
    const rows = [...S.entries()].map(([ex, l]) => {
      const e = X.byId(ex), inR = l.filter(s => s.status == 'done' && s.date >= from && s.date <= td);
      const last = l.filter(s => s.status == 'done' && s.date <= td).at(-1);
      return { ex, e, inR, last };
    }).filter(r => r.e && r.inR.length)
      .sort((a, b) => b.inR.length - a.inR.length || b.last.date.localeCompare(a.last.date));
    const recent = done.sort((a, b) => b.date.localeCompare(a.date));

    body.innerHTML = `<div class="cols"><div class="c1"><section style="order:1"><div class="tiles">${[['This week', count(mon)], ['This month', count(td.slice(0, 7) + '-01')], ['This year', count(td.slice(0, 4) + '-01-01')], ['All time', done.length]].map(([l, n]) => `<div class="tile"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
<p class="mut small">Workouts done.</p>
<h2>Last 12 weeks</h2>
<div class="card wkchart"><div class="wkbars">${wk.map(x => `<a href="#workout/plan/month/${x.m.slice(0, 7)}" class="wkcol${x.m == mon ? ' now' : ''}" title="Week of ${Dt.fmt(x.m, { month: 'short', day: 'numeric' })}: ${x.n} done${x.open ? `, ${x.open} not done` : ''}"><span class="wkn">${x.n || ''}</span><span class="stack">${x.open ? `<i class="open" style="height:${x.open / top * 100}%"></i>` : ''}${CATS.filter(c => x.by[c]).reverse().map(c => `<i style="height:${x.by[c] / top * 100}%;--c:${catColor(c)}"></i>`).join('')}</span><small>${Dt.fmt(x.m, { month: 'numeric', day: 'numeric' })}</small></a>`).join('')}</div>
<p class="legend">${CATS.map(c => `<span>${catDot(c)}${c}</span>`).join('')}<span><i class="cdot hollow"></i>Planned, not done</span></p></div>
</section><section style="order:4"><h2>Exercises</h2>
<p class="legend">${Object.entries(RES).map(([k, [l, g]]) => `<span class="r-${k}">${g} ${l}</span>`).join('')}<span class="mut">compared with the plan</span></p>
<div class="card hxlist">${(more ? rows : rows.slice(0, 12)).map(r => `<a class="hx" href="${base}/ex/${r.ex}">${catDot(r.e.category)}<span class="hxn"><b>${esc(r.e.name)}</b><small>${r.inR.length}× · last ${Dt.fmt(r.last.date, { month: 'short', day: 'numeric' })}</small></span>${tally(r.inR)}<span class="chev">›</span></a>`).join('') || `<p class="mut" style="padding:12px 0">Nothing logged in this range yet.</p>`}</div>
${!more && rows.length > 12 ? `<button class="more" data-moreex>Show all ${rows.length} exercises</button>` : ''}</section></div>
<div class="c2"><section style="order:3"><div class="chips rng first">${RANGES.map(([k, l]) => `<button class="chip${k == range ? ' on' : ''}" data-r="${k}">${l}</button>`).join('')}</div>
<div class="card">
<div class="row"><span>Kept to plan</span><b>${past.length ? `${kept} of ${past.length} · ${Math.round(kept / past.length * 100)}%` : '—'}</b></div>
${skipped ? `<div class="row"><span>Skipped</span><b>${skipped}</b></div>` : ''}
${(t => t.length ? `<div class="row"><span>Time trained</span><b>${dur(t.reduce((a, w) => a + w.duration_sec, 0))}</b></div><div class="row"><span>Average workout</span><b>${dur(t.reduce((a, w) => a + w.duration_sec, 0) / t.length)}</b></div>` : '')(done.filter(w => w.date >= from && w.duration_sec > 0))}
${CATS.filter(c => byCat[c]).map(c => `<div class="row catrow"><span>${catDot(c)}${c}</span><span class="cbar"><i style="width:${byCat[c] / catMax * 100}%;--c:${catColor(c)}"></i></span><b>${byCat[c]}</b></div>`).join('') || '<div class="row"><span class="mut">Nothing done in this range yet.</span></div>'}
</div></section>
<section style="order:5"><h2>Recent workouts</h2>
<div class="card">${recent.slice(0, recentN).map(w => `<a class="hx" href="#workout/today/${w.date}">${catDot(W.category(w))}<span class="hxn"><b>${esc(W.title(w))}${W.whoTag(w)}</b><small>${Dt.fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric' })} · ${w.items.length} exercise${w.items.length == 1 ? '' : 's'}${w.duration_sec ? ` · ⏱ ${dur(w.duration_sec)}` : ''}</small></span><span class="chev">›</span></a>`).join('') || '<p class="mut" style="padding:12px 0">No workouts logged yet.</p>'}</div>
${recent.length > recentN ? `<button class="more" data-morerecent>Show more</button>` : ''}</section></div></div>`;
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if ('moreex' in D) more = true;
    else if ('morerecent' in D) recentN += 20;
    else if ('more' in D) found += 30;
    else if (D.r) { range = D.r; cache.set('hist-range', range); }
    else if ('cat' in D) cat = D.cat;
    else return;
    draw();
  });
  const inp = el.querySelector('#hq');
  inp.oninput = () => { q = lastQ = inp.value; found = 30; draw(); };
  inp.onkeydown = e => { if (e.key == 'Escape') { inp.value = q = lastQ = ''; draw(); } };
  const slash = e => { if (!el.isConnected) return removeEventListener('keydown', slash); if (e.key == '/' && !e.target.closest('input,textarea,select')) { e.preventDefault(); inp.focus(); inp.select(); } };
  addEventListener('keydown', slash);
  draw();
  const off = [W.onChange(redraw), X.onChange(redraw)];
  function redraw() { if (!el.isConnected) return off.forEach(f => f()); draw(); }
}

function detail(el, id) {
  let metric = null, person = W.defaultPerson();
  const draw = () => {
    const e = X.byId(id), td = Dt.today();
    if (!e) { el.innerHTML = `<a class="back" href="${base}">‹ History</a><h1>Exercise not found</h1><p class="mut">It may still be loading, or it was removed.</p>`; return; }
    const all = sessions(person).get(id) || [], done = all.filter(s => s.status == 'done' && s.date <= td);
    const cardio = isCardio(e);
    const keys = (cardio ? ['dist', 'pace'] : ['top', 'e1rm', 'reps', 'sets', 'vol', 'hold'])
      .filter(k => all.some(s => METRICS[k].f(s.done) != null || METRICS[k].f(s.plan) != null));
    if (!keys.includes(metric)) metric = keys[0] || null;
    const skipped = all.filter(s => s.status == 'skipped' || s.status == 'missed').length;
    const rec = records(all), recRows = Object.entries(rec.best).filter(([k]) => cardio ? ['dist', 'pace'].includes(k) : !['dist', 'pace'].includes(k));
    el.innerHTML = `<a class="back" href="${base}">‹ History</a>
<h1>${esc(e.name)}</h1>
<div class="hdl">${catBadge(e.category)}<a class="btn sm" href="#workout/library/ex/${e.id}">Library page</a>${W.who() == 'both' ? `<div class="seg wseg sm">${W.PEOPLE.map(([k, l]) => `<button data-pp="${k}" class="${k == person ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}</div>
<div class="tiles">
<div class="tile"><b>${done.length}</b><span>Times done</span></div>
<div class="tile"><b class="sm">${done.length ? Dt.fmt(done.at(-1).date, { month: 'short', day: 'numeric' }) : '—'}</b><span>Last done</span></div>
<div class="tile"><b class="sm">${rec.prs.size}</b><span>Record days</span></div>
<div class="tile">${tally(done).replace('tally', 'tally tbig') || ''}<span>vs plan${skipped ? ` · ${skipped} skipped` : ''}</span></div>
</div>
${recRows.length ? `<h2>Personal records</h2><div class="card">${recRows.map(([k, b]) => `<a class="row" href="#s-${b.date}" data-jump="${b.date}"><span>🏆 ${PR[k].label}</span><span><b>${PR[k].fmt(b.v)}</b> <small class="mut">${Dt.fmt(b.date, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span></a>`).join('')}${!cardio && rec.best.e1rm ? '<p class="mut small" style="margin:8px 0 0">Est. 1-rep max is worked out from your sets of 12 reps or fewer (Epley).</p>' : ''}</div>` : ''}
${keys.length ? `<div class="seg mseg">${keys.map(k => `<button data-m="${k}" class="${k == metric ? 'on' : ''}">${METRICS[k].label}</button>`).join('')}</div>
<div class="card chartcard"><div class="fig" id="fig"></div>
<p class="legend"><span><i class="ln" style="--c:${catColor(e.category)}"></i>What you did</span><span><i class="ln dash"></i>Plan</span>${Object.entries(RES).map(([k, [l]]) => `<span><i class="cdot r-${k}"></i>${l}</span>`).join('')}</p></div>` : ''}
<h2>Every time</h2>
<div class="card">${[...all].reverse().map(s => sessRow(s, e, rec.prs.get(s.w.id))).join('') || '<p class="mut" style="padding:12px 0">Not in any workout yet.</p>'}</div>`;
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { metric = b.dataset.m; draw(); });
    el.querySelectorAll('[data-pp]').forEach(b => b.onclick = () => { person = b.dataset.pp; draw(); });
    el.querySelectorAll('[data-jump]').forEach(a => a.onclick = ev => { ev.preventDefault(); const r = el.querySelector(`[id^="s-${a.dataset.jump}-"]`); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1200); } });
    if (metric) chart(el.querySelector('#fig'), all, metric, catColor(e.category), el, rec.prs);
  };
  draw();
  const off = [W.onChange(redraw), X.onChange(redraw)];
  function redraw() { if (!el.isConnected) return off.forEach(f => f()); draw(); }
}

function sessRow(s, e, pr) {
  const fmtSets = l => (s.cardio ? W.segsText(l) : W.setsText(l, false));
  const pl = fmtSets(s.plan), did = fmtSets(s.done);
  const badge = s.result && RES[s.result] ? `<span class="rbadge r-${s.result}">${RES[s.result][1]} ${RES[s.result][0]}</span>`
    : s.result == 'extra' ? '<span class="rbadge">Added</span>'
    : s.status == 'skipped' ? '<span class="rbadge mut">Skipped</span>' : s.status == 'missed' ? '<span class="rbadge mut">Not done</span>' : '<span class="rbadge mut">Planned</span>';
  const note = s.w.items.filter(it => it.ex == e.id).map(it => it.lognote).filter(Boolean).join(' · ');
  return `<a class="sess" id="s-${s.date}-${s.w.id}" href="#workout/today/${s.date}"><div class="sh"><b>${Dt.fmt(s.date, { weekday: 'short', month: 'short', day: 'numeric', year: s.date.slice(0, 4) == Dt.today().slice(0, 4) ? undefined : 'numeric' })}</b><span class="mut">${esc(W.title(s.w))}</span>${badge}</div>
${pl ? `<div class="sl"><span class="mut">Plan</span>${esc(pl)}</div>` : ''}${s.done.length ? `<div class="sl"><span class="mut">Did</span>${esc(did || 'Done')}</div>` : ''}${note ? `<div class="sl"><span class="mut">Note</span>${esc(note)}</div>` : ''}${pr ? `<div class="prb">🏆 ${esc(prText(pr))}</div>` : ''}</a>`;
}

const RCOL = { exceeded: 'var(--good)', met: '#8fb3ff', below: 'var(--bad)', extra: 'var(--mut)' };
function chart(fig, all, m, color, root, prs = new Map()) {
  const M = METRICS[m], t = d => Dt.parse(d).getTime();
  const act = all.filter(s => s.status == 'done').map(s => ({ s, t: t(s.date), v: M.f(s.done) })).filter(p => p.v != null);
  const plan = all.map(s => ({ s, t: t(s.date), v: M.f(s.plan) })).filter(p => p.v != null);
  const draw = () => {
    const Wd = fig.clientWidth, H = fig.clientHeight;
    if (!Wd) return;
    const pts = [...act, ...plan];
    if (!pts.length) { fig.innerHTML = '<p class="mut empty">No numbers to chart yet.</p>'; return; }
    let x0 = Math.min(...pts.map(p => p.t)), x1 = Math.max(...pts.map(p => p.t));
    if (x1 - x0 < 864e5 * 14) { x0 -= 864e5 * 7; x1 += 864e5 * 7; }
    let y0 = Math.min(...pts.map(p => p.v)), y1 = Math.max(...pts.map(p => p.v));
    const pad = (y1 - y0) * 0.15 || Math.max(1, y1 * 0.1);
    y0 = Math.max(0, y0 - pad); y1 += pad;
    const L = 46, R = 14, T = 12, B = 26;
    const X_ = v => L + (v - x0) / (x1 - x0) * (Wd - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const raw = (y1 - y0) / 4, e10 = 10 ** Math.floor(Math.log10(raw)), f = raw / e10;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e10;
    let g = '';
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) g += `<line x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${fmtV(m, v)}</text>`;
    const months = []; { const d = new Date(x0); d.setDate(1); d.setHours(12); if (d.getTime() < x0) d.setMonth(d.getMonth() + 1); for (; d.getTime() <= x1; d.setMonth(d.getMonth() + 1)) months.push(d.getTime()); }
    const every = Math.ceil(months.length / Math.max(1, Math.floor((Wd - L - R) / 46)));
    months.forEach((v, i) => { if (i % every == 0) g += `<text x="${X_(v)}" y="${H - 6}" text-anchor="middle">${new Date(v).toLocaleDateString('en-US', { month: 'short' })}</text>`; });
    const now = t(Dt.today());
    if (now > x0 && now < x1) g += `<line x1="${X_(now)}" x2="${X_(now)}" y1="${T}" y2="${H - B}" class="today"/><text x="${X_(now) + 4}" y="${T + 10}" class="tl">Today</text>`;
    const line = l => l.length > 1 ? 'M' + l.map(p => `${X_(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join('L') : '';
    const unit = v => `${fmtV(m, v)} ${M.unit}`;
    fig.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}" role="img" aria-label="${esc(M.label)} over time">${g}
<path d="${line(act)}" class="al" style="stroke:${color}"/>
<path d="${line(plan)}" class="pl"/>${plan.length == 1 ? `<circle cx="${X_(plan[0].t)}" cy="${Y(plan[0].v)}" r="4" class="pld"/>` : ''}
${act.filter(p => prs.get(p.s.w.id)?.some(x => x.k == m)).map(p => `<circle cx="${X_(p.t)}" cy="${Y(p.v)}" r="9" class="prring"/>`).join('')}
${act.map(p => `<circle cx="${X_(p.t)}" cy="${Y(p.v)}" r="5.5" fill="${RCOL[p.s.result] || color}" data-go="s-${p.s.date}-${p.s.w.id}"><title>${Dt.fmt(p.s.date, { month: 'short', day: 'numeric' })}: ${unit(p.v)}${(q => q ? ` (plan ${unit(q)})` : '')(M.f(p.s.plan))}</title></circle>`).join('')}</svg>`;
    fig.querySelectorAll('[data-go]').forEach(c => c.onclick = () => { const r = root.querySelector('#' + CSS.escape(c.dataset.go)); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1200); } });
  };
  const ro = new ResizeObserver(draw); ro.observe(fig);
}
