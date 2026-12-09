import * as X from './exercises.js';
import { picker } from './picker.js';
import { $, $$, esc, CATS, catDot, catBadge, catColor, safeUrl, toast, lightbox } from './util.js';

const base = '#workout/library';
let filt = { q: '', cat: '' };

export default function library(el, [id, mode]) {
  if (!id) return list(el);
  if (id == 'new') return edit(el, null);
  const ex = X.byId(id);
  if (!ex) {
    el.innerHTML = `<a class="back" href="${base}">‹ Library</a><p class="mut">Loading…</p>`;
    const off = X.onChange(() => { off(); if (el.isConnected) library(el, [id, mode]); });
    setTimeout(() => { if (el.isConnected && !X.byId(id)) el.innerHTML = `<a class="back" href="${base}">‹ Library</a><p class="mut">That exercise wasn't found.</p>`; }, 4000);
    return;
  }
  return mode == 'edit' ? edit(el, ex) : detail(el, ex);
}

// Re-run draw when the library changes, for as long as this screen is showing.
function live(el, draw) { const off = X.onChange(() => (el.isConnected ? draw() : off())); }

async function fillPhotos(root) {
  const imgs = $$('img[data-path]', root);
  if (!imgs.length) return;
  const urls = await X.photoUrls(imgs.map(i => i.dataset.path));
  imgs.forEach((img, i) => { if (urls[i]) img.src = urls[i]; });
}

// ---------- list ----------
function list(el) {
  el.innerHTML = `<div class="hrow"><h1>Exercise library</h1><a class="btn p" href="${base}/new">+ New</a></div>
<input class="search" type="search" placeholder="Search exercises" value="${esc(filt.q)}">
<div class="chips cats"></div><div class="card items"></div>`;
  const draw = () => {
    $('.cats', el).innerHTML = ['', ...CATS].map(c => `<button class="chip${filt.cat == c ? ' on' : ''}" data-cat="${c}">${c ? catDot(c) + ' ' : ''}${c || 'All'}</button>`).join('');
    const items = X.search(filt.q, filt.cat);
    $('.items', el).innerHTML = items.length
      ? items.map(e => `<a class="lrow" href="${base}/${e.id}">${catDot(e.category)}<span><b>${esc(e.name)}</b><small>${e.category}${e.category == 'Circuit' && e.components.length ? ` · ${e.components.length} exercises` : ''}</small></span>${e.images.length ? `<img data-path="${esc(e.images[0])}" alt="">` : ''}<span class="chev">›</span></a>`).join('')
      : `<p class="mut">${X.all().length ? 'No matches.' : 'No exercises yet. Tap + New to add one.'}</p>`;
    fillPhotos(el);
  };
  $('.search', el).addEventListener('input', e => { filt.q = e.target.value; draw(); });
  $('.cats', el).addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) { filt.cat = b.dataset.cat; draw(); } });
  live(el, draw);
  draw();
}

