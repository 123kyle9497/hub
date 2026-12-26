import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

// Shared connection: ctx.sb is the Supabase client, ctx.user the signed-in user.
export const ctx = { sb: null, user: null };

export const configured = () => !!SUPABASE_URL && !SUPABASE_URL.includes('YOUR_');

let tries = 0;
export async function loadClient() {
  // Safari remembers that a file didn't load, so another try needs another address
  const m = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm' + (tries++ ? `?again=${tries}` : ''));
  ctx.sb = m.createClient(SUPABASE_URL, SUPABASE_KEY);
  return ctx.sb;
}

// What went wrong, in words. Each browser says "no signal" in its own way.
export const says = e => (/failed to fetch|load failed|networkerror|network connection/i.test(e?.message || '') ? 'there’s no signal right now' : e?.message || 'unknown error');

// Every row of a table, or those that `only` leaves (q => q.gte(…)). Supabase hands out at most 1000 at a time, so keep asking until there are no more.
export async function everything(table, cols, by, only = q => q) {
  const out = new Map();
  for (let at = 0; ; at += 1000) {
    const { data, error } = await only(ctx.sb.from(table).select(cols)).order(by).range(at, at + 999);
    if (error && !(at && error.code == 'PGRST103')) return { error };   // that code: nothing past the last row
    const had = out.size; for (const r of data || []) out.set(r[by], r);
    if (!data || data.length < 1000 || out.size == had) return { data: [...out.values()] };
  }
}

// Small on-device cache so the app opens instantly and works offline.
export const cache = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('hub-' + k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { return cache.text(k, JSON.stringify(v)); },
  text(k, t) { try { localStorage.setItem('hub-' + k, t); return true; } catch (e) { return false; } },   // false: there's no room for it
};
