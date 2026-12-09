// Exercise autocomplete: type a name, pick from the library, or create a new one.
// Used by circuits now, and by the workout planner next.
import * as X from './exercises.js';
import { CATS, catDot, catColor, esc, toast } from './util.js';

export function picker(host, { placeholder = 'Add exercise…', filter = () => true, cats = CATS, onPick }) {
  host.innerHTML = `<div class="picker"><input class="t" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="words"><div class="pdrop" hidden></div></div>`;
  const inp = host.querySelector('input'), drop = host.querySelector('.pdrop');
  const show = () => {
    const q = inp.value.trim();
    if (!q) { drop.hidden = true; return; }
    const m = X.search(q).filter(filter).slice(0, 8);
    const exact = X.all().some(e => e.name.toLowerCase() == q.toLowerCase());
    drop.innerHTML = m.map(e => `<button type="button" data-id="${e.id}">${catDot(e.category)}${esc(e.name)}<small>${e.category}</small></button>`).join('') +
      (exact ? '' : `<div class="pnew">Create “${esc(q)}” as:<div class="seg">${cats.map(c => `<button type="button" data-new="${c}" style="--c:${catColor(c)}">${c}</button>`).join('')}</div></div>`);
    drop.hidden = false;
  };
  inp.addEventListener('input', show);
  inp.addEventListener('focus', show);
  inp.addEventListener('blur', () => setTimeout(() => { if (!host.contains(document.activeElement)) drop.hidden = true; }, 250));
  inp.addEventListener('keydown', e => { if (e.key == 'Enter') { e.preventDefault(); drop.querySelector('button')?.click(); } });
  drop.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the input on desktop
  drop.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    let ex;
    if (b.dataset.id) ex = X.byId(b.dataset.id);
    else {
      try { ex = await X.save({ name: inp.value.trim(), category: b.dataset.new }); toast(`Added “${ex.name}” to your library`); }
      catch (err) { toast(err.message); return; }
    }
    inp.value = ''; drop.hidden = true;
    onPick(ex);
  });
  return inp;
}
