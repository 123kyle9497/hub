// Workout › Body: what was eaten on a day, and the box to say what you've just had. (food.js has the meals and everything that's done to them.)
import * as Food from './food.js';
import * as Fuel from './fuel.js';
import * as W from './workouts.js';
import * as Pics from './pics.js';
import { PARTS, eaten, tidy, total } from './macros.js';
import { SUPABASE_URL } from '../config.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as P from './program.js';
import * as Body from './body.js';
import { $, $$, esc, toast, sheet, lightbox, afterPress } from './util.js';
import { ic } from './icons.js';

export const NAMES = { kcal: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber' };
const MACROS = ['protein', 'carbs', 'fat'];
export const num = v => Math.round(+v || 0).toLocaleString('en-US');
export const span = ([a, b]) => (a == b ? num(a) : `${num(a)}–${num(b)}`);   // "2,350–2,600"
const read = v => { const n = parseFloat(String(v).replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return n > 0 && n < 1e5 ? tidy(n) : 0; };   // 1,200 and 0,5
const nowAt = () => new Date().toTimeString().slice(0, 5), clock = at => (at ? D.clock(+at.slice(0, 2) * 60 + +at.slice(3)) : '');
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
const link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t || host(u))}</a>`;
const linked = t => t.split(/(https?:\/\/[^\s<>"]+)/).map((x, i) => (i % 2 ? link(x) : esc(x))).join('');
const dot = k => `<i class="cdot" style="--c:var(--${k})"></i>`;
const LINK = /https?:\/\/\S+/g, words = m => m.said.replace(LINK, '').replace(/\s+/g, ' ').trim();
const called = m => m.name || (/[a-z]{3}.*\s.*[a-z]{3}/i.test(words(m)) ? words(m) : m.said.replace(LINK, host).replace(/\s+/g, ' ').trim()).slice(0, 90) || (m.photos.length ? 'From the photo' : 'A meal');
// How the calories split over the three, `full` being the whole width
const split = (t, full) => { const l = [t.protein * 4, t.carbs * 4, t.fat * 9], all = l[0] + l[1] + l[2] || 1, w = Math.min(1, t.kcal / full); return `<span class="mlb" aria-hidden="true">${l.map((v, i) => (v ? `<i style="--c:var(--${MACROS[i]});width:${(v / all * w * 100).toFixed(2)}%"></i>` : '')).join('')}</span>`; };

export default function food(day) {
  const el = document.createElement('section'); el.className = 'food';
  el.innerHTML = `<div class="shead"><h2>Food</h2><div class="mlnav"><button type="button" class="lnk" data-now>Today</button><button type="button" class="icb" data-go="-1" aria-label="The day before">${ic('left')}</button><b aria-live="polite"></b><button type="button" class="icb" data-go="1" aria-label="The day after">${ic('right')}</button></div></div>
