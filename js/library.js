import * as X from './exercises.js';
import * as W from './workouts.js';
import { picker } from './picker.js';
import { cache } from './db.js';
import { $, $$, esc, CATS, catDot, catBadge, catColor, safeUrl, toast, lightbox } from './util.js';

const base = '#workout/library';
let filt = { q: '', cat: '' };

export default function library(el, [id, mode]) {
  if (!id) return list(el);
  if (id == 'new') return edit(el, null);
  const ex = X.byId(id);
  if (!ex) {
    el.innerHTML = `<a class="back" href="${base}">‹ Library</a><p class="mut loading">Loading…</p>`;
    const off = X.onChange(() => { off(); if (el.isConnected) library(el, [id, mode]); });
    setTimeout(() => { if (el.isConnected && !X.byId(id)) el.innerHTML = `<a class="back" href="${base}">‹ Library</a><p class="mut">That exercise wasn't found.</p>`; }, 4000);
    return;
  }
  return mode == 'edit' ? edit(el, ex) : detail(el, ex);
}

// Re-run draw when the library changes, for as long as this screen is showing.
function live(el, draw) { const offs = [X.onChange(go), W.onChange(go)]; function go() { if (el.isConnected) draw(); else offs.forEach(f => f()); } }

async function fillPhotos(root) {
  const imgs = $$('img[data-path]', root);
  if (!imgs.length) return;
  const urls = await X.photoUrls(imgs.map(i => i.dataset.path));
  imgs.forEach((img, i) => { if (urls[i]) img.src = urls[i]; });
}

// ---------- list ----------
const collapsed = new Set(cache.get('exg-collapsed', []));
const saveCollapsed = () => cache.set('exg-collapsed', [...collapsed]);

