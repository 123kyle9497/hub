// Dates are plain 'YYYY-MM-DD' strings in local time. Weeks start on Monday.
export const iso = d => d.toLocaleDateString('en-CA');
export const parse = s => new Date(s + 'T12:00');
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
export const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); return iso(new Date(y, mo - 1 + n, 1, 12)).slice(0, 7); };
export const fmt = (s, opt) => parse(s).toLocaleDateString('en-US', opt);
export const monthName = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// (a year still being typed, 0002-01-20, isn't a date yet)
export const isDate = s => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(s || '');
