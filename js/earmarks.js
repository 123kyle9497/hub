// Earmarks: money in savings set aside for things (Roof, Ski stuff…), each with optional parts.
// Balances come from a log of adds and takes, so every change can be undone.
import * as state from './state.js';
import * as Dt from './dates.js';
import { esc, money, num2, sheet, toast } from './util.js';

const uid = () => crypto.randomUUID().slice(0, 8);
const r2 = v => Math.round(v * 100) / 100;

export function setupEarmarks(S) {
  if (S.e) return;
  S.e = { bal: +S.ear?.cash || 0, items: (S.ear?.items || []).map(([n, v]) => ({ id: uid(), name: n, parts: [], log: +v ? [{ id: uid(), d: Dt.today(), amt: +v, part: null, note: 'Starting amount', moved: false }] : [] })) };
}
const E = () => state.S.e;
const bal = (it, part) => r2(it.log.filter(l => part === undefined || (l.part || null) == part).reduce((a, l) => a + l.amt, 0));

export default function earmarks(el) {
  const open = new Set();
  const draw = () => {
    const e = E(), total = r2(e.items.reduce((a, it) => a + bal(it), 0)), free = r2(e.bal - total);
    el.innerHTML = `<h1>Earmarks</h1>
<div class="tiles two-t"><div class="tile"><b data-t="total">${money(total)}</b><span>Earmarked</span></div><div class="tile hl"><b data-t="free" class="${free < 0 ? 'neg' : ''}">${money(free)}</b><span>Not earmarked</span></div></div>
<div class="card" style="margin-top:8px"><div class="row"><span>Savings balance</span><input inputmode="decimal" data-sbal value="${e.bal}" aria-label="Savings balance"></div></div>
<p class="mut small">The money in the account your earmarks live in. “Not earmarked” is what's in it that isn't set aside for anything yet.</p>
${e.items.map(it => {
      const t = bal(it), gen = bal(it, null), hist = open.has(it.id);
      return `<section class="em" data-id="${it.id}">
<div class="emh"><h2>${esc(it.name)}</h2><b class="${t < 0 ? 'neg' : ''}">${money(t)}</b><button class="sm ghostb" data-emedit aria-label="Edit ${esc(it.name)}">⋯</button></div>
${it.parts.length ? `<div class="emp">${it.parts.map(p => `<div class="row"><span>${esc(p.name)}</span><span class="rr2"><b>${money(bal(it, p.id))}</b><button class="sm ghostb" data-part="${p.id}" aria-label="Edit ${esc(p.name)}">⋯</button></span></div>`).join('')}${gen ? `<div class="row"><span class="mut">Not in a part</span><b>${money(gen)}</b></div>` : ''}</div>` : ''}
<div class="emf"><button class="sm p" data-add>+ Add</button><button class="sm" data-take>− Take</button><button class="sm" data-newpart>+ Part</button><button class="sm ghostb" data-hist aria-expanded="${hist}">${hist ? 'Hide history' : 'History'}</button></div>
${hist ? `<div class="evl">${it.log.length ? [...it.log].reverse().map(l => `<div class="evr"><span>${Dt.fmt(l.d, { month: 'short', day: 'numeric' })}</span><span class="${l.amt < 0 ? 'neg' : ''}">${l.amt < 0 ? '−' : '+'}${money(Math.abs(l.amt))}${l.part ? ` · ${esc(it.parts.find(p => p.id == l.part)?.name || '')}` : ''}${l.note ? ` · ${esc(l.note)}` : ''}</span><button class="sm" data-undo="${l.id}">Undo</button></div>`).join('') : '<p class="mut small">No history yet.</p>'}</div>` : ''}
</section>`;
    }).join('') || '<p class="mut">No earmarks yet.</p>'}
<button class="more" data-newem>+ New earmark</button>`;
  };
  const paint = () => {
    const e = E(), total = r2(e.items.reduce((a, it) => a + bal(it), 0)), free = r2(e.bal - total);
    const f = el.querySelector('[data-t=free]'); f.textContent = money(free); f.classList.toggle('neg', free < 0);
  };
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
      sheet(`Edit ${p.name}`, `<label class="fl">Name<input class="t" name="n" value="${esc(p.name)}"></label><label class="check"><input type="checkbox" name="del"> Remove this part${pb ? ` (its ${money(pb)} stays in ${esc(it.name)})` : ''}</label>`, f => {
        if (f.del.checked) { it.log.forEach(l => { if (l.part == p.id) l.part = null; }); it.parts = it.parts.filter(x => x != p); }
        else p.name = f.n.value.trim() || p.name;
        state.save(); draw();
      });
    }
    else if ('emedit' in D) {
      const t = bal(it);
      sheet(`Edit ${it.name}`, `<label class="fl">Name<input class="t" name="n" value="${esc(it.name)}"></label><label class="check"><input type="checkbox" name="del"> Remove this earmark${t ? ` (its ${money(t)} goes back to “Not earmarked”)` : ''}</label>`, f => {
        if (f.del.checked) { if (!confirm(`Remove ${it.name}?`)) return false; E().items = E().items.filter(x => x != it); }
        else it.name = f.n.value.trim() || it.name;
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
