// Planner › Overview (#planner/overview): every section on one page. How full the next seven days are, what each
// section has open, and what still has no time. Each card is a door into its section.
import * as state from './state.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as T from './timer.js';
import * as Body from './body.js';
import * as Food from './food.js';
import * as Fuel from './fuel.js';
import { num, span } from './foodview.js';
import { total } from './macros.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as Wo from './worship.js';
import * as Jo from './journal.js';
import * as Pg from './program.js';
import { paint, planChip, checkPart, dayLoad, blockTitle, paintBlock, nowMins } from './plansheet.js';
import { itemRow, rowClick, rowPart } from './todos.js';
import { openQuick } from './quick.js';
import { summary } from './budget.js';
import { earBal } from './earmarks.js';
import { isDone } from './progress.js';
import { $, esc, money, catDot, cap } from './util.js';
import { ic } from './icons.js';

const hello = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
const plural = (n, w) => `${n} ${n == 1 ? w : w.endsWith('entry') ? w.slice(0, -1) + 'ies' : w + 's'}`;
const usd = v => money(Math.round(v));
const bar = p => `<span class="pbar"><i style="width:${Math.max(0, Math.min(100, p * 100))}%"></i></span>`;

export default function home(el) {
  el.className = 'page';
  const draw = () => {
    const td = Dt.today(), all = So.toPlan(td, { ahead: 7, all: true }).filter(g => g.id != 'free').flatMap(g => g.items), of = s => all.filter(x => x.sec == s && !x.done);
    el.innerHTML = `<div class="ov"><div class="ovt">${mast(td)}${ahead(td)}</div>
<div class="ovg"><div>${workoutC(td, of('workout'))}${journalC(td, of('journal'))}</div><div>${worshipC(td, of('worship'))}${budgetC(of('budget'))}</div><div>${mineC(of('mine'))}${studyC(of('study'))}</div></div></div>`;
  };
  el.addEventListener('click', e => {
    const q = s => e.target.closest(s), td = Dt.today(); let x;
    if (rowClick(e, draw)) return;
    if ((x = q('[data-rd]'))) return checkPart('rd', x.dataset.rd, td);
    if (q('[data-addmine]')) return openQuick();
  });
  el.addEventListener('change', rowPart);
  draw();
  Wo.load().then(() => el.isConnected && draw()).catch(() => {});
  const offs = [D.onChange(re), W.onChange(re), X.onChange(re), E.onChange(re), Body.onChange(re), Food.onChange(re)];
  function re() { if (!el.isConnected) return offs.forEach(f => f()); draw(); }
}

// ---------- the day in a sentence, and what's next ----------
function mast(td) {
  const ws = W.onDate(td), left = Wo.setup() ? Wo.readings(td).filter(r => !r.done).length : null, b = summary(), now = nowMins();
  const jd = state.S.j ? Jo.dueToday(td).length : 0, due = (state.S.st?.loads || []).reduce((n, l) => n + l.tasks.filter(k => !k.done && k.date <= td).length, 0);
  const bits = [
    ws.length ? (ws.every(isDone) ? `${esc(W.title(ws[0]))} is done` : `<a href="#workout/today">${esc(W.title(ws[0]))}</a> is on the plan`) : 'it’s a rest day',
    left == null ? '' : left ? `<a href="#worship">${plural(left, 'reading')}</a> left to read` : 'the readings are done',
    jd ? `<a href="#journal">${plural(jd, 'journal entry')}</a> to write` : '',
    due ? `<a href="#study">${plural(due, 'study task')}</a> ${due == 1 ? 'is' : 'are'} due` : '',
    b && (b.cash || b.owed || b.toPay || b.after) ? (b.final > 0 ? `<a href="#budget">${usd(b.final)}</a> still needs a job` : b.final < 0 ? `the budget is <a href="#budget">${usd(-b.final)}</a> short` : 'every dollar has a job') : '',
  ].filter(Boolean);
  const dek = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}.` : `${bits[0]}.`;
  const os = D.on(td), rest = os.filter(o => !D.isDone(o) && o.at + o.len > now), tot = D.total(td), n = So.countToPlan(td), late = So.toPlan(td).find(g => g.id == 'late')?.items.length || 0;
  return `<section class="phero ovh"><div class="phh"><div><small>${Dt.fmt(td, { weekday: 'long', month: 'long', day: 'numeric' })}</small><h1>Good ${hello()}</h1><p class="dek">${dek.charAt(0).toUpperCase() + dek.slice(1)}</p></div></div>
