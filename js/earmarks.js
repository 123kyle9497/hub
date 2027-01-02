// Earmarks: money in savings set aside for things (Roof, Ski stuff…), each with optional parts.
// Balances come from a log of adds and takes, so every change can be undone.
import * as state from './state.js';
import * as Dt from './dates.js';
import { ic } from './icons.js';
import { esc, money, num2, sheet, toast } from './util.js';

const uid = () => crypto.randomUUID().slice(0, 8);
const r2 = v => Math.round(v * 100) / 100;

export function setupEarmarks(S) {
  if (S.e) return;
  S.e = { bal: +S.ear?.cash || 0, items: (S.ear?.items || []).map(([n, v]) => ({ id: uid(), name: n, parts: [], log: +v ? [{ id: uid(), d: Dt.today(), amt: +v, part: null, note: 'Starting amount', moved: false }] : [] })) };
}
const E = () => state.S.e;
export const earBal = it => bal(it);
// what to put in each month (this one included) to reach the goal by its due month
const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
export function monthlyFor(it, monthKey) {
  if (!it.goal) return 0;
  const n = Math.max(1, monthsBetween(monthKey, it.goal.due) + 1), need = Math.max(0, it.goal.amt - bal(it));
  return Math.ceil(need / n);
}
const ML = k => Dt.fmt(k + '-01', { month: 'short', year: 'numeric' });
const bal = (it, part) => r2(it.log.filter(l => part === undefined || (l.part || null) == part).reduce((a, l) => a + l.amt, 0));

// the savings balance, one piece for each earmark and the rest
// what's left once everything has its share; below zero, more is earmarked than the savings hold
const freeSay = free => free < 0 ? 'over-earmarked: more is set aside than savings hold' : 'not set aside for anything yet';
const split = () => { const e = E(), l = e.items.map(it => ({ n: it.name, v: Math.max(0, bal(it)) })).filter(x => x.v).sort((a, b) => b.v - a.v), free = e.bal - l.reduce((a, x) => a + x.v, 0); return l.map(x => `<i class="s2" style="flex:${x.v}" title="${esc(x.n)}: ${money(x.v)}"></i>`).join('') + (free > 0 ? `<i class="s0" style="flex:${free}" title="Not earmarked: ${money(free)}"></i>` : ''); };

