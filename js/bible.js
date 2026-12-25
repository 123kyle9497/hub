// The Bible's text inside the app: the World English Bible, which is in the public domain (see data/web/README.txt).
// One file a book, fetched when it's first opened and kept for offline by sw.js. A chapter is plain text: a blank line
// ends a paragraph, a line break ends a line of poetry, {5} starts verse 5 and "# " starts a psalm's heading.
// The ESV can't be shown here (it isn't free to copy), so every passage also links to it on esv.org.
import { cache } from './db.js';
import { esc } from './util.js';

export const BOOKS = [['Genesis', 50], ['Exodus', 40], ['Leviticus', 27], ['Numbers', 36], ['Deuteronomy', 34], ['Joshua', 24], ['Judges', 21], ['Ruth', 4], ['1 Samuel', 31], ['2 Samuel', 24], ['1 Kings', 22], ['2 Kings', 25], ['1 Chronicles', 29], ['2 Chronicles', 36], ['Ezra', 10], ['Nehemiah', 13], ['Esther', 10], ['Job', 42], ['Psalms', 150], ['Proverbs', 31], ['Ecclesiastes', 12], ['Song of Solomon', 8], ['Isaiah', 66], ['Jeremiah', 52], ['Lamentations', 5], ['Ezekiel', 48], ['Daniel', 12], ['Hosea', 14], ['Joel', 3], ['Amos', 9], ['Obadiah', 1], ['Jonah', 4], ['Micah', 7], ['Nahum', 3], ['Habakkuk', 3], ['Zephaniah', 3], ['Haggai', 2], ['Zechariah', 14], ['Malachi', 4],
  ['Matthew', 28], ['Mark', 16], ['Luke', 24], ['John', 21], ['Acts', 28], ['Romans', 16], ['1 Corinthians', 16], ['2 Corinthians', 13], ['Galatians', 6], ['Ephesians', 6], ['Philippians', 4], ['Colossians', 4], ['1 Thessalonians', 5], ['2 Thessalonians', 3], ['1 Timothy', 6], ['2 Timothy', 4], ['Titus', 3], ['Philemon', 1], ['Hebrews', 13], ['James', 5], ['1 Peter', 5], ['2 Peter', 3], ['1 John', 5], ['2 John', 1], ['3 John', 1], ['Jude', 1], ['Revelation', 22]];
// the short names used in the Confession's proof texts, in the same order
const OSIS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
export const chapters = b => BOOKS.find(x => x[0] == b)?.[1] || 1;
export const slug = b => b.toLowerCase().replace(/ /g, '-');
export const fromSlug = s => BOOKS.find(x => slug(x[0]) == s.toLowerCase())?.[0];
// 'Genesis', 3 -> 'Genesis 3'; 'Psalms', 23 -> 'Psalm 23'; 'Jude', 1 -> 'Jude'
export const refOf = (b, c) => (chapters(b) == 1 ? b : `${b == 'Psalms' ? 'Psalm' : b} ${c}`);
// 'Psalm 23' -> ['Psalms', 23]
export function parseRef(ref) {
  const m = /^(.+?)(?: (\d+))?$/.exec(ref || ''), b = m && (m[1] == 'Psalm' ? 'Psalms' : m[1]);
  return b && BOOKS.some(x => x[0] == b) ? [b, +(m[2] || 1)] : null;
}
export const esv = ref => `https://www.esv.org/${encodeURIComponent(ref).replace(/%20/g, '+')}/`;

const mem = new Map();
const text = b => {
  if (!mem.has(b)) mem.set(b, fetch(`data/web/${slug(b)}.json`).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(x => x.c).catch(e => { mem.delete(b); throw e; }));
  return mem.get(b);
};
// fetch a book ahead of time, so it opens at once and without signal
export const ready = b => { text(b).catch(() => {}); };

const block = t => {
  if (t.startsWith('# ')) return `<p class="sch">${esc(t.slice(2))}</p>`;
  const h = esc(t).replace(/\{(\d+)\}/g, '<sup>$1</sup>');
  return t.includes('\n') ? `<p class="vrs">${h.split('\n').map(l => `<span>${l}</span>`).join('')}</p>` : `<p>${h}</p>`;
};
export const chapterHtml = async (b, c) => (await text(b))[c - 1].split('\n\n').map(block).join('');

// Chapters from-to of a book. Shows a line of its own while it loads, and when it can't.
export async function show(el, b, from, to = from) {
  el.innerHTML = '<p class="mut loading">Opening…</p>'; const key = el.dataset.at = `${b} ${from}-${to}`;
  try {
    const l = []; for (let c = from; c <= Math.min(to, chapters(b), from + 9); c++) l.push(`${to > from ? `<h3>${esc(refOf(b, c))}</h3>` : ''}${await chapterHtml(b, c)}`);
    if (el.dataset.at == key) el.innerHTML = `<div class="scr">${l.join('')}</div>`;
  } catch (e) { if (el.dataset.at == key) el.innerHTML = `<p class="mut">This one isn’t on your device yet, and there’s no connection. <a href="${esv(refOf(b, from))}" target="_blank" rel="noopener">Try it in the ESV</a></p>`; }
}

// A proof text such as 'Rom.1.19-Rom.1.20' or 'Ps.23': its name, and its words
export function proof(r) {
  const [a, z] = r.split('-').map(x => x.split('.')), b = BOOKS[OSIS.indexOf(a[0])]?.[0] || a[0], c = +a[1], v = +a[2] || 0, c2 = z ? +z[1] : c, v2 = z ? +z[2] || 0 : v;
  return { b, c, v, c2, v2, name: `${b == 'Psalms' ? 'Psalm' : b} ${c}${v ? `:${v}` : ''}${z ? (c2 == c ? (v2 != v ? `–${v2}` : '') : `–${c2}${v2 ? `:${v2}` : ''}`) : ''}` };
}
export async function proofHtml(r) {
  const p = proof(r), t = await text(p.b), out = [];
  for (let c = p.c; c <= p.c2; c++) {
    const lo = c == p.c && p.v ? p.v : 1, hi = c == p.c2 && p.v2 ? p.v2 : 999;
    const flat = t[c - 1].split('\n\n').filter(x => !x.startsWith('# ')).join('\n').split(/(?=\{\d+\})/).filter(x => { const n = +/^\{(\d+)\}/.exec(x)?.[1]; return n >= lo && n <= hi; });
    out.push(block(flat.join('').trim()));
  }
  return `<div class="scr">${out.join('')}</div>`;
}

// How big the words are, on this device
const SIZES = [17, 19, 21, 24];
export const size = () => SIZES[cache.get('rdsize', 1)] || 19;
export const applySize = () => document.documentElement.style.setProperty('--rd', size() + 'px');
export const sizeBtns = () => `<span class="rdsz" role="group" aria-label="Text size"><button type="button" class="icb" data-rds="-1" aria-label="Smaller words">A</button><button type="button" class="icb" data-rds="1" aria-label="Bigger words">A</button></span>`;
document.addEventListener('click', e => { const b = e.target.closest('[data-rds]'); if (!b) return; cache.set('rdsize', Math.max(0, Math.min(SIZES.length - 1, cache.get('rdsize', 1) + +b.dataset.rds))); applySize(); });
applySize();
