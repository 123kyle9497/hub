// Lets the app open at once on any signal, or none: network first, but when the page isn't there within half a second, or one
// of its files within two, it opens from the last copy instead, all of it: files of two versions don't work together.
// A new version is fetched in the background either way (install, below), and main.js shows it when it's ready.
const C = 'hub-v36', WEB = 'hub-web-1';
let weak = 0, newer = false;   // weak: until then everything comes from the copy. newer: this page got a file the copy doesn't have
const SHELL = ['./', './index.html', './config.js', './manifest.webmanifest', './css/app.css',
  './fonts/figtree.woff2', './fonts/figtree-italic.woff2', './fonts/fraunces.woff2', './fonts/fraunces-italic.woff2',
  './js/main.js', './js/db.js', './js/state.js', './js/util.js', './js/dates.js', './js/icons.js',
  './js/planner.js', './js/plandata.js', './js/plansheet.js', './js/plandrag.js', './js/lanes.js', './js/sources.js', './js/todos.js', './js/quick.js',
  './js/quickparse.js', './js/home.js',
  './js/bible.js', './js/body.js', './js/budget.js', './js/charts.js', './js/earmarks.js', './js/events.js', './js/eventsview.js',
  './js/exercises.js', './js/history.js', './js/import-old.js', './js/journal.js', './js/library.js', './js/money.js', './js/picker.js',
  './js/plan.js', './js/program.js', './js/programview.js', './js/progress.js', './js/study.js', './js/studying.js', './js/studyutil.js',
  './js/food.js', './js/foodview.js', './js/fuel.js', './js/macros.js', './js/pics.js', './js/rows.js',
  './js/under.js', './js/usual.js', './js/timer.js', './js/today.js', './js/trends.js', './js/workout.js', './js/workouts.js', './js/worship.js',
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
  if (u.origin !== location.origin && u.hostname !== 'cdn.jsdelivr.net' || u.pathname.startsWith('/api/')) return;
  // the Bible text never changes: each book is kept from the first time it's opened, across versions
  if (u.pathname.includes('/data/web/')) {
    e.respondWith(caches.open(WEB).then(c => c.match(r).then(m => m || fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }))));
    return;
  }
  e.respondWith(answer(r, u.origin === location.origin));
});
// a page asks whether it was opened from the copy
self.addEventListener('message', e => { if (e.data === 'copy?' && Date.now() < weak) e.source.postMessage('copy'); if (e.data === 'check') e.waitUntil(check().catch(() => {})); });
// A copy made while the server was still going over to a new version can hold files of both. So once per version, a while after it was
// made, every file is asked for again, and all of them are kept together.
async function check() {
  const c = await caches.open(C), l = []; if (await c.match('./checked')) return;
  for (const u of SHELL) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) return; l.push(r); }
  await Promise.all(l.map((r, i) => c.put(SHELL[i], r))); await c.put('./checked', new Response('1'));
}
const tag = res => (res.headers.get('etag') || '').replace('W/', '');
async function answer(r, ours) {
  const page = r.mode === 'navigate', copy = await caches.match(r) || (page && await caches.match('./')) || null;
  if (page) { weak = 0; newer = false; }
  const stop = new AbortController(), fromCopy = () => { weak = Date.now() + 10000; stop.abort(); return copy; };
  if (copy && Date.now() < weak) return fromCopy();
  const net = page ? fetch(r) : fetch(r, { signal: stop.signal });
  if (copy) {
    const res = await Promise.race([net.catch(() => null), new Promise(f => setTimeout(f, page ? 500 : 2000))]);
    if (!(res?.status < 500) && !newer || Date.now() < weak) return fromCopy();   // no answer, or the server is in trouble
  }
  try {
    const res = await net;
    if (res.ok) { if (copy && ours && tag(res) !== tag(copy)) newer = true; const c = res.clone(); caches.open(C).then(x => x.put(r, c)); }
    return res;
  } catch (e) { return copy || Response.error(); }
}