export default function earmarks(el) {
  const open = new Set();
  const draw = () => {
    const e = E(), total = r2(e.items.reduce((a, it) => a + bal(it), 0)), free = r2(e.bal - total);
    el.innerHTML = `<section class="phero"><div class="phh"><div><small>Savings balance</small><label class="bsbal"><span>$</span><input inputmode="decimal" data-sbal value="${e.bal}" aria-label="Savings balance"></label><p>The account your earmarks live in.</p></div><div class="pha"><button data-newem>${ic('plus')}Earmark</button></div></div>
<div class="bsplit" aria-hidden="true">${split()}</div>
<div class="phn"><span><b data-t="total">${money(total)}</b><span>earmarked</span></span><span><b data-t="free" class="${free < 0 ? 'neg' : ''}">${money(Math.abs(free))}</b><span data-t="freel">${freeSay(free)}</span></span></div></section>
<div class="emgrid">${e.items.map(it => {
      const t = bal(it), gen = bal(it, null), hist = open.has(it.id);
      return `<section class="em" data-id="${it.id}">
<div class="emh"><h2>${esc(it.name)}</h2><button class="emamt${t < 0 ? ' neg' : ''}" data-emedit="amt" aria-label="Change the amount of ${esc(it.name)}: ${money(t)}">${money(t)}</button><button class="sm ghostb" data-emedit aria-label="Edit ${esc(it.name)}">⋯</button></div>
${it.goal ? (() => { const g = it.goal, pct = Math.min(100, Math.max(0, t / g.amt * 100)), cur = state.S.b?.m || Dt.today().slice(0, 7), linked = state.S.b?.months[cur]?.plans.find(l => l.ear == it.id),
    movedNow = linked ? state.S.b.months[cur].ev.some(e => e.kind == 'spend' && e.line == linked.id) : false,
    mo = monthlyFor(it, movedNow && cur < g.due ? Dt.addMonths(cur, 1) : cur);
  return `<div class="goal"><div class="blbar"><i style="width:${pct}%"></i></div><small class="mut">${t >= g.amt ? `✓ Reached ${money(g.amt)} goal` : `${money(g.amt - t)} to go for ${money(g.amt)} by ${ML(g.due)} · <b>${money(mo)}</b> a month`}</small>
${t < g.amt ? (linked ? (moved => moved ? `<small class="mut">Moved ${money(moved)} of ${money(linked.plan)} planned this month</small>` : `<small class="mut">In this month's plans: ${money(linked.plan)}${linked.plan != mo ? ` <button class="sm" data-syncplan>Set to ${money(mo)}</button>` : ''}</small>`)(state.S.b.months[cur].ev.filter(e => e.kind == 'spend' && e.line == linked.id).reduce((s, e) => s + e.amt, 0)) : `<button class="sm" data-toplan>Add ${money(mo)} to this month's plans</button>`) : ''}</div>`; })() : ''}
${it.parts.length ? `<div class="emp">${it.parts.map(p => `<div class="row"><span>${esc(p.name)}</span><span class="rr2"><button class="emamt sm" data-part="${p.id}" aria-label="Change the amount of ${esc(p.name)}">${money(bal(it, p.id))}</button><button class="sm ghostb" data-part="${p.id}" aria-label="Edit ${esc(p.name)}">⋯</button></span></div>`).join('')}${gen ? `<div class="row"><span class="mut">Not in a part</span><b>${money(gen)}</b></div>` : ''}</div>` : ''}
<div class="emf"><button class="sm p" data-add>+ Add</button><button class="sm" data-take>− Take</button><button class="sm" data-newpart>+ Part</button><button class="sm ghostb" data-hist aria-expanded="${hist}">${hist ? 'Hide history' : 'History'}</button></div>
${hist ? `<div class="evl">${it.log.length ? [...it.log].reverse().map(l => `<div class="evr"><span>${Dt.fmt(l.d, { month: 'short', day: 'numeric' })}</span><span class="${l.amt < 0 ? 'neg' : ''}">${l.amt < 0 ? '−' : '+'}${money(Math.abs(l.amt))}${l.part ? ` · ${esc(it.parts.find(p => p.id == l.part)?.name || '')}` : ''}${l.note ? ` · ${esc(l.note)}` : ''}</span><button class="sm" data-undo="${l.id}">Undo</button></div>`).join('') : '<p class="mut small">No history yet.</p>'}</div>` : ''}
</section>`;
    }).join('') || '<div class="empty"><b>What are you saving for?</b><p>A trip, a new roof, next year’s insurance. Give each one its share of the savings, and a goal if it has one.</p><button class="p" data-newem>Add an earmark</button></div>'}</div>`;
  };
  const paint = () => {
    const e = E(), total = r2(e.items.reduce((a, it) => a + bal(it), 0)), free = r2(e.bal - total);
    const f = el.querySelector('[data-t=free]'); f.textContent = money(Math.abs(free)); f.classList.toggle('neg', free < 0); el.querySelector('[data-t=freel]').textContent = freeSay(free);
    el.querySelector('.bsplit').innerHTML = split();
  };
  // set an amount outright: the difference comes from, or goes back to, “Not earmarked” (savings itself stays as it is)
  const amtField = (v, first, more = '') => { const free = r2(E().bal - E().items.reduce((a, it) => a + bal(it), 0)); return `<label class="fl">Amount<input class="t" name="amt" inputmode="decimal" value="${v}"${first ? ' data-first' : ''}></label><p class="mut small">Lower it and the difference goes back to “Not earmarked”; raise it and it comes from there${free > 0 ? ` (${money(free)} free now)` : free < 0 ? ` (already over-earmarked by ${money(-free)})` : ' (nothing is free now)'}. ${more}</p>`; };
  const newAmt = (f, was) => { const v = f.amt.value.trim(); if (!v) return 0; const n = num2(v); if (!/\d/.test(v) || /-/.test(v)) { toast('Enter an amount of $0 or more.'); return false; } return r2(n - was); };
  const itemOf = n => E().items.find(it => it.id == n.closest('[data-id]')?.dataset.id);
  const partRadios = (it, sel) => it.parts.length ? `<div class="fl">Part<div class="radios"><label><input type="radio" name="part" value=""${sel ? '' : ' checked'}><span>Not in a part</span></label>${it.parts.map(p => `<label><input type="radio" name="part" value="${p.id}"${p.id == sel ? ' checked' : ''}><span>${esc(p.name)}</span></label>`).join('')}</div></div>` : '';

  el.addEventListener('input', ev => { if ('sbal' in ev.target.dataset) { E().bal = num2(ev.target.value); state.save(); paint(); } });
  el.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const D = b.dataset, it = itemOf(b);
    if ('add' in D || 'take' in D) {
      const add = 'add' in D;
      sheet(`${add ? 'Add to' : 'Take from'} ${it.name}`, `<label class="fl">Amount<input class="t" name="a" inputmode="decimal" placeholder="$" required></label>
${partRadios(it)}
<label class="fl">Note <small>(optional)</small><input class="t" name="note" placeholder="${add ? 'e.g. December left over' : 'e.g. Bought helmet'}"></label>
<label class="check"><input type="checkbox" name="moved" checked> ${add ? 'New money went into savings' : 'Money left savings (spent or moved out)'}</label>
<p class="mut small">Leave this off to just shift money that's already in savings ${add ? 'from “Not earmarked” into this earmark' : 'back to “Not earmarked”'}.</p>`, f => {
        const amt = num2(f.a.value); if (!amt) { toast('Enter an amount.'); return false; }
        const v = add ? amt : -amt, moved = f.moved.checked;
        it.log.push({ id: uid(), d: Dt.today(), amt: v, part: f.part?.value || null, note: f.note.value.trim(), moved });
        if (moved) E().bal = r2(E().bal + v);
        state.save(); draw();
      }, add ? 'Add' : 'Take');
    }
    else if (D.undo) {
      const i = it.log.findIndex(l => l.id == D.undo), l = it.log[i];
      if (l.moved) E().bal = r2(E().bal - l.amt);
      it.log.splice(i, 1); state.save(); draw();
    }
    else if ('toplan' in D || 'syncplan' in D) {
      const b = state.S.b; if (!b) return;
      const m = b.months[b.m], mo = monthlyFor(it, b.m), l = m.plans.find(x => x.ear == it.id);
      if (l) l.plan = mo; else m.plans.push({ id: uid(), name: it.name, plan: mo, acct: null, ear: it.id });
      state.save(); draw(); toast(`${it.name}: ${money(mo)} in this month's plans`);
    }
    else if ('hist' in D) { open.has(it.id) ? open.delete(it.id) : open.add(it.id); draw(); }
    else if ('newpart' in D) sheet(`New part of ${it.name}`, `<label class="fl">Name<input class="t" name="n" required autocapitalize="sentences" placeholder="e.g. Lift tickets"></label>
${bal(it, null) > 0 ? `<label class="fl">Move into it from “Not in a part” <small>(optional, up to ${money(bal(it, null))})</small><input class="t" name="a" inputmode="decimal" placeholder="$"></label>` : ''}`, f => {
      const p = { id: uid(), name: f.n.value.trim() }; it.parts.push(p);
      const amt = Math.min(num2(f.a?.value), bal(it, null));
      if (amt > 0) { it.log.push({ id: uid(), d: Dt.today(), amt: -amt, part: null, note: `To ${p.name}`, moved: false }, { id: uid(), d: Dt.today(), amt, part: p.id, note: 'Moved in', moved: false }); }
      state.save(); draw();
    }, 'Add');
    else if (D.part) {
      const p = it.parts.find(x => x.id == D.part), pb = bal(it, p.id);
      sheet(`Edit ${p.name}`, `<label class="fl">Name<input class="t" name="n" value="${esc(p.name)}"></label>${amtField(pb, b.classList.contains('emamt'))}<label class="check"><input type="checkbox" name="del"> Remove this part${pb ? ` (its ${money(pb)} stays in ${esc(it.name)})` : ''}</label>`, f => {
        if (f.del.checked) { it.log.forEach(l => { if (l.part == p.id) l.part = null; }); it.parts = it.parts.filter(x => x != p); }
        else { const d = newAmt(f, pb); if (d === false) return false; p.name = f.n.value.trim() || p.name; if (d) it.log.push({ id: uid(), d: Dt.today(), amt: d, part: p.id, note: 'Changed the amount', moved: false }); }
        state.save(); draw();
      });
    }
    else if ('emedit' in D) {
      const t = bal(it);
      sheet(`Edit ${it.name}`, `<label class="fl">Name<input class="t" name="n" value="${esc(it.name)}"></label>
${amtField(t, D.emedit == 'amt', it.parts.length ? 'The change goes to “Not in a part”.' : '')}
<div class="two"><label class="fl">Saving toward <small>(optional)</small><input class="t" name="ga" inputmode="decimal" placeholder="$" value="${it.goal?.amt ?? ''}"></label><label class="fl">Needed by<input class="t" type="month" name="gd" value="${it.goal?.due ?? ''}"></label></div>
<p class="mut small">For a big bill like car insurance or Christmas: Hub works out how much to set aside each month.</p>
<label class="check"><input type="checkbox" name="del"> Remove this earmark${t ? ` (its ${money(t)} goes back to “Not earmarked”)` : ''}</label>`, f => {
        if (f.del.checked) { if (!confirm(`Remove ${it.name}?`)) return false; E().items = E().items.filter(x => x != it); }
        else {
          const d = newAmt(f, t); if (d === false) return false;
          it.name = f.n.value.trim() || it.name;
          if (d) it.log.push({ id: uid(), d: Dt.today(), amt: d, part: null, note: 'Changed the amount', moved: false });
          const ga = num2(f.ga.value), gd = f.gd.value;
          if (ga > 0 && /^\d{4}-\d{2}$/.test(gd)) it.goal = { amt: ga, due: gd };
          else if (!f.ga.value.trim()) delete it.goal;
          else { toast('Add the month it is needed by.'); return false; }
        }
        state.save(); draw();
      });
    }
    else if ('newem' in D) sheet('New earmark', `<label class="fl">Name<input class="t" name="n" required autocapitalize="words" placeholder="e.g. Ski stuff"></label><label class="fl">Starting amount <small>(already in savings)</small><input class="t" name="a" inputmode="decimal" placeholder="$"></label>`, f => {
      const amt = num2(f.a.value);
      E().items.push({ id: uid(), name: f.n.value.trim(), parts: [], log: amt ? [{ id: uid(), d: Dt.today(), amt, part: null, note: 'Starting amount', moved: false }] : [] });
      state.save(); draw();
    }, 'Add');
  });
  draw();
}
