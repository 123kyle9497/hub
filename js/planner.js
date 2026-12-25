// The planner: the middle of the app. Every section's things wait in the list on the left until they get a time;
// the day, week and month show exactly when everything happens. Routes:
//   #planner | #planner/day/<date>[/<block>] | #planner/week/<date> | #planner/month/<yyyy-mm>
//   #planner/list[/<section>]  (todos.js)    | #planner/overview  (home.js)
import * as state from './state.js';
import { cache } from './db.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as Wo from './worship.js';
import { $, $$, esc, toast, sheet, afterPress, settle, settleNow, isWhen, inUse, cap } from './util.js';
import { ic } from './icons.js';
import { paint, paintItem, paintBlock, blockTitle, secOfBlock, secName, prefs, nowMins, openTimes, usual, autoPlace, planSheet, checkBlock, checkItem, checkPart, moveWorkout, repFields, bindRep, readRep, dayLoad, partRows } from './plansheet.js';
import { openQuick, create, tags } from './quick.js';
import { parse } from './quickparse.js';
import todos, { areasSheet } from './todos.js';
import { nest, groupSheet, taskSheet, familyInvite } from './under.js';
import home from './home.js';
import { usualWeek, invite } from './usual.js';
import { wireDrag, dragging } from './plandrag.js';
import { lay, MINH } from './lanes.js';

const wide = () => matchMedia('(min-width:860px)').matches;
const ZOOM = [44, 64, 96, 144];
// what the planner is showing; kept while you move around the app
export const V = { view: 'day', d: null, sel: null, draft: null, tray: false, only: null, scope: 'one', scroll: null, addTo: false };
V.view = cache.get('plview', 'day');
export const H = () => ZOOM[cache.get('plzoom', 1)] || 64;
const trayShut = () => cache.get('pltray', false);

const rangeText = mon => { const z = Dt.addDays(mon, 6); return `${Dt.fmt(mon, { month: 'short', day: 'numeric' })} – ${Dt.fmt(z, mon.slice(0, 7) == z.slice(0, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`; };
const hash = () => V.view == 'month' ? `#planner/month/${V.d.slice(0, 7)}` : `#planner/${V.view}/${V.d}`;
// move within the planner without rebuilding the page around it
function go(view, d, replace, keepSel) {
  const day = V.d != d; V.view = view; V.d = d; V.draft = null; if (day && !keepSel) V.sel = null;
  cache.set('plview', view);
  if (location.hash != hash()) history[replace ? 'replaceState' : 'pushState'](null, '', hash());
  dispatchEvent(new Event('hubnav')); redraw();
}

let root = null, redraw = () => {};

export default function planner(el, rest = []) {
  const [v, a, b] = rest;
  if (!D.setup()) { el.innerHTML = '<div class="page"><p class="mut loading">Getting your plan…</p></div>'; return; }
  if (v == 'list') return todos(el, a);
  if (v == 'overview') return home(el);
  const td = Dt.today();
  if (v == 'month') { V.view = 'month'; const m = /^\d{4}-\d{2}$/.test(a || '') ? a : td.slice(0, 7); if (V.d?.slice(0, 7) != m) V.d = m == td.slice(0, 7) ? td : m + '-01'; }
  else if (v == 'day' || v == 'week') { V.view = v; V.d = Dt.isDate(a) ? a : td; }
  else { if (!['day', 'week', 'month'].includes(V.view)) V.view = 'day'; V.d = td; }
  V.draft = null; V.addTo = false;
  V.sel = b ? decodeURIComponent(b) : null; if (V.sel && !D.byOccId(V.sel)) V.sel = null;
  if (V.sel) { const o = D.byOccId(V.sel); V.scroll = Math.max(0, (o.at - 60) / 60 * H()); }
  cache.set('plview', V.view);
  el.className = 'pl';
  el.innerHTML = '<header class="pl-top"></header><div class="pl-body"><aside class="tray" aria-label="To plan"></aside><div class="pl-main"></div><aside class="insp" aria-label="Details"></aside></div><div class="pl-fab"></div>';
  root = el;
  let queued = false, late = false;
  const draw = () => {
    late = false; if (!el.isConnected) return;
    if (dragging()) { if (!queued) { queued = true; setTimeout(() => { queued = false; redraw(); }, 300); } return; }
    keep(el, () => drawAll(el));
  };
  redraw = now => (now === true ? draw() : afterPress(draw));
  wireDrag(el, { drop, compose: (d, at, len) => { V.sel = null; V.draft = { d, at, len }; redraw(true); if (wide()) $('.insp [name=title]', el)?.focus(); }, H, step: () => (H() >= 96 ? 5 : 15) });
  el.addEventListener('click', clicks); el.addEventListener('change', changes); el.addEventListener('submit', submits); swipes(el);
  el.addEventListener('focusout', e => { if (swapping) return; const box = $('.insp', el), t = e.target; if (t._owed) { t._owed = false; const f = t.closest('form'); if (f) apply(t, f, V.sel); } if (isWhen(e.target) && box._late) setTimeout(() => { if (box._late && !inUse(box)) redraw(); }); });
  el.addEventListener('input', e => { if (e.target.name == 'title' && e.target.closest('.compose')) composeList(e.target.value); if (e.target.name == 'addq') addList(e.target.value); });
  const tick = setInterval(() => { if (!el.isConnected) return clearInterval(tick); placeNow(el); }, 30000);
  const offs = [D.onChange(re), W.onChange(re), E.onChange(re)];
  // after whatever is making the change has finished with it (it may still have to say what's selected now)
  function re() { if (!el.isConnected) return offs.forEach(f => f()); if (!late) { late = true; queueMicrotask(() => late && redraw()); } }
  Wo.load().then(() => redraw()).catch(() => {});
  drawAll(el, true);
}

