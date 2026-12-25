// Dragging in the planner, with a mouse or a finger: move a block, pull its bottom edge, sweep out a new one on
// empty time, or carry something over from the list. The row on top of a day takes things without a time, and one thing in the
// list can be put onto another. A finger has to rest a moment first, so scrolling still works.
import * as D from './plandata.js';

let g = null;
export const dragging = () => !!g?.on;
const HOLD = 260;

// hooks: drop(result), compose(d, at, len), H() = pixels an hour, step() = snap in minutes
export function wireDrag(root, hooks) {
  const colAt = (x, y) => { const t = document.elementFromPoint(x, y); return { col: t?.closest?.('.col'), cell: t?.closest?.('[data-cell]'), blk: t?.closest?.('.blk[data-id]:not(.lift)'), any: t?.closest?.('[data-any]'), on: t?.closest?.('.tray .ti[data-key]') }; };
  const mins = (col, y) => (y - col.getBoundingClientRect().top) / hooks.H() * 60;
  const snap = (m, e) => { const s = e?.shiftKey ? 5 : hooks.step(); return Math.round(m / s) * s; };
  const clean = () => {
    if (!g) return;
    clearTimeout(g.timer); cancelAnimationFrame(g.raf); g.ghost?.remove(); g.chip?.remove(); g.el?.classList.remove('lift');
    root.querySelectorAll('.drop,.join,.lift').forEach(x => x.classList.remove('drop', 'join', 'lift'));
    document.body.classList.remove('dragging', 'sizing'); g = null;
  };
  const label = (at, len) => D.range(at, Math.min(1440, at + len));

  function start(e) {
    g.on = true; document.body.classList.add('dragging'); if (g.mode == 'size') document.body.classList.add('sizing');
    if (g.touch) navigator.vibrate?.(8);
    getSelection()?.removeAllRanges();
    const gh = document.createElement('div'); gh.className = 'blk ghost'; g.ghost = gh;
    if (g.mode == 'move' || g.mode == 'size') { gh.setAttribute('style', g.style); gh.innerHTML = `<div class="bbd"><b>${g.name}</b><span class="btm"></span></div>`; if (g.mode == 'move') g.el.classList.add('lift'); else g.el.classList.add('lift'); }
    else if (g.mode == 'tray') { if (!g.cells) g.el?.classList.add('lift'); gh.setAttribute('style', g.style); gh.innerHTML = `<div class="bbd"><b>${g.name}</b><span class="btm"></span></div>`; }
    else gh.innerHTML = '<div class="bbd"><b>New block</b><span class="btm"></span></div>', gh.classList.add('draft');
    if (g.mode != 'size' && g.mode != 'create') { g.chip = document.createElement('div'); g.chip.className = 'dragchip'; g.chip.setAttribute('style', g.style); g.chip.innerHTML = `<b>${g.name}</b><small>${D.dur(g.len)}</small>`; document.body.append(g.chip); }
    update(e); loop();
  }
  function update(e) {
    if (e) g.last = e; e = g.last;
    const { clientX: x, clientY: y } = e, { col, cell, blk, any, on } = colAt(x, y);
    if (g.chip) { g.chip.style.transform = `translate(${x + 12}px,${y + 10}px)`; }
    root.querySelectorAll('.drop').forEach(z => z != cell && z != any && z.classList.remove('drop')); root.querySelectorAll('.ti.join').forEach(z => z != on && z.classList.remove('join'));
    g.zone = null;
    if (g.chip && !g.cells && (any || (on && g.mode == 'tray'))) {
      g.zone = any || on; unjoin(); g.ghost.remove(); g.chip.hidden = false; const no = on && on.dataset.key == g.key;
      if (any) any.classList.add('drop'); else if (!no) on.classList.add('join');
      g.r = any ? { d: any.dataset.any, any: true, len: g.len } : no ? null : { under: on.dataset.key }; return;
    }
    if (g.cells || cell) { if (cell) { cell.classList.add('drop'); g.r = { d: cell.dataset.cell, at: g.mode == 'move' ? g.at : null, len: g.len, ...(g.free && { any: true }) }; } else g.r = null; g.ghost.remove(); return; }
    let c = g.mode == 'size' || g.mode == 'create' ? g.col : col;
    if (!c) { g.ghost.remove(); g.r = null; if (g.chip) g.chip.hidden = g.mode == 'move'; if (g.mode == 'move') c = g.col; else return unjoin(); }
    if (g.chip) g.chip.hidden = true;
    let at, len = g.len;
    if (g.mode == 'size') { at = g.at; len = Math.max(5, Math.min(1440 - at, snap(mins(c, y), e) - at)); if (len < 5) len = 5; }
    else if (g.mode == 'create') { const a = snap(g.m0, e), z = snap(mins(c, y), e); at = Math.max(0, Math.min(a, z)); len = Math.max(hooks.step(), Math.min(1440 - at, Math.abs(z - a))); }
    else at = D.clampAt(snap(mins(c, y) - g.grab, e), len);
    // resting on another block for a moment offers to put it inside that one
    if (g.mode == 'tray' && blk) { if (g.over != blk) { unjoin(); g.over = blk; g.overAt = performance.now(); } else if (!g.join && performance.now() - g.overAt > 650) { g.join = blk.dataset.id; blk.classList.add('join'); } } else unjoin();
    g.ghost.style.top = at / 60 * hooks.H() + 'px'; g.ghost.style.height = Math.max(17, len / 60 * hooks.H()) - 2 + 'px'; g.ghost.style.left = '1px'; g.ghost.style.width = 'calc(100% - 3px)';
    g.ghost.classList.toggle('xs', len / 60 * hooks.H() < 30); g.ghost.querySelector('.btm').textContent = label(at, len); g.ghost.classList.toggle('copy', e.altKey && g.mode == 'move'); g.ghost.hidden = !!g.join;
    if (g.ghost.parentNode != c) c.append(g.ghost);
    g.r = { d: c.dataset.d, at, len };
  }
  const unjoin = () => { if (g.over) { g.over.classList.remove('join'); g.over = null; g.join = null; } };
  // near an edge, keep scrolling
  function loop() {
    if (!g?.on) return;
    const s = root.querySelector('.pl-scroll'); if (s && g.last) {
      const r = s.getBoundingClientRect(), y = g.last.clientY, x = g.last.clientX, sp = v => Math.min(14, v / 4);
      if (x > r.left - 20 && x < r.right + 20) { if (y < r.top + 44 && y > r.top - 60 && !g.zone) s.scrollTop -= sp(r.top + 44 - y); else if (y > r.bottom - 44) s.scrollTop += sp(y - r.bottom + 44); }
      if (s.scrollWidth > s.clientWidth + 4) { if (x > r.right - 30) s.scrollLeft += 6; else if (x < r.left + 60 && x > r.left) s.scrollLeft -= 6; }
      update();
    }
    g.raf = requestAnimationFrame(loop);
  }

  root.addEventListener('pointerdown', e => {
    if (e.button || g) return;
    const t = e.target; if (t.closest('.tick,.tau,.bck,input,select,textarea,a,.zoomc')) return;
    const touch = e.pointerType != 'mouse', base = { root, x: e.clientX, y: e.clientY, id: e.pointerId, touch, last: e };
    const b = t.closest('.blk[data-id]'), ti = t.closest('.ti,.flg[data-key],.anyc[data-key]'), mc = t.closest('.mc[data-id],.mc[data-key]'), col = t.closest('.col');
    if (b) {
      const c = b.closest('.col'), o = D.byOccId(b.dataset.id); if (!o) return;
      const size = t.closest('[data-rs]') && (!touch || b.classList.contains('sel'));
      g = { ...base, mode: size ? 'size' : 'move', key: b.dataset.id, el: b, col: c, at: o.at, len: o.len, grab: mins(c, e.clientY) - o.at, name: b.querySelector('b').innerHTML, style: b.getAttribute('style') };
    } else if (ti) g = { ...base, mode: 'tray', key: ti.dataset.key, kd: ti.dataset.kd, len: +ti.dataset.len, grab: 8, name: ti.querySelector('.tib b,b').textContent.replace(/</g, '&lt;'), style: ti.getAttribute('style'), el: ti };
    else if (mc) { if (touch) return; const o = mc.dataset.id && D.byOccId(mc.dataset.id); g = { ...base, cells: true, mode: o ? 'move' : 'tray', key: mc.dataset.id || mc.dataset.key, kd: mc.dataset.kd, el: mc, at: o?.at, len: o?.len || +mc.dataset.len, free: mc.classList.contains('any'), name: mc.querySelector('b').innerHTML, style: mc.getAttribute('style') }; }
    else if (col) g = { ...base, mode: 'create', col, m0: mins(col, e.clientY), len: 30 };
    else return;
    if (touch) { const me = g; g.timer = setTimeout(() => { if (g == me && !g.on) start(g.last); }, HOLD); }
  });
  // a planner that was just left may still be listening for a moment: only the one a drag began in may touch it
  const mine = () => g?.root == root;
  const move = e => {
    if (!mine() || e.pointerId != g.id) return;
    if (!root.isConnected) return clean();
    if (g.on) { update(e); return; }
    g.last = e; const far = Math.hypot(e.clientX - g.x, e.clientY - g.y);
    if (g.touch ? far > 9 : far > 4) { if (g.touch) clean(); else start(e); }
  };
  const upEv = e => {
    if (!mine() || e.pointerId != g.id) return;
    if (!g.on) {
      const m = g, tap = m.mode == 'create' && Math.hypot(e.clientX - m.x, e.clientY - m.y) < 9; clean();
      if (tap) { const s = 15, at = Math.max(0, Math.min(1410, Math.floor(m.m0 / s) * s)); swallow(); if (root.querySelector('.blk.draft') || root.classList.contains('open')) return hooks.compose(m.col.dataset.d, at, 30); hooks.compose(m.col.dataset.d, at, 30); }
      return;
    }
    const x = g, r = x.r; const out = r && { mode: x.mode, [x.mode == 'tray' ? 'key' : 'id']: x.key, kd: x.kd, ...r, join: x.join, alt: e.altKey };
    clean(); swallow(); if (out) hooks.drop(out);
  };
  // the click that follows a drag isn't a click
  const swallow = () => { const f = e => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', f, { capture: true, once: true }); setTimeout(() => removeEventListener('click', f, { capture: true }), 60); };
  const cancel = e => { if (mine() && (!e.pointerId || e.pointerId == g.id)) clean(); };
  const key = e => { if (e.key == 'Escape' && mine() && g.on) { e.preventDefault(); e.stopPropagation(); clean(); } };
  addEventListener('pointermove', move); addEventListener('pointerup', upEv); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true);
  root.addEventListener('touchmove', e => { if (g?.on) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', e => { if (g?.touch || e.target.closest('.blk') && matchMedia('(pointer:coarse)').matches) e.preventDefault(); });
  // let go of the window listeners once this planner is gone
  const gone = setInterval(() => { if (root.isConnected) return; clearInterval(gone); if (mine()) clean(); removeEventListener('pointermove', move); removeEventListener('pointerup', upEv); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true); }, 4000);
}
