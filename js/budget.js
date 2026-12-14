// Budget: plan the month, record spending against the plan, and see what's left over.
// Everything lives in the synced hub_state bundle as S.b (budget) and S.e (earmarks).
import * as state from './state.js';
import { ctx, configured } from './db.js';
import * as Dt from './dates.js';
import { $, esc, money, num2, sheet, toast, toTop } from './util.js';
import earmarks, { setupEarmarks, earBal, monthlyFor } from './earmarks.js';
import trends from './trends.js';

const uid = () => crypto.randomUUID().slice(0, 8);
const r2 = v => Math.round(v * 100) / 100;
const sum = (l, f) => r2(l.reduce((a, x) => a + f(x), 0));
const ML = k => Dt.fmt(k + '-01', { month: 'long', year: 'numeric' });

// ---------- data ----------
// Build the new budget once, from the old one, after this device has synced (so stale data can't win).
function setup() {
  const S = state.S;
  if (S.b) return true;
  if (configured() && !state.isReady()) return false;   // wait for the first download
  const m = S.m || Dt.today().slice(0, 7), old = S.months?.[m] || { cash: 0, bills: [], alloc: [] };
  const acc = (name, kind, bal = 0) => ({ id: uid(), name, kind, bal: +bal || 0 });
  const accounts = [acc('Chase checking', 'checking'), acc('Amex checking', 'checking')], lines = [];
  for (const [n, v] of old.bills || []) {
    if (/^(amex|citi|amazon visa|chase)$/i.test(n.trim())) { if (+v || !/chase/i.test(n)) accounts.push(acc(n.trim(), 'card', v)); }
    else lines.push({ id: uid(), name: n, plan: +v || 0, acct: null });
  }
  for (const n of ['Amex', 'Citi', 'Amazon Visa']) if (!accounts.some(a => a.name.toLowerCase() == n.toLowerCase())) accounts.push(acc(n, 'card'));
  S.b = {
    m, accounts, oldCash: +old.cash || 0,
    months: { [m]: { pay: [{ id: uid(), name: 'Paycheck 1', amt: 3774 }, { id: uid(), name: 'Paycheck 2', amt: 3774 }], lines, plans: (old.alloc || []).map(([n, v]) => ({ id: uid(), name: n, plan: +v || 0, acct: null })), ev: [] } },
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
  sub = ['earmarks', 'trends'].includes(sub) ? sub : 'month';
  el.innerHTML = `<div class="subnav">${[['month', 'Month', '#budget'], ['earmarks', 'Earmarks', '#budget/earmarks'], ['trends', 'Trends', '#budget/trends']].map(([k, n, h]) => `<a href="${h}" class="${k == sub ? 'on' : ''}">${n}</a>`).join('')}</div><div class="sec"></div>`;
  const sec = $('.sec', el);
  if (!setup()) { sec.innerHTML = `<h1>Budget</h1><p class="mut${ctx.sb ? ' loading' : ''}">${ctx.sb ? 'Syncing your budget…' : 'Connect once to set up the budget.'}</p>`; return; }
  if (!B().linked) {   // once: plans named like an earmark (e.g. Singing) feed that earmark
    for (const m of Object.values(B().months)) for (const l of m.plans) if (l.ear === undefined) l.ear = earmarkList().find(it => it.name.trim().toLowerCase() == l.name.trim().toLowerCase())?.id || null;
    B().linked = true; state.save();
  }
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
      const s = spent(m, l), left = r2(l.plan - s), pct = l.plan > 0 ? Math.min(100, s / l.plan * 100) : s ? 100 : 0;
      const status = left < 0 ? `<b class="neg">${money(-left)} over</b>` : l.plan > 0 && left == 0 ? '<b class="paid">✓ Paid</b>' : `<b>${money(left)}</b> <small>left</small>`;
      const evs = m.ev.filter(e => e.kind == 'spend' && e.line == l.id);
      return `<div class="bl${left < 0 ? ' over' : ''}" data-sec="${sec}" data-id="${l.id}">
<div class="blh"><span class="bln">${esc(l.name)}</span><span class="bla">${status}</span></div>
<div class="blbar"><i style="width:${pct}%"></i></div>
<div class="blf"><small class="mut">${s ? `${money(s)} of ` : ''}${money(l.plan)} planned${sec == 'plans' && earmarkList().find(x => x.id == l.ear) ? ` · into ${esc(earmarkList().find(x => x.id == l.ear).name)}` : ''}</small><button class="sm" data-more aria-label="Details for ${esc(l.name)}" aria-expanded="${open.has(l.id)}">${open.has(l.id) ? 'Close' : '⋯'}</button><button class="sm p" data-rec>${sec == 'plans' ? 'Move' : 'Record'}</button></div>
${open.has(l.id) ? `<div class="bld">
<div class="two"><label class="fl">Planned<input class="t" inputmode="decimal" data-plan value="${l.plan}"></label><label class="fl">Name<input class="t" data-name value="${esc(l.name)}"></label></div>
${sec == 'plans' ? `<label class="fl">Goes into earmark<select class="evsel" data-ear><option value="">None</option>${earmarkList().map(it => `<option value="${it.id}"${it.id == l.ear ? ' selected' : ''}>${esc(it.name)}</option>`).join('')}</select></label>${(it => it && it.goal ? `<p class="mut small">${esc(it.name)} needs ${money(monthlyFor(it, B().m))} a month to reach ${money(it.goal.amt)} by ${ML(it.goal.due)}.</p>` : '')(earmarkList().find(x => x.id == l.ear))}` : ''}
${evs.length ? `<div class="evl">${evs.map(e => `<div class="evr"><span>${Dt.fmt(e.d, { month: 'short', day: 'numeric' })}</span><span>${money(e.amt)} · ${esc(acct(e.acct)?.name || 'removed account')}${e.note ? ` · ${esc(e.note)}` : ''}${e.ear ? ' · to earmark' : ''}</span><button class="sm" data-undo="${e.id}" aria-label="Undo">Undo</button></div>`).join('')}</div>` : '<p class="mut small">Nothing recorded yet.</p>'}
<button class="sm danger" data-delline>Remove line</button></div>` : ''}</div>`;
    };
    const accRow = a => `<div class="row"><span>${esc(a.name)}</span><span class="rr2"><input inputmode="decimal" data-bal="${a.id}" value="${a.bal}" aria-label="${esc(a.name)} balance">${a.kind == 'card' ? `<button class="sm" data-pay="${a.id}">Pay</button>` : ''}<button class="sm" data-acc="${a.id}" aria-label="Check or edit ${esc(a.name)}">Check</button></span></div>`;
    el.innerHTML = `<div class="calhead"><button class="btn icon" data-mon="-1" ${i > 0 ? '' : 'disabled'} aria-label="Previous month">‹</button><h1 style="margin:0">${ML(b.m)}</h1><button class="btn icon" data-mon="1" ${latest ? 'disabled' : ''} aria-label="Next month">›</button></div>
${b.oldCash ? `<div class="notice"><span>Your old budget had <b>${money(b.oldCash)}</b> as Cash (paychecks plus checking). Check the paychecks and enter your Chase and Amex checking balances below.</span><button data-dismiss>Done</button></div>` : ''}
<div class="cols"><div class="c1"><section style="order:1"><div class="tiles two-t"><div class="tile"><b data-t="over">${money(t.over)}</b><span>Left over</span></div><div class="tile hl"><b data-t="final">${money(t.final)}</b><span>After plans</span></div></div></section>
<section style="order:4"><h2>Bills and spending <small class="mut"><span data-t="toPay">${money(t.toPay)}</span> still to pay</small></h2>
<div class="bls">${m.lines.map(l => line(l, 'lines')).join('')}</div>
<button class="more" data-addline="lines">+ Add a bill or category</button></section>
<section style="order:6"><h2>Plans for the left over <small class="mut"><span data-t="after">${money(t.after)}</span> to move</small></h2>
<div class="bls">${m.plans.map(l => line(l, 'plans')).join('')}</div>
<button class="more" data-addline="plans">+ Add a plan</button></section></div>
<div class="c2"><section style="order:2"><h2 class="first">Cash <small class="mut" data-t="cash">${money(t.cash)}</small></h2>
<div class="card">${m.pay.map(p => { const d = deposit(m, p); return `<div class="row"><span>${esc(p.name)}</span><span class="rr2">${d ? `<span class="in">✓ In ${esc(acct(d.acct)?.name || '')} · ${money(d.amt)}</span><button class="sm" data-undo="${d.id}">Undo</button>` : `<input inputmode="decimal" data-payamt="${p.id}" value="${p.amt}" aria-label="${esc(p.name)} amount"><button class="sm" data-in="${p.id}">Came in</button>`}<button class="sm ghostb" data-payedit="${p.id}" aria-label="Edit ${esc(p.name)}">⋯</button></span></div>`; }).join('')}
${checking().map(accRow).join('')}
<div class="row addrow"><button class="sm" data-addpay>+ Paycheck</button><button class="sm" data-addacc="checking">+ Account</button></div></div></section>
<section style="order:3"><h2>Cards <small class="mut" data-t="owed">${money(t.owed)}</small></h2>
<div class="card">${cards().map(accRow).join('')}<div class="row addrow"><button class="sm" data-addacc="card">+ Card</button></div></div></section>
<section style="order:5"><div class="card eq">
<div class="row"><span>Cash</span><b data-t="cash">${money(t.cash)}</b></div>
<div class="row"><span>− Card balances</span><b data-t="owed">${money(t.owed)}</b></div>
<div class="row"><span>− Still to pay</span><b data-t="toPay">${money(t.toPay)}</b></div>
<div class="row tot"><span>Left over</span><b data-t="over">${money(t.over)}</b></div></div></section>
<section style="order:7"><div class="card eq"><div class="row"><span>Left over</span><b data-t="over">${money(t.over)}</b></div><div class="row"><span>− Plans</span><b data-t="after">${money(t.after)}</b></div>
<div class="row tot"><span>After plans</span><b data-t="final">${money(t.final)}</b></div></div>
<p class="mut small" data-t="hint">${hint(t)}</p>
${latest ? `<button class="more" data-nextmonth>Start ${ML(Dt.addMonths(b.m, 1))}</button>` : ''}</section></div></div>`;
    paint();
  };
  const hint = t => t.final < 0 ? `You're ${money(-t.final)} short after plans: trim a plan or your end-of-month moves.` : t.final > 0 ? `${money(t.final)} not planned yet: room to add to investing or an earmark.` : 'Every dollar has a job.';
  const paint = () => {
    const t = totals();
    el.querySelectorAll('[data-t]').forEach(x => { const k = x.dataset.t; if (k == 'hint') x.textContent = hint(t); else { x.textContent = money(t[k]); x.classList.toggle('neg', t[k] < 0 && (k == 'over' || k == 'final')); } });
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
    else if ('plan' in x.dataset || 'name' in x.dataset) draw();
  });

  el.addEventListener('click', ev => {
    const btn = ev.target.closest('button'); if (!btn) return;
    const D = btn.dataset, m = M();
    if (D.mon) { const k = Object.keys(B().months).sort(), j = k.indexOf(B().m) + +D.mon; if (k[j]) { B().m = k[j]; state.save(); draw(); } }
    else if ('dismiss' in D) { delete B().oldCash; state.save(); draw(); }
    else if ('more' in D) { const l = lineOf(btn); open.has(l.id) ? open.delete(l.id) : open.add(l.id); draw(); }
    else if (D.undo) { undo(D.undo); draw(); }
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
      const copy = l => l.map(x => ({ ...x, id: uid() }));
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

  function recordSheet(l, sec, done) {
    const s = spent(M(), l), left = Math.max(0, r2(l.plan - s));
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

  draw();
}

export function radios(list, name, sel) {
  if (!list.length) return '<p class="mut small">Add an account first.</p>';
  const pick = list.some(a => a.id == sel) ? sel : list.length == 1 ? list[0].id : null;
  return `<div class="radios">${list.map(a => `<label><input type="radio" name="${name}" value="${a.id}"${a.id == pick ? ' checked' : ''}><span>${esc(a.name)}</span></label>`).join('')}</div>`;
}
