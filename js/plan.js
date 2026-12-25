import { blocksFollow } from './plansheet.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as X from './exercises.js';
import * as Dt from './dates.js';
import { picker } from './picker.js';
import * as P from './progress.js';
import { importOldPlan, hasOldPlan } from './import-old.js';
import { $, $$, esc, catDot, catColor, toast, settle } from './util.js';

const base = '#workout/plan';
// '8' -> [8, null];  '5-8' or '5 to 8' -> [5, 8]
export function parseRange(v) {
  const n = String(v).replace(/,/g, '.').match(/\d+(\.\d+)?/g)?.map(Number) || [];
  return [n[0] ?? null, n[1] != null && n[1] != n[0] ? n[1] : null];
}
export const isCardio = ex => !!ex && (ex.category == 'Run' || ex.category == 'Bike');

export default function plan(el, [mode, arg, extra]) {
  if (mode == 'w') return edit(el, W.byId(arg), arg);
  if (mode == 'new') return edit(el, null, null, Dt.isDate(arg) ? arg : Dt.today(), extra);
  if (mode == 'day') return day(el, Dt.isDate(arg) ? arg : Dt.today());
  // the week view was retired: old links open the month that week starts in
  if (mode == 'week') return month(el, (Dt.isDate(arg) ? arg : Dt.today()).slice(0, 7));
  return month(el, /^\d{4}-\d{2}$/.test(arg || '') ? arg : Dt.today().slice(0, 7));
}

function live(el, draw) {
  const offs = [W.onChange(() => (el.isConnected ? draw() : offs.forEach(f => f()))), X.onChange(() => (el.isConnected ? draw() : offs.forEach(f => f())))];
}

const wcard = w => {
  const c = W.category(w);
  return `<div class="wcwrap"><a class="wcard" href="${base}/w/${w.id}" style="--c:${catColor(c)}"><div class="wct"><b>${w.completed ? '<span class="ok">✓</span> ' : ''}${esc(W.title(w))}</b>${W.whoTag(w)}${evChip(w)}${w.is_circuit ? `<span class="badge" style="--c:var(--circuit)">Circuit${w.rounds ? ` · ${w.rounds} rounds` : ''}</span>` : ''}</div>${w.items.length ? `<div class="wci">${w.items.map(i => `<div>${catDot(X.byId(i.ex)?.category)}${W.itemLine(i, w)}</div>`).join('')}</div>` : '<div class="wci mut">No exercises yet</div>'}</a>
<div class="wcact"><button class="sm" data-clip="copy" data-ids="${w.id}">Copy</button><button class="sm" data-clip="move" data-ids="${w.id}">Move</button></div></div>`;
};
const evChip = w => { const e = w.event_id && E.byId(w.event_id); return e ? `<span class="evtag">⚑ ${esc(e.name)}</span>` : ''; };
const evBanner = d => E.onDate(d).map(e => `<a class="evban" href="#workout/events/e/${e.id}">⚑ <b>${esc(e.name)}</b>${e.distance ? ` <span class="mut">${esc(e.distance)}</span>` : ''}</a>`).join('');
const loadWarn = () => W.loadError() ? `<div class="warn">Couldn't load workouts from the database: ${esc(W.loadError())}</div>` : '';
const short = d => Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
const names = ws => ws.length == 1 ? `“${W.title(ws[0])}”` : `${ws.length} workouts`;

// ---------- clipboard ----------
// Workouts copied or cut, waiting to be pasted onto a day in the month. Kept while the app is open.
let clip = null;            // { mode: 'copy' | 'move', ids: [...] }
let undo = null;            // { text, run, at }
const clipWs = () => (clip ? clip.ids.map(W.byId).filter(Boolean) : []);
function setClip(mode, ids) { clip = ids.length ? { mode, ids } : null; }

async function paste(d) {
  const ws = clipWs(); if (!ws.length) { clip = null; return; }
  if (clip.mode == 'move') {
    const from = ws.map(w => [w, w.date]);
    if (ws.every(w => w.date == d)) { clip = null; return; }
    await W.moveTo(ws, d); clip = null; const follow = l => blocksFollow(l.map(w => W.byId(w.id)).filter(Boolean)); follow(ws);
    remember(`Moved ${names(ws)} to ${short(d)}`, async () => { await Promise.all(from.map(([w, at]) => W.moveTo([W.byId(w.id)].filter(Boolean), at))); follow(from.map(x => x[0])); });
  } else {
    const made = await W.copyTo(ws, d);
    remember(`Copied ${names(ws)} to ${short(d)}`, () => Promise.all(made.map(w => W.remove(w.id))));
  }
}
async function del(ids) {
  const ws = ids.map(W.byId).filter(Boolean); if (!ws.length) return;
  const before = ws.map(w => structuredClone(w));
  await Promise.all(ws.map(w => W.remove(w.id)));
  remember(`Deleted ${names(before)}`, () => Promise.all(before.map(w => W.save(w))));
}
function remember(text, run) { undo = { text, run, at: Date.now() }; toast(text); }

