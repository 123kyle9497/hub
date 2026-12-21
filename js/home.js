// Home: one screen with the day at a glance, each widget a door into its section.
import * as state from './state.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as T from './timer.js';
import * as Body from './body.js';
import * as Dt from './dates.js';
import * as Wo from './worship.js';
import * as Jo from './journal.js';
import { summary } from './budget.js';
import { earBal } from './earmarks.js';
import { isDone } from './progress.js';
import { itemStatus } from './today.js';
import { esc, money, catColor, ink } from './util.js';

const hello = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
const plural = (n, w) => `${n} ${w}${n == 1 ? '' : 's'}`;
// a section head on the front page: a small label, a rule, and a way in
const fh = (kick, href, more) => `<div class="fh"><span class="kick">${kick}</span>${href ? `<a href="${href}">${more} <span aria-hidden="true">→</span></a>` : ''}</div>`;

export default function home(el) {
  const draw = () => {
    const td = Dt.today(), mon = Dt.mondayOf(td);
    el.innerHTML = `<div class="front">${mast(td)}${workoutW(td)}${worshipW(td)}${figs(td)}${weekW(td, mon)}${budgetW()}${studyW(td)}${linksW()}</div>`;
  };
  // check off a reading right here
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-read]'); if (!b) return;
    const d = Dt.today();
    if (Wo.readings(d).find(r => r.k == b.dataset.read)?.done) Wo.undo(d, b.dataset.read); else Wo.advance(d, b.dataset.read);
    state.save(); draw();
  });
  draw();
  Wo.load().then(() => el.isConnected && draw()).catch(() => {});
  const offs = [W.onChange(re), X.onChange(re), E.onChange(re), Body.onChange(re)];
  function re() { if (!el.isConnected) return offs.forEach(f => f()); draw(); }
}

// The masthead: the date like a dateline, a greeting, and the day in one sentence
function mast(td) {
  const d = Dt.parse(td), y = d.getFullYear(), doy = Math.round((d - new Date(y, 0, 1)) / 864e5) + 1;
  const ws = W.onDate(td), left = Wo.setup() ? Wo.readings(td).filter(r => !r.done).length : null, b = summary();
  const jd = state.S.j ? Jo.dueToday(td).length : 0;
  const due = (state.S.st?.loads || []).reduce((n, l) => n + l.tasks.filter(k => !k.done && k.date <= td).length, 0);
  const bits = [
    ws.length ? (ws.every(isDone) ? `${esc(W.title(ws[0]))} is done` : `<a href="#workout/today">${esc(W.title(ws[0]))}</a> is on the plan`) : 'it’s a rest day',
    left == null ? '' : left ? `<a href="#worship">${plural(left, 'reading')}</a> left to read` : 'the readings are done',
    jd ? `<a href="#journal">${plural(jd, 'journal entry').replace('entrys', 'entries')}</a> to write` : '',
    due ? `<a href="#study">${plural(due, 'study task')}</a> ${due == 1 ? 'is' : 'are'} due` : '',
    b ? (b.final > 0 ? `<a href="#budget">${money(Math.round(b.final))}</a> still needs a job` : b.final < 0 ? `the budget is <a href="#budget">${money(Math.round(-b.final))}</a> short` : 'every dollar has a job') : '',
  ].filter(Boolean);
  const dek = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}.` : `${bits[0]}.`;
  return `<header class="mast"><div class="mline"><span>${Dt.fmt(td, { weekday: 'long' })}</span><span>${Dt.fmt(td, { month: 'long', day: 'numeric', year: 'numeric' })}</span><span class="mno">No. ${doy}</span></div>
<h1>Good <em>${hello()}</em>.</h1><p class="dek">${dek.charAt(0).toUpperCase() + dek.slice(1)}</p></header>`;
}

function workoutW(td) {
  const ws = W.onDate(td);
  if (!ws.length) {
    const next = W.shown().filter(w => w.date > td && !isDone(w)).sort((a, b) => a.date.localeCompare(b.date))[0];
    return `<section class="fs lead resting" style="--acc:var(--h-workout)">${fh('Training', '#workout/plan', 'Plan')}
