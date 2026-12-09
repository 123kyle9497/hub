// One-time import of the sessions from the original Hub page into the planner.
import { S } from './state.js';
import { cache } from './db.js';
import * as W from './workouts.js';
import * as X from './exercises.js';

export const hasOldPlan = () => !cache.get('old-imported', false) && (S.ses || []).length > 0;

const nums = s => (String(s).match(/\d+(\.\d+)?/g) || []).map(Number);
// "1×12, 2×8" -> [12, 8, 8];  "10" -> [10, 10] (for 2 sets)
function expand(str, count) {
  const parts = String(str).split(',').map(p => p.trim()).filter(Boolean);
  let out = [];
  if (parts.some(p => /×/.test(p))) for (const p of parts) { const m = p.match(/(\d+)\s*×\s*(.+)/); if (m) out.push(...Array(+m[1]).fill(m[2])); else out.push(p); }
  else out = Array(count).fill(str);
  while (out.length < count) out.push(out.at(-1));
  return out.slice(0, Math.max(count, out.length));
}
function load(str) {
  const bw = /\bBW\b/i.test(str), n = nums(str);
  return { bw, weight: bw ? (n[0] ?? null) : (n[0] ?? null) };
}

async function exerciseNamed(name, category) {
  const found = X.all().find(e => e.name.toLowerCase() == name.toLowerCase());
  return found || X.save({ name, category });
}

export async function importOldPlan() {
  let made = 0;
  for (const s of S.ses) {
    const items = [];
    if (s.ex) {
      for (const e of s.ex) {
        const reps = expand(e.r, e.s), wts = expand(e.w, e.s);
        const sets = reps.map((r, i) => ({ reps: nums(r)[0] ?? null, ...load(wts[i] ?? wts.at(-1)), hold: null }));
        const note = /single leg/i.test(e.w) ? 'single leg' : '';
        for (const name of e.n.split(' / ').map(x => x.trim())) {
          const ex = await exerciseNamed(name[0].toUpperCase() + name.slice(1), 'Lift');
          items.push({ id: crypto.randomUUID(), ex: ex.id, sets: structuredClone(sets), segs: [], note });
        }
      }
    } else {
      if (/circuit/i.test(s.t)) {
        const ex = await exerciseNamed(s.t.split('+')[0].trim(), 'Circuit');
        items.push({ id: crypto.randomUUID(), ex: ex.id, sets: [{ reps: null, weight: null, bw: false, hold: null }], segs: [], note: '' });
      }
      const miles = s.n.match(/([\d.,\s–-]+)\s*miles?/i);
      if (miles) {
        const pace = (s.n.match(/\d+:\d\d\s*[–-]\s*\d+:\d\d/) || [''])[0], zone = (s.n.match(/zone\s*(\d)/i) || [])[1] || '';
        const ranged = /[–-]/.test(miles[1]);
        const dists = ranged ? [nums(miles[1])[0]] : miles[1].split(',').map(x => nums(x)[0]).filter(x => x != null);
        const ex = await exerciseNamed('Run', 'Run');
        items.push({ id: crypto.randomUUID(), ex: ex.id, sets: [], segs: dists.map(d => ({ dist: d, pace, zone, time: '' })), note: ranged ? s.n : '' });
      }
    }
    await W.save({ date: s.d, name: s.t, notes: '', is_circuit: false, items });
    made++;
  }
  cache.set('old-imported', true);
  return made;
}
