import { ctx, cache, configured, loadClient } from './db.js';
import * as Dt from './dates.js';
import * as state from './state.js';
import * as X from './exercises.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as Body from './body.js';
import { $, $$, esc, money, sheet, toast, toTop } from './util.js';
import budget from './budget.js';
import workout from './workout.js';
import worship from './worship.js';
import home from './home.js';
import study from './study.js';
import journal from './journal.js';

const app = $('#app');

// Screens are addressed by the URL hash, e.g. #budget, #workout/library/<id>/edit
function render() {
  const [top, ...rest] = location.hash.slice(1).split('/').filter(Boolean);
  const page = ['workout', 'worship', 'journal', 'budget', 'study'].includes(top) ? top : 'home';
  drawNav(page, rest[0]);
  // each section has its own accent colour (see body[data-sec] in app.css)
  document.body.dataset.sec = page;
  document.body.dataset.sub = rest[0] || '';
  const el = document.createElement('div');
  app.replaceChildren(crumb(page, rest[0]), el);
  ({ home, workout, worship, journal, budget, study })[page](el, rest);
  const f = document.createElement('div');
  f.id = 'foot';
  f.innerHTML = `<span id="sync">${esc(state.getStatus())}</span>${ctx.user ? '<span class="fbtns"><button data-backups>Backups</button><button data-out>Sign out</button></span>' : ''}`;
  app.append(f);
}

let lastHash = location.hash;
addEventListener('hashchange', () => {
  // only jump to the top when moving to a different screen
  const same = location.hash.split('/').slice(0, 2).join('/') == lastHash.split('/').slice(0, 2).join('/') && !location.hash.includes('/edit') && !lastHash.includes('/edit');
  lastHash = location.hash;
  render();
  if (!same) toTop();
});

// Navigation: icon bar at the bottom on a phone; on a wide screen a sidebar listing every page
const SECTIONS = [
  ['home', 'Home', '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>', []],
  ['budget', 'Budget', '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/>', [['', 'Month'], ['earmarks', 'Earmarks'], ['trends', 'Trends']]],
  ['workout', 'Workout', '<path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/>', [['today', 'Today'], ['plan', 'Plan'], ['history', 'History'], ['library', 'Library'], ['events', 'Events'], ['body', 'Body']]],
  ['worship', 'Worship', '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5c-.8 0-1.5-.7-1.5-1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/>', [['', 'Today'], ['catechism', 'Catechism'], ['confession', 'Confession'], ['bible', 'Bible']]],
  ['journal', 'Journal', '<path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v15.5h-12A2 2 0 0 1 5 18.5V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M5 18.5a2 2 0 0 1 2-2h12M9 8h6M9 11h4"/>', [['', 'Journals'], ['history', 'History']]],
  ['study', 'Study', '<path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.7V16c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.3M21.5 9.5V15"/>', [['', 'This week'], ['weber', 'Weber State'], ['personal', 'Personal']]],
];
// On a wide screen each section's list of pages can be folded away; remembered per device
const shut = new Set(cache.get('navshut', []));
const chev = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
const curSub = (page, sub = '') => (page == 'workout' ? (sub || 'today') : page == 'journal' ? (sub == 'history' ? 'history' : '') : page == 'study' ? (sub == 'personal' ? 'personal' : ['weber', 'l'].includes(sub) ? 'weber' : '') : sub == 'today' ? '' : sub || '');
// A slim header above every page: where you are, in the section's colour
function crumb(page, sub) {
  const [, n, svg, subs] = SECTIONS.find(s => s[0] == page), cur = curSub(page, sub), l = subs.find(s => s[0] == cur)?.[1];
  const h = document.createElement('header');
  h.className = 'crumb';
  h.innerHTML = `<span class="cic"><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg></span><span class="csec">${n}</span>${l ? `<span class="csep">/</span><span class="cpg">${l}</span>` : ''}`;
  return h;
}
function drawNav(page, sub = '') {
  const cur = page == 'workout' ? (sub || 'today') : page == 'journal' ? (sub == 'history' ? 'history' : '') : page == 'study' ? (sub == 'personal' ? 'personal' : ['weber', 'l'].includes(sub) ? 'weber' : '') : sub == 'today' ? '' : sub || '';
  $('nav').innerHTML = `<div class="brand"><b>Hub</b><small>${Dt.fmt(Dt.today(), { weekday: 'short', month: 'short', day: 'numeric' })}</small></div>${SECTIONS.map(([k, n, svg, subs]) => `<div class="ns${k == page ? ' on' : ''}${shut.has(k) ? ' shut' : ''}" style="--h:var(--h-${k})"><a class="nt" href="#${k == 'workout' ? 'workout/' + cache.get('wsub', 'today') : k == 'home' ? 'home' : k}" aria-current="${k == page ? 'page' : 'false'}"><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg><span>${n}</span></a>${subs.length ? `<button class="nx" data-nx="${k}" aria-expanded="${!shut.has(k)}" aria-label="${shut.has(k) ? 'Show' : 'Hide'} ${n} pages">${chev}</button><div class="nsub">${subs.map(([s2, l]) => `<a href="#${k}${s2 ? '/' + s2 : ''}" class="${k == page && s2 == cur ? 'on' : ''}">${l}</a>`).join('')}</div>` : ''}</div>`).join('')}`;
}
$('nav').addEventListener('click', e => {
  const b = e.target.closest('[data-nx]'); if (!b) return;
  const k = b.dataset.nx, ns = b.parentElement;
  shut.has(k) ? shut.delete(k) : shut.add(k);
  cache.set('navshut', [...shut]);
  ns.classList.toggle('shut', shut.has(k));
  b.setAttribute('aria-expanded', !shut.has(k));
  b.setAttribute('aria-label', `${shut.has(k) ? 'Show' : 'Hide'} ${ns.querySelector('.nt span').textContent} pages`);
});