// one exercise: what was logged if anything, otherwise the plan
const previewLine = (i, w) => {
  const ex = X.byId(i.ex), cardio = isCardio(ex), did = (i.actual?.[cardio ? 'segs' : 'sets'] || []).filter(a => a.done);
  const t = did.length ? (cardio ? W.segsText(did) : W.setsText(did, false)) : W.itemText(i, w);
  return `${did.length ? '<span class="ok">✓</span>' : ''}${esc(ex?.name || 'Removed exercise')}${t ? ` <span class="mut">${esc(t)}</span>` : ''}`;
};
// What a workout holds, shown when you hover it in the month.
function preview(w) {
  const td = Dt.today(), st = w.completed ? '<span class="ok">✓ Done</span>' : w.date < td ? '<span class="mut">Not logged</span>' : '<span class="mut">Planned</span>';
  return `<div class="wph" style="--c:${catColor(W.category(w))}"><b>${esc(W.title(w))}</b>${W.whoTag(w)}</div>
<div class="wpm">${short(w.date)} · ${st}${w.duration_sec ? ` · ⏱ ${Math.round(w.duration_sec / 60)} min` : ''}${w.is_circuit ? ` · Circuit${w.rounds ? ` × ${w.rounds}` : ''}` : ''}</div>
${evChip(w)}
${w.items.length ? `<div class="wpi">${w.items.map(i => `<div class="${i.status == 'skipped' ? 'skip' : ''}">${catDot(X.byId(i.ex)?.category)}${previewLine(i, w)}</div>`).join('')}</div>` : '<div class="mut">No exercises yet</div>'}
${w.notes ? `<div class="wpn">${esc(w.notes)}</div>` : ''}${w.log_notes ? `<div class="wpn">“${esc(w.log_notes)}”</div>` : ''}`;
}

