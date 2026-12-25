// Budget: plan the month, record spending against the plan, and see what's left over.
// Everything lives in the synced hub_state bundle as S.b (budget) and S.e (earmarks).
import * as state from './state.js';
import { ctx, configured } from './db.js';
import * as Dt from './dates.js';
import { $, esc, money, num2, sheet, toast, toTop, afterPress } from './util.js';
import earmarks, { setupEarmarks, earBal, monthlyFor } from './earmarks.js';
import trends from './trends.js';
import moneyTasks, { add as addMoney } from './money.js';
import { planStrip, planChip, planSheet } from './plansheet.js';
import * as D from './plandata.js';
import { ic } from './icons.js';

const uid = () => crypto.randomUUID().slice(0, 8);
const r2 = v => Math.round(v * 100) / 100;
const sum = (l, f) => r2(l.reduce((a, x) => a + f(x), 0));
const ordinal = n => n + (n % 10 == 1 && n != 11 ? 'st' : n % 10 == 2 && n != 12 ? 'nd' : n % 10 == 3 && n != 13 ? 'rd' : 'th');
const ML = k => Dt.fmt(k + '-01', { month: 'long', year: 'numeric' });

// ---------- data ----------
// Build the new budget once, from the old one, after this device has synced (so stale data can't win).
function setup() {
  const S = state.S;
  if (S.b) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  const m = S.m || Dt.today().slice(0, 7), old = S.months?.[m] || { cash: 0, bills: [], alloc: [] };
  const acc = (name, kind, bal = 0) => ({ id: uid(), name, kind, bal: +bal || 0 });
  const accounts = [acc('Checking', 'checking')], lines = [];
  for (const [n, v] of old.bills || []) {
    if (/\b(card|visa|mastercard|amex|discover)\b/i.test(n)) accounts.push(acc(n.trim(), 'card', v));
    else lines.push({ id: uid(), name: n, plan: +v || 0, acct: null });
  }
  if (!accounts.some(a => a.kind == 'card')) accounts.push(acc('Credit card', 'card'));
  S.b = {
    m, accounts, oldCash: +old.cash || 0,
    months: { [m]: { pay: [{ id: uid(), name: 'Paycheck 1', amt: 0 }, { id: uid(), name: 'Paycheck 2', amt: 0 }], lines, plans: (old.alloc || []).map(([n, v]) => ({ id: uid(), name: n, plan: +v || 0, acct: null })), ev: [] } },
  };
  setupEarmarks(S);
  state.save();
  return true;
}
const B = () => state.S.b;
const M = () => B().months[B().m];
const acct = id => B().accounts.find(a => a.id == id);
const checking = () => B().accounts.filter(a => a.kind == 'checking');
const cards = () => B().accounts.filter(a => a.kind == 'card');
const spent = (m, l) => sum(m.ev.filter(e => e.kind == 'spend' && e.line == l.id), e => e.amt);
const deposit = (m, p) => m.ev.find(e => e.kind == 'deposit' && e.pay == p.id);

// what an event does to account balances (sign -1 undoes it)
function apply(e, sign = 1) {
  const a = acct(e.acct), c = acct(e.card), amt = sign * e.amt;
  if (e.kind == 'spend' && a) a.bal = r2(a.bal + (a.kind == 'card' ? amt : -amt));
  if (e.kind == 'deposit' && a) a.bal = r2(a.bal + amt);
  if (e.kind == 'cardpay') { if (c) c.bal = r2(c.bal - amt); if (a) a.bal = r2(a.bal - amt); }
}
const record = e => { e.id = uid(); e.d = Dt.today(); apply(e); M().ev.push(e); state.save(); };
const undo = id => {
  const m = M(), i = m.ev.findIndex(e => e.id == id); if (i < 0) return;
  const e = m.ev[i]; apply(e, -1); m.ev.splice(i, 1);
  if (e.ear) { const it = state.S.e?.items.find(x => x.id == e.ear.item), j = it ? it.log.findIndex(l => l.id == e.ear.entry) : -1; if (j >= 0) { state.S.e.bal = r2(state.S.e.bal - it.log[j].amt); it.log.splice(j, 1); } }
  state.save();
};
// a plan that feeds an earmark: moving money adds it to the earmark too
function toEarmark(e, l) {
  const it = state.S.e?.items.find(x => x.id == l.ear); if (!it) return;
  const entry = { id: uid(), d: e.d, amt: e.amt, part: null, note: `${ML(B().m)} plan`, moved: true };
  it.log.push(entry); state.S.e.bal = r2(state.S.e.bal + e.amt); e.ear = { item: it.id, entry: entry.id }; state.save();
}
const earmarkList = () => state.S.e?.items || [];

