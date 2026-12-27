# Hub

A personal/family app: a planner in the middle, with budget, workouts, worship, journal and study around it. Plain files and one small server part on Cloudflare, data in Supabase. See CLAUDE.md for the full handoff.

- `index.html` – the app (no build step)
- `config.js` – Supabase URL and publishable key
- `sw.js` – offline support
- `worker/` – the server part: has Claude count a meal (`wrangler.jsonc` and `package.json` belong to it)
- `supabase/*.sql` – database table and security rules
- `data/web/` – the World English Bible (public domain), one file a book

Personal data lives only in Supabase, never in this repo.