function list(el) {
  el.innerHTML = `<div class="hrow"><h1>Exercise library</h1><a class="btn p" href="${base}/new">+ New</a></div>
<div class="bar"><input class="search" type="search" placeholder="Search exercises" value="${esc(filt.q)}" style="margin:0"><button data-newdiv>+ Divider</button></div>
<div class="lerr"></div><div class="chips cats"></div><div class="items"></div>`;
  const row = e => `<a class="lrow" href="${base}/${e.id}" data-ex="${e.id}">${catDot(e.category)}<span><b>${esc(e.name)}</b><small>${e.category}</small></span>${e.images.length ? `<img data-path="${esc(e.images[0])}" alt="">` : ''}<span class="grip" title="Drag to move" aria-label="Drag to move">⠿</span></a>`;
  const draw = () => {
    const filtering = !!(filt.q.trim() || filt.cat);
    $('.cats', el).innerHTML = ['', ...CATS].map(c => `<button class="chip${filt.cat == c ? ' on' : ''}" data-cat="${c}">${c ? catDot(c) + ' ' : ''}${c || 'All'}</button>`).join('');
    $('.lerr', el).innerHTML = X.loadError() ? `<div class="warn">Couldn't load your library from the database: ${esc(X.loadError())}</div>` : '';
    const items = X.search(filt.q, filt.cat), groups = X.allGroups();
    if (!X.all().length && !groups.length) { $('.items', el).innerHTML = '<p class="mut">No exercises yet. Tap + New to add one.</p>'; return; }
    const loose = X.inGroup(null, items);
    let html = '';
    if (loose.length || (groups.length && !filtering)) {
      html += groups.length ? `<div class="dv" data-gh=""><span class="dvn mut">Not in a divider</span></div>` : '';
      html += `<div class="card dvb" data-gb="">${loose.map(row).join('') || '<p class="mut dvempty">Drag exercises here</p>'}</div>`;
    }
    for (const g of groups) {
      const ex = X.inGroup(g.id, items);
      if (filtering && !ex.length) continue;
      const shut = collapsed.has(g.id) && !filtering;
      html += `<div class="dv${shut ? ' shut' : ''}" data-gh="${g.id}"><button class="dvt" data-tog="${g.id}"><span class="caret">▾</span><span class="dvn">${esc(g.name)}</span><small>${ex.length}</small></button><button class="dvm" data-gmenu="${g.id}" aria-label="Divider options">⋯</button></div>`;
      html += `<div class="card dvb" data-gb="${g.id}"${shut ? ' hidden' : ''}>${ex.map(row).join('') || '<p class="mut dvempty">Drag exercises here</p>'}</div>`;
    }
    const used = new Set(W.all().flatMap(w => (w.items || []).map(i => i.ex)));
    const ghosts = filtering ? [] : X.archivedList().filter(e => used.has(e.id));
    if (ghosts.length) html += `<div class="dv"><span class="dvn mut">Deleted, but still in workouts</span></div><div class="card">${ghosts.map(e => `<a class="lrow" href="${base}/${e.id}">${catDot(e.category)}<span><b>${esc(e.name)}</b><small>In ${W.usesExercise(e.id).length} workout${W.usesExercise(e.id).length == 1 ? '' : 's'} · tap to merge or restore</small></span></a>`).join('')}</div>`;
    $('.items', el).innerHTML = html || '<p class="mut">No matches.</p>';
    el.classList.toggle('nodrag', filtering);
    fillPhotos(el);
  };
  $('.search', el).addEventListener('input', e => { filt.q = e.target.value; draw(); });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button,.grip'); if (!b) return;
    if (b.classList.contains('grip')) { e.preventDefault(); return; }
    const D = b.dataset;
    if ('cat' in D) { filt.cat = D.cat; draw(); }
    else if (D.tog) { collapsed.has(D.tog) ? collapsed.delete(D.tog) : collapsed.add(D.tog); saveCollapsed(); draw(); }
    else if ('newdiv' in D) {
      const name = prompt('Name the divider (e.g. Squat)'); if (!name?.trim()) return;
      try { await X.saveGroup({ name }); } catch (err) { toast(err.message); }
    }
    else if (D.gmenu) {
      const g = X.groupById(D.gmenu);
      const name = prompt(`Rename “${g.name}”, or clear the name to delete the divider (its exercises are kept).`, g.name);
      if (name === null || name.trim() == g.name) return;
      try {
        if (!name.trim()) { if (confirm(`Delete the “${g.name}” divider? Its exercises stay in your library.`)) await X.deleteGroup(g.id); }
        else await X.saveGroup({ ...g, name });
      } catch (err) { toast(err.message); }
    }
  });
  dragToGroup(el);
  live(el, draw);
  draw();
}