<div class="ovn${rest[0]?.at <= now ? ' n' : ''}">${rest.length ? rest.slice(0, 3).map(o => `<a class="psc" href="#planner/day/${td}/${o.id}" style="${paintBlock(o.b)}"><small>${o.at <= now ? `Now, until ${D.clock(o.at + o.len, true)}` : D.clock(o.at, true)}</small><b>${esc(blockTitle(o))}</b></a>`).join('') : `<p>${os.length ? 'Nothing more on the planner today.' : 'Nothing on the planner yet today.'}</p>`}</div>
<div class="phn"><a href="#planner"><b>${tot ? D.dur(tot) : '0'}</b><span>planned today</span></a><a href="#planner"><b>${n}</b><span>still without a time</span></a>${late ? `<a href="#planner/list"><b>${late}</b><span>overdue</span></a>` : ''}</div></section>`;
}

// How full each of the next seven days is, and with what. The list below it says the same in numbers.
function ahead(td) {
  const ds = Array.from({ length: 7 }, (_, i) => Dt.addDays(td, i)), ls = ds.map(dayLoad), tot = ls.map(l => l.reduce((n, x) => n + x.n, 0)), max = Math.max(480, ...tot), sum = So.daySummary(ds);
  const by = new Map(); for (const l of ls) for (const x of l) { const y = by.get(x.name) || by.set(x.name, { ...x, n: 0 }).get(x.name); y.n += x.n; }
  const names = [...by.values()].sort((a, b) => b.n - a.n), ord = x => names.findIndex(y => y.name == x.name), hrs = n => `${+(n / 60).toFixed(1)}h`;
  return `<section class="card ova"><div class="shead"><h2>The next seven days</h2><a class="shr" href="#planner/week">Week</a></div>
<div class="ovb${names.length ? '' : ' none'}">${ds.map((d, i) => { const n = sum.get(d).left.length, l = [...ls[i]].sort((a, b) => ord(a) - ord(b)), name = D.rel(d); return `<a href="#planner/day/${d}" class="${i ? '' : 'today'}" aria-label="${name}: ${tot[i] ? D.dur(tot[i]) + ' planned' : 'nothing planned'}${n ? `, ${n} without a time` : ''}"><span class="ovp"><em>${tot[i] ? hrs(tot[i]) : ''}</em><span class="ovs" style="height:${tot[i] / max * 100}%">${l.map(x => `<i style="${x.k};flex:${x.n}"></i>`).join('')}</span></span><small>${Dt.fmt(d, { weekday: 'short' })}</small><b>${+d.slice(8)}</b><u>${n ? `<b>${n}</b><span> to plan</span>` : ''}</u>
<span class="ovtip" role="presentation"><b>${name}</b>${l.map(x => `<span style="${x.k}"><i></i>${esc(x.name)}<em>${D.dur(x.n)}</em></span>`).join('') || '<span>Nothing planned</span>'}</span></a>`; }).join('')}</div>
${names.length ? `<p class="ovl">${names.map(x => `<span style="${x.k}"><i></i>${esc(x.name)} <b>${D.dur(x.n)}</b></span>`).join('')}<span class="ovk"><i></i>No time yet</span></p>` : '<p class="mut">Nothing has a time yet. <a href="#planner">Plan today</a>, or <button type="button" class="lnk" data-usual>set up your usual week</button>.</p>'}</section>`;
}

// ---------- a card for each section ----------
// left = how many of its things have no time in the next week
function card(sec, href, body, foot = '') {
  const n = So.forSection(sec, 7).left.length;
  return `<section class="ovc" style="${paint(sec)};--fill:var(--c-${sec});--acc:var(--t-${sec});--onfill:var(--on-${sec})"><header><a href="${href}">${ic(sec)}<b>${sec == 'mine' ? 'My list' : So.SEC[sec].name}</b></a>${n ? `<a class="ovx" href="#planner/list/${sec}">${n} without a time</a>` : ''}</header><div class="ovy">${body}${foot ? `<footer>${foot}</footer>` : ''}</div></section>`;
}
const rows = (l, sec, max = 4) => l.slice(0, max).map(it => itemRow(it)).join('') + (l.length > max ? `<a class="morel" href="#planner/list/${sec}">${l.length - max} more</a>` : '');
const fig = (href, k, v, note = '') => `<a href="${href}"><small>${k}</small><b>${v}</b>${note}</a>`;

function workoutC(td, items) {
  const ws = W.onDate(td), next = ws.length ? null : W.shown().filter(w => w.date > td && !isDone(w)).sort((a, b) => a.date.localeCompare(b.date))[0], p = Pg.current(), days = Body.days(), today = days.find(x => x.date == td);
  const last7 = Array.from({ length: 7 }, (_, i) => days.find(y => y.date == Dt.addDays(td, i - 6))?.steps ?? 0), mx = Math.max(10000, ...last7), wts = days.filter(x => x.weight != null), lw = wts.at(-1), prev = [...wts].reverse().find(x => x.date <= Dt.addDays(td, -30));
  const ev = E.upcoming().find(x => x.date && x.status != 'skipped'), en = ev && E.daysTo(ev.date), others = items.filter(x => !(x.key.startsWith('wo:') && x.when == td) && !D.isSlot(x.key));
  const one = w => { const it = So.resolve('wo:' + w.id), l = it ? So.lines(it) : [], n = 5; return `<div class="ovw"><button class="tick" data-tick="wo:${w.id}" style="--k:var(--c-workout)" aria-pressed="${isDone(w)}" aria-label="${isDone(w) ? 'Not done' : 'Done'}: ${esc(W.title(w))}"></button><a href="#workout/today"><b>${esc(W.title(w))}${W.whoTag(w)}</b><small>${catDot(W.category(w))} ${esc(W.category(w))}</small></a>${isDone(w) ? '' : planChip('wo:' + w.id)}</div>${l.length ? `<ul class="ovi">${l.slice(0, n).map(x => `<li>${esc(x[0])}</li>`).join('')}${l.length > n ? `<li class="mut">and ${l.length - n} more</li>` : ''}</ul>` : ''}`; };
  const live = p && p.start <= td && p.end >= td, fed = Food.days().at(-1)?.date >= Dt.addDays(td, -14), eat = total(Food.on(td).flatMap(m => m.items || [])), aim = Fuel.aim(td), of = k => (aim[k] ? ` of ${span(aim[k])}` : '');   // fed: food is being logged these days
  return card('workout', '#workout/today', `${T.running() ? '<a class="notice" href="#workout/today">Timer running</a>' : ''}${ws.length ? ws.map(one).join('') : `<p class="ovr"><b>Rest day.</b> ${next ? `Next is <a href="#workout/today/${next.date}">${esc(W.title(next))}</a>, ${D.relMid(next.date)}.` : 'Nothing planned yet.'}</p>`}${rows(others, 'workout', 2)}