// ---------- detail ----------
function detail(el, ex) {
  const draw = () => {
    const e = X.byId(ex.id) || ex;
    const cues = e.cues.split('\n').map(s => s.trim()).filter(Boolean);
    const comps = e.components.map(c => ({ c, x: X.byId(c.id) })).filter(o => o.x);
    const res = e.resources.map(r => ({ t: r.title || r.url, u: safeUrl(r.url) })).filter(r => r.u);
    el.innerHTML = `<a class="back" href="${base}">‹ Library</a>
<div class="hrow"><h1>${esc(e.name)}</h1><a class="btn" href="${base}/${e.id}/edit">Edit</a></div>
${catBadge(e.category)}
${e.images.length ? `<div class="photos">${e.images.map(p => `<img data-path="${esc(p)}" alt="Photo of ${esc(e.name)}">`).join('')}</div>` : ''}
${e.category == 'Circuit' ? `<h2>Exercises in this circuit</h2>${comps.length ? `<div class="card">${comps.map(({ c, x }) => `<a class="lrow" href="${base}/${x.id}">${catDot(x.category)}<span><b>${esc(x.name)}</b>${c.target ? `<small>${esc(c.target)}</small>` : ''}</span><span class="chev">›</span></a>`).join('')}</div>` : '<p class="mut">None yet. Tap Edit to add them.</p>'}` : ''}
${e.description ? `<h2>Description</h2><div class="card prose">${esc(e.description)}</div>` : ''}
${cues.length ? `<h2>Cues</h2><div class="card"><ul>${cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
${res.length ? `<h2>Resources</h2><div class="card">${res.map(r => `<a class="lrow" href="${esc(r.u)}" target="_blank" rel="noopener"><span><b>${esc(r.t)}</b><small>${esc(r.u.replace(/^https?:\/\//, '').slice(0, 60))}</small></span><span class="chev">↗</span></a>`).join('')}</div>` : ''}
${!e.description && !cues.length && !res.length && !e.images.length && e.category != 'Circuit' ? '<p class="mut" style="margin-top:18px">No details yet. Tap Edit to add a description, cues, photos or links.</p>' : ''}`;
    fillPhotos(el);
  };
  el.addEventListener('click', e => { const img = e.target.closest('.photos img'); if (img?.src) lightbox(img.src); });
  live(el, draw);
  draw();
}

// ---------- create / edit ----------
function edit(el, orig) {
  const isNew = !orig;
  const e = orig ? structuredClone(orig) : { id: crypto.randomUUID(), name: '', category: 'Lift', description: '', cues: '', resources: [], images: [], components: [] };
  if (isNew && filt.cat) e.category = filt.cat;
  const added = [], removed = [];
  let uploading = 0, busy = false;
  const back = isNew ? base : `${base}/${e.id}`;

  el.innerHTML = `<button class="back" data-cancel style="border:0;background:none;padding:0;color:var(--acc)">‹ Cancel</button>
<h1>${isNew ? 'New exercise' : 'Edit exercise'}</h1>
<label class="fl">Name<input class="t" data-f="name" value="${esc(e.name)}" autocapitalize="words" placeholder="e.g. Back squat"></label>
<div class="fl">Category<div class="seg cat"></div></div>
<div class="fl comps-wrap">Exercises in this circuit <small>(with optional target, e.g. 10 reps)</small><div class="card comps"></div><div class="pick" style="margin-top:8px"></div></div>
<label class="fl">Description<textarea data-f="description" rows="3" placeholder="What it is and how to do it">${esc(e.description)}</textarea></label>
<label class="fl">Cues <small>one per line</small><textarea data-f="cues" rows="4" placeholder="Brace before you descend&#10;Knees track over toes">${esc(e.cues)}</textarea></label>
<div class="fl">Photos<div class="pgrid"></div><label class="btn addph">+ Add photos<input type="file" accept="image/*" multiple hidden></label></div>
<div class="fl">Resources <small>(videos, articles)</small><div class="res"></div><button type="button" data-addres style="font-weight:400">+ Add link</button></div>
<div class="actions"><button class="p" data-save>Save</button>${isNew ? '' : '<button class="danger" data-del>Delete</button>'}</div>`;

  const drawCat = () => {
    $('.cat', el).innerHTML = CATS.map(c => `<button type="button" data-cat="${c}" class="${c == e.category ? 'on' : ''}" style="--c:${catColor(c)}">${c}</button>`).join('');
    $('.comps-wrap', el).hidden = e.category != 'Circuit';
  };
  const drawComps = () => {
    $('.comps', el).innerHTML = e.components.length ? e.components.map((c, i) => {
      const x = X.byId(c.id);
      return `<div class="comp">${catDot(x?.category)}<span class="nm">${esc(x?.name || 'Removed exercise')}</span><input data-ct="${i}" value="${esc(c.target || '')}" placeholder="Target"><button type="button" data-mv="${i}" data-d="-1" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button type="button" data-rm="${i}" aria-label="Remove">✕</button></div>`;
    }).join('') : '<p class="mut" style="margin:10px 0">Add exercises below.</p>';
  };
  const drawPhotos = () => {
    $('.pgrid', el).innerHTML = e.images.map((p, i) => `<div class="ph"><img data-path="${esc(p)}" alt=""><button type="button" data-rp="${i}" aria-label="Remove photo">✕</button></div>`).join('') +
      Array.from({ length: uploading }, () => '<div class="ph">Uploading…</div>').join('');
    fillPhotos($('.pgrid', el));
  };
  const drawRes = () => {
    $('.res', el).innerHTML = e.resources.map((r, i) => `<div class="rr"><input data-rt="${i}" value="${esc(r.title)}" placeholder="Title"><input class="u" data-ru="${i}" value="${esc(r.url)}" placeholder="Link" inputmode="url" autocapitalize="off"><button type="button" data-rr="${i}" aria-label="Remove link">✕</button></div>`).join('');
  };
  drawCat(); drawComps(); drawPhotos(); drawRes();

  picker($('.pick', el), {
    placeholder: 'Add an exercise to the circuit…',
    cats: CATS.filter(c => c != 'Circuit'),
    filter: x => x.category != 'Circuit' && x.id != e.id,
    onPick: x => { e.components.push({ id: x.id, target: '' }); drawComps(); },
  });

  el.addEventListener('input', ev => {
    const t = ev.target, D = t.dataset;
    if (D.f) e[D.f] = t.value;
    else if (D.ct) e.components[D.ct].target = t.value;
    else if (D.rt) e.resources[D.rt].title = t.value;
    else if (D.ru) e.resources[D.ru].url = t.value;
  });

  el.addEventListener('change', async ev => {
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
    else if (D.mv) { const i = +D.mv, j = i + +D.d; [e.components[i], e.components[j]] = [e.components[j], e.components[i]]; drawComps(); }
    else if (D.rm) { e.components.splice(+D.rm, 1); drawComps(); }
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
