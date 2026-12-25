// Workout › Plan (#workout/program): goals, progressions, the weeks ahead, and what to do when a day goes off the plan.
//   /p/<planId>   another plan      /t/<key>   one progression
// The sheets here (a workout, missed, adjust) are also opened from Today and the planner.
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as E from './events.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as P from './program.js';
import * as Body from './body.js';
import * as state from './state.js';
import { KIND } from './charts.js';
import { picker } from './picker.js';
import { $, $$, esc, sheet, toast, catColor } from './util.js';
import { ic } from './icons.js';
import { planChip, blocksFollow } from './plansheet.js';

const base = '#workout/program';
const col = c => `--c:${catColor(c)}`;
const short = d => Dt.fmt(d, { month: 'short', day: 'numeric' });
const wday = d => Dt.fmt(d, { weekday: 'long' });
const thref = t => `${base}/t/${encodeURIComponent(t.key)}`;
const range = (a, z) => `${short(a)} – ${short(z)}${z.slice(0, 4) != Dt.today().slice(0, 4) ? `, ${z.slice(0, 4)}` : ''}`;
const plural = (n, w) => `${n} ${w}${n == 1 ? '' : 's'}`;
const undoToast = (msg, undo, after = () => {}) => toast(msg, undo && ['Undo', () => { undo(); after(); }]);
const mainText = w => w.items.filter(i => i.status != 'skipped' && !i.unplanned).slice(0, 3).map(i => `${X.byId(i.ex)?.name || ''} ${W.itemText(i, w)}`.trim()).join(' · ');

// ---------- charts ----------
// Solid = done, light = planned, dashed gray = the plan before a change. o: { ch: Map of proposed steps, big, read: element for the reading }
const BAR = new Set(['miles', 'fast', 'hard', 'time']);
// (Safari may already have let go of _a for a chart that has left the page)
const ro = new ResizeObserver(es => es.forEach(e => { if (e.target.isConnected && e.target._a) plot(e.target); else ro.unobserve(e.target); }));
export function chart(fig, t, o = {}) { fig._a = { t, ...o }; ro.observe(fig); plot(fig); }
function plot(fig) {
  const { t, ch, big, read, idle } = fig._a, Wd = fig.clientWidth, H = fig.clientHeight, st = t.steps; if (!Wd || !H || !st.length) return;
  const td = Dt.today(), tm = d => Dt.parse(d).getTime(), nv = s => ch?.get(s)?.v ?? s.v, was = s => (ch ? s.v : s.o ?? s.v), bar = BAR.has(t.k);
  const L = big ? 44 : 2, R = big ? 14 : 8, T = big ? 26 : 18, B = big ? 26 : 4;
  let x0 = tm(st[0].date), x1 = tm(st.at(-1).date); if (x1 - x0 < 6048e5) { x0 -= 6048e5; x1 += 6048e5; }
  const all = st.flatMap(s => [nv(s), s.g, was(s)]).filter(v => v != null); let y0 = bar ? 0 : Math.min(...all), y1 = Math.max(...all);
  if (bar) y1 *= 1.06; else { const p = Math.max(t.inc, (y1 - y0) * .1); y0 -= p; y1 += p * .6; }
  const slot = (Wd - L - R) / Math.max(st.length, (x1 - x0) / 6048e5 + 1), bw = Math.max(3, Math.min(big ? 20 : 14, slot * .62)), inn = bar ? bw / 2 + 1 : 5;
  const Xx = d => L + inn + (tm(d) - x0) / (x1 - x0) * (Wd - L - R - inn * 2), Y = v => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B), pt = (s, v) => `${Xx(s.date).toFixed(1)} ${Y(v).toFixed(1)}`;
  let g = '';
  if (big) {
    const step = (t.k == 'time' ? [15, 30, 60, 120] : [.5, 1, 2, 5, 10, 20, 25, 50, 100]).find(s => (y1 - y0) / s <= 5) || 200;
    for (let v = Math.ceil(y0 / step) * step; v <= y1 + 1e-9; v += step) g += `<line class="gl" x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${t.k == 'time' ? `${+(v / 60).toFixed(2)}h` : +v.toFixed(2)}</text>`;
    let lx = -99; const m = new Date(x0); m.setDate(1); m.setHours(12); if (+m < x0) m.setMonth(m.getMonth() + 1);
    for (; +m <= x1; m.setMonth(m.getMonth() + 1)) { const x = Xx(Dt.iso(m)); if (x - lx > 42) { g += `<text x="${x}" y="${H - 6}" text-anchor="middle">${m.toLocaleDateString('en-US', { month: 'short' })}</text>`; lx = x; } }
  } else g += `<line class="gl" x1="0" x2="${Wd}" y1="${H - B + 2}" y2="${H - B + 2}"/>`;
  if (td > st[0].date && td < st.at(-1).date) g += `<line class="tdl" x1="${Xx(td)}" x2="${Xx(td)}" y1="${big ? T - 8 : 4}" y2="${H - B}"/>${big ? `<text x="${Math.max(L + 18, Math.min(Wd - 24, Xx(td)))}" y="${T - 13}" text-anchor="middle">Today</text>` : ''}`;
  const diff = st.some(s => was(s) != null && was(s) != nv(s)); let m = '';
  const dn = st.filter(s => s.g != null), pl = st.filter(s => s.g == null && nv(s) != null), last = dn.at(-1), missed = pl.filter(s => ['missed', 'skipped'].includes(s.status) && !ch?.has(s)), ahead = pl.filter(s => s.status == 'planned');
  if (bar) {
    const b = (s, v, cls) => { const h = Math.max(1, Y(0) - Y(v)), r = Math.min(4, bw / 2, h), x = Xx(s.date) - bw / 2; return `<path class="${cls}" d="M${x} ${Y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; };
    for (const s of st) { if (s.g != null) { if (s.v > s.g) m += b(s, s.v, 'bp'); m += b(s, s.g, 'bd'); } else m += b(s, nv(s), missed.includes(s) ? 'bm' : ch?.has(s) ? 'bn' : 'bp'); if (was(s) != nv(s) && was(s) != null) m += `<line class="wl" x1="${Xx(s.date) - bw / 2 - 1}" x2="${Xx(s.date) + bw / 2 + 1}" y1="${Y(was(s))}" y2="${Y(was(s))}"/>`; }
  } else {
    const line = (l, f) => l.map((s, i) => (i ? 'L' : 'M') + pt(s, f(s))).join('');
    if (diff) m += `<path class="was" d="${line(st.filter(s => was(s) != null && (!last || s.date >= last.date)), was)}"/>`;
    const fwd = [...(last ? [last] : []), ...ahead]; if (fwd.length > 1) m += `<path class="pln${ch ? ' new' : ''}" d="${line(fwd, s => (s == last ? s.g : nv(s)))}"/>`;
    if (dn.length > 1) m += `<path class="dnl" d="${line(dn, s => s.g)}"/>`;
    for (const s of missed) { const x = Xx(s.date), y = Y(s.v); m += `<path class="mx" d="M${x - 3.5} ${y - 3.5}l7 7M${x + 3.5} ${y - 3.5}l-7 7"/>`; }
    if (big) for (const s of ahead) m += `<circle class="pd" cx="${Xx(s.date)}" cy="${Y(nv(s))}" r="3.5"/>`;
    for (const s of big ? dn : dn.slice(-1)) m += `<circle class="dd" cx="${Xx(s.date)}" cy="${Y(s.g)}" r="${big ? 4.5 : 5}"/>`;
  }
  // name where you are and where it tops out
  const top = st.filter(s => nv(s) != null && s.g == null).reduce((a, s) => (!a || nv(s) > nv(a) ? s : a), null), f = v => (t.k == 'time' ? D.dur(v) : `${+(+v).toFixed(2)}`), lab = (s, v, cls) => { const w = f(v).length * 7.5; return `<text class="${cls}" x="${Math.max(L + w / 2 + 1, Math.min(Wd - w / 2 - 2, Xx(s.date)))}" y="${Math.max(12, Y(v) - (big ? 11 : 9))}" text-anchor="middle">${f(v)}</text>`; };
  if (top) { if (!bar && !big) m += `<circle class="pd" cx="${Xx(top.date)}" cy="${Y(nv(top))}" r="4"/>`; m += lab(top, nv(top), 'lv'); }
  if (last && (!top || Math.abs(Xx(last.date) - Xx(top.date)) > 34)) m += lab(last, last.g, 'lv on');
  fig.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}" width="${Wd}" height="${H}">${g}${m}<line class="hair" y1="${T - 6}" y2="${H - B}"/></svg>${big ? '<div class="tip" hidden></div>' : ''}`;
  const hair = $('.hair', fig), tip = $('.tip', fig);
  const say = s => `<b>${P.day(s.date)}</b> ${s.g != null ? esc(s.gtxt || t.fmt(s.g)) + (s.v != null && s.result != 'met' ? ` <span>plan ${esc(s.txt)}</span>` : '') : `${ch?.has(s) ? esc(s.cardio ? W.segsText(ch.get(s).rows) : W.setsText(ch.get(s).rows, s.w?.is_circuit)) : esc(s.txt || t.fmt(nv(s)))} <span>${{ missed: 'not done', skipped: 'skipped', planned: s.easy ? 'easy week' : 'planned' }[s.status]}</span>`}`;
  const show = i => { const s = st[Math.max(0, Math.min(st.length - 1, i))]; fig._i = st.indexOf(s); const x = Xx(s.date); hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.style.opacity = 1; if (read) read.innerHTML = say(s); if (tip) { tip.hidden = false; tip.innerHTML = say(s); const w = tip.offsetWidth; tip.style.left = Math.max(4, Math.min(Wd - w - 4, x - w / 2)) + 'px'; } };
  const hide = () => { hair.style.opacity = 0; if (tip) tip.hidden = true; if (read && idle) read.innerHTML = idle; fig._i = null; };
  fig.onpointermove = fig.onpointerdown = e => { const x = e.clientX - fig.getBoundingClientRect().left; let k = 0; st.forEach((s, i) => { if (Math.abs(Xx(s.date) - x) < Math.abs(Xx(st[k].date) - x)) k = i; }); show(k); };
  fig.onpointerleave = hide; fig.onblur = hide;
  fig.onkeydown = e => { if (e.key == 'ArrowLeft' || e.key == 'ArrowRight') { e.preventDefault(); show((fig._i ?? (e.key == 'ArrowRight' ? -1 : st.length)) + (e.key == 'ArrowRight' ? 1 : -1)); } };
}
const figure = (cls, t, i, what = '') => `<div class="fig ${cls}" data-fig="${i}" tabindex="0" role="img" aria-label="${esc(t.name)}${what}: ${t.last ? `${t.fmt(t.last.g)} last time` : 'not done yet'}${t.peak ? `, the plan reaches ${t.fmt(t.peak.v)} on ${short(t.peak.date)}` : ''}. Left and right arrows step through the days."></div>`;

// ---------- choosing a suggestion ----------
// One progression with its options as buttons, what the chosen one means, and a small before-and-after picture
const pickBody = a => `${a.options.length > 1 ? `<div class="pko" role="group" aria-label="What to do about ${esc(a.t.name)}">${a.options.map((o, n) => `<button type="button" class="opt" data-o="${n}">${esc(o.name)}</button>`).join('')}</div>` : ''}<p class="pks" aria-live="polite"></p><div class="fig pkf"></div>`;
const pickHtml = (a, i, bare) => `<div class="pkr" data-pk="${i}" style="${col(a.t.cat)}">${bare ? '' : `<div class="pkh"><b>${esc(a.t.name)}</b><small>${esc(a.why)}</small></div>`}${pickBody(a)}</div>`;
// several at once: one line each, open one to choose
const pickFold = (a, i) => `<details class="pkr pkd" data-pk="${i}" style="${col(a.t.cat)}"><summary><b>${esc(a.t.name)}</b><span class="pkc"></span></summary><small class="pkw">${esc(a.why)}</small>${pickBody(a)}</details>`;
// what needs a decision is shown; what doesn't is one line
function picksHtml(as) {
  const need = as.filter(a => a.need), fine = as.filter(a => !a.need); as.splice(0, as.length, ...need, ...fine);
  return `${need.map((a, i) => (need.length > 2 ? pickFold(a, i) : pickHtml(a, i))).join('')}${fine.length ? `<details class="lkf"><summary>${fine.slice(0, 4).map(a => esc(a.t.name)).join(' · ')}${fine.length > 4 ? ` and ${fine.length - 4} more` : ''} ${fine.length > 1 ? 'carry' : 'carries'} on as planned</summary>${fine.map((a, i) => pickFold(a, need.length + i)).join('')}</details>` : ''}`;
}
function bindPicks(root, as, sel, on = () => {}) {
  const show = i => {
    const a = as[i], r = $(`[data-pk="${i}"]`, root), o = a.options[sel[i] ?? 0]; if (!r || !o) return;
    $$('.opt', r).forEach((b, n) => { const x = n == (sel[i] ?? 0); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); });
    $('.pks', r).textContent = o.say; const c = $('.pkc', r), f = $('.pkf', r), ch = new Map([...(a.at ? [a.at] : []), ...o.set]); if (c) c.textContent = o.name; f.hidden = !ch.size; if (ch.size) chart(f, a.t, { ch });
  };
  as.forEach((a, i) => show(i));
  root.addEventListener('click', e => { const b = e.target.closest('.pkr .opt'); if (!b) return; const i = +b.closest('[data-pk]').dataset.pk; sel[i] = +b.dataset.o; show(i); on(); });
}
const chosen = (as, sel) => as.map((a, i) => ({ t: a.t, option: a.options[sel[i] ?? 0], missed: a.missed })).filter(p => p.option);

