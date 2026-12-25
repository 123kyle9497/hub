// Reads one typed line: "Outline paper fri 3-4:30pm #history", "Pay water bill due the 15th $62 #budget",
// "Stretch every weekday 6am 15m". Pure: no DOM, no state.
// parse(text, { today, day, tags, keep }) -> { title, date, at, any, len, rep, due, pri, amt, tag, spans }
//   any: on its day, but without a set time ("any time", "all day")
//   day: the day that's meant when the line doesn't say (picked beside it, or the one being looked at)
//   tags: [{ tag, … }] names that can follow #;  keep: phrases to leave as plain words (the person un-picked them)
//   spans: [{ s, e, type }] the parts that were understood, for highlighting
import * as Dt from './dates.js';

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WD = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const WDS = 'mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|mon|tues?|weds?|thu(?:rs?)?|fri|sat|sun';
const MO = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const wd = s => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(s.slice(0, 3).toLowerCase());
const mo = s => MON.indexOf(s.slice(0, 3).toLowerCase()) + 1;
const p2 = n => String(n).padStart(2, '0');
const valid = (y, m, d) => { const x = `${y}-${p2(m)}-${p2(d)}`; return m >= 1 && m <= 12 && d >= 1 && d <= 31 && Dt.iso(Dt.parse(x)) == x ? x : null; };
const dow = d => (Dt.parse(d).getDay() + 6) % 7;
const DATE = `today|tod|tonight|tomorrow|tmrw|tmr|tom|this weekend|next week|next month|(?:this |next )?(?:${WD})|in (?:\\d+|an?|one|two|three) (?:days?|weeks?|months?)|(?:${MO})\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MO})(?: \\d{4})?|\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|the \\d{1,2}(?:st|nd|rd|th)`;

