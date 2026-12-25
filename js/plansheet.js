// What every section uses to hand its things to the planner: the "Plan" chip, the strip at the top of a
// section, the sheet that gives something a time, and checking blocks off. Also the shared repeat and length fields.
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as state from './state.js';
import * as U from './studyutil.js';
import { $$, esc, sheet, toast, afterPress, cap } from './util.js';
import { ic } from './icons.js';

export const prefs = () => ({ from: 360, to: 1320, ...(D.P()?.prefs || {}) });
export const nowMins = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
const up = (m, s = 15) => Math.ceil(m / s) * s;

// ---------- shared fields ----------
const RULES = [['', 'Doesn’t repeat'], ['day', 'Every day'], ['weekday', 'Every weekday'], ['week', 'Weekly'], ['month', 'Monthly'], ['year', 'Yearly']];
export function repFields(rep, { year = false } = {}) {
  const f = !rep ? '' : rep.f == 'week' && rep.days?.join() == '0,1,2,3,4' && (rep.n || 1) == 1 ? 'weekday' : rep.f;
  return `<div class="fl repf" data-rep="${f}">Repeats<div class="reprow"><select name="rf" aria-label="Repeats">${RULES.filter(r => r[0] != 'year' || year).map(([v, n]) => `<option value="${v}"${v == f ? ' selected' : ''}>${n}</option>`).join('')}</select><span class="rn">every <input name="rn" inputmode="numeric" value="${rep?.n || 1}" aria-label="Every how many"> <i></i></span></div>
<div class="wdays">${Dt.DOW.map((d, i) => `<label><input type="checkbox" name="rd" value="${i}"${rep?.days?.includes(i) ? ' checked' : ''}><span>${d[0]}</span><b class="vh">${d}</b></label>`).join('')}</div>
<label class="ru">Until <input type="date" name="ru" value="${rep?.until || ''}"><small>leave empty to keep going</small></label></div>`;
}
export function bindRep(form, onChange) {
  const r = form.querySelector('.repf'); if (!r) return;
  const sync = () => { const v = r.querySelector('[name=rf]').value; r.dataset.rep = v; r.querySelector('.rn i').textContent = { day: 'days', week: 'weeks', month: 'months', year: 'years' }[v] || ''; };
  r.addEventListener('change', () => { sync(); onChange?.(); }); sync();
}
export function readRep(form, from) {
  const q = n => form.querySelector(`[name=${n}]`), f = q('rf')?.value; if (!f) return null;
  const n = Math.max(1, parseInt(q('rn').value) || 1), until = Dt.isDate(q('ru').value) ? q('ru').value : undefined;
  if (f == 'weekday') return { f: 'week', n: 1, days: [0, 1, 2, 3, 4], ...(until && { until }) };
  const days = [...form.querySelectorAll('[name=rd]:checked')].map(x => +x.value);
  return { f, n, ...(f == 'week' && { days: days.length ? days : [D.dow(from)] }), ...(f == 'month' && { dom: +from.slice(8) }), ...(until && { until }) };
}
export const lenField = (est, label = 'How long', name = 'len') => `<label class="fl">${label} <small>(optional)</small><input class="t" name="${name}" value="${est ? D.dur(est) : ''}" placeholder="e.g. 45m or 1h 30m" autocomplete="off"></label>`;
export const readLen = (f, name = 'len') => { const m = D.parseDur(f[name]?.value); return m && m >= 5 && m <= 1440 ? m : null; };