<h2 class="hl">A <em>rest</em> day.</h2><p class="lede">${next ? `Next on the plan: <b>${esc(W.title(next))}</b>, ${Dt.fmt(next.date, { weekday: 'long' })}.` : 'Nothing planned yet.'}</p>
<a class="btn" href="#workout/today">Log something you did</a></section>`;
  }
  return `<section class="fs lead" style="--acc:var(--h-workout)">${fh('Today’s training', '#workout/today', 'Log')}
${T.running() ? `<a class="wtimer" href="#workout/today">⏱ Timer running</a>` : ''}
${ws.map(w => {
    const n = w.items.length, done = w.items.filter(it => ['done', 'skipped'].includes(itemStatus(it, w))).length, cat = W.category(w);
    return `<a class="wkw" href="#workout/today" style="--c:${catColor(cat)}"><div class="wkt"><span class="stamp">${esc(cat)}</span><span class="${w.completed ? 'ok' : 'mut'}">${w.completed ? '✓ Done' : `${done} of ${n} done`}</span></div>
<h2 class="hl">${esc(W.title(w))}${W.whoTag(w)}</h2>
<div class="wkbar"><i style="width:${n ? done / n * 100 : 0}%"></i></div>
<ol>${w.items.slice(0, 7).map((it, i) => { const st = itemStatus(it, w), ex = X.byId(it.ex); return `<li class="${st}"><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="x">${esc(ex?.name || 'Exercise')}</span><i></i><small>${esc(W.itemText(it, w))}</small></li>`; }).join('')}${n > 7 ? `<li class="more"><span class="n"></span><span class="x mut">and ${n - 7} more</span></li>` : ''}</ol></a>`;
  }).join('')}</section>`;
}

function worshipW(td) {
  if (!Wo.setup()) return `<section class="fs wor" style="--acc:var(--h-worship)">${fh('Worship', '#worship', 'Open')}<p class="mut loading">Syncing…</p></section>`;
  const rs = Wo.readings(td), n = Wo.streak(td), q = Wo.wscQuestion(), c = Wo.wcfNext();
  const left = rs.filter(r => !r.done).length;
  return `<section class="fs wor" style="--acc:var(--h-worship)">${fh('Worship', '#worship', 'Open')}
