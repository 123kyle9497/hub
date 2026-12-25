// Dates are plain 'YYYY-MM-DD' strings in local time. Weeks start on Monday.
const two = n => String(n).padStart(2, '0');
export const iso = d => `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const parse = s => new Date(s + 'T12:00');
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
export const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); return iso(new Date(y, mo - 1 + n, 1, 12)).slice(0, 7); };
// Formatters are slow to make and quick to use, so each kind is made once. They work in UTC on the date alone, so
// travelling to another time zone with the app open can't shift a day.
const made = new Map();
export function fmt(s, opt) {
  const k = JSON.stringify(opt) || '', d = new Date(s + 'T12:00Z'); let f = made.get(k); if (!f) made.set(k, f = new Intl.DateTimeFormat('en-US', { ...opt, timeZone: 'UTC' }));
  return isNaN(d) ? 'Invalid Date' : f.format(d);
}
export const monthName = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// (a year still being typed, 0002-01-20, isn't a date yet)
export const isDate = s => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(s || '');