// ---------- the page ----------
let folded = false;
export default function program(el, [view, id]) {
  const person = W.defaultPerson(); P.ensure(person);
  const draw = () => (view == 't' && id ? detail(el, person, decodeURIComponent(id)) : page(el, person, view == 'p' ? id : null));
  draw();
  const again = () => { if (!el.isConnected) return off.forEach(f => f()); draw(); }, off = [W.onChange(again), D.onChange(again), X.onChange(again), E.onChange(again)];
}

// What needs a decision: days that weren't done or came up short, oldest first, with the progressions each one touches
function looks(plan, ts) {
  const td = Dt.today(), out = new Map(), add = w => { if (!out.has(w.id)) out.set(w.id, { w, state: P.wstate(w), as: [], also: new Set() }); return out.get(w.id); };
  for (const t of ts) if (t.trouble) { const c = add(t.trouble.at(-1).w); c.as.push(P.advise(t)); t.trouble.slice(0, -1).forEach(s => c.also.add(s.w)); }
  const covered = new Set([...out.values()].flatMap(c => [...c.also].map(w => w.id)));
  for (const w of P.workoutsIn(plan)) if (w.date < td && w.date >= Dt.addDays(td, -14) && P.wstate(w) == 'missed' && !P.isSettled(w) && !covered.has(w.id)) add(w);
  // a day already covered by a later card doesn't need its own, unless it touches something else
  const l = [...out.values()].filter(c => !(covered.has(c.w.id) && !c.as.length)).sort((a, b) => b.w.date.localeCompare(a.w.date)); if (l.length <= 3) return l;
  // after a bad stretch: one card for all of it
  const all = [...new Map(l.flatMap(c => [c.w, ...c.also]).map(w => [w.id, w])).values()].sort((a, b) => a.date.localeCompare(b.date));
  return [{ w: all[0], state: 'missed', as: l.flatMap(c => c.as), also: new Set(all.slice(1)), many: all }];
}
const tstate = t => (t.trouble ? (P.advise(t).need ? ['bad', 'Needs a look'] : ['', 'Missed one']) : t.ahead ? ['up', 'Ahead'] : t.last ? ['ok', 'On plan'] : t.next ? ['', `Starts ${D.relShort(t.next.date)}`] : ['', '']);

