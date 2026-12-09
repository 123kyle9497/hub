import { S, save, store } from './state.js';
import { $, esc } from './util.js';

const $f = n => (n < 0 ? '−$' : '$') + Math.abs(+n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
const ML = k => new Date(k + '-01T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export default function budget(el) {
  const draw = () => {
    if (!S.months[S.m]) S.months[S.m] = { cash: 0, bills: [], alloc: [] };
    const k = S.m, M = S.months[k], keys = Object.keys(S.months).sort().reverse();
    const rows = l => M[l].map((r, i) => `<div class="row"><span>${esc(r[0])}</span><input type="number" inputmode="decimal" aria-label="${esc(r[0])}" data-l="${l}" data-i="${i}" value="${r[1]}"></div>`).join('');
    const add = l => `<div class="bar"><input placeholder="Add item" id="n-${l}"><input class="n" type="number" inputmode="decimal" placeholder="$" id="a-${l}"><button data-act="add" data-l="${l}">Add</button></div>`;
    el.innerHTML = `<h1>Budget</h1><div class="bar"><select id="mon">${keys.map(x => `<option value="${x}"${x == k ? ' selected' : ''}>${ML(x)}</option>`).join('')}</select><button data-act="next">Start next month</button></div>
<div class="big"><span>Left this month</span><b id="left"></b></div>
<h2>Cash available</h2><div class="card"><div class="row"><span>Cash</span><input type="number" inputmode="decimal" id="cash" value="${M.cash}"></div></div>
<h2>Bills and spending</h2><div class="card">${rows('bills')}<div class="row tot"><span>After bills</span><span id="total"></span></div></div>${add('bills')}
<h2>Set aside this month</h2>${M.alloc.length ? `<div class="card">${rows('alloc')}</div>` : ''}${add('alloc')}
<h2>Earmarks</h2><div class="card"><div class="row"><span>Spendable cash</span><input type="number" inputmode="decimal" id="ecash" value="${S.ear.cash}"></div>${S.ear.items.map((r, i) => `<div class="row"><span>${esc(r[0])}</span><input type="number" inputmode="decimal" aria-label="${esc(r[0])}" data-e="${i}" value="${r[1]}"></div>`).join('')}<div class="row tot"><span>Not yet assigned</span><span id="eleft"></span></div></div>`;
    tot();
  };
  const tot = () => {
    const M = S.months[S.m], sum = l => M[l].reduce((a, r) => a + r[1], 0), t = M.cash - sum('bills'), l = t - sum('alloc'), e = S.ear.cash - S.ear.items.reduce((a, r) => a + r[1], 0);
    for (const [id, v] of [['total', t], ['left', l], ['eleft', e]]) { const x = $('#' + id, el); if (x) { x.textContent = $f(v); x.classList.toggle('neg', v < 0); } }
  };
  el.addEventListener('input', e => {
    const t = e.target, M = S.months[S.m];
    if (t.dataset.l) M[t.dataset.l][t.dataset.i][1] = +t.value || 0;
    else if (t.id == 'cash') M.cash = +t.value || 0;
    else if (t.id == 'ecash') S.ear.cash = +t.value || 0;
    else if (t.dataset.e) S.ear.items[t.dataset.e][1] = +t.value || 0;
    else return;
    save(); tot();
  });
  el.addEventListener('change', e => { if (e.target.id == 'mon') { S.m = e.target.value; store(); draw(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const D = b.dataset;
    if (D.act == 'add') {
      const n = $('#n-' + D.l, el).value.trim(); if (!n) return;
      S.months[S.m][D.l].push([n, +$('#a-' + D.l, el).value || 0]);
    } else if (D.act == 'next') {
      const [y, m] = S.m.split('-').map(Number), d = new Date(y, m, 1), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      if (!S.months[k]) S.months[k] = { cash: 0, bills: S.months[S.m].bills.map(r => [r[0], r[1]]), alloc: S.months[S.m].alloc.map(r => [r[0], r[1]]) };
      S.m = k;
    }
    save(); draw();
  });
  draw();
}
