// How the blocks of one day share its width. Each is { at, len } in minutes; lay() adds
//   l, w     its left edge and its width, as parts of the column (0 to 1)
//   over     it's drawn on top of a long block it falls inside of (lunch, during work)
//   clear    on such a long block: the minutes at its top that nothing covers, which is where its name goes
//   half     … of which only the left half is free, because something starts right after it does
export const MINH = 17;   // the least height a block is drawn at, in px, with the 2px gap below it
const NEAR = 45;          // minutes a long block needs for its name

// Side by side when things overlap: groups that touch share the width, and a block takes what's empty to its right. A very short
// one is drawn a little taller than it is; only another short one has to keep clear of that, a longer one just starts a hair behind it.
function side(list, min) {
  const out = []; let group = [], end = [-1, -1];
  const drawn = x => x.at + Math.max(x.len, min), ends = x => [x.at + x.len, drawn(x)];
  const after = (x, [real, seen]) => x.at >= real - .01 && (x.len >= min * 2 || x.at >= seen - .01);
  const flush = () => {
    const cols = [];
    for (const x of group) { let c = cols.findIndex(z => after(x, z)); if (c < 0) c = cols.length; cols[c] = ends(x); x.c = c; }
    for (const x of group) { x.g = group; x.n = cols.length; x.s = 1; while (x.c + x.s < x.n && !group.some(y => y.c == x.c + x.s && !after(x, ends(y)) && !after(y, ends(x)))) x.s++; out.push(x); }
    group = [];
  };
  for (const x of [...list].sort((a, b) => a.at - b.at || b.len - a.len)) { if (group.length && after(x, end)) { flush(); end = [-1, -1]; } group.push(x); end = [Math.max(end[0], x.at + x.len), Math.max(end[1], drawn(x))]; }
  flush(); return out;
}

// h = pixels an hour
export function lay(list, h) {
  const min = (MINH - 2) / h * 60, under = [], over = [];
  for (const x of list) {
    const host = list.filter(z => z != x && z.len >= 150 && z.len >= x.len * 1.8 && x.at >= z.at && x.at + Math.max(x.len, min) <= z.at + z.len + 1).sort((a, b) => b.len - a.len)[0];
    if (host) over.push({ x, host }); else under.push(x);
  }
  // only one level deep: a block that is itself on top of another doesn't carry more
  const up = new Set(over.map(o => o.x)); for (let i = over.length - 1; i >= 0; i--) if (up.has(over[i].host)) { under.push(over[i].x); up.delete(over[i].x); over.splice(i, 1); }
  const hosts = new Map(); for (const { x, host } of over) hosts.set(host, [...(hosts.get(host) || []), x]);
  const tops = [...hosts].flatMap(([z, l]) => [...new Set(side(l, min).map(x => x.g))].map(g => ({ z, near: g.some(x => x.at < z.at + NEAR), g: g.map(x => ({ x, c: x.c, n: x.n, s: x.s })) })));
  const free = t => 1 - (t.near ? .5 : .32), spread = () => side(under, min).forEach(x => { x.l = x.c / x.n; x.w = x.s / x.n; });
  spread();
  // what would get thinner than a fifth of the day on top of something stands beside it after all
  for (let i; (i = tops.findIndex(t => t.z.w * free(t) / t.g[0].n < .2)) >= 0;) { under.push(...tops.splice(i, 1)[0].g.map(o => o.x)); spread(); }
  for (const t of tops) for (const { x, c, n, s } of t.g) {
    x.over = true; x.w = t.z.w * free(t) * s / n; x.l = t.z.l + t.z.w * (1 - free(t) + free(t) * c / n);
    if (t.near) t.z.half = true; else t.z.clear = Math.min(t.z.clear ?? 1440, x.at - t.z.at);
  }
  return [...under, ...tops.flatMap(t => t.g.map(o => o.x))];
}