function page(el, person, planId) {
  const plan = (planId && P.planById(planId)) || P.current(person), all = P.plans(person), td = Dt.today();
  if (!plan) { empty(el, person); return; }
  const ts = P.tracks(plan), moving = ts.filter(t => !t.steady), steady = ts.filter(t => t.steady), wk = P.weeks(plan), sc = P.score(plan), n = P.weekNo(plan), N = wk.length;
  const ls = looks(plan, ts), ups = moving.filter(t => t.ahead).map(t => P.adviseUp(t)).filter(Boolean), live = plan.start <= td && td <= plan.end, over = plan.end < td, nx = P.nextPlan(plan), rest = P.loose(person);
  const ev = E.all().filter(e => e.date && e.date >= td && e.date >= plan.start && e.date <= Dt.addDays(plan.end, 7) && e.status == 'signed_up')[0];
  const doing = wk.find(w => w.now) || (over ? wk.at(-1) : wk[0]);
  const st = { ok: 0, up: 0, bad: 0 }; for (const t of moving) { const [k] = tstate(t); if (k in st) st[k]++; }
  el.innerHTML = `${all.length > 1 || rest.length > 2 ? `<nav class="plsw" aria-label="Plans">${all.map(p => `<a href="${base}/p/${p.id}" class="${p.id == plan.id ? 'on' : ''}"${p.id == plan.id ? ' aria-current="page"' : ''}><b>${esc(p.name)}</b><small>${p.end < td ? 'Finished' : p.start > td ? `Starts ${short(p.start)}` : 'Now'} · ${plural(P.weeksOf(p), 'week')}</small></a>`).join('')}<button data-newplan aria-label="New plan">${ic('plus')}</button></nav>` : ''}
<section class="phero"><div class="phh"><div><small>${live ? `Week ${n} of ${N}` : over ? 'Finished' : `Starts ${D.rel(plan.start)}`}</small><h1>${esc(plan.name)}</h1><p>${range(plan.start, plan.end)}${plan.focus ? ` · ${esc(plan.focus)}` : ''}</p></div><div class="pha">${person == 'me' ? `<button data-slots>${ic('planner')}<span>Put it on the planner</span></button>` : ''}<button data-editplan>Edit plan</button></div></div>
<div class="pwks" aria-hidden="true">${wk.map(w => { const d = w.ws.filter(x => P.wstate(x) == 'done').length, m = Math.max(...wk.map(x => x.ws.length), 1); return `<a href="#workout/plan/${w.d.slice(0, 7)}" tabindex="-1" class="${w.now ? 'now' : ''}${w.easy ? ' easy' : ''}" title="Week ${w.n}${w.easy ? ', easy' : ''}: ${d} of ${w.ws.length} done"><i style="height:${Math.max(8, w.ws.length / m * 100)}%"><b style="height:${w.ws.length ? d / w.ws.length * 100 : 0}%"></b></i></a>`; }).join('')}</div>
<div class="phn">${sc.due ? `<div><b>${sc.done}</b><span>of ${sc.due} done so far</span></div>` : ''}<div><b>${sc.all - sc.due}</b><span>workout${sc.all - sc.due == 1 ? '' : 's'} to go</span></div>${moving.length && live ? `<div><b>${st.ok + st.up}</b><span>of ${moving.length} progressions on plan</span></div>` : ''}${ev ? `<a href="#workout/events/e/${ev.id}"><b>${E.daysTo(ev.date)}</b><span>days to ${esc(ev.name)}</span></a>` : ''}</div></section>
${plan.auto ? `<div class="notice pauto"><div><b>${all.filter(p => p.auto).length > 1 ? `Your calendar already holds ${all.filter(p => p.auto).length} plans, so they’re set up here` : 'Your calendar already holds a plan, so it’s set up here'}</b><p>${all.filter(p => p.auto).map(p => `${esc(p.name)}, ${range(p.start, p.end)}`).join(' and ')}. Nothing in your calendar changed.</p></div><div class="acts"><button class="p" data-okplans>Dates look right</button><button data-editplan>Change them</button></div></div>` : ''}
<div class="cols"><div class="c1">
${ls.length || ups.length ? `<section class="sect looks" style="order:1"><div class="shead"><h2>Needs a look</h2></div>${ls.map((c, i) => lookHtml(c, i)).join('')}${ups.map((a, i) => upHtml(a, i)).join('')}</section>` : ''}
<section class="sect" style="order:2"><div class="shead"><h2>${live ? 'This week' : over ? 'The last week' : 'The first week'}</h2><small>${range(doing.d, Dt.addDays(doing.d, 6))}${doing.easy ? ' · easy week' : ''}</small><a class="shr" href="#workout/plan/${doing.d.slice(0, 7)}">Calendar</a></div>${weekHtml(doing)}</section>
<section class="sect" style="order:4"><div class="shead"><h2>Progressions</h2><small>${moving.length} moving</small><button class="shr" data-newtrack>${ic('plus')}New progression</button></div>
${moving.length ? `<div class="trks">${moving.map((t, i) => trackHtml(t, i)).join('')}</div>` : '<div class="empty"><b>No progressions yet</b><p>A lift or run shows up here once its numbers change from one workout to the next. Start one, or plan a few workouts in the calendar.</p></div>'}
${steady.length ? `<details class="stdy"${folded ? ' open' : ''}><summary>${plural(steady.length, 'exercise')} that stay${steady.length == 1 ? 's' : ''} the same</summary><div class="card">${steady.map(t => `<a class="row" href="${thref(t)}" style="${col(t.cat)}"><i class="cdot"></i><span class="grow">${esc(t.name)}</span><small class="mut">${esc((t.next || t.steps.at(-1)).txt)} · ${t.count[0]} of ${t.count[1]}</small></a>`).join('')}</div></details>` : ''}</section>
<section class="sect" style="order:5"><div class="shead"><h2>Every week</h2><small>Tap a day to open it</small></div>${mapHtml(plan, wk)}</section>
</div><div class="c2">
<section class="sect" style="order:3"><div class="shead"><h2>Goals</h2><button class="shr" data-newgoal>${ic('plus')}Add a goal</button></div>${goalsHtml(plan, ts)}</section>
${nx ? handHtml(plan, nx) : rest.length > 2 ? '' : `<section class="sect" style="order:6"><div class="shead"><h2>What’s next</h2></div><div class="card nxt"><p>Nothing is planned after ${short(plan.end)}.</p><button data-newplan>Start the next plan</button></div></section>`}
${rest.length > 2 ? `<section class="sect" style="order:6"><div class="card nxt"><b>${rest.length} workouts after ${short(all.at(-1).end)}</b><p>They aren’t part of a plan yet.</p><button data-fromloose>Make them the next plan</button></div></section>` : ''}
${logHtml(plan)}
</div></div>`;
  moving.forEach((t, i) => { const f = $(`.trkf[data-fig="${i}"]`, el), r = f.parentNode.querySelector('.trkr'); chart(f, t, { read: r, idle: r.innerHTML }); });
  const sels = ls.map(() => []);
  ls.forEach((c, i) => bindPicks($(`[data-look="${i}"]`, el), c.as, sels[i], () => label(i)));
  const label = i => { const c = ls[i], b = $(`[data-look="${i}"] [data-do]`, el); if (b) b.textContent = chosen(c.as, sels[i]).some(p => p.option.set.size) ? 'Update the plan' : c.state == 'missed' ? 'Skip it, keep the plan' : 'Keep the plan'; };
  ls.forEach((c, i) => label(i));
  $('.stdy', el)?.addEventListener('toggle', e => { folded = e.target.open; });
  el.onclick = e => {
    const q = s => e.target.closest(s), again = () => page(el, person, planId); let b;
    if ((b = q('[data-do]'))) { const i = +b.closest('[data-look]').dataset.look, c = ls[i]; return resolveLook(plan, c, chosen(c.as, sels[i])); }
    if ((b = q('[data-didit]'))) { const w = W.byId(b.closest('[data-w]').dataset.w), was = structuredClone(w); P.checkOff(w); D.emit(); return undoToast('Logged as planned.', () => { W.saveSoon(was); D.emit(); }); }
    if ((b = q('[data-didall]'))) { const l = ls[+b.closest('[data-look]').dataset.look].many.filter(w => P.wstate(w) == 'missed'), was = l.map(w => structuredClone(w)); l.forEach(w => P.checkOff(w)); D.emit(); return undoToast(`${plural(l.length, 'workout')} logged as planned.`, () => { was.forEach(w => W.saveSoon(w)); D.emit(); }); }
    if ((b = q('[data-another]'))) return missSheet(W.byId(b.closest('[data-w]').dataset.w), { move: true });
    if ((b = q('[data-doup]'))) { const p = chosen([ups[+b.closest('[data-up]').dataset.up]], [+b.dataset.doup]), undo = P.apply(plan, p); return undoToast(p[0].option.set.size ? 'Plan updated.' : 'Kept as it is.', undo); }
    if ((b = q('[data-tickw]'))) return tick(W.byId(b.dataset.tickw));
    if ((b = q('[data-open]'))) return workoutSheet(b.dataset.open);
    if (q('[data-slots]')) return slotSheet(plan);
    if (q('[data-editplan]')) return editPlan(plan, again);
    if (q('[data-okplans]')) { for (const p of all) if (p.auto) P.savePlan({ ...p }); toast('Saved.'); return again(); }
    if (q('[data-newplan]')) return editPlan(null, p => { location.hash = `${base}/p/${p.id}`; }, all.at(-1));
    if (q('[data-fromloose]')) { const l = P.readPlans(person, Dt.addDays(all.at(-1).end, 1)); for (const { n: _, weeks: __, ...p } of l.length ? l : [{ id: undefined, name: 'Next plan', start: rest[0].date, end: rest.at(-1).date }]) P.addPlan({ ...p, id: p.id || D.uid(), person }); return again(); }
    if (q('[data-newtrack]')) return newTrackSheet(plan);
    if (q('[data-newgoal]')) return goalSheet(plan, null, again);
    if ((b = q('[data-idea]'))) { const g = P.goalIdeas(plan, ts)[+b.dataset.idea]; P.saveGoal(plan, g); toast('Goal added.'); return again(); }
    if ((b = q('[data-goal]'))) return goalSheet(plan, plan.goals.find(g => g.id == b.dataset.goal), again);
  };
}

// Carry out what was chosen for a day that went off the plan
function resolveLook(plan, c, picks) {
  const ws = [c.w, ...c.also].filter(w => ['missed'].includes(P.wstate(w))), u1 = P.apply(plan, picks), u2 = ws.map(w => P.skip(W.byId(w.id)));
  P.settleDays([c.w, ...c.also]); D.emit();
  undoToast(picks.some(p => p.option.set.size) ? 'Plan updated.' : 'Kept the plan as it is.', () => { [...u2].reverse().forEach(f => f()); u1(); });
}
async function tick(w) {
  const on = P.wstate(w) != 'done', was = structuredClone(w); P.checkOff(w, on); D.emit();
  if (on) toast('Done as planned.', ['Change what I did', () => { location.hash = `#workout/today/${w.date}`; }]); else if (P.wstate(W.byId(w.id)) == 'done') { W.saveSoon(was); D.emit(); toast('It has sets logged. Open it to change them.', ['Open it', () => { location.hash = `#workout/today/${w.date}`; }]); }
}

