// Body: daily steps and weight. Steps can come from an Apple Shortcut (see setup below),
// since a web page can't read Apple Health itself.
import { ctx, cache } from './db.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import * as Dt from './dates.js';
import { esc, toast } from './util.js';

let list = cache.get('daily', []), loadErr = '', token = null;
const subs = new Set();
const emit = () => { cache.set('daily', list); subs.forEach(f => f()); };
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
const why = e => e?.message || 'unknown error';
const missing = e => /daily_log|ingest_tokens|schema cache|does not exist/i.test(why(e));

export const days = () => list;
export async function refresh() {
  if (!ctx.sb || !ctx.user) return;
  const { data, error } = await ctx.sb.from('daily_log').select('date,steps,weight').order('date');
  if (error) { loadErr = missing(error) ? 'setup' : why(error); emit(); return; }
  loadErr = ''; list = data; emit();
}
async function put(date, patch) {
  if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.');
  const old = list.find(x => x.date == date) || { date, steps: null, weight: null };
  const row = { ...old, ...patch, date, updated_at: new Date().toISOString() };
  if (row.steps == null && row.weight == null) {
    const { error } = await ctx.sb.from('daily_log').delete().eq('date', date);
    if (error) throw new Error(why(error));
    list = list.filter(x => x.date != date);
  } else {
    const { error } = await ctx.sb.from('daily_log').upsert(row);
    if (error) throw new Error(missing(error) ? 'Run supabase/007_body.sql in Supabase first.' : why(error));
    list = [...list.filter(x => x.date != date), { date, steps: row.steps, weight: row.weight }].sort((a, b) => a.date.localeCompare(b.date));
  }
  emit();
}
async function loadToken() {
  const { data } = await ctx.sb.from('ingest_tokens').select('token').order('created_at', { ascending: false }).limit(1);
  token = data?.[0]?.token || '';
}
async function newToken() {
  const t = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  await ctx.sb.from('ingest_tokens').delete().neq('token', '');
  const { error } = await ctx.sb.from('ingest_tokens').insert({ token: t });
  if (error) throw new Error(why(error));
  token = t;
}

const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const k = n => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${n}`);
const GOAL = 10000;

export default function body(el) {
  let range = cache.get('body-range', 90), showSetup = false;
  const draw = () => {
    const td = Dt.today(), from = Dt.addDays(td, -range + 1);
    if (loadErr == 'setup') {
      el.innerHTML = `<h1>Body</h1><div class="card"><p><b>One step first.</b></p><p class="mut">In Supabase, open SQL Editor → New query, paste the contents of <code>supabase/007_body.sql</code>, and press Run. Then come back here.</p><button data-retry>I ran it</button></div>`;
      return;
    }
    const inR = list.filter(x => x.date >= from && x.date <= td);
    const steps = inR.filter(x => x.steps != null), wts = list.filter(x => x.weight != null);
    const tdRow = list.find(x => x.date == td), last7 = list.filter(x => x.date > Dt.addDays(td, -7) && x.steps != null);
    const lastW = wts.at(-1), monthAgo = [...wts].reverse().find(x => x.date <= Dt.addDays(td, -30));
    const hit = steps.filter(x => x.steps >= GOAL).length;
    el.innerHTML = `<h1>Body</h1><div class="cols"><div class="c2"><section style="order:1"><div class="tiles">
<div class="tile"><b>${tdRow?.steps != null ? tdRow.steps.toLocaleString() : '—'}</b><span>Steps today</span></div>
<div class="tile"><b>${last7.length ? Math.round(avg(last7.map(x => x.steps))).toLocaleString() : '—'}</b><span>Avg steps, 7 days</span></div>
<div class="tile"><b>${lastW ? lastW.weight : '—'}</b><span>${lastW ? `lb · ${Dt.fmt(lastW.date, { month: 'short', day: 'numeric' })}` : 'Weight'}</span></div>
<div class="tile"><b>${lastW && monthAgo ? `${lastW.weight - monthAgo.weight > 0 ? '+' : ''}${+(lastW.weight - monthAgo.weight).toFixed(1)}` : '—'}</b><span>lb vs a month ago</span></div>
</div>
<form class="card bodyform"><div class="three"><label class="fl">Day<input class="t" type="date" name="d" value="${td}" max="${td}"></label><label class="fl">Weight<input class="t" name="w" inputmode="decimal" placeholder="lb" value="${tdRow?.weight ?? ''}"></label><label class="fl">Steps<input class="t" name="s" inputmode="numeric" placeholder="steps" value="${tdRow?.steps ?? ''}"></label></div><button class="p wide">Save</button></form>
</section><section style="order:4"><h2>iPhone steps</h2>
<div class="card">${showSetup ? setup() : `<p class="mut" style="margin-top:0">Your iPhone counts steps in the Health app. A Shortcut can send each day's total here automatically.</p><button data-setup>${token ? 'Show setup' : 'Set it up'}</button>`}</div>
<h2>Recent days</h2>
<div class="card">${[...list].reverse().slice(0, 14).map(x => `<div class="row"><span>${Dt.fmt(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span class="rr2">${x.steps != null ? `<span>${x.steps.toLocaleString()} steps</span>` : ''}${x.weight != null ? `<b>${x.weight} lb</b>` : ''}<button class="sm ghostb" data-edit="${x.date}" aria-label="Edit">⋯</button></span></div>`).join('') || '<p class="mut">Nothing logged yet.</p>'}</div>
${loadErr ? `<p class="mut small">Couldn't load: ${esc(loadErr)}</p>` : ''}</section></div><div class="c1"><section style="order:3"><div class="chips rng">${[[30, '1 month'], [90, '3 months'], [365, '1 year']].map(([n, l]) => `<button class="chip${n == range ? ' on' : ''}" data-r="${n}">${l}</button>`).join('')}</div>
<h2>Weight</h2><div class="card">${wchart(wts.filter(x => x.date >= from), from, td)}</div>
<h2>Steps</h2><div class="card">${schart(steps, from, td)}<p class="mut small" style="margin:8px 0 0">${steps.length ? `${hit} of ${steps.length} days at ${k(GOAL)}+ · average ${Math.round(avg(steps.map(x => x.steps))).toLocaleString()}` : 'No steps yet. Set up the iPhone Shortcut below, or type them in above.'}</p></div>
</section></div></div>`;
  };
  const field = (label, v) => `<div class="cfield"><span class="mut small">${label}</span><div class="cf"><code>${esc(v)}</code><button type="button" class="sm" data-copy="${esc(v)}">Copy</button></div></div>`;
  const setup = () => token ? `<ol class="steps">
