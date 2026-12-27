import { ctx, cache, configured, loadClient, says } from './db.js';
import * as Dt from './dates.js';
import * as state from './state.js';
import * as X from './exercises.js';
import * as W from './workouts.js';
import * as E from './events.js';
import * as Body from './body.js';
import * as Food from './food.js';
import * as Pics from './pics.js';
import * as D from './plandata.js';
import * as So from './sources.js';
import { $, $$, cap, esc, money, sheet, toast, toTop } from './util.js';
import { ic } from './icons.js';
import { openQuick, tags } from './quick.js';
import planner, { V } from './planner.js';
import budget from './budget.js';
import workout from './workout.js';
import worship from './worship.js';
import study from './study.js';
import journal from './journal.js';

const app = $('#app'), nav = $('#nav');
window.hubOn = true; try { sessionStorage.removeItem('hub-tries'); } catch (e) { /* no matter */ }   // every file is here and they fit together (see index.html)

// ---------- pages ----------
// The planner is the middle of the app; every other section keeps its own things and sends them there for a time.
// [key, name, pages]; a page is [route, name]. The key is also the icon and the color.
const SECTIONS = [
  ['planner', 'Planner', [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['list', 'To-dos'], ['overview', 'Overview']]],
  ['budget', 'Budget', [['', 'Month'], ['tasks', 'To-dos'], ['earmarks', 'Earmarks'], ['trends', 'Trends']]],
  ['workout', 'Workout', [['today', 'Today'], ['program', 'Plan'], ['plan', 'Calendar'], ['history', 'History'], ['library', 'Library'], ['events', 'Events'], ['body', 'Body']]],
  ['worship', 'Worship', [['', 'Today'], ['catechism', 'Catechism'], ['confession', 'Confession'], ['bible', 'Bible']]],
  ['journal', 'Journal', [['', 'Journals'], ['prayers', 'Prayers'], ['history', 'History']]],
  ['study', 'Study', [['', 'Studying'], ['week', 'This week'], ['weber', 'Weber State'], ['personal', 'Personal']]],
];
const PAGES = { workout, worship, journal, budget, study };
const BAR = { planner: '#15171F', budget: '#00816A', workout: '#D4400C', worship: '#F5B32E', journal: '#8E24AA', study: '#2A6DF0' };
const GRID = ['', 'day', 'week', 'month'];   // planner pages that fill the screen
const curSub = (page, sub = '') => (page == 'planner' ? (GRID.includes(sub) ? V.view : sub)
  : page == 'workout' ? (sub || 'today')
  : page == 'journal' ? (['history', 'prayers'].includes(sub) ? sub : '')
  : page == 'study' ? (sub == 'personal' ? 'personal' : ['weber', 'l'].includes(sub) ? 'weber' : ['week', 'w'].includes(sub) ? 'week' : '')
  : ['today', 'go'].includes(sub) ? '' : sub || '');
const where = (h = location.hash) => {
  const [top, ...rest] = h.slice(1).split('/').filter(Boolean);
  return top == 'home' ? ['planner', ['overview']] : PAGES[top] ? [top, rest] : ['planner', rest];
};

// Screens are addressed by the URL hash, e.g. #planner/week/2027-01-11, #budget, #workout/library/<id>/edit
function render() {
  const [page, rest] = where(), grid = page == 'planner' && GRID.includes(rest[0] || '');
  // each section has its own color (see body[data-sec] in app.css)
  document.body.dataset.sec = page;
  document.body.dataset.sub = rest[0] || '';
  document.body.classList.toggle('grid', grid);
  // reading and writing get the whole screen on a phone
  const focus = (page == 'worship' && (rest[0] == 'go' || (rest[0] == 'bible' && rest[2]) || (rest[0] == 'confession' && rest[1]))) || (page == 'journal' && rest[0] == 'e');
  document.body.classList.toggle('focus', focus);
  $('meta[name=theme-color]').content = focus && innerWidth < 860 ? '#F2F4F8' : BAR[page];
  const el = document.createElement('div');
  app.replaceChildren(...(grid ? [el] : [band(page, rest[0]), el]));
  if (page == 'planner') planner(el, rest);
  else { el.className = 'page'; PAGES[page](el, rest); }
  drawNav(page, rest[0]);
  if (grid) return;
  const f = document.createElement('div');
  f.id = 'foot'; f.innerHTML = foot();
  app.append(f);
  const t = $('.tabs', app), on = $('.tabs .on', app);
  if (on) t.scrollLeft = on.offsetLeft - (t.clientWidth - on.offsetWidth) / 2;
}
const foot = () => `<span data-sync>${esc(state.getStatus())}</span>${ctx.user ? '<span class="fbtns"><button data-backups>Backups</button><button data-out>Sign out</button></span>' : ''}`;