// ---------- pieces of the page ----------
function lookHtml(c, i) {
  const missed = c.state == 'missed', m = c.many;
  return `<div class="card look" data-look="${i}" data-w="${c.w.id}" style="${col(W.category(c.w))}"><div class="lkh"><i>${ic(missed ? 'x' : 'flag')}</i><div><b>${m ? `${m.length} workouts are off the plan` : missed ? `${esc(W.title(c.w))} wasn’t done` : `${esc(W.title(c.w))} came up short`}</b><small>${m ? `${m.slice(0, 5).map(w => `${esc(W.title(w))} ${short(w.date)}`).join(', ')}${m.length > 5 ? ` and ${m.length - 5} more` : ''}` : `${wday(c.w.date)}, ${short(c.w.date)}${c.also.size ? ` · also ${[...c.also].map(w => short(w.date)).join(', ')}` : ''}`}</small></div></div>
${picksHtml(c.as)}${c.as.length ? '' : `<p class="mut lkn">${esc(mainText(c.w) || 'Nothing else in the plan depends on it.')}</p>`}
<div class="acts"><button class="p" data-do></button>${m ? '<button data-didall>I did them all</button>' : missed ? '<button data-another>Do it another day</button><button data-didit>I did it</button>' : `<a class="btn" href="#workout/today/${c.w.date}">See what I logged</a>`}</div></div>`;
}
const upHtml = (a, i) => `<div class="card look up" data-up="${i}"><div class="lkh"><i>${ic('up')}</i><div><b>You’re ahead on ${esc(a.t.name)}</b><small>${esc(a.why)}</small></div></div><p class="pks">${a.options[0].name.replace('Move', 'You could move')}. ${a.options[0].say}</p><div class="acts"><button data-doup="0">${esc(a.options[0].name)}</button><button data-doup="1">Keep the plan</button></div></div>`;
const dayRow = w => {
  const s = P.wstate(w), chip = s == 'planned' ? planChip('wo:' + w.id, w.date) : '';
  return `<div class="wdi st-${s}" style="${col(W.category(w))}"><button class="tick" data-tickw="${w.id}" aria-pressed="${s == 'done'}" aria-label="Done: ${esc(W.title(w))}"></button><button class="wdb" data-open="${w.id}"><b>${esc(W.title(w))}${W.whoTag(w)}</b><span>${s == 'missed' ? '<em>Not done</em> ' : s == 'skipped' ? '<em>Skipped</em> ' : ''}${esc(mainText(w))}</span></button>${chip}</div>`;
};
function weekHtml(wk) {
  const td = Dt.today();
  return `<div class="card wdl">${Array.from({ length: 7 }, (_, i) => Dt.addDays(wk.d, i)).map(d => { const l = wk.ws.filter(w => w.date == d); return `<div class="wdr${d == td ? ' today' : ''}${l.length ? '' : ' rest'}"><div class="wdd"><small>${Dt.fmt(d, { weekday: 'short' })}</small><b>${+d.slice(8)}</b></div><div class="wdw">${l.map(dayRow).join('') || '<span class="wdn">Rest</span>'}</div></div>`; }).join('')}</div>`;
}
function trackHtml(t, i) {
  const [k, say] = tstate(t), n = t.next;
  return `<section class="card trk" style="${col(t.cat)}"><a class="trkh" href="${thref(t)}"><b>${esc(t.name)}</b>${say ? `<span class="tst ${k}">${say}</span>` : ''}</a>
<div class="trkn"><b>${t.last ? t.fmt(t.last.g) : t.before ? t.fmt(t.before.g) : '–'}</b>${t.peak && t.peak.v > (t.last?.g ?? 0) ? `<span>${ic('right')}${t.fmt(t.peak.v)} <small>by ${short(t.peak.date)}</small></span>` : t.last ? '<span>Top of the plan</span>' : ''}</div>
${figure('trkf', t, i)}<p class="trkr">${n ? `<b>${P.day(n.date)}</b> ${esc(n.txt)}${n.easy ? ' <span>easy week</span>' : ''}` : 'No more of this in the plan'}</p></section>`;
}
function mapHtml(plan, wk) {
  const td = Dt.today(), cats = new Set(), mo = wk.map(w => Dt.fmt(Dt.addDays(w.d, 3), { month: 'short' })), mon = mo.map((m, i) => ((i && m == mo[i - 1]) || (!i && mo[2] && mo[2] != m) ? '' : m));
  const cell = (w, r) => {
    const d = Dt.addDays(w.d, r), l = w.ws.filter(x => x.date == d), out = d < plan.start || d > plan.end;
    if (!l.length) return `<i class="mpc${out ? ' out' : ''}${d == td ? ' td' : ''}"></i>`;
    l.forEach(x => cats.add(W.category(x)));
    return `<button class="mpc${d == td ? ' td' : ''}" data-open="${l[0].id}" title="${P.day(d)}: ${esc(l.map(W.title).join(', '))}" aria-label="${P.day(d)}: ${esc(l.map(x => `${W.title(x)}, ${{ done: 'done', missed: 'not done', skipped: 'skipped', planned: 'planned' }[P.wstate(x)]}`).join('; '))}">${l.map(x => `<b class="${P.wstate(x)}" style="${col(W.category(x))}"></b>`).join('')}</button>`;
  };
  return `<div class="card mpw"><div class="mp" style="--w:${wk.length}"><span></span>${mon.map(m => `<small>${m}</small>`).join('')}${[0, 1, 2, 3, 4, 5, 6].map(r => `<span>${Dt.DOW[r][0]}</span>${wk.map(w => cell(w, r)).join('')}`).join('')}<span></span>${wk.map(w => `<small class="${w.now ? 'now' : ''}">${w.now ? w.n : w.easy ? '·' : ''}</small>`).join('')}</div>
<p class="legend">${[...cats].map(c => `<span style="${col(c)}"><i class="cdot"></i>${c}</span>`).join('')}<span class="lgp"><i></i>Planned</span><span class="lgm"><i></i>Missed</span>${wk.some(w => w.easy) ? '<span>· Easy week</span>' : ''}</p></div>`;
}
function goalsHtml(plan, ts) {
  const l = plan.goals || [], ideas = P.goalIdeas(plan, ts);
  const row = g => {
    const s = P.goalState(g, plan, Body.days()), ev = g.kind == 'event' && E.byId(g.event), e = X.byId(g.ex), done = g.done || s.hit, left = (g.by || ev?.date) && D.daysBetween(Dt.today(), g.by || ev.date);
    const sub = done ? 'Reached' : g.kind == 'event' ? `${s.doneN} of ${s.all} workouts done${left > 0 ? ` · ${left} days left` : ''}` : g.kind == 'free' ? (g.by ? `By ${short(g.by)}` : '') : `${s.now != null ? `${P.goalFmt(g, s.now)} now` : 'Not done yet'}${s.from != null && s.from != s.now ? `, from ${P.goalFmt(g, s.from)}` : ''}${g.by ? ` · by ${short(g.by)}` : ''}`;
    const on = done || ['free', 'event', 'body'].includes(g.kind) ? '' : s.plan ? (g.by && s.plan.date > g.by ? `<p class="glw">The plan gets there ${short(s.plan.date)}, after your date.</p>` : `<p class="glo">${ic('check')}The plan gets there ${short(s.plan.date)}</p>`) : `<p class="glw">The plan tops out at ${s.peak ? P.goalFmt(g, s.peak.v) : 'less than this'}.</p>`;
    return `<button class="gol${done ? ' hit' : ''}" data-goal="${g.id}" style="${col(e?.category || 'Event')}"><b>${esc(P.goalTitle(g))}</b>${g.kind != 'free' ? `<i class="golb"><i style="width:${Math.max(2, Math.round((done ? 1 : s.pct) * 100))}%"></i></i>` : ''}<small>${sub}</small>${on}${g.note ? `<p class="gln">${esc(g.note)}</p>` : ''}</button>`;
  };
  return `${l.length ? `<div class="card gls">${l.map(row).join('')}</div>` : ''}${ideas.length ? `<div class="card gli"><small>${l.length ? 'The plan is also heading for' : 'Your plan is already heading for these. Tap one to make it a goal.'}</small>${ideas.slice(0, l.length ? 3 : 5).map((g, i) => `<button data-idea="${i}" style="${col(X.byId(g.ex)?.category)}">${ic('plus')}<b>${esc(g.title)}</b><span>${short(g.by)}</span></button>`).join('')}</div>` : l.length ? '' : '<div class="card gli"><small>Say what you’re training for: a weight, a distance, a pace, an event.</small></div>'}`;
}
function handHtml(a, b) {
  const h = P.handover(a, b), row = x => `<li style="${col(x.b.cat)}"><i class="cdot"></i><b>${esc(x.b.name)}</b><span>${x.b.fmt(x.from)} ${ic('right')} ${x.b.fmt(x.to)}</span>${x.big ? '<em>A big jump</em>' : ''}</li>`, names = l => l.slice(0, 6).map(t => esc(t.base)).join(', ') + (l.length > 6 ? ` and ${l.length - 6} more` : '');
  return `<section class="sect" style="order:6"><div class="shead"><h2>Then: ${esc(b.name)}</h2></div><div class="card hand"><p>Takes over ${D.daysBetween(a.end, b.start) <= 1 ? `on ${short(b.start)}` : `${short(b.start)}, after ${plural(D.daysBetween(a.end, b.start) - 1, 'day')} off`} for ${plural(P.weeksOf(b), 'week')}.</p>
${h.on.length ? `<h3>Carries on</h3><p class="mut">Where this plan tops out, and where the next one starts.</p><ul>${h.on.map(row).join('')}</ul>` : ''}${h.fresh.length ? `<h3>New</h3><p>${names(h.fresh)}</p>` : ''}${h.stop.length ? `<h3>Finishes here</h3><p>${names(h.stop)}</p>` : ''}<a class="btn" href="${base}/p/${b.id}">Open the next plan</a></div></section>`;
}
function logHtml(plan) {
  const l = (state.S.wp?.log || []).filter(x => x.plan == plan.id).sort((a, b) => b.at.localeCompare(a.at)); if (!l.length) return '';
  return `<section class="sect" style="order:7"><div class="shead"><h2>Changes</h2></div><div class="card chl">${l.slice(0, 6).map(x => `<p><small>${short(Dt.iso(new Date(x.at)))}</small>${esc(x.say)}</p>`).join('')}${l.length > 6 ? `<details><summary>${l.length - 6} earlier</summary>${l.slice(6).map(x => `<p><small>${short(Dt.iso(new Date(x.at)))}</small>${esc(x.say)}</p>`).join('')}</details>` : ''}</div></section>`;
}
function empty(el, person) {
  el.innerHTML = `<div class="phead"><div><h1>Plan</h1><p>Goals and progressions for a stretch of weeks. The planner puts each workout on a day, you check it off, and this page shows how far along you are.</p></div></div>
<div class="empty"><b>No plan yet</b><p>Start one here, or plan workouts in the calendar and they’ll be read as a plan.</p><button class="p" data-newplan>Start a plan</button></div>`;
  el.onclick = e => { if (e.target.closest('[data-newplan]')) editPlan(null, p => { location.hash = `${base}/p/${p.id}`; }, null, person); };
}

