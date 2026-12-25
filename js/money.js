// Money to-dos: the things to do about money (pay, move, check, call), kept with the budget as S.b.tasks,
// plus bills that have a due day. Both get their time in the planner.
//   tasks: [{ id, title, kind, amt, line, acct, due, rep, est, url, notes, done, doneAt, hist: { date: 1 } }]
//          line is a budget line's name (lines get new ids each month); rep as in plandata.js
//   a bill is a budget line with an optional `due` (day of the month, 1-31); `src` links its monthly copies
import * as state from './state.js';
import * as Dt from './dates.js';
import * as D from './plandata.js';
import { $, esc, money, num2, sheet, toast, safeUrl } from './util.js';
import { ic } from './icons.js';
import { planChip, repFields, bindRep, readRep, lenField, readLen } from './plansheet.js';

export const KINDS = [['pay', 'Pay'], ['move', 'Move money'], ['check', 'Check'], ['call', 'Call'], ['file', 'Paperwork'], ['task', 'Other']];
export const kindName = k => (KINDS.find(x => x[0] == k) || KINDS.at(-1))[1].replace('Other', 'Money to-do');
const uid = () => crypto.randomUUID().slice(0, 8);
const r2 = v => Math.round(v * 100) / 100;
const B = () => state.S.b;
export const all = () => B()?.tasks || [];
export const byId = id => all().find(t => t.id == id);
const save = () => { state.save(); D.emit(); };

// ---------- bills ----------
const latest = () => Object.keys(B()?.months || {}).sort().at(-1);
const dayIn = (m, day) => { const last = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(); return `${m}-${String(Math.min(+day, last)).padStart(2, '0')}`; };
// Bills with a due day in a month. A month that hasn't been started yet shows what the latest one has.
export function bills(m) {
  const b = B(); if (!b?.months) return [];
  const real = b.months[m], from = real || (m > (latest() || '') ? b.months[latest()] : null);
  if (!from?.lines) return [];
  return from.lines.filter(l => +l.due).map(l => {
    const spent = real ? r2(from.ev.filter(e => e.kind == 'spend' && e.line == l.id).reduce((n, e) => n + e.amt, 0)) : 0, left = Math.max(0, r2(l.plan - spent));
    return { id: l.src || l.id, line: l.id, month: m, name: l.name, plan: +l.plan || 0, left, paid: !!real && l.plan > 0 && spent > 0 && left <= 0, due: dayIn(m, l.due), ahead: !real };
  }).sort((a, z) => a.due.localeCompare(z.due));
}
export const billBy = (m, id) => bills(m).find(x => x.id == id);

// ---------- to-dos ----------
export function add(t) { const n = { id: uid(), title: '', kind: 'task', done: false, ...t }; for (const k of Object.keys(n)) if (n[k] === '' || n[k] == null) delete n[k]; (B().tasks ||= []).push(n); save(); return n; }
const lineNamed = n => { const m = B().months[B().m]; return n && [...(m?.lines || []).map(l => ['lines', l]), ...(m?.plans || []).map(l => ['plans', l])].find(([, l]) => l.name.trim().toLowerCase() == n.trim().toLowerCase()); };
export function toggle(id) {
  const t = byId(id); if (!t) return null;
  const r = D.toggleRep(t, 'due'); save();
  if (r == 'open') return null;
  const hit = lineNamed(t.line), msg = r == 'done' ? 'Done.' : `Done. Next is ${D.relShort(r)}.`;
  return hit ? { msg, act: [`Record ${t.amt ? money(t.amt) : 'it'}`, async () => { (await import('./budget.js')).recordOn(hit[1], hit[0], t.amt); }] } : r == 'done' ? null : { msg };
}