<div data-p="help"></div><div class="card pad mlc"><div data-p="sum"></div><div class="mlnew"></div><div class="chips mlu" data-p="presets"></div><div class="chips mlu" data-p="usual"></div><div class="mll"></div><div data-p="end"></div></div>`;
  const at = () => (day && day < Dt.today() ? day : Dt.today()), was = {}, list = $('.mll', el), nav = $('.mlnav', el), nodes = new Map();
  const put = (n, html) => { if (was[n] !== html) { was[n] = html; $(`[data-p=${n}]`, el).innerHTML = html; } };

  const draft = Food.draft();
  writer($('.mlnew', el), { ...draft, label: 'What you ate', hint: 'What did you eat? Roughly is fine. Or paste a link and say what it weighed.', send: 'Count it', none: 'Say what you ate, or add a photo.',
    extra: `<button type="button" class="ghostb" data-hand>By hand</button>`, keep: Food.setDraft,
    onSend: (text, photos) => Food.add({ text, photos, date: at(), at: at() == Dt.today() ? nowAt() : null }) });

  const draw = () => {
    const d = at(), here = Food.here(d), ms = Food.on(d), t = total(ms.flatMap(m => m.items || [])), bad = Food.trouble(), setup = bad == 'setup', key = ms.concat(Food.on(Dt.today())).map(Food.status).find(s => s?.key);
    $('b', nav).textContent = D.rel(d); $('[data-go="1"]', nav).disabled = d == Dt.today(); $('[data-now]', nav).hidden = d == Dt.today();
    el.classList.toggle('off', setup); el.classList.toggle('past', d != Dt.today());
    put('help', setup ? STEPS.setup() : key ? STEPS.key(key.code == 'bad_key') : '');
    if (setup) return sql();
    put('sum', here ? sum(t) : ''); rows(here ? ms : []);
    const ps = Food.presets(); put('presets', here ? ps.map(p => `<button type="button" class="chip mlpre" data-meal-preset="${p.id}"><span>${ic('plus')}${esc(p.name)}</span><small>${num(total(p.items).kcal)} kcal, ${num(total(p.items).protein)} g protein</small></button>`).join('') + `<button type="button" class="chip mlpre new" data-presets><span>${ps.length ? 'Edit presets' : `${ic('plus')}Make a preset`}</span>${ps.length ? '' : '<small>A meal to add in one tap</small>'}</button>` : '');
    put('usual', d == Dt.today() ? Food.usual(nowAt()).map(m => `<button type="button" class="chip" data-again="${m.id}">${esc(m.name)}<small>${num(m.kcal)} kcal</small></button>`).join('') : '');
    put('end', !here ? `<p class="mut small">${navigator.onLine ? 'Getting that day…' : 'That day isn’t on this device. It shows once there’s a signal.'}</p>` : bad ? `<p class="mut small">Couldn’t load: ${esc(bad)}</p>` : '');
  };
  // Against a range: how far to go, that it's in there, or how far past it
  const sum = t => {
    const g = Fuel.aim(at()), td = at() == Dt.today(), any = Fuel.MAIN.some(k => g[k]), [lo, hi] = g.kcal || [], k = t.kcal;
    const say = !g.kcal ? (any ? 'Goals' : 'Set a goal') : lo == hi ? `${k > hi ? `${num(k - hi)} over` : `${num(hi - k)} ${td ? 'left of' : 'under'}`} ${num(hi)}` : k < lo ? `${span([lo - k, hi - k])} ${td ? 'left' : 'under'}` : k <= hi ? 'In your range' : `${num(k - hi)} over`;
    const why = g.plan && `<p class="mlwhy"><span><b>${td ? 'Today' : D.rel(at())}: ${span(g.kcal)} kcal</b> for ${g.ws.length ? esc(g.ws.map(W.title).join(' and ')) : 'a day without training'}. Lower end at 5k steps or fewer, upper end at 10k.</span><a class="lnk" href="#workout/program/p/${g.plan.id}">${esc(g.plan.name)}</a></p>`;
    return `<div class="mld"><div class="mlt"><b>${num(k)}</b><span>kcal</span><button type="button" class="lnk" data-goals>${say}</button></div>${split(t, hi || k || 1)}${hi > lo ? `<span class="mlz" aria-hidden="true"><i style="left:${lo / hi * 100}%"></i></span>` : ''}</div>