// ---------- one progression ----------
function detail(el, person, key) {
  const cur = P.current(person), plan = [cur, ...P.plans(person).filter(p => p != cur)].filter(Boolean).find(p => P.track(p, key)), t = plan && P.track(plan, key);
  if (!t) { el.innerHTML = `<a class="back" href="${base}">${ic('left')}Plan</a><div class="empty"><b>That progression isn’t in a plan any more</b></div>`; return; }
  const [k, say] = tstate(t), adv = t.trouble ? P.advise(t) : t.ahead ? P.adviseUp(t) : null, sel = [t.trouble ? 0 : 1], left = t.steps.filter(s => s.status == 'planned'), goal = (plan.goals || []).find(g => g.ex == t.ex), other = P.nextPlan(plan) && P.track(P.nextPlan(plan), key);
  const mark = s => (s.status == 'done' ? (s.result == 'below' ? '<i class="r-below">▼</i>' : s.result == 'exceeded' ? '<i class="r-exceeded">▲</i>' : ic('check', 'okc')) : s.status == 'missed' ? '<em>Not done</em>' : s.status == 'skipped' ? '<em>Skipped</em>' : '');
  el.innerHTML = `<a class="back" href="${base}${cur == plan ? '' : `/p/${plan.id}`}">${ic('left')}${esc(plan.name)}</a>
<div class="phead tdh" style="${col(t.cat)}"><div><h1>${esc(t.name)}</h1><p>${t.count[0]} of ${t.count[1]} done · ${range(t.steps[0].date, t.steps.at(-1).date)}</p></div>${say ? `<span class="tst ${k}">${say}</span>` : ''}</div>
<div class="cols" style="${col(t.cat)}"><div class="c1">
<div class="tiles t4"><div class="tile"><small>Last</small><b>${t.last ? t.fmt(t.last.g) : t.before ? t.fmt(t.before.g) : '–'}</b><span>${t.last ? P.day(t.last.date) : t.before ? P.day(t.before.date) : 'Not done yet'}</span></div><div class="tile"><small>Next</small><b>${t.next ? t.fmt(t.next.v) : '–'}</b><span>${t.next ? `${P.day(t.next.date)}${t.next.easy ? ', easy week' : ''}` : 'None left'}</span></div><div class="tile"><small>Plan reaches</small><b>${t.peak ? t.fmt(t.peak.v) : '–'}</b><span>${t.peak ? short(t.peak.date) : ''}</span></div><div class="tile"><small>Of the way there</small><b>${Math.round(t.pct * 100)}%</b><span>from ${t.start ? t.fmt(t.start.v) : '–'}</span></div></div>
<section class="card bigc"><div class="fig trkbig" data-fig="0" tabindex="0" role="img" aria-label="${esc(t.name)} over the plan. The table below lists every step."></div><p class="legend"><span><i class="cdot"></i>Done</span><span class="lgp"><i></i>Planned</span>${t.changed ? '<span class="lgw"><i></i>Before you changed it</span>' : ''}</p></section>
${adv ? `<section class="sect"><div class="shead"><h2>${t.trouble ? 'What to do about it' : 'You’re ahead'}</h2></div><div class="card look${t.trouble ? '' : ' up'}"><p class="lkw">${esc(adv.why)}</p>${pickHtml(adv, 0, true)}<div class="acts"><button class="p" data-doadv></button></div></div></section>` : ''}
<section class="sect"><div class="shead"><h2>Every step</h2></div><div class="tblw"><table class="stbl"><thead><tr><th>Week</th><th>Day</th><th>Plan</th><th>Did</th><th></th></tr></thead><tbody>${t.steps.map((s, i) => `<tr class="st-${s.status}${s == t.next ? ' nx' : ''}${s.easy ? ' ez' : ''}"><td>${P.weekNo(plan, s.date)}</td><td>${P.day(s.date)}</td><td>${esc(s.v != null ? s.txt : 'Added that day')}${s.easy ? ' <small>easy</small>' : ''}${s.o != null ? ` <small class="was">was ${t.fmt(s.o)}</small>` : ''}</td><td>${s.did ? esc(s.gtxt) : ''}</td><td class="sta">${mark(s)}${s.status == 'planned' ? `<button class="sm" data-adj="${s.w.id}">Adjust</button>` : ''}<button class="icb" data-open="${s.w.id}" aria-label="Open ${esc(W.title(s.w))}, ${P.day(s.date)}">${ic('right')}</button></td></tr>`).join('')}</tbody></table></div></section>
</div><div class="c2">
<section class="sect"><div class="shead"><h2>Change it</h2></div><div class="card chg">${left.length ? `<button data-rule>${ic('trend')}<span><b>Set the pattern</b><small>Start, step and easy weeks for the ${left.length} left</small></span></button>` : ''}${left.some(s => s.orig) ? `<button data-restore>${ic('undo')}<span><b>Back to the original numbers</b><small>Undo your changes to what’s left</small></span></button>` : ''}<button data-name>${ic('note')}<span><b>Name and notes</b><small>How you’re running this one</small></span></button><a href="#workout/history/ex/${t.ex}">${ic('clock')}<span><b>All history</b><small>Every time you’ve done it, and your records</small></span></a></div></section>
<section class="sect"><div class="shead"><h2>Goal</h2></div>${goal ? `<div class="card gls">${goalsHtml({ ...plan, goals: [goal] }, []).replace(/^<div class="card gls">/, '').replace(/<\/div>$/, '')}</div>` : `<div class="card nxt"><p>No goal for this yet.</p><button data-newgoal>Set a goal</button></div>`}</section>
${t.note ? `<section class="sect"><div class="shead"><h2>Notes</h2></div><div class="card"><p class="tnote">${esc(t.note)}</p></div></section>` : ''}
${other ? `<section class="sect"><div class="shead"><h2>Then</h2></div><a class="card nxt lnk" href="${base}/p/${P.nextPlan(plan).id}"><b>${esc(P.nextPlan(plan).name)}</b><p>Starts at ${other.fmt(other.start?.v)} and reaches ${other.fmt(other.peak?.v)}.</p></a></section>` : ''}
</div></div>`;
  chart($('.trkbig', el), t, { big: true });
  const lab = () => { $('[data-doadv]', el).textContent = chosen([adv], sel)[0].option.set.size ? 'Update the plan' : 'Keep the plan'; };
  if (adv) { bindPicks($('.look', el), [adv], sel, lab); lab(); }
  el.onclick = e => {
    const q = s => e.target.closest(s); let b;
    if (q('[data-doadv]')) { const p = chosen([adv], sel); return undoToast(p[0].option.set.size ? 'Plan updated.' : 'Kept as it is.', P.apply(plan, p)); }
    if ((b = q('[data-adj]'))) return adjustSheet(W.byId(b.dataset.adj), t.ex);
    if ((b = q('[data-open]') || (innerWidth < 860 && q('.stbl tr')?.querySelector('[data-open]')))) return workoutSheet(b.dataset.open);
    if (q('[data-rule]')) return ruleSheet(plan, t);
    if (q('[data-restore]')) return undoToast('Back to the original numbers.', P.restore(plan, t));
    if (q('[data-name]')) return nameSheet(plan, t, () => detail(el, person, key));
    if (q('[data-newgoal]') || (b = q('[data-goal]'))) return goalSheet(plan, b ? goal : null, () => detail(el, person, key), t);
  };
}
function nameSheet(plan, t, after) {
  const f = sheet(t.name, `<label class="fl">Name<input class="t" name="n" value="${esc(plan.tracks?.[t.key]?.name || t.name)}"></label><label class="fl">Notes<textarea name="note" rows="4" placeholder="Top set first, then back off 10%. Add weight only when all the reps are clean.">${esc(t.note)}</textarea></label><label class="check"><input type="checkbox" name="hide"${t.hide ? ' checked' : ''}> Leave this off the plan page</label>`,
    () => { P.setTrack(plan, t.key, { name: f.n.value.trim() == t.base ? '' : f.n.value.trim(), note: f.note.value.trim(), hide: f.hide.checked }); after(); });
}

// ---------- one workout ----------
export function workoutSheet(id) {
  const w = W.byId(id); if (!w) return;
  const plan = P.planAround(w), ts = P.tracks(plan, { all: true }), s = P.wstate(w), past = w.date < Dt.today();
  const line = it => { const t = ts.find(t => t.ex == it.ex && t.steps.some(x => x.w.id == w.id)), i = t ? t.steps.findIndex(x => x.w.id == w.id) : -1, e = X.byId(it.ex); return `<li style="${col(e?.category)}"><i class="cdot"></i><div><b>${esc(e?.name || 'Removed exercise')}</b><span>${esc(W.itemText(it, w))}${it.status == 'skipped' ? ' · skipped' : ''}</span>${t && !t.steady && plan.id ? `<a href="${thref(t)}" data-x>Step ${i + 1} of ${t.steps.length}${t.peak ? `, heading for ${t.fmt(t.peak.v)}` : ''}</a>` : ''}</div></li>`; };
  const f = sheet(W.title(w), `<p class="shsub"><i class="sq" style="--k:${catColor(W.category(w))}"></i><span class="grow">${D.rel(w.date)} · ${W.category(w)}${s == 'missed' ? ' · not done' : s == 'skipped' ? ' · skipped' : s == 'done' ? ' · done' : ''}</span>${s == 'planned' && W.personOf(w) == 'me' ? planChip('wo:' + w.id, w.date) : ''}</p>${w.notes ? `<p class="wsn">${esc(w.notes)}</p>` : ''}<ul class="wsl">${w.items.map(line).join('') || '<li><span class="mut">No exercises yet.</span></li>'}</ul>
<div class="wsa">${s == 'planned' || s == 'missed' ? `<button type="button" data-a="adjust">${ic('trend')}Adjust</button><button type="button" data-a="miss">${ic('x')}${past ? 'Didn’t do it' : 'Can’t make it'}</button><button type="button" data-a="did">${ic('check')}Did it as planned</button>` : ''}${s == 'skipped' ? `<button type="button" data-a="unskip">${ic('undo')}Bring it back</button>` : ''}<a class="btn" data-x href="#workout/plan/w/${w.id}">${ic('note')}Edit workout</a></div>`,
    () => { location.hash = `#workout/today/${w.date}`; }, s == 'done' ? 'See the log' : 'Log it');
  f.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    f.querySelector('.actions [data-x]').click();
    if (a == 'adjust') adjustSheet(w); if (a == 'miss') missSheet(w);
    if (a == 'did') { const was = structuredClone(w); P.checkOff(w); D.emit(); undoToast('Logged as planned.', () => { W.saveSoon(was); D.emit(); }); }
    if (a == 'unskip') undoToast('Back in the plan.', P.skip(w, false));
  });
}
// The planner blocks that hold only this workout
const ownBlocks = w => D.planned('wo:' + w.id).filter(o => !o.rep && !o.done && o.b.refs.length == 1);
export function moveWithBlock(w, d) {
  const undo = P.moveDay([w], d), n = blocksFollow([W.byId(w.id)]);
  D.emit(); return () => { for (let i = 0; i < n; i++) D.undo(); undo(); };
}