document.addEventListener('click', async e => {
  if (!e.target.closest('[data-out]')) return;
  if (!confirm('Sign out of Hub on this device?')) return;
  await ctx.sb?.auth.signOut();
  localStorage.clear();
  location.reload();
});

// Re-draw after new data arrives, unless the person is in the middle of editing.
const quietRender = () => { if (!location.hash.includes('/edit') && !location.hash.endsWith('/new') && !app.contains(document.activeElement)) render(); };
state.setOnRemote(quietRender);

// ---- sign-in and sync ----
$('#lform').addEventListener('submit', async e => {
  e.preventDefault(); $('#lerr').textContent = '';
  const { data, error } = await ctx.sb.auth.signInWithPassword({ email: $('#lemail').value.trim(), password: $('#lpass').value });
  if (error) { $('#lerr').textContent = error.message; return; }
  ctx.user = data.user; $('#login').style.display = 'none';
  render(); await Promise.all([state.pull(), X.refresh(), W.refresh(), E.refresh(), Body.refresh()]);
});

async function boot() {
  if (!configured()) { state.status('Not connected to Supabase: saving on this device only'); return; }
  try { await loadClient(); } catch (e) { state.status('Offline, showing saved copy'); return; }
  const { data: { session } } = await ctx.sb.auth.getSession();
  if (!session) { $('#login').style.display = 'flex'; return; }
  ctx.user = session.user; render();
  await Promise.all([state.pull(), X.refresh(), W.refresh(), E.refresh(), Body.refresh()]);
}

const resync = () => { if (ctx.user && document.visibilityState == 'visible') { state.pull(); X.refresh(); W.refresh(); E.refresh(); Body.refresh(); } };
document.addEventListener('visibilitychange', resync);
addEventListener('focus', resync);
setInterval(() => { if (ctx.user && document.visibilityState == 'visible') state.pull(); }, 120000);

// Backups: earlier versions of the budget / earmarks / worship bundle, kept by the server
const bsum = d => {
  const b = d?.b, m = b?.months?.[b.m];
  if (!m) return 'Older budget format';
  const pays = (m.pay || []).map(p => money(p.amt)).join(' + ');
  const owed = (b.accounts || []).filter(a => a.kind == 'card').reduce((x, a) => x + (+a.bal || 0), 0);
  return `${Dt.monthName(b.m)} · paychecks ${pays || 'none'} · cards ${money(owed)} · ${(m.ev || []).length} recorded`;
};
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-backups]')) return;
  let list;
  try { list = await state.backups(); } catch (err) { toast(err.message); return; }
  if (!list.length) { toast('No backups yet. One is kept each time the budget changes (at most every 15 minutes).'); return; }
  sheet('Restore a backup', `<p class="mut small" style="margin-top:0">Budget, earmarks and worship progress as they were before each change. Workouts and steps aren't affected. Restoring keeps today's copy as a backup too, so you can undo it.</p>
<div class="bkl">${list.map(v => `<label class="bk"><input type="radio" name="v" value="${v.id}"><span><b>${new Date(v.saved_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b><small>${esc(bsum(v.data))}</small></span></label>`).join('')}</div>
<p class="mut small">Now: ${esc(bsum(state.S))}</p>`, f => {
    const v = list.find(x => String(x.id) == f.v.value);
    if (!v) { toast('Pick a backup.'); return false; }
    if (!confirm('Replace your current budget, earmarks and worship progress with this backup?')) return false;
    state.restore(v.data).then(() => { render(); toast('Restored'); }).catch(err => toast(err.message));
  }, 'Restore');
});
addEventListener('online', resync);
// A small flourish when something is checked off: the page redraws on a tap, so remember which
// control was tapped and give its new copy a brief pop once it shows as done.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tg],[data-read],[data-chk]'); if (!b) return;
  const a = ['tg', 'read', 'chk'].find(k => k in b.dataset), sel = b.dataset[a] ? `[data-${a}="${CSS.escape(b.dataset[a])}"]` : `[data-${a}]`;
  const i = $$(sel).indexOf(b);
  requestAnimationFrame(() => { const n = $$(sel)[i] || $$(sel)[0]; if (n) { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); } });
}, true);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

render();
boot();