<div class="mlm">${MACROS.map(k => `<div style="--c:var(--${k})"><span>${dot(k)}${NAMES[k]}</span><b>${num(t[k])}<small> ${g[k] && g[k][0] == g[k][1] ? `of ${span(g[k])} g` : 'g'}</small></b>${g[k]?.[0] < g[k]?.[1] ? `<small>of ${span(g[k])}</small>` : ''}${g[k] ? `<span class="pbar"><i style="width:${Math.min(100, t[k] / (g[k][1] || 1) * 100)}%"></i>${g[k][1] > g[k][0] ? `<u style="left:${g[k][0] / g[k][1] * 100}%"></u>` : ''}</span>` : ''}</div>`).join('')}</div>${why || ''}`;
  };
  const row = m => {
    const s = Food.status(m), n = m.items?.length, sub = s?.doing ? `<span class="loading">${esc(s.doing)}…</span>` : s?.wait ? `<span>${esc(s.wait)}</span>` : s?.code ? `<span class="late">${esc(s.key ? 'Waiting for Claude’s key' : s.text)}</span>`
      : n ? MACROS.map(k => `<span>${num(m[k])} ${k}</span>`).join('') : m.items ? `<span><em>Claude asks:</em> ${esc(m.note)}</span>` : '<span>Not counted yet</span>';
    return `${m.photos.length ? `<img class="mlp" data-pic="${m.photos[0]}" alt="">` : ''}<button type="button" class="todob" data-meal="${m.id}"><b>${esc(called(m))}</b><span class="meta">${sub}</span></button>${n && !s ? `<span class="mlk"><b>${m.items.some(x => x.guess) ? '<i aria-label="about">~</i>' : ''}${num(m.kcal)}<small> kcal</small></b><small>${clock(m.at)}</small></span>`
      : s?.open || s?.code && !s.key ? `<button type="button" class="sm" data-try="${m.id}">${s.open ? 'Count it' : 'Try again'}</button>` : s ? '' : `<span class="mlk"><small>${clock(m.at)}</small></span>`}`;
  };
  // Row by row, so that a photo that's there stays there
  const rows = ms => {
    for (const [id, x] of nodes) if (!ms.some(m => m.id == id)) { x.n.remove(); nodes.delete(id); }
    ms.forEach((m, i) => {
      let x = nodes.get(m.id); if (!x) nodes.set(m.id, x = { n: Object.assign(document.createElement('div'), { className: 'todo mlr' }) }); const h = row(m);
      if (x.h !== h) { const old = $('img', x.n); x.n.innerHTML = x.h = h; const img = $('img', x.n); if (old && img?.dataset.pic == old.dataset.pic) img.replaceWith(old); Pics.fill(x.n); }
      if (list.children[i] != x.n) list.insertBefore(x.n, list.children[i] || null);
    });
  };

  const go = d => { day = d == Dt.today() ? null : d; try { history.replaceState(history.state, '', '#workout/body' + (day ? '/' + day : '')); } catch (e) { /* too often for Safari */ } draw(); Food.look(at()); };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'), x = b?.dataset; if (!b) return;
    if (x.go) go(Dt.addDays(at(), +x.go));
    else if ('now' in x) go(Dt.today());
    else if ('goals' in x) { const p = Fuel.planOn(at()); if (p?.food) fuelSheet(p); else goalSheet(p); }
    else if (x.mealPreset) again(Food.preset(x.mealPreset), at());
    else if ('presets' in x) { if (Food.presets().length) presetSheet(); else mealSheet(null, {}, true); }
    else if ('hand' in x) mealSheet(null, { date: at(), at: at() == Dt.today() ? nowAt() : null });
    else if (x.meal) mealSheet(x.meal);
    else if (x.try) Food.again(x.try);
    else if (x.again) again(Food.byId(x.again));
    else if ('sql' in x) navigator.clipboard.writeText(sql.text).then(() => toast('Copied'), () => toast('Copying didn’t work. It’s the file supabase/010_food.sql in the repo.'));
    else if ('retry' in x) { b.disabled = true; Food.refresh().then(() => { b.disabled = false; if (Food.trouble() == 'setup') toast('The tables aren’t there yet.'); }); }
  });
  draw(); Food.look(at());
  const off = Food.onChange(() => afterPress(() => (el.isConnected ? draw() : gone())));
  const offW = W.onChange(() => (el.isConnected ? draw() : offW()));   // the goal goes by the day's workouts
  let missing = 0; const gone = () => { if (++missing > 3) off(); };   // Body takes it out for a moment when it redraws itself
  return { el, go, draw };
}
const again = (m, d = Dt.today()) => { if (!m) return; const x = Food.eatAgain(m, d, d == Dt.today() ? nowAt() : null); toast(`${m.name} added`, ['Undo', () => Food.remove(x.id)]); };

// What still has to be set up, and by whom it can be: only the owner of Supabase and Cloudflare
const STEPS = {
  setup: () => `<div class="card pad"><p class="mlh"><b>One step first</b></p><p class="mut">The food log needs its tables. Copy the SQL, open a ${link(`https://supabase.com/dashboard/project/${new URL(SUPABASE_URL).hostname.split('.')[0]}/sql/new`, 'new query in Supabase')}, paste it in and press Run. Then come back here.</p><div class="acts"><button type="button" class="p" data-sql>Copy the SQL</button><button type="button" data-retry>I ran it</button></div></div>`,
  key: bad => `<div class="card pad"><p class="mlh"><b>${bad ? 'Claude doesn’t accept the key' : 'One step left: a key for Claude'}</b></p><p class="mut">${bad ? 'It may have run out, or not have been copied whole. ' : ''}What you add is kept, and gets counted as soon as ${bad ? 'a new one' : 'the key'} is there.</p><ol class="steps"><li>Make one in the ${link('https://platform.claude.com/keys/api-keys', 'Claude Console')} and copy it. Let it expire <b>Never</b>, and pick your workspace as its scope, not Organization.</li><li>In ${link('https://dash.cloudflare.com/?to=/:account/workers-and-pages', 'Cloudflare')}, open <b>hub</b>, then Settings, then Variables and Secrets, ${bad ? 'and edit <code>ANTHROPIC_API_KEY</code>.</li><li>Put the new key in as its value' : 'and press Add.</li><li>Type <b>Secret</b>, name <code>ANTHROPIC_API_KEY</code> <button type="button" class="sm" data-copy="ANTHROPIC_API_KEY">Copy</button>, and the key as its value'}. Press Deploy.</li></ol><div class="acts"><button type="button" class="p" data-retry>${bad ? 'I changed it' : 'I added it'}</button></div></div>`,
};
// (fetched before it's asked for: Safari only lets a press copy what's there already)
const sql = () => { sql.text ??= ''; if (!sql.text) fetch('supabase/010_food.sql').then(r => (r.ok ? r.text() : '')).then(t => { sql.text = t; }).catch(() => {}); };

// ---------- the box to write in, with photos ----------
function writer(el, o) {
  const x = { text: o.text || '', photos: [...(o.photos || [])] }; let coming = 0;
  el.innerHTML = `<textarea rows="2" aria-label="${o.label}" placeholder="${esc(o.hint)}">${esc(x.text)}</textarea><div class="mlph"></div>
