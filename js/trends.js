// Budget trends: planned vs spent per line, month by month.
import * as Dt from './dates.js';
import { esc, money } from './util.js';

const sum = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0);
const MS = k => Dt.fmt(k + '-01', { month: 'short' });
const MY = k => Dt.fmt(k + '-01', { month: 'short', year: '2-digit' });
const usd = v => money(Math.round(v));
const isOver = c => c.spent > c.plan + 0.005;
// a round step that gives about three lines up the side
const step = max => { const p = 10 ** Math.floor(Math.log10(max / 3)); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => max / x <= 4) || p * 10; };

export default function trends(el, b) {
  const keys = Object.keys(b.months).sort().slice(-12);
  if (!keys.length) { el.innerHTML = '<h1>Trends</h1><div class="empty"><p>This page fills in once you have a month.</p></div>'; return; }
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
    const over = done.filter(isOver).length;
    const avg = done.length ? sum(done, c => c.spent) / done.length : null;
    return { n, cells, over, avg, done: done.length };
  });
  const last = mon.length - 1, top = Math.max(1, ...mon.map(m => Math.max(m.plan, m.spent))), st = step(top), max = Math.ceil(top / st) * st, pc = v => v / max * 100;
  const chart = `<div class="tch"><div class="tcy" aria-hidden="true">${Array.from({ length: Math.round(max / st) + 1 }, (_, i) => `<span style="bottom:${i * st / max * 100}%">${i * st >= 1000 ? `$${+(i * st / 1000).toFixed(1)}k` : '$' + i * st}</span>`).join('')}</div>
<div class="tcp"><div class="tcg" aria-hidden="true">${Array.from({ length: Math.round(max / st) }, (_, i) => `<i style="bottom:${(i + 1) * st / max * 100}%"></i>`).join('')}</div>${mon.map((m, i) => `<div class="tcm${isOver(m) ? ' o' : ''}" tabindex="0" aria-label="${MY(m.k)}: spent ${money(m.spent)} of ${money(m.plan)} planned"><span class="tcb"><i style="height:${pc(m.spent)}%"></i><u style="bottom:${pc(m.plan)}%"></u>${i == last ? `<em style="bottom:${pc(m.plan) > pc(m.spent) && pc(m.plan) - pc(m.spent) < 16 ? pc(m.plan) : pc(m.spent)}%">${usd(m.spent)}</em>` : ''}</span><small>${MS(m.k)}</small>
<span class="ovtip" role="presentation"><b>${MY(m.k)}${i == last ? ' so far' : ''}</b>${[['Paychecks', m.pay], ['Planned', m.plan], ['Spent', m.spent], ['Into plans', m.saved]].map(([n, v]) => `<span>${n}<em>${money(v)}</em></span>`).join('')}</span></div>`).join('')}</div></div>
<div class="legend"><span><i class="ts"></i>Spent</span><span><i class="tso"></i>Went over</span><span><i class="tpl"></i>Planned</span></div>`;
  el.innerHTML = `<div class="phead"><div><h1>Trends</h1><p>${mon.length < 2 ? 'What you planned against what you spent. It fills in as the months go by.' : 'What you planned against what you spent.'}</p></div></div>
<div class="trtop"><section class="card">${chart}</section>
<section class="card trtab"><table><thead><tr><th></th><th>Paychecks</th><th>Planned</th><th>Spent</th><th>Into plans</th></tr></thead><tbody>
${mon.slice().reverse().map((m, i) => `<tr><th>${MY(m.k)}${i == 0 ? ' <small class="mut">so far</small>' : ''}</th><td>${usd(m.pay)}</td><td>${usd(m.plan)}</td><td class="${isOver(m) ? 'over' : ''}">${usd(m.spent)}</td><td>${usd(m.saved)}</td></tr>`).join('')}
</tbody></table></section></div>
<div class="shead"><h2>By line</h2><small>Averages and “over” count finished months only.</small></div>
<div class="trlines">${rows.map(r => `<div class="card trl"><div class="trlh"><b>${esc(r.n)}</b><small class="mut">${r.done ? `avg ${usd(r.avg)}${r.over ? `, <span class="over">over ${r.over} of ${r.done}</span>` : ', never over'}` : ''}</small></div>
<div class="trcells">${r.cells.map((c, i) => `<div class="trc${c && isOver(c) ? ' o' : ''}${i == last ? ' cur' : ''}" title="${MY(mon[i].k)}"><span>${MS(mon[i].k)}</span>${c ? `<b>${usd(c.spent)}</b><small>of ${usd(c.plan)}</small><span class="blbar"><i style="width:${c.plan ? Math.min(100, c.spent / c.plan * 100) : c.spent ? 100 : 0}%"></i></span>` : '<small class="mut">–</small>'}</div>`).join('')}</div></div>`).join('')}</div>`;
  el.querySelectorAll('.trcells').forEach(x => { x.scrollLeft = x.scrollWidth; });
}