// ---------- missed ----------
export function missSheet(w, { move = false } = {}) {
  if (!w) return;
  const plan = P.planAround(w), td = Dt.today(), ts = P.tracks(plan).filter(t => !t.steady && t.steps.some(s => s.w.id == w.id && s.v != null && s.status != 'done'));
  const as = ts.map(t => { const i = t.steps.findIndex(s => s.w.id == w.id), run = (t.trouble || []).filter(s => s.date < w.date); return P.advise(t, { missed: [...(run.length && t.steps.indexOf(run.at(-1)) == i - 1 ? run : []), t.steps[i]], after: w.date }); }).sort((a, b) => b.need - a.need);
  const need = as.filter(a => a.need), sel = []; let to = null;
  const days = Array.from({ length: 8 }, (_, i) => Dt.addDays(w.date > td ? w.date : td, i)).filter(d => d != w.date).slice(0, 7), has = d => W.all().filter(x => x.date == d && W.personOf(x) == W.personOf(w) && !P.isSkipped(x));
  const f = sheet(w.date < td ? `${W.title(w)} wasn’t done` : `Can’t make ${W.title(w)}?`, `<p class="shsub" tabindex="-1" data-first><i class="sq" style="--k:${catColor(W.category(w))}"></i>${P.day(w.date)}${mainText(w) ? ` · ${esc(mainText(w))}` : ''}</p>
<h3>Do it another day</h3><div class="mvd">${days.map(d => `<button type="button" class="opt" data-mv="${d}"><b>${d <= Dt.addDays(td, 1) ? D.rel(d) : Dt.fmt(d, { weekday: 'short', day: 'numeric' }).replace(/^(\d+) (\w+)$/, '$2 $1')}</b><small>${has(d).map(W.title).map(esc).join(', ') || 'Free'}</small></button>`).join('')}<input type="date" name="d" aria-label="Another date" min="${td}"></div>
<div data-skipped><h3>Or skip it</h3>${need.length ? '<p class="mut">This is what it would do to your progressions.</p>' : `<p class="mut">${as.length ? 'Nothing has to change. The next steps are still close to what you’ve done.' : 'Nothing else in the plan depends on it.'}</p>`}${picksHtml(as)}</div>`, () => {
    if (to) { const undo = moveWithBlock(w, to); undoToast(`Moved to ${D.rel(to)}.`, undo); return; }
    const p = chosen(as, sel), os = ownBlocks(w), u1 = P.apply(plan.id ? plan : null, p), u2 = P.skip(W.byId(w.id)); let n = 0;
    P.settleDays([w]); for (const o of os) if (o.d >= td) { D.removeBlock(o); n++; }
    D.emit(); undoToast(p.some(x => x.option.set.size) ? 'Skipped, and the plan is updated.' : 'Skipped.', () => { for (let i = 0; i < n; i++) D.undo(); u2(); u1(); });
  }, 'Skip it');
  const ok = $('.actions .p', f), show = () => {
    $$('[data-mv]', f).forEach(b => b.classList.toggle('on', b.dataset.mv == to)); $('[data-skipped]', f).classList.toggle('dim', !!to);
    ok.textContent = to ? `Move to ${D.rel(to)}` : chosen(as, sel).some(p => p.option.set.size) ? 'Skip and update the plan' : 'Skip it';
  };
  bindPicks(f, as, sel, () => { to = null; f.d.value = ''; show(); });
  f.addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (b) { to = to == b.dataset.mv ? null : b.dataset.mv; f.d.value = ''; show(); } });
  f.d.addEventListener('change', () => { to = Dt.isDate(f.d.value) ? f.d.value : null; show(); });
  if (move) { to = days.find(d => !has(d).length) || days[0]; } show();
}

// ---------- adjust ----------
export function adjustSheet(w, only) {
  if (!w) return;
  const plan = P.planAround(w), ts = P.tracks(plan, { all: true }), rows = [];
  for (const it of w.items) { if (it.unplanned || rows.some(r => r.t.ex == it.ex)) continue; const t = ts.find(t => t.ex == it.ex && t.steps.some(s => s.w.id == w.id && s.v != null)); if (t) { const s = t.steps.find(s => s.w.id == w.id); rows.push({ t, s, v: s.v, sel: [], a: null }); } }
  if (only) rows.sort((a, b) => (b.t.ex == only) - (a.t.ex == only));
  if (!rows.length) { location.hash = `#workout/plan/w/${w.id}`; return; }
  const f = sheet(`Adjust ${W.title(w)}`, `<p class="shsub"><i class="sq" style="--k:${catColor(W.category(w))}"></i>${P.day(w.date)}</p><div class="adq"><button type="button" class="opt" data-all="0.9">10% easier</button><button type="button" class="opt" data-all="0.8">20% easier</button><button type="button" class="opt" data-all="1">As planned</button></div>
${rows.map((r, i) => `<div class="adr" data-r="${i}" style="${col(r.t.cat)}"><div class="adh"><div><b>${esc(r.t.name)}</b><small data-txt></small></div><div class="adn"><button type="button" data-by="-1" aria-label="Less ${esc(r.t.name)}">−</button><output></output><button type="button" data-by="1" aria-label="More ${esc(r.t.name)}">+</button></div></div><div data-adv></div></div>`).join('')}
<p class="mut adl"><a href="#workout/plan/w/${w.id}" data-x>Edit every set</a></p>`, () => {
    const ch = rows.filter(r => r.v != r.s.v); if (!ch.length) return;
    const undo = P.adjust(plan.id ? plan : null, ch.map(r => ({ t: r.t, s: r.s, rows: P.toValue(r.s.rows, r.t, r.v) })), ch.filter(r => r.a).map(r => chosen([r.a], r.sel)[0]));
    undoToast(ch.some(r => r.a && chosen([r.a], r.sel)[0].option.set.size) ? 'Changed, and the plan is updated.' : 'Changed.', undo);
  }, 'Save');
  const show = i => {
    const r = rows[i], el = $(`[data-r="${i}"]`, f), n = P.toValue(r.s.rows, r.t, r.v), txt = r.t.cardio || r.s.cardio ? W.segsText(n) : W.setsText(n, w.is_circuit);
    $('output', el).textContent = r.t.fmt(r.v); $('[data-txt]', el).innerHTML = r.v == r.s.v ? esc(r.s.txt) : `<s>${esc(r.s.txt)}</s> ${esc(txt)}`; el.classList.toggle('ch', r.v != r.s.v);
    const box = $('[data-adv]', el), fresh = document.createElement('div'); fresh.dataset.adv = ''; box.replaceWith(fresh); r.sel = []; r.a = null;
    if (r.v != r.s.v && !r.t.steady) { const a = P.advise(r.t, { to: r.v, at: r.s, after: r.s.date }); if (a.next) { r.a = a; fresh.innerHTML = `<h4>${a.need ? 'And after that?' : 'Nothing after it has to change'}</h4>${pickHtml(a, 0, true)}`; bindPicks(fresh, [a], r.sel); } }
  };
  rows.forEach((r, i) => show(i));
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-by]'), a = e.target.closest('[data-all]');
    if (b) { const i = +b.closest('[data-r]').dataset.r, r = rows[i]; r.v = Math.max(r.t.inc, +(r.v + b.dataset.by * r.t.inc).toFixed(2)); show(i); }
    if (a) rows.forEach((r, i) => { const k = +a.dataset.all; r.v = k == 1 ? r.s.v : ['reps', 'bwreps', 'hold'].includes(r.t.k) ? Math.max(1, Math.round(r.s.v * k)) : Math.max(r.t.inc, +(Math.round(r.s.v * k / r.t.inc) * r.t.inc).toFixed(2)); show(i); });
  });
}