<div class="mla"><label class="btn"><input class="vh" type="file" accept="image/*" multiple>${ic('camera')}Photo</label>${o.extra || ''}<button type="button" class="${o.quiet ? '' : 'p'}" data-send>${o.send}</button></div>`;
  const box = $('textarea', el), ph = $('.mlph', el), file = $('input', el), keep = () => o.keep?.({ ...x });
  const grow = () => { box.style.height = 'auto'; if (box.scrollHeight) box.style.height = `${Math.min(240, box.scrollHeight + 2)}px`; };
  const pics = () => { ph.innerHTML = x.photos.map(id => `<span><img data-pic="${id}" alt="A photo of it"><button type="button" data-less="${id}" aria-label="Take this photo out">${ic('x')}</button></span>`).join('') + '<span class="loading"></span>'.repeat(coming); Pics.fill(ph); };
  async function take(files) {
    const l = [...files].filter(f => /^image\//.test(f.type) || /\.(hei[cf]|jpe?g|png|webp)$/i.test(f.name)), room = 6 - x.photos.length - coming;
    if (l.length > room) toast('Six photos at most for one meal.');
    for (const f of l.slice(0, room)) { coming++; pics(); try { x.photos.push(await Pics.add(f)); keep(); } catch (e) { toast(e.message); } coming--; pics(); }
  }
  const send = () => {
    if (coming) return toast('One moment, a photo is still being read.');
    if (o.none && !x.text.trim() && !x.photos.length) { box.focus(); return toast(o.none); }
    const { text, photos } = x; x.text = box.value = ''; x.photos = []; pics(); grow(); keep(); o.onSend(text.trim(), photos);
  };
  box.addEventListener('input', () => { x.text = box.value; grow(); keep(); });
  box.addEventListener('keydown', e => { if (e.key == 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  box.addEventListener('paste', e => { if (e.clipboardData?.files.length) { e.preventDefault(); take(e.clipboardData.files); } });
  el.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  el.addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); take(e.dataTransfer.files); } });
  file.addEventListener('change', () => { take(file.files); file.value = ''; });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('send' in b.dataset) send();
    else if (b.dataset.less) { x.photos = x.photos.filter(p => p != b.dataset.less); Pics.drop([b.dataset.less]); pics(); keep(); }
  });
  pics(); requestAnimationFrame(grow);
  return { send, full: () => !!(x.text.trim() || x.photos.length || coming), coming: () => coming };
}

// ---------- one meal ----------
// Everything in it can be put right: an amount (the rest follows), a number, a food, or by telling Claude, who then counts it again.
const wide = v => `calc(${Math.max(3, String(v).length)}ch + 24px)`;   // a box as wide as its number
const blank = () => ({ id: crypto.randomUUID().slice(0, 8), name: '', qty: 1, unit: 'serving', per: 1, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, guess: false });
const looks = m => JSON.stringify([m.run, m.name, m.items, m.photos, m.said, m.note, m.date, m.at]);
// `pre`: the same form for a preset, which has no day, no photos and nothing to count
function mealSheet(id, start, pre) {
  let box, was = id ? structuredClone(pre ? { said: '', photos: [], sources: [], ...Food.preset(id) } : Food.byId(id)) : null, m = was ? structuredClone(was) : { name: '', said: '', note: '', photos: [], sources: [], items: [blank()], ...start }, open = was ? null : m.items[0].id, touched = false, more = false;
  // What was changed here goes into the meal
  const keep = () => {
    if (more) {
      const now = x => x.value != x.defaultValue;
      if (now(f.d) && Dt.isDate(f.d.value)) m.date = f.d.value; if (now(f.t)) m.at = f.t.value || null;
      if (f.n && now(f.n) && f.n.value.trim()) { m.name = f.n.value.trim(); touched = true; }
    }
    if (pre) { const n = f.pn.value.trim(); if (n != m.name) { m.name = n; touched = true; } }
    const l = (m.items || []).filter(x => x.name || PARTS.some(k => x[k]));
    if ((!was || pre) && !l.length) { toast('Fill in what it was, or its numbers.'); return false; }
    for (const x of l) { x.name ||= 'Food'; if (!x.kcal) x.kcal = tidy(x.protein * 4 + x.carbs * 4 + x.fat * 9); }
    if (l.length || m.items?.length) m.items = l; if (!m.name && l.length) m.name = l.map(x => x.name).slice(0, 3).join(', ');
    if (!was || touched || looks(m) != looks(was)) pre ? Food.savePreset(m) : Food.save(m, was);
  };
  const f = sheet(pre ? (was ? 'Edit preset' : 'New preset') : was ? called(m) : 'Enter it yourself', (pre ? `<label class="fl">Name<input class="t" name="pn" value="${esc(m.name)}" placeholder="My usual breakfast"${was ? '' : ' data-first'}></label>` : '') + '<div data-in></div><div class="mlw" data-w></div><div class="mlend" data-end></div>', () => {
    if (!box?.full()) return keep();
    box.send(); return !box.coming();   // something was typed for Claude and not sent off: that's what Save is for, then
  });
  const inn = $('[data-in]', f), end = $('[data-end]', f), w = $('[data-w]', f), of = x => m.items.find(y => y.id == x.closest('[data-f]').dataset.f);
  const draw = () => {
    const l = m.items || [], src = (m.sources || []).filter(x => /^https?:/i.test(x.url));
    inn.innerHTML = `<p class="shsub">${pre ? 'Put in the amount you usually have. You can still change it each time.' : was ? `${D.rel(m.date)}${m.at ? `, ${clock(m.at)}` : ''}` : 'For the amount you had. Leave out what you don’t know.'}</p>
