# Hub

A personal/family app (budget + workouts). Static site on Cloudflare Pages, data in Supabase.

- `index.html` – the app (no build step)
- `config.js` – Supabase URL and publishable key
- `sw.js` – offline support
- `supabase/schema.sql` – database table and security rules

Personal data lives only in Supabase, never in this repo.