<li>Open the <b>Shortcuts</b> app → <b>+</b> to make a new shortcut. Name it <b>Send steps to Hub</b>.</li>
<li>Add <b>Find Health Samples</b>: Type is <b>Steps</b>, Start Date is <b>Today</b>.</li>
<li>Add <b>Calculate Statistics</b>: <b>Sum</b> of Health Samples.</li>
<li>Add <b>Format Date</b>: Current Date, Date Format <b>Custom</b>, <code>yyyy-MM-dd</code>.</li>
<li>Add <b>Get Contents of URL</b> with this URL:${field('URL', `${SUPABASE_URL}/rest/v1/rpc/log_steps`)}
Tap ▸ to show more. Method <b>POST</b>. Add two Headers:${field('Header: apikey', SUPABASE_KEY)}${field('Header: Content-Type', 'application/json')}
Request Body <b>JSON</b>, three fields:${field('p_token (Text)', token)}<div class="cfield"><span class="mut small">p_date (Text)</span> → the <b>Formatted Date</b> variable</div><div class="cfield"><span class="mut small">p_steps (Number)</span> → the <b>Statistics Result</b> variable</div></li>
<li>Run it once with ▶. It should show <code>"saved"</code>, and today's steps appear here after a refresh.</li>
<li>Go to the <b>Automation</b> tab → <b>+</b> → <b>Time of Day</b>: 11:45 PM, Daily, <b>Run Immediately</b> → pick <b>Send steps to Hub</b>.</li>
</ol>
<p class="mut small">Got a smart scale that writes to Health? Add another Find Health Samples (Type <b>Weight</b>, sort latest first, limit 1) and a <code>p_weight</code> Number field.</p>
<p class="mut small">The code only lets the Shortcut add steps and weight. It can't read anything. Keep it to yourself; if it gets out, make a new one and the old one stops working.</p>
<div class="two"><button data-newtoken>Make a new code</button><button data-hide>Done</button></div>`
    : `<p class="mut" style="margin-top:0">First Hub makes a private code for your Shortcut.</p><button class="p" data-newtoken>Make my code</button>`;

  el.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, d = f.d.value;
    if (!Dt.isDate(d)) return toast('Pick a day.');
    // saves exactly what's in the boxes; an empty box clears that number for the day
    const patch = { weight: null, steps: null };
    if (f.w.value.trim() !== '') { const w = parseFloat(f.w.value.replace(',', '.')); if (!(w > 50 && w < 700)) return toast('That weight looks off.'); patch.weight = Math.round(w * 10) / 10; }
    if (f.s.value.trim() !== '') { const s = parseInt(f.s.value.replace(/[,\s]/g, '')); if (!(s >= 0 && s < 200000)) return toast('That step count looks off.'); patch.steps = s; }
    const had = list.find(x => x.date == d);
    if (patch.weight == null && patch.steps == null && !had) return toast('Enter a weight or steps.');
    if (patch.weight == null && patch.steps == null && !confirm(`Clear ${Dt.fmt(d, { month: 'short', day: 'numeric' })}?`)) return;
    try { await put(d, patch); toast('Saved'); } catch (err) { toast(err.message); }
  });
  el.addEventListener('change', e => { if (e.target.name == 'd') { const f = e.target.form, x = list.find(r => r.date == e.target.value); f.w.value = x?.weight ?? ''; f.s.value = x?.steps ?? ''; } });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.r) { range = +D.r; cache.set('body-range', range); draw(); }
    else if ('retry' in D) refresh();
    else if ('setup' in D) { showSetup = true; if (token == null) { try { await loadToken(); } catch { token = ''; } } draw(); }
    else if ('hide' in D) { showSetup = false; draw(); }
    else if ('newtoken' in D) {
      if (token && !confirm('Make a new code? The Shortcut stops working until you paste the new code into it.')) return;
      try { await newToken(); draw(); } catch (err) { toast(err.message); }
    }
    else if (D.copy != null) { try { await navigator.clipboard.writeText(D.copy); toast('Copied'); } catch { toast('Copy failed; press and hold to copy.'); } }
    else if (D.edit) {
      const x = list.find(r => r.date == D.edit); if (!x) return;
      const f = el.querySelector('.bodyform'); f.d.value = x.date; f.w.value = x.weight ?? ''; f.s.value = x.steps ?? '';
      f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.w.focus();
    }
  });
  draw(); refresh();
  const off = onChange(() => { if (!el.isConnected) return off(); if (!el.contains(document.activeElement) || document.activeElement.tagName == 'BUTTON') draw(); });
}

// ---------- charts (plain SVG) ----------
const W_ = 340, H_ = 150, L = 34, R = 8, T = 10, B = 20;
const xs = (from, to) => { const a = Dt.parse(from).getTime(), z = Dt.parse(to).getTime() || a + 1; return d => L + (Dt.parse(d).getTime() - a) / Math.max(864e5, z - a) * (W_ - L - R); };
const axis = (from, to, x) => {
  const out = [], n = Math.round((Dt.parse(to) - Dt.parse(from)) / 864e5), step = n > 120 ? 2 : 1;
  for (let m = Dt.addMonths(from.slice(0, 7), 1), i = 0; m + '-01' <= to; m = Dt.addMonths(m, 1), i++) if (i % step == 0) out.push(`<text x="${x(m + '-01')}" y="${H_ - 5}" text-anchor="middle">${Dt.fmt(m + '-01', { month: 'short' })}</text>`);
  if (n <= 31) for (let d = from; d <= to; d = Dt.addDays(d, 7)) out.push(`<text x="${x(d)}" y="${H_ - 5}" text-anchor="middle">${Dt.fmt(d, { month: 'numeric', day: 'numeric' })}</text>`);
  return out.join('');
};
function wchart(pts, from, to) {
  if (!pts.length) return '<p class="mut empty">Log your weight above to see the trend.</p>';
  const x = xs(from, to), vs = pts.map(p => +p.weight);
  let lo = Math.min(...vs), hi = Math.max(...vs); const pad = Math.max(1, (hi - lo) * 0.2); lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad);
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H_ - T - B);
  // 7-day rolling average smooths out daily water-weight swings
  const roll = pts.map(p => ({ d: p.date, v: avg(pts.filter(q => q.date <= p.date && q.date > Dt.addDays(p.date, -7)).map(q => +q.weight)) }));
  const grid = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${L}" x2="${W_ - R}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('');
  return `<svg viewBox="0 0 ${W_} ${H_}" class="bchart" role="img" aria-label="Weight over time">${grid}${axis(from, to, x)}