${m.photos.length ? `<div class="mlph">${m.photos.map(p => `<button type="button" data-zoom="${p}" aria-label="Look at the photo"><img data-pic="${p}" alt=""></button>`).join('')}</div>` : ''}${m.said && m.said.toLowerCase() != called(m).toLowerCase() ? `<p class="mls">“${linked(m.said)}”</p>` : ''}<div class="mlhow" data-how></div>
${l.length ? `${was ? `<div class="mlfig">${PARTS.map(k => `<div><b data-t="${k}"></b><span>${k == 'kcal' ? 'kcal' : `${k == 'fiber' ? '' : dot(k)}${NAMES[k]}`}</span></div>`).join('')}</div><div data-split></div>` : ''}
<div class="mlt5${was ? '' : ' new'}">${was ? `<div class="mlth"><span>Food</span><span>kcal</span>${MACROS.map(k => `<span>${NAMES[k]}</span>`).join('')}<span></span></div>` : ''}${l.map(line).join('')}</div>` : ''}
${l.length || !was ? `<button type="button" class="lnk mladd" data-add>${ic('plus')}${was ? 'Add a food' : 'Another food'}</button>` : ''}
${l.length && m.note ? `<p class="innote">${esc(m.note)}</p>` : ''}${src.length ? `<p class="mls">Numbers from ${src.map(x => link(x.url)).filter((x, i, a) => a.indexOf(x) == i).join(', ')}</p>` : ''}`;
    Pics.fill(inn); sums(); how();
  };
  const line = x => {
    const o = open == x.id;
    return `<div class="mlf${o ? ' open' : ''}" data-f="${x.id}">${was ? `<span class="mln"><b>${esc(x.name || 'New food')}</b><span class="mlq">${x.guess ? 'about ' : ''}<input data-q inputmode="decimal" value="${+x.qty}" style="width:${wide(+x.qty)}" aria-label="How much: ${esc(x.name)}"><span>${esc(x.unit)}</span></span></span>${['kcal', ...MACROS].map(k => `<span data-v="${k}"></span>`).join('')}<button type="button" class="icb" data-edit aria-expanded="${o}" aria-label="Change ${esc(x.name || 'this food')}">${ic('more')}</button>` : ''}
