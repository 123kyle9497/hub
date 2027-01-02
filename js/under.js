// A to-do of your own, and what's under it: steps, or things from anywhere in the app. The to-do is then what gets the time
// (or just the day), and what's under it is done along with it. Family worship, say, with the reading and the catechism in it.
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import { cache } from './db.js';
import { merge, same } from './state.js';
import { $$, esc, sheet, toast, cap } from './util.js';
import { ic } from './icons.js';
import { paint, repFields, bindRep, readRep, fullRep, lenField, readLen, planSheet } from './plansheet.js';

const where = t => (t.sec ? 'sec:' + t.sec : t.area || '');
const whereField = v => `<label class="fl">Where<select name="where"><optgroup label="My own"><option value="">Personal</option>${D.areas().map(a => `<option value="${esc(a.id)}"${a.id == v ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup><optgroup label="Sections">${['worship', 'study', 'budget', 'workout', 'journal'].map(k => `<option value="sec:${k}"${v == 'sec:' + k ? ' selected' : ''}>${So.SEC[k].name}</option>`).join('')}</optgroup></select></label>`;

// Change a to-do, or make a new one (id null, with `pre` filled in already)
export function taskSheet(id, after = () => {}, pre = {}) {
  const old = id ? D.taskById(id) : null; if (id && !old) return;
  const t = old || pre, r = !!old?.rep && !!D.dayOf(old), up = r ? So.resolve('my:' + id)?.when : null, day = t.date ? up || t.date : '', due = !t.date && r ? up : t.due || '';
  const sub = structuredClone(t.sub || []); let list = D.refsOf({ ...t, sub }), q = '', take = true;   // in order: keys, and s:<step>
  // (as it was when this opened: another device can change it meanwhile, so only what's changed here is saved, over what it says by then)
  const was = structuredClone(old || {}), list0 = [...list], needs = So.needs({ ...t, refs: list });
  // a repeating one ticks its steps for the day it's on next (or shows); the ticks are kept for that day only
  const sd = r ? up || D.dayOf(old) : null, tk = Object.fromEntries(sub.map(s => [s.id, sd ? D.stepDone(old, s, sd) : !!s.done]));
  const f = sheet(old ? 'To-do' : pre.head || 'New to-do', `<label class="fl">What<input class="t" name="title" value="${esc(t.title || '')}" required autocomplete="off" placeholder="${esc(pre.hint || '')}"></label>
<div class="fl"><span class="undh">Steps<small data-undc></small></span><div class="und" data-und></div><div class="undadd">${ic('plus')}<input name="step" placeholder="Add a step, or find something" autocomplete="off" autocapitalize="sentences" enterkeyhint="enter" aria-label="Add a step, or find something to put under it"><button type="button" class="sm" data-us hidden>Add</button></div><div class="undq" data-undq></div></div>
<div data-take></div>
<div class="two"><label class="fl"><span data-dayl>Day</span><input class="t" type="date" name="date" value="${day || ''}"></label><label class="fl">Deadline<input class="t" type="date" name="due" value="${due || ''}"></label></div>
<div class="fl">On its day<div class="segs" role="radiogroup" aria-label="On its day"><label><input type="radio" name="plan" value="0"${needs ? '' : ' checked'}><span>${ic('sun')}Any time</span></label><label><input type="radio" name="plan" value="1"${needs ? ' checked' : ''}><span>${ic('clock')}Give it a time</span></label></div><small class="undn" data-plann></small></div>
${repFields(t.rep, { year: true })}
<div class="two">${whereField(where(t))}${lenField(t.est)}</div>
<div class="fl">Priority<div class="picks">${[['', 'None'], [1, 'High'], [2, 'Medium'], [3, 'Low']].map(([v, n]) => `<label><input type="radio" name="pri" value="${v}"${(t.pri || '') == v ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
<label class="fl">Notes<textarea name="notes" rows="3">${esc(t.notes || '')}</textarea></label>
<label class="check"><input type="checkbox" name="some"${t.some ? ' checked' : ''}> Someday: keep it off the list to plan</label>
${old ? '<label class="fl delchk"><input type="checkbox" name="del"> Delete this to-do</label>' : ''}`, () => {
    if (f.del?.checked) { D.removeTask(id); toast('Deleted.', ['Undo', () => { D.undo(); after(); }]); after(); return; }
    const title = f.title.value.trim(); if (!title) return false;
    addStep();
    const date = Dt.isDate(f.date.value) ? f.date.value : null, dl = Dt.isDate(f.due.value) ? f.due.value : null, stay = date == (day || null) && dl == (due || null), rep = readRep(f, date || dl || Dt.today(), stay ? was.rep : null), est = readLen(f), plan = +f.querySelector('[name=plan]:checked').value, own = plan === was.plan ? plan : plan == +auto() ? null : plan, w = f.where.value, x = take && inh();
    let me = old && D.taskById(id);
    D.change(old ? 'To-do changed' : 'Added to your list', p => {
      if (!me) { me = old ? structuredClone(was) : { id: D.uid(), at: Date.now(), done: false }; p.tasks.push(me); }
      const rule = structuredClone(me.rep), set = (k, v) => { v = v === '' ? null : v ?? null; if (old && v === (was[k] ?? null)) return; if (v == null) delete me[k]; else me[k] = v; };
      // a new rule starts on the first of its days; the same rule with another date only moves the next one
      const other = !same(rep, fullRep(was.rep, day || due || Dt.today()));
      if (!old || !stay || other || (rep && !D.dayOf(me))) {
        let d = date || (rep ? dl || Dt.today() : null), k = date || !dl ? 'date' : 'due';
        if (rep?.f == 'week' && rep.days?.length && (other || !old)) while (!rep.days.includes(D.dow(d))) d = Dt.addDays(d, 1);
        D.reday(me, k, d, rep); if (dl && k == 'date') me.due = dl; if (!rep && dl) me.due = dl;
      }
      const [l, st] = old ? [merge(list0, list, D.refsOf(me)), merge(was.sub || [], sub, me.sub || [])] : [list, sub];
      for (const k of l) if (!k.startsWith('s:')) D.lift(p, k, me);
      D.under(me, l, st);
      if (sd && me.rep) for (const s of me.sub || []) if (s.id in tk && tk[s.id] != D.stepDone(me, s, sd)) D.tickStep(me, s, sd, tk[s.id]);
      set('title', title); set('est', est); set('pri', +f.querySelector('[name=pri]:checked')?.value || null); set('notes', f.notes.value.trim()); set('some', f.some.checked ? 1 : null);
      set('sec', w.startsWith('sec:') ? w.slice(4) : null); set('area', w.startsWith('sec:') ? null : w);
      set('plan', own);
      if (rule && me.rep) D.rerule(p, me, rule);
      if (x) D.takeTimes(p, x, me.id, title);
    });
    after(me);
    if (!old) { const it = So.resolve('my:' + me.id), n = So.plan(it); toast(x ? `${title} took over the time it had.` : `${title} is on your list.`, n.state == 'no' && it.when ? ['Give it a time', () => planSheet('my:' + me.id)] : ['Undo', () => { D.undo(); after(); }]); }
  }, old ? 'Save' : 'Add');
  let near = false; f.step.addEventListener('focus', () => { if (!near) { near = true; draw(); } });
  const rep = () => f.rf.value, inh = () => { const l = list.filter(k => !k.startsWith('s:')); return l.length ? D.inherit(l, id, !!rep(), f.date.value) : null; };
  // one step per line, so a list pasted in becomes that many steps
  const addStep = (text = f.step.value) => { for (const v of String(text).split(/\r?\n/).map(x => x.replace(/^\s*(?:[-*•◦]|\d+[.)]|\[[ xX]?\])\s*/, '').trim()).filter(Boolean)) { const s = { id: D.uid(), t: v, done: false }; sub.push(s); tk[s.id] = false; list.push('s:' + s.id); } f.step.value = ''; };
  const add = k => { if (!list.includes(k)) list.push(k); f.step.value = ''; q = ''; draw(); };
  const draw = () => {
    f.querySelector('[data-und]').innerHTML = list.map(k => {
      const s = k.startsWith('s:') && sub.find(x => 's:' + x.id == k), it = s ? null : So.resolve(k, undefined, true), name = s ? s.t : So.nameOf(k) || 'No longer there';
      return `<div class="undr${s ? ' stp' : ''}" data-k="${esc(k)}" style="${s ? '' : k == 'wd' ? paint('workout') : it ? paint(it.sec, it.area) : ''}"><button type="button" class="grip" data-grip aria-label="Move ${esc(name)}: drag it, or use the arrow keys">${ic('grip')}</button>${s ? (!r && rep() ? '<i class="stp1"></i>' : `<input type="checkbox" data-s="${s.id}"${tk[s.id] ? ' checked' : ''} aria-label="Done: ${esc(name)}">`) + `<input class="undt" data-st="${s.id}" value="${esc(name)}" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" aria-label="Step">` : `<i class="sq"></i><b>${esc(name)}</b>`}<button type="button" class="icb" data-ux aria-label="Take out ${esc(name)}">${ic('x')}</button></div>`;
    }).join('');
    // (what's there every day is offered once you're putting things under it)
    const have = new Set(list), l = q || near || list.some(k => !k.startsWith('s:')) ? So.holdable(id, q).filter(x => !have.has(x.key)) : [], show = q ? l.slice(0, 7) : l.filter(x => x.every).slice(0, 7);
    f.querySelector('[data-undq]').innerHTML = q ? show.map(x => { const o = D.parentOf(x.key); return `<button type="button" class="compi" data-ua="${esc(x.key)}" style="${paint(x.sec, x.area)}"><i class="sq"></i><span><b>${esc(x.name)}</b><small>${esc([o && o.id != id ? `now under ${o.title}` : '', x.sub || So.SEC[x.sec].name].filter(Boolean).join(' · '))}</small></span></button>`; }).join('') + `<button type="button" class="compi" data-us>${ic('plus')}<span><b>“${esc(q)}” as a step</b></span></button>`
      : show.length ? `<div class="optrow">${show.map(x => `<button type="button" class="opt" data-ua="${esc(x.key)}" style="${paint(x.sec)}"><i class="sq"></i>${esc(x.name)}</button>`).join('')}</div>` : '';
    const own = sub.filter(s => list.includes('s:' + s.id)), on = own.filter(s => tk[s.id]).length;
    f.querySelector('[data-undc]').textContent = own.length && (r || !rep()) ? `${on} of ${own.length} done${sd ? `, ${D.relShort(sd)}` : ''}` : '';
    f.querySelector('.undadd [data-us]').hidden = !f.step.value.trim();
    const x = inh(); f.querySelector('[data-take]').innerHTML = x ? `<label class="check"><input type="checkbox" name="take"${take ? ' checked' : ''}><span>Use the time these already have: <b>${x.rep ? D.repText(x.rep, x.d) : D.rel(x.d)}, ${D.range(x.at, x.at + x.len)}</b>${x.gs.length > 1 ? ` and ${x.gs.length - 1} more ${x.gs.length == 2 ? 'day' : 'days'}` : ''}</span></label>` : '';
    sync();
  };
  const sync = () => {
    f.querySelector('[data-dayl]').textContent = !rep() ? 'Day' : old?.rep ? 'Next on' : 'Starts on'; f.due.closest('.fl').hidden = !!rep() && !f.due.value;
    f.querySelector('[data-plann]').textContent = +f.querySelector('[name=plan]:checked').value ? 'It’s on the list to plan until you give it a time.' : 'It waits at the top of the day until you tick it off.';
  };
  // the choice follows what's filled in, until you make it yourself
  const auto = () => So.needs({ refs: list, est: readLen(f), date: f.date.value || (rep() && !f.due.value ? 'x' : ''), due: f.due.value });
  let chose = t.plan != null; const guess = () => { if (!chose) f.querySelector(`[name=plan][value="${+auto()}"]`).checked = true; sync(); };
  f.addEventListener('keydown', e => { if (e.target.name == 'step' && e.key == 'Enter') { e.preventDefault(); addStep(); q = ''; draw(); } if (e.target.dataset.st && e.key == 'Enter') { e.preventDefault(); e.target.blur(); } });
  f.addEventListener('paste', e => { const v = e.clipboardData?.getData('text') || ''; if (e.target.name == 'step' && /\n/.test(v.trim())) { e.preventDefault(); addStep(f.step.value + '\n' + v); q = ''; draw(); } });
  f.addEventListener('input', e => { if (e.target.name == 'step') { q = e.target.value.trim(); draw(); } if (e.target.dataset.st) { const s = sub.find(s => s.id == e.target.dataset.st), v = e.target.value.trim(); if (v) s.t = v; } });
  f.addEventListener('change', e => { const x = e.target; if (x.dataset.s) { const s = sub.find(s => s.id == x.dataset.s); tk[s.id] = x.checked; if (!sd) s.done = x.checked; draw(); }
    if (x.dataset.st) { const s = sub.find(s => s.id == x.dataset.st), v = x.value.trim(); v ? (s.t = v) : (x.value = s.t); } if (x.name == 'take') take = x.checked; if (x.name == 'plan') { chose = true; sync(); } if (['len', 'date', 'due', 'rf'].includes(x.name)) guess(); if (['rf', 'date'].includes(x.name)) draw(); });
  f.addEventListener('click', e => {
    const x = e.target.closest('[data-ux]'), a = e.target.closest('[data-ua]');
    if (x) { const k = x.closest('.undr').dataset.k; list = list.filter(y => y != k); if (k.startsWith('s:')) sub.splice(sub.findIndex(s => 's:' + s.id == k), 1); draw(); guess(); }
    if (a) { add(a.dataset.ua); guess(); if (matchMedia('(pointer:fine)').matches) f.step.focus(); }
    if (e.target.closest('[data-us]')) { addStep(); q = ''; draw(); f.step.focus(); }
  });
  sortable(f.querySelector('[data-und]'), ks => { list = ks; });
  bindRep(f, sync); draw();
  return f;
}