export function taskSheet(t, after = () => {}, pre = {}) {
  const x = t || { kind: 'pay', ...pre }, m = B().months[B().m], names = [...(m?.lines || []), ...(m?.plans || [])].map(l => l.name);
  if (x.line && !names.includes(x.line)) names.unshift(x.line);
  const f = sheet(t ? 'Money to-do' : 'New money to-do', `<label class="fl">What needs doing<input class="t" name="title" value="${esc(x.title || '')}" placeholder="e.g. Pay the water bill" required autocomplete="off"></label>
<div class="fl">Kind<div class="picks">${KINDS.map(([k, n]) => `<label><input type="radio" name="kind" value="${k}"${(x.kind || 'task') == k ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>
<div class="two"><label class="fl">Amount <small>(optional)</small><input class="t" name="amt" inputmode="decimal" placeholder="$" value="${x.amt ?? ''}"></label><label class="fl">Due <small>(optional)</small><input class="t" type="date" name="due" value="${esc(x.due || '')}"></label></div>
${repFields(x.rep, { year: true })}
<div class="two"><label class="fl">Budget line <small>(optional)</small><select name="line"><option value="">None</option>${names.map(n => `<option${n == x.line ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>${lenField(x.est)}</div>
<p class="hint">With a budget line set, checking this off offers to record the amount there.</p>
<label class="fl">Link <small>(where you do it)</small><input class="t" name="url" value="${esc(x.url || '')}" placeholder="bank or biller website" autocapitalize="none"></label>
<label class="fl">Notes <small>(optional)</small><textarea name="notes" rows="2">${esc(x.notes || '')}</textarea></label>
${t ? '<label class="fl delchk"><input type="checkbox" name="del"> Delete this to-do</label>' : ''}`, f => {
    if (t && f.del.checked) { B().tasks = B().tasks.filter(y => y.id != t.id); save(); after(); return; }
    const title = f.title.value.trim(); if (!title) return false;
    const due = Dt.isDate(f.due.value) ? f.due.value : null, rep = readRep(f, due || Dt.today(), due && due == x.due ? x.rep : null);
    const v = { title, kind: f.kind.value, amt: f.amt.value.trim() ? num2(f.amt.value) : null, due: due || (rep ? Dt.today() : null), rep, line: f.line.value, est: readLen(f), url: safeUrl(f.url.value), notes: f.notes.value.trim() };
    const o = t || add({ title });
    for (const [k, y] of Object.entries(v)) (y === '' || y == null ? delete o[k] : (o[k] = y));
    save(); after();
  }, t ? 'Save' : 'Add');
  bindRep(f);
}

const STARTERS = [
  { title: 'Check balances and record spending', kind: 'check', rep: { f: 'week', n: 1 }, est: 15 },
  { title: 'Pay the cards', kind: 'pay', rep: { f: 'month', n: 1 }, est: 15 },
  { title: 'Plan next month’s budget', kind: 'check', rep: { f: 'month', n: 1 }, est: 30 },
  { title: 'Look over subscriptions', kind: 'check', rep: { f: 'month', n: 3 }, est: 30 },
];

// ---------- the To-dos page ----------
export default function moneyTasks(sec, pay) {
  let showDone = false;
  const row = t => { const late = t.due && t.due < Dt.today() && !t.done; return `<div class="todo${t.done ? ' done' : ''}" style="--k:var(--c-budget)"><button class="tick" data-mt="${t.id}" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Not done' : 'Done'}: ${esc(t.title)}"></button>
<button class="todob" data-me="${t.id}"><b>${esc(t.title)}</b><span class="meta"><span>${kindName(t.kind)}</span>${t.amt ? `<span>${money(t.amt)}</span>` : ''}${t.due ? `<span class="${late ? 'late' : ''}">${late ? 'Was due' : 'Due'} ${D.relShort(t.due)}</span>` : ''}${t.rep ? `<span>${D.repText(t.rep, t.due)}</span>` : ''}${t.line ? `<span>${esc(t.line)}</span>` : ''}</span>${t.notes ? `<small>${esc(t.notes)}</small>` : ''}</button>
${t.url ? `<a class="btn sm" href="${esc(safeUrl(t.url))}" target="_blank" rel="noopener">Open site</a>` : ''}${t.done ? '' : planChip('bt:' + t.id)}</div>`; };
  const draw = () => {
    const td = Dt.today(), wk = Dt.addDays(td, 7), open = all().filter(t => !t.done), done = all().filter(t => t.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
    const by = (a, b) => String(a.due || '9').localeCompare(String(b.due || '9'));
    const G = [['Overdue', open.filter(t => t.due && t.due < td)], ['Next 7 days', open.filter(t => t.due && t.due >= td && t.due <= wk)], ['Later', open.filter(t => t.due > wk)], ['Any time', open.filter(t => !t.due)]].filter(g => g[1].length);
    const bl = bills(td.slice(0, 7)), nx = bills(Dt.addMonths(td.slice(0, 7), 1)).filter(b => b.due <= Dt.addDays(td, 21)), unset = (B().months[B().m]?.lines || []).filter(l => !+l.due);
    const bill = b => `<div class="todo${b.paid ? ' done' : ''}" style="--k:var(--c-budget)"><button class="tick" ${b.paid ? 'disabled' : `data-pay="${b.month}:${b.id}"`} aria-label="${b.paid ? 'Paid' : 'Record payment'}: ${esc(b.name)}"></button><span class="todob"><b>${esc(b.name)}</b><span class="meta"><span class="${!b.paid && b.due < td ? 'late' : ''}">${b.paid ? 'Paid' : `Due ${D.relShort(b.due)}`}</span><span>${money(b.paid ? b.plan : b.left)}${!b.paid && b.left < b.plan ? ` left of ${money(b.plan)}` : ''}</span></span></span>${b.paid ? '' : `<button class="sm" data-pay="${b.month}:${b.id}">Record</button>${planChip(`bl:${b.month}:${b.id}`)}`}</div>`;
    sec.innerHTML = `<div class="phead"><div><h1>Money to-dos</h1><p>Payments, transfers and check-ins. Give each one a time and it shows up in your planner.</p></div><button class="p" data-new>Add to-do</button></div>
<div class="cols"><div class="c1"><section style="order:1">${G.map(([n, l]) => `<h2 class="gh${n == 'Overdue' ? ' late' : ''}">${n} <small>${l.length}</small></h2><div class="card todos">${l.sort(by).map(row).join('')}</div>`).join('') || `<div class="empty"><b>No money to-dos yet</b><p>Start with one of these, or add your own.</p></div>`}
${STARTERS.some(s => !all().some(t => t.title == s.title)) && all().length < 6 ? `<h3 class="sub3">Worth doing regularly</h3><div class="starters">${STARTERS.filter(s => !all().some(t => t.title == s.title)).map((s, i) => `<button data-starter="${STARTERS.indexOf(s)}"><b>${esc(s.title)}</b><small>${D.repText(s.rep)}</small></button>`).join('')}</div>` : ''}
${done.length ? `<button class="fold" data-done aria-expanded="${showDone}">Done <small>${done.length}</small></button>${showDone ? `<div class="card todos">${done.slice(0, 40).map(row).join('')}</div>` : ''}` : ''}</section></div>
<div class="c2"><section style="order:2"><h2 class="gh">Bills <small>due this month and next</small></h2>${bl.length + nx.length ? `<div class="card todos">${[...bl, ...nx].map(bill).join('')}</div>` : '<div class="empty"><p>Set the day a bill is due and it appears here and in the planner until it’s paid.</p></div>'}
${unset.length ? `<details class="card setdue"><summary>Set due days <small>${unset.length} without one</small>${ic('down')}</summary><p class="hint">A bill with a due day shows up in the planner every month until it’s paid.</p>${unset.map(l => `<label class="row"><span>${esc(l.name)}</span><select data-due="${l.id}" aria-label="Due day for ${esc(l.name)}"><option value="">No due day</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label>`).join('')}</details>` : ''}</section></div></div>`;
  };
  sec.addEventListener('click', e => {
    const x = e.target.closest('button'); if (!x) return; const d = x.dataset;
    if ('new' in d) taskSheet(null, draw);
    else if (d.starter) taskSheet(null, draw, STARTERS[+d.starter]);
    else if (d.me) taskSheet(byId(d.me), draw);
    else if (d.mt) { const r = toggle(d.mt); draw(); if (r?.msg) toast(r.msg, r.act); }
    else if (d.pay) { const [m, ...id] = d.pay.split(':'); pay(m, id.join(':'), draw); }
    else if ('done' in d) { showDone = !showDone; draw(); }
  });
  sec.addEventListener('change', e => {
    const id = e.target.dataset.due; if (!id) return;
    const l = B().months[B().m].lines.find(y => y.id == id); l.due = +e.target.value || null; save(); draw();
  });
  const off = D.onChange(() => (sec.isConnected ? sec.contains(document.activeElement) && document.activeElement.matches('input,select,textarea') || draw() : off()));
  draw();
}