<h2 class="hl">The day’s <em>reading</em></h2>
<p class="wst"><span>${left ? `${plural(left, 'reading')} left` : '✓ All read today'}</span>${n ? `<span class="streak">${n}-day streak</span>` : ''}</p>
${rs.map(r => `<div class="rd${r.done ? ' on' : ''}"><span class="rdl"><small>${r.label}</small><b>${esc(r.ref)}</b></span><button class="chk" data-read="${r.k}" aria-label="${r.done ? 'Undo' : 'Mark read'}: ${esc(r.ref)}">✓</button></div>`).join('')}
${q ? `<a class="pq" href="#worship/catechism"><span class="kick">Catechism · Q${q.n}</span><q>${esc(q.q)}</q></a>` : ''}
${c ? `<a class="wcfl" href="#worship/confession"><span class="kick">Confession ${c.ref}</span><span>${esc(c.t)}</span></a>` : ''}</section>`;
}

// Figures: the numbers worth glancing at, set like a newspaper's market row
function figs(td) {
  const b = summary(), d = Body.days(), today = d.find(x => x.date == td);
  const last7 = Array.from({ length: 7 }, (_, i) => Dt.addDays(td, i - 6)).map(x => d.find(y => y.date == x)?.steps ?? 0);
  const wts = d.filter(x => x.weight != null), lw = wts.at(-1), prev = [...wts].reverse().find(x => x.date <= Dt.addDays(td, -30));
  const mx = Math.max(10000, ...last7), e = state.S.e;
  const tot = e ? e.items.reduce((a, it) => a + earBal(it), 0) : 0, g = e?.items.find(it => it.goal && earBal(it) < it.goal.amt);
  const ev = E.upcoming().find(x => x.date && x.status != 'skipped'), en = ev && E.daysTo(ev.date);
  const f = (cls, acc, href, kick, big, note) => `<a class="fg${cls}" style="--acc:var(--h-${acc})" href="${href}"><span class="kick">${kick}</span><b>${big}</b>${note}</a>`;
  return `<div class="figs">${[
    f(b && b.over < 0 ? ' bad' : '', 'budget', '#budget', 'Left over', b ? money(Math.round(b.over)) : '—', `<small>${b ? esc(b.month) : 'Budget'}</small>`),
    f(b && b.final < 0 ? ' bad' : '', 'budget', '#budget', 'After plans', b ? money(Math.round(b.final)) : '—', `<small>${b ? (b.final < 0 ? 'short, trim a plan' : b.final > 0 ? 'not planned yet' : 'every dollar has a job') : ''}</small>`),
    e ? f('', 'budget', '#budget/earmarks', 'Earmarked', money(Math.round(tot)), `<small>${g ? `${esc(g.name)}: ${Math.round(earBal(g) / g.goal.amt * 100)}% of goal` : plural(e.items.length, 'earmark')}</small>${g ? `<span class="blbar"><i style="width:${Math.min(100, earBal(g) / g.goal.amt * 100)}%"></i></span>` : ''}`)
      : f('', 'budget', '#budget/earmarks', 'Earmarks', '—', '<small>Set up in Budget</small>'),
    f('', 'workout', '#workout/body', 'Steps today', today?.steps != null ? today.steps.toLocaleString() : '—', `<span class="spark">${last7.map((v, i) => `<i style="height:${Math.max(4, v / mx * 100)}%" class="${v >= 10000 ? 'hit' : ''}${i == 6 ? ' now' : ''}"></i>`).join('')}</span>`),
    f('', 'workout', '#workout/body', 'Weight', lw ? lw.weight : '—', `<small>${lw && prev ? `${lw.weight - prev.weight > 0 ? '+' : ''}${+(lw.weight - prev.weight).toFixed(1)} lb in 30 days` : lw ? `lb · ${Dt.fmt(lw.date, { month: 'short', day: 'numeric' })}` : 'Log it in Body'}</small>`),
    ev ? f(' ev', 'workout', `#workout/events/e/${ev.id}`, 'Next event', en, `<small>day${en == 1 ? '' : 's'} to <span class="ink">${esc(ev.name)}</span></small>`)
      : f(' ev', 'workout', '#workout/events', 'Next event', '—', '<small>Add a race or goal</small>'),
  ].join('')}</div>`;
}

// The week as a planner spread: one column per day with workouts, coursework and events written in
function weekW(td, mon) {
  const days = Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i));
  const ws = W.shown().filter(w => w.date >= mon && w.date <= days[6]);
  const done = ws.filter(isDone), secs = done.reduce((a, w) => a + (w.duration_sec || 0), 0);
  const tasks = [];
  for (const l of state.S.st?.loads || []) for (const k of l.tasks) if (k.date >= mon && k.date <= days[6]) tasks.push({ k, c: l.courses.find(c => c.id == k.course) });
  const range = `${Dt.fmt(mon, { month: 'short', day: 'numeric' })} – ${Dt.fmt(days[6], mon.slice(5, 7) == days[6].slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
  return `<section class="fs week" style="--acc:var(--h-home)">${fh('The week', '#workout/plan', 'Plan')}
<h2 class="hl">${range}</h2>
<div class="plan7">${days.map(d => {
    const xs = W.onDate(d), ks = tasks.filter(t => t.k.date == d), es = E.onDate(d);
    const items = [...es.map(e => `<li class="pe">⚑ ${esc(e.name)}</li>`),
      ...xs.map(w => `<li class="pw${isDone(w) ? ' ok' : ''}" style="--c:${catColor(W.category(w))}"><i></i>${esc(W.title(w))}</li>`),
      ...ks.map(({ k, c }) => `<li class="ps${k.done ? ' ok' : ''}" style="--c:${ink(c?.color)}"><i></i>${esc(k.title)}</li>`)];
    return `<a href="#workout/today/${d}" class="pd${d == td ? ' today' : ''}${d < td ? ' past' : ''}"><span class="pdh"><small>${Dt.fmt(d, { weekday: 'short' })}</small><b>${+d.slice(8)}</b></span><ul>${items.join('') || '<li class="none">—</li>'}</ul></a>`;
  }).join('')}</div>
<p class="wfoot">${ws.length ? `<b>${done.length}</b> of ${plural(ws.length, 'workout')} done` : 'No workouts planned'}${secs ? ` · ${Math.round(secs / 60)} min trained` : ''}${tasks.length ? ` · <b>${tasks.filter(t => t.k.done).length}</b> of ${plural(tasks.length, 'study task')} done` : ''}</p></section>`;
}

// The budget as a page from a ledger: balances with leaders, then the lines to watch
function budgetW() {
  const b = summary(); if (!b) return '';
  const ls = b.lines.filter(l => l.plan > 0 || l.spent > 0).map(l => ({ ...l, p: l.plan ? l.spent / l.plan : 2 }))
    .filter(l => l.p < 1 || l.spent > l.plan).sort((a, b2) => (b2.spent > b2.plan) - (a.spent > a.plan) || b2.p - a.p).slice(0, 5);
  const lr = (n, v, cls = '') => `<div class="lr${cls}"><span>${n}</span><i></i><b>${money(Math.round(v))}</b></div>`;
  return `<section class="fs ledger" style="--acc:var(--h-budget)">${fh('The ledger', '#budget', 'Budget')}
<h2 class="hl">${esc(b.month)}</h2>
<div class="lgr">${lr('Cash on hand', b.cash)}${lr('Owed on cards', b.owed)}${lr('Still to pay', b.toPay)}${lr('After plans', b.final, ' tot' + (b.final < 0 ? ' neg' : ''))}</div>
<span class="kick wl">Lines to watch</span>
${ls.map(l => `<div class="bml${l.spent > l.plan ? ' over' : ''}"><div><span>${esc(l.name)}</span><small>${money(Math.round(l.spent))} of ${money(Math.round(l.plan))}</small></div><div class="blbar"><i style="width:${Math.min(100, l.p * 100)}%"></i></div></div>`).join('') || '<p class="mut">Everything is paid for this month.</p>'}</section>`;
}

// Study: what's due this week across course loads, and what's on the nightstand
function studyW(td) {
  const st = state.S.st; if (!st) return '';
  const rows = [];
  for (const l of st.loads) for (const k of l.tasks) if (!k.done && k.date <= Dt.addDays(td, 6)) rows.push({ k, l, c: l.courses.find(c => c.id == k.course) });
  rows.sort((a, b) => a.k.date.localeCompare(b.k.date));
  const open = st.topics.reduce((n, t) => n + t.tasks.filter(k => !k.done).length, 0);
  const books = st.topics.flatMap(t => t.books.filter(b => b.status == 'reading').map(b => ({ b, t }))).slice(0, 3);
  const when = d => (d < td ? 'Late' : d == td ? 'Today' : Dt.fmt(d, { weekday: 'short' }));
  return `<section class="fs study" style="--acc:var(--h-study)">${fh('Coursework', '#study', 'This week')}
<h2 class="hl">Due this <em>week</em></h2>
${rows.slice(0, 6).map(({ k, l, c }) => `<a class="stw" href="#study/l/${l.id}/day/${k.date}" style="--c:${ink(c?.color)}"><em class="${k.date < td ? 'late' : k.date == td ? 'now' : ''}">${when(k.date)}</em><span><b>${esc(k.title)}</b><small><i></i>${esc(c?.name || '')}</small></span></a>`).join('') || '<p class="mut wempty">Nothing due this week.</p>'}
${books.length || open ? `<div class="night" style="--acc:var(--h-personal)"><span class="kick">On my own</span>${books.map(({ b, t }) => `<a href="#study/personal/${t.id}"><b>${esc(b.title)}</b>${b.author ? `<small>${esc(b.author)}</small>` : ''}</a>`).join('')}${open ? `<a class="nopen" href="#study/personal">${plural(open, 'personal task')} open →</a>` : ''}</div>` : ''}</section>`;
}

function linksW() {
  const L = [['#workout/plan', 'Plan'], ['#workout/history', 'History'], ['#workout/library', 'Library'], ['#workout/body', 'Body'], ['#workout/events', 'Events'], ['#budget/earmarks', 'Earmarks'], ['#budget/trends', 'Trends'], ['#worship/catechism', 'Catechism'], ['#worship/confession', 'Confession'], ['#worship/bible', 'Bible'], ['#journal', 'Journal'], ['#journal/history', 'Journal history'], ['#study/weber', 'Weber State'], ['#study/personal', 'Personal']];
  return `<div class="idx"><span class="kick">Index</span><p>${L.map(([h, n]) => `<a href="${h}">${n}</a>`).join('<span aria-hidden="true"> · </span>')}</p></div>`;
}
