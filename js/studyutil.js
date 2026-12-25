// Pure helpers for Study: grades, syllabus parsing, class days, journal streaks. No DOM, no state.
import * as Dt from './dates.js';

// ---------- grades ----------
// A task counts toward the grade once it has a score and an out-of above zero.
export const graded = k => Number.isFinite(k.score) && Number.isFinite(k.max) && k.max > 0;
export const GCATS = [['assignment', 'Assignments'], ['quiz', 'Quizzes'], ['exam', 'Exams'], ['reading', 'Readings'], ['task', 'Other']];
const LETTERS = [[93, 'A'], [90, 'A−'], [87, 'B+'], [83, 'B'], [80, 'B−'], [77, 'C+'], [73, 'C'], [70, 'C−'], [67, 'D+'], [63, 'D'], [60, 'D−'], [0, 'E']];
export const letter = p => (LETTERS.find(([m]) => p >= m) || LETTERS.at(-1))[1];
export const pct = p => `${Math.round(p * 10) / 10}%`;

// The course grade so far: weighted by category when the course has weights, otherwise by points.
// Returns null until something is graded. cats lists each category that has graded work.
export function courseGrade(c, tasks) {
  const ks = tasks.filter(k => k.course == c.id && graded(k));
  if (!ks.length) return null;
  const w = c.weights || {}, cats = [];
  for (const [kind, name] of GCATS) {
    const xs = ks.filter(k => (k.kind || 'task') == kind);
    if (!xs.length) continue;
    const s = xs.reduce((n, k) => n + k.score, 0), m = xs.reduce((n, k) => n + k.max, 0);
    cats.push({ kind, name, n: xs.length, score: s, max: m, p: s / m * 100, w: +w[kind] || 0 });
  }
  const wsum = cats.reduce((n, x) => n + x.w, 0);
  const weighted = wsum > 0;
  const p = weighted ? cats.reduce((n, x) => n + x.p * x.w, 0) / wsum : ks.reduce((n, k) => n + k.score, 0) / ks.reduce((n, k) => n + k.max, 0) * 100;
  return { p, letter: letter(p), cats, weighted, n: ks.length, unweighted: weighted ? cats.filter(x => !x.w) : [] };
}

// What the part of the course with no scores yet has to average for each letter still in reach.
// Only when the course has weights: they are what says how much is left.
export function needFor(c, tasks) {
  const g = courseGrade(c, tasks); if (!g?.weighted) return null;
  const w = c.weights, total = Object.values(w).reduce((n, x) => n + (+x || 0), 0), got = g.cats.filter(x => x.w), left = total - got.reduce((n, x) => n + x.w, 0);
  if (left <= 0) return null;
  const have = got.reduce((n, x) => n + x.p * x.w, 0);
  const rows = LETTERS.map(([m, l]) => ({ l, need: Math.round((m * total - have) / left) })).filter(x => x.need > 0 && x.need <= 100).slice(0, 3);
  return rows.length ? { rows, what: GCATS.filter(([k]) => +w[k] && !got.some(x => x.kind == k)).map(x => x[1].toLowerCase()) } : null;
}

