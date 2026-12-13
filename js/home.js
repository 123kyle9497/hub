// Home: one screen with the day at a glance, each widget a door into its section.
import * as state from './state.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as T from './timer.js';
import * as Body from './body.js';
import * as Dt from './dates.js';
import * as Wo from './worship.js';
import { summary } from './budget.js';
import { earBal } from './earmarks.js';
import { isDone } from './progress.js';
import { itemStatus } from './today.js';
import { esc, money, catColor, catDot } from './util.js';

const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const ICON = {
  lift: '<svg viewBox="0 0 24 24"><path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5c-.8 0-1.5-.7-1.5-1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/></svg>',
  cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/></svg>',
  cap: '<svg viewBox="0 0 24 24"><path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.7V16c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.3"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
};
const head = (icon, title, href, more = 'Open') => `<div class="wh"><span class="wi">${ICON[icon] || ''}</span><h3>${title}</h3>${href ? `<a href="${href}" class="wmore">${more} ›</a>` : ''}</div>`;

export default function home(el) {
  const draw = () => {
    const td = Dt.today(), mon = Dt.mondayOf(td);
    el.innerHTML = `<div class="hhead"><div><div class="eyebrow">${Dt.fmt(td, { weekday: 'long', month: 'long', day: 'numeric' })}</div><h1>${hello()}</h1></div>${glance(td)}</div>
<div class="dash">${[workoutW(td), worshipW(td), ...stats(td), weekW(td, mon), eventW(), earW(), budgetW(), studyW(td), linksW()].join('')}</div>`;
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

function workoutW(td) {
  const ws = W.onDate(td);
  if (!ws.length) {
    const next = W.shown().filter(w => w.date > td && !isDone(w)).sort((a, b) => a.date.localeCompare(b.date))[0];
    return `<a class="w l wk rest" style="--acc:var(--h-workout)" href="#workout/today">${head('lift', 'Today’s workout')}
<p class="wbig">Rest day</p><p class="mut">${next ? `Next: <b class="ink">${esc(W.title(next))}</b> · ${Dt.fmt(next.date, { weekday: 'long' })}` : 'Nothing planned yet.'}</p>
<span class="btn">Log something you did</span></a>`;
  }
  return `<div class="w l wk" style="--acc:var(--h-workout)">${head('lift', 'Today’s workout', '#workout/today', 'Log')}
${T.running() ? `<a class="wtimer" href="#workout/today">⏱ Timer running</a>` : ''}
${ws.map(w => {
    const n = w.items.length, done = w.items.filter(it => ['done', 'skipped'].includes(itemStatus(it, w))).length;
    return `<a class="wkw" href="#workout/today" style="--c:${catColor(W.category(w))}"><div class="wkt"><b>${esc(W.title(w))}${W.whoTag(w)}</b><span class="${w.completed ? 'ok' : 'mut'}">${w.completed ? '✓ Done' : `${done} of ${n}`}</span></div>
<div class="wkbar"><i style="width:${n ? done / n * 100 : 0}%"></i></div>
<ul>${w.items.slice(0, 6).map(it => { const st = itemStatus(it, w), ex = X.byId(it.ex); return `<li class="${st}">${catDot(ex?.category)}<span>${esc(ex?.name || 'Exercise')}</span><small>${esc(W.itemText(it, w))}</small></li>`; }).join('')}${n > 6 ? `<li class="mut">+ ${n - 6} more</li>` : ''}</ul></a>`;
  }).join('')}</div>`;
}

function worshipW(td) {
  if (!Wo.setup()) return `<div class="w l" style="--acc:var(--h-worship)">${head('book', 'Worship', '#worship')}<p class="mut">Syncing…</p></div>`;
  const rs = Wo.readings(td), n = Wo.streak(td), q = Wo.wscQuestion(), c = Wo.wcfNext();
  const left = rs.filter(r => !r.done).length;
  return `<div class="w l wor" style="--acc:var(--h-worship)">${head('book', 'Worship', '#worship')}
<div class="wst"><span>${left ? `${left} reading${left == 1 ? '' : 's'} left today` : '✓ All read today'}</span>${n ? `<span class="streak">🔥 ${n}</span>` : ''}</div>
${rs.map(r => `<div class="rd${r.done ? ' on' : ''}"><span class="rdl"><small class="mut">${r.label}</small><b>${esc(r.ref)}</b></span><button class="chk" data-read="${r.k}" aria-label="${r.done ? 'Undo' : 'Mark read'}: ${esc(r.ref)}">✓</button></div>`).join('')}
<div class="wmini">${q ? `<a href="#worship">Catechism Q${q.n}<span>${esc(q.q)}</span></a>` : ''}${c ? `<a href="#worship">Confession ${c.ref}<span>${esc(c.t)}</span></a>` : ''}</div></div>`;
}

function stats(td) {
  const b = summary(), d = Body.days(), today = d.find(x => x.date == td);
  const last7 = Array.from({ length: 7 }, (_, i) => Dt.addDays(td, i - 6)).map(x => d.find(y => y.date == x)?.steps ?? 0);
  const wts = d.filter(x => x.weight != null), lw = wts.at(-1), prev = [...wts].reverse().find(x => x.date <= Dt.addDays(td, -30));
  const mx = Math.max(10000, ...last7);
  return [
    `<a class="w s stat${b && b.over < 0 ? ' bad' : ''}"  style="--acc:var(--h-budget)" href="#budget"><span class="sl">Left over</span><b>${b ? money(Math.round(b.over)) : '—'}</b><small>${b ? esc(b.month) : 'Budget'}</small></a>`,
    `<a class="w s stat hl${b && b.final < 0 ? ' bad' : ''}"  style="--acc:var(--h-budget)" href="#budget"><span class="sl">After plans</span><b>${b ? money(Math.round(b.final)) : '—'}</b><small>${b ? (b.final < 0 ? 'short, trim a plan' : b.final > 0 ? 'not planned yet' : 'every dollar has a job') : ''}</small></a>`,
    `<a class="w s stat" style="--acc:var(--h-workout)" href="#workout/body"><span class="sl">Steps today</span><b>${today?.steps != null ? today.steps.toLocaleString() : '—'}</b><span class="spark">${last7.map((v, i) => `<i style="height:${Math.max(4, v / mx * 100)}%" class="${v >= 10000 ? 'hit' : ''}${i == 6 ? ' now' : ''}"></i>`).join('')}</span></a>`,
    `<a class="w s stat" style="--acc:var(--h-workout)" href="#workout/body"><span class="sl">Weight</span><b>${lw ? lw.weight : '—'}</b><small>${lw && prev ? `${lw.weight - prev.weight > 0 ? '+' : ''}${+(lw.weight - prev.weight).toFixed(1)} lb in 30 days` : lw ? `lb · ${Dt.fmt(lw.date, { month: 'short', day: 'numeric' })}` : 'Log it in Body'}</small></a>`,
  ];
}

function weekW(td, mon) {
  const days = Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i));
  const ws = W.shown().filter(w => w.date >= mon && w.date <= days[6]);
  const done = ws.filter(isDone), secs = done.reduce((a, w) => a + (w.duration_sec || 0), 0);
  return `<div class="w m" style="--acc:var(--h-workout)">${head('cal', 'This week', '#workout/plan', 'Plan')}
<div class="wkdays">${days.map(d => { const xs = W.onDate(d); return `<a href="#workout/today/${d}" class="${d == td ? 'today' : ''}${d < td ? ' past' : ''}"><small>${Dt.fmt(d, { weekday: 'narrow' })}</small><b>${+d.slice(8)}</b><i>${xs.map(w => `<em class="${isDone(w) ? 'ok' : ''}" style="--c:${catColor(W.category(w))}"></em>`).join('')}</i></a>`; }).join('')}</div>
<p class="wfoot"><b>${done.length}</b> of ${ws.length} done${secs ? ` · ${Math.round(secs / 60)} min trained` : ''}</p></div>`;
}