function totals() {
  const m = M();
  const cash = r2(sum(checking(), a => a.bal) + sum(m.pay.filter(p => !deposit(m, p)), p => +p.amt || 0));
  const owed = sum(cards(), a => a.bal);
  const left = l => Math.max(0, r2(l.plan - spent(m, l)));
  const toPay = sum(m.lines, left), after = sum(m.plans, left);
  const over = r2(cash - owed - toPay);
  return { cash, owed, toPay, over, after, final: r2(over - after) };
}

// for the Home dashboard
export function summary() {
  if (!setup()) return null;
  const m = M();
  return { ...totals(), month: ML(B().m), lines: m.lines.map(l => ({ name: l.name, plan: +l.plan || 0, spent: spent(m, l) })) };
}

// ---------- view ----------
export default function budget(el, [sub]) {
  sub = ['tasks', 'earmarks', 'trends'].includes(sub) ? sub : 'month';
  el.innerHTML = `<div class="sec"></div>`;
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = `<h1>Budget</h1><p class="mut${ctx.sb ? ' loading' : ''}">${ctx.sb ? 'Syncing your budget…' : 'Connect once to set up the budget.'}</p>`; return; }
  if (!B().linked) {   // once: plans named like an earmark (e.g. Singing) feed that earmark
    for (const m of Object.values(B().months)) for (const l of m.plans) if (l.ear === undefined) l.ear = earmarkList().find(it => it.name.trim().toLowerCase() == l.name.trim().toLowerCase())?.id || null;
    B().linked = true; state.save();
  }
  if (sub == 'tasks') return moneyTasks(sec, payBill);
  if (sub == 'earmarks') return earmarks(sec);
  if (sub == 'trends') return trends(sec, B());
  month(sec);
}

