// Body: daily steps and weight, and what was eaten (foodview.js) beside them. Steps can come from an Apple Shortcut
// (see setup below), since a web page can't read Apple Health itself.
import { ctx, cache, everything, says } from './db.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import * as Dt from './dates.js';
import * as Food from './food.js';
import * as Fuel from './fuel.js';
import * as W from './workouts.js';
import food, { NAMES, num, span } from './foodview.js';
import { esc, toast } from './util.js';

let list = cache.get('daily', []), loadErr = '', token = null;
const subs = new Set();
let edits = 0;
const emit = () => { edits++; cache.set('daily', list); subs.forEach(f => f()); };
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
const why = says;
const missing = e => /daily_log|ingest_tokens|schema cache|does not exist/i.test(why(e));

export const days = () => list;
export async function refresh() {
  if (!ctx.sb || !ctx.user) return;
  const at = edits, { data, error } = await everything('daily_log', 'date,steps,weight', 'date');
  if (at != edits) return refresh();   // something changed here meanwhile, so this answer is already old
  if (error) { loadErr = missing(error) ? 'setup' : why(error); emit(); return; }
  loadErr = ''; list = data; emit();
}
// Only what was changed goes to the server: the iPhone may have sent newer steps for that day in the meantime.
async function put(date, patch) {
  if (!ctx.sb || !ctx.user) throw new Error('Not connected. Check your signal and try again.');
  const { data: row, error } = await ctx.sb.from('daily_log').upsert({ date, ...patch, updated_at: new Date().toISOString() }).select('date,steps,weight').single();
  if (error) throw new Error(missing(error) ? 'Run supabase/007_body.sql in Supabase first.' : why(error));
  const none = row.steps == null && row.weight == null;
  if (none) { const { error } = await ctx.sb.from('daily_log').delete().eq('date', date); if (error) throw new Error(why(error)); }
  list = [...list.filter(x => x.date != date), ...(none ? [] : [{ date, steps: row.steps, weight: row.weight }])].sort((a, b) => a.date.localeCompare(b.date));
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
const k = n => (n >= 1000 ? `${+(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${n}`);
const GOAL = 10000;

export default function body(el, [day] = []) {
  let range = cache.get('body-range', 90), showSetup = false, charts = () => {}, part = cache.get('food-part', 'kcal');
  const eats = food(Dt.isDate(day) ? day : null);   // one piece, that lives on while the rest of the page is drawn again: something may be typed in it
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
    const hit = steps.filter(x => x.steps >= GOAL).length, inW = wts.filter(x => x.date >= from), ate = Food.days(), inF = ate.filter(x => x.date >= from && x.date <= td);
    // no empty stretch at the start when there's less than the whole range to show
    const first = [inR[0]?.date || td, inF[0]?.date || td, Dt.addDays(td, -20)].sort()[0], start = first > from ? first : from;
    const rec = new Map([...ate.slice(-14).map(x => [x.date, { date: x.date, x }])]); for (const x of list.slice(-14)) rec.set(x.date, { ...rec.get(x.date), ...x });
    el.innerHTML = `<h1>Body</h1><div class="cols"><div class="c2"><section style="order:1"><div class="tiles">
<div class="tile"><b>${tdRow?.steps != null ? tdRow.steps.toLocaleString() : '—'}</b><span>Steps today</span></div>
<div class="tile"><b>${last7.length ? Math.round(avg(last7.map(x => x.steps))).toLocaleString() : '—'}</b><span>Avg steps, 7 days</span></div>
<div class="tile"><b>${lastW ? lastW.weight : '—'}</b><span>${lastW ? `lb · ${Dt.fmt(lastW.date, { month: 'short', day: 'numeric' })}` : 'Weight'}</span></div>
<div class="tile"><b>${lastW && monthAgo ? `${lastW.weight - monthAgo.weight > 0 ? '+' : ''}${+(lastW.weight - monthAgo.weight).toFixed(1)}` : '—'}</b><span>lb vs a month ago</span></div>
</div>
<form class="card pad bodyform"><div class="three"><label class="fl">Day<input class="t" type="date" name="d" value="${td}" max="${td}"></label><label class="fl">Weight<input class="t" name="w" inputmode="decimal" placeholder="lb" value="${tdRow?.weight ?? ''}"></label><label class="fl">Steps<input class="t" name="s" inputmode="numeric" placeholder="steps" value="${tdRow?.steps ?? ''}"></label></div><button class="p wide">Save</button></form>
</section><section style="order:4"><h2>iPhone steps</h2>
<div class="card pad">${showSetup ? setup() : `<p class="mut" style="margin-top:0">Your iPhone counts steps in the Health app. A Shortcut can send each day's total here automatically.</p><button data-setup>${token ? 'Show setup' : 'Set it up'}</button>`}</div>
<h2>Recent days</h2>
<div class="card">${[...rec.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14).map(x => `<div class="row"><span>${Dt.fmt(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span class="rr2">${x.steps != null ? `<span>${x.steps.toLocaleString()} steps</span>` : ''}${x.weight != null ? `<b>${x.weight} lb</b>` : ''}<button class="sm ghostb" data-edit="${x.date}" aria-label="Edit">⋯</button></span>${x.x ? `<button class="mlrec" data-eat="${x.date}">${num(x.x.kcal)} kcal, ${num(x.x.protein)} g protein</button>` : ''}</div>`).join('') || '<p class="mut">Nothing logged yet.</p>'}</div>
${loadErr ? `<p class="mut small">Couldn't load: ${esc(loadErr)}</p>` : ''}</section></div><div class="c1"><section data-food></section><section style="order:3"><div class="chips rng">${[[30, '1 month'], [90, '3 months'], [365, '1 year']].map(([n, l]) => `<button class="chip${n == range ? ' on' : ''}" data-r="${n}">${l}</button>`).join('')}</div>
<h2>Weight</h2><div class="card pad">${inW.length ? `<div class="fig bfig" data-ch="w" tabindex="0" role="img" aria-label="Weight over time. Left and right arrows step through the days."></div><p class="legend"><span><i class="cdot" style="--c:var(--faint2)"></i>Each weigh-in</span><span><i class="ln" style="--c:var(--acc)"></i>7-day average</span></p>` : '<p class="mut empty">Log your weight to see the trend.</p>'}</div>
${inF.length ? `<h2>Calories and macros</h2><div class="card pad"><div class="wseg sm" role="group" aria-label="What to show">${Object.keys(NAMES).filter(k => k != 'fiber').map(k => `<button data-part="${k}" aria-pressed="${k == part}" class="${k == part ? 'on' : ''}">${NAMES[k]}</button>`).join('')}</div><div class="fig bfig" data-ch="f" tabindex="0" role="img" aria-label="${NAMES[part]} each day. Left and right arrows step through the days."></div><p class="mut small" style="margin:8px 0 0">${eatSay(inF, wts, part, td)}</p></div>` : ''}
<h2>Steps</h2><div class="card pad">${steps.length ? '<div class="fig bfig" data-ch="s" tabindex="0" role="img" aria-label="Steps each day. Left and right arrows step through the days."></div>' : ''}<p class="mut small" style="margin:8px 0 0">${steps.length ? `${hit} of ${steps.length} days at ${k(GOAL)}+ · average ${Math.round(avg(steps.map(x => x.steps))).toLocaleString()}` : 'No steps yet. Type them in, or set up the iPhone Shortcut.'}</p></div>
</section></div></div>`;
    const slot = el.querySelector('[data-food]'); eats.el.style.order = 0; slot.replaceWith(eats.el);
    charts = () => { const [w, f, s] = ['w', 'f', 's'].map(x => el.querySelector(`[data-ch=${x}]`)); if (w) weightChart(w, inW, start, td, ate); if (f) foodChart(f, inF, start, td, part); if (s) stepChart(s, steps, start, td); };
    charts();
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
    // saves what's in the boxes; an empty box clears that number for the day, and one you left alone stays as it is
    const now = { weight: null, steps: null }, patch = {};
    if (f.w.value.trim() !== '') { const w = parseFloat(f.w.value.replace(',', '.')); if (!(w > 50 && w < 700)) return toast('That weight looks off.'); now.weight = Math.round(w * 10) / 10; }
    if (f.s.value.trim() !== '') { const s = parseInt(f.s.value.replace(/[,\s]/g, '')); if (!(s >= 0 && s < 200000)) return toast('That step count looks off.'); now.steps = s; }
    const had = list.find(x => x.date == d), none = now.weight == null && now.steps == null;
    if (none && !had) return toast('Enter a weight or steps.');
    if (none && !confirm(`Clear ${Dt.fmt(d, { month: 'short', day: 'numeric' })}?`)) return;
    if (none || f.w.value != f.w.defaultValue) patch.weight = now.weight;
    if (none || f.s.value != f.s.defaultValue) patch.steps = now.steps;
    try { if (Object.keys(patch).length) await put(d, patch); toast('Saved'); } catch (err) { toast(err.message); }
  });
  const fill = (f, date) => { const x = list.find(r => r.date == date); f.w.value = f.w.defaultValue = x?.weight ?? ''; f.s.value = f.s.defaultValue = x?.steps ?? ''; };
  el.addEventListener('change', e => { if (e.target.name == 'd') fill(e.target.form, e.target.value); });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset;
    if (D.r) { range = +D.r; cache.set('body-range', range); draw(); }
    else if (D.part) { part = D.part; cache.set('food-part', part); draw(); }
    else if (D.eat) { eats.go(D.eat); eats.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if ('retry' in D) refresh();
    else if ('setup' in D) { showSetup = true; if (token == null) { try { await loadToken(); } catch { token = ''; } } draw(); }
    else if ('hide' in D) { showSetup = false; draw(); }
    else if ('newtoken' in D) {
      if (token && !confirm('Make a new code? The Shortcut stops working until you paste the new code into it.')) return;
      try { await newToken(); draw(); } catch (err) { toast(err.message); }
    }
    else if (D.copy != null) { try { await navigator.clipboard.writeText(D.copy); toast('Copied'); } catch { toast('Copy failed; press and hold to copy.'); } }
    else if (D.edit) {
      const f = el.querySelector('.bodyform'); f.d.value = D.edit; fill(f, D.edit);
      f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.w.focus();
    }
  });
  draw(); refresh();
  const size = () => (el.isConnected ? charts() : removeEventListener('resize', size)); addEventListener('resize', size);
  const looks = () => JSON.stringify([Food.days(), Food.goals(), Fuel.aim(Dt.today())]);
  const offs = [onChange(re), ...[Food, W].map(x => x.onChange(() => { const k = looks(); if (k != re.k) { re.k = k; re(); } }))];
  function re() { if (!el.isConnected) return offs.forEach(f => f()); if (!el.contains(document.activeElement) || document.activeElement.tagName == 'BUTTON') draw(); }
  re.k = looks();
}

// ---------- charts ----------
// Drawn at the size they're shown, so the words stay readable on any screen. Point at a day (or step with the
// arrow keys) to read it.
const L = 40, R = 12, T = 14, B = 26, ms = d => Dt.parse(d).getTime(), day = d => Dt.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
function chart(fig, { pts, from, to, lo, hi, ticks, lab, goal, marks, say }) {
  const Wd = Math.round(fig.clientWidth), H = Math.round(fig.clientHeight); if (!Wd || !pts.length) return;
  const a = ms(from), z = Math.max(a + 864e5, ms(to)), X = d => L + 6 + (ms(d) - a) / (z - a) * (Wd - L - R - 12), Y = v => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  let g = ticks.map(v => `<line class="gl${v === goal ? ' goal' : ''}" x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${lab(v)}</text>`).join(''), lx = -99;
  const put = (d, t) => { const x = X(d); if (d >= from && x - lx > 56 && x < Wd - R - 14) { g += `<text x="${x}" y="${H - 6}" text-anchor="middle">${t}</text>`; lx = x; } };
  if (z - a < 864e5 * 50) for (let d = Dt.mondayOf(from); d <= to; d = Dt.addDays(d, 7)) put(d, Dt.fmt(d, { month: 'short', day: 'numeric' }));
  else for (let m = from.slice(0, 7); m + '-01' <= to; m = Dt.addMonths(m, 1)) put(m + '-01', Dt.fmt(m + '-01', { month: 'short' }));
  fig.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}" width="${Wd}" height="${H}">${g}${marks(X, Y, Wd)}<line class="hair" y1="${T - 4}" y2="${H - B}"/></svg><div class="tip" hidden></div>`;
  const hair = fig.querySelector('.hair'), tip = fig.querySelector('.tip'); let at = null;
  const show = i => { at = Math.max(0, Math.min(pts.length - 1, i)); const x = X(pts[at].date); hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.style.opacity = 1; tip.innerHTML = say(pts[at]); tip.hidden = false; const w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(Wd - w, x - w / 2)) + 'px'; };
  const hide = () => { hair.style.opacity = 0; tip.hidden = true; at = null; };
  fig.onpointermove = fig.onpointerdown = e => { const x = e.clientX - fig.getBoundingClientRect().left; let k = 0; pts.forEach((p, i) => { if (Math.abs(X(p.date) - x) < Math.abs(X(pts[k].date) - x)) k = i; }); show(k); };
  fig.onpointerleave = fig.onblur = hide;
  fig.onkeydown = e => { if (e.key == 'ArrowLeft' || e.key == 'ArrowRight') { e.preventDefault(); show(at == null ? pts.length - 1 : at + (e.key == 'ArrowRight' ? 1 : -1)); } };
}
const nice = (lo, hi, n) => [.5, 1, 2, 5, 10, 20, 50].find(s => (hi - lo) / s <= n) || 100;
function weightChart(fig, wts, from, to, ate) {
  // 7-day rolling average smooths out daily water-weight swings
  const pts = wts.map(p => ({ date: p.date, w: +p.weight, avg: avg(wts.filter(q => q.date <= p.date && q.date > Dt.addDays(p.date, -7)).map(q => +q.weight)) })), vs = pts.map(p => p.w);
  if (!pts.length) return;
  const mn = Math.min(...vs), mx = Math.max(...vs), step = nice(mn, Math.max(mx, mn + 2), 4), lo = Math.floor(mn / step - .3) * step, hi = Math.ceil(mx / step + .3) * step, ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  const last = pts.at(-1);
  chart(fig, { pts, from, to, lo, hi, ticks, lab: v => +v.toFixed(1), say: p => { const x = ate.find(x => x.date == p.date); return `<b>${day(p.date)}</b> ${p.w} lb <span>average ${p.avg.toFixed(1)}${x ? `, ${num(x.kcal)} kcal` : ''}</span>`; },
    marks: (X, Y, Wd) => `${pts.map(p => `<circle class="wd" cx="${X(p.date).toFixed(1)}" cy="${Y(p.w).toFixed(1)}" r="${pts.length > 60 ? 2 : 2.6}"/>`).join('')}${pts.length > 1 ? `<path class="bwl" d="M${pts.map(p => `${X(p.date).toFixed(1)} ${Y(p.avg).toFixed(1)}`).join('L')}"/>` : ''}<circle class="bdd" cx="${X(last.date)}" cy="${Y(last.avg)}" r="5"/><text class="lv on" x="${Math.min(Wd - 24, X(last.date))}" y="${Math.max(12, Y(last.avg) - 12)}" text-anchor="middle">${last.avg.toFixed(1)}</text>` });
}
function stepChart(fig, steps, from, to) {
  // a long stretch reads better a week at a time
  const n = (ms(to) - ms(from)) / 864e5 + 1, wk = n > 120, by = new Map();
  if (wk) for (const p of steps) { const m = Dt.mondayOf(p.date); (by.get(m) || by.set(m, []).get(m)).push(p.steps); }
  const pts = wk ? [...by].map(([m, l]) => ({ date: m < from ? from : m, steps: Math.round(avg(l)) })) : steps; if (!pts.length) return;
  const hi = Math.max(GOAL * 1.2, ...pts.map(p => p.steps)) * 1.02;
  chart(fig, { pts, from, to, lo: 0, hi, ticks: [0, GOAL / 2, GOAL], lab: k, goal: GOAL, say: p => `<b>${wk ? `Week of ${Dt.fmt(p.date, { month: 'short', day: 'numeric' })}` : day(p.date)}</b> ${p.steps.toLocaleString()} <span>${wk ? 'steps a day' : 'steps'}</span>`,
    marks: (X, Y, Wd) => { const bw = Math.max(1.5, Math.min(22, (Wd - L - R) / (wk ? n / 7 : n) - 2)); return pts.map(p => { const h = Math.max(1, Y(0) - Y(p.steps)), r = Math.min(4, bw / 2, h); return `<path class="${p.steps >= GOAL ? 'sh' : 'sl'}" d="M${(X(p.date) - bw / 2).toFixed(1)} ${Y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; }).join(''); } });
}
// What was eaten each day, and what the weight did meanwhile. Today isn't over yet, so it stays out of the average
function eatSay(l, wts, k, td) {
  const had = l.filter(x => x.date < td); if (!had.length) return 'The average shows from tomorrow.';
  const first = had[0].date, w = [wts.filter(x => x.date > Dt.addDays(first, -4) && x.date < Dt.addDays(first, 4)), wts.filter(x => x.date > Dt.addDays(td, -7))].map(l => avg(l.map(x => +x.weight)));
  return `${num(avg(had.map(x => x[k])))} ${k == 'kcal' ? 'kcal' : `g of ${NAMES[k].toLowerCase()}`} a day on average, over ${had.length} day${had.length > 1 ? 's' : ''} you logged.${first < Dt.addDays(td, -13) && w[0] && w[1] ? ` In that time your weight went from ${w[0].toFixed(1)} to ${w[1].toFixed(1)} lb.` : ''}`;
}
function foodChart(fig, l, from, to, key) {
  const n = (ms(to) - ms(from)) / 864e5 + 1, wk = n > 120, by = new Map(), aims = new Map(), unit = key == 'kcal' ? 'kcal' : 'g';
  if (wk) for (const p of l) { const m = Dt.mondayOf(p.date); (by.get(m) || by.set(m, []).get(m)).push(p); }
  const pts = wk ? [...by].map(([m, x]) => ({ date: m < from ? from : m, ...Object.fromEntries(Object.keys(NAMES).map(k => [k, avg(x.map(y => y[k]))])) })) : l;
  // what to aim for: the same every day is a line, a range that goes with the training a band
  for (let d = wk ? Dt.mondayOf(from) : from; d <= to; d = Dt.addDays(d, wk ? 7 : 1)) { const g = Array.from({ length: wk ? 7 : 1 }, (_, i) => Fuel.aim(Dt.addDays(d, i))[key]).filter(Boolean); if (g.length) aims.set(d, [0, 1].map(i => avg(g.map(x => x[i])))); }
  const flat = [...aims.values()].every(g => g[0] == g[1] && g[0] == [...aims.values()][0][0]), goal = flat && [...aims.values()][0]?.[0], top = Math.max(...[...aims.values()].map(g => g[1]), ...pts.map(p => p[key])) || 1;
  const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find(s => top / s <= 4) || 5000, ticks = []; for (let v = 0; v <= top + step * .2; v += step) ticks.push(v);
  chart(fig, { pts, from, to, lo: 0, hi: Math.max(top * 1.06, ticks.at(-1)), ticks, lab: v => num(v), say: p => `<b>${wk ? `Week of ${Dt.fmt(p.date, { month: 'short', day: 'numeric' })}` : day(p.date)}</b> ${num(p[key])} ${unit}${wk ? ' a day' : ''} <span>${key == 'kcal' ? `${num(p.protein)} protein, ${num(p.carbs)} carbs, ${num(p.fat)} fat` : `${num(p.kcal)} kcal`}${aims.get(wk ? Dt.mondayOf(p.date) : p.date) && !flat ? `, goal ${span(aims.get(wk ? Dt.mondayOf(p.date) : p.date))}` : ''}</span>`,
    marks: (X, Y, Wd) => { const bw = Math.max(1.5, Math.min(22, (Wd - L - R) / (wk ? n / 7 : n) - 2)); const sw = (Wd - L - R - 12) / Math.max(1, n - 1) * (wk ? 7 : 1); return `${goal ? '' : `<clipPath id="mlclip"><rect x="${L}" y="0" width="${Wd - L - R}" height="400"/></clipPath><g clip-path="url(#mlclip)">${[...aims].map(([d, g]) => `<rect class="mlband" x="${(X(d) - (wk ? 0 : sw / 2)).toFixed(1)}" y="${Y(g[1]).toFixed(1)}" width="${(sw + .4).toFixed(1)}" height="${Math.max(2, Y(g[0]) - Y(g[1])).toFixed(1)}"/>`).join('')}</g>`}<g style="--c:var(${key == 'kcal' ? '--fill' : `--${key}`})">${pts.map(p => { const h = Math.max(1, Y(0) - Y(p[key])), r = Math.min(4, bw / 2, h); return `<path class="mlbar" d="M${(X(p.date) - bw / 2).toFixed(1)} ${Y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; }).join('')}</g>${goal ? `<line class="mlgoal" x1="${L}" x2="${Wd - R}" y1="${Y(goal)}" y2="${Y(goal)}"/><text class="mlgt" x="${Wd - R}" y="${Y(goal) - 6}" text-anchor="end">Goal ${num(goal)}</text>` : ''}`; } });
}