// ---------- class days ----------
// c.days holds weekday numbers with Monday = 0, the same order as Dt.DOW.
export const dow = d => (Dt.parse(d).getDay() + 6) % 7;
export const meetsOn = (c, d) => Array.isArray(c.days) && c.days.includes(dow(d));
export function classTime(c) {
  const f = t => { if (!/^\d{1,2}:\d{2}$/.test(t || '')) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}${m ? ':' + String(m).padStart(2, '0') : ''} ${ap}`; };
  const a = f(c.time), b = f(c.until);
  return a && b ? `${a.slice(-2) == b.slice(-2) ? a.slice(0, -3) : a} – ${b}` : a;
}
// "Mon Wed, 9:30 – 10:45 AM · Room 204 · Dr. Ames": where the line wraps, a short part stays in one piece
export const courseLine = c => [[daysText(c), classTime(c)].filter(Boolean).join(', '), c.meets, c.prof].filter(Boolean).map(s => (s.length < 28 ? s.replace(/ /g, '\u00a0') : s)).join(' · ');
// the next day a course meets, today included until class starts
export function nextClass(l, c, td, hm = '00:00') {
  for (let i = 0, d = td < l.start ? l.start : td; i < 21 && d <= l.end; i++, d = Dt.addDays(d, 1)) if (classesOn(l, d).includes(c) && (d > td || !c.time || c.time.padStart(5, '0') > hm)) return d;
  return null;
}
// Every week of a course load and what's due in it
export function termWeeks(l) {
  const out = [];
  for (let d = Dt.mondayOf(l.start); d <= l.end; d = Dt.addDays(d, 7)) { const z = Dt.addDays(d, 6), ks = l.tasks.filter(k => k.date >= d && k.date <= z); out.push({ d, z, n: ks.length, done: ks.filter(k => k.done).length, big: ks.filter(k => ['quiz', 'exam'].includes(k.kind)) }); }
  return out;
}
// classes held on a day of a course load, by start time
export const classesOn = (l, d) => d < l.start || d > l.end || (l.off || []).includes(d) ? [] : l.courses.filter(c => meetsOn(c, d)).sort((a, b) => String(a.time || '99').padStart(5, '0').localeCompare(String(b.time || '99').padStart(5, '0')));

// ---------- repeating ----------
// Dates from `from` through `until` that fall on the given weekdays (Monday = 0).
export function repeatDates(from, until, days) {
  const out = [];
  if (!Dt.isDate(from) || !Dt.isDate(until) || !days.length) return out;
  for (let d = from; d <= until && out.length < 200; d = Dt.addDays(d, 1)) if (days.includes(dow(d))) out.push(d);
  return out;
}

// "Read chapter 1-12" -> Read chapter 1, Read chapter 2, … (for a repeating task). null when there's no range to count through.
export function numbered(title) {
  const m = title.match(/(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})/); if (!m || +m[2] <= +m[1] || +m[2] - +m[1] > 200) return null;
  return Array.from({ length: +m[2] - +m[1] + 1 }, (_, i) => title.replace(m[0], String(+m[1] + i)));
}

// ---------- syllabus ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// A kind guessed from the words in a line.
export function guessKind(s) {
  const t = s.toLowerCase();
  if (/\b(exam|midterm|final)s?\b/.test(t)) return 'exam';
  if (/\bquiz(zes)?\b/.test(t)) return 'quiz';
  if (/\b(hw|homework|assignment|paper|essay|project|lab|problem set|pset|report|presentation|due)\b/.test(t)) return 'assignment';
  if (/\b(read|reading|chapter|chapters|ch\.?|pp\.?|pages)\b/.test(t)) return 'reading';
  return 'task';
}
// Pick the year that puts month/day inside (or nearest to) the course load.
function yearFor(l, mo, da) {
  const ys = [...new Set([+l.start.slice(0, 4), +l.end.slice(0, 4)])];
  const c = ys.map(y => `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`);
  return c.find(d => d >= l.start && d <= l.end) || c[0];
}
// One line of a syllabus: a date somewhere at the start, then the title.
// Understands 2027-01-15, 1/15, 1/15/27, 1/15/2027, Jan 15, January 15th, Mon Jan 15, 15 Jan.
export function parseLine(line, l) {
  let s = line.trim().replace(/^[-*•·\s]+/, '');
  if (!s) return null;
  s = s.replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|sday|urday)?\.?,?\s+/i, '');
  let d = null, m;
  const valid = (y, mo, da) => { const x = `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`; return Dt.isDate(x) && Dt.iso(Dt.parse(x)) == x ? x : null; };
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\b[\s:,.–—-]*/))) d = valid(m[1], m[2], m[3]);
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b[\s:,.–—-]*/))) {
    const y = m[3] ? (m[3].length == 2 ? '20' + m[3] : m[3]) : null;
    d = y ? valid(y, m[1], m[2]) : (valid(2000, m[1], m[2]) && yearFor(l, +m[1], +m[2]));
  } else if ((m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b[\s:,.–—-]*/i)) && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    d = m[3] ? valid(m[3], mo, m[2]) : (valid(2000, mo, m[2]) && yearFor(l, mo, +m[2]));
  } else if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?\b[\s:,.–—-]*/i)) && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) {
    const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    d = m[3] ? valid(m[3], mo, m[1]) : (valid(2000, mo, m[1]) && yearFor(l, mo, +m[1]));
  }
  if (!m || !d) return { line, skip: true };
  const title = s.slice(m[0].length).trim();
  if (!title) return { line, skip: true };
  return { date: d, title, kind: guessKind(title) };
}
export const parseSyllabus = (text, l) => text.split(/\r?\n/).map(x => parseLine(x, l)).filter(Boolean);

// ---------- journal ----------
export const JKINDS = [['note', 'Note'], ['quote', 'Quote'], ['question', 'Question'], ['word', 'Word']];
export const tagsOf = s => [...new Set((String(s || '').match(/(^|\s)#([\p{L}\p{N}_-]+)/gu) || []).map(x => x.trim().slice(1).toLowerCase()))];
// Days in a row with at least one entry, ending today (or yesterday, so the streak survives until you write today).
export function streak(dates, td) {
  const has = new Set(dates);
  let d = has.has(td) ? td : Dt.addDays(td, -1), n = 0;
  while (has.has(d)) { n++; d = Dt.addDays(d, -1); }
  return n;
}
// The entry to look back on: older than a few days, the one reviewed longest ago (never reviewed first), oldest first.
export function reviewPick(entries, td, skip = []) {
  const cut = Dt.addDays(td, -3);
  return entries.filter(x => x.date <= cut && x.rv != td && !skip.includes(x.id))
    .sort((a, b) => String(a.rv || '').localeCompare(String(b.rv || '')) || a.date.localeCompare(b.date))[0] || null;
}

// ---------- reading ----------
// Pages a day over the last two weeks of reading, and the day the book would be finished at that pace.
export function pace(b, td) {
  const ss = (b.sessions || []).filter(s => s.date > Dt.addDays(td, -14) && s.date <= td);
  const pages = ss.reduce((n, s) => n + Math.max(0, (s.to || 0) - (s.from || 0)), 0);
  if (!pages) return null;
  const perDay = pages / 14, left = (b.pages || 0) - (b.page || 0);
  return { perDay, eta: b.pages && left > 0 ? Dt.addDays(td, Math.ceil(left / perDay)) : null };
}
// Finishing a book by a day (b.by): the pages left, spread over the reading times planned before then, or over the days
// when none are planned. to(d) is the page to reach by the end of day d. It spreads out again whenever the bookmark moves.
export function readingGoal(b, td, planned = []) {
  const left = (b.pages || 0) - (b.page || 0); if (!b.by || left <= 0) return null;
  const ds = [...new Set(planned)].filter(d => d >= td && d <= b.by).sort(), days = Math.max(1, Math.round((Dt.parse(b.by) - Dt.parse(td)) / 864e5) + 1), n = ds.length || days, per = left / n;
  const at = d => Math.min(n, ds.length ? ds.filter(x => x <= d).length : Math.round((Dt.parse(d) - Dt.parse(td)) / 864e5) + 1);
  return { left, n, per, planned: ds.length > 0, late: b.by < td, to: d => Math.min(b.pages, Math.ceil((b.page || 0) + per * Math.max(1, at(d)))) };
}
// "Mon Wed Fri" style, or "" when the course has no class days
export const daysText = c => (Array.isArray(c.days) && c.days.length ? [...c.days].sort().map(i => Dt.DOW[i]).join(' ') : '');