function month(el) {
  const open = new Set();
  const draw = () => {
    const b = B(), m = M(), t = totals(), keys = Object.keys(b.months).sort();
    const i = keys.indexOf(b.m), latest = i == keys.length - 1;
    const line = (l, sec) => {
      const s = spent(m, l), left = r2(l.plan - s), pct = l.plan > 0 ? Math.min(100, s / l.plan * 100) : s ? 100 : 0, paid = l.plan > 0 && left == 0, on = open.has(l.id), ear = sec == 'plans' && earmarkList().find(x => x.id == l.ear);
      const status = left < 0 ? `<b class="neg">${money(-left)}</b> <small>over</small>` : paid ? `<b class="paid">${ic('check')}${sec == 'plans' ? 'Moved' : 'Paid'}</b>` : `<b>${money(left)}</b> <small>left</small>`;
      const evs = m.ev.filter(e => e.kind == 'spend' && e.line == l.id), rec = `<button class="sm rec" data-rec>${sec == 'plans' ? 'Move' : 'Record'}</button>`;
      const chip = paid || left < 0 || b.m != Dt.today().slice(0, 7) ? '' : sec == 'lines' ? (+l.due ? planChip(`bl:${b.m}:${l.src || l.id}`) : '') : moveChip(l);
      return `<div class="bl${left < 0 ? ' over' : ''}${paid ? ' settled' : ''}" data-sec="${sec}" data-id="${l.id}">
<button type="button" class="blh" data-more aria-expanded="${on}" aria-label="${esc(l.name)}: details"><span class="bln">${esc(l.name)}</span><span class="bla">${status}</span>${ic('down')}</button>
<div class="blbar"><i style="width:${pct}%"></i></div>
<div class="blf"><small class="mut">${s && !paid ? `${money(s)} of ${money(l.plan)}` : `${money(l.plan)}${paid ? '' : ' planned'}`}${sec == 'lines' && +l.due ? `, due the ${ordinal(+l.due)}` : ''}${ear ? `, into ${esc(ear.name)}` : ''}</small>${chip}${paid ? '' : rec}</div>
${on ? `<div class="bld">
<div class="two"><label class="fl">Planned<input class="t" inputmode="decimal" data-plan value="${l.plan}"></label><label class="fl">Name<input class="t" data-name value="${esc(l.name)}"></label></div>
${sec == 'lines' ? `<label class="fl">Due day <small>(shows in your planner until it’s paid)</small><select class="evsel" data-due><option value="">No due day</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}"${+l.due == i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
${sec == 'plans' ? `<label class="fl">Goes into earmark<select class="evsel" data-ear><option value="">None</option>${earmarkList().map(it => `<option value="${it.id}"${it.id == l.ear ? ' selected' : ''}>${esc(it.name)}</option>`).join('')}</select></label>${ear?.goal ? `<p class="mut small">${esc(ear.name)} needs ${money(monthlyFor(ear, B().m))} a month to reach ${money(ear.goal.amt)} by ${ML(ear.goal.due)}.</p>` : ''}` : ''}
${evs.length ? `<div class="evl">${evs.map(e => `<div class="evr"><span>${Dt.fmt(e.d, { month: 'short', day: 'numeric' })}</span><span>${money(e.amt)} · ${esc(acct(e.acct)?.name || 'removed account')}${e.note ? ` · ${esc(e.note)}` : ''}${e.ear ? ' · to earmark' : ''}</span><button class="sm" data-undo="${e.id}" aria-label="Undo">Undo</button></div>`).join('')}</div>` : '<p class="mut small">Nothing recorded yet.</p>'}
<div class="acts">${paid ? rec : ''}<button class="sm danger" data-delline>Remove line</button></div></div>` : ''}</div>`;
    };
    const accRow = a => `<div class="row"><span>${esc(a.name)}</span><span class="rr2"><input inputmode="decimal" data-bal="${a.id}" value="${a.bal}" aria-label="${esc(a.name)} balance">${a.kind == 'card' ? `<button class="sm" data-pay="${a.id}">Pay</button>` : ''}<button class="sm" data-acc="${a.id}" aria-label="Check or edit ${esc(a.name)}">Check</button></span></div>`;
    const list = (l, sec, none) => (l.length ? `<div class="bls">${l.map(x => line(x, sec)).join('')}</div>` : `<div class="empty"><p>${none}</p></div>`);
    el.innerHTML = `${b.oldCash ? `<div class="notice"><span>Your old budget had <b>${money(b.oldCash)}</b> as Cash (paychecks plus checking). Check the paychecks and enter your checking balances below.</span><button data-dismiss>Done</button></div>` : ''}
<section class="phero bhero"><div class="phh"><div><small>${ML(b.m)}</small><h1 data-t="final">${money(t.final)}</h1><p data-t="hint">${hint(t)}</p></div>
<div class="pha"><button data-spend>${ic('plus')}Record spending</button><button class="icon" data-mon="-1" ${i > 0 ? '' : 'disabled'} aria-label="Previous month">${ic('left')}</button><button class="icon" data-mon="1" ${latest ? 'disabled' : ''} aria-label="Next month">${ic('right')}</button></div></div>
<div class="bsplit" aria-hidden="true">${split(t)}</div>
<div class="beq"><div><span>Cash</span><b data-t="cash">${money(t.cash)}</b></div><div><span><i class="s1"></i>Cards</span><b data-t="owed" data-neg>${minus(t.owed)}</b></div><div><span><i class="s2"></i>Still to pay</span><b data-t="toPay" data-neg>${minus(t.toPay)}</b></div><div class="sum"><span>Left over</span><b data-t="over">${money(t.over)}</b></div><div><span><i class="s3"></i>Plans</span><b data-t="after" data-neg>${minus(t.after)}</b></div></div></section>
${planStrip('budget')}
<div class="cols"><div class="c1">
<section class="sect" style="order:1"><div class="shead"><h2>Bills and spending</h2><small><span data-t="toPay">${money(t.toPay)}</span> still to pay</small><button class="shr" data-addline="lines">${ic('plus')}Line</button></div>${list(m.lines, 'lines', 'Add each bill and each kind of spending with what you plan for it. Then record what you spend against it.')}</section>
<section class="sect" style="order:2"><div class="shead"><h2>Plans for the left over</h2><small><span data-t="after">${money(t.after)}</span> to move</small><button class="shr" data-addline="plans">${ic('plus')}Plan</button></div>${list(m.plans, 'plans', 'Investing, savings, an earmark. Say where the left over goes.')}</section></div>
<div class="c2"><section class="sect" style="order:3"><div class="shead"><h2>Cash</h2><small data-t="cash">${money(t.cash)}</small></div>
<div class="card">${m.pay.map(p => { const d = deposit(m, p); return `<div class="row"><span>${esc(p.name)}${d ? `<small class="in">${ic('check')}${money(d.amt)} in ${esc(acct(d.acct)?.name || '')}</small>` : ''}</span><span class="rr2">${d ? `<button class="sm" data-undo="${d.id}">Undo</button>` : `<input inputmode="decimal" data-payamt="${p.id}" value="${p.amt}" aria-label="${esc(p.name)} amount"><button class="sm" data-in="${p.id}">Came in</button>`}<button class="sm ghostb" data-payedit="${p.id}" aria-label="Edit ${esc(p.name)}">⋯</button></span></div>`; }).join('')}
${checking().map(accRow).join('')}
<div class="row addrow"><button class="sm" data-addpay>+ Paycheck</button><button class="sm" data-addacc="checking">+ Account</button></div></div></section>
<section class="sect" style="order:4"><div class="shead"><h2>Cards</h2><small data-t="owed">${money(t.owed)}</small></div>
<div class="card">${cards().map(accRow).join('')}<div class="row addrow"><button class="sm" data-addacc="card">+ Card</button></div></div></section>
${latest ? `<section class="sect" style="order:5"><button class="more" data-nextmonth>Start ${ML(Dt.addMonths(b.m, 1))}</button></section>` : ''}</div></div>`;
    paint();
  };
  const hint = t => (t.final < 0 ? 'short after plans. Trim a plan or your end-of-month moves.' : t.final > 0 ? 'left after plans. Room to add to investing or an earmark.' : 'left after plans. Every dollar has a job.');
  const minus = v => (v > 0 ? '−' : '') + money(v);
  // where the cash goes: cards, still to pay, plans, and what's left (or how far short)
  const split = t => { const v = [Math.max(0, t.owed), t.toPay, t.after], rest = Math.max(0, t.final), all = v.reduce((a, x) => a + x, 0); return `${v.map((x, i) => (x > 0 ? `<i class="s${i + 1}" style="flex:${x}"></i>` : '')).join('')}${rest ? `<i class="s4" style="flex:${rest}"></i>` : ''}${t.final < 0 && all ? `<u style="left:${Math.max(0, t.cash) / all * 100}%"></u>` : ''}`; };
  // moving money for a plan is a to-do like any other: made the first time you give it a time
  const moveChip = l => { const k = (B().tasks || []).find(x => !x.done && x.kind == 'move' && x.line == l.name); return k ? planChip('bt:' + k.id) : r2(l.plan - spent(M(), l)) > 0 ? `<button type="button" class="pchip" data-planmove aria-label="Plan a time to move money: ${esc(l.name)}">${ic('clock')}Plan</button>` : ''; };
  const paint = () => {
    const t = totals();
    el.querySelectorAll('[data-t]').forEach(x => { const k = x.dataset.t; if (k == 'hint') x.textContent = hint(t); else { x.textContent = 'neg' in x.dataset ? minus(t[k]) : money(k == 'final' && x.matches('h1') ? Math.abs(t[k]) : t[k]); x.classList.toggle('neg', t[k] < 0 && (k == 'over' || k == 'final')); } });
    const sp = $('.bsplit', el); if (sp) sp.innerHTML = split(t);
  };
  const lineOf = node => { const c = node.closest('[data-sec]'); return c && M()[c.dataset.sec].find(l => l.id == c.dataset.id); };

  // typing updates numbers without redrawing the page
  el.addEventListener('input', ev => {
    const x = ev.target, D = x.dataset;
    if (D.bal) acct(D.bal).bal = num2(x.value);
    else if (D.payamt) M().pay.find(p => p.id == D.payamt).amt = num2(x.value);
    else if ('plan' in D) lineOf(x).plan = num2(x.value);
    else if ('name' in D) lineOf(x).name = x.value;
    else return;
    state.save(); paint();
  });
  el.addEventListener('change', ev => {
    const x = ev.target;
    if ('ear' in x.dataset) { lineOf(x).ear = x.value || null; state.save(); draw(); }
    else if ('due' in x.dataset) { lineOf(x).due = +x.value || null; state.save(); draw(); }
    else if ('plan' in x.dataset || 'name' in x.dataset) afterPress(draw);
  });

  el.addEventListener('click', ev => {
    const btn = ev.target.closest('button'); if (!btn) return;
    const D = btn.dataset, m = M();
    if (D.mon) { const k = Object.keys(B().months).sort(), j = k.indexOf(B().m) + +D.mon; if (k[j]) { B().m = k[j]; state.save(); draw(); } }
    else if ('dismiss' in D) { delete B().oldCash; state.save(); draw(); }
    else if ('more' in D) { const l = lineOf(btn); open.has(l.id) ? open.delete(l.id) : open.add(l.id); draw(); }
    else if (D.undo) { undo(D.undo); draw(); }
    else if ('spend' in D) recordAny(draw);
    else if ('planmove' in D) { const l = lineOf(btn), k = addMoney({ title: `Move money: ${l.name}`, kind: 'move', line: l.name, amt: r2(l.plan - spent(m, l)) }); draw(); planSheet('bt:' + k.id); }
    else if ('rec' in D) recordSheet(lineOf(btn), btn.closest('[data-sec]').dataset.sec, draw);
    else if ('delline' in D) {
      const sec = btn.closest('[data-sec]').dataset.sec, l = lineOf(btn);
      const n = m.ev.filter(e => e.line == l.id).length;
      if (!confirm(`Remove “${l.name}” from ${ML(B().m)}?${n ? `\n\nIts ${n} recorded payment${n == 1 ? ' is' : 's are'} undone too, and the account balances go back.` : ''}`)) return;
      m.ev.filter(e => e.line == l.id).forEach(e => undo(e.id));
      m[sec] = m[sec].filter(x => x.id != l.id); state.save(); draw();
    }
    else if (D.addline) sheet(D.addline == 'plans' ? 'Add a plan' : 'Add a bill or category', `<label class="fl">Name<input class="t" name="n" required placeholder="${D.addline == 'plans' ? 'Invest' : 'Gas'}" autocapitalize="words"></label><label class="fl">Planned<input class="t" name="a" inputmode="decimal" placeholder="$"></label>`, f => {
      m[D.addline].push({ id: uid(), name: f.n.value.trim(), plan: num2(f.a.value), acct: null }); state.save(); draw();
    }, 'Add');
    else if (D.in) {
      const p = m.pay.find(x => x.id == D.in);
      sheet(`${p.name} came in`, `<label class="fl">Amount<input class="t" name="a" inputmode="decimal" value="${p.amt}"></label><div class="fl">Into${radios(checking(), 'acct', B().lastIn)}</div>`, f => {
        const a = f.acct.value; if (!a) { toast('Pick an account.'); return false; }
        B().lastIn = a; p.amt = num2(f.a.value); record({ kind: 'deposit', pay: p.id, acct: a, amt: p.amt }); draw();
      }, 'Save');
    }
    else if (D.pay) {
      const c = acct(D.pay);
      sheet(`Pay ${c.name}`, `<label class="fl">Amount<input class="t" name="a" inputmode="decimal" value="${Math.max(0, c.bal)}"></label><div class="fl">From${radios(checking(), 'acct', B().lastPay)}</div><p class="mut small">The card goes down and so does checking, so your left over doesn't change.</p>`, f => {
        const a = f.acct.value; if (!a) { toast('Pick an account.'); return false; }
        B().lastPay = a; record({ kind: 'cardpay', card: c.id, acct: a, amt: num2(f.a.value) }); draw();
      }, 'Pay');
    }
    else if ('addpay' in D) { m.pay.push({ id: uid(), name: `Paycheck ${m.pay.length + 1}`, amt: 0 }); state.save(); draw(); }
    else if (D.payedit) {
      const p = m.pay.find(x => x.id == D.payedit);
      sheet('Edit paycheck', `<label class="fl">Name<input class="t" name="n" value="${esc(p.name)}"></label><label class="check"><input type="checkbox" name="del"> Remove this paycheck from ${ML(B().m)}</label>`, f => {
        if (f.del.checked) { const d = deposit(m, p); if (d) undo(d.id); m.pay = m.pay.filter(x => x != p); } else p.name = f.n.value.trim() || p.name;
        state.save(); draw();
      });
    }
    else if (D.addacc) sheet(D.addacc == 'card' ? 'Add a card' : 'Add an account', `<label class="fl">Name<input class="t" name="n" required autocapitalize="words" placeholder="${D.addacc == 'card' ? 'Chase Sapphire' : 'Savings'}"></label><label class="fl">${D.addacc == 'card' ? 'Balance owed' : 'Balance'}<input class="t" name="a" inputmode="decimal" placeholder="$"></label>`, f => {
      B().accounts.push({ id: uid(), name: f.n.value.trim(), kind: D.addacc, bal: num2(f.a.value) }); state.save(); draw();
    }, 'Add');
    else if (D.acc) checkSheet(acct(D.acc));
    else if ('nextmonth' in D) {
      const k = Dt.addMonths(B().m, 1);
      if (!confirm(`Start ${ML(k)}?\n\nYour plan, paychecks and plans for the left over are copied over with nothing spent yet. Card and checking balances carry over as they are.`)) return;
      const copy = l => l.map(x => ({ ...x, id: uid(), src: x.src || x.id }));   // src: the same line across months
      const plans = copy(m.plans).map(x => { const it = earmarkList().find(e => e.id == x.ear); return it?.goal ? { ...x, plan: monthlyFor(it, k) } : x; });
      B().months[k] = { pay: m.pay.map(p => ({ id: uid(), name: p.name, amt: p.amt })), lines: copy(m.lines), plans, ev: [] };
      B().m = k; state.save(); draw(); toTop();
    }
  });

  // Compare with what the bank or card app shows; anything unrecorded goes on a line (or just fixes the balance).
  function checkSheet(a) {
    const card = a.kind == 'card';
    sheet(`Check ${a.name}`, `<p>Hub shows <b>${money(a.bal)}</b>${card ? ' owed' : ''}.</p>
<label class="fl">What does your ${card ? 'card' : 'bank'} app show?<input class="t" name="actual" inputmode="decimal" placeholder="$"></label>
<details class="more2"><summary>Rename or remove</summary><label class="fl">Name<input class="t" name="n" value="${esc(a.name)}"></label><label class="check"><input type="checkbox" name="del"> Remove this ${card ? 'card' : 'account'}</label></details>`, f => {
      if (f.del.checked) { if (!confirm(`Remove ${a.name}? Its balance stops counting. Recorded payments stay in their lines.`)) return false; B().accounts = B().accounts.filter(x => x != a); state.save(); draw(); return; }
      a.name = f.n.value.trim() || a.name;
      if (f.actual.value.trim() === '') { state.save(); draw(); return; }
      const actual = num2(f.actual.value), diff = r2(card ? actual - a.bal : a.bal - actual);   // diff > 0: spending not recorded
      if (Math.abs(diff) < 0.01) { state.save(); draw(); toast(`✓ ${a.name} matches`); return; }
      setTimeout(() => fixSheet(a, actual, diff), 0);
    }, 'Check');
  }
  function fixSheet(a, actual, diff) {
    const m = M(), lines = [...m.lines, ...m.plans];
    sheet(diff > 0 ? `${money(diff)} not recorded` : `${money(-diff)} less than recorded`, `<p class="mut">${diff > 0 ? `${a.name} shows ${money(diff)} more spending than you've recorded. What was it?` : `${a.name} shows ${money(-diff)} less spending than recorded, maybe a refund or a deposit. Where should it go?`}</p>
<div class="fl">Line<div class="radios"><label><input type="radio" name="line" value=""><span>None, just fix the balance</span></label>${lines.map(l => `<label><input type="radio" name="line" value="${l.id}"><span>${esc(l.name)}</span></label>`).join('')}</div></div>
<label class="fl">Note <small>(optional)</small><input class="t" name="note" placeholder="e.g. Target"></label>`, f => {
      const line = f.line.value;
      if (!line) a.bal = actual;
      else record({ kind: 'spend', line, acct: a.id, amt: diff, note: f.note.value.trim() || 'Found when checking' });
      state.save(); draw(); toast(`${a.name} now matches`);
    }, 'Save');
  }

  draw();
}

// Record spending without finding its line first
function recordAny(done) {
  const m = M(), ls = m.lines, left = l => Math.max(0, r2(l.plan - spent(m, l)));
  if (!ls.length) { toast('Add a bill or a kind of spending first.'); return; }
  const f = sheet('Record spending', `<label class="fl">Amount<input class="t" name="a" inputmode="decimal" placeholder="$"></label>
<div class="fl">What was it<div class="radios">${ls.map(l => `<label><input type="radio" name="line" value="${l.id}"><span>${esc(l.name)}</span></label>`).join('')}</div></div>
<div class="fl">Paid with${radios([...cards(), ...checking()], 'acct', B().lastCard)}</div>
<label class="fl">Note <small>(optional)</small><input class="t" name="note" placeholder="e.g. Costco"></label>`, f => {
    const amt = num2(f.a.value), l = ls.find(x => x.id == f.line.value), a = f.acct?.value;
    if (!amt) { toast('Enter an amount.'); return false; }
    if (!l) { toast('Pick what it was.'); return false; }
    if (!a) { toast('Pick what paid it.'); return false; }
    l.acct = a; B().lastCard = a; record({ kind: 'spend', line: l.id, acct: a, amt, note: f.note.value.trim() }); done(); D.emit();
    const over = r2(spent(m, l) - l.plan); toast(over > 0 ? `${l.name} is ${money(over)} over.` : `${l.name}: ${money(left(l))} left.`);
  }, 'Record');
  // a bill's own amount, and the card you used for it last time
  f.addEventListener('change', e => {
    if (e.target.name != 'line') return; const l = ls.find(x => x.id == e.target.value);
    if (+l.due && (!f.a.value || f.a.dataset.auto)) { f.a.value = left(l) || ''; f.a.dataset.auto = 1; } else if (f.a.dataset.auto) { f.a.value = ''; delete f.a.dataset.auto; }
    const r = l.acct && f.querySelector(`[name=acct][value="${CSS.escape(l.acct)}"]`); if (r) r.checked = true;
  });
  f.a.addEventListener('input', () => { delete f.a.dataset.auto; });
}
// Record spending on a line (or move money for a plan). `amount` fills in something other than what's left.
function recordSheet(l, sec, done, amount) {
  const s = spent(M(), l), left = amount || Math.max(0, r2(l.plan - s));
  const accs = sec == 'plans' ? checking() : [...cards(), ...checking()];
  sheet(`${sec == 'plans' ? 'Move' : 'Record'} · ${l.name}`, `<label class="fl">Amount<input class="t" name="a" inputmode="decimal" value="${left || ''}" placeholder="$"></label>
<div class="fl">${sec == 'plans' ? 'From' : 'Paid with'}${radios(accs, 'acct', l.acct)}</div>
<label class="fl">Note <small>(optional)</small><input class="t" name="note" placeholder="${sec == 'plans' ? 'e.g. to Fidelity' : 'e.g. Costco'}"></label>
${sec == 'plans' && earmarkList().find(x => x.id == l.ear) ? `<p class="mut small">Also adds it to your ${esc(earmarkList().find(x => x.id == l.ear).name)} earmark and savings balance.</p>` : ''}`, f => {
    const amt = num2(f.a.value), a = f.acct.value;
    if (!amt) { toast('Enter an amount.'); return false; }
    if (!a) { toast('Pick what paid it.'); return false; }
    l.acct = a; const e = { kind: 'spend', line: l.id, acct: a, amt, note: f.note.value.trim() }; record(e);
    if (sec == 'plans' && l.ear) toEarmark(e, l);
    done();
  }, sec == 'plans' ? 'Move' : 'Record');
}
// The same, opened from outside the month page: a money to-do or a bill in the planner
export function recordOn(l, sec, amount, done = () => {}) { recordSheet(l, sec, done, amount); }
export function payBill(month, id, done = () => {}) {
  const m = B().months[month];
  if (!m) { toast(`Start ${ML(month)} in Budget first, then record it.`); return; }
  const l = m.lines.find(x => (x.src || x.id) == id); if (!l) return;
  if (B().m != month) { B().m = month; state.save(); }
  recordSheet(l, 'lines', done);
}

export function radios(list, name, sel) {
  if (!list.length) return '<p class="mut small">Add an account first.</p>';
  const pick = list.some(a => a.id == sel) ? sel : list.length == 1 ? list[0].id : null;
  return `<div class="radios">${list.map(a => `<label><input type="radio" name="${name}" value="${a.id}"${a.id == pick ? ' checked' : ''}><span>${esc(a.name)}</span></label>`).join('')}</div>`;
}
