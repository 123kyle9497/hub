// What a meal adds up to. Used by the app and by the server part (worker/index.js).
//
// A food: { id, name, qty, unit, per, kcal, protein, carbs, fat, fiber, guess }. Its numbers are for `per` units, the way a label or a
// page gives them (250 kcal per 300 g), and `qty` is how much was eaten. So when the amount is changed, everything else follows.
// guess: the amount was judged, not weighed or told.
export const PARTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];
export const eaten = (x, k) => (+x[k] || 0) * (+x.qty || 0) / (+x.per || 1);
export const tidy = v => Math.round(v * 100) / 100;
export const total = items => Object.fromEntries(PARTS.map(k => [k, items?.length ? tidy(items.reduce((n, x) => n + eaten(x, k), 0)) : null]));   // null: not counted
