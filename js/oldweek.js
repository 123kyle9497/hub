// Temporary "Today" screen: the original week of sessions, kept until the new
// planner and logging screens (steps 2 and 3) replace it.
import { S, save } from './state.js';
import { $, esc } from './util.js';

const DL = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
function plates(w) {
  const e = (w - 45) / 2; if (!(e >= 0)) return 'Bar is 45 lb'; if (!e) return 'Just the bar';
  const P = [55, 35, 25, 15, 10]; let best = null;
  for (let m = 1; m < 32; m++) { const c = P.filter((_, i) => m >> i & 1); if (c.reduce((a, b) => a + b) == e && (!best || c.length < best.length)) best = c; }
  return best ? 'Each side: ' + best.join(' + ') : 'No combination of 55/35/25/15/10 makes that';
}

export default function oldweek(el) {
  const lg = k => S.log[k] || (S.log[k] = { d: [], a: '' });
  const draw = () => {
    const SES = S.ses || [];
    const calc = `<h2>Plate calculator</h2><div class="card"><div class="row"><span>Total weight (lb)</span><input type="number" inputmode="numeric" id="pw" value="225"></div><div class="row"><span id="pr">${plates(225)}</span></div></div>`;
    if (!SES.length) { el.innerHTML = `<h1>Today</h1><p class="mut">No workouts yet. The planner arrives in the next step.</p>${calc}`; return; }
    if (!SES.find(x => x.id == S.sel)) { const today = new Date().toLocaleDateString('en-CA'); S.sel = (SES.find(x => x.d >= today) || SES[SES.length - 1]).id; }
    const s = SES.find(x => x.id == S.sel); let body = '';
    if (s.ex) body = s.ex.map((e, i) => { const g = lg(s.id + i); return `<div class="ex"><b>${esc(e.n)}</b><small>${e.s} sets × ${esc(e.r)} · ${esc(e.w)}</small><div class="sets">${Array.from({ length: e.s }, (_, j) => `<button class="dot${g.d[j] ? ' on' : ''}" aria-label="Set ${j + 1}" data-act="set" data-k="${s.id + i}" data-j="${j}">${j + 1}</button>`).join('')}</div><input placeholder="What I actually did" data-a="${s.id + i}" value="${esc(g.a)}"></div>`; }).join('');
    else { const g = lg(s.id + 'r'); body = `<div class="ex"><small>${esc(s.n)}</small><div class="sets"><button class="dot${g.d[0] ? ' on' : ''}" aria-label="Done" data-act="set" data-k="${s.id}r" data-j="0">✓</button></div><input placeholder="Actual distance and pace" data-a="${s.id}r" value="${esc(g.a)}"></div>`; }
    el.innerHTML = `<h1>This week</h1><p class="mut" style="margin-top:-8px">Your current plan. The new planner and logging come in the next steps.</p><div class="chips">${SES.map(x => `<button class="chip${x.id == s.id ? ' on' : ''}" data-act="sel" data-id="${x.id}"><small>${DL(x.d)}</small>${esc(x.t)}</button>`).join('')}</div>
<h2>${esc(s.t)}</h2><div class="card">${body}</div>${calc}`;
  };
  el.addEventListener('input', e => {
    const t = e.target;
    if (t.id == 'pw') { $('#pr', el).textContent = plates(+t.value); return; }
    if (t.dataset.a) { lg(t.dataset.a).a = t.value; save(); }
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act == 'sel') S.sel = b.dataset.id;
    else { const g = lg(b.dataset.k); g.d[b.dataset.j] = !g.d[b.dataset.j]; }
    save(); draw();
  });
  draw();
}