// ---------- moving between pages ----------
// A page opens at its top. Going back returns to where you were on it: with the Back button or a swipe by the place in the
// browser's history (its state holds a key), with the app's own back links by the page. A new date on the same page stays put.
const phone = matchMedia('(max-width:859px)'), scrolled = () => (phone.matches ? app.scrollTop : scrollY);
const setY = y => (phone.matches ? app : window).scrollTo(0, y);
const byEntry = new Map(), byPage = new Map(); let lastHash = location.hash, entry = null, came = '', viaBack = false, hand = 0;
const pageOf = h => { const [p, [a = '', ...r]] = where(h); return [p, a == 'w' ? 'week' : a || (p == 'workout' ? 'today' : ''), ...r.filter(x => !/^\d{4}-\d\d(-\d\d)?$|^month$/.test(x))].join('/'); };
const mark = () => { entry = history.state?.k; if (!entry) { entry = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); history.replaceState({ ...history.state, k: entry }, ''); } };
for (const n of ['wheel', 'pointerdown', 'touchstart', 'keydown']) addEventListener(n, () => { hand = performance.now(); }, { passive: true, capture: true });
// (some pages load their text a moment later and are only then tall enough; a hand on the page ends the wait)
function backTo(y) { const t = performance.now(); (function step() { if (hand > t) return; setY(y); if (Math.abs(scrolled() - y) > 2 && performance.now() - t < 900) requestAnimationFrame(step); })(); }
addEventListener('click', e => {
  const a = e.target.closest?.('#app a[href^="#"]');
  viaBack = !!a && !a.closest('.band') && (a.matches('.back') || (!!came && pageOf(a.getAttribute('href')) == came));
}, true);
history.scrollRestoration = 'manual'; mark();
addEventListener('hashchange', () => {
  const y = scrolled(), from = pageOf(lastHash), to = pageOf(location.hash), k = history.state?.k, link = viaBack; viaBack = false;
  if (entry) byEntry.set(entry, y); if (from != to) { byPage.set(from, y); came = from; }
  lastHash = location.hash; mark(); render();
  const z = k && byEntry.has(k) ? byEntry.get(k) : from == to ? y : link ? byPage.get(to) || 0 : 0;
  if (z) backTo(z); else toTop();
});

