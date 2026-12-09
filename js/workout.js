import { cache } from './db.js';
import library from './library.js';
import oldweek from './oldweek.js';
import plan from './plan.js';

const TABS = [['today', 'Today'], ['plan', 'Plan'], ['history', 'History'], ['library', 'Library'], ['events', 'Events']];
const SOON = { history: 'History and progress charts come after the planner and logging.', events: 'Event planning comes after History.' };

export default function workout(el, [sub = 'today', ...rest]) {
  if (!TABS.some(t => t[0] == sub)) sub = 'today';
  cache.set('wsub', sub);
  el.innerHTML = `<div class="subnav">${TABS.map(([k, n]) => `<a href="#workout/${k}" class="${k == sub ? 'on' : ''}">${n}</a>`).join('')}</div><div class="sec"></div>`;
  const sec = el.querySelector('.sec');
  if (sub == 'library') library(sec, rest);
  else if (sub == 'plan') plan(sec, rest);
  else if (sub == 'today') oldweek(sec);
  else sec.innerHTML = `<h1>${TABS.find(t => t[0] == sub)[1]}</h1><p class="mut">${SOON[sub]}</p>`;
  el.querySelector('.subnav a.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