// ---------- color ----------
// Every block and item is filled with its section's color; your own things use their area's.
export const secOfBlock = b => (b.refs?.length ? So.resolve(b.refs[0], b.d)?.sec : null) || b.sec || 'mine';
export function paint(sec, area) {
  if (sec != 'mine') return `--k:var(--c-${sec});--on:var(--on-${sec})`;
  const c = D.areaOf(area)?.color; return `--k:${c || 'var(--c-mine)'};--on:#fff`;
}
export const paintBlock = b => { const s = secOfBlock(b); return paint(s, s == 'mine' ? areaOfBlock(b) : null); };
export const paintItem = it => paint(it.sec, it.area);
export const blockTitle = o => o.b.title || (o.b.refs || []).map(k => So.resolve(k, o.d)?.title).filter(Boolean).join(', ') || o.b.was || 'Untitled';
// minutes by section for a day: [{ k: its color, n, name }], most first
export function dayLoad(d) {
  const m = new Map(); for (const [o, n] of D.own(d)) { const k = paintBlock(o.b); m.set(k, { k, n: (m.get(k)?.n || 0) + n, name: secName(o.b) }); }
  return [...m.values()].filter(x => x.n).sort((a, b) => b.n - a.n);
}
const areaOfBlock = b => b.area || (b.refs?.length ? So.resolve(b.refs[0], b.d)?.area : null);
export const secName = b => { const s = secOfBlock(b); return s == 'mine' ? D.areaOf(areaOfBlock(b))?.name || 'Personal' : So.SEC[s].name; };

// ---------- the chip and the strip ----------
export function planChip(key, d) {
  const it = So.resolve(key, d); if (!it || (it.done && it.kind != 'going')) return '';
  const p = So.plan(it, d), a = `data-plan="${esc(key)}"${d ? ` data-pd="${d}"` : ''}`;
  if (it.kind == 'going') return `<button type="button" class="pchip${p.next ? ' on' : ''}" ${a} style="${paintItem(it)}">${ic('clock')}${p.next ? `Next ${D.relShort(p.next.d)} ${D.clock(p.next.at, true)}` : 'Plan time'}</button>`;
  return `<button type="button" class="pchip${p.next ? ' on' : ''}" ${a} style="${paintItem(it)}" aria-label="${p.next ? 'Change the time for' : 'Plan'} ${esc(it.title)}">${ic('clock')}${p.next ? `${p.next.d == Dt.today() ? '' : cap(D.relShort(p.next.d)) + ' '}${D.clock(p.next.at, true)}` : 'Plan'}</button>`;
}
export function planStrip(sec) {
  const p = D.P(); if (!p) return `<div data-pstrip="${sec}"></div>`;
  const { next, left } = So.forSection(sec), n = left.length;
  return `<div class="pstrip" data-pstrip="${sec}" style="${paint(sec)}"><a class="psl" href="#planner">${ic('planner')}<span>In the planner</span></a>
${next.length ? `<div class="psb">${next.slice(0, 4).map(o => `<a class="psc" href="#planner/day/${o.d}/${o.id}"><small>${cap(D.relShort(o.d))} ${D.clock(o.at, true)}</small><b>${esc(blockTitle(o))}</b></a>`).join('')}</div>` : n ? '' : '<span class="psq">Nothing to plan in the next two weeks.</span>'}
${n ? `<a class="psn" href="#planner/list/${sec}"><b>${n}</b> without a time</a>` : ''}</div>`;
}
D.onChange(() => {
  $$('[data-pstrip]').forEach(x => { x.outerHTML = planStrip(x.dataset.pstrip); });
  $$('button[data-plan]').forEach(x => { x.outerHTML = planChip(x.dataset.plan, x.dataset.pd || undefined) || ''; });
});
document.addEventListener('click', e => { const b = e.target.closest('button[data-plan]'); if (b) { e.preventDefault(); planSheet(b.dataset.plan, b.dataset.pd); } });