${p ? `<a class="ovpl" href="#workout/program"><span><b>${esc(p.name || 'Workout plan')}</b><small>${live ? `Week ${Pg.weekNo(p)} of ${Pg.weeksOf(p)}` : p.start > td ? `Starts ${D.relMid(p.start)}` : 'Finished'}</small></span>${bar(live ? Pg.weekNo(p) / Pg.weeksOf(p) : p.start > td ? 0 : 1)}</a>` : ''}
${fed || aim.kcal ? `<a class="ovpl" href="#workout/body"><span><b>Food</b><small>${num(eat.kcal)}${of('kcal')} kcal, ${num(eat.protein)}${of('protein')} g protein</small></span>${aim.kcal ? bar(eat.kcal / aim.kcal[1]) : ''}</a>` : ''}`,
  `${fig('#workout/body', 'Steps today', today?.steps != null ? today.steps.toLocaleString() : '–', `<span class="spark" aria-label="The last seven days">${last7.map((v, i) => `<i style="height:${Math.max(6, v / mx * 100)}%" class="${v >= 10000 ? 'hit' : ''}${i == 6 ? ' now' : ''}"></i>`).join('')}</span>`)}
${fig('#workout/body', 'Weight', lw ? lw.weight : '–', `<small>${lw && prev ? `${lw.weight > prev.weight ? '+' : '−'}${Math.abs(+(lw.weight - prev.weight).toFixed(1))} in 30 days` : lw ? 'lb' : 'Log it in Body'}</small>`)}
${ev ? fig(`#workout/events/e/${ev.id}`, 'Next event', en ? plural(en, 'day') : 'Today', `<small>${esc(ev.name)}</small>`) : fig('#workout/events', 'Next event', '–', '<small>Add one</small>')}`);
}

function worshipC(td, items) {
  if (!Wo.setup()) return card('worship', '#worship', '<p class="mut loading">Syncing…</p>');
  // what's under a to-do of yours (family worship, say) stands there
  const ps = Wo.parts(td), left = ps.filter(p => !p.done).length, n = Wo.streak(td), w = state.S.w, own = items.filter(x => x.own), under = new Set(own.flatMap(x => (x.parts || []).map(p => p.id.split('|').at(-1))));
  return card('worship', '#worship', rows(own, 'worship') + ps.filter(p => !under.has(p.k)).map(p => `<div class="ovw rdg"><button class="tick" ${['b', 'ps', 'pr'].includes(p.k) ? `data-rd="${p.k}"` : `data-tick="${p.k}"`} style="--k:var(--c-worship)" aria-pressed="${p.done}" aria-label="${p.done ? 'Undo' : 'Mark done'}: ${esc(p.ref)}"></button><a href="#worship/go/${p.k}"><b>${esc(p.ref)}</b></a></div>`).join('') + `<div class="acts">${left ? `<a class="btn p sm" href="#worship/go">${left == ps.length ? 'Start' : 'Carry on'}</a>` : '<span class="mut">Done for today.</span>'}</div>`,
  `${fig('#worship', 'In a row', plural(n, 'day'))}${fig('#worship/catechism', 'Catechism', `${Object.keys(w.known).length} of 107`)}${fig('#worship/confession', 'Confession', `${Math.min(172, w.wcf)} of 172`)}`);
}

function budgetC(items) {
  const b = summary(); if (!b) return card('budget', '#budget', rows(items, 'budget') || '<p class="mut">Syncing…</p>');
  const ls = b.lines.filter(l => l.plan > 0 || l.spent > 0).map(l => ({ ...l, p: l.plan ? l.spent / l.plan : 2 })).filter(l => l.p > 0 && (l.p < 1 || l.spent > l.plan)).sort((x, y) => (y.spent > y.plan) - (x.spent > x.plan) || y.p - x.p).slice(0, 3);
  const e = state.S.e, tot = e ? e.items.reduce((a, it) => a + earBal(it), 0) : 0, g = e?.items.find(it => it.goal && earBal(it) < it.goal.amt);
  return card('budget', '#budget', `<a class="ovbig${b.final < 0 ? ' bad' : ''}" href="#budget"><b>${usd(b.final)}</b><span>${b.final < 0 ? 'short after plans' : b.final > 0 ? 'left after plans' : 'every dollar has a job'}<small>${esc(b.month)}${tot ? `, ${usd(tot)} earmarked` : ''}</small></span></a>