// Drag an exercise by its ⠿ handle into another divider or position.
// Uses pointer events so it works with a finger on iPhone and a mouse on Mac.
function dragToGroup(el) {
  let d = null;
  const clear = () => $$('.drop-before,.drop-after,.drop-into', el).forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-into'));
  const findTarget = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    const r = hit?.closest('[data-ex]');
    if (r && r.dataset.ex != d.id && el.contains(r)) {
      const box = r.getBoundingClientRect();
      return { kind: y < box.top + box.height / 2 ? 'before' : 'after', node: r };
    }
    const h = hit?.closest('[data-gh],[data-gb]');
    if (h && el.contains(h)) return { kind: 'into', node: h };
    return null;
  };
  el.addEventListener('pointerdown', ev => {
    const g = ev.target.closest('.grip'); if (!g || el.classList.contains('nodrag')) return;
    ev.preventDefault();
    const rowEl = g.closest('[data-ex]'), box = rowEl.getBoundingClientRect();
    const ghost = rowEl.cloneNode(true);
    ghost.className = 'lrow ghost';
    Object.assign(ghost.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px' });
    document.body.append(ghost);
    rowEl.classList.add('dragging');
    d = { id: rowEl.dataset.ex, rowEl, ghost, dy: ev.clientY - box.top, target: null, y: ev.clientY };
    g.setPointerCapture(ev.pointerId);
  });
  const scroller = () => {
    if (!d) return;
    { const s = d.y < 90 ? -10 : d.y > innerHeight - 130 ? 10 : 0; if (s) { scrollBy(0, s); document.getElementById('app').scrollBy(0, s); } }
    d.raf = requestAnimationFrame(scroller);
  };
  el.addEventListener('pointermove', ev => {
    if (!d) return;
    d.y = ev.clientY;
    d.ghost.style.top = ev.clientY - d.dy + 'px';
    if (!d.raf) d.raf = requestAnimationFrame(scroller);
    clear();
    d.target = findTarget(ev.clientX, ev.clientY);
    if (d.target) d.target.node.classList.add('drop-' + d.target.kind);
  });
  const end = async () => {
    if (!d) return;
    const { id, target, ghost, rowEl, raf } = d; d = null;
    cancelAnimationFrame(raf); ghost.remove(); rowEl.classList.remove('dragging'); clear();
    if (!target) return;
    let gid, index;
    if (target.kind == 'into') { gid = target.node.dataset.gh ?? target.node.dataset.gb; index = target.node.dataset.gh !== undefined ? 0 : 1e9; }
    else {
      const body = target.node.closest('[data-gb]'); gid = body.dataset.gb;
      const ids = $$('[data-ex]', body).map(r => r.dataset.ex).filter(x => x != id);
      index = ids.indexOf(target.node.dataset.ex) + (target.kind == 'after' ? 1 : 0);
    }
    gid = gid || null;
    if (gid) { collapsed.delete(gid); saveCollapsed(); }
    try { await X.move(id, gid, index); } catch (err) { toast(err.message); }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- merge ----------
const cardio = c => c == 'Run' || c == 'Bike';
async function merge(from, to) {
  if (cardio(from.category) != cardio(to.category)) { toast('Run and Bike exercises log distance and the others log sets, so they cannot be merged.'); return; }
  const n = W.usesExercise(from.id).length;
  if (!confirm(`Merge “${from.name}” into “${to.name}”?\n\n${n ? `${n} workout${n == 1 ? '' : 's'} will switch to “${to.name}”, keeping everything you logged. ` : ''}“${from.name}” will be deleted.`)) return;
  try {
    await W.replaceExercise(from.id, to.id);
    const t = X.byId(to.id) || to, urls = new Set(t.resources.map(r => r.url));
    const kept = { ...t, description: t.description || from.description, cues: t.cues || from.cues,
      resources: [...t.resources, ...from.resources.filter(r => !urls.has(r.url))], images: [...t.images, ...from.images.filter(p => !t.images.includes(p))] };
    if (kept.description != t.description || kept.cues != t.cues || kept.resources.length != t.resources.length || kept.images.length != t.images.length) await X.save(kept);
    if (!from.archived) await X.archive(from.id);
    toast(`Merged into “${to.name}”`);
    location.hash = `${base}/${to.id}`;
  } catch (err) { toast(err.message); }
}

// ---------- detail ----------
function detail(el, ex) {
  let mergeOpen = false;
  const cleanup = e => {
    const n = W.usesExercise(e.id).length;
    return `<h2>Clean up</h2><div class="card mcard">${e.archived ? `<p><b>Deleted from your library.</b> ${n ? `It's still in ${n} workout${n == 1 ? '' : 's'}; merge it into the right exercise, or restore it.` : ''}</p>` : `<p class="mut">${n ? `Used in ${n} workout${n == 1 ? '' : 's'}.` : 'Not used in any workout yet.'}</p>`}
<div class="two"><button data-mergeopen class="${mergeOpen ? 'on' : ''}">Merge into…</button>${e.archived ? '<button data-restore>Restore</button>' : ''}</div>
${mergeOpen ? `<p class="mut small">Pick the exercise to keep. ${n ? `All ${n} workout${n == 1 ? '' : 's'} using “${esc(e.name)}” switch to it, with everything you logged, and “${esc(e.name)}” is deleted.` : `“${esc(e.name)}” is deleted.`} Its description, cues, photos and links are added to the one you keep where that one has none.</p><div class="mpick"></div>` : ''}</div>`;
  };
  const draw = () => {
    const e = X.byId(ex.id) || ex;
    const cues = e.cues.split('\n').map(s => s.trim()).filter(Boolean);
    const res = e.resources.map(r => ({ t: r.title || r.url, u: safeUrl(r.url) })).filter(r => r.u);
    el.innerHTML = `<a class="back" href="${base}">‹ Library</a>
<div class="hrow"><h1>${esc(e.name)}</h1><a class="btn" href="${base}/${e.id}/edit">Edit</a></div>
${catBadge(e.category)}
${e.images.length ? `<div class="photos">${e.images.map(p => `<img data-path="${esc(p)}" alt="Photo of ${esc(e.name)}">`).join('')}</div>` : ''}
${e.description ? `<h2>Description</h2><div class="card prose">${esc(e.description)}</div>` : ''}
${cues.length ? `<h2>Cues</h2><div class="card"><ul>${cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
${res.length ? `<h2>Resources</h2><div class="card">${res.map(r => `<a class="lrow" href="${esc(r.u)}" target="_blank" rel="noopener"><span><b>${esc(r.t)}</b><small>${esc(r.u.replace(/^https?:\/\//, '').slice(0, 60))}</small></span><span class="chev">↗</span></a>`).join('')}</div>` : ''}
${!e.description && !cues.length && !res.length && !e.images.length ? '<p class="mut" style="margin-top:18px">No details yet. Tap Edit to add a description, cues, photos or links.</p>' : ''}
${cleanup(e)}`;
    fillPhotos(el);
    const mp = $('.mpick', el);
    if (mp) picker(mp, {
      placeholder: 'Exercise to keep…',
      filter: x => x.id != e.id && cardio(x.category) == cardio(e.category),
      cats: CATS.filter(c => cardio(c) == cardio(e.category)),
      onPick: to => merge(e, to),
    });
  };
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if ('mergeopen' in b.dataset) { mergeOpen = !mergeOpen; draw(); if (mergeOpen) $('.mpick input', el)?.focus(); }
    else if ('restore' in b.dataset) {
      try { await X.save({ ...X.byId(ex.id), archived: false }); toast('Restored to your library'); } catch (err) { toast(err.message); }
    }
  });
  el.addEventListener('click', e => { const img = e.target.closest('.photos img'); if (img?.src) lightbox(img.src); });
  live(el, () => { if (!el.contains(document.activeElement) || document.activeElement.tagName == 'BUTTON') draw(); });
  draw();
}

// ---------- create / edit ----------
function edit(el, orig) {
  const isNew = !orig;
  const e = orig ? structuredClone(orig) : { id: crypto.randomUUID(), name: '', category: 'Lift', description: '', cues: '', resources: [], images: [] };
  if (isNew && CATS.includes(filt.cat)) e.category = filt.cat;
  const added = [], removed = [];
  let uploading = 0, busy = false;
  const back = isNew ? base : `${base}/${e.id}`;

  el.innerHTML = `<button class="back" data-cancel style="border:0;background:none;padding:0;color:var(--acc)">‹ Cancel</button>
<h1>${isNew ? 'New exercise' : 'Edit exercise'}</h1>
<label class="fl">Name<input class="t" data-f="name" value="${esc(e.name)}" autocapitalize="words" placeholder="e.g. Back squat"></label>
<div class="fl">Category<div class="seg cat"></div></div>
${X.allGroups().length ? `<label class="fl">Divider<select data-g style="display:block;width:100%;margin-top:7px;padding:10px 12px;font-weight:400"><option value="">None</option>${X.allGroups().map(g => `<option value="${g.id}"${g.id == e.group_id ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}
<label class="fl">Description<textarea data-f="description" rows="3" placeholder="What it is and how to do it">${esc(e.description)}</textarea></label>
<label class="fl">Cues <small>one per line</small><textarea data-f="cues" rows="4" placeholder="Brace before you descend&#10;Knees track over toes">${esc(e.cues)}</textarea></label>
<div class="fl">Photos<div class="pgrid"></div><label class="btn addph">+ Add photos<input type="file" accept="image/*" multiple hidden></label></div>
<div class="fl">Resources <small>(videos, articles)</small><div class="res"></div><button type="button" data-addres style="font-weight:400">+ Add link</button></div>
<div class="actions"><button class="p" data-save>Save</button>${isNew ? '' : '<button class="danger" data-del>Delete</button>'}</div>`;

  const drawCat = () => {
    $('.cat', el).innerHTML = CATS.map(c => `<button type="button" data-cat="${c}" class="${c == e.category ? 'on' : ''}" style="--c:${catColor(c)}">${c}</button>`).join('');
  };
  const drawPhotos = () => {
    $('.pgrid', el).innerHTML = e.images.map((p, i) => `<div class="ph"><img data-path="${esc(p)}" alt=""><button type="button" data-rp="${i}" aria-label="Remove photo">✕</button></div>`).join('') +
      Array.from({ length: uploading }, () => '<div class="ph">Uploading…</div>').join('');
    fillPhotos($('.pgrid', el));
  };
  const drawRes = () => {
    $('.res', el).innerHTML = e.resources.map((r, i) => `<div class="rr"><input data-rt="${i}" value="${esc(r.title)}" placeholder="Title"><input class="u" data-ru="${i}" value="${esc(r.url)}" placeholder="Link" inputmode="url" autocapitalize="off"><button type="button" data-rr="${i}" aria-label="Remove link">✕</button></div>`).join('');
  };
  drawCat(); drawPhotos(); drawRes();

  el.addEventListener('input', ev => {
    const t = ev.target, D = t.dataset;
    if (D.f) e[D.f] = t.value;
    else if (D.rt) e.resources[D.rt].title = t.value;
    else if (D.ru) e.resources[D.ru].url = t.value;
  });

  el.addEventListener('change', async ev => {
    if ('g' in ev.target.dataset) { if ((ev.target.value || null) != (orig?.group_id || null)) { e.group_id = ev.target.value || null; e.sort = 1e6; } return; }
    if (ev.target.type != 'file') return;
    const files = [...ev.target.files]; ev.target.value = '';
    uploading += files.length; drawPhotos();
    for (const f of files) {
      try { const p = await X.uploadPhoto(e.id, f); e.images.push(p); added.push(p); }
      catch (err) { toast(err.message); }
      uploading--; drawPhotos();
    }
  });

  el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.cat) { e.category = D.cat; drawCat(); }
    else if (D.rp) {
      const [p] = e.images.splice(+D.rp, 1);
      if (added.includes(p)) X.removePhotos([p]); else removed.push(p);
      drawPhotos();
    }
    else if ('addres' in D) { e.resources.push({ title: '', url: '' }); drawRes(); $(`[data-rt="${e.resources.length - 1}"]`, el).focus(); }
    else if (D.rr) { e.resources.splice(+D.rr, 1); drawRes(); }
    else if ('cancel' in D) { X.removePhotos(added); location.hash = back; }
    else if ('save' in D) {
      if (busy) return;
      if (uploading) { toast('Wait for the photos to finish uploading.'); return; }
      busy = true; b.disabled = true; b.textContent = 'Saving…';
      try {
        const saved = await X.save(e);
        X.removePhotos(removed);
        location.hash = `${base}/${saved.id}`;
      } catch (err) { toast(err.message); busy = false; b.disabled = false; b.textContent = 'Save'; }
    }
    else if ('del' in D) {
      if (!confirm(`Delete “${e.name}” from your library?`)) return;
      try { await X.archive(e.id); X.removePhotos(added); location.hash = base; } catch (err) { toast(err.message); }
    }
  });

  if (isNew) $('[data-f="name"]', el).focus();
}