// ---------- finding a time ----------
// When something usually happens: the last time you gave it, else a sensible part of the day
export function usual(it) {
  const past = D.planned(it.key).filter(o => o.d <= Dt.today()).at(-1) || D.planned(it.key)[0]; if (past) return past.at;
  const n = new Date().getDay() % 6 == 0;
  return { worship: 390, workout: it.w && So.isLate(it.w) ? 1080 : 360, study: n ? 600 : 540, budget: 1140, journal: 1260, mine: 600 }[it.sec] ?? 600;
}
// Open start times on a day for something `len` long, best guess first
export function openTimes(d, len, want, skipId) {
  const { from, to } = prefs(), td = Dt.today(), start = d == td ? Math.max(from, up(nowMins())) : from;
  const g = D.gaps(d, start, Math.max(to, start), So.fixed(d), skipId).map(([a, z]) => [up(a, 5), z]).filter(([a, z]) => z - a >= len);
  if (!g.length) return [];
  const fits = t => g.some(([a, z]) => t >= a && t + len <= z), out = [];
  if (want != null) { const w = fits(want) ? want : g.flatMap(([a, z]) => [a, z - len]).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0]; out.push(w); }
  for (const t of [...g.map(x => x[0]), 420, 540, 720, 780, 900, 1020, 1140, 1230]) if (fits(t) && !out.some(x => Math.abs(x - t) < 45)) out.push(t);
  return [out[0], ...out.slice(1, 6).sort((a, b) => a - b)];
}
// Put something on a day at its usual time, or the nearest open one. Returns the block, or null when nothing fits.
export function autoPlace(it, d, all = [it]) {
  const len = it.len || So.lenFor(it), t = openTimes(d, len, usual(it))[0]; if (t == null) return null;
  return D.addBlock({ d, at: t, len, refs: all.map(i => i.key), was: all.map(i => i.title).join(', ') }, 'Planned');
}

// ---------- give something a time ----------
export function planSheet(key, d0) {
  const it = So.resolve(key, d0); if (!it) { toast('That’s no longer there.'); return; }
  const td = Dt.today(), have = D.planned(key).filter(o => o.d >= td && !o.done).filter((o, i, l) => !o.rep || l.findIndex(x => x.b.id == o.b.id) == i).slice(0, 6);
  let len = So.lenFor(it), d = d0 && d0 >= td ? d0 : it.dated && it.when >= td ? it.when : td, at = null;
  const j = it.key.startsWith('jr:'), rep = it.kind == 'daily' ? (j ? null : { f: 'day', n: 1 }) : null;
  const lens = [...new Set([15, 30, 45, 60, 90, 120, len])].sort((a, b) => a - b);
  const f = sheet(it.title, `<p class="shsub"><i class="sq" style="${paintItem(it)}"></i>${esc([So.SEC[it.sec].name == it.sub ? '' : So.SEC[it.sec].name, it.sub].filter(Boolean).join(' · '))}${it.when && it.kind == 'once' ? ` · ${it.due ? 'due' : 'for'} ${D.relShort(it.when)}` : ''}</p>
${have.length ? `<div class="havel">${have.map(o => `<a href="#planner/day/${o.d}/${o.id}" data-x class="have" style="${paintItem(it)}"><b>${o.rep ? D.repText(o.b.rep, o.b.d) : D.rel(o.d)}</b><span>${D.range(o.at, o.end)}</span></a>`).join('')}</div><h3>Add another time</h3>` : ''}
<div class="fl">Day<div class="dayrow">${[td, Dt.addDays(td, 1), Dt.addDays(td, 2), Dt.addDays(td, 3)].map(x => `<button type="button" class="opt" data-d="${x}">${D.rel(x)}</button>`).join('')}<input type="date" name="d" value="${d}" min="${td}" aria-label="Day"></div></div>
<div class="fl">How long<div class="optrow">${lens.map(m => `<button type="button" class="opt" data-len="${m}">${D.dur(m)}</button>`).join('')}<input class="t" name="len" value="${D.dur(len)}" aria-label="Length" autocomplete="off"></div></div>
<div class="fl">Starts<div class="optrow"><span class="dc" data-times></span><input type="time" name="at" aria-label="Start time"></div></div>
${repFields(rep)}${it.kind == 'going' ? '<button type="button" class="fold" data-aimit>Set a weekly aim and regular times</button>' : ''}`, () => {
    if (at == null) { toast('Pick a start time.'); return false; }
    const r = readRep(f, d), b = D.addBlock({ d, at, len, refs: [key], was: it.title, ...(r && { rep: r }) }, 'Planned');
    So.rememberLen(key, len);
    if (it.key.startsWith('wo:') && it.when != d) moveWorkout(it.key, d);
    toast(`Planned ${D.relShort(d)} at ${D.clock(at)}.`, ['Show', () => { location.hash = `#planner/day/${d}/${b.id}${r ? '@' + d : ''}`; }]);
  }, 'Plan it');
  const times = () => {
    const l = openTimes(d, len, usual(it)); if (at == null || at + len > 1440) at = l[0] ?? null;
    f.querySelector('[data-times]').innerHTML = `${l.map(t => `<button type="button" class="opt${t == at ? ' on' : ''}" data-at="${t}">${D.clock(t)}</button>`).join('') || '<span class="mut">No open time that day.</span>'}`; if (f.at != document.activeElement) f.at.value = at == null ? '' : D.hm(at);
    f.querySelectorAll('[data-d]').forEach(b => b.classList.toggle('on', b.dataset.d == d));
    f.querySelectorAll('[data-len]').forEach(b => b.classList.toggle('on', +b.dataset.len == len));
  };
  f.addEventListener('click', e => {
    if (e.target.closest('[data-aimit]')) { f.closest('.sheetbg').remove(); aimSheet(key); return; }
    const b = e.target.closest('.opt'); if (!b) return;
    if (b.dataset.d) { d = b.dataset.d; f.d.value = d; at = null; }
    if (b.dataset.len) { len = +b.dataset.len; f.len.value = D.dur(len); at = null; }
    if (b.dataset.at) at = +b.dataset.at;
    times();
  });
  f.addEventListener('change', e => {
    if (e.target.name == 'd' && Dt.isDate(e.target.value)) { d = e.target.value; at = null; times(); }
    if (e.target.name == 'len') { const m = readLen(f); if (m) { len = m; times(); } }
    if (e.target.name == 'at' && e.target.value) { at = D.fromHM(e.target.value); times(); }
  });
  bindRep(f); times();
}