${pts.map(p => `<circle cx="${x(p.date)}" cy="${y(p.weight)}" r="3" class="wd"><title>${Dt.fmt(p.date, { month: 'short', day: 'numeric' })}: ${p.weight} lb</title></circle>`).join('')}
${roll.length > 1 ? `<path d="M${roll.map(p => `${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join('L')}" class="wl"/>` : ''}</svg>
<p class="legend"><span><i class="cdot" style="--c:var(--mut)"></i>Each weigh-in</span><span><i class="ln" style="--c:var(--acc)"></i>7-day average</span></p>`;
}
function schart(pts, from, to) {
  if (!pts.length) return '<p class="mut empty">No steps yet.</p>';
  const x = xs(from, to), hi = Math.max(GOAL * 1.2, ...pts.map(p => p.steps)), y = v => T + (1 - v / hi) * (H_ - T - B);
  const n = Math.round((Dt.parse(to) - Dt.parse(from)) / 864e5) + 1, bw = Math.max(1, (W_ - L - R) / n * 0.7);
  return `<svg viewBox="0 0 ${W_} ${H_}" class="bchart" role="img" aria-label="Steps per day">
${[0, GOAL].map(v => `<line x1="${L}" x2="${W_ - R}" y1="${y(v)}" y2="${y(v)}" class="gl${v ? ' goal' : ''}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${k(v)}</text>`).join('')}${axis(from, to, x)}
${pts.map(p => `<rect x="${x(p.date) - bw / 2}" y="${y(p.steps)}" width="${bw}" height="${y(0) - y(p.steps)}" class="${p.steps >= GOAL ? 'sh' : 'sl'}"><title>${Dt.fmt(p.date, { weekday: 'short', month: 'short', day: 'numeric' })}: ${p.steps.toLocaleString()} steps</title></rect>`).join('')}</svg>`;
}