${ls.map(l => `<a class="ovpl${l.spent > l.plan ? ' over' : ''}" href="#budget"><span><b>${esc(l.name)}</b><small>${usd(l.spent)} of ${usd(l.plan)}</small></span>${bar(l.p)}</a>`).join('')}${rows(items, 'budget', 3)}`,
  `${fig('#budget', 'Cash on hand', usd(b.cash))}${fig('#budget', 'Owed on cards', usd(b.owed))}${g ? fig('#budget/earmarks', g.name, `${Math.round(earBal(g) / g.goal.amt * 100)}%`, `<small>of ${usd(g.goal.amt)}</small>`) : fig('#budget', 'Still to pay', usd(b.toPay))}`);
}

function studyC(items) {
  const st = state.S.st, books = (st?.topics || []).flatMap(t => t.books.filter(b => b.status == 'reading').map(b => ({ b, t }))), td = Dt.today();
  const ex = (st?.loads || []).flatMap(l => l.tasks.filter(k => !k.done && ['exam', 'quiz'].includes(k.kind) && k.date >= td)).sort((a, b) => a.date.localeCompare(b.date))[0];
  const going = So.going(td).filter(x => x.wk), aim = going.reduce((n, x) => n + x.wk, 0), did = going.reduce((n, x) => n + So.weekSplit(x, td).all, 0), one = books[0];
  return card('study', '#study', rows(items, 'study', 5) || '<p class="ovr">Nothing due in the next week.</p>',
  `${aim ? fig('#study', 'This week', D.dur(did), `<small>of ${D.dur(aim)}</small>`) : fig('#study', 'Books', books.length, '<small>being read</small>')}${ex ? fig('#study', 'Next exam', cap(D.relShort(ex.date)), `<small>${esc(ex.title)}</small>`) : fig('#study/week', 'Next exam', 'None')}${one ? fig(`#study/b/${one.t.id}/${one.b.id}`, 'Reading', one.b.pages ? `${Math.round((one.b.page || 0) / one.b.pages * 100)}%` : 'Now', `<small>${esc(one.b.title)}</small>`) : ''}`);
}

function journalC(td, items) {
  const js = state.S.j?.journals || [], es = js.flatMap(j => (j.entries || []).map(e => ({ j, e }))).filter(x => x.e.done).sort((a, b) => b.e.date.localeCompare(a.e.date)), last = es[0], text = last && [...(last.e.sections || []).map(x => x.text), ...(last.e.prayers || []).map(x => x.text), ...(last.e.readings || []).map(x => x.thoughts)].find(x => String(x || '').trim());
  return card('journal', '#journal', `${js.length ? rows(items, 'journal') || '<p class="ovr">All written for today.</p>' : '<p class="ovr">No journals yet. <a href="#journal/new">Start one</a>.</p>'}${text ? `<a class="ovq" href="#journal/e/${last.j.id}/${last.e.date}"><span class="srf cut3">${esc(text)}</span><small>${esc(last.j.name)}, ${D.relShort(last.e.date)}</small></a>` : ''}`);
}

const mineC = items => card('mine', '#planner/list/mine', (rows(items, 'mine', 6) || '<p class="ovr">Nothing on your list.</p>') + `<button type="button" class="ovadd" data-addmine>${ic('plus')}Add something to do</button>`);