// ---------- a weekly aim and regular times ----------
// For something ongoing (a course, a book, a topic): how much a week, how long a session is, and the days and times it
// usually happens. The aim goes on the thing itself; the times become repeating blocks. What the times don't cover is
// listed in the planner under "Left for the week".
export function aimSheet(key, after = () => {}) {
  const it = So.resolve(key), r = So.record(key); if (!it || !r) { toast('That’s no longer there.'); return; }
  const td = Dt.today(), [a, z] = So.runs(key), book = it.book, was = D.blocks().filter(b => b.rep?.f == 'week' && b.refs?.length == 1 && b.refs[0] == key && !(b.rep.until && b.rep.until < td));
  let start = a && a > td ? a : td; if (was.some(b => b.dn?.[start])) start = Dt.addDays(start, 1);
  let wk = +r.wk || 0, len = +r.ses || was[0]?.len || So.lenFor(it);
  const at = new Map(was.flatMap(b => (b.rep.days?.length ? b.rep.days : [D.dow(b.d)]).map(i => [i, b.at]))), first = JSON.stringify([len, [...at].sort()]);
  const nextDay = i => { let d = start; while (D.dow(d) != i) d = Dt.addDays(d, 1); return d; };
  const clash = i => { const d = nextDay(i), s = at.get(i), hit = [...D.on(d).filter(o => !was.includes(o.b)).map(o => [o.at, o.end, blockTitle(o)]), ...So.fixed(d).map(x => [x.at, x.at + x.len, x.title])].find(([p, q]) => s < q && s + len > p); return hit ? `over ${hit[2]}` : ''; };
  const chips = (l, v, n) => l.map(m => `<button type="button" class="opt${m == v ? ' on' : ''}" data-${n}="${m}">${m ? D.dur(m) : 'No aim'}</button>`).join('');
  const f = sheet(it.title, `<p class="shsub"><i class="sq" style="${it.dot ? `--k:${it.dot}` : paintItem(it)}"></i>${esc([it.key.startsWith('co:') ? 'Course' : it.book ? 'Book' : 'Topic', z ? `until ${Dt.fmt(z, { month: 'short', day: 'numeric' })}` : ''].filter(Boolean).join(' · '))}</p>
${book ? `<label class="fl">Finish by <small>(optional)</small><input class="t" type="date" name="by" value="${esc(book.by || '')}" min="${td}"></label>${book.pages ? '' : `<label class="fl">Pages in the book <small>(to work out a daily goal)</small><input class="t" name="pages" inputmode="numeric" value=""></label>`}` : ''}
<div class="fl">How much each week<div class="optrow" data-wks></div></div>
<div class="fl">One session<div class="optrow" data-lens></div></div>
<div class="fl">Same times every week <small>(or leave the days off and plan it as you go)</small><div class="dpick">${Dt.DOW.map((n, i) => `<label><input type="checkbox" name="day" value="${i}"${at.has(i) ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div><div class="aimt"></div></div>
<p class="aims" aria-live="polite"></p><button type="button" class="fold" data-once>Plan just one session instead</button>`, () => {
    if (wk) r.wk = wk; else delete r.wk;
    r.ses = len;
    if (book) { const p = parseInt(f.pages?.value); if (p > 0) book.pages = p; Dt.isDate(f.by.value) ? (book.by = f.by.value) : delete book.by; }
    if (JSON.stringify([len, [...at].sort()]) != first) {
      const g = new Map(); for (const [i, t] of at) { if (!g.has(t)) g.set(t, []); g.get(t).push(i); }
      const until = book ? undefined : z || undefined;
      D.change('Regular times set', p => {
        for (const b of was) { if (b.d >= start) p.blocks.splice(p.blocks.indexOf(b), 1); else b.rep = { ...b.rep, until: Dt.addDays(start, -1) }; }
        for (const [t, days] of g) { let d = start; while (!days.includes(D.dow(d))) d = Dt.addDays(d, 1); p.blocks.push({ id: D.uid(), title: '', d, at: t, len, refs: [key], was: it.title, rep: { f: 'week', n: 1, days: days.sort(), ...(until && { until }) } }); }
      });
      toast(g.size ? 'Its times are on the planner.' : 'Regular times removed.', g.size ? ['Show', () => { location.hash = `#planner/week/${start}`; }] : ['Undo', () => { D.undo(); }]);
    }
    state.save(); D.emit(); after();
  }, 'Save');
  const draw = () => {
    f.querySelector('[data-wks]').innerHTML = `${chips([0, 60, 120, 180, 240, 360, 480], wk, 'wk')}<input class="t" name="wk" value="${wk && ![60, 120, 180, 240, 360, 480].includes(wk) ? D.dur(wk) : ''}" placeholder="other" aria-label="Hours a week" autocomplete="off">`;
    f.querySelector('[data-lens]').innerHTML = `${chips([...new Set([20, 30, 45, 60, 90, 120, len])].sort((x, y) => x - y), len, 'ln')}`;
    f.querySelector('.aimt').innerHTML = [...at.keys()].sort((x, y) => x - y).map(i => `<label><b>${Dt.DOW[i]}</b><input type="time" name="at${i}" step="300" value="${D.hm(at.get(i))}" aria-label="${Dt.DOW[i]} start"><span data-to="${i}"></span></label>`).join('');
    sums();
  };
  // what it adds up to; the time boxes themselves are left alone, since one may be in use
  const sums = () => {
    const ds = [...at.keys()].sort((x, y) => x - y);
    f.querySelectorAll('[data-to]').forEach(s => { const i = +s.dataset.to, c = clash(i); s.className = c ? 'over' : ''; s.textContent = c || `to ${D.clock(at.get(i) + len)}`; });
    const got = ds.length * len, gap = wk - got, pg = parseInt(f.pages?.value) || book?.pages, by = f.by?.value;
    const goal = book && by && pg ? U.readingGoal({ ...book, pages: pg, by }, td, ds.length ? Array.from({ length: 400 }, (_, i) => Dt.addDays(start, i)).filter(d => ds.includes(D.dow(d))) : []) : null;
    f.querySelector('.aims').textContent = [ds.length ? `${ds.length} session${ds.length == 1 ? '' : 's'}, ${D.dur(got)} a week.` : '', wk ? (ds.length ? (gap > 0 ? `The planner asks for a time for the other ${D.dur(gap)} each week.` : 'That covers the week.') : `The planner lists ${D.dur(wk)} under “Left for the week” until it has times.`) : ds.length ? '' : 'With an aim, the planner reminds you each week until it’s planned.', goal ? `${Math.ceil(goal.per)} pages ${goal.planned ? 'a session' : 'a day'} finishes it by ${Dt.fmt(by, { month: 'short', day: 'numeric' })}.` : ''].filter(Boolean).join(' ');
  };
  f.addEventListener('click', e => {
    const b = e.target.closest('.opt'); if (b?.dataset.wk != null) { wk = +b.dataset.wk; draw(); } if (b?.dataset.ln) { len = +b.dataset.ln; draw(); }
    if (e.target.closest('[data-once]')) { f.closest('.sheetbg').remove(); planSheet(key); }
  });
  f.addEventListener('change', e => {
    const t = e.target;
    if (t.name == 'day') { const i = +t.value; if (t.checked) { const last = [...at.values()].at(-1), l = openTimes(nextDay(i), len, last ?? usual(it)); at.set(i, l[0] ?? last ?? usual(it)); } else at.delete(i); draw(); }
    if (/^at\d$/.test(t.name)) { const m = D.fromHM(t.value); if (m != null) at.set(+t.name.slice(2), m); sums(); }
    if (t.name == 'wk') { wk = D.parseDur(/^\d+$/.test(t.value.trim()) ? t.value + 'h' : t.value) || 0; afterPress(draw); }
    if (t.name == 'by' || t.name == 'pages') sums();
  });
  draw();
}