${o || !was ? `<div class="mle"><label class="w">Food<input data-e="name" value="${esc(x.name)}" placeholder="What it was"${!was && !pre ? ' data-first' : ''}></label>${was ? `<label>Unit<input data-e="unit" value="${esc(x.unit)}"></label>` : ''}${PARTS.map(k => `<label>${NAMES[k]}<input data-e="${k}" inputmode="decimal" value="${x[k] || x.name && was ? +eaten(x, k).toFixed(k == 'kcal' ? 0 : 1) : ''}" placeholder="${k == 'kcal' ? 'kcal' : 'g'}"></label>`).join('')}${m.items.length > 1 || was ? `<button type="button" class="lnk w" data-rm>Take it out</button>` : ''}</div>` : ''}</div>`;
  };
  const sums = () => {
    const t = total(m.items || []); $$('[data-t]', inn).forEach(x => { x.textContent = num(t[x.dataset.t]); });
    $$('[data-v]', inn).forEach(x => { x.textContent = num(eaten(of(x), x.dataset.v)); }); const s = $('[data-split]', inn); if (s) s.innerHTML = split(t, t.kcal || 1);
  };
  // how far the count is, and what stands in its way
  const how = () => {
    if (pre) return; const s = was && Food.status(was), h = $('[data-how]', inn), asks = m.items && !m.items.length, n = m.items?.length, on = s?.doing || s?.wait;
    h.innerHTML = on ? `<p class="innote"><span class="${s.doing ? 'loading' : ''}">${esc(on)}${s.doing ? '…' : '.'}</span></p>` : s?.code ? `<p class="warn">${esc(s.text)}${s.code == 'no_credit' ? ` ${link('https://platform.claude.com/spending/billing', 'Add some')}, then try again.` : ''}</p><div class="acts"><button type="button" data-try>Try again</button>${n ? '' : '<button type="button" data-add>Enter it yourself</button>'}</div>`
      : s?.open ? '<div class="acts"><button type="button" class="p" data-try>Count it</button><button type="button" data-add>Enter it yourself</button></div>' : asks ? `<p class="innote"><b>Claude asks:</b> ${esc(m.note)}</p><div class="acts"><button type="button" data-add>Enter it yourself</button></div>` : '';
    if (!was) return;
    w.hidden = !!on; $('textarea', w).placeholder = asks ? 'Your answer' : n ? 'Something to put right or to add? “The rice was 150 g, and no cheese.”' : 'Something to add?';
    const b = $('[data-send]', w); b.textContent = n ? 'Count again' : 'Count it'; b.className = asks ? 'p' : '';
    $('[data-more]', end).textContent = n ? 'Name, day and time' : 'Day and time'; $('[data-again]', end).hidden = $('[data-keep]', end).hidden = !n;
  };
  if (was && pre) end.innerHTML = `<div class="more2"><button type="button" class="sm danger" data-del>${ic('trash')}Delete</button></div>`;
  else if (was) {
    box = writer(w, { label: 'Something to put right or to add', hint: '', send: 'Count again', quiet: true, none: 'Say what’s different, or add a photo.', onSend: (text, photos) => {
      keep(); Food.tell(id, text, photos); was = structuredClone(Food.byId(id)); m = structuredClone(was); touched = false; open = null; draw(); $('.sheet', f.parentNode)?.scrollTo({ top: 0, behavior: 'smooth' });
    } });
    end.innerHTML = `<button type="button" class="fold" data-more aria-expanded="false"></button><div data-mo></div><div class="more2"><button type="button" class="sm" data-again>${ic('repeat')}Eat it again</button><button type="button" class="sm" data-keep>${ic('plus')}Keep as a preset</button><button type="button" class="sm danger" data-del>${ic('trash')}Delete</button></div>`;
  }
  f.addEventListener('input', e => {
    const x = e.target, D2 = x.dataset; if (!('q' in D2) && !D2.e) return; const y = of(x); touched = true;
    if ('q' in D2) { y.qty = read(x.value); y.guess = false; x.style.width = wide(x.value); }
    else if (D2.e == 'name' || D2.e == 'unit') y[D2.e] = x.value.trim();
    else { for (const k of PARTS) y[k] = tidy(eaten(y, k)); y.qty ||= 1; y.per = y.qty; y[D2.e] = read(x.value); }   // the numbers are for what was eaten
    sums();
  });
  f.addEventListener('keydown', e => { if (e.key == 'Enter' && e.target.matches('input[data-q],input[data-e]')) { e.preventDefault(); e.target.blur(); } });
  f.addEventListener('focusin', e => { if (e.target.matches('input[data-q],input[data-e]:not([data-e=name])')) e.target.select(); });
  f.addEventListener('click', e => {
    const b = e.target.closest('button'), x = b?.dataset; if (!b) return; const close = () => $('[data-x]', f).click();
    if ('edit' in x) { const y = of(b); open = open == y.id ? null : y.id; draw(); if (open) $(`[data-f="${y.id}"] [data-e=${y.name ? 'kcal' : 'name'}]`, inn)?.focus(); }
    else if ('add' in x) { const y = blank(); (m.items ||= []).push(y); open = y.id; touched = true; draw(); $(`[data-f="${y.id}"] [data-e=name]`, inn)?.focus(); }
    else if ('rm' in x) { const y = of(b); m.items = m.items.filter(z => z != y); touched = true; open = null; draw(); }
    else if (x.zoom) { if (Pics.url(x.zoom)) lightbox(Pics.url(x.zoom)); }
    else if ('try' in x) Food.again(id);
    else if ('more' in x) { more = !more; b.setAttribute('aria-expanded', more); $('[data-mo]', end).innerHTML = more ? `${m.items?.length ? `<label class="fl">Name<input class="t" name="n" value="${esc(m.name)}"></label>` : ''}<div class="two"><label class="fl">Day<input class="t" type="date" name="d" value="${m.date}" max="${Dt.today()}"></label><label class="fl">Time<input class="t" type="time" name="t" value="${m.at || ''}"></label></div>` : ''; }
    else if ('again' in x) { close(); again(was); }
    else if ('keep' in x) {
      const l = m.items.filter(y => y.name || PARTS.some(k => y[k])), name = (more && f.n?.value.trim()) || m.name, had = Food.presets().find(p => p.name.toLowerCase() == name.toLowerCase());
      if (l.length) toast(had ? `Preset ${name} updated` : `${name} is a preset now`, ['Undo', Food.savePreset({ id: had?.id, name, items: l, note: m.note })]);
    }
    else if ('del' in x) { close(); toast('Deleted', ['Undo', pre ? Food.removePreset(id) : Food.remove(id)]); }
  });
  // What comes in while it's open shows, unless something was changed here: then the two are put together when it's saved
  const sync = () => {
    const now = Food.byId(id); if (!now) return $('[data-x]', f).click();
    if (!touched && looks(now) != looks(was)) { was = structuredClone(now); m = structuredClone(now); $('h2', f).textContent = called(m); draw(); } else how();
  };
  const off = Food.onChange(() => afterPress(() => { if (!f.isConnected) off(); else if (was && !pre) sync(); }));
  draw(); if (was && !pre) { f.tabIndex = -1; f.focus(); }   // to look at first, so no box is opened for typing
}

// ---------- presets ----------
function presetSheet() {
  const f = sheet('Presets', `<div class="mlps">${Food.presets().map(p => { const t = total(p.items); return `<button type="button" class="todob" data-p="${p.id}"><b>${esc(p.name)}</b><span class="meta"><span>${num(t.kcal)} kcal</span>${MACROS.map(k => `<span>${num(t[k])} ${k}</span>`).join('')}</span></button>`; }).join('')}</div>`, () => { mealSheet(null, {}, true); }, 'New preset');
  $('.actions [data-x]', f).textContent = 'Done';
  f.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { $('[data-x]', f).click(); mealSheet(b.dataset.p, null, true); } });
}

// ---------- goals ----------
// the plan the day belongs to can have its own goals: `plan` offers that
function goalSheet(plan) {
  const g = Food.goals(), f = sheet('What to aim for in a day', `<p class="mut small" style="margin:0 0 4px">Fill in what you want to keep an eye on. All of it is optional.</p>${plan ? `<p class="innote">Or let ${esc(plan.name)} set it: a range that grows with each day’s training. <button type="button" class="lnk" data-plan-food>Set it up</button></p>` : ''}<div class="two mlgo">${['kcal', ...MACROS].map(k => `<label class="fl">${NAMES[k]} <small>${k == 'kcal' ? 'kcal' : 'grams'}</small><input class="t" name="${k}" inputmode="numeric" value="${g[k] || ''}"></label>`).join('')}</div><p class="innote" data-adds hidden></p>`, () => {
    Food.setGoals(Object.fromEntries(['kcal', ...MACROS].map(k => [k, Math.round(read(f[k].value))]).filter(x => x[1])));
  });
  const adds = () => { const [p, c, t] = MACROS.map(k => read(f[k].value)), n = Math.round((p * 4 + c * 4 + t * 9) / 10) * 10, x = $('[data-adds]', f); x.hidden = !(p && c && t); x.textContent = `These macros add up to about ${num(n)} kcal.`; };
  f.addEventListener('input', adds); adds();
  f.addEventListener('click', e => { if (e.target.closest('[data-plan-food]')) { $('[data-x]', f).click(); fuelSheet(plan); } });
}
// A plan's own goals (fuel.js): the ranges for a day without training. A new one starts from the plan before it
export function fuelSheet(plan, after = () => {}) {
  const had = plan.food, before = P.plans('me').filter(p => p.food && p.id != plan.id).sort((a, b) => Math.abs(D.daysBetween(a.start, plan.start)) - Math.abs(D.daysBetween(b.start, plan.start)))[0], lb = Math.round([...Body.days()].reverse().find(x => x.weight != null)?.weight || 0) || '', g = had || (before && { ...before.food, lb: lb || before.food.lb }) || { lb };
  const ROWS = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['fat', 'Fat', 'g']];
  const f = sheet('Eating goals', `<p class="shsub">${esc(plan.name)}. Ranges for a day without training. Each workout in the calendar adds what it burns, mostly as carbs.</p>${ROWS.map(([k, n, u]) => `<div class="fl mlrg"><span>${n} <small>${u}</small></span><input class="t" name="${k}0" inputmode="numeric" value="${g[k]?.[0] ?? ''}" aria-label="${n}, from"><span>to</span><input class="t" name="${k}1" inputmode="numeric" value="${g[k]?.[1] ?? ''}" aria-label="${n}, up to"></div>`).join('')}