function eventW() {
  const e = E.upcoming().find(x => x.date && x.status != 'skipped');
  if (!e) return `<a class="w s" href="#workout/events"><span class="sl">Next event</span><p class="mut">None planned. Add a race or goal.</p></a>`;
  const n = E.daysTo(e.date);
  return `<a class="w s ev" href="#workout/events/e/${e.id}"><span class="sl">Next event</span><b class="evn">${n}</b><small>day${n == 1 ? '' : 's'} to <span class="ink">${esc(e.name)}</span></small></a>`;
}

function earW() {
  const e = state.S.e;
  if (!e) return `<a class="w s" style="--acc:var(--h-budget)" href="#budget/earmarks"><span class="sl">Earmarks</span><p class="mut">Set up in Budget.</p></a>`;
  const tot = e.items.reduce((a, it) => a + earBal(it), 0), g = e.items.find(it => it.goal && earBal(it) < it.goal.amt);
  return `<a class="w s" style="--acc:var(--h-budget)" href="#budget/earmarks"><span class="sl">Earmarked</span><b>${money(Math.round(tot))}</b><small>${g ? `${esc(g.name)}: ${Math.round(earBal(g) / g.goal.amt * 100)}% of goal` : `${e.items.length} earmarks`}</small>${g ? `<div class="blbar"><i style="width:${Math.min(100, earBal(g) / g.goal.amt * 100)}%"></i></div>` : ''}</a>`;
}