// ---------- month ----------
function month(el, m) {
  let sel = new Set();      // workouts picked in this month
  let hoverDay = null;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const draw = () => {
    const first = m + '-01', start = Dt.mondayOf(first), td = Dt.today();
    const last = Dt.addDays(Dt.addMonths(m, 1) + '-01', -1);
    const days = []; for (let d = start; d <= last || days.length % 7; d = Dt.addDays(d, 1)) days.push(d);
    sel = new Set([...sel].filter(id => W.byId(id)));
    el.innerHTML = `${loadWarn()}
${hasOldPlan() ? `<div class="notice"><span>Bring this week's sessions from the old view into the planner?</span><button class="p" data-import>Import</button></div>` : ''}
<div class="calhead"><a class="btn icon" href="${base}/month/${Dt.addMonths(m, -1)}" aria-label="Previous month">‹</a><h1>${Dt.monthName(m)}</h1><a class="btn icon" href="${base}/month/${Dt.addMonths(m, 1)}" aria-label="Next month">›</a>${m != td.slice(0, 7) ? `<a class="btn sm" href="${base}/month/${td.slice(0, 7)}">Today</a>` : ''}</div>
<div class="cal wcal${clip ? ' pasting' : ''}">${Dt.DOW.map(d => `<div class="dow">${d}</div>`).join('')}${days.map(d => {
      const ws = W.onDate(d);
      return `<a class="day${d.slice(0, 7) != m ? ' out' : ''}${d == td ? ' today' : ''}" href="${base}/day/${d}" data-d="${d}"><span class="dn">${+d.slice(8)}</span>${E.onDate(d).map(e => `<span class="pill evp">⚑ ${esc(e.name)}</span>`).join('')}${ws.map(w => `<span class="pill${w.completed ? ' done' : ''}${sel.has(w.id) ? ' sel' : ''}${clip?.mode == 'move' && clip.ids.includes(w.id) ? ' cut' : ''}" data-wid="${w.id}" style="--c:${catColor(W.category(w))}">${W.who() == 'both' && W.personOf(w) == 'her' ? '<i class="pw">H</i>' : ''}${esc(W.title(w))}</span>`).join('')}</a>`;
    }).join('')}</div>
<p class="mut small calhint">${matchMedia('(hover: hover)').matches
      ? `Click a day to add or delete workouts. Hover a workout to see it, drag it to move it, hold ${mac ? '⌥ Option' : 'Alt'} as you drop to copy it. Click a workout to select it, then ${mac ? '⌘C' : 'Ctrl+C'} and ${mac ? '⌘V' : 'Ctrl+V'} over another day, or Delete.`
      : 'Tap a day to add or delete workouts. Press and hold a day to copy or move its workouts, or drag them to another day.'}</p>
<div class="clipbar" hidden></div>`;
    drawBar();
  };

  // the bar along the bottom: what's selected, what's waiting to be pasted, undo
  const drawBar = () => {
    const bar = $('.clipbar', el); if (!bar) return;
    const ws = [...sel].map(W.byId).filter(Boolean), cw = clipWs();
    $('.cal', el)?.classList.toggle('pasting', !!cw.length);
    let html = '';
    if (cw.length) html = `<span><b>${clip.mode == 'move' ? 'Moving' : 'Copying'} ${esc(names(cw))}.</b> ${matchMedia('(hover: hover)').matches ? 'Click' : 'Tap'} a day to ${clip.mode == 'move' ? 'move it there' : 'paste'}.</span><button class="sm" data-bar="stop">Done</button>`;
    else if (ws.length) html = `<span><b>${esc(names(ws))}</b> selected</span>${ws.length == 1 ? `<a class="btn sm" href="${base}/w/${ws[0].id}">Open</a>` : ''}<button class="sm" data-bar="copy">Copy</button><button class="sm" data-bar="move">Move</button><button class="sm" data-bar="del">Delete</button><button class="sm" data-bar="clear" aria-label="Clear selection">✕</button>`;
    else if (undo && Date.now() - undo.at < 10000) html = `<span>${esc(undo.text)}</span><button class="sm" data-bar="undo">Undo</button>`;
    bar.innerHTML = html; bar.hidden = !html;
  };

  const act = async f => { try { await f(); } catch (err) { toast(err.message); } draw(); };
  const dayAt = (x, y) => document.elementFromPoint(x, y)?.closest('.wcal [data-d]');

  el.addEventListener('click', async e => {
    if (e.target.closest('[data-import]')) {
      try { const n = await importOldPlan(); toast(`Imported ${n} workout${n == 1 ? '' : 's'}`); } catch (err) { toast(err.message); }
      return;
    }
    const b = e.target.closest('[data-bar]');
    if (b) {
      const k = b.dataset.bar;
      if (k == 'copy' || k == 'move') { setClip(k, [...sel]); sel.clear(); }
      else if (k == 'clear') sel.clear();
      else if (k == 'del') { const ids = [...sel]; sel.clear(); await act(() => del(ids)); }
      else if (k == 'stop') clip = null;
      else if (k == 'undo' && undo) { const u = undo; undo = null; await act(u.run); toast('Undone'); }
      return draw();
    }
    if (suppressClick) { e.preventDefault(); suppressClick = false; return; }
    const dayEl = e.target.closest('.wcal [data-d]'); if (!dayEl) return;
    if (clip) { e.preventDefault(); return act(() => paste(dayEl.dataset.d)); }
    const pill = e.target.closest('[data-wid]');
    if (!pill || !matchMedia('(hover: hover)').matches) { e.preventDefault(); hidePop(); return openDay(dayEl); }
    if (pill) {
      e.preventDefault();
      const id = pill.dataset.wid;
      if (e.shiftKey || e.metaKey || e.ctrlKey) sel.has(id) ? sel.delete(id) : sel.add(id);
      else sel = sel.size == 1 && sel.has(id) ? new Set() : new Set([id]);
      hidePop(); draw();
    }
  });
  el.addEventListener('dblclick', e => { const p = e.target.closest('[data-wid]'); if (p) location.hash = `${base}/w/${p.dataset.wid}`; });

  // ---- clicking a day: a small card with its workouts, Add workout, and Delete ----
  let dcard = null;
  const closeDay = () => { dcard?.remove(); dcard = null; $$('.wcal .picked', el).forEach(x => x.classList.remove('picked')); };
  const openDay = dayEl => {
    const d = dayEl.dataset.d; closeDay();
    const fill = () => {
      const ws = W.onDate(d);
      dcard.innerHTML = `<div class="dch"><b>${Dt.fmt(d, { weekday: 'long', month: 'short', day: 'numeric' })}</b><button class="sm" data-dc="close" aria-label="Close">✕</button></div>
${E.onDate(d).map(e => `<a class="dcev" href="#workout/events/e/${e.id}">⚑ ${esc(e.name)}</a>`).join('')}
${ws.map(w => `<div class="dcw" style="--c:${catColor(W.category(w))}"><a href="${base}/w/${w.id}"><b>${w.completed ? '<span class="ok">✓</span> ' : ''}${esc(W.title(w))}</b>${W.whoTag(w)}<small>${w.items.length} exercise${w.items.length == 1 ? '' : 's'}</small></a><button class="sm" data-dcdel="${w.id}" aria-label="Delete ${esc(W.title(w))}">Delete</button></div>`).join('')}
<a class="btn p wide" href="${base}/new/${d}">+ Add workout</a>${ws.length ? `<a class="btn wide dclog" href="#workout/today/${d}">Log this day</a>` : ''}`;
    };
    dcard = document.createElement('div'); dcard.className = 'daycard'; fill();
    dcard.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.dc == 'close') return closeDay();
      if (b.dataset.dcdel) { await act(() => del([b.dataset.dcdel])); if (dcard) fill(); }
    });
    document.body.append(dcard); dayEl.classList.add('picked');
    if (matchMedia('(min-width: 600px)').matches) {
      const r = dayEl.getBoundingClientRect(), cw = dcard.offsetWidth, ch = dcard.offsetHeight;
      let left = r.left, top = r.bottom + 4;
      if (left + cw > innerWidth - 8) left = innerWidth - cw - 8;
      if (top + ch > innerHeight - 8) top = Math.max(8, r.top - ch - 4);
      Object.assign(dcard.style, { left: left + 'px', top: top + 'px' });
    } else dcard.classList.add('bottom');
  };
  const outside = e => { if (!el.isConnected) { closeDay(); return removeEventListener('pointerdown', outside, true); } if (dcard && !dcard.contains(e.target) && !e.target.closest('.wcal [data-d]')) closeDay(); };
  addEventListener('pointerdown', outside, true);
  addEventListener('hashchange', closeDay, { once: true });

  // ---- hover preview (mouse only) ----
  let pop = null, popT = null;
  const hidePop = () => { clearTimeout(popT); pop?.remove(); pop = null; };
  el.addEventListener('pointerover', e => {
    if (e.pointerType != 'mouse' || drag) return;
    const d = e.target.closest('.wcal [data-d]'); hoverDay = d?.dataset.d || null;
    const p = e.target.closest('[data-wid]');
    if (!p) { if (!e.target.closest('.wpop')) hidePop(); return; }
    if (pop?.dataset.for == p.dataset.wid) return;
    hidePop();
    popT = setTimeout(() => {
      const w = W.byId(p.dataset.wid); if (!w || drag || !p.isConnected) return;
      pop = document.createElement('div'); pop.className = 'wpop'; pop.dataset.for = w.id; pop.innerHTML = preview(w);
      document.body.append(pop);
      const r = p.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
      let left = r.left, top = r.bottom + 6;
      if (left + pw > innerWidth - 8) left = innerWidth - pw - 8;
      if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph - 6);
      Object.assign(pop.style, { left: left + 'px', top: top + 'px' });
    }, 220);
  });
  el.addEventListener('pointerleave', hidePop);

  // ---- drag to move (mouse: drag a workout; touch: press and hold a day) ----
  let drag = null, suppressClick = false;
  const clearDrop = () => $$('.wcal .drop', el).forEach(x => x.classList.remove('drop'));
  const startDrag = (ids, x, y, from) => {
    hidePop();
    const ws = ids.map(W.byId).filter(Boolean); if (!ws.length) return;
    const ghost = document.createElement('div'); ghost.className = 'wghost';
    ghost.innerHTML = ws.map(w => `<span class="pill" style="--c:${catColor(W.category(w))}">${esc(W.title(w))}</span>`).join('');
    document.body.append(ghost);
    ids.forEach(id => $(`[data-wid="${id}"]`, el)?.classList.add('lifting'));
    drag = { ids, from, ghost, target: null };
    moveDrag(x, y, false);
  };
  const moveDrag = (x, y, copy) => {
    drag.ghost.style.transform = `translate(${x + 12}px,${y + 10}px)`;
    drag.ghost.classList.toggle('copy', !!copy);
    clearDrop();
    const d = dayAt(x, y); drag.target = d && d.dataset.d != drag.from ? d.dataset.d : null;
    if (drag.target) d.classList.add('drop');
  };
  const endDrag = async copy => {
    const g = drag; drag = null; if (!g) return;
    g.ghost.remove(); clearDrop(); $$('.lifting', el).forEach(x => x.classList.remove('lifting'));
    if (!g.target) return;
    suppressClick = true; setTimeout(() => (suppressClick = false), 0);
    sel.clear();
    const keep = clip;
    clip = { mode: copy ? 'copy' : 'move', ids: g.ids };
    try { await paste(g.target); } catch (err) { toast(err.message); }
    clip = keep; draw();
  };

  // mouse
  let down = null;
  el.addEventListener('pointerdown', e => {
    if (e.pointerType != 'mouse' || e.button != 0) return;
    const p = e.target.closest('.wcal [data-wid]'); if (!p) return;
    e.preventDefault(); // no text selection while dragging
    down = { id: p.dataset.wid, x: e.clientX, y: e.clientY, from: p.closest('[data-d]').dataset.d };
  });
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  function onMove(e) {
    if (!el.isConnected) return detach();
    if (drag && e.pointerType == 'mouse') return moveDrag(e.clientX, e.clientY, e.altKey);
    if (!down || e.pointerType != 'mouse') return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) return;
    const ids = sel.has(down.id) ? [...sel] : [down.id];
    startDrag(ids, e.clientX, e.clientY, down.from); down = null;
  }
  function onUp(e) {
    if (!el.isConnected) return detach();
    down = null;
    if (drag && e.pointerType == 'mouse') endDrag(e.altKey);
  }

  // touch: press and hold a day with workouts to pick them up
  let hold = null;
  el.addEventListener('touchstart', e => {
    const dEl = e.target.closest('.wcal [data-d]'); if (!dEl || e.touches.length > 1 || clip) return;
    const ids = W.onDate(dEl.dataset.d).map(w => w.id); if (!ids.length) return;
    const t = e.touches[0];
    hold = { x: t.clientX, y: t.clientY, d: dEl.dataset.d, ids, armed: false, moved: false,
      timer: setTimeout(() => { hold.armed = true; navigator.vibrate?.(10); dEl.classList.add('held'); }, 420) };
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!hold) return;
    const t = e.touches[0];
    if (!hold.armed) { if (Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > 8) { clearTimeout(hold.timer); hold = null; } return; }
    e.preventDefault(); // holding: drag instead of scrolling
    if (!drag) startDrag(hold.ids, t.clientX, t.clientY, hold.d);
    hold.moved = true; moveDrag(t.clientX, t.clientY, false);
  }, { passive: false });
  const touchEnd = e => {
    if (!hold) return;
    const h = hold; hold = null; clearTimeout(h.timer);
    $$('.held', el).forEach(x => x.classList.remove('held'));
    if (!h.armed) return;
    e.preventDefault(); suppressClick = true; setTimeout(() => (suppressClick = false), 400);
    if (drag) return endDrag(false);
    sel = new Set(h.ids); draw(); // held without moving: select that day's workouts
  };
  el.addEventListener('touchend', touchEnd);
  el.addEventListener('touchcancel', touchEnd);
  el.addEventListener('contextmenu', e => { if (e.target.closest('.wcal') && matchMedia('(hover: none)').matches) e.preventDefault(); });

  // keyboard: copy, cut, paste onto the day under the mouse, undo, escape
  addEventListener('keydown', onKey);
  function onKey(e) {
    if (!el.isConnected) return detach();
    if (e.target.closest('input,textarea,select')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (e.key == 'Escape') { if (drag) { drag.target = null; endDrag(); } sel.clear(); clip = null; hidePop(); closeDay(); draw(); }
    else if (mod && (k == 'c' || k == 'x') && sel.size) { e.preventDefault(); setClip(k == 'c' ? 'copy' : 'move', [...sel]); sel.clear(); draw(); toast(`${k == 'c' ? 'Copied' : 'Cut'} ${names(clipWs())}. ${mac ? '⌘' : 'Ctrl'}V on a day to paste.`); }
    else if ((e.key == 'Delete' || e.key == 'Backspace') && sel.size) { e.preventDefault(); const ids = [...sel]; sel.clear(); act(() => del(ids)); }
    else if (mod && k == 'v' && clip && hoverDay) { e.preventDefault(); act(() => paste(hoverDay)); }
    else if (mod && k == 'z' && undo && !e.shiftKey) { e.preventDefault(); const u = undo; undo = null; act(u.run).then(() => toast('Undone')); }
  }
  function detach() { removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('keydown', onKey); hidePop(); closeDay(); drag?.ghost.remove(); drag = null; }

  live(el, () => { if (!drag) draw(); });
  draw();
}

// ---------- day ----------
function day(el, d) {
  const draw = () => {
    const ws = W.onDate(d), mon = Dt.mondayOf(d);
    el.innerHTML = `<div class="hrow"><a class="back" href="${base}/month/${d.slice(0, 7)}">‹ ${Dt.fmt(d, { month: 'long' })}</a></div>
<div class="calhead"><a class="btn icon" href="${base}/day/${Dt.addDays(d, -1)}" aria-label="Previous day">‹</a><h1 style="margin:0">${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })}</small></h1><a class="btn icon" href="${base}/day/${Dt.addDays(d, 1)}" aria-label="Next day">›</a></div>
<div class="strip">${Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i)).map(x => `<a href="${base}/day/${x}" class="${x == d ? 'on' : ''}${x == Dt.today() ? ' today' : ''}"><small>${Dt.fmt(x, { weekday: 'narrow' })}</small>${+x.slice(8)}<i>${W.onDate(x).map(w => `<b style="--c:${catColor(W.category(w))}"></b>`).join('')}</i></a>`).join('')}</div>
${loadWarn()}${clip && clipWs().length ? `<div class="notice"><span>${clip.mode == 'move' ? 'Moving' : 'Copying'} ${esc(names(clipWs()))}.</span><span><button class="p sm" data-pastehere>${clip.mode == 'move' ? 'Move here' : 'Paste here'}</button> <button class="sm" data-stopclip>Done</button></span></div>` : ''}
${evBanner(d)}${ws.map(wcard).join('') || '<p class="mut">Nothing planned. Rest day, or add a workout.</p>'}
<div class="two" style="margin-top:16px"><a class="btn p wide" style="margin:0" href="${base}/new/${d}">+ Add workout</a>${ws.length ? `<a class="btn wide" style="margin:0" href="#workout/today/${d}">Log this day</a>` : ''}</div>
${ws.length > 1 ? `<div class="actions"><button data-clip="copy" data-ids="${ws.map(w => w.id).join(',')}">Copy the whole day</button></div>` : ''}`;
  };
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.clip) {
      setClip(b.dataset.clip, b.dataset.ids.split(','));
      toast(`${b.dataset.clip == 'move' ? 'Pick the day to move it to' : 'Pick a day to paste onto'}`);
      location.hash = `${base}/month/${d.slice(0, 7)}`;
    }
    else if ('pastehere' in b.dataset) { try { await paste(d); } catch (err) { toast(err.message); } draw(); }
    else if ('stopclip' in b.dataset) { clip = null; draw(); }
  });
  live(el, draw); draw();
}

// ---------- create / edit ----------
function blankSet() { return { reps: null, weight: null, bw: false, hold: null }; }
function blankSeg() { return { dist: null, pace: '', zone: '', time: '' }; }

function edit(el, orig, id, date, eventId) {
  if (id && !orig) {
    el.innerHTML = `<a class="back" href="${base}">‹ Calendar</a><p class="mut loading">Loading…</p>`;
    const off = W.onChange(() => { off(); if (el.isConnected) plan(el, ['w', id]); });
    setTimeout(() => { if (el.isConnected && !W.byId(id)) el.innerHTML = `<a class="back" href="${base}">‹ Calendar</a><p class="mut">That workout wasn't found.</p>`; }, 4000);
    return;
  }
  const isNew = !orig;
  const was = orig && structuredClone(orig), w = orig ? structuredClone(orig) : { id: null, date, person: W.defaultPerson(), name: '', notes: '', is_circuit: false, rounds: null, items: [], event_id: E.byId(eventId) ? eventId : null };
  let busy = false, copying = false;
  const back = () => `${base}/day/${(orig || w).date}`;

  el.innerHTML = `<a class="back" href="${back()}">‹ Cancel</a>
<h1>${isNew ? 'New workout' : 'Edit workout'}</h1>
<div class="fl">For<div class="seg wseg">${W.PEOPLE.map(([k, l]) => `<button type="button" data-person="${k}" class="${W.personOf(w) == k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
<div class="two"><label class="fl">Date<input class="t" type="date" data-f="date" value="${esc(w.date)}"></label>
<label class="fl">Name <small>(optional)</small><input class="t" data-f="name" value="${esc(w.name)}" placeholder="e.g. Lower" autocapitalize="words"></label></div>
<div class="fl circ"><label class="switch"><input type="checkbox" data-circ ${w.is_circuit ? 'checked' : ''}><span></span>Circuit</label><label class="rounds" ${w.is_circuit ? '' : 'hidden'}>Rounds <input type="number" inputmode="numeric" min="1" data-f="rounds" value="${w.rounds ?? ''}" placeholder="3"></label></div>
<div class="fl">Exercises<div class="items"></div><div class="pick" style="margin-top:8px"></div></div>
${E.all().length || w.event_id ? `<label class="fl">Event <small>(optional)</small><select class="evsel" data-f="event_id"><option value="">None</option>${E.all().filter(e => e.id == w.event_id || e.status != 'skipped' && (!e.date || e.date >= Dt.addDays(Dt.today(), -60))).map(e => `<option value="${e.id}"${e.id == w.event_id ? ' selected' : ''}>${esc(e.name)}${e.date ? ` · ${Dt.fmt(e.date, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</option>`).join('')}</select></label>` : ''}
<label class="fl">Notes<textarea data-f="notes" rows="2" placeholder="Anything to remember">${esc(w.notes)}</textarea></label>
<div class="actions"><button class="p" data-save>Save</button>${isNew ? '' : '<button data-copy>Copy to…</button><button class="danger" data-del>Delete</button>'}</div>
<div class="copyto" hidden><label class="fl">Copy this workout to<input class="t" type="date" data-copydate></label></div>`;

  const setRow = (it, ex, s, j) => {
    const rehab = ex?.category == 'Rehab' || (it.sets || []).some(x => x.hold);
    return `<div class="setrow" data-s="${j}">${w.is_circuit ? '<span class="sn wide">Per round</span>' : `<span class="sn">${j + 1}</span>`}
<input data-k="reps" placeholder="reps" value="${W.rng(s.reps, s.rmax)}" title="A number, or a range like 5-8"><span class="x">×</span>
<input data-k="weight" placeholder="lb" value="${W.rng(s.weight, s.wmax)}" title="A number, or a range like 255-275">
<label class="bw"><input type="checkbox" data-k="bw" ${s.bw ? 'checked' : ''}>BW</label>
${rehab ? `<input data-k="hold" inputmode="numeric" inputmode="numeric" placeholder="hold s" value="${s.hold ?? ''}">` : ''}
${w.is_circuit ? '' : `<button type="button" data-rmset aria-label="Remove set">✕</button>`}</div>`;
  };
  const segRow = (s, j) => `<div class="setrow seg2" data-s="${j}"><input data-k="dist" placeholder="mi" value="${W.rng(s.dist, s.dmax)}"><span class="x">mi</span>
<input data-k="pace" placeholder="pace e.g. 7:30–8:30" value="${esc(s.pace || '')}" class="pace">
<select data-k="zone"><option value="">Zone</option>${[1, 2, 3, 4, 5].map(z => `<option${s.zone == z ? ' selected' : ''}>${z}</option>`).join('')}</select>
<input data-k="time" placeholder="time" value="${esc(s.time || '')}" class="tm">
<button type="button" data-rmset aria-label="Remove segment">✕</button></div>`;

  const drawItems = () => {
    $('.items', el).innerHTML = w.items.length ? w.items.map((it, i) => {
      const ex = X.byId(it.ex), cardio = isCardio(ex);
      const rows = cardio ? (it.segs || []).map(segRow).join('') : (w.is_circuit ? [it.sets?.[0] || blankSet()] : it.sets || []).map((s, j) => setRow(it, ex, s, j)).join('');
      return `<div class="item" data-i="${i}" style="--c:${catColor(ex?.category)}"><div class="ihead">${catDot(ex?.category)}<b>${esc(ex?.name || 'Removed exercise')}</b><button type="button" data-mv="-1" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button type="button" data-mv="1" aria-label="Move down"${i < w.items.length - 1 ? '' : ' disabled'}>↓</button><button type="button" data-rmit aria-label="Remove exercise">✕</button></div>
${P.lastBox(P.lastTime(it.ex, w.date || Dt.today(), w.id, W.personOf(w)), true)}${rows}${w.is_circuit && !cardio ? '' : `<button type="button" class="sm addset" data-addset>${cardio ? '+ Segment' : '+ Set'}</button>`}
<input class="t note" data-note placeholder="Note (optional)" value="${esc(it.note || '')}"></div>`;
    }).join('') : '<p class="mut" style="margin:8px 0 0;font-weight:400">Add exercises from your library below.</p>';
  };
  drawItems();

  picker($('.pick', el), {
    placeholder: 'Add exercise…',
    person: () => W.personOf(w),
    onPick: ex => {
      // start from what you actually did last time; fall back to the last plan
      const lt = P.lastTime(ex.id, w.date, w.id, W.personOf(w)), last = lt ? { sets: lt.did, segs: lt.did } : W.lastPlanFor(ex.id, w.date, W.personOf(w));
      const it = { id: crypto.randomUUID(), ex: ex.id, sets: [], segs: [], note: '' };
      if (isCardio(ex)) it.segs = last?.segs?.length ? structuredClone(last.segs) : [blankSeg()];
      else it.sets = last?.sets?.length ? structuredClone(last.sets) : (w.is_circuit ? [blankSet()] : [blankSet(), blankSet(), blankSet()]);
      w.items.push(it); drawItems();
    },
  });

  const item = t => w.items[+t.closest('[data-i]')?.dataset.i];
  el.addEventListener('input', ev => {
    const t = ev.target, D = t.dataset;
    if (D.f) { w[D.f] = t.value; return; }
    const it = item(t); if (!it) return;
    if ('note' in D) { it.note = t.value; return; }
    if (D.k) {
      const ex = X.byId(it.ex), arr = isCardio(ex) ? it.segs : it.sets, s = arr[+t.closest('[data-s]').dataset.s];
      if (!s) return;
      if (D.k == 'bw') s.bw = t.checked;
      else if (['reps', 'weight', 'dist'].includes(D.k)) { const [a, b] = parseRange(t.value); s[D.k] = a; s[{ reps: 'rmax', weight: 'wmax', dist: 'dmax' }[D.k]] = b; }
      else if (D.k == 'hold') s.hold = t.value === '' ? null : +t.value.replace(',', '.') || null;
      else s[D.k] = t.value;
    }
  });
  el.addEventListener('change', async ev => {
    const t = ev.target;
    if ('circ' in t.dataset) {
      w.is_circuit = t.checked;
      $('.rounds', el).hidden = !t.checked;
      if (t.checked) w.items.forEach(it => { if (!it.sets.length && !isCardio(X.byId(it.ex))) it.sets = [blankSet()]; });
      drawItems();
    }
    else if (t.dataset.f == 'event_id') w.event_id = t.value || null;
    else if (t.dataset.k == 'zone' || t.dataset.k == 'bw') t.dispatchEvent(new Event('input', { bubbles: true }));
    else if ('copydate' in t.dataset) settle(t, async () => {
      if (!Dt.isDate(t.value) || copying) return;
      const to = t.value; copying = true;
      try { await W.copy(w, to); toast(`Copied to ${Dt.fmt(to, { weekday: 'short', month: 'short', day: 'numeric' })}`); $('.copyto', el).hidden = true; t.value = ''; }
      catch (err) { toast(err.message); }
      copying = false;
    });
  });
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset, it = item(b), i = +b.closest('[data-i]')?.dataset.i;
    if (D.mv) { const j = i + +D.mv; [w.items[i], w.items[j]] = [w.items[j], w.items[i]]; drawItems(); }
    else if ('rmit' in D) { w.items.splice(i, 1); drawItems(); }
    else if ('addset' in D) {
      const cardio = isCardio(X.byId(it.ex)), arr = cardio ? it.segs : it.sets;
      arr.push(arr.length ? structuredClone(arr.at(-1)) : cardio ? blankSeg() : blankSet()); drawItems();
    }
    else if (D.person) { w.person = D.person; $$('[data-person]', el).forEach(x => x.classList.toggle('on', x == b)); drawItems(); }
    else if ('usesug' in D) { const lt = P.lastTime(it.ex, w.date || Dt.today(), w.id, W.personOf(w)); if (lt) { if (isCardio(X.byId(it.ex))) it.segs = structuredClone(lt.segs); else it.sets = structuredClone(lt.sets); } drawItems(); }
    else if ('rmset' in D) { const arr = isCardio(X.byId(it.ex)) ? it.segs : it.sets; arr.splice(+b.closest('[data-s]').dataset.s, 1); drawItems(); }
    else if ('copy' in D) { $('.copyto', el).hidden = false; $('[data-copydate]', el).focus(); }
    else if ('save' in D) {
      if (busy) return;
      if (!Dt.isDate(w.date)) { toast('Pick a date.'); return; }
      busy = true; b.disabled = true; b.textContent = 'Saving…';
      try { const saved = await W.save(w, was); location.hash = `${base}/day/${saved.date}`; }
      catch (err) { toast(err.message); busy = false; b.disabled = false; b.textContent = 'Save'; }
    }
    else if ('del' in D) {
      if (!confirm('Delete this workout?')) return;
      try { await W.remove(w.id); location.hash = back(); } catch (err) { toast(err.message); }
    }
  });
}