<div class="fl mlrg one"><span>Body weight <small>lb</small></span><input class="t" name="lb" inputmode="decimal" value="${g.lb || ''}" aria-label="Body weight in pounds"></div><p class="innote" data-adds></p><label class="fl">Notes<textarea name="note" rows="2">${esc(g.note || '')}</textarea></label>${had ? '<label class="fl delchk"><input type="checkbox" name="del"> Take the eating goals out of this plan</label>' : ''}`, () => {
    if (f.del?.checked) { Fuel.setFood(plan, null); toast('Taken out', ['Undo', () => { Fuel.setFood(plan, had); after(); }]); return after(); }
    const v = now(); if (!v) { toast('Fill in the calories, protein, fat and your weight.'); return false; }
    if (v.kcal[0] < mids(v)) { toast('The protein and fat are more than those calories.'); return false; }
    Fuel.setFood(plan, v); after();
  });
  const mids = v => (v.protein[0] + v.protein[1]) * 2 + (v.fat[0] + v.fat[1]) * 4.5;
  const now = () => { const v = Object.fromEntries(ROWS.map(([k]) => { const l = [0, 1].map(i => Math.round(read(f[k + i].value))); return [k, l.map(x => x || l[0] || l[1]).sort((a, b) => a - b)]; })), w = read(f.lb.value); return w && ROWS.every(([k]) => v[k][0]) ? { ...v, lb: w, ...(f.note.value.trim() && { note: f.note.value.trim() }) } : null; };
  const adds = () => { const v = now(), x = $('[data-adds]', f); x.hidden = !v || v.kcal[0] < mids(v); if (!x.hidden) x.textContent = `That leaves ${span(Fuel.reckon(v, []).carbs)} g of carbs on a day without training.`; };
  f.addEventListener('input', adds); adds();
}
