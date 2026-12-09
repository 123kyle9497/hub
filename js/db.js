import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

// Shared connection: ctx.sb is the Supabase client, ctx.user the signed-in user.
export const ctx = { sb: null, user: null };

export const configured = () => !!SUPABASE_URL && !SUPABASE_URL.includes('YOUR_');

export async function loadClient() {
  const m = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  ctx.sb = m.createClient(SUPABASE_URL, SUPABASE_KEY);
  return ctx.sb;
}

// Small on-device cache so the app opens instantly and works offline.
export const cache = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('hub-' + k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('hub-' + k, JSON.stringify(v)); } catch (e) {} },
};