// Put rows in the order you want by their handle, with a mouse, a finger or the arrow keys. done(keys) gets the new order.
export function sortable(box, done) {
  const say = () => done([...box.querySelectorAll('[data-k]')].map(x => x.dataset.k));
  box.addEventListener('pointerdown', e => {
    const h = e.target.closest('[data-grip]'); if (!h || e.button) return; e.preventDefault();
    const row = h.closest('[data-k]'); let y0 = e.clientY; row.classList.add('lift'); h.setPointerCapture(e.pointerId);
    // the others make room: the row itself stays in the page, or the browser would let go of it
    const move = ev => {
      let dy = ev.clientY - y0; const a = row.previousElementSibling, z = row.nextElementSibling;
      if (a && dy < -a.offsetHeight / 2) { y0 -= a.offsetHeight; dy += a.offsetHeight; row.after(a); } else if (z && dy > z.offsetHeight / 2) { y0 += z.offsetHeight; dy -= z.offsetHeight; row.before(z); }
      row.style.transform = `translateY(${dy}px)`;
    };
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'], end = () => { h.removeEventListener('pointermove', move); for (const t of ends) h.removeEventListener(t, end); row.classList.remove('lift'); row.style.transform = ''; say(); };
    h.addEventListener('pointermove', move); for (const t of ends) h.addEventListener(t, end);
  });
  box.addEventListener('keydown', e => {
    const h = e.target.closest('[data-grip]'), n = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!h || !n) return; e.preventDefault();
    const row = h.closest('[data-k]'), o = n < 0 ? row.previousElementSibling : row.nextElementSibling; if (!o) return; n < 0 ? row.after(o) : row.before(o); say();
  });
}