// the date a phrase means, counting from td
export function readDate(s, td) {
  s = s.toLowerCase().trim().replace(/\s+/g, ' '); let m;
  if (/^(today|tod|tonight)$/.test(s)) return td;
  if (/^(tomorrow|tmrw|tmr|tom)$/.test(s)) return Dt.addDays(td, 1);
  if (s == 'this weekend') return dow(td) >= 5 ? td : Dt.addDays(Dt.mondayOf(td), 5);
  if (s == 'next week') return Dt.addDays(Dt.mondayOf(td), 7);
  if (s == 'next month') return Dt.addMonths(td.slice(0, 7), 1) + '-01';
  if ((m = new RegExp(`^(this |next )?(${WD})$`).exec(s))) {
    const w = wd(m[2]);
    if (m[1] == 'next ') return Dt.addDays(Dt.mondayOf(td), 7 + w);
    if (m[1] == 'this ' && w == dow(td)) return td;
    return Dt.addDays(td, ((w - dow(td) + 6) % 7) + 1);
  }
  if ((m = /^in (\d+|an?|one|two|three) (day|week|month)s?$/.exec(s))) {
    const n = { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]] || +m[1];
    if (m[2] == 'day') return Dt.addDays(td, n);
    if (m[2] == 'week') return Dt.addDays(td, n * 7);
    const y = Dt.addMonths(td.slice(0, 7), n), last = new Date(+y.slice(0, 4), +y.slice(5), 0).getDate();
    return `${y}-${p2(Math.min(+td.slice(8), last))}`;
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return valid(+m[1], +m[2], +m[3]);
  const soon = (mm, dd) => { const y = +td.slice(0, 4), a = valid(y, mm, dd); return a && a >= td ? a : valid(y + 1, mm, dd) || a; };
  if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s))) return m[3] ? valid(m[3].length == 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]) : soon(+m[1], +m[2]);
  if ((m = new RegExp(`^(${MO})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`).exec(s))) return m[3] ? valid(+m[3], mo(m[1]), +m[2]) : soon(mo(m[1]), +m[2]);
  if ((m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MO})(?: (\\d{4}))?$`).exec(s))) return m[3] ? valid(+m[3], mo(m[2]), +m[1]) : soon(mo(m[2]), +m[1]);
  if ((m = /^the (\d{1,2})(?:st|nd|rd|th)$/.exec(s))) {
    for (let i = 0, k = td.slice(0, 7); i < 13; i++, k = Dt.addMonths(k, 1)) { const x = valid(+k.slice(0, 4), +k.slice(5), +m[1]); if (x && x >= td) return x; }
  }
  return null;
}
// "3", "3:30", "3pm", "15:00" -> { m: minutes, ap: whether am/pm (or 24h) was said }
function readTime(s) {
  s = s.toLowerCase().trim();
  if (s == 'noon') return { m: 720, ap: true }; if (s == 'midnight') return { m: 0, ap: true };
  const x = /^(\d{1,2})(?::(\d{2}))?\s*(a|p|am|pm|a\.m\.|p\.m\.)?$/.exec(s); if (!x) return null;
  let h = +x[1]; const mi = +(x[2] || 0); if (h > 23 || mi > 59) return null;
  if (x[3]) { if (h > 12 || h == 0) return null; h = h % 12 + (x[3][0] == 'p' ? 12 : 0); return { m: h * 60 + mi, ap: true }; }
  if (h > 12 || h == 0) return { m: h * 60 + mi, ap: true };
  return { m: h * 60 + mi, ap: false };
}
// with no am/pm said: 7 to 11 is morning, the rest is afternoon
const guess = t => (t.ap ? t.m : t.m >= 720 ? t.m : t.m >= 420 ? t.m : t.m + 720);

export function parse(text, { today = Dt.today(), day = null, tags = [], keep = [], tag = null } = {}) {
  const out = { title: '', date: null, at: null, any: false, len: null, rep: null, due: null, pri: null, amt: null, tag: null, spans: [] };
  let work = text;                       // understood parts are blanked out here, so positions stay put
  const kept = keep.map(k => k.toLowerCase());
  const take = (re, type, fn) => {
    const m = new RegExp(re, 'i').exec(work); if (!m) return false;
    const lead = /^\s/.test(m[0]) ? m[0].length - m[0].trimStart().length : 0, s = m.index + lead, raw = m[0].trim();
    if (kept.includes(raw.toLowerCase()) || !raw) return false;
    if (fn(m) === false) return false;
    out.spans.push({ s, e: s + raw.length, type });
    work = work.slice(0, s) + '\u0001'.repeat(raw.length) + work.slice(s + raw.length);
    return true;
  };
  const B = '(?:^|\\s)', Z = '(?=$|[\\s,.;!?\\u0001])';

  // #tag: the longest name that matches what follows
  const names = [...tags].sort((a, b) => b.tag.length - a.tag.length);
  { const m = /(?:^|\s)#([^\s#]+)/.exec(work);
    if (m) {
      const at = m.index + m[0].indexOf('#'), after = work.slice(at + 1).toLowerCase();
      const hit = names.find(t => after.startsWith(t.tag.toLowerCase()) && /^($|[\s,.;!?])/.test(after.slice(t.tag.length)))
        || names.find(t => t.tag.toLowerCase().replace(/\s+/g, '').startsWith(m[1].toLowerCase()) && m[1].length > 1);
      if (hit) {
        const full = after.startsWith(hit.tag.toLowerCase()), len = 1 + (full ? hit.tag.length : m[1].length), raw = work.slice(at, at + len);
        if (!kept.includes(raw.toLowerCase())) { out.tag = hit; out.spans.push({ s: at, e: at + len, type: 'tag' }); work = work.slice(0, at) + '\u0001'.repeat(len) + work.slice(at + len); }
      }
    } }

  // until <date>, only with a repeat, so look for the repeat first
  const rep = r => { out.rep = r; };
  const wdl = s => [...new Set((s.match(new RegExp(WDS, 'gi')) || []).map(wd))].sort((a, b) => a - b);
  take(`${B}every (other |second |(\\d+) )?((?:${WDS})(?:(?:\\s*(?:,|/|&|and|\\+)\\s*|\\s+)(?:and )?(?:${WDS}))*)${Z}`, 'rep', m => rep({ f: 'week', n: m[2] ? +m[2] : m[1] ? 2 : 1, days: wdl(m[3]) }))
    || take(`${B}(?:every (other )?(?:weekday|workday)s?|weekdays)${Z}`, 'rep', m => rep({ f: 'week', n: m[1] ? 2 : 1, days: [0, 1, 2, 3, 4] }))
    || take(`${B}every (other )?weekend${Z}`, 'rep', m => rep({ f: 'week', n: m[1] ? 2 : 1, days: [5, 6] }))
    || take(`${B}every (?:month on the )?(\\d{1,2})(?:st|nd|rd|th)(?: of the month)?${Z}`, 'rep', m => (+m[1] <= 31 ? rep({ f: 'month', n: 1, dom: +m[1] }) : false))
    || take(`${B}every (other |second |(\\d+) )?(day|morning|evening|night|week|month|year)s?${Z}`, 'rep', m => {
      const u = m[3].toLowerCase(), n = m[2] ? +m[2] : m[1] ? 2 : 1;
      rep({ f: ['day', 'morning', 'evening', 'night'].includes(u) ? 'day' : u, n });
    })
    || take(`${B}(daily|weekly|biweekly|fortnightly|monthly|quarterly|yearly|annually)${Z}`, 'rep', m => rep({ daily: { f: 'day', n: 1 }, weekly: { f: 'week', n: 1 }, biweekly: { f: 'week', n: 2 }, fortnightly: { f: 'week', n: 2 }, monthly: { f: 'month', n: 1 }, quarterly: { f: 'month', n: 3 }, yearly: { f: 'year', n: 1 }, annually: { f: 'year', n: 1 } }[m[1].toLowerCase()]));
  if (out.rep) take(`${B}(?:until|through|thru|til|till) (${DATE})${Z}`, 'rep', m => { const d = readDate(m[1], today); if (!d) return false; out.rep.until = d; });

  // a deadline: due / by <date>
  take(`${B}(?:due(?: on| by)?|by|before) (${DATE})${Z}`, 'due', m => { const d = readDate(m[1], today); if (!d) return false; out.due = d; });

  // times
  const T = '\\d{1,2}(?::\\d{2})?\\s*(?:a\\.m\\.|p\\.m\\.|am|pm|a|p)?|noon|midnight';
  take(`${B}(from |at |@ ?)?(${T})\\s*(?:-|–|—|to|until|till)\\s*(${T})${Z}`, 'time', m => {
    let a = readTime(m[2]), z = readTime(m[3]); if (!a || !z) return false;
    if (!m[1] && !a.ap && !z.ap && !/:/.test(m[2] + m[3])) return false;          // "chapters 3-4" is not a time
    if (/midnight/i.test(m[3])) z = { m: 1440, ap: true };
    let s, e;
    if (z.ap) { e = z.m; s = a.ap ? a.m : [a.m, a.m + 720].filter(x => x < e).pop() ?? a.m; }
    else { s = guess(a); e = [z.m, z.m + 720].find(x => x > s) ?? z.m; }
    if (e <= s) return false;
    out.at = s; out.len = e - s;
  }) || take(`${B}(?:at |@ ?)(${T})${Z}`, 'time', m => { const t = readTime(m[1]); if (!t) return false; out.at = guess(t); })
    || take(`${B}(\\d{1,2}(?::\\d{2})?\\s*(?:a\\.m\\.|p\\.m\\.|am|pm)|\\d{1,2}(?::\\d{2})?[ap]|\\d{1,2}:\\d{2}|noon)${Z}`, 'time', m => { const t = readTime(m[1]); if (!t) return false; out.at = guess(t); });

  // no time at all, and saying so (with a time, the words are part of the name: "Anytime Fitness at 5pm")
  if (out.at == null) take(`${B}(?:at )?(?:any ?time|all[ -]day|no (?:set )?time|untimed)${Z}`, 'any', () => { out.any = true; });

  // how long
  if (out.len == null) take(`${B}(?:for )?(\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)(?:\\s*(?:and\\s*)?(\\d{1,2})\\s*(?:minutes?|mins?|m)?)?${Z}`, 'len', m => { const n = Math.round(+m[1] * 60 + (+m[2] || 0)); if (n < 5 || n > 1440) return false; out.len = n; })
    || take(`${B}(?:for )?(\\d{1,3})\\s*(?:minutes?|mins?|m)${Z}`, 'len', m => { if (+m[1] < 1) return false; out.len = +m[1]; })
    || take(`${B}(?:for )?(half an hour|an hour and a half|an hour)${Z}`, 'len', m => { out.len = { 'half an hour': 30, 'an hour': 60 }[m[1].toLowerCase()] || 90; });

  // which day
  take(`${B}(?:on |starting |from )?(${DATE})${Z}`, 'date', m => {
    const d = readDate(m[1], today); if (!d) return false;
    out.date = d; if (/tonight/i.test(m[1]) && out.at == null && !out.any) out.at = 19 * 60;
  });

  take(`${B}p([1-3])${Z}`, 'pri', m => { out.pri = +m[1]; });
  if ((out.tag || tag)?.sec == 'budget') take(`${B}\\$(\\d[\\d,]*(?:\\.\\d{1,2})?)${Z}`, 'amt', m => { out.amt = +m[1].replace(/,/g, ''); });

  // the first day of a repeating thing
  if (out.rep && !out.date) {
    let d = day || today; const r = out.rep;
    if (r.f == 'week' && r.days?.length) while (!r.days.includes(dow(d))) d = Dt.addDays(d, 1);
    if (r.f == 'month' && r.dom) d = readDate(`the ${r.dom}th`, d) || d;
    out.date = d;
  }
  if (out.rep?.f == 'week' && !out.rep.days?.length) out.rep.days = [dow(out.date)];
  if (!out.date) out.date = day || (out.at != null || (out.any && !out.due) ? (out.due && !out.rep ? out.due : today) : null);

  out.title = work.replace(/\u0001+/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim().replace(/[\s,;–-]+$/, '').replace(/\s(?:on|at|for|from|by|due)$/i, '').trim();
  out.spans.sort((a, b) => a.s - b.s);
  return out;
}
