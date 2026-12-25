// Quick add: one line from anywhere ("Outline paper fri 3-4:30pm #history"). What it understood is highlighted
// as you type and can be un-picked. With a time it becomes a block in the planner; without one it goes on a list:
// your own, or the section you tag (#budget makes a money to-do, a course name makes a course task).
import * as state from './state.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import * as Mo from './money.js';
import { $, $$, esc, toast, money } from './util.js';
import { ic } from './icons.js';
import { parse } from './quickparse.js';
import { paint, paintItem, autoPlace } from './plansheet.js';

export function tags() {
  const s = state.S, out = [];
  for (const l of s.st?.loads || []) if (l.end >= Dt.today()) for (const c of l.courses) out.push({ tag: c.name, sec: 'study', load: l.id, course: c.id, name: c.name });
  for (const t of s.st?.topics || []) out.push({ tag: t.name, sec: 'study', topic: t.id, name: t.name });
  for (const a of D.areas()) out.push({ tag: a.name, sec: 'mine', area: a.id, name: a.name });
  if (s.b) out.push({ tag: 'Budget', sec: 'budget', name: 'Budget' });
  for (const k of ['workout', 'worship', 'journal']) out.push({ tag: So.SEC[k].name, sec: k, name: So.SEC[k].name });
  return out;
}
const same = (a, b) => a && b && a.tag == b.tag && a.sec == b.sec;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Make what a parsed line describes. Returns { block?, task?, msg }
export function create(p, over = {}) {
  const t = p.tag, title = cap(p.title || t?.name || 'Untitled'), timed = p.at != null, len = p.len || (timed ? 30 : null);
  const block = refs => D.addBlock({ d: p.date, at: p.at, len, title: refs ? '' : title, ...(refs ? { refs, was: title } : t && t.sec != 'mine' ? { sec: t.sec } : {}), ...(t?.area && { area: t.area }), ...(p.rep && { rep: p.rep }), ...over }, 'Block added');
  const rep = p.rep && { ...p.rep, ...(p.rep.f == 'month' && !p.rep.dom && p.date ? { dom: +p.date.slice(8) } : {}) };
  if (t?.sec == 'budget') {
    const m = Mo.add({ title, kind: /\b(pay|bill|rent)\b/i.test(title) ? 'pay' : /\b(move|transfer)\b/i.test(title) ? 'move' : /\bcall\b/i.test(title) ? 'call' : /\b(check|review|look)\b/i.test(title) ? 'check' : 'task', amt: p.amt, due: p.due || p.date, rep, est: p.len });
    return { block: timed ? block([`bt:${m.id}`]) : null, msg: 'Added to money to-dos.' };
  }
  if (t?.course || t?.topic) {
    const k = { id: crypto.randomUUID(), title, kind: /\bexam|midterm|final\b/i.test(title) ? 'exam' : /\bquiz\b/i.test(title) ? 'quiz' : /\b(read|chapter)\b/i.test(title) ? 'reading' : /\b(paper|essay|homework|assignment|project)\b/i.test(title) ? 'assignment' : 'task', notes: '', done: false, doneAt: null, ...(p.len && !timed ? { est: p.len } : {}) };
    if (t.course) { const l = state.S.st.loads.find(x => x.id == t.load); Object.assign(k, { course: t.course, date: p.due || p.date || Dt.today() }); l.tasks.push(k); }
    else state.S.st.topics.find(x => x.id == t.topic).tasks.push(k);
    state.save(); D.emit();
    return { block: timed ? block([t.course ? `st:${t.load}:${k.id}` : `tt:${t.topic}:${k.id}`]) : null, msg: `Added to ${t.name}.` };
  }
  if (timed) return { block: block(), msg: '' };
  const n = D.addTask({ title, area: t?.area, date: p.date, due: p.due, rep, pri: p.pri, est: p.len });
  return { task: n, msg: p.date ? `Added for ${D.relShort(p.date)}.` : 'Added to your list.' };
}

// The line in words, so it's clear what will happen
export function say(p) {
  const t = p.tag, bits = [];
  if (p.at != null) bits.push(`${D.rel(p.date)}, ${D.range(p.at, Math.min(1440, p.at + (p.len || 30)))}`);
  else if (p.date) bits.push(t?.course ? `For ${D.relShort(p.date)}` : D.rel(p.date));
  if (p.at == null && p.len) bits.push(D.dur(p.len));
  if (p.rep) bits.push(D.repText(p.rep, p.date).replace(/^E/, 'e'));
  if (p.due) bits.push(`due ${D.relShort(p.due)}`);
  if (p.amt) bits.push(money(p.amt));
  if (p.pri) bits.push(`priority ${p.pri}`);
  return bits.join(' · ');
}