// Put something under one of your to-dos, or make a new one around it. `with_`: something else that goes in there too.
export function underSheet(key, after = () => {}) {
  const name = So.nameOf(key), at = D.parentOf(key), l = D.tasks().filter(t => !t.done && !t.some && D.canHold(t.id, key) && t != at).sort((a, b) => D.isParent(b) - D.isParent(a) || !!b.rep - !!a.rep || (b.at || 0) - (a.at || 0)); let q = '';
  const f = sheet(`Put ${name} under…`, `<p class="mut">The two are then planned as one: only what’s on top needs a time, and this is done along with it.</p>
<div class="more2"><button type="button" class="sm" data-new>${ic('plus')}A new to-do around it</button>${at ? `<button type="button" class="sm" data-out>Take it out of ${esc(at.title)}</button>` : ''}</div>
${l.length > 7 ? '<input class="t undf" type="search" name="q" placeholder="Find a to-do" autocomplete="off" aria-label="Find a to-do">' : ''}<div class="complist undl" data-ul></div>`, () => {}, 'Done');
  f.querySelector('.actions .p').remove();
  const draw = () => { f.querySelector('[data-ul]').innerHTML = l.filter(t => t.title.toLowerCase().includes(q)).slice(0, 30).map(t => { const it = So.resolve('my:' + t.id), n = (t.refs || []).filter(k => !k.startsWith('s:')).map(So.nameOf); return `<button type="button" class="compi" data-to="${t.id}" style="${paint(it.sec, it.area)}"><i class="sq"></i><span><b>${esc(t.title)}</b><small>${esc([it.round ? D.repText(D.rule(t), it.when) : it.when ? cap(D.relShort(it.when)) : '', n.length ? `with ${n.join(', ')}` : ''].filter(Boolean).join(' · ') || (it.sub || 'My list'))}</small></span></button>`; }).join('') || '<p class="mut">None of your to-dos can hold it yet.</p>'; };
  const shut = () => f.closest('.sheetbg').remove();
  f.addEventListener('input', e => { if (e.target.name == 'q') { q = e.target.value.trim().toLowerCase(); draw(); } });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-to]');
    if (b) { const t = D.taskById(b.dataset.to); shut(); nest(key, t.id); after(); }
    if (e.target.closest('[data-new]')) { shut(); groupSheet([key], after); }
    if (e.target.closest('[data-out]')) { shut(); D.takeOut(key); toast(`${name} stands on its own again.`, ['Undo', () => { D.undo(); after(); }]); after(); }
  });
  draw();
}
// One onto another. Times the thing had on its own go to the to-do if that has none yet.
export function nest(key, id) {
  const t = D.taskById(id), x = D.inherit([...(t.refs || []), key], id, !!t.rep, t.date);
  D.together(() => D.change('Put under a to-do', p => { D.putUnder(key, id); if (x) D.takeTimes(p, x, id, t.title); }));
  toast(`${So.nameOf(key)} is under ${t.title}.`, ['Undo', () => D.undo()]);
}
// A new to-do around things: every day if one of them is there every day
export function groupSheet(keys, after = () => {}, pre = {}) {
  const its = keys.map(k => So.resolve(k, undefined, true)).filter(Boolean), daily = its.some(i => i.kind == 'daily'), secs = [...new Set(its.map(i => i.sec))], one = secs.length == 1 ? secs[0] : null;
  return taskSheet(null, after, { head: 'A to-do around these', refs: keys, plan: 1, ...(one && one != 'mine' ? { sec: one } : { area: its.find(i => i.area)?.area }), ...(daily ? { rep: { f: 'day', n: 1 }, date: Dt.today() } : { date: its.map(i => i.when).filter(Boolean).sort()[0] }), hint: secs[0] == 'worship' ? 'Family worship' : 'A name for all of it', ...pre });
}

// ---------- the invitation ----------
// The reading, the catechism and the confession are three things to plan each day, until they're under one to-do
const daily = () => So.dailyOn(Dt.today()).filter(x => ['rd', 'wsc', 'wcf'].includes(x.key)).map(x => x.key);
export function familyInvite() {
  const l = daily(); if (l.length < 2 || l.some(k => D.parentOf(k)) || cache.get('nofw', false)) return '';
  return `<div class="usc fwi"><i>${ic('under')}</i><p><b>Plan worship as one thing</b><span>Put ${l.map(k => (k == 'rd' ? 'Bible reading' : So.nameOf(k).toLowerCase())).join(', ').replace(/, ([^,]*)$/, ' and $1')} under one to-do, like Family worship. Then that’s all there is to plan each day.</span></p><div class="acts"><button type="button" class="p" data-fw>Set it up</button><button type="button" data-nofw>Not now</button></div></div>`;
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-fw]')) { e.preventDefault(); groupSheet(daily(), undefined, { head: 'Worship as one thing', title: 'Family worship' }); }
  if (e.target.closest('[data-nofw]')) { cache.set('nofw', true); $$('.fwi').forEach(x => { x.outerHTML = ''; }); }
});
