// Today: log what you actually did. Saves on the device first, syncs in the background.
import * as Pv from './programview.js';
import * as Pg from './program.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as X from './exercises.js';
import * as Dt from './dates.js';
import { picker } from './picker.js';
import * as T from './timer.js';
import { isCardio } from './plan.js';
import * as P from './progress.js';
import { planChip } from './plansheet.js';
import { $, esc, catDot, catColor, toast } from './util.js';

const base = '#workout/today';
const num = v => (v === null || v === undefined || v === '' ? null : +v);
const blankSet = () => ({ reps: null, weight: null, bw: false, hold: null, done: false });
const blankSeg = () => ({ dist: null, time: '', pace: '', zone: '', done: false });

// planned set -> the values to log when you did it "as planned"
const fromPlan = (p = {}) => ({ reps: num(p.reps), weight: num(p.weight), bw: !!p.bw, hold: num(p.hold), done: true });
const segFromPlan = (p = {}) => ({ dist: num(p.dist), time: p.time || '', pace: p.pace || '', zone: p.zone || '', done: true });

function rowsFor(it, w) {
  const cardio = isCardio(X.byId(it.ex));
  const plan = cardio ? it.segs || [] : (w.is_circuit ? (it.sets || []).slice(0, 1) : it.sets || []);
  it.actual ||= {};
  const key = cardio ? 'segs' : 'sets';
  const act = (it.actual[key] ||= []);
  const n = Math.max(plan.length, act.length, 1);
  while (act.length < n) act.push(cardio ? blankSeg() : blankSet());
  return { cardio, plan, act };
}
export function itemStatus(it, w) {
  if (it.status == 'skipped') return 'skipped';
  const { act } = rowsFor(it, w);
  const done = act.filter(a => a.done).length;
  return done && done == act.length ? 'done' : done ? 'partial' : '';
}