let openNow = null;
export function openQuick(pre = {}) {
  if (!D.setup()) { toast('Still syncing. Try again in a moment.'); return; }
  openNow?.();
  const d = document.createElement('div'), T = tags(), keep = []; let tag = pre.tag || null, date = pre.date || null, dropDate = false, ac = [], acAt = 0;
  d.className = 'qabg';
  d.innerHTML = `<form class="qa" role="dialog" aria-modal="true" aria-label="Quick add"><div class="qaline"><div class="qahl" aria-hidden="true"></div><input name="q" autocomplete="off" autocapitalize="sentences" spellcheck="true" enterkeyhint="done" placeholder="What needs doing?${innerWidth < 860 ? '' : ' Try “Call Sam fri 3pm 30m”'}" aria-label="What needs doing"></div>
<ul class="qaac" hidden></ul><div class="qachips"></div><div class="qahave"></div>
<div class="qafoot"><label class="qaday">${ic('planner')}<span>Day</span><input type="date" name="d" aria-label="Day"></label><label class="qaday">${ic('clock')}<span>Time</span><input type="time" name="t" aria-label="Time"></label><label class="qaday">${ic('tag')}<span>Where</span><select name="w" aria-label="Where it belongs"><option value="">My list</option>${T.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select></label><button type="button" class="ghostb" data-x>Cancel</button><button class="p" type="submit">Add</button></div></form>`;
  const f = $('form', d), q = f.q, hl = $('.qahl', d);
  f.t.closest('label').addEventListener('click', e => { if (e.target != f.t) f.t.focus(); });   // Safari doesn't go into a time box from its label
  let at = null, p;
  const read = () => {
    p = parse(q.value, { tags: T, keep, tag });
    if (!p.tag && tag) { p.tag = tag; }
    if (!p.date && date && !dropDate) p.date = date;
    if (p.at == null && at != null) { p.at = at; p.date ||= Dt.today(); }
    if (p.at != null) p.date ||= Dt.today();
  };
  const draw = () => {
    read();
    let h = '', i = 0; for (const s of p.spans) { h += esc(q.value.slice(i, s.s)) + `<mark class="q-${s.type}">${esc(q.value.slice(s.s, s.e))}</mark>`; i = s.e; }
    hl.innerHTML = h + esc(q.value.slice(i)) + '&nbsp;'; hl.scrollLeft = q.scrollLeft;
    const t = p.tag, words = say(p);
    $('.qachips', d).innerHTML = (q.value.trim() || t || p.date) ? `<span class="qawhere" style="${paint(t?.sec || 'mine', t?.area)}">${esc(t?.name || (p.at != null ? 'Planner' : 'My list'))}</span>${words ? `<span class="qasay">${esc(words)}</span>` : ''}${p.spans.map(s => `<button type="button" class="qakeep" data-keep="${esc(q.value.slice(s.s, s.e))}" aria-label="Keep “${esc(q.value.slice(s.s, s.e))}” as plain words" title="Keep as plain words">${esc(q.value.slice(s.s, s.e))}${ic('x')}</button>`).join('')}` : '<span class="qahint">Add a day, a time, a length, <b>#a place</b>, or “every monday”. With a time it goes straight on the planner.</span>';
    // something that's already waiting for a time?
    const w = p.title.toLowerCase(), all = w.length > 2 ? So.toPlan(p.date || Dt.today(), { ahead: 30 }).flatMap(g => g.items).filter(x => x.title.toLowerCase().includes(w)).slice(0, 4) : [];
    $('.qahave', d).innerHTML = all.length ? `<small>Already waiting for a time</small>${all.map(x => `<button type="button" data-have="${esc(x.key)}" style="${paintItem(x)}"><i class="sq"></i><b>${esc(x.title)}</b><span>${esc(x.sub || So.SEC[x.sec].name)}</span><em>${p.at != null ? `Plan ${D.relShort(p.date)} ${D.clock(p.at, true)}` : 'Plan it'}</em></button>`).join('')}` : '';
    f.d.value = p.date || ''; f.t.value = p.at != null ? D.hm(p.at) : ''; f.w.value = t ? T.findIndex(x => same(x, t)) : '';
    $$('.qaday', d).forEach((x, n) => { const v = [p.date && D.relShort(p.date), p.at != null && D.clock(p.at, true), t && t.name][n]; x.classList.toggle('set', !!v); $('span', x).textContent = v || ['Day', 'Time', 'List'][n]; });
    // names after a #
    const m = /(?:^|\s)#([^#]*)$/.exec(q.value.slice(0, q.selectionStart ?? q.value.length)); ac = m && !p.spans.some(s => s.type == 'tag' && s.e >= (q.selectionStart ?? 0) && q.value.slice(s.s + 1, s.e).toLowerCase() == p.tag?.tag.toLowerCase()) ? T.filter(x => x.tag.toLowerCase().includes(m[1].toLowerCase().trim())).slice(0, 6) : [];
    acAt = Math.min(acAt, Math.max(0, ac.length - 1));
    const u = $('.qaac', d); u.hidden = !ac.length;
    u.innerHTML = ac.map((x, n) => `<li><button type="button" data-ac="${n}" class="${n == acAt ? 'on' : ''}" style="${paint(x.sec, x.area)}"><i class="sq"></i>${esc(x.name)}</button></li>`).join('');
  };
  const pickTag = n => { const x = ac[n]; if (!x) return; const c = q.selectionStart ?? q.value.length, a = q.value.slice(0, c).replace(/#[^#]*$/, '#' + x.tag + ' '); q.value = a + q.value.slice(c); q.focus(); q.setSelectionRange(a.length, a.length); acAt = 0; draw(); };
  // on a phone, sit right on top of the keyboard
  const vv = window.visualViewport, sit = () => { d.style.bottom = matchMedia('(max-width:859px)').matches && vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px' : ''; };
  vv?.addEventListener('resize', sit); vv?.addEventListener('scroll', sit);
  const close = () => { d.remove(); document.removeEventListener('keydown', key, true); vv?.removeEventListener('resize', sit); vv?.removeEventListener('scroll', sit); openNow = null; };
  openNow = close;
  const key = e => {
    if (e.key == 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (ac.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); acAt = (acAt + (e.key == 'ArrowDown' ? 1 : ac.length - 1)) % ac.length; draw(); }
    else if (ac.length && ['Enter', 'Tab'].includes(e.key) && e.target == q) { e.preventDefault(); pickTag(acAt); }
  };
  document.addEventListener('keydown', key, true);
  q.addEventListener('input', draw); q.addEventListener('scroll', () => { hl.scrollLeft = q.scrollLeft; });
  f.addEventListener('change', e => {
    if (e.target == q) return;   // already drawn as it was typed, and a redraw now would cost the button being pressed its click
    if (e.target.name == 'd') { date = e.target.value || null; dropDate = !date; const s = p.spans.find(x => x.type == 'date'); if (s) keep.push(q.value.slice(s.s, s.e)); }
    if (e.target.name == 't') { at = D.fromHM(e.target.value); const s = p.spans.find(x => x.type == 'time'); if (s) keep.push(q.value.slice(s.s, s.e)); }
    if (e.target.name == 'w') { tag = T[+e.target.value] && e.target.value !== '' ? T[+e.target.value] : null; const s = p.spans.find(x => x.type == 'tag'); if (s) { q.value = (q.value.slice(0, s.s) + q.value.slice(s.e)).replace(/\s+/g, ' ').trim(); } }
    draw();
  });
  d.addEventListener('click', e => {
    if (e.target == d || e.target.closest('[data-x]')) return close();
    const k = e.target.closest('[data-keep]'), a = e.target.closest('[data-ac]'), h = e.target.closest('[data-have]');
    if (k) { keep.push(k.dataset.keep); q.focus(); draw(); }
    if (a) pickTag(+a.dataset.ac);
    if (h) {
      const it = So.resolve(h.dataset.have, p.date || Dt.today());
      const b = p.at != null ? D.addBlock({ d: p.date, at: p.at, len: p.len || So.lenFor(it), refs: [it.key], was: it.title }, 'Planned') : autoPlace(it, p.date || Dt.today());
      close(); if (b) shown(b, `Planned ${D.relShort(b.d)} at ${D.clock(b.at)}.`); else toast('No open time that day. Pick a time for it.');
    }
  });
  const shown = (b, msg) => { if (pre.onAdd?.(b)) return; toast(msg, location.hash.startsWith('#planner/day/' + b.d) ? undefined : ['Show', () => { location.hash = `#planner/day/${b.d}/${b.id}${b.rep ? '@' + b.d : ''}`; }]); };
  f.addEventListener('submit', e => {
    e.preventDefault(); read();
    if (!p.title && !p.tag) { q.focus(); return; }
    const r = create(p); close();
    if (r.block) shown(r.block, `Planned ${D.relShort(r.block.d)} at ${D.clock(r.block.at)}.`); else toast(r.msg);
  });
  document.body.append(d);
  if (pre.text) q.value = pre.text;
  draw(); q.focus();
}
