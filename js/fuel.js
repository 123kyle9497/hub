// What to aim for in a day: calories and macros as ranges, from the workout plan that day belongs to.
// The plan holds a day without training (plan.food, below). What the calendar has for a day is added on top, so a long ride asks for
// more than a rest day, and a workout that moves takes its food along. Without such a plan the goals typed in by hand count (state.S.f).
//
//   plan.food = { kcal: [lo, hi], protein: [lo, hi], fat: [lo, hi], lb, note }     each pair: a quiet day, a day on your feet
//     lb: the weight it was made for, which says what a workout burns. Carbs are what's left of the calories.
import * as state from './state.js';
import * as W from './workouts.js';
import * as X from './exercises.js';
import * as P from './program.js';
import * as Food from './food.js';
import { minutes } from './charts.js';

export const MAIN = ['kcal', 'protein', 'carbs', 'fat'];
const near = (v, n) => Math.max(0, Math.round(v / n) * n), mid = ([a, b]) => (a + b) / 2;
// What training burns on top of the day itself, per pound: a mile run, or a minute of anything else
const MILE = .7, MINUTE = { Run: .065, Bike: .046, Lift: .023, Circuit: .045, Rehab: .012 }, USUAL = { Lift: 60, Circuit: 45, Rehab: 20, Run: 45, Bike: 60 };

function burn(w, lb) {
  const cat = W.category(w); let n = 0;
  if (cat == 'Run' || cat == 'Bike') for (const i of w.items) {
    const c = X.byId(i.ex)?.category; if (!i.segs?.length && !i.actual?.segs?.length || i.status == 'skipped') continue;
    const did = (i.actual?.segs || []).filter(s => s.done);
    for (const s of did.length ? did : i.segs || []) { const mi = +s.dmax || +s.dist || 0, min = minutes(s.time) || 0; n += c == 'Bike' ? (min || mi * 4.2) * MINUTE.Bike : mi ? mi * MILE : min * MINUTE.Run; }
  }
  return (n || (w.duration_sec > 300 ? Math.min(120, w.duration_sec / 60) : USUAL[cat] || 45) * (MINUTE[cat] || .03)) * lb;
}
export const planOn = d => P.plans('me').find(p => p.start <= d && d <= p.end) || null;
// a day's ranges under a plan's food, with these workouts
export function reckon(f, ws) {
  const more = near(ws.reduce((n, w) => n + burn(w, f.lb || 170), 0), 50), fat = f.fat.map(v => near(v + more * .2 / 9, 5)), kcal = f.kcal.map(v => near(v + more, 10));
  return { kcal, protein: f.protein, fat, carbs: kcal.map(v => near((v - mid(f.protein) * 4 - mid(fat) * 9) / 4, 5)), more };   // most of what's added is carbs
}
// { plan, ws, more, kcal, protein, carbs, fat }, each of the four a [lo, hi] or missing. plan is null for goals set by hand
export function aim(d) {
  const plan = planOn(d);
  if (plan?.food) { const ws = W.all().filter(w => w.date == d && W.personOf(w) == 'me' && !['missed', 'skipped'].includes(P.wstate(w))); return { plan, ws, ...reckon(plan.food, ws) }; }
  return { plan: null, ws: [], more: 0, ...Object.fromEntries(Object.entries(Food.goals()).filter(x => MAIN.includes(x[0]) && x[1]).map(([k, v]) => [k, [v, v]])) };
}
export const setFood = (plan, food) => { if (food) plan.food = food; else delete plan.food; state.save(); };