export default function today(el, [date]) {
  const d = Dt.isDate(date) ? date : Dt.today();
  const pickers = new Map();

  const draw = () => {
    T.attach();
    const ws = W.onDate(d), td = Dt.today(), mon = Dt.mondayOf(d);
    el.innerHTML = `<div class="cols"><div class="c2"><section style="order:1">${d == td || T.running() ? T.html() : ''}${(p => p && p.date == d && !W.onDate(d).length ? `<p class="mut small">⏱ ${T.fmt(p.sec * 1000)} timed. It'll be saved to the first workout you log for this day.</p>` : '')(T.pending())}</section>
${next(d)}${d == td ? `<section style="order:9"><h2>Plate calculator</h2><div class="card"><div class="row"><span>Total weight (lb)</span><input type="number" inputmode="numeric" id="pw" value="225"></div><div class="row"><span id="pr">${plates(225)}</span></div></div></section>` : ''}</div>
<div class="c1"><section style="order:2"><div class="eyebrow">${d == td ? 'Today' : d < td ? 'Logging a past day' : 'Upcoming'}</div>
<div class="calhead"><a class="btn icon" href="${base}/${Dt.addDays(d, -1)}" aria-label="Previous day">‹</a><h1 style="margin:0">${Dt.fmt(d, { weekday: 'long' })}<small class="mut">${Dt.fmt(d, { month: 'long', day: 'numeric' })}</small></h1><a class="btn icon" href="${base}/${Dt.addDays(d, 1)}" aria-label="Next day">›</a></div>
<div class="strip">${Array.from({ length: 7 }, (_, i) => Dt.addDays(mon, i)).map(x => {
      const xs = W.onDate(x);
      return `<a href="${base}/${x}" class="${x == d ? 'on' : ''}${x == td ? ' today' : ''}"><small>${Dt.fmt(x, { weekday: 'narrow' })}</small>${+x.slice(8)}<i>${xs.map(w => w.completed ? `<b class="ok" style="--c:${catColor(W.category(w))}">✓</b>` : `<b style="--c:${catColor(W.category(w))}"></b>`).join('')}</i></a>`;
    }).join('')}</div>
${ws.map(card).join('') || `<div class="card restday"><p><b>Nothing planned${d == td ? ' today' : ''}.</b><br><span class="mut">Rest, or log something you did.</span></p></div>`}
<div class="two" style="margin-top:14px">${W.who() == 'both' ? W.PEOPLE.map(([k, l]) => `<button class="wide" data-newlog="${k}">+ Log ${k == 'me' ? 'mine' : 'hers'}</button>`).join('') : `<button class="wide" data-newlog="${W.defaultPerson()}">+ Log ${ws.length ? 'another' : 'a'} workout</button>`}<a class="btn wide" style="margin:0" href="#workout/plan/day/${d}">Plan this day</a></div></section></div></div>`;
    for (const w of ws) mountPicker(w);
  };

  // what's after this day, each with its time in the planner
  const next = d => { const l = W.shown().filter(w => w.date > d && w.date >= Dt.today() && !w.completed && !Pg.isSkipped(w)).sort((a, b) => a.date.localeCompare(b.date) || (a.sort || 0) - (b.sort || 0)).slice(0, 5);
    return l.length ? `<section class="sect upn" style="order:8"><div class="shead"><h2>Coming up</h2><a class="shr" href="#workout/program">Plan</a></div><div class="card cup">${l.map(w => `<div class="row"><a href="${base}/${w.date}"><small>${Dt.fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric' })}</small><b>${catDot(W.category(w))}${esc(W.title(w))}${W.whoTag(w)}</b></a>${W.personOf(w) == 'me' ? planChip('wo:' + w.id) : ''}</div>`).join('')}</div></section>` : ''; };
  const started = w => !w.items.length || w.items.some(i => [...(i.actual?.sets || []), ...(i.actual?.segs || [])].some(a => a.done));
  let steps = [];
  const card = w => {
    steps = Pv.tracksFor(w);
    const done = w.items.filter(it => itemStatus(it, w) == 'done').length;
    return `<section class="lw${w.completed ? ' completed' : ''}" data-w="${w.id}" style="--c:${catColor(W.category(w))}">
<div class="lwh"><div><h2>${esc(W.title(w))}${W.whoTag(w)}</h2><small class="mut">${w.is_circuit ? `Circuit${w.rounds ? ` · ${w.rounds} rounds` : ''} · ` : ''}${done} of ${w.items.length} done${w.completed ? ' · Completed ✓' : ''}</small>${w.duration_sec ? `<button class="dur" data-dur aria-label="Change workout time">⏱ ${T.fmt(w.duration_sec * 1000)}</button>` : ''}${(e => e ? `<a class="evtag" href="#workout/events/e/${e.id}">⚑ ${esc(e.name)} · ${E.countdown(e.date)}</a>` : '')(w.event_id && E.byId(w.event_id))}</div><div class="lwa">${W.personOf(w) == 'me' ? planChip('wo:' + w.id) : ''}${w.completed || started(w) ? '' : `<button class="sm" data-adjust>Adjust</button><button class="sm" data-miss>${d < Dt.today() ? 'Didn’t do it' : 'Can’t make it'}</button>`}<a class="btn sm" href="#workout/plan/w/${w.id}">Edit</a></div></div>
${w.notes ? `<p class="mut plannote">${esc(w.notes)}</p>` : ''}
${w.is_circuit ? `<div class="rlog"><span>Rounds done</span><button data-rd="-1" aria-label="One fewer round">−</button><b>${w.rounds_done ?? 0}</b><button data-rd="1" aria-label="One more round">+</button>${w.rounds ? `<span class="mut">of ${w.rounds}</span>` : ''}</div>` : ''}
${w.items.map((it, i) => item(w, it, i)).join('')}
<div class="addpick" data-pick="${w.id}"></div>
<textarea data-lognote rows="2" placeholder="How did it go?">${esc(w.log_notes || '')}</textarea>
${w.completed ? `${Pv.afterLog(w)}<div class="donebar"><span>✓ Completed</span><button class="sm" data-reopen>Reopen</button></div>` : `<button class="p wide" data-finish>Finish workout</button>`}
</section>`;
  };

  const item = (w, it, i) => {
    const ex = X.byId(it.ex), { cardio, plan, act } = rowsFor(it, w), st = itemStatus(it, w);
    const planText = W.itemText(it, w);
    const rows = act.map((a, j) => {
      const p = plan[j] || {};
      if (cardio) return `<div class="ls${a.done ? ' on' : ''}" data-s="${j}"><input data-a="dist" inputmode="decimal" placeholder="${W.rng(p.dist, p.dmax) || 'mi'}" value="${a.dist ?? ''}"><span class="x">mi</span><input data-a="time" placeholder="time" value="${esc(a.time || '')}" class="tm"><input data-a="pace" placeholder="${esc(p.pace || 'pace')}" value="${esc(a.pace || '')}" class="pace"><select data-a="zone"><option value="">Z</option>${[1, 2, 3, 4, 5].map(z => `<option${a.zone == z ? ' selected' : ''}>${z}</option>`).join('')}</select><button class="chk" data-chk aria-label="Done">✓</button></div>`;
      const hold = ex?.category == 'Rehab' || p.hold || a.hold;
      return `<div class="ls${a.done ? ' on' : ''}" data-s="${j}"><span class="sn">${w.is_circuit ? 'Each' : j + 1}</span><input data-a="reps" inputmode="numeric" placeholder="${W.rng(p.reps, p.rmax) || 'reps'}" value="${a.reps ?? ''}"><span class="x">×</span><input data-a="weight" inputmode="decimal" placeholder="${p.bw ? 'BW' + (p.weight ? '+' + W.rng(p.weight, p.wmax) : '') : W.rng(p.weight, p.wmax) || 'lb'}" value="${a.weight ?? ''}">${hold ? `<input data-a="hold" inputmode="numeric" placeholder="${p.hold ? p.hold + 's' : 'sec'}" value="${a.hold ?? ''}">` : ''}<button class="chk" data-chk aria-label="Set done">✓</button></div>`;
    }).join('');
    const pr = P.records(P.sessions(W.personOf(w)).get(it.ex) || []).prs.get(w.id);
    return `<div class="li ${st}" data-i="${i}" data-it="${esc(it.id || '')}">
<div class="lih">${catDot(ex?.category)}<b>${esc(ex?.name || 'Removed exercise')}</b>${it.unplanned ? '<small class="tag">added</small>' : ''}<span class="mut pt">${esc(planText)}</span></div>
${pr ? `<div class="prb">🏆 New record! ${esc(P.prText(pr))}</div>` : ''}
${it.note ? `<p class="mut plannote">${esc(it.note)}</p>` : ''}
${st == 'skipped' ? '' : Pv.stepLine(w, it.ex, steps)}
${st == 'skipped' || w.completed ? '' : P.lastBox(P.lastTime(it.ex, d, w.id, W.personOf(w)), 'log')}
${st == 'skipped' ? '' : rows}
${st == 'skipped' || ex?.category != 'Bike' ? '' : hrRow(w, it)}
<div class="liact">${st == 'skipped' ? '' : `<button class="sm" data-all>✓ All as planned</button>`}<button class="sm" data-skip>${st == 'skipped' ? 'Undo skip' : 'Skip'}</button>${st == 'skipped' || w.is_circuit ? '' : `<button class="sm" data-addset>+ ${cardio ? 'Segment' : 'Set'}</button>`}</div>
<input class="t lnote" data-inote placeholder="Note" value="${esc(it.lognote || '')}">
</div>`;
  };

  // On a ride: the FTP (a test's result, or what the zones were set from) and heart rate, over the whole ride and over the hard parts. All optional.
  const hrRow = (w, it) => {
    const a = it.actual || {}, test = P.isFtpTest(it), was = P.ftpOn(W.personOf(w), test ? Dt.addDays(w.date, -1) : w.date), f = P.ftpOf(it);
    const box = (k, label, ph, v = a[k]) => `<label><span>${label}</span><input data-x="${k}" inputmode="numeric" placeholder="${esc(ph)}" value="${v ?? ''}"></label>`;
    return `<div class="lhr${test ? ' test' : ''}">${test ? box('p20', '20-min average', 'watts') : ''}${box('ftp', test ? 'New FTP' : 'FTP', test ? (a.p20 ? String(Math.round(a.p20 * .95)) : 'watts') : was ? String(was.ftp) : 'watts', a.ftp)}${box('hr', 'Average HR', 'bpm')}${box('whr', 'Working HR', 'bpm')}</div>
<p class="mut small lhrn">${test ? `FTP is 95% of your 20-minute average; Peloton and Zwift work it out for you.${was ? ` Last test: <b>${was.ftp} W</b>, ${Dt.fmt(was.date, { month: 'short', day: 'numeric' })}.` : ''}${f && was ? ` That's ${f >= was.ftp ? '+' : '−'}${Math.abs(f - was.ftp)} W.` : ''}` : `Average HR is over the whole ride, working HR over the hard parts. ${was ? `Your FTP is ${was.ftp} W (test on ${Dt.fmt(was.date, { month: 'short', day: 'numeric' })}).` : 'Your FTP comes from the next test.'}`}</p>`;
  };

  const mountPicker = w => {
    const host = el.querySelector(`[data-pick="${w.id}"]`); if (!host) return;
    picker(host, {
      placeholder: '+ Add an exercise you did',
      person: W.personOf(w),
      onPick: ex => {
        const x = W.byId(w.id);
        const lt = P.lastTime(ex.id, d, x.id, W.personOf(x)), prev = lt?.did.map(v => ({ ...v, done: false }));
        x.items.push({ id: crypto.randomUUID(), ex: ex.id, sets: [], segs: [], note: '', unplanned: true, actual: isCardio(ex) ? { segs: prev?.length ? prev : [blankSeg()] } : { sets: prev?.length ? prev : [blankSet()] } });
        save(x); redrawCard(x);
      },
    });
  };

  const save = w => W.saveSoon(w);
  const redrawCard = w => {
    const sec = el.querySelector(`[data-w="${w.id}"]`); if (!sec) return draw();
    sec.outerHTML = card(w); mountPicker(w);
  };
  const ctxOf = t => {
    const sec = t.closest('[data-w]'); if (!sec) return {};
    const w = W.byId(sec.dataset.w), li = t.closest('[data-i]'), it = !li || !w ? null : li.dataset.it ? w.items.find(x => x.id == li.dataset.it) : w.items[+li.dataset.i];
    if (li && !it) return {};   // taken out on another device while you were typing
    const r = it ? rowsFor(it, w) : null, sEl = t.closest('[data-s]');
    return { w, it, r, j: sEl ? +sEl.dataset.s : null };
  };

  el.addEventListener('input', e => {
    const t = e.target;
    if (t.id == 'pw') { $('#pr', el).textContent = plates(+t.value); return; }
    const { w, it, r, j } = ctxOf(t); if (!w) return;
    if ('lognote' in t.dataset) w.log_notes = t.value;
    else if ('inote' in t.dataset) it.lognote = t.value;
    else if (t.dataset.x && it) {
      const v = parseFloat(t.value.replace(',', '.')), a = (it.actual ||= {});
      if (Number.isFinite(v) && v > 0) a[t.dataset.x] = Math.round(v); else delete a[t.dataset.x];
      if (t.dataset.x == 'p20') { const f = t.closest('.lhr').querySelector('[data-x=ftp]'); if (f && !a.ftp) f.placeholder = a.p20 ? String(Math.round(a.p20 * .95)) : 'watts'; }
    }
    else if (t.dataset.a && r) {
      const a = r.act[j];
      if (['reps', 'weight', 'hold', 'dist'].includes(t.dataset.a)) a[t.dataset.a] = t.value === '' ? null : +t.value.replace(',', '.');
      else a[t.dataset.a] = t.value;
      if (!a.done && t.value !== '') { a.done = true; t.closest('[data-s]').classList.add('on'); }
    } else return;
    save(w);
  });
  el.addEventListener('change', e => { if (e.target.dataset.a == 'zone') e.target.dispatchEvent(new Event('input', { bubbles: true })); });

  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (T.handle(b, draw)) return;
    if ('dur' in b.dataset) {
      const w = W.byId(b.closest('[data-w]').dataset.w), v = prompt('Workout time in minutes', Math.round(w.duration_sec / 60));
      if (v == null) return;
      const m = parseFloat(v.replace(',', '.'));
      W.saveSoon({ ...w, duration_sec: m > 0 ? Math.round(m * 60) : null }); draw(); return;
    }
    if ('newlog' in b.dataset) {
      W.saveSoon({ date: d, person: b.dataset.newlog == 'her' ? 'her' : 'me', name: '', items: [], is_circuit: false });
      draw(); el.querySelector('[data-w]:last-of-type .picker input')?.focus(); return;
    }
    const { w, it, r, j } = ctxOf(b); if (!w) return;
    const D = b.dataset;
    if ('chk' in D) {
      const a = r.act[j], p = r.plan[j];
      if (a.done) a.done = false;
      else if (r.cardio) Object.assign(a, { ...segFromPlan(p), ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null && v !== '')), done: true });
      else Object.assign(a, { ...fromPlan(p), ...Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== null && v !== '' && k != 'bw')), done: true });
    }
    else if ('all' in D) {
      it.status = null;
      r.act.forEach((a, k) => { if (!a.done) Object.assign(a, r.cardio ? segFromPlan(r.plan[k]) : fromPlan(r.plan[k]), Object.fromEntries(Object.entries(a).filter(([f, v]) => v !== null && v !== '' && f != 'bw' && f != 'done'))); });
    }
    else if ('uselast' in D) {
      // last time's numbers go into empty boxes; tick each set as you do it
      const lt = P.lastTime(it.ex, d, w.id, W.personOf(w)); if (!lt) return;
      lt.did.forEach((v, k) => {
        if (!r.act[k]) r.act.push(r.cardio ? blankSeg() : blankSet());
        const a = r.act[k];
        for (const [f, x] of Object.entries(v)) if (x != null && x !== '' && x !== false && (a[f] == null || a[f] === '' || a[f] === false)) a[f] = x;
      });
    }
    else if ('adjust' in D) return Pv.adjustSheet(w);
    else if ('miss' in D) return Pv.missSheet(w);
    else if ('skip' in D) it.status = it.status == 'skipped' ? null : 'skipped';
    else if ('addset' in D) r.act.push(r.cardio ? blankSeg() : blankSet());
    else if (D.rd) w.rounds_done = Math.max(0, (w.rounds_done || 0) + +D.rd);
    else if ('finish' in D) {
      const open = w.items.filter(x => !['done', 'skipped'].includes(itemStatus(x, w))).length;
      if (open && !confirm(`${open} exercise${open > 1 ? 's are' : ' is'} not logged yet. Finish anyway?`)) return;
      w.completed = true; w.completed_at = new Date().toISOString();
      toast('Workout complete. Nice work!');
    }
    else if ('reopen' in D) { w.completed = false; w.completed_at = null; }
    else return;
    save(w); redrawCard(w);
  });

  // redraw when synced data arrives, unless you're typing
  const off = W.onChange(() => { if (!el.isConnected) return off(); if (!el.contains(document.activeElement)) draw(); });
  draw();
}

function plates(w) {
  const e = (w - 45) / 2; if (!(e >= 0)) return 'Bar is 45 lb'; if (!e) return 'Just the bar';
  const P = [55, 35, 25, 15, 10]; let best = null;
  for (let m = 1; m < 32; m++) { const c = P.filter((_, i) => m >> i & 1); if (c.reduce((a, b) => a + b) == e && (!best || c.length < best.length)) best = c; }
  return best ? 'Each side: ' + best.join(' + ') : 'No combination of 55/35/25/15/10 makes that';
}