// A planned workout takes its workout along when it changes day
export async function moveWorkout(key, d) {
  const W = await import('./workouts.js'), w = W.byId(key.slice(3)); if (!w || w.date == d) return true;
  try { await W.moveTo([w], d); D.emit(); return true; } catch (e) { toast(e.message); return false; }
}

// The other way round: when a workout changes day in Workout, the time it had on the planner goes along
export function blocksFollow(ws) {
  const td = Dt.today(); let n = 0;
  for (const w of ws) for (const o of [...D.planned('wo:' + w.id)]) if (!o.rep && !o.done && o.b.refs.length == 1 && o.d != w.date && w.date >= td) { D.editBlock(o, { d: w.date }, 'one', 'Workout moved'); n++; }
  return n;
}

// ---------- checking off ----------
async function finish(r) {
  if (!r) return;
  if (r.open) { location.hash = r.open; return; }
  if (r.pay) { (await import('./budget.js')).payBill(r.pay[0], r.pay[1], D.emit); return; }
  if (r.msg) toast(r.msg, r.act);
}
export const checkItem = (key, d) => finish(So.toggle(key, d));
export const checkPart = (key, id, d) => finish(So.togglePart(key, id, d));
// Check a block off. The thing it's for is checked too, unless there's more of it still planned.
export function checkBlock(o) {
  const v = !D.isDone(o), msgs = [];
  D.setDone(o, v);
  for (const k of o.b.refs || []) {
    const it = So.resolve(k, o.d); if (!it) continue;
    if (it.kind == 'going') { const a = v && So.afterSession(k); if (a) msgs.push({ msg: 'Session done.', act: a }); continue; }
    const more = it.kind == 'once' && D.planned(k).some(x => x.id != o.id && !x.done);
    if (more) { if (v) msgs.push({ msg: 'Done for now. There’s more of it planned.' }); continue; }
    if (it.done != v && !(k.startsWith('bl:') && !v)) { if (o.d > Dt.today() && it.kind == 'daily' && !it.ws) continue; const r = So.toggle(k, o.d); if (r && !(r.open && !v)) msgs.push(r); }
  }
  if (msgs.length) finish(msgs.at(-1));
}
