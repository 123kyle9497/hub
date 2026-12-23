// Lets the app open without signal: network first, falling back to the last cached copy.
const C = 'hub-v28';
const SHELL = ['./', './index.html', './config.js', './manifest.webmanifest', './css/app.css', './fonts/fraunces.woff2', './fonts/fraunces-italic.woff2', './fonts/dmsans.woff2', './fonts/dmsans-italic.woff2', './fonts/plexmono-400.woff2', './fonts/plexmono-500.woff2',
  './js/main.js', './js/db.js', './js/state.js', './js/util.js', './js/budget.js', './js/workout.js',
  './js/exercises.js', './js/library.js', './js/picker.js',
  './js/dates.js', './js/workouts.js', './js/plan.js', './js/import-old.js', './js/today.js', './js/history.js', './js/charts.js', './js/events.js', './js/eventsview.js', './js/timer.js', './js/earmarks.js', './js/trends.js', './js/progress.js', './js/body.js', './js/worship.js', './js/study.js', './js/journal.js', './js/studyutil.js', './js/home.js', './data/wsc.json', './data/wcf.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin && u.hostname !== 'cdn.jsdelivr.net') return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(C).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
