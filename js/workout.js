import { cache } from './db.js';
import library from './library.js';
import today from './today.js';
import plan from './plan.js';
import history from './history.js';
import events from './eventsview.js';
import body from './body.js';
import * as W from './workouts.js';

const TABS = [['today', 'Today'], ['plan', 'Plan'], ['history', 'History'], ['library', 'Library'], ['events', 'Events'], ['body', 'Body']];
const SOON = { events: 'Event planning is the next step.' };

// whose workouts the Today, Plan and History pages show
const WHO = [['me', 'Me'], ['her', 'Hers'], ['both', 'Both']];
const PEOPLE_TABS = ['today', 'plan', 'history'];

export default function workout(el, [sub = 'today', ...rest]) {
  if (!TABS.some(t => t[0] == sub)) sub = 'today';
  cache.set('wsub', sub);
  const editing = sub == 'plan' && ['w', 'new'].includes(rest[0]);
  el.innerHTML = `<div class="subnav">${TABS.map(([k, n]) => `<a href="#workout/${k}" class="${k == sub ? 'on' : ''}">${n}</a>`).join('')}</div>${PEOPLE_TABS.includes(sub) && !editing ? `<div class="whobar"><span>Showing</span><div class="seg wseg">${WHO.map(([k, l]) => `<button data-who="${k}" class="${W.who() == k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}<div class="sec"></div>`;
  el.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { W.setWho(b.dataset.who); workout(el, [sub, ...rest]); });
  const sec = el.querySelector('.sec');
  if (sub == 'library') library(sec, rest);
  else if (sub == 'plan') plan(sec, rest);
  else if (sub == 'today') today(sec, rest);
  else if (sub == 'history') history(sec, rest);
  else if (sub == 'events') events(sec, rest);
  else if (sub == 'body') body(sec, rest);
  else sec.innerHTML = `<h1>${TABS.find(t => t[0] == sub)[1]}</h1><p class="mut">${SOON[sub]}</p>`;
  el.querySelector('.subnav a.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
