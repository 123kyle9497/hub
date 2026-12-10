// Budget trends: planned vs spent per line, month by month.
import * as Dt from './dates.js';
import { esc, money } from './util.js';

const sum = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0);
const MS = k => Dt.fmt(k + '-01', { month: 'short' });
const MY = k => Dt.fmt(k + '-01', { month: 'short', year: '2-digit' });

export default function trends(el, b) {
  const keys = Object.keys(b.months).sort().slice(-12);
  if (keys.length < 2) {
    el.innerHTML = `<h1>Trends</h1><p class="mut">Trends show up once you have two months. Use “Start next month” at the bottom of the month page when the time comes, and this page fills in.</p>`;
    if (!keys.length) return;
  }
  // per month totals
  const mon = keys.map(k => {
    const m = b.months[k], sp = l => sum(m.ev.filter(e => e.kind == 'spend' && e.line == l.id), e => e.amt);
    const lines = m.lines.map(l => ({ name: l.name, plan: +l.plan || 0, spent: sp(l) }));
    return { k, lines, plan: sum(lines, l => l.plan), spent: sum(lines, l => l.spent), pay: sum(m.pay, p => p.amt), saved: sum(m.plans, l => sp(l)) };
  });
  // per line name across months
  const names = [...new Set(mon.flatMap(m => m.lines.map(l => l.name)))];
  const rows = names.map(n => {
    const cells = mon.map(m => m.lines.find(l => l.name == n) || null);
    const done = cells.slice(0, -1).filter(Boolean);           // finished months only
    const over = done.filter(c => c.spent > c.plan + 0.005).length;
    const avg = done.length ? sum(done, c => c.spent) / done.length : null;
    return { n, cells, over, avg, done: done.length };
  });
  const max = Math.max(1, ...mon.map(m => Math.max(m.plan, m.spent)));
  const W = 320, H = 130, bw = W / mon.length;
  const chart = `<svg viewBox="0 0 ${W} ${H + 16}" class="trchart" role="img" aria-label="Planned and spent by month">
${mon.map((m, i) => { const x = i * bw, ph = m.plan / max * H, sh = m.spent / max * H;
  return `<rect x="${x + bw * .18}" y="${H - ph}" width="${bw * .3}" height="${ph}" class="tp"><title>${MY(m.k)} planned ${money(m.plan)}</title></rect><rect x="${x + bw * .5}" y="${H - sh}" width="${bw * .3}" height="${sh}" class="${m.spent > m.plan ? 'tso' : 'ts'}"><title>${MY(m.k)} spent ${money(m.spent)}</title></rect><text x="${x + bw / 2}" y="${H + 13}" text-anchor="middle">${MS(m.k)}</text>`; }).join('')}
</svg>`;
  const last = mon.length - 1;
  el.innerHTML = `<h1>Trends</h1>
<div class="card">${chart}<div class="legend"><span><i class="tp"></i>Planned</span><span><i class="ts"></i>Spent</span><span><i class="tso"></i>Over plan</span></div></div>
<h2>By month</h2>
<div class="card trtab"><table><thead><tr><th></th><th>Paychecks</th><th>Planned</th><th>Spent</th><th>Into plans</th></tr></thead><tbody>
${mon.slice().reverse().map((m, i) => `<tr><th>${MY(m.k)}${i == 0 ? ' <small class="mut">so far</small>' : ''}</th><td>${money(m.pay)}</td><td>${money(m.plan)}</td><td class="${m.spent > m.plan ? 'over' : ''}">${money(m.spent)}</td><td>${money(m.saved)}</td></tr>`).join('')}
</tbody></table></div>
<h2>By line</h2>
<p class="mut small">Spent against plan in each month. Red means it went over. “Avg” and “over” count finished months only.</p>
<div class="trlines">${rows.map(r => `<div class="card trl"><div class="trlh"><b>${esc(r.n)}</b><small class="mut">${r.done ? `avg ${money(r.avg)}${r.over ? ` · <span class="over">over ${r.over} of ${r.done}</span>` : ' · never over'}` : 'this month only'}</small></div>
<div class="trcells">${r.cells.map((c, i) => `<div class="trc${c && c.spent > c.plan + 0.005 ? ' o' : ''}${i == last ? ' cur' : ''}" title="${MY(mon[i].k)}"><span>${MS(mon[i].k)}</span>${c ? `<b>${money(Math.round(c.spent))}</b><small>/ ${money(Math.round(c.plan))}</small>` : '<small class="mut">—</small>'}</div>`).join('')}</div></div>`).join('')}</div>`;
}
