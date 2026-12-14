# Hub

A personal/family app (budget, workouts, worship, study). Static site on Cloudflare, data in Supabase. See CLAUDE.md for the full handoff.

- `index.html` – the app (no build step)
- `config.js` – Supabase URL and publishable key
- `sw.js` – offline support
- `supabase/*.sql` – database table and security rules

Personal data lives only in Supabase, never in this repo.

