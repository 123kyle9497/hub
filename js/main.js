import { ctx, cache, configured, loadClient } from './db.js';
import * as state from './state.js';
import * as X from './exercises.js';
import * as W from './workouts.js';
import * as E from './events.js';
import { $, $$, esc } from './util.js';
import budget from './budget.js';
import workout from './workout.js';
import worship from './worship.js';

const app = $('#app');

// Screens are addressed by the URL hash, e.g. #budget, #workout/library/<id>/edit
function render() {
  const [top, ...rest] = location.hash.slice(1).split('/').filter(Boolean);
  const page = ['workout', 'worship'].includes(top) ? top : 'budget';
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.go == page));
  const el = document.createElement('div');
  app.replaceChildren(el);
  ({ workout, worship, budget })[page](el, rest);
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

$('nav').addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  location.hash = b.dataset.go == 'workout' ? 'workout/' + cache.get('wsub', 'today') : b.dataset.go;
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
  render(); await Promise.all([state.pull(), X.refresh(), W.refresh(), E.refresh()]);
});

async function boot() {
  if (!configured()) { state.status('Not connected to Supabase: saving on this device only'); return; }
  try { await loadClient(); } catch (e) { state.status('Offline, showing saved copy'); return; }
  const { data: { session } } = await ctx.sb.auth.getSession();
  if (!session) { $('#login').style.display = 'flex'; return; }
  ctx.user = session.user; render();
  await Promise.all([state.pull(), X.refresh(), W.refresh(), E.refresh()]);
}

const resync = () => { if (ctx.user && document.visibilityState == 'visible') { state.pull(); X.refresh(); W.refresh(); E.refresh(); } };
document.addEventListener('visibilitychange', resync);
addEventListener('online', resync);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

render();
boot();