// The solid bar at the top of a section: its name, its pages, and a way to add something
function band(page, sub) {
  const [, n, subs] = SECTIONS.find(s => s[0] == page), cur = curSub(page, sub), h = document.createElement('header');
  h.className = 'band';
  h.innerHTML = `<div class="bandh"><a class="bandt" href="#${page}">${ic(page)}<span>${n}</span></a><button class="bandadd" data-quick aria-label="Add to the planner">${ic('plus')}<span>Add</span></button></div>
<div class="tabs" role="navigation" aria-label="${n} pages">${subs.map(([k, l]) => `<a href="#${page}${k ? '/' + k : ''}" class="${k == cur ? 'on' : ''}"${k == cur ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  return h;
}

// Navigation: a tab bar at the bottom on a phone; on a wide screen a sidebar listing every page.
// There, the section you're in shows its pages; the others open with their arrow. Remembered per device.
const opened = new Set(cache.get('navopen', [])), folded = new Set(cache.get('navfold', []));
const isOpen = (k, page) => (k == page ? !folded.has(k) : opened.has(k));
// how many things in each section still have no time (the next week), and today's for the planner
function counts() {
  if (!D.P()) return {};
  const n = { planner: So.countToPlan(Dt.today()) };
  for (const k of Object.keys(PAGES)) n[k] = So.forSection(k, 7).left.length;
  return n;
}
const tip = n => (n ? `${n} without a time` : '');
function drawNav(page, sub = '') {
  const cur = curSub(page, sub), n = counts();
  nav.innerHTML = `<div class="brand"><a href="#planner">Hub</a><small>${Dt.fmt(Dt.today(), { weekday: 'short', month: 'short', day: 'numeric' })}</small></div>
<button class="navadd" data-quick>${ic('plus')}<span>Add</span><kbd>N</kbd></button>
${SECTIONS.map(([k, name, subs]) => { const o = isOpen(k, page); return `<div class="ns${k == page ? ' on' : ''}${o ? '' : ' shut'}" style="--h:var(--c-${k});--hon:var(--on-${k})"><a class="nt" href="#${k == 'workout' ? 'workout/' + cache.get('wsub', 'today') : k}" aria-current="${k == page ? 'page' : 'false'}"><i>${ic(k)}</i><span>${name}</span><b data-cnt="${k}" title="${tip(n[k])}">${n[k] || ''}</b></a><button class="nx" data-nx="${k}" aria-expanded="${o}" aria-label="${o ? 'Hide' : 'Show'} ${name} pages">${ic('down')}</button><div class="nsub">${subs.map(([s2, l]) => `<a href="#${k}${s2 ? '/' + s2 : ''}" class="${k == page && s2 == cur ? 'on' : ''}">${l}</a>`).join('')}</div></div>`; }).join('')}
<div class="nfoot">${foot()}</div>`;
}
const recount = () => { const n = counts(); $$('[data-cnt]', nav).forEach(b => { const x = n[b.dataset.cnt]; b.textContent = x || ''; b.title = tip(x); }); };
D.onChange(recount); W.onChange(recount);
addEventListener('hubnav', () => { lastHash = location.hash; entry = history.state?.k; const [p, r] = where(); document.body.dataset.sub = r[0] || ''; drawNav(p, r[0]); });
nav.addEventListener('click', e => {
  const b = e.target.closest('[data-nx]'); if (!b) return;
  const k = b.dataset.nx, ns = b.parentElement, on = ns.classList.contains('shut');
  if (ns.classList.contains('on')) on ? folded.delete(k) : folded.add(k); else on ? opened.add(k) : opened.delete(k);
  cache.set('navopen', [...opened]); cache.set('navfold', [...folded]);
  ns.classList.toggle('shut', !on);
  b.setAttribute('aria-expanded', on);
  b.setAttribute('aria-label', `${on ? 'Hide' : 'Show'} ${ns.querySelector('.nt span').textContent} pages`);
});

// Add something from anywhere. In Budget it starts out as a money to-do.
document.addEventListener('click', e => {
  if (e.target.closest('[data-quick]')) openQuick({ tag: where()[0] == 'budget' ? tags().find(t => t.sec == 'budget') : null });
});

document.addEventListener('click', async e => {
  if (!e.target.closest('.fbtns [data-out]')) return;
  // signing out empties this device, so what's still on its way goes first
  const left = () => state.unsaved() || W.unsynced() || Food.unsynced();
  if (left()) await Promise.race([Promise.all([state.push(), W.flush(), Food.flush()]), new Promise(r => setTimeout(r, 4000))]);
  if (!confirm(left() ? 'Some changes on this device haven’t reached your account yet. Signing out would lose them. Sign out anyway?' : 'Sign out of Hub on this device?')) return;
  await ctx.sb?.auth.signOut(); await Pics.clear();
  localStorage.clear(); leave();
});
// The device is empty now. Whatever is still going on may not write anything to it until the page is a new one.
const leave = () => { Storage.prototype.setItem = () => {}; location.reload(); };
// signed out in another window: this one has nothing left to show either
addEventListener('storage', e => { if (e.key === null) leave(); });

// Re-draw after new data arrives, unless the person is in the middle of editing.
// The planner redraws itself in place, so what's open and selected stays put.
// part way down a chapter, with a note typed, or in the middle of a review
const reading = () => app.querySelector('.rdart') && (app.querySelector('.wdots') || app.querySelector('.rdfoot textarea')?.value || Math.max(app.scrollTop, scrollY) > 120);
const quietRender = () => {
  D.setup();
  if (app.querySelector('.pl')) return D.emit();
  if (!location.hash.includes('/edit') && !location.hash.endsWith('/new') && !app.contains(document.activeElement) && !reading()) render();
  D.emit();
};
state.setOnRemote(quietRender);

// ---- sign-in and sync ----
const askLogin = on => { $('#login').style.display = on ? 'flex' : 'none'; }, asking = () => $('#login').style.display == 'flex';
let asked = 0, starting = null, later = null;
const latest = () => { asked = Date.now(); return Promise.all([state.pull(), X.refresh(), W.refresh(), E.refresh(), Body.refresh(), Food.refresh()]); };
$('#lform').addEventListener('submit', async e => {
  e.preventDefault(); $('#lerr').textContent = '';
  const { data, error } = await ctx.sb.auth.signInWithPassword({ email: $('#lemail').value.trim(), password: $('#lpass').value });
  if (error) { $('#lerr').textContent = cap(says(error)); return; }
  ctx.user = data.user; askLogin(false);
  render(); await latest();
});

// Without a signal the app goes on with the copy on this device, and signs in once there is one. Only a sign-in that is
// missing or refused asks for the password: a key that couldn't be renewed for lack of signal doesn't.
async function boot() {
  if (!configured()) { state.status('Not connected to Supabase: saving on this device only'); return; }
  try {
    if (!ctx.sb) { await loadClient(); ctx.sb.auth.onAuthStateChange(e => { if (e == 'SIGNED_OUT' && ctx.user) { ctx.user = null; askLogin(true); } }); }
    const { data: { session }, error } = await ctx.sb.auth.getSession();
    if (!session && /Retryable/.test(error?.name)) throw error;
    if (!session) return askLogin(true);
    ctx.user = session.user;
  } catch (e) { state.status('Offline, showing saved copy'); clearTimeout(later); later = setTimeout(start, 20000); return; }
  render(); await latest();
}
const start = () => (starting ||= boot().finally(() => { starting = null; }));

// back in the app, or back online
const resync = now => {
  if (document.visibilityState != 'visible' || asking()) return;
  if (ctx.sb?.auth.lastRefreshFailure) ctx.sb.auth.lastRefreshFailure = null;   // the library would wait a minute before trying again
  if (!ctx.user) start(); else if (now === true || Date.now() - asked > 1500) latest();   // coming back is said twice: visible and focused
};
document.addEventListener('visibilitychange', resync);
addEventListener('focus', resync);
// put away: send the last change now, before the phone stops the app
document.addEventListener('visibilitychange', () => { if (document.visibilityState == 'hidden') { W.flush(); Food.flush(); state.push(); } });
setInterval(() => { if (ctx.user && document.visibilityState == 'visible') state.pull(); }, 120000);

// Backups: earlier versions of everything in the synced bundle, kept by the server
const bsum = d => {
  const b = d?.b, m = b?.months?.[b.m], pl = d?.p?.blocks?.length;
  if (!m) return 'Older budget format';
  const pays = (m.pay || []).map(p => money(p.amt)).join(' + ');
  const owed = (b.accounts || []).filter(a => a.kind == 'card').reduce((x, a) => x + (+a.bal || 0), 0);
  return `${Dt.monthName(b.m)} · paychecks ${pays || 'none'} · cards ${money(owed)} · ${(m.ev || []).length} recorded${pl ? ` · ${pl} planner blocks` : ''}`;
};
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-backups]')) return;
  let list;
  try { list = await state.backups(); } catch (err) { toast(err.message); return; }
  if (!list.length) { toast('No backups yet. One is kept each time something changes (at most every 15 minutes).'); return; }
  sheet('Restore a backup', `<p class="mut small" style="margin-top:0">Your planner, budget, earmarks, worship, journals and studies as they were before each change. Workouts, steps and meals aren't affected. Restoring keeps today's copy as a backup too, so you can undo it.</p>
<div class="bkl">${list.map(v => `<label class="bk"><input type="radio" name="v" value="${v.id}"><span><b>${new Date(v.saved_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b><small>${esc(bsum(v.data))}</small></span></label>`).join('')}</div>
<p class="mut small">Now: ${esc(bsum(state.S))}</p>`, f => {
    const v = list.find(x => String(x.id) == f.v.value);
    if (!v) { toast('Pick a backup.'); return false; }
    if (!confirm('Replace your current planner, budget, earmarks, worship, journals and studies with this backup?')) return false;
    state.restore(v.data).then(() => { render(); toast('Restored'); }).catch(err => toast(err.message));
  }, 'Restore');
});
addEventListener('online', () => resync(true));
// An iPhone can leave the whole screen pushed up after its keyboard closes. Only #app scrolls on a phone, so put it back.
addEventListener('focusout', () => setTimeout(() => {
  if (matchMedia('(max-width:859px)').matches && !document.activeElement?.matches('input,textarea,select') && document.scrollingElement?.scrollTop) scrollTo(0, 0);
}, 80));
// A small flourish when something is checked off: the page redraws on a tap, so remember which
// control was tapped and give its new copy a brief pop once it shows as done.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tg],[data-read],[data-chk]'); if (!b) return;
  const a = ['tg', 'read', 'chk'].find(k => k in b.dataset), sel = b.dataset[a] ? `[data-${a}="${CSS.escape(b.dataset[a])}"]` : `[data-${a}]`;
  const i = $$(sel).indexOf(b);
  requestAnimationFrame(() => { const n = $$(sel)[i] || $$(sel)[0]; if (n) { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); } });
}, true);

// Opened from this device's copy because the signal was slow (see sw.js): show a newer version once it's here, unless you've begun
const sw = navigator.serviceWorker;
if (sw) {
  let old = false, begun = false;
  for (const t of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(t, () => { begun = true; }, { once: true, capture: true, passive: true });
  sw.addEventListener('message', e => { old = e.data === 'copy'; });
  sw.addEventListener('controllerchange', () => { if (old && !begun) location.reload(); });
  sw.controller?.postMessage('copy?'); sw.register('sw.js').catch(() => {});
  setTimeout(() => sw.controller?.postMessage('check'), 75000);
}

render();
start();