// ---------- the pattern of a progression ----------
const every = (n, cardio) => `<select name="every">${[1, 2, 3, 4].map(x => `<option value="${x}"${x == n ? ' selected' : ''}>${x == 1 ? 'every time' : x == 2 ? 'every other time' : `every ${x} times`}</option>`).join('')}</select>`;
const ruleFields = (t, from, step, cap, hasEasy) => `<div class="two"><label class="fl">Start at <small>${esc(t.unit)}</small><input class="t" type="number" inputmode="decimal" step="any" name="from" value="${from}"></label><label class="fl">Stop at<input class="t" type="number" inputmode="decimal" step="any" name="cap" value="${cap ?? ''}" placeholder="No limit"></label></div>
<div class="two"><label class="fl">Add<input class="t" type="number" inputmode="decimal" step="any" name="step" value="${step}"></label><label class="fl">How often${every(1)}</label></div>
<div class="two"><label class="fl">Easy weeks<select name="easy">${hasEasy ? '<option value="keep">As they are now</option>' : ''}<option value="0"${hasEasy ? '' : ' selected'}>None</option><option value="3">Every 3rd time</option><option value="4">Every 4th time</option><option value="5">Every 5th time</option></select></label><label class="fl">Easy means<select name="share"><option value="0.9">10% lighter</option><option value="0.85" selected>15% lighter</option><option value="0.8">20% lighter</option><option value="0.7">30% lighter</option></select></label></div>`;
const setFields = t => (t.cardio || ['miles', 'time', 'fast', 'hard'].includes(t.k) ? '' : `<div class="three"><label class="fl">Sets<input class="t" type="number" inputmode="numeric" name="sets" placeholder="Same"></label>${['reps', 'bwreps', 'hold'].includes(t.k) ? '' : '<label class="fl">Reps<input class="t" type="number" inputmode="numeric" name="reps" placeholder="Same"></label><label class="fl">Up to<input class="t" type="number" inputmode="numeric" name="rmax" placeholder="–"></label>'}</div>`);
const readRule = f => { const n = k => (f[k]?.value === '' || f[k] == null ? null : +f[k].value); return { from: n('from'), cap: n('cap'), step: n('step') || 0, every: +f.every.value, easy: f.easy.value == 'keep' ? 'keep' : +f.easy.value, share: +f.share.value, sets: n('sets') || (n('reps') ? 3 : null), reps: n('reps'), rmax: n('rmax') }; };
function ruleSheet(plan, t) {
  const F = t.steps.filter(s => s.status == 'planned' && s.v != null), h = F.filter(s => !s.easy && !s.taper); let set = new Map(), top = null;
  const f = sheet(`Set the pattern: ${t.name}`, `<p class="mut">For the ${plural(F.length, 'day')} left, from ${short(F[0].date)}. The workouts stay where they are.</p>${ruleFields(t, (h[0] || F[0]).v, t.typ, t.peak?.v, F.some(s => s.easy))}${setFields(t)}<p class="pks" aria-live="polite"></p><div class="fig pkf tall" style="${col(t.cat)}"></div>`, () => {
    if (!set.size) return false; undoToast('Pattern saved.', P.applyRule(plan, t, set, `new pattern, reaching ${t.fmt(top.v)} on ${short(top.d)}.`));
  });
  const show = () => {
    const o = readRule(f); if (!(o.from > 0)) return; set = new Map([...P.rule(t, F, o)].filter(([s, n]) => JSON.stringify(n.rows) != JSON.stringify(s.rows)));
    top = null; for (const s of F) { const v = set.get(s)?.v ?? s.v; if (!top || v > top.v) top = { v, d: s.date }; }
    $('.pks', f).textContent = `Reaches ${t.fmt(top.v)} on ${short(top.d)}${t.peak && t.peak.v != top.v ? `, where the plan had ${t.fmt(t.peak.v)}` : ''}.`; chart($('.pkf', f), t, { ch: set });
  };
  f.addEventListener('input', show); f.addEventListener('change', show); show();
}
// what usually goes up for an exercise, from the last time it was planned or done
function usualKind(e, l) {
  const r = W.all().filter(w => w.items.some(i => i.ex == e.id)).sort((a, b) => b.date.localeCompare(a.date)).flatMap(w => w.items.filter(i => i.ex == e.id)).map(i => i.sets || []).find(x => x.length);
  const k = !r ? l[0][0] : r.some(s => s.bw && +s.weight > 0) ? 'added' : r.some(s => s.bw) ? 'bwreps' : r.some(s => +s.hold > 0) ? 'hold' : 'weight'; return l.some(x => x[0] == k) ? k : l[0][0];
}
function newTrackSheet(plan) {
  let ex = null, k = 'weight', on = new Set(), days = new Set(), own = false, t = null, set = new Map();
  const ks = e => (e.category == 'Run' ? [['miles', 'Distance'], ['time', 'Time']] : e.category == 'Bike' ? [['time', 'Time'], ['miles', 'Distance']] : [['weight', 'Weight'], ['reps', 'Reps'], ['added', 'Added weight'], ['bwreps', 'Bodyweight reps'], ['hold', 'Hold']]);
  const START = { weight: [45, 5], added: [5, 5], reps: [8, 1], bwreps: [5, 1], hold: [20, 5], miles: [3, .5], time: [30, 5] };
  const f = sheet('New progression', '<div class="fl">Exercise<div data-pick></div></div><div data-rest></div>', () => {
    if (!ex) { toast('Pick an exercise.'); return false; } if (!set.size) { toast(own ? 'Pick at least one day.' : 'Pick at least one workout to put it in.'); return false; }
    const top = [...set.values()].reduce((a, n) => Math.max(a, n.v), 0); undoToast('Progression added.', P.addTrack(plan, t, set, t.name, `${t.name}: added, ${plural(set.size, 'day')}, reaching ${t.fmt(top)}.`));
  }, 'Add it');
  const ts = P.titles(plan);
  const rest = () => {
    const e = X.byId(ex), [a, s] = START[k];
    $('[data-rest]', f).innerHTML = `<div class="fl">What goes up<div class="picks">${ks(e).map(([v, n]) => `<label><input type="radio" name="k" value="${v}"${v == k ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
<div class="fl">Where it goes<div class="optrow">${ts.slice(0, 8).map(x => `<button type="button" class="opt${on.has(x.k) && !own ? ' on' : ''}" data-tt="${esc(x.k)}">${esc(x.name)} <small>${[...x.days].sort().map(d => Dt.DOW[d]).join(', ')} · ${x.n}</small></button>`).join('')}</div></div>
<div class="fl">Or a day of its own<div class="optrow">${Dt.DOW.map((d, i) => `<button type="button" class="opt${own && days.has(i) ? ' on' : ''}" data-dd="${i}">${d}</button>`).join('')}</div></div>
${ruleFields({ unit: KIND[k].unit }, a, s, null, false)}${setFields({ k })}<p class="pks" aria-live="polite"></p><div class="fig pkf tall" style="${col(e.category)}"></div>`;
    if (f.sets) { f.sets.value = 3; if (f.reps) f.reps.value = 5; } show();
  };
  const show = () => {
    set = new Map(); const fig = $('.pkf', f); if (!ex || (own ? !days.size : !on.size)) { if (fig) fig.hidden = true; $('.pks', f).textContent = ''; return; }
    t = P.newTrack(plan, { ex, k, on: own ? { days: [...days] } : { titles: [...on] } }); t.unit = KIND[k].unit; const o = readRule(f); if (!t.steps.length || !(o.from > 0)) { fig.hidden = true; $('.pks', f).textContent = 'Those workouts already have it.'; return; }
    set = P.rule(t, t.steps, o); let top = null; for (const [s, n] of set) { s.v = n.v; s.txt = t.cardio ? W.segsText(n.rows) : W.setsText(n.rows); s.g = null; s.o = null; if (!top || n.v > top.v) top = { v: n.v, d: s.date }; }
    $('.pks', f).textContent = `${plural(set.size, 'day')}, reaching ${t.fmt(top.v)} on ${short(top.d)}.`; fig.hidden = false; chart(fig, t);
  };
  picker($('[data-pick]', f), { placeholder: 'Pull ups, long run, trap bar…', person: plan.person, onPick: e => { ex = e.id; k = usualKind(e, ks(e)); $('[data-pick]', f).innerHTML = `<div class="row picked"><b class="grow">${esc(e.name)}</b><button type="button" class="sm" data-repick>Change</button></div>`; rest(); } });
  f.addEventListener('input', e => { if (e.target.closest('[data-rest]') && e.target.name != 'k') show(); });
  f.addEventListener('change', e => { if (e.target.name == 'k') { k = e.target.value; rest(); } });
  f.addEventListener('click', e => {
    const a = e.target.closest('[data-tt]'), d = e.target.closest('[data-dd]'); if (!a && !d) { if (e.target.closest('[data-repick]')) { f.querySelector('.actions [data-x]').click(); newTrackSheet(plan); } return; }
    if (a) { own = false; on.has(a.dataset.tt) ? on.delete(a.dataset.tt) : on.add(a.dataset.tt); } else { own = true; const i = +d.dataset.dd; days.has(i) ? days.delete(i) : days.add(i); }
    $$('[data-tt]', f).forEach(b => b.classList.toggle('on', !own && on.has(b.dataset.tt))); $$('[data-dd]', f).forEach(b => b.classList.toggle('on', own && days.has(+b.dataset.dd))); show();
  });
}

// ---------- plans and goals ----------
function editPlan(p, after = () => {}, prev = null, person = W.defaultPerson()) {
  const start = p?.start || (prev ? Dt.addDays(prev.end, 1) : Dt.mondayOf(Dt.addDays(Dt.today(), 6))), end = p?.end || Dt.addDays(start, 7 * 12 - 1);
  const f = sheet(p ? 'Edit plan' : 'New plan', `<label class="fl">Name<input class="t" name="n" value="${esc(p?.name || '')}" placeholder="${esc(P.planName(start, end))}"></label><div class="two"><label class="fl">First day<input class="t" type="date" name="a" value="${start}" required></label><label class="fl">Last day<input class="t" type="date" name="z" value="${end}" required></label></div>
<label class="fl">Focus<input class="t" name="focus" value="${esc(p?.focus || '')}" placeholder="Strength first, keep the running easy"></label><label class="fl">Notes<textarea name="notes" rows="3">${esc(p?.notes || '')}</textarea></label>
<p class="mut">Every workout in the calendar between those days belongs to this plan.</p>${p && P.plans(person).length > 1 || p ? '<label class="fl delchk"><input type="checkbox" name="del"> Delete this plan. The workouts stay in the calendar.</label>' : ''}`, () => {
    if (f.del?.checked) { const was = structuredClone(p); P.removePlan(p.id); toast('Plan deleted. Your workouts are still there.', ['Undo', () => { P.savePlan(was); after(was); }]); location.hash = base; return after(null); }
    const a = f.a.value, z = f.z.value; if (!Dt.isDate(a) || !Dt.isDate(z) || z <= a) { toast('The last day has to be after the first.'); return false; }
    const row = { name: f.n.value.trim() || P.planName(a, z), start: a, end: z, focus: f.focus.value.trim(), notes: f.notes.value.trim() };
    // plans don't overlap: the ones beside it give way
    for (const o of P.plans(person)) if (o.id != p?.id && o.start <= z && o.end >= a) { if (o.start < a) P.savePlan({ ...o, end: Dt.addDays(a, -1) }); else if (o.end > z) P.savePlan({ ...o, start: Dt.addDays(z, 1) }); }
    if (p) { P.savePlan({ ...p, ...row }); after(p); } else after(P.addPlan({ ...row, person }));
  });
}
function goalSheet(plan, g, after = () => {}, t = null) {
  let kind = g?.kind || (t ? { miles: 'dist', time: 'time', reps: 'reps', bwreps: 'reps' }[t.k] || 'lift' : 'lift'), ex = g?.ex || t?.ex || null;
  const f = sheet(g ? 'Goal' : 'New goal', `<div class="fl">What kind<div class="picks">${Object.entries(P.GOALS).map(([k, n]) => `<label><input type="radio" name="kind" value="${k}"${k == kind ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div><div data-f></div>
<div class="two"><label class="fl">By<input class="t" type="date" name="by" value="${g?.by || ''}"></label><label class="fl">Name <small>optional</small><input class="t" name="title" value="${esc(g?.title || '')}"></label></div><label class="fl">Why it matters, or how you’ll know<textarea name="note" rows="2">${esc(g?.note || '')}</textarea></label>${g ? `<label class="check"><input type="checkbox" name="done"${g.done ? ' checked' : ''}> Reached</label><label class="fl delchk"><input type="checkbox" name="del"> Delete this goal</label>` : ''}`, () => {
    if (f.del?.checked) { P.removeGoal(plan, g.id); return after(); }
    const n = k => (f[k]?.value ? +f[k].value : null), hms = v => { const m = /^(\d+):(\d\d)$/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; };
    const row = { ...(g || {}), kind, title: f.title.value.trim(), by: f.by.value || null, note: f.note.value.trim(), done: f.done ? f.done.checked : false };
    if (row.done && !g?.done) row.doneAt = new Date().toISOString();
    if (['lift', 'reps', 'dist', 'time', 'pace'].includes(kind)) { if (!ex) { toast('Pick an exercise.'); return false; } row.ex = ex; }
    if (kind == 'pace') { row.target = hms(f.target.value); row.reps = n('reps'); } else if (kind == 'time') row.target = D.parseDur(f.target.value); else if (kind != 'free' && kind != 'event') row.target = n('target');
    if (kind == 'lift') row.reps = n('reps') || 1;
    if (kind == 'event') { row.event = f.event?.value; if (!row.event) { toast('Add the event first, under Events.'); return false; } row.title ||= E.byId(row.event)?.name; row.by ||= E.byId(row.event)?.date; }
    if (kind == 'body') row.start = g?.start ?? n('start');
    if (kind == 'free' && !row.title) { toast('Give it a name.'); return false; }
    if (!['free', 'event'].includes(kind) && !row.target) { toast('Add the number you’re aiming for.'); return false; }
    P.saveGoal(plan, row); after();
  });
  const draw = () => {
    const box = $('[data-f]', f), cardio = ['dist', 'time', 'pace'].includes(kind), e = X.byId(ex), num = (n, l, v, ph = '', type = 'number') => `<label class="fl">${l}<input class="t" ${type == 'number' ? 'type="number" inputmode="decimal" step="any"' : ''} name="${n}" value="${v ?? ''}" placeholder="${ph}"></label>`;
    const pick = e ? `<div class="fl">Exercise<div class="row picked"><b class="grow">${esc(e.name)}</b><button type="button" class="sm" data-repick>Change</button></div></div>` : '<div class="fl">Exercise<div data-pick></div></div>', same = g?.kind == kind ? g : {};
    box.innerHTML = kind == 'lift' ? `${pick}<div class="two">${num('target', 'Weight <small>lb</small>', same.target ?? t?.peak?.v)}${num('reps', 'For how many reps', same.reps ?? 1)}</div>` : kind == 'reps' ? `${pick}${num('target', 'Reps in one set', same.target ?? (t && ['reps', 'bwreps'].includes(t.k) ? t.peak?.v : ''))}` : kind == 'dist' ? `${pick}${num('target', 'Miles', same.target ?? (t?.k == 'miles' ? t.peak?.v : ''))}` : kind == 'time' ? `${pick}${num('target', 'How long', same.target ? D.dur(same.target) : t?.k == 'time' ? D.dur(t.peak?.v) : '', '3h', 'text')}`
      : kind == 'pace' ? `${pick}<div class="two">${num('target', 'Pace <small>per mile</small>', same.target ? P.mmss(same.target) : '', '7:15', 'text')}${num('reps', 'Held for at least <small>miles</small>', same.reps)}</div>` : kind == 'body' ? `<div class="two">${num('target', 'Aiming for <small>lb</small>', same.target)}${num('start', 'Starting from', same.start ?? Body.days().filter(d => d.weight).at(-1)?.weight)}</div>`
      : kind == 'event' ? `<label class="fl">Event<select name="event">${E.upcoming().map(x => `<option value="${x.id}"${x.id == same.event ? ' selected' : ''}>${esc(x.name)}${x.date ? `, ${short(x.date)}` : ''}</option>`).join('')}</select></label>` : '';
    if ($('[data-pick]', box)) picker($('[data-pick]', box), { placeholder: cardio ? 'Long run, tempo run, bike…' : 'Pin squat, pull ups…', person: plan.person, onPick: x => { ex = x.id; draw(); } });
  };
  f.addEventListener('change', e => { if (e.target.name == 'kind') { kind = e.target.value; draw(); } });
  f.addEventListener('click', e => { if (e.target.closest('[data-repick]')) { ex = null; draw(); } });
  draw();
}

// ---------- standing workout times ----------
// One repeating block per time of day. Each day it shows that day's workout, so the whole plan is on the planner for
// months without a block for every workout, and a workout that moves takes the right time with it.
export function slotSheet(plan) {
  const td = Dt.today(), from = plan.start > td ? plan.start : td, ahead = W.all().filter(w => W.personOf(w) == 'me' && w.date >= from && !w.completed), slots = D.blocks().filter(b => b.rep && b.refs?.length == 1 && b.refs[0] == 'wd' && !(b.rep.until && b.rep.until < from));
  const mid = l => [...l].sort((a, b) => a - b)[l.length >> 1], was = i => slots.find(b => (b.rep.days || []).includes(i));
  const rows = Dt.DOW.map((d, i) => { const l = ahead.filter(w => D.dow(w.date) == i), n = new Map(); l.forEach(w => n.set(W.title(w), (n.get(W.title(w)) || 0) + 1)); const own = l.flatMap(w => D.planned('wo:' + w.id)).map(o => o.at); return { i, l, name: [...n].sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(', '), on: !!l.length, at: was(i)?.at ?? mid(own) ?? (i > 4 ? 480 : 360), len: was(i)?.len ?? (l.length ? Math.ceil(mid(l.map(w => So.resolve('wo:' + w.id).est)) / 15) * 15 : 60) }; });
  if (W.personOf({ person: plan.person }) == 'her') { toast('The planner holds your own workouts. Hers stay in the calendar.'); return; }
  if (!ahead.length) { toast('There are no workouts ahead to put on the planner.'); return; }
  const f = sheet('When do you train?', `<p class="mut">Pick a time for each day once. Every planned workout then shows up on the planner at that time, all the way through your plans, and rest days stay open.</p><div class="slots">${rows.filter(r => r.l.length).map(r => `<div class="slr" data-s="${r.i}"><label class="check"><input type="checkbox" name="on${r.i}"${r.on ? ' checked' : ''} aria-label="${Dt.DOW[r.i]}"><b>${Dt.DOW[r.i]}</b></label><span>${esc(r.name)}</span><input type="time" name="at${r.i}" value="${D.hm(r.at)}" step="300" aria-label="${Dt.DOW[r.i]} start"><select name="len${r.i}" aria-label="${Dt.DOW[r.i]} length">${[...new Set([30, 45, 60, 75, 90, 105, 120, 150, 180, 240, r.len])].sort((a, b) => a - b).map(m => `<option value="${m}"${m == r.len ? ' selected' : ''}>${D.dur(m)}</option>`).join('')}</select></div>`).join('')}</div>`, () => {
    const g = new Map(); for (const r of rows) if (f[`on${r.i}`]?.checked) { const at = D.fromHM(f[`at${r.i}`].value), len = +f[`len${r.i}`].value; if (at == null) continue; const k = `${at}|${len}`; if (!g.has(k)) g.set(k, []); g.get(k).push(r.i); }
    D.change('Workout times set', p => {
      for (const b of slots) { if (b.d >= from) p.blocks.splice(p.blocks.indexOf(b), 1); else b.rep = { ...b.rep, until: Dt.addDays(from, -1) }; }
      for (const [k, days] of g) { const [at, len] = k.split('|').map(Number); let d = from; while (!days.includes(D.dow(d))) d = Dt.addDays(d, 1); p.blocks.push({ id: D.uid(), title: '', d, at, len, refs: ['wd'], was: 'Workout', rep: { f: 'week', n: 1, days } }); }
    });
    toast(g.size ? 'Your plan is on the planner.' : 'Workout times removed.', g.size ? ['Show', () => { location.hash = `#planner/week/${from}`; }] : ['Undo', () => D.undo()]);
  }, 'Save');
}

// ---------- after logging ----------
// What a finished workout did for the plan, shown under it on Today
export function afterLog(w) {
  const plan = P.planFor(w); if (!plan) return '';
  const ts = P.tracks(plan).filter(t => !t.steady && t.steps.some(s => s.w.id == w.id && s.did)); if (!ts.length) return '';
  return `<div class="plog"><b>What this did for the plan</b>${ts.map(t => { const s = t.steps.find(s => s.w.id == w.id), nx = t.steps.find(x => x.date > s.date && x.status == 'planned'), bad = t.trouble?.some(x => x.w.id == w.id), up = t.ahead?.w.id == w.id; return `<a href="${thref(t)}" style="${col(t.cat)}"><i class="cdot"></i><span><b>${esc(t.name)}</b><small>${bad ? P.advise(t).need ? 'Came up short. See the suggestion' : 'Just short. Carry on' : up ? 'Ahead of the plan' : 'On plan'}${nx && !bad ? ` · next ${esc(nx.txt)}, ${D.relShort(nx.date)}` : ''}</small></span><em>${Math.round(t.pct * 100)}%</em></a>`; }).join('')}</div>`;
}
// "Step 3 of 22 · 265 lb by May 24", under an exercise on Today and in the planner
export function stepLine(w, ex, ts) {
  const t = ts.find(t => t.ex == ex && !t.steady && t.steps.some(s => s.w.id == w.id)); if (!t) return '';
  const i = t.steps.findIndex(s => s.w.id == w.id), s = t.steps[i];
  return `<a class="stepl" href="${thref(t)}" style="${col(t.cat)}"><i><i style="width:${Math.round((i + 1) / t.steps.length * 100)}%"></i></i>Step ${i + 1} of ${t.steps.length}${s.easy ? ', easy week' : ''}${t.peak ? ` · ${t.fmt(t.peak.v)} by ${short(t.peak.date)}` : ''}</a>`;
}
export const tracksFor = w => { P.ensure(W.personOf(w)); const p = P.planFor(w); return p ? P.tracks(p) : []; };