function budgetW() {
  const b = summary(); if (!b) return '';
  const ls = b.lines.filter(l => l.plan > 0 || l.spent > 0).map(l => ({ ...l, p: l.plan ? l.spent / l.plan : 2 }))
    .filter(l => l.p < 1 || l.spent > l.plan).sort((a, b2) => (b2.spent > b2.plan) - (a.spent > a.plan) || b2.p - a.p).slice(0, 5);
  return `<div class="w m" style="--acc:var(--h-budget)">${head('cash', esc(b.month), '#budget', 'Budget')}
<div class="bmini"><div><span class="mut">Cash</span><b>${money(Math.round(b.cash))}</b></div><div><span class="mut">Cards</span><b>${money(Math.round(b.owed))}</b></div><div><span class="mut">Still to pay</span><b>${money(Math.round(b.toPay))}</b></div></div>
${ls.map(l => `<div class="bml${l.spent > l.plan ? ' over' : ''}"><div><span>${esc(l.name)}</span><small>${money(Math.round(l.spent))} of ${money(Math.round(l.plan))}</small></div><div class="blbar"><i style="width:${Math.min(100, l.p * 100)}%"></i></div></div>`).join('') || '<p class="mut">Everything is paid for this month.</p>'}</div>`;
}

// Study: what's due this week across course loads, in each course's color
function studyW(td) {
  const st = state.S.st; if (!st) return '';
  const rows = [];
  for (const l of st.loads) for (const k of l.tasks) if (!k.done && k.date <= Dt.addDays(td, 6)) rows.push({ k, l, c: l.courses.find(c => c.id == k.course) });
  rows.sort((a, b) => a.k.date.localeCompare(b.k.date));
  const open = st.topics.reduce((n, t) => n + t.tasks.filter(k => !k.done).length, 0);
  const when = d => (d < td ? 'Late' : d == td ? 'Today' : Dt.fmt(d, { weekday: 'short' }));
  return `<div class="w m" style="--acc:var(--h-study)">${head('cap', 'Study', '#study', 'Plan')}
${rows.slice(0, 5).map(({ k, l, c }) => `<a class="stw" href="#study/l/${l.id}/day/${k.date}" style="--c:${c?.color || 'var(--acc)'}"><i></i><span><b>${esc(k.title)}</b><small>${esc(c?.name || '')}</small></span><em class="${k.date < td ? 'late' : k.date == td ? 'now' : ''}">${when(k.date)}</em></a>`).join('') || '<p class="mut wempty">Nothing due this week.</p>'}
${open ? `<p class="wfoot"><a href="#study/personal">${open} personal task${open == 1 ? '' : 's'} open ›</a></p>` : ''}</div>`;
}

// the day in a line: small status pills beside the greeting
function glance(td) {
  const ws = W.onDate(td), left = Wo.setup() ? Wo.readings(td).filter(r => !r.done).length : null;
  const due = (state.S.st?.loads || []).reduce((n, l) => n + l.tasks.filter(k => !k.done && k.date <= td).length, 0);
  const p = [
    ['workout', '#workout/today', ws.length ? (ws.every(isDone) ? '✓ Workout done' : `${ws.length} workout${ws.length == 1 ? '' : 's'} today`) : 'Rest day'],
    left == null ? null : ['worship', '#worship', left ? `${left} reading${left == 1 ? '' : 's'} left` : '✓ Readings done'],
    state.S.st ? ['study', '#study', due ? `${due} study task${due == 1 ? '' : 's'} due` : 'No study due'] : null,
  ].filter(Boolean);
  return `<div class="glance">${p.map(([h, href, t]) => `<a href="${href}" style="--acc:var(--h-${h})"><i></i>${t}</a>`).join('')}</div>`;
}

function linksW() {
  const L = [['#workout/plan', 'Plan'], ['#workout/history', 'History'], ['#workout/library', 'Library'], ['#workout/body', 'Body'], ['#workout/events', 'Events'], ['#budget/earmarks', 'Earmarks'], ['#budget/trends', 'Trends'], ['#worship/catechism', 'Catechism'], ['#worship/confession', 'Confession'], ['#worship/bible', 'Bible'], ['#study', 'Weber State'], ['#study/personal', 'Personal']];
  return `<div class="w m links"><span class="sl">Jump to</span><div class="lgrid">${L.map(([h, n]) => `<a href="${h}">${n}</a>`).join('')}</div></div>`;
}
