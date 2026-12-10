import { ctx, cache, configured, loadClient } from './db.js';
import * as state from './state.js';
import * as X from './exercises.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as Body from './body.js';
import { $, $$, esc } from './util.js';
import budget from './budget.js';
import workout from './workout.js';
import worship from './worship.js';
import home from './home.js';

const app = $('#app');

// Screens are addressed by the URL hash, e.g. #budget, #workout/library/<id>/edit
function render() {
  const [top, ...rest] = location.hash.slice(1).split('/').filter(Boolean);
  const page = ['workout', 'worship', 'budget'].includes(top) ? top : 'home';
  drawNav(page, rest[0]);
  const el = document.createElement('div');
  app.replaceChildren(el);
  ({ home, workout, worship, budget })[page](el, rest);
  const f = document.createElement('div');
  f.id = 'foot';
  f.innerHTML = `<span id="sync">${esc(state.getStatus())}</span>${ctx.user ? '<button data-out>Sign out</button>' : ''}`;
  app.append(f);
}

let lastHash = location.hash;
addEventListener('hashchange', () => {
  // only jump to the top when moving to a different screen
  const same = location.hash.split('/').slice(0, 2).join('/') == lastHash.split('/').slice(0, 2).join('/') && !location.hash.includes('/edit') && !lastHash.includes('/edit');
  lastHash = location.hash;
  render();
  if (!same) scrollTo(0, 0);
});

// Navigation: icon bar at the bottom on a phone; on a wide screen a sidebar listing every page
const SECTIONS = [
  ['home', 'Home', '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>', []],
  ['budget', 'Budget', '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/>', [['', 'Month'], ['earmarks', 'Earmarks'], ['trends', 'Trends']]],
  ['workout', 'Workout', '<path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/>', [['today', 'Today'], ['plan', 'Plan'], ['history', 'History'], ['library', 'Library'], ['events', 'Events'], ['body', 'Body']]],
  ['worship', 'Worship', '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5c-.8 0-1.5-.7-1.5-1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/>', [['', 'Today'], ['catechism', 'Catechism'], ['confession', 'Confession'], ['bible', 'Bible']]],
];
function drawNav(page, sub = '') {
  const cur = page == 'workout' ? (sub || 'today') : sub == 'today' ? '' : sub || '';
  $('nav').innerHTML = `<div class="brand">Hub</div>${SECTIONS.map(([k, n, svg, subs]) => `<div class="ns${k == page ? ' on' : ''}"><a class="nt" href="#${k == 'workout' ? 'workout/' + cache.get('wsub', 'today') : k == 'home' ? 'home' : k}" aria-current="${k == page ? 'page' : 'false'}"><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg><span>${n}</span></a>${subs.length ? `<div class="nsub">${subs.map(([s2, l]) => `<a href="#${k}${s2 ? '/' + s2 : ''}" class="${k == page && s2 == cur ? 'on' : ''}">${l}</a>`).join('')}</div>` : ''}</div>`).join('')}`;
}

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
addEventListener('online', resync);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

render();
boot();