// On a phone: swipe the day for the next one, the strip for the next week, the month for the next month
function swipes(el) {
  let s = null;
  el.addEventListener('touchstart', e => {
    const t = e.touches[0], at = x => e.target.closest?.(x);
    // (the very edge belongs to the iPhone's own back swipe, and the all-day row scrolls sideways itself)
    s = e.touches.length != 1 || at('.insp,.tray,.alld,input,textarea') || t.clientX < 20 || t.clientX > innerWidth - 12 ? null : { x: t.clientX, y: t.clientY, t: Date.now(), n: at('.tick7') ? 7 : at('.monthv') ? 1 : V.view == 'day' && at('.pl-scroll') ? 1 : 0 };
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (!s?.n || dragging()) return;
    const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, n = dx < 0 ? 1 : -1;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - s.t > 700) return;
    if (s.n == 7) go('day', Dt.addDays(V.d, 7 * n)); else stepDay(n);
    const m = $(V.view == 'month' ? '.mgrid' : s.n == 7 ? '.tick7' : '.cols7', el);
    if (m && !matchMedia('(prefers-reduced-motion: reduce)').matches) m.animate([{ transform: `translateX(${n * 36}px)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }, { passive: true });
}

// Redraw without losing the scroll position or the field being typed in
let swapping = false;   // boxes that are taken away mid-redraw fire a change of their own, which isn't one
function keep(el, fn) {
  const pos = ['.tray-in', '.pl-scroll', '.insp-in'].map(s => { const x = $(s, el); return [s, x?.scrollTop, x?.scrollLeft]; });
  const a = el.contains(document.activeElement) ? document.activeElement : null, k = a && (a.name ? `[name="${a.name}"]` : a.dataset.id ? `.blk[data-id="${CSS.escape(a.dataset.id)}"]` : null);
  let st = null; try { st = a?.selectionStart; } catch (e) {}
  // half-typed text goes along to the new box, and is saved when that one is left
  const box = $('.insp', el), same = box?._for == (V.sel || (V.draft ? 'new' : '')), v = same && a?.matches('textarea,input:not([type]),input[type=text]') && a.closest('.insp') ? a.value : null, owed = v != null && (a._owed || v != a.defaultValue);
  swapping = true; try { fn(); } finally { swapping = false; }
  for (const [s, y, x] of pos) { const n = $(s, el); if (n && y != null) { n.scrollTop = y; n.scrollLeft = x; } }
  if (k) { const n = $(k, el); if (n) { if (v != null) { n.value = v; n._owed = owed && !!n.closest('.det'); } n.focus({ preventScroll: true }); try { if (st != null) n.setSelectionRange(st, st); } catch (e) {} } }
}

function drawAll(el, first) {
  if (V.sel && !D.byOccId(V.sel)) V.sel = null;
  el.dataset.view = V.view; el.classList.toggle('traymin', trayShut() && wide()); el.classList.toggle('open', !!(V.sel || V.draft)); el.classList.toggle('trayopen', V.tray);
  $('.pl-top', el).innerHTML = top();
  $('.tray', el).innerHTML = tray();
  $('.pl-main', el).innerHTML = V.view == 'month' ? month() : timeline(V.view == 'day' ? [V.d] : Array.from({ length: 7 }, (_, i) => Dt.addDays(Dt.mondayOf(V.d), i)));
  // a time being picked in the details stays put; the rest of the panel catches up when it's done
  const box = $('.insp', el), now = V.sel || (V.draft ? 'new' : '');
  if (inUse(box) && box._for == now) { box._late = true; fillWhen(box); }
  else { box.innerHTML = insp(); box._for = now; box._late = false; const f = $('form', box); if (f) bindRep(f); }
  $('.pl-fab', el).innerHTML = fab(); fitAny();
  if (V.view != 'month') {
    const s = $('.pl-scroll', el);
    if (first || V.scrolled != V.view) {
      // now, or the first thing planned
      const ds = V.view == 'day' ? [V.d] : Array.from({ length: 7 }, (_, i) => Dt.addDays(Dt.mondayOf(V.d), i)), ats = ds.flatMap(d => D.on(d).map(o => o.at)), at = ds.includes(Dt.today()) ? nowMins() - 90 : (ats.length ? Math.min(...ats) : prefs().from + 60) - 45;
      s.scrollTop = V.scroll ?? Math.max(0, at / 60 * H()); V.scroll = null; V.scrolled = V.view;
      if (V.view == 'week' && !wide()) { const c = $(`.col[data-d="${V.d}"]`, el); if (c) s.scrollLeft = c.offsetLeft - 48; }
    }
    s.addEventListener('scroll', () => { const h = $('.wkh', el); if (h) h.scrollLeft = s.scrollLeft; tuck(s); }, { passive: true }); tuck(s);
  }
  placeNow(el);
}

// ---------- the top bar ----------
const load = dayLoad;
const loadBar = (l, of) => `<span class="loadb" aria-hidden="true">${l.map(x => `<i style="${x.k};flex:${x.n}"></i>`).join('')}${of ? `<i class="free" style="flex:${of}"></i>` : ''}</span>`;
function top() {
  const td = Dt.today(), wk = Dt.mondayOf(V.d), title = V.view == 'day' ? `<h1>${Dt.fmt(V.d, { weekday: 'long' })}, <span>${Dt.fmt(V.d, { month: wide() ? 'long' : 'short', day: 'numeric' })}</span></h1>` : V.view == 'week' ? `<h1>${rangeText(wk)}</h1>` : `<h1>${Dt.fmt(V.d.slice(0, 7) + '-01', { month: wide() ? 'long' : 'short' })} <span>${V.d.slice(0, 4)}</span></h1>`;
  const days = V.view == 'day' ? [V.d] : V.view == 'week' ? Array.from({ length: 7 }, (_, i) => Dt.addDays(wk, i)) : null;
  const tot = days && days.reduce((n, d) => n + D.total(d), 0), left = V.view == 'day' ? So.countToPlan(V.d) : 0;
  const strip = V.view == 'day' ? `<div class="tick7" role="group" aria-label="This week">${Array.from({ length: 7 }, (_, i) => Dt.addDays(wk, i)).map(d => `<button data-day="${d}" class="${d == V.d ? 'on' : ''}${d == td ? ' today' : ''}" aria-label="${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}"${d == V.d ? ' aria-current="date"' : ''}><small>${Dt.fmt(d, { weekday: 'narrow' })}</small><b>${+d.slice(8)}</b>${loadBar(load(d).slice(0, 4))}</button>`).join('')}</div>` : '';
  return `<div class="pl-nav"><button class="icb" data-step="-1" aria-label="Previous ${V.view}">${ic('left')}</button><button class="tdb" data-today${V.d == td ? ' disabled' : ''}>Today</button><button class="icb" data-step="1" aria-label="Next ${V.view}">${ic('right')}</button>${title}</div>
<div class="pl-sum">${days ? `<b>${tot ? D.dur(tot) : 'Nothing'}</b> planned${left ? ` · <b>${left}</b> to plan` : ''}` : ''}</div>
<div class="pl-act"><div class="segc" role="group" aria-label="View">${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([k, n]) => `<button data-view="${k}" aria-pressed="${V.view == k}">${n}</button>`).join('')}<a class="segl" href="#planner/list">To-dos</a></div>${D.canUndo() ? `<button class="icb" data-undo aria-label="Undo: ${esc(D.canUndo().label)}" title="Undo: ${esc(D.canUndo().label)}">${ic('undo')}</button>` : ''}<button class="icb" data-menu aria-label="More" aria-haspopup="menu">${ic('more')}</button><button class="addb" data-add>${ic('plus')}<span>Add</span></button></div>${strip}`;
}
const fab = () => { const n = So.toPlan(focusDay()).filter(g => ['late', 'day', 'aim'].includes(g.id)).reduce((a, g) => a + g.items.length, 0); return `<button class="fabt" data-tray>${ic('mine')}<span>To plan</span>${n ? `<b>${n}</b>` : ''}</button><button class="fabp" data-add aria-label="Add">${ic('plus')}</button>`; };

// ---------- the list of things to plan ----------
const focusDay = () => V.view == 'day' ? V.d : V.d >= Dt.today() ? V.d : Dt.today();
const whenText = it => (it.kind == 'daily' && !it.round) || !it.when ? '' : it.late ? `was ${it.due ? 'due' : 'for'} ${D.relShort(it.when)}` : it.when == focusDay() && !it.due ? '' : `${it.due ? 'due ' : ''}${D.relShort(it.when)}`;
function item(it, d) {
  const p = So.plan(it, d), len = it.left ? Math.min(it.left, So.lenFor(it)) : So.lenFor(it), w = whenText(it);
  const own = it.own && it.parts?.length ? it : null, kids = own && (cache.get('plkids', [])).includes(it.key), n = own && it.parts.filter(p => p.done).length;
  const sub = [it.sub && it.sub != it.title ? it.sub : '', it.amt ? So.amount(it) : '', own && !kids ? inIt(it) : ''].filter(Boolean).join(' · ');
  const aim = it.wk ? `<span class="tiaim"><i style="width:${Math.min(100, p.mins / it.wk * 100)}%"></i></span><small>${D.dur(p.mins)} of ${D.dur(it.wk)} this week</small>` : p.state == 'part' ? `<small>${D.dur(p.mins)} of ${D.dur(it.est)} planned</small>` : '';
  return `<div class="ti${it.late ? ' late' : ''}${it.big ? ' big' : ''}" data-key="${esc(it.key)}" data-kd="${d}" data-len="${len}" style="${paintItem(it)}">${it.kind == 'going' ? '<i class="tsq"></i>' : `<button class="tick" data-tick aria-label="Done: ${esc(it.title)}"></button>`}
<button class="tib" data-item><b>${it.pri ? `<i class="pri p${it.pri}" title="Priority ${it.pri}">${ic('flag')}</i>` : ''}${esc(it.title)}</b>${w || sub ? `<span class="tim">${w ? `<em>${cap(w)}</em>` : ''}${sub ? `<span>${esc(sub)}</span>` : ''}</span>` : ''}${aim}</button>
<span class="tir"><button class="tau" data-auto title="Plan at the next open time" aria-label="Plan ${esc(it.title)} at the next open time">${D.dur(len)}</button>${own ? `<button class="tix" data-kids aria-expanded="${!!kids}" aria-label="What’s in ${esc(it.title)}: ${n} of ${it.parts.length} done">${n}/${it.parts.length}${ic('down')}</button>` : ''}</span></div>${kids ? `<div class="tin" data-kd="${d}">${partRows(it.key, it)}</div>` : ''}`;
}
// what's in a to-do, in a few words
const inIt = it => D.refsOf(it.own).map(k => (k.startsWith('s:') ? it.own.sub.find(s => 's:' + s.id == k)?.t : So.nameOf(k))).filter(Boolean).join(', ');
// (reading, catechism and confession on their own: offer to make them one thing, right after them)
const group = (g, d) => { const w = g.id == 'day' ? g.items.filter(i => ['rd', 'wsc', 'wcf'].includes(i.key)) : [], ask = w.length > 1 && familyInvite(); return g.items.map(i => item(i, d) + (ask && i == w.at(-1) ? ask : '')).join(''); };
function tray() {
  const d = focusDay(), gs = So.toPlan(d), secs = [...new Set(gs.flatMap(g => g.items.map(i => i.sec)))], n = gs.flatMap(g => g.items).length;
  if (V.only && !secs.includes(V.only)) V.only = null;
  const shown = gs.map(g => ({ ...g, items: g.items.filter(i => !V.only || i.sec == V.only) })).filter(g => g.items.length), fill = shown.filter(g => ['late', 'day', 'aim'].includes(g.id)).flatMap(g => g.items);
  const fold = new Set(cache.get('plfold', []));
  return `<div class="tray-h"><h2>To plan</h2><button class="icb trx" data-tray aria-label="${wide() ? 'Hide the list' : 'Close'}">${ic(wide() ? 'left' : 'x')}</button></div>
<div class="tray-in"><button class="trayadd" data-add="list">${ic('plus')}Add something to do</button>
${secs.length > 1 ? `<div class="secf" role="group" aria-label="Show only">${secs.map(s => `<button data-only="${s}" class="${V.only == s ? 'on' : V.only ? 'off' : ''}" style="${paint(s)}" aria-pressed="${V.only == s}"><i></i>${So.SEC[s].name}</button>`).join('')}</div>` : ''}
${shown.map(g => `<section class="tg tg-${g.id}"><button class="tgh" data-fold="${g.id}" aria-expanded="${!fold.has(g.id)}">${esc(g.name)}<small>${g.items.length}</small>${ic('down')}</button>${fold.has(g.id) ? '' : group(g, d)}</section>`).join('') || `<div class="empty"><b>${n ? 'Nothing here' : 'Everything has a time'}</b><p>${n ? 'Clear the filter to see the rest.' : 'New things from your budget, workouts, worship, journals and studies show up here until they’re planned.'}</p></div>`}</div>
${fill.length > 1 && d >= Dt.today() ? `<div class="tray-f"><button data-fill>${ic('fit')}Fit ${fill.length} into ${d == Dt.today() ? 'today' : Dt.fmt(d, { weekday: 'long' })}</button></div>` : ''}
<button class="trayshow" data-tray aria-label="Show the list to plan">${ic('right')}<span>To plan</span>${n ? `<b>${n}</b>` : ''}</button>`;
}

// ---------- day and week ----------
const pos = (x, h) => `top:${x.at / 60 * h}px;height:${Math.max(MINH, x.len / 60 * h) - 2}px;left:calc(${(x.l * 100).toFixed(3)}% + 1px);width:calc(${(x.w * 100).toFixed(3)}% - 3px)${x.half || x.clear ? `;--bw:${(x.w * 100).toFixed(2)}%` : ''}`;
// How much height a block's text has (--h) and how many lines its title may take (--tl). Only whole lines are shown: css wraps
// what doesn't fit under the lines before it out of sight.
const room = (x, h) => { const px = Math.min(Math.max(MINH, x.len / 60 * h), (x.clear ?? 1e4) / 60 * h) - 2; return `;--h:${px.toFixed(1)}px;--tl:${px < 46 ? 1 : 2}`; };
// A block's time, as much of it as fits: 9:30 – 11 AM, 9:30 – 11, 9:30 AM, 9:30a. `used` is what else stands in that line, in px.
const colW = () => { const m = $('.pl-main', root)?.clientWidth || innerWidth; return V.view == 'day' ? m - (wide() ? 68 : 58) : wide() ? (m - 58) / 7 : 112; };
const pen = document.createElement('canvas').getContext('2d'), nameW = t => { pen.font = `650 ${wide() ? 13.5 : 14.5}px Figtree, system-ui, sans-serif`; return pen.measureText(t).width + 9; };
const whenIn = (a, z, x, used = 0) => {
  const wk = V.view == 'week', px = colW() * (x.half ? x.w / 2 : x.w) - (wk ? 15 : 19), max = (px - (used && px > 72 && !(wk && x.w < .62) ? (wk ? 20 : 28) : 0) - used) / 6.8, r = D.range(a, z);
  return [r, r.replace(/ [AP]M/g, ''), D.clock(a).replace(':00', '')].find(t => t.length <= max) || D.clock(a, true);
};
function blockHtml(o, h, x) {
  const px = Math.max(MINH, o.len / 60 * h), size = px < 30 ? 'xs' : px < 52 ? 's' : px < 96 ? 'm' : 'l', done = D.isDone(o), refs = (o.b.refs || []).map(k => So.resolve(k, o.d)).filter(Boolean);
  const fit = Math.min(px, (x.clear ?? 1e4) / 60 * h), todo = o.b.todo || [], parts = refs.flatMap(r => r.parts || []), all = [...todo.map(t => D.itemDone(o, t)), ...parts.map(p => p.done), ...(refs.length > 1 ? refs.filter(r => r.kind != 'going').map(r => r.done) : [])];
  const list = size == 'l' ? [...(refs.length > 1 || o.b.title ? refs.map(r => [r.title, r.done]) : parts.length ? parts.map(p => [p.t, p.done]) : refs.length ? So.lines(refs[0]) : []), ...todo.map(t => [t.t, D.itemDone(o, t)])].slice(0, Math.max(0, Math.floor((fit - 40) / 18))) : [];
  const meta = x.clear && V.view == 'week' ? [] : [all.length ? `${all.filter(Boolean).length}/${all.length}` : '', o.b.place ? esc(o.b.place) : '', refs.length == 1 && refs[0].sub ? esc(refs[0].sub) : ''].filter(Boolean);
  const nl = size == 'l' && o.b.notes ? Math.floor((fit - 20 - 18 * ((V.view == 'week' ? 3 : 2) + !!meta.length + list.length)) / 18) : 0;
  const two = size == 's' && px >= 44, brief = size == 'xs' || (size == 's' && !two && V.view == 'week'), side = 1 + (size == 's' && !two && !brief ? nameW(blockTitle(o)) : 0) + (o.rep && V.view != 'week' ? 18 : 0);
  const long = D.dur(o.len), full = side + 6 + 7 * long.length, dur = brief || (!wide() && (size == 's' || x.w < .62)) || (V.view != 'week' && whenIn(o.at, o.end, x, full) != D.range(o.at, o.end)) ? '' : long;
  return `<div class="blk ${size}${two ? ' two' : ''}${V.view == 'week' && x.w < .62 ? ' nar' : ''}${done ? ' done' : ''}${o.id == V.sel ? ' sel' : ''}${x.over ? ' over' : ''}${x.half ? ' half' : ''}"${x.clear ? ` data-clear="${Math.round(x.clear / 60 * h)}"` : ''} data-id="${esc(o.id)}" tabindex="0" role="button" aria-label="${esc(blockTitle(o))}, ${D.range(o.at, o.end)}${done ? ', done' : ''}" style="${pos(x, h)};${paintBlock(o.b)}${size == 'm' || size == 'l' ? room(x, h) : ''}"><button class="bck" data-check aria-label="${done ? 'Not done' : 'Done'}" tabindex="-1">${ic('check')}</button><div class="bbd"><b>${esc(blockTitle(o))}</b><span class="btm"><span>${brief ? D.clock(o.at, true) : whenIn(o.at, o.end, x, dur && V.view != 'week' ? full : side)}</span>${dur && `<i>${dur}</i>`}${o.rep ? ic('repeat') : ''}</span>${size == 'l' || size == 'm' ? (meta.length ? `<span class="bme">${meta.join(' · ')}</span>` : '') : ''}${list.length ? `<ul>${list.map(([t, d]) => `<li class="${d ? 'on' : ''}">${esc(t)}</li>`).join('')}</ul>` : ''}${nl > 0 ? `<p style="-webkit-line-clamp:${nl}">${esc(o.b.notes)}</p>` : ''}</div><i class="rs" data-rs></i></div>`;
}
// Something on a day that has no time: tick it off, or press it for more. Drag it onto the hours to give it one.
const anyHtml = (x, d) => { const n = x.own && x.parts?.length; return `<span class="anyc${x.done ? ' done' : ''}${x.late ? ' late' : ''}${x.big ? ' big' : ''}" data-key="${esc(x.key)}" data-kd="${d}" data-len="${So.lenFor(x)}" style="${paintItem(x)}" title="${esc(x.title)}"><button class="tick" data-atick aria-pressed="${!!x.done}" aria-label="${x.done ? 'Not done' : 'Done'}: ${esc(x.title)}"></button><button class="anyt" data-aopen>${x.tag ? `<small>${esc(x.tag)}</small>` : ''}<b>${esc(x.title)}</b>${n ? `<i>${x.parts.filter(p => p.done).length}/${n}</i>` : ''}${x.late ? `<em>${cap(D.relShort(x.when))}</em>` : ''}</button></span>`; };
const topHtml = (f, d) => (f.it ? anyHtml({ ...f.it, tag: f.tag }, d) : f.key ? anyHtml(f, d) : flagHtml(f));
// (what comes every day last, so it doesn't crowd out the rest; then what's done)
const often = f => !!(f.it || f).often, openFirst = l => [...l.filter(x => !x.done && !often(x)), ...l.filter(x => !x.done && often(x)), ...l.filter(x => x.done)];
function anyRow(d) {
  const s = So.strip(d), l = openFirst([...s.flags, ...s.items]), td = Dt.today(); if (!l.length && d < td) return '';
  return `<div class="alld one${V.anyAll == d ? ' all' : ''}" data-any="${d}"><span class="gut">Any time</span><div>${l.map(f => topHtml(f, d)).join('')}<button class="anym" data-anyall="${d}" hidden></button>${d >= td ? `<button class="anya" data-anyadd="${d}" aria-label="Add something for ${D.relMid(d)}, without a time">${ic('plus')}${l.length ? '' : `<span>Something for ${D.relMid(d)}, no set time</span>`}</button>` : ''}</div></div>`;
}
// It takes three lines at most, so the hours stay in view. The rest is behind a button, which folds it again.
// The + gets no line to itself: below two lines or more it goes under the label.
function fitAny() {
  const box = $('.alld.one>div', root), more = box && $('.anym', box); if (!more) return;
  const l = [...box.querySelectorAll('.anyc,.flg')], add = $('.anya', box), mid = x => x.offsetTop + x.offsetHeight / 2; let n = 0;
  const rows = () => { let r = 0, y = -99; for (const x of box.children) if (!x.hidden && !x.matches('.low') && mid(x) > y + 12) { r++; y = mid(x); } return r; };
  const low = () => { if (!add) return; add.classList.remove('low'); const all = rows(); add.classList.add('low'); if (all < 3 || rows() == all) add.classList.remove('low'); };
  for (const x of l) x.hidden = false; more.hidden = true; low();
  if (box.parentNode.classList.contains('all')) { if (rows() > 3) { more.hidden = false; more.textContent = 'Show less'; low(); } return; }
  while (l.length > 1 && rows() > 3) { l.pop().hidden = true; more.hidden = false; more.textContent = `${++n} more`; low(); }
}
addEventListener('resize', () => root && fitAny());
const flagHtml = f => `<a class="flg${f.done ? ' done' : ''}${f.big ? ' big' : ''}" href="${f.href}" style="${paint(f.sec, f.area)}" title="${esc(f.title)}"><small>${esc(f.tag)}</small>${esc(f.title)}</a>`;
function timeline(days) {
  const h = H(), td = Dt.today(), pf = prefs(), one = days.length == 1, sum = one ? null : So.daySummary(days);
  const want = d => sum.get(d).left.filter(x => (x.kind == 'once' && !x.due) || x.round).map(x => `<button class="flg want" data-key="${esc(x.key)}" data-kd="${d}" data-len="${So.lenFor(x)}" style="${paintItem(x)}" title="${esc(x.title)}: needs a time"><b>${esc(x.title)}</b></button>`);
  const col = (d, i) => {
    const xs = lay([...D.on(d).map(o => ({ o, at: o.at, len: o.len })), ...So.fixed(d).map(f => ({ f, at: f.at, len: f.len }))], h);
    const draft = V.draft?.d == d ? `<div class="blk draft" style="top:${V.draft.at / 60 * h}px;height:${Math.max(MINH, V.draft.len / 60 * h) - 2}px;left:1px;right:3px"><div class="bbd"><b>New block</b><span class="btm">${D.range(V.draft.at, V.draft.at + V.draft.len)}</span></div></div>` : '';
    return `<div class="col${d == td ? ' today' : ''}${d < td ? ' past' : ''}" data-d="${d}">${xs.map(x => x.o ? blockHtml(x.o, h, x) : `<a class="fixd${x.over ? ' over' : ''}" href="${x.f.href}" style="${pos(x, h)};--dot:${x.f.dot}${room(x, h)}" title="${esc(x.f.title)}, ${D.range(x.at, x.at + x.len)}"><b>${esc(x.f.title)}</b>${one && (wide() || x.w > .62) ? `<span>${D.range(x.at, x.at + x.len)} · ${esc(x.f.sub)}</span>` : `<span>${whenIn(x.at, x.at + x.len, x)}</span><small>${esc(x.f.sub)}</small>`}</a>`).join('')}${draft}</div>`;
  };
  // deadlines and what's open, then what still needs a time, and what's done
  const heads = one ? [] : days.map(d => { const s = sum.get(d), l = [...s.flags, ...s.items], h = f => topHtml(f, d); return [...l.filter(x => !x.done && !often(x)).map(h), ...want(d), ...l.filter(x => !x.done && often(x)).map(h), ...l.filter(x => x.done).map(h)]; }), anyFl = heads.some(l => l.length);
  return `${one ? anyRow(days[0])
    : `<div class="wkh"><span class="gut"></span>${days.map((d, i) => { const m = D.total(d); return `<div class="wkd${d == td ? ' today' : ''}${d == V.d ? ' on' : ''}" data-any="${d}"><button data-day="${d}"><small>${Dt.fmt(d, { weekday: 'short' })}</small><b>${+d.slice(8)}</b><em>${m ? D.dur(m) : ''}</em></button>${anyFl ? `<div class="wkf">${heads[i].slice(0, 3).join('')}${heads[i].length > 3 ? `<button class="wkm" data-day="${d}">+${heads[i].length - 3} more</button>` : ''}</div>` : ''}</div>`; }).join('')}</div>`}
${invite()}<div class="pl-scroll" tabindex="-1"><div class="grid${one ? ' one' : ''}" style="--h:${h}px;height:${h * 24}px"><div class="hours" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<span style="top:${i * h}px">${i ? D.clock(i * 60).replace(':00', '') : ''}</span>`).join('')}</div>
<div class="cols7" style="--n:${days.length}"><i class="off" style="height:${pf.from / 60 * h}px"></i><i class="off" style="top:${pf.to / 60 * h}px;bottom:0"></i>${days.map(col).join('')}</div></div></div>
<div class="zoomc" role="group" aria-label="Zoom"><button data-zoom="-1" aria-label="Show more hours"${cache.get('plzoom', 1) <= 0 ? ' disabled' : ''}>−</button><button data-zoom="1" aria-label="Show more detail"${cache.get('plzoom', 1) >= ZOOM.length - 1 ? ' disabled' : ''}>+</button></div>`;
}
// A long block's name stays in sight as you scroll past its start. Once it gets to the blocks lying on top, it keeps to the strip left of them.
const tuck = s => $$('.blk[data-clear]', s).forEach(b => { b._th ??= $('.bbd', b).offsetHeight; const d = s.scrollTop - parseFloat(b.style.top); b.classList.toggle('tuck', d > 4 && d + b._th + 10 > +b.dataset.clear); });
function placeNow(el) {
  $$('.nowl', el).forEach(x => x.remove());
  const c = $(`.col[data-d="${Dt.today()}"]`, el); if (!c) return;
  const n = document.createElement('i'); n.className = 'nowl'; n.style.top = nowMins() / 60 * H() + 'px'; n.dataset.t = D.clock(nowMins(), true); c.append(n);
}

// ---------- month ----------
function month() {
  const m = V.d.slice(0, 7), td = Dt.today(), start = Dt.mondayOf(m + '-01'), n = Math.ceil((D.daysBetween(start, Dt.addMonths(m, 1) + '-01')) / 7) * 7, days = Array.from({ length: n }, (_, i) => Dt.addDays(start, i));
  const sum = So.daySummary(days), room = n > 35 ? 3 : 4;
  // what happens every day, or every weekday, is only counted here, so a cell shows what sets its day apart
  const same = o => o.rep && !D.isSlot(o.b.refs?.[0]) && (o.b.rep.n || 1) == 1 && (o.b.rep.f == 'day' || (o.b.rep.f == 'week' && o.b.rep.days?.length > 4));
  const cell = d => {
    const s = sum.get(d), all = D.on(d), same1 = all.filter(same), usual = same1.length, os = all.filter(o => !same(o)).sort((a, b) => !!a.b.rep - !!b.b.rep || a.at - b.at), once = s.left.filter(x => x.kind == 'once' || (x.round && !x.often));
    const chips = [...s.flags.filter(f => f.tag != 'Class').map(f => `<span class="mc flag${f.done ? ' done' : ''}" style="${paint(f.sec, f.area)}">${ic('flag')}<b>${esc(f.title)}</b></span>`),
      ...s.items.filter(x => !x.late && (x.kind != 'daily' || (x.round && !x.often))).map(x => `<span class="mc any${x.done ? ' done' : ''}" data-key="${esc(x.key)}" data-kd="${d}" data-len="${So.lenFor(x)}" style="${paintItem(x)}"><i></i><b>${esc(x.title)}</b></span>`),
      ...os.map(o => `<span class="mc${D.isDone(o) ? ' done' : ''}" data-id="${esc(o.id)}" style="${paintBlock(o.b)}"><small>${D.clock(o.at, true)}</small><b>${esc(blockTitle(o))}</b></span>`),
      ...once.filter(x => !s.flags.some(f => f.key == x.key)).map(x => `<span class="mc want" data-key="${esc(x.key)}" data-kd="${d}" data-len="${So.lenFor(x)}" style="${paintItem(x)}"><b>${esc(x.title)}</b></span>`)];
    const show = chips.length > (usual ? room : room + 1) ? room : chips.length, more = chips.length - show;
    return `<div class="mcell${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}${d == V.d ? ' on' : ''}${d < td ? ' past' : ''}" data-cell="${d}"><button class="mdn" data-mday="${d}" aria-label="${Dt.fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${all.length} planned">${+d.slice(8)}</button><div class="mch">${chips.slice(0, show).join('')}${more || usual ? `<small class="mmore">${[more ? `+${more} more` : '', usual > 1 ? `${usual} as usual` : usual && !more ? `${D.clock(same1[0].at, true)} ${esc(blockTitle(same1[0]))}` : ''].filter(Boolean).join(', ')}</small>` : ''}</div>${loadBar(load(d))}</div>`;
  };
  return `<div class="monthv"><div class="mhead">${Dt.DOW.map(x => `<span>${x}</span>`).join('')}</div><div class="mgrid" style="--w:${n / 7}">${days.map(cell).join('')}</div></div><div class="mag">${agenda(V.d)}</div>`;
}
function agenda(d) {
  const os = D.on(d), s = So.strip(d), fl = openFirst([...s.flags, ...s.items]), fx = So.fixed(d);
  const rows = [...os.map(o => [o.at, `<button class="agr" data-open="${esc(o.id)}" style="${paintBlock(o.b)}"><span class="agt">${D.clock(o.at)}<small>${D.dur(o.len)}</small></span><i></i><span class="${D.isDone(o) ? 'dn' : ''}"><b>${esc(blockTitle(o))}</b><small>${esc(secName(o.b))}</small></span></button>`]), ...fx.map(f => [f.at, `<a class="agr fx" href="${f.href}" style="--k:${f.dot}"><span class="agt">${D.clock(f.at)}<small>${D.dur(f.len)}</small></span><i></i><span><b>${esc(f.title)}</b><small>${esc(f.sub)}</small></span></a>`])].sort((a, b) => a[0] - b[0]);
  return `<div class="agh"><h2>${D.rel(d)}${/\d/.test(D.rel(d)) ? '' : `<small>${Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}</small>`}</h2><button class="sm" data-godday="${d}">Open day</button></div>${fl.length ? `<div class="agf">${fl.map(f => topHtml(f, d)).join('')}</div>` : ''}${rows.map(r => r[1]).join('') || (fl.length ? '' : '<p class="mut">Nothing planned yet.</p>')}`;
}

// ---------- details ----------
function mini(d) {
  const m = d.slice(0, 7), td = Dt.today(), s = Dt.mondayOf(m + '-01');
  return `<div class="mini"><div class="minih"><b>${Dt.monthName(m)}</b><button class="icb" data-mini="-1" aria-label="Previous month">${ic('left')}</button><button class="icb" data-mini="1" aria-label="Next month">${ic('right')}</button></div><div class="minig">${Dt.DOW.map(x => `<small>${x[0]}</small>`).join('')}${Array.from({ length: 42 }, (_, i) => Dt.addDays(s, i)).map(x => { const l = load(x); return `<button data-day="${x}" class="${x.slice(0, 7) != m ? 'out' : ''}${x == td ? ' today' : ''}${x == V.d ? ' on' : ''}" aria-label="${Dt.fmt(x, { month: 'long', day: 'numeric' })}">${+x.slice(8)}<span>${l.slice(0, 3).map(y => `<i style="${y.k}"></i>`).join('')}</span></button>`; }).join('')}</div></div>`;
}
function insp() {
  if (V.draft) return compose();
  const o = V.sel && D.byOccId(V.sel);
  if (o) return detail(o);
  const d = V.d, l = load(d), pf = prefs(), tot = l.reduce((n, x) => n + x.n, 0), g = D.gaps(d, d == Dt.today() ? Math.max(pf.from, Math.min(pf.to, nowMins())) : pf.from, pf.to, So.fixed(d)), free = g.reduce((n, [a, z]) => n + z - a, 0), big = [...g].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
  return `<div class="insp-in idle">${mini(V.mini || d)}<div class="dsum"><h3>${D.rel(d)}</h3>${tot ? `${loadBar(l, Math.max(0, free))}<ul>${l.map(x => `<li style="${x.k}"><i></i><span>${esc(x.name)}</span><b>${D.dur(x.n)}</b></li>`).join('')}<li class="fr"><i></i><span>Open${d == Dt.today() ? ' from now' : ''}</span><b>${D.dur(free)}</b></li></ul>` : '<p class="mut">Nothing planned yet. Drag something over from the left, or click a time.</p>'}
${big && big[1] - big[0] >= 45 && d >= Dt.today() ? `<p class="biggap">Longest open stretch<b>${D.range(big[0], big[1])}</b></p>` : ''}</div>
<div class="tips"><h3>Quick ways</h3><p><kbd>N</kbd> add anything</p><p><kbd>T</kbd> today, <kbd>←</kbd> <kbd>→</kbd> move</p><p><kbd>D</kbd> <kbd>W</kbd> <kbd>M</kbd> change view</p></div></div>`;
}
const whenRow = (d, at, len) => `<div class="iw"><input type="date" name="d" value="${d}" aria-label="Day"><div class="iwt"><input type="time" name="at" value="${D.hm(at)}" step="300" aria-label="Starts"><span>to</span><input type="time" name="end" value="${D.hm(at + len)}" step="300" aria-label="Ends"></div><div class="iwl"><button type="button" data-len="-15" aria-label="15 minutes shorter">−</button><input name="len" value="${D.dur(len)}" aria-label="Length" autocomplete="off"><button type="button" data-len="15" aria-label="15 minutes longer">+</button></div></div>`;

const headText = o => `${Dt.fmt(o.d, { weekday: 'long', month: 'long', day: 'numeric' })}<b>${D.range(o.at, o.at + o.len)}</b>`;
// bring the other boxes in line with the one being changed
function fillWhen(box) {
  const o = V.draft || selected(); if (!o) return;
  for (const [n, v] of [['d', o.d], ['at', D.hm(o.at)], ['end', D.hm(o.at + o.len)], ['len', D.dur(o.len)]]) { const x = $(`[name=${n}]`, box); if (x && x != document.activeElement && x.value != v) x.value = v; }
  const p = $('.ihc p', box); if (p) p.innerHTML = headText(o);
}
const follow = id => { V.sel = id; const box = $('.insp', root); if (box) box._for = id; };
function compose() {
  const x = V.draft, w = V.draft.tag;
  return `<form class="insp-in compose"><div class="ih"><span>New block</span><button type="button" class="icb" data-close aria-label="Close">${ic('x')}</button></div>
<input class="ititle" name="title" placeholder="What is this time for?" autocomplete="off" aria-label="What is this time for?" value="${esc(x.title || '')}">
${whenRow(x.d, x.at, x.len)}
<div class="wherec" role="radiogroup" aria-label="Color">${[['', 'Personal', paint('mine')], ...D.areas().map(a => [a.id, a.name, paint('mine', a.id)])].map(([id, n, p]) => `<button type="button" role="radio" aria-checked="${(w || '') == id}" data-carea="${id}" style="${p}"><i></i>${esc(n)}</button>`).join('')}</div>
<button class="p wide" type="submit">Add block</button><h3>Or use it for</h3><div class="complist">${compItems('')}</div></form>`;
}
function compItems(q) {
  const x = V.draft || D.byOccId(V.sel); if (!x) return ''; const have = V.draft ? [] : x.b.refs || [];
  q = q.trim().toLowerCase(); const l = So.toPlan(x.d, { ahead: 30, all: !!q }).flatMap(g => g.items).filter((y, i, a) => a.findIndex(z => z.key == y.key) == i && !have.includes(y.key) && (!q || (y.title + ' ' + y.sub).toLowerCase().includes(q))).slice(0, q ? 12 : 9);
  return l.map(it => `<button type="button" class="compi" data-use="${esc(it.key)}" style="${paintItem(it)}"><i class="sq"></i><span><b>${esc(it.title)}</b><small>${esc([whenText(it), it.sub || So.SEC[it.sec].name].filter(Boolean).join(' · '))}</small></span><em>${D.dur(So.lenFor(it))}</em></button>`).join('') || `<p class="mut">${q ? 'Nothing waiting matches that.' : 'Nothing else is waiting for a time.'}</p>`;
}
const composeList = v => { const x = $('.complist', root); if (x) x.innerHTML = compItems(v.replace(/#\S*/g, '')); };
const addList = v => { const x = $('.addlistw', root); if (x) x.innerHTML = compItems(v); };

function detail(o) {
  const b = o.b, done = D.isDone(o), refs = (b.refs || []).map(k => [k, So.resolve(k, o.d)]), sec = secOfBlock(b), one = refs.length == 1 && refs[0][1];
  const ref = ([k, it]) => !it ? `<div class="rf gone"><span>${esc(b.was || 'Something')} is no longer there</span><button type="button" class="icb" data-unref="${esc(k)}" aria-label="Remove">${ic('x')}</button></div>`
    : `<div class="rf${it.done ? ' done' : ''}" style="${paintItem(it)}">${it.kind == 'going' ? '<i class="tsq"></i>' : `<button type="button" class="tick" data-reft="${esc(k)}" aria-pressed="${it.done}" aria-label="${it.done ? 'Not done' : 'Done'}: ${esc(it.title)}"></button>`}${it.own ? `<button type="button" class="rfo" data-edit="${it.own.id}">` : `<a class="rfo" href="${it.href}">`}<b>${esc(it.title)}</b><small>${esc([it.sub, it.amt ? So.amount(it) : '', it.when && it.kind == 'once' && it.due ? `due ${D.relShort(it.when)}` : ''].filter(Boolean).join(' · '))}</small>${it.own ? `</button><button type="button" class="icb" data-edit="${it.own.id}" aria-label="Edit ${esc(it.title)}">${ic('journal')}</button>` : `</a><a class="icb" href="${it.href}" aria-label="Open in ${So.SEC[it.sec].name}">${ic('open')}</a>`}${refs.length > 1 || b.title ? `<button type="button" class="icb" data-unref="${esc(k)}" aria-label="Take off this block">${ic('x')}</button>` : ''}
${partRows(k, it)}${k.startsWith('bk:') && it.book ? `<div class="rfp"><button type="button" class="sm" data-pages="${esc(k)}">Log pages${it.book.pages ? ` · p. ${it.book.page || 0} of ${it.book.pages}` : ''}</button></div>` : ''}${(it.ws || (it.w ? [it.w] : [])).map((w, i, l) => `<div class="rfw">${l.length > 1 ? `<b>${esc(it.parts[i].t)}</b>` : ''}<ul>${So.lines({ w }).map(([t]) => `<li>${esc(t)}</li>`).join('')}</ul><div class="acts"><a class="btn sm" href="#workout/today/${w.date}">${it.done ? 'See the log' : 'Log it'}</a>${it.done ? '' : `<button type="button" class="sm" data-wadj="${w.id}">Adjust</button><button type="button" class="sm" data-wmiss="${w.id}">${w.date < Dt.today() ? 'Didn’t do it' : 'Can’t make it'}</button>`}</div></div>`).join('')}</div>`;
  const place = one ? `placeholder="${esc(one.title)}"` : 'placeholder="Name this block"';
  return `<form class="insp-in det" style="${paintBlock(b)}"><div class="ihc"><button type="button" class="bck" data-idone aria-pressed="${done}" aria-label="${done ? 'Not done' : 'Done'}">${ic('check')}</button><span>${done ? 'Done' : esc(secName(b))}</span><button type="button" class="icb" data-close aria-label="Close">${ic('x')}</button>
<textarea class="ititle" name="title" rows="1" ${place} aria-label="Title">${esc(b.title || (one ? '' : refs.length ? '' : b.was || ''))}</textarea><p>${headText(o)}</p></div>
${b.rep ? `<div class="scope" role="radiogroup" aria-label="Changes apply to">${[['one', 'Only this day'], ['next', 'From here on'], ['all', 'Every one']].map(([k, n]) => `<button type="button" role="radio" aria-checked="${V.scope == k}" data-scope="${k}">${n}</button>`).join('')}</div>` : ''}
${whenRow(o.d, o.at, o.len)}
<div class="iq">${o.d >= Dt.today() ? '<button type="button" class="sm" data-later>Next open time</button>' : '<button type="button" class="sm" data-totoday>Move to today</button>'}<button type="button" class="sm" data-tomorrow>${o.d < Dt.today() ? 'Tomorrow' : 'Next day'}</button>${o.d >= Dt.today() ? `<button type="button" class="sm" data-toany title="Keep it on the day, without a set time">${ic('sun')}Any time</button>` : ''}</div>
${refs.length ? `<div class="rfs">${refs.map(ref).join('')}</div>` : ''}
${V.addTo ? `<div class="insp-add"><input class="t" name="addq" placeholder="Find something to add" autocomplete="off" aria-label="Find something to add"><div class="addlistw">${compItems('')}</div></div>` : `<button type="button" class="addln" data-addto>${ic('plus')}Do something else in this time too</button>`}
<div class="fl">Steps${(b.todo || []).length ? `<div class="cl">${b.todo.map(t => `<div class="cli2"><label><input type="checkbox" data-step1="${t.id}"${D.itemDone(o, t) ? ' checked' : ''}><span>${esc(t.t)}</span></label><button type="button" class="icb" data-rmstep="${t.id}" aria-label="Remove ${esc(t.t)}">${ic('x')}</button></div>`).join('')}</div>` : ''}<div class="cladd"><input class="t" name="step" placeholder="Add a step" autocomplete="off" aria-label="Add a step" enterkeyhint="done"></div></div>
<label class="fl">Notes<textarea class="t" name="notes" rows="3" placeholder="Anything to remember for this time">${esc(b.notes || '')}</textarea></label>
<div class="two"><label class="fl">Place<input class="t" name="place" value="${esc(b.place || '')}" autocomplete="off"></label><label class="fl">Link<input class="t" name="url" value="${esc(b.url || '')}" autocomplete="off" autocapitalize="none" inputmode="url"></label></div>
${b.url && /^https?:/.test(b.url) ? `<a class="btn sm" href="${esc(b.url)}" target="_blank" rel="noopener">${ic('open')}Open link</a>` : ''}
${sec == 'mine' && !refs.length ? `<div class="fl">Color<div class="wherec" role="radiogroup" aria-label="Color">${[['', 'Personal', paint('mine')], ...D.areas().map(a => [a.id, a.name, paint('mine', a.id)])].map(([id, n, p]) => `<button type="button" role="radio" aria-checked="${(b.area || '') == id}" data-area="${id}" style="${p}"><i></i>${esc(n)}</button>`).join('')}</div></div>` : ''}
${repFields(b.rep)}
<div class="idel"><button type="button" class="sm" data-dup>${ic('copy')}Duplicate</button><button type="button" class="sm danger" data-del>${ic('trash')}${b.rep ? { one: 'Remove this day', next: 'Remove from here on', all: 'Remove every one' }[V.scope] : 'Remove'}</button></div></form>`;
}

// ---------- acting on it ----------
const selected = () => V.sel && D.byOccId(V.sel);
// Change a block's time; a workout or a repeating block needs a little more than that
async function retime(o, patch, scope = 'one') {
  // one day of a standing workout time that changes day takes that day's own workouts along
  if (o.rep && scope == 'one' && patch.d && patch.d != o.d && o.b.refs?.some(D.isSlot)) {
    const of = k => (D.isSlot(k) ? So.slotWorkouts(o.d, k) : []), ws = o.b.refs.flatMap(of); patch = { ...patch, refs: o.b.refs.flatMap(k => (D.isSlot(k) ? of(k).map(w => 'wo:' + w.id) : [k])) };
    follow(D.editBlock(o, patch, 'one', 'Workout moved')); redraw();
    for (const w of ws) if (!await moveWorkout('wo:' + w.id, patch.d)) { D.undo(); return; }
    toast(`Moved to ${Dt.fmt(patch.d, { weekday: 'long' })}, here and in Workout.`); return;
  }
  const before = o.id, rep = !!o.b.rep, wo = !rep && patch.d && patch.d != o.d ? (o.b.refs || []).filter(k => k.startsWith('wo:')) : [];
  const id = D.editBlock(o, patch, scope, 'Block moved');
  if (V.sel == before) follow(id); redraw();
  if (rep && scope == 'one') toast('Changed just this day.', ['Do it from here on', () => { D.undo(); const x = D.byOccId(before); if (x) { const n = D.editBlock(x, patch, 'next', 'Block moved'); if (V.sel) V.sel = n; redraw(); } }]);
  for (const k of wo) { const ok = await moveWorkout(k, patch.d); if (ok) toast(`The workout is on ${Dt.fmt(patch.d, { weekday: 'long' })} now too.`); else D.undo(); }
}
// What a finished drag means. x: { mode, id | key, d, at, len, join, alt }
function drop(x) {
  if (x.mode == 'tray' && !wide()) V.tray = false;   // on a phone the list makes way for the day it was dropped on
  if (x.under) return joinUp(x.key, x.under);
  if (x.any) {
    if (x.mode == 'move') { const o = D.byOccId(x.id); if (o) toAny(o, x.d); return; }
    const it = So.resolve(x.key, x.kd || x.d); if (!it || So.strip(x.d).items.some(i => i.key == x.key && !i.late)) return;
    D.change('Planned without a time', p => So.anyTime(p, x.key, x.d)); if (x.key.startsWith('wo:') && it.when != x.d) moveWorkout(x.key, x.d);
    toast(`${it.title}: ${D.relMid(x.d)}, any time.`, ['Undo', undo]); return;
  }
  if (x.mode == 'create') { V.sel = null; V.draft = { d: x.d, at: x.at, len: x.len }; redraw(true); if (wide()) $('.insp [name=title]', root)?.focus(); return; }
  if (x.mode == 'tray') {
    const it = So.resolve(x.key, x.kd || x.d); if (!it) return;
    if (x.join) { const o = D.byOccId(x.join); if (o && !(o.b.refs || []).includes(x.key)) { V.sel = D.editBlock(o, { refs: [...(o.b.refs || []), x.key], ...(!o.b.title && !o.b.refs?.length ? { title: blockTitle(o) } : {}) }, 'one', 'Added to a block'); redraw(); } return; }
    let at = x.at; if (at == null) { at = openTimes(x.d, x.len, usual(it))[0]; if (at == null) { toast('No open time that day.'); return; } }
    const b = D.addBlock({ d: x.d, at, len: x.len, refs: [x.key], was: it.title }, 'Planned');
    if (x.key.startsWith('wo:') && it.when != x.d) moveWorkout(x.key, x.d);
    if (V.view == 'day' && innerWidth >= 1180) V.sel = b.id;
    V.d = V.view == 'day' ? V.d : x.d; redraw(); return;
  }
  const o = D.byOccId(x.id); if (!o) return;
  if (x.mode == 'move' && x.alt) { const n = { ...JSON.parse(JSON.stringify(o.b)), id: undefined }; for (const k of ['id', 'rep', 'skip', 'dn', 'ck', 'of', 'od', 'done']) delete n[k]; const b = D.addBlock({ ...n, d: x.d, at: x.at ?? o.at }, 'Block copied'); V.sel = b.id; redraw(); return; }
  if (x.d == o.d && (x.at ?? o.at) == o.at && x.len == o.len) return;
  if (x.mode == 'size' && o.b.refs?.length == 1) So.rememberLen(o.b.refs[0], x.len);
  retime(o, { d: x.d, at: x.at ?? o.at, ...(x.len != o.len && { len: x.len }) });
}
// One thing dropped onto another in the list: it goes under it. If the other isn't a to-do that can hold it, a new one goes around both.
function joinUp(key, to) {
  const t = to.startsWith('my:') && D.taskById(to.slice(3)), it = So.resolve(key); if (!it || key == to) return;
  if (D.isParent(it.own)) { toast(`${it.title} has things under it already, so it can’t go under something else.`); return; }
  if (t && D.canHold(t.id, key)) return nest(key, t.id);
  groupSheet([to, key], redraw);
}
// Take a block's time away, but keep what it's for on that day. A block with a name, notes or steps of its own becomes a to-do.
function toAny(o, d, scope = 'one') {
  const b = o.b, every = !!b.rep && scope != 'one', name = blockTitle(o), refs = b.refs || [], plain = !refs.length || b.title || b.notes || b.todo?.length || b.place || b.url;
  D.together(() => D.change('Time taken off', p => {
    D.removeBlock(o, every ? 'next' : 'one');
    const loose = refs.filter(k => !plain || D.isParent(So.resolve(k, d, true)?.own) || k.startsWith('my:') && !b.title && refs.length == 1);
    for (const k of loose) So.anyTime(p, k, d, every && So.resolve(k, d, true)?.kind == 'daily' ? true : undefined);
    const notes = [b.notes, b.place, b.url].filter(Boolean).join('\n'), one = loose.length == 1 && refs.length == 1 && loose[0].startsWith('my:') && D.taskById(loose[0].slice(3));
    if (one) { if (notes) one.notes = [one.notes, notes].filter(Boolean).join('\n'); if (b.todo?.length) one.sub = [...(one.sub || []), ...b.todo.map(t => ({ id: t.id, t: t.t, done: false }))]; return; }
    if (!plain) return;
    const t = D.addTask({ title: name, area: b.area, sec: b.sec, notes, date: d, plan: 0, ...(every && { rep: b.rep }), sub: (b.todo || []).map(t => ({ id: t.id, t: t.t, done: !every && D.itemDone(o, t) })) });
    for (const k of refs) if (!loose.includes(k)) D.putUnder(k, t.id);
    if (!t.sub?.length) delete t.sub;
  }));
  const wo = !b.rep && d != o.d ? refs.filter(k => k.startsWith('wo:')) : []; for (const k of wo) moveWorkout(k, d);
  if (V.sel == o.id) close(); toast(`${name}: ${every ? 'any time, from now on' : `${D.relMid(d)}, any time`}.`, ['Undo', undo]);
}
const openAny = (key, kd) => { const it = So.resolve(key, kd); if (!it) return; if (it.done) return it.own ? taskSheet(it.own.id, redraw) : (location.hash = it.href); planSheet(key, kd); };
const stepDay = n => { const d = V.view == 'month' ? (m => (m == Dt.today().slice(0, 7) ? Dt.today() : m + '-01'))(Dt.addMonths(V.d.slice(0, 7), n)) : Dt.addDays(V.d, n * (V.view == 'week' ? 7 : 1)); V.mini = null; go(V.view, d); };
function select(id) { V.draft = null; V.addTo = false; if (V.sel != id) V.scope = 'one'; V.sel = id; V.tray = false; redraw(); }
function close() { V.sel = null; V.draft = null; V.addTo = false; if (/^#planner\/day\/[^/]+\/./.test(location.hash)) history.replaceState(null, '', hash()); redraw(); }
function undo() { const l = D.undo(); redraw(); toast(l ? `Undone: ${l.toLowerCase()}` : 'Nothing to undo'); }

function clicks(e) {
  const t = e.target, q = s => t.closest(s);
  if (t.classList.contains('insp') || t.classList.contains('tray')) { if (!wide()) { V.tray = false; close(); } return; }   // the dimmed area behind a sheet
  let x;
  if ((x = q('.anyc'))) return q('[data-atick]') ? checkItem(x.dataset.key, x.dataset.kd) : openAny(x.dataset.key, x.dataset.kd);
  if ((x = q('[data-anyadd]'))) return openQuick({ date: x.dataset.anyadd, any: true });
  if ((x = q('[data-anyall]'))) { V.anyAll = V.anyAll == x.dataset.anyall ? null : x.dataset.anyall; return redraw(); }
  if ((x = q('[data-check]'))) { const o = D.byOccId(q('.blk').dataset.id); if (o) checkBlock(o); return; }
  if ((x = q('.blk[data-id]'))) return select(x.dataset.id);
  if ((x = q('[data-step]'))) return stepDay(+x.dataset.step);
  if (q('[data-today]')) { V.mini = null; V.scrolled = null; return go(V.view, Dt.today()); }
  if ((x = q('[data-view]')) && x.tagName == 'BUTTON') return go(x.dataset.view, V.d);
  if ((x = q('[data-mini]'))) { V.mini = Dt.addMonths((V.mini || V.d).slice(0, 7), +x.dataset.mini) + '-01'; return redraw(); }
  if ((x = q('[data-godday]'))) return go('day', x.dataset.godday);
  if ((x = q('.flg[data-key]'))) return planSheet(x.dataset.key, x.dataset.kd);
  if ((x = q('.wkh [data-day]'))) return go('day', x.dataset.day);
  if ((x = q('[data-day]'))) { V.mini = null; return go(V.view == 'month' ? 'day' : V.view, x.dataset.day); }
  if ((x = q('[data-mday]'))) { if (wide()) return go('day', x.dataset.mday); return go('month', x.dataset.mday, true); }
  if ((x = q('.mc[data-id]'))) return wide() ? select(x.dataset.id) : go('month', q('[data-cell]').dataset.cell, true);
  if ((x = q('.mc[data-key]')) && wide()) return openAny(x.dataset.key, x.dataset.kd);
  if ((x = q('[data-cell]'))) { if (wide()) return go('day', x.dataset.cell); return go('month', x.dataset.cell, true); }
  if ((x = q('[data-open]'))) return select(x.dataset.open);
  if (q('[data-undo]')) return undo();
  if ((x = q('[data-menu]'))) return menu(x);
  if ((x = q('[data-add]'))) return openQuick({ date: x.dataset.add == 'list' && V.view != 'day' ? null : V.view == 'day' && V.d != Dt.today() ? V.d : null, onAdd: b => { if (b.d == V.d || V.view == 'week') { select(b.rep ? `${b.id}@${b.d}` : b.id); return true; } } });
  if ((x = q('[data-zoom]'))) { const s = $('.pl-scroll', root), mid = (s.scrollTop + s.clientHeight / 2) / H(); cache.set('plzoom', Math.max(0, Math.min(ZOOM.length - 1, cache.get('plzoom', 1) + +x.dataset.zoom))); redraw(); $('.pl-scroll', root).scrollTop = mid * H() - s.clientHeight / 2; return; }
  // the list
  if (q('[data-tray]')) { if (wide()) cache.set('pltray', !trayShut()); else V.tray = !V.tray; return redraw(); }
  if ((x = q('[data-only]'))) { V.only = V.only == x.dataset.only ? null : x.dataset.only; return redraw(); }
  if ((x = q('[data-fold]'))) { const s = new Set(cache.get('plfold', [])); s.has(x.dataset.fold) ? s.delete(x.dataset.fold) : s.add(x.dataset.fold); cache.set('plfold', [...s]); return redraw(); }
  if (q('[data-fill]')) return fill();
  const ti = q('.ti');
  if (ti) {
    if (q('[data-tick]')) return checkItem(ti.dataset.key, ti.dataset.kd);
    if (q('[data-auto]')) { const it = So.resolve(ti.dataset.key, ti.dataset.kd), b = it && autoPlace(it, focusDay()); if (!b) return planSheet(ti.dataset.key, ti.dataset.kd); toast(`Planned ${D.relShort(b.d)} at ${D.clock(b.at)}.`, ['Change', () => select(b.id)]); V.scroll = null; scrollTo(b); return; }
    if (q('[data-kids]')) { const s = new Set(cache.get('plkids', [])), k = ti.dataset.key; s.has(k) ? s.delete(k) : s.add(k); cache.set('plkids', [...s]); return redraw(); }
    if (q('[data-item]')) return planSheet(ti.dataset.key, ti.dataset.kd);
    return;
  }
  // details
  if (q('[data-close]')) return close();
  if ((x = q('[data-carea]'))) { V.draft.title = $('.compose [name=title]', root).value; V.draft.tag = x.dataset.carea; return redraw(); }
  if ((x = q('[data-use]'))) return use(x.dataset.use);
  const o = selected();
  if (V.draft && (x = q('.compose [data-len]'))) { V.draft.title = $('.compose [name=title]', root).value; V.draft.len = Math.max(5, Math.min(1440 - V.draft.at, V.draft.len + +x.dataset.len)); return redraw(); }
  if (!o) { if (t.closest('.pl-main') && (V.sel || V.draft)) close(); return; }
  if (q('[data-idone]')) return checkBlock(o);
  if ((x = q('[data-scope]'))) { V.scope = x.dataset.scope; return redraw(); }
  if ((x = q('[data-len]'))) return retime(o, { len: Math.max(5, Math.min(1440 - o.at, o.len + +x.dataset.len)) }, V.scope);
  if ((x = q('[data-reft]'))) return checkItem(x.dataset.reft, o.d);
  if ((x = q('[data-edit]'))) return taskSheet(x.dataset.edit, redraw);
  if (q('[data-toany]')) return toAny(o, o.d, V.scope);
  if ((x = q('[data-unref]'))) { V.sel = D.editBlock(o, { refs: o.b.refs.filter(k => k != x.dataset.unref) }, V.scope); return redraw(); }
  if (q('[data-addto]')) { V.addTo = true; redraw(); $('[name=addq]', root)?.focus(); return; }
  if ((x = q('[data-rmstep]'))) { V.sel = D.editBlock(o, { todo: o.b.todo.filter(y => y.id != x.dataset.rmstep) }, V.scope); return redraw(); }
  if ((x = q('[data-area]'))) { V.sel = D.editBlock(o, { area: x.dataset.area || undefined }, V.scope); return redraw(); }
  if ((x = q('[data-pages]'))) { const [, a, b] = x.dataset.pages.split(':'); import('./study.js').then(m => m.logReading(a, b, D.emit)); return; }
  if ((x = q('[data-wadj]') || q('[data-wmiss]'))) { const w = W.byId(x.dataset.wadj || x.dataset.wmiss), adj = 'wadj' in x.dataset; import('./programview.js').then(m => (adj ? m.adjustSheet : m.missSheet)(w)); return; }
  if (q('[data-later]')) { const from = Math.max(o.d == Dt.today() ? nowMins() : 0, o.at + 1), s = openTimes(o.d, o.len, null, o.id).filter(y => y >= from).sort((a, b) => a - b)[0]; if (s == null) toast('No other open time that day.'); else retime(o, { at: s }, V.scope); return; }
  if (q('[data-totoday]')) return moveSel(o, Dt.today());
  if (q('[data-tomorrow]')) return moveSel(o, Dt.addDays(o.d < Dt.today() ? Dt.today() : o.d, 1));
  if (q('[data-dup]')) { const n = JSON.parse(JSON.stringify(o.b)); for (const k of ['id', 'rep', 'skip', 'dn', 'ck', 'of', 'od', 'done', 'fit']) delete n[k]; const b = D.addBlock({ ...n, d: o.d, len: o.len, at: Math.min(1440 - o.len, o.at + o.len) }, 'Block copied'); return select(b.id); }
  if (q('[data-del]')) return del(o);
}
function moveSel(o, d) { const at = openTimes(d, o.len, o.at)[0] ?? o.at; retime(o, { d, at }).then(() => { if (V.view == 'day') go('day', d, false, true); }); toast(`Moved to ${D.relShort(d)}.`); }
function del(o) { const t = blockTitle(o); D.removeBlock(o, V.scope); V.scope = 'one'; close(); toast(`Removed “${t}”.`, ['Undo', undo]); }
function use(key) {
  if (V.draft) { const x = V.draft, it = So.resolve(key, x.d), b = D.addBlock({ d: x.d, at: x.at, len: x.touched ? x.len : Math.min(So.lenFor(it), 1440 - x.at), refs: [key], was: it.title }, 'Planned'); V.draft = null; if (key.startsWith('wo:') && it.when != x.d) moveWorkout(key, x.d); return select(b.id); }
  const o = selected(); if (!o) return;
  V.addTo = false; V.sel = D.editBlock(o, { refs: [...(o.b.refs || []), key], ...(!o.b.title && !o.b.refs?.length && o.b.was ? { title: o.b.was } : {}) }, V.scope, 'Added to a block'); redraw();
}
const scrollTo = b => requestAnimationFrame(() => { const x = $(`.blk[data-id="${CSS.escape(b.id)}"]`, root), s = $('.pl-scroll', root); if (x && s) s.scrollTo({ top: Math.max(0, x.offsetTop - 120), behavior: 'smooth' }); });

// Give everything waiting for the day a time, in the open gaps, at the hour each usually happens
function fill() {
  const d = focusDay(), its = So.toPlan(d).filter(g => ['late', 'day', 'aim'].includes(g.id)).flatMap(g => g.items).filter(i => !V.only || i.sec == V.only).sort((a, b) => usual(a) - usual(b));
  const need = it => it.left ? Math.min(it.left, So.lenFor(it)) : So.lenFor(it), made = [], small = { quiet: [], quick: [] }; let n = 0, steps = 0;
  const put = (l, len) => { const b = autoPlace(l.length > 1 ? { ...l[0], len } : { ...l[0], est: len }, d, l); if (b) { n += l.length; steps++; made.push(b); return true; } };
  // things of a quarter hour or less go together: worship and journaling in one block, errands and calls in another
  const rest = []; for (const it of its) { const len = need(it); if (len <= 15 && it.kind != 'going') small[['worship', 'journal'].includes(it.sec) ? 'quiet' : 'quick'].push(it); else rest.push([[it], len]); }
  for (const l of Object.values(small)) for (let i = 0; i < l.length;) { let j = i, t = 0; while (j < l.length && t + need(l[j]) <= 60) t += need(l[j++]); const g = l.slice(i, j); rest.push([g, Math.ceil(t / 5) * 5]); i = j; }
  for (const [l, len] of rest.sort((a, b) => usual(a[0][0]) - usual(b[0][0]))) if (!put(l, len) && l.length > 1) for (const it of l) put([it], need(it));
  redraw(); if (made[0]) scrollTo(made.sort((a, b) => a.at - b.at)[0]);
  toast(n ? `Planned ${n} thing${n == 1 ? '' : 's'}${n < its.length ? `. ${its.length - n} didn’t fit` : ''}.` : 'There’s no open time left that day.', n ? ['Undo', () => { for (let i = 0; i < steps; i++) D.undo(); redraw(); }] : undefined);
}

function changes(e) {
  const t = e.target, f = t.closest('form'), id = V.sel, dr = V.draft; if (t.dataset.part && !f && !swapping) return checkPart(t.dataset.part, t.value, t.closest('[data-kd]')?.dataset.kd || focusDay());
  if (!f || swapping) return; t._owed = false;
  if (isWhen(t)) settle(t, () => { if (dr ? V.draft == dr : id) apply(t, f, id); }); else apply(t, f, id);
}
function apply(t, f, sel) {
  if (V.draft && !sel) {
    const x = V.draft; x.title = f.title.value;
    if (t.name == 'd' && Dt.isDate(t.value)) { x.d = t.value; if (V.view == 'day') { V.d = x.d; history.replaceState(null, '', hash()); } }
    if (t.name == 'at' && D.fromHM(t.value) != null) x.at = Math.min(D.fromHM(t.value), 1435);
    if (t.name == 'end' && D.fromHM(t.value) != null) { const z = D.fromHM(t.value) || 1440; if (z > x.at) { x.len = z - x.at; x.touched = true; } }
    if (t.name == 'len') { const m = D.parseDur(t.value); if (m >= 5) { x.len = Math.min(m, 1440 - x.at); x.touched = true; } }
    if (t.name != 'title') redraw(); return;
  }
  const o = D.byOccId(sel); if (!o || !f.classList.contains('det')) return;
  const set = p => { V.sel = D.editBlock(o, p, V.scope); redraw(); };
  if (t.name == 'title') return set({ title: t.value.trim() || undefined });
  if (t.name == 'notes' || t.name == 'place') return set({ [t.name]: t.value.trim() || undefined });
  if (t.name == 'url') { const u = t.value.trim(); return set({ url: u ? (/^https?:/i.test(u) ? u : 'https://' + u.replace(/^[a-z]+:\/*/i, '')) : undefined }); }
  if (t.name == 'd' && Dt.isDate(t.value)) { const d = t.value; const on = V.sel == sel; retime(o, { d }, V.scope).then(() => { if (on && V.view == 'day') go('day', d, false, true); }); return; }
  if (t.name == 'at' && D.fromHM(t.value) != null) return retime(o, { at: D.fromHM(t.value) }, V.scope);
  if (t.name == 'end' && D.fromHM(t.value) != null) { const z = D.fromHM(t.value) || 1440; if (z <= o.at) { toast('The end is before the start.'); return redraw(); } return retime(o, { len: z - o.at }, V.scope); }
  if (t.name == 'len') { const m = D.parseDur(t.value); if (!m || m < 5) return redraw(); if (o.b.refs?.length == 1) So.rememberLen(o.b.refs[0], m); return retime(o, { len: Math.min(m, 1440 - o.at) }, V.scope); }
  if (t.dataset.step1) return D.tickItem(o, t.dataset.step1);
  if (t.dataset.part) return checkPart(t.dataset.part, t.value, o.d);
  if (['rf', 'rn', 'rd', 'ru'].includes(t.name)) {
    const r = readRep(f, o.d, o.b.rep); if (!r && !o.b.rep) return;
    follow(D.setRepeat(o, r, V.scope == 'all' ? 'all' : 'next')); redraw();
    toast(r ? `${D.repText(r, o.d)}.` : 'Stopped repeating. The days before stay.', ['Undo', undo]);
  }
}
function submits(e) {
  e.preventDefault(); const f = e.target; settleNow();
  if (V.draft) {
    const x = V.draft, T = tags(), v = f.title.value.trim(); if (!v) { f.title.focus(); return; }
    const p = parse(v, { tags: T }); if (!p.tag && x.tag) p.tag = T.find(y => y.area == x.tag) || null;
    Object.assign(p, { date: x.d, at: x.at, len: p.len || x.len }); const r = create(p); V.draft = null; return select(r.block.rep ? `${r.block.id}@${r.block.d}` : r.block.id);
  }
  const o = selected(); if (!o) return;
  if (f.step?.value.trim()) { const s = f.step.value.trim(); f.step.value = ''; V.sel = D.editBlock(o, { todo: [...(o.b.todo || []), { id: D.uid(), t: s }] }, o.b.rep ? 'all' : 'one', 'Step added'); redraw(); $('[name=step]', root)?.focus(); }
  else document.activeElement?.blur();
}

// ---------- menu ----------
function menu(btn) {
  $('.menu')?.remove();
  const d = V.d, m = document.createElement('div'), n = V.view == 'day' ? D.on(d).length : 0; m.className = 'menu'; m.setAttribute('role', 'menu');
  const I = [n && ['Copy this day to…', copyDay], n && ['Clear this day', clearDay], V.view == 'week' && ['Copy this week to next week', copyWeek], ['My usual week', usualWeek], ['Hours I plan in', hours], ['My areas and colors', () => areasSheet(redraw)], ['All to-dos', () => { location.hash = '#planner/list'; }], ['Overview', () => { location.hash = '#planner/overview'; }], wide() && ['Keyboard shortcuts', keysSheet]].filter(Boolean);
  m.innerHTML = I.map((x, i) => `<button role="menuitem" data-i="${i}">${x[0]}</button>`).join('');
  const r = btn.getBoundingClientRect(); m.style.top = r.bottom + 6 + 'px'; m.style.right = Math.max(8, innerWidth - r.right) + 'px';
  document.body.append(m); m.querySelector('button').focus();
  const off = e => { if (e.type == 'keydown' ? e.key == 'Escape' : !m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', off, true); } };
  document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', off, true);
  m.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; m.remove(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', off, true); I[+b.dataset.i][1](); });
  function copyDay() {
    const f = sheet(`Copy ${Dt.fmt(d, { weekday: 'long' })}’s blocks`, `<p class="mut">All ${n} block${n == 1 ? '' : 's'}, as fresh ones. What’s already on the other days stays, and what repeats there anyway isn’t doubled.</p><div class="fl">On these days<div class="wdays show">${Dt.DOW.map((x, i) => `<label><input type="checkbox" name="wd" value="${i}"${i == D.dow(d) ? ' checked' : ''}><span>${x[0]}</span><b class="vh">${x}</b></label>`).join('')}</div></div><div class="two"><label class="fl">From<input class="t" type="date" name="a" value="${Dt.addDays(d, 1)}" required></label><label class="fl">Through<input class="t" type="date" name="z" value="${Dt.addDays(d, 7)}" required></label></div>`, () => {
      const w = [...f.querySelectorAll('[name=wd]:checked')].map(x => +x.value), out = []; for (let x = f.a.value; x <= f.z.value && out.length < 120; x = Dt.addDays(x, 1)) if (w.includes(D.dow(x)) && x != d) out.push(x);
      if (!out.length) { toast('Pick at least one weekday in those dates.'); return false; }
      const k = D.copyDay(d, out); toast(k ? `Copied to ${out.length} day${out.length == 1 ? '' : 's'}.` : 'Nothing to copy: all of it repeats and is already there.', k ? ['Undo', undo] : undefined);
    }, 'Copy');
  }
  function clearDay() { D.change('Day cleared', p => { for (const o of D.on(d)) { if (o.b.rep) (o.b.skip ||= {})[d] = 1; else p.blocks = p.blocks.filter(x => x.id != o.b.id); } }); close(); toast('Cleared. Repeating blocks are only skipped for this day.', ['Undo', undo]); }
  function copyWeek() {
    const mon = Dt.mondayOf(d); let k = 0;
    D.change('Week copied', p => { for (let i = 0; i < 7; i++) for (const o of D.on(Dt.addDays(mon, i))) if (!o.b.rep) { const x = JSON.parse(JSON.stringify(o.b)); for (const y of ['of', 'od', 'done']) delete x[y]; (x.todo || []).forEach(t => { delete t.done; }); x.id = D.uid(); x.d = Dt.addDays(o.d, 7); if ((x.refs || []).some(r => /^(wo|bl|my|bt|st|tt|ev):/.test(r))) continue; p.blocks.push(x); k++; } });
    toast(k ? `Copied ${k} block${k == 1 ? '' : 's'}. Repeating ones were already there, and finished tasks stay behind.` : 'Nothing to copy: repeating blocks are already on next week.', k ? ['Undo', undo] : undefined);
  }
  function hours() { const pf = prefs(), f = sheet('Hours I plan in', `<p class="mut">“Fit into today” and the suggested times stay inside these. You can still put a block anywhere.</p><div class="two"><label class="fl">From<input class="t" type="time" name="a" value="${D.hm(pf.from)}"></label><label class="fl">To<input class="t" type="time" name="z" value="${D.hm(pf.to)}"></label></div>`, () => { const a = D.fromHM(f.a.value), z = D.fromHM(f.z.value) || 1440; if (a == null || z <= a) { toast('The end should be after the start.'); return false; } D.P().prefs = { ...(D.P().prefs || {}), from: a, to: z }; state.save(); redraw(); }); }
}
export function keysSheet() {
  sheet('Keyboard shortcuts', `<dl class="keys">${[['N or Q', 'Add anything, from any page'], ['T', 'Go to today'], ['D  W  M  L', 'Day, week, month, to-do list'], ['← →', 'Previous, next'], ['↑ ↓', 'Move the selected block 15 minutes'], ['Shift ↑ ↓', 'Make it shorter or longer'], ['Space', 'Check it off'], ['Delete', 'Remove it'], ['⌘ Z', 'Undo'], ['Option + drag', 'Copy a block'], ['Shift + drag', 'Move by 5 minutes'], ['Esc', 'Close details']].map(([k, v]) => `<div><dt>${k.split('  ').map(x => `<kbd>${x}</kbd>`).join('')}</dt><dd>${v}</dd></div>`).join('')}</dl>`, () => {}, 'Got it');
}

document.addEventListener('keydown', e => {
  if (e.defaultPrevented || document.querySelector('.sheetbg,.qabg,.menu') || document.getElementById('login')?.style.display == 'flex') return;
  const t = e.target, typing = t.matches?.('input,textarea,select,[contenteditable]'), k = e.key.toLowerCase(), here = root?.isConnected;
  if (typing) { if (e.key == 'Escape') { t.blur(); if (here && t.closest('.insp')) close(); } return; }
  if ((e.metaKey || e.ctrlKey) && k == 'z' && here && !e.shiftKey) { e.preventDefault(); return undo(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k == 'n' || k == 'q') { e.preventDefault(); return openQuick({ date: here && V.view == 'day' && V.d != Dt.today() ? V.d : null, onAdd: here ? b => { if (b.d == V.d || V.view == 'week') { select(b.rep ? `${b.id}@${b.d}` : b.id); return true; } } : undefined }); }
  if (!here) return;
  const o = selected();
  if (k == 't') { V.scrolled = null; return go(V.view, Dt.today()); }
  if (k == 'l') { location.hash = '#planner/list'; return; }
  if ({ d: 1, w: 1, m: 1 }[k]) return go({ d: 'day', w: 'week', m: 'month' }[k], V.d);
  if (e.key == 'ArrowLeft' || e.key == 'ArrowRight') { e.preventDefault(); return stepDay(e.key == 'ArrowLeft' ? -1 : 1); }
  if (e.key == 'Escape') return close();
  if (!o) { if ((e.key == 'Enter' || e.key == ' ') && t.classList?.contains('blk')) { e.preventDefault(); select(t.dataset.id); } return; }
  if (e.key == 'ArrowUp' || e.key == 'ArrowDown') { e.preventDefault(); const n = e.key == 'ArrowUp' ? -15 : 15; return e.shiftKey ? retime(o, { len: Math.max(5, Math.min(1440 - o.at, o.len + n)) }, V.scope) : retime(o, { at: D.clampAt(o.at + n, o.len) }, V.scope); }
  if (e.key == 'Backspace' || e.key == 'Delete') { e.preventDefault(); return del(o); }
  if (e.key == ' ') { e.preventDefault(); return checkBlock(o); }
  if (e.key == 'Enter') { e.preventDefault(); $('.insp [name=title]', root)?.focus(); }
});
