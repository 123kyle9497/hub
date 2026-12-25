# Hub

A personal/family app: a planner in the middle, with budget, workouts, worship, journal and study around it. Static site on Cloudflare, data in Supabase. See CLAUDE.md for the full handoff.

- `index.html` – the app (no build step)
- `config.js` – Supabase URL and publishable key
- `sw.js` – offline support
- `supabase/*.sql` – database table and security rules
- `data/web/` – the World English Bible (public domain), one file a book

Personal data lives only in Supabase, never in this repo.
