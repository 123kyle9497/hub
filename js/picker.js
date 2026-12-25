// Exercise autocomplete: type a name, pick from the library, or create a new one.
// Used by the workout planner, Today and the library's merge.
// With nothing typed it offers the exercises you've done most recently.
// Arrow keys move through the list, Enter picks, Escape closes.
import * as X from './exercises.js';
import * as W from './workouts.js';
import * as Dt from './dates.js';
import { CATS, catDot, catColor, esc, toast } from './util.js';

// exercise id -> the last date this person did it, newest first
function recent(person) {
  const td = Dt.today(), seen = new Map();
  const did = it => it.status != 'skipped' && [...(it.actual?.sets || []), ...(it.actual?.segs || [])].some(a => a.done);
  for (const w of [...W.all()].filter(w => w.date <= td && W.personOf(w) == person).sort((a, b) => b.date.localeCompare(a.date)))
    for (const it of w.items || []) if (it.ex && !seen.has(it.ex) && (did(it) || (w.completed && it.status != 'skipped'))) seen.set(it.ex, w.date);
  return seen;
}

export function picker(host, { placeholder = 'Add exercise…', filter = () => true, cats = CATS, onPick, person }) {
  host.innerHTML = `<div class="picker"><input class="t" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="words" role="combobox" aria-expanded="false"><div class="pdrop" role="listbox" hidden></div></div>`;
  const inp = host.querySelector('input'), drop = host.querySelector('.pdrop');
  let at = 0;
  const opts = () => [...drop.querySelectorAll('button[data-id],button[data-new]')];
  const mark = () => opts().forEach((b, i) => b.classList.toggle('act', i == at));
  const show = () => {
    const q = inp.value.trim(), last = recent((typeof person == 'function' ? person() : person) || W.defaultPerson());
    const when = id => last.has(id) ? `last ${Dt.fmt(last.get(id), { month: 'short', day: 'numeric' })}` : '';
    let m, head = '';
    if (!q) {
      m = [...last.keys()].map(X.byId).filter(e => e && !e.archived && filter(e)).slice(0, 8);
      if (!m.length) { drop.hidden = true; inp.setAttribute('aria-expanded', 'false'); return; }
      head = '<div class="phd">Recently done</div>';
    } else m = X.search(q).filter(filter).slice(0, 8);
    const exact = X.all().some(e => e.name.toLowerCase() == q.toLowerCase());
    drop.innerHTML = head + m.map(e => `<button type="button" data-id="${e.id}" role="option">${catDot(e.category)}<span>${esc(e.name)}</span><small>${when(e.id) || e.category}</small></button>`).join('') +
      (!q || exact ? '' : `<div class="pnew">Create “${esc(q)}” as:<div class="seg">${cats.map(c => `<button type="button" data-new="${c}" style="--c:${catColor(c)}">${c}</button>`).join('')}</div></div>`);
    at = 0; mark();
    drop.hidden = false; inp.setAttribute('aria-expanded', 'true');
  };
  inp.addEventListener('input', show);
  inp.addEventListener('focus', show);
  inp.addEventListener('blur', () => setTimeout(() => { if (!host.contains(document.activeElement)) { drop.hidden = true; inp.setAttribute('aria-expanded', 'false'); } }, 250));
  inp.addEventListener('keydown', e => {
    const o = opts();
    if (e.key == 'ArrowDown' || e.key == 'ArrowUp') {
      e.preventDefault(); if (drop.hidden) return show();
      at = (at + (e.key == 'ArrowDown' ? 1 : -1) + o.length) % Math.max(1, o.length); mark(); o[at]?.scrollIntoView({ block: 'nearest' });
    }
    else if (e.key == 'Enter') { e.preventDefault(); if (!drop.hidden) o[at]?.click(); }
    // the first Escape only puts the list away; the form around it stays open
    else if (e.key == 'Escape' && !drop.hidden) { e.stopPropagation(); drop.hidden = true; inp.setAttribute('aria-expanded', 'false'); }
  });
  drop.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the input on desktop
  drop.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    let ex;
    if (b.dataset.id) ex = X.byId(b.dataset.id);
    else if (b.dataset.new) {
      try { ex = await X.save({ name: inp.value.trim(), category: b.dataset.new }); toast(`Added “${ex.name}” to your library`); }
      catch (err) { toast(err.message); return; }
    } else return;
    inp.value = ''; drop.hidden = true;
    onPick(ex);
  });
  return inp;
}
