// Lets the app open without signal: network first, falling back to the last cached copy.
const C = 'hub-v32', WEB = 'hub-web-1';
const SHELL = ['./', './index.html', './config.js', './manifest.webmanifest', './css/app.css',
  './fonts/figtree.woff2', './fonts/figtree-italic.woff2', './fonts/fraunces.woff2', './fonts/fraunces-italic.woff2',
  './js/main.js', './js/db.js', './js/state.js', './js/util.js', './js/dates.js', './js/icons.js',
  './js/planner.js', './js/plandata.js', './js/plansheet.js', './js/plandrag.js', './js/lanes.js', './js/sources.js', './js/todos.js', './js/quick.js',
  './js/quickparse.js', './js/home.js',
  './js/bible.js', './js/body.js', './js/budget.js', './js/charts.js', './js/earmarks.js', './js/events.js', './js/eventsview.js',
  './js/exercises.js', './js/history.js', './js/import-old.js', './js/journal.js', './js/library.js', './js/money.js', './js/picker.js',
  './js/plan.js', './js/program.js', './js/programview.js', './js/progress.js', './js/study.js', './js/studying.js', './js/studyutil.js',
  './js/usual.js', './js/timer.js', './js/today.js', './js/trends.js', './js/workout.js', './js/workouts.js', './js/worship.js',
  './data/wsc.json', './data/wcf.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== C && k !== WEB).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin && u.hostname !== 'cdn.jsdelivr.net') return;
  // the Bible text never changes: each book is kept from the first time it's opened, across versions
  if (u.pathname.includes('/data/web/')) {
    e.respondWith(caches.open(WEB).then(c => c.match(r).then(m => m || fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }))));
    return;
  }
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(C).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
