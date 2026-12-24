# Hub: notes for a new session

Read this first. It is the handoff from earlier sessions: what the app is, how it is built and shipped,
the rules that must not be broken, and the design system to stay consistent with.

## What it is
A free personal/family web app with Budget, Workout, Worship, Journal and Study sections and a Home dashboard.
It is used as an iPhone home-screen app (PWA) and on a MacBook Air.

- Code: GitHub `123kyle9497/hub` (private), branch `main`.
- Hosting: Cloudflare Workers static assets at https://hub.ikylec.workers.dev. It deploys on every push to `main`.
  Every file in the repo is served publicly, this one included.
- Data: Supabase (auth + Postgres with row-level security). `config.js` holds the URL and the publishable key.

## Rules that must not be broken
- Never put the Supabase secret / service_role key anywhere, and never ask the user for it. The publishable key in
  `config.js` is fine; RLS protects the data.
- No personal data in the repo: no budget numbers, workout history, test fixtures made from real data, or the
  user's email. Personal data lives only in Supabase.
- Database changes: the user runs SQL in the Supabase SQL Editor themselves. Add a numbered file in `supabase/`
  (next is `010_…`) for schema. Paste small SQL in chat. Large private SQL (anything with personal data) goes in the
  user's private claude.ai artifact https://claude.ai/artifact/KYLwWBmC4ecJc78TWveBm9, never in the repo.
- Never change or drop stored data shapes. Only add optional fields. Old data must still render
  (example: old dark-theme course colors are mapped to new inks at render time by `ink()` in `js/util.js`).
- Preserve features and workflows unless the user asks otherwise.

## Shipping a change
1. Edit files. There is no build step: plain ES modules.
2. If any file is added, or a cached file changes, bump the cache name in `sw.js` (`const C = 'hub-vNN'`, now
   **hub-v31**) and add new files to `SHELL` (fonts, js, data are all listed there).
3. Commit to `main` and `git push -q origin main` (retry on network errors).
4. Verify the deploy: poll `https://hub.ikylec.workers.dev/sw.js` until it contains the new cache name.
   It usually takes about a minute. In this environment plain `sleep` is blocked, so wait with
   `timeout 10 tail -f /dev/null` inside a loop.
5. Commit messages end with the session's Co-Authored-By / Claude-Session lines, as the system reminder gives them.

## Code map
- `index.html`: shell (`#app`, `<nav>`, login form). `manifest.webmanifest`, icons.
- `js/main.js`: hash router `render()`. The page is one of home|budget|workout|worship|journal|study.
  - It sets `body[data-sec]` and `body[data-sub]`, which drive the section accent color.
  - Each page is a `<header class="crumb">` followed by the page div.
  - Also in this file: the sidebar/tab bar (`SECTIONS`, `drawNav`, foldable sections saved under the cache key
    `navshut`), backups, sign out, and the check-off "pop" flourish.
- `js/state.js`: one synced JSON blob `state.S`.
  - Stored in Supabase table `hub_state` and in localStorage under `hub2`.
  - Merged three ways between devices: arrays of objects with an `id` merge by id.
  - `S.b` = budget, `S.e` = earmarks, `S.w` = worship, `S.st` = study.
  - `hub_state_history` keeps server-side backups.
- `js/db.js`: Supabase client, `cache` (localStorage `hub-*` keys).
- `js/util.js`: `$ $$ esc money sheet toast toTop safeUrl catColor ink`.
  - `sheet()` is the slide-up form used for every add/edit.
- Budget: `budget.js` (month ledger), `earmarks.js`, `trends.js`.
- Workout: `workout.js` (tabs + Me/Hers/Both bar) plus these modules:
  - `today.js` (logging, timer), `plan.js` (month/day; the week view was removed at the user's request, old
    `plan/week/…` links open the month), `history.js`, `library.js`, `exercises.js`
  - Plan month: hover a workout for a preview, drag to move (⌥/Alt to copy), click to select then ⌘C/⌘X/⌘V,
    Undo bar. Clicking a day opens a small card (its workouts with Delete, + Add workout) instead of a page;
    Delete/Backspace deletes selected workouts (with Undo). On a phone: press and hold a day to pick its workouts up. Copies are fresh plans (logs stay behind).
  - `history.js` has one search box over workouts, exercises, notes and dates. `picker.js` offers recently done
    exercises with arrow-key navigation. `progress.js` `lastBox()` is the one-line "Last" strip.
  - `charts.js` is History › Charts (`#workout/history/charts`): one small chart per exercise, done (filled) then planned
    (hollow). It picks weight, reps, miles, miles at pace, minutes of segments whose pace is `hard`, or time per exercise; mixed pull ups split into two charts.
    `PINNED` lists the charts shown by default, in order; the search box filters them live and also finds any other exercise.
  - `workouts.js` (table `workouts`, `person` = me|her), `progress.js`, `events.js`/`eventsview.js`
  - `body.js` (weight/steps in `daily_log`), `timer.js`, `picker.js`
- Worship: `worship.js` (Bible plan, Westminster Shorter Catechism and Confession from `data/*.json`).
- Journal: `journal.js` (`S.j`). Journals with a template each: cadence (daily, certain weekdays, weekly, monthly),
  readings (Bible or book chapters, with thoughts), prayers of a stated kind, and the journal text (a topic plus
  sections). Routes: `#journal`, `#journal/new`, `#journal/j/<id>[/edit]`, `#journal/e/<id>/<date>[/edit]`,
  `#journal/history[/<yyyy-mm>[/<date>]]` (month calendar of entries). A reading's next chapter is derived from the
  latest finished entry written after the reading's `set` time. Unsaved typing is kept per device in cache `jdraft`.
  Data shape is documented at the top of `journal.js`. Section ink is plum (`--h-journal`).
- Study: `study.js`.
  - Routes: `#study` = This week overview. `#study/w/<date>` = another week.
  - `#study/weber` = course-load calendar. `#study/l/<loadId>/(plan/<yyyy-mm>|day/<date>|courses|c/<courseId>)`.
  - `#study/personal`, `#study/personal/<topicId>`.
- `js/home.js`: the editorial front page (masthead, training lead, worship column, figures row, week planner,
  ledger, coursework, index).
- `css/app.css`: one stylesheet, in layers (later wins). See below.
- `fonts/`: self-hosted OFL fonts (Fraunces, DM Sans, IBM Plex Mono) with their licenses.

### Study data (`S.st`); all later fields are optional
```
loads:  [{ id, name, start, end, off: [date],            // off = no-class days
           courses: [{ id, name, desc, prof, meets, color, links: [{ id, title, url }],
                       days: [0-6, Mon=0], time: 'HH:MM', until: 'HH:MM', weights: { kind: percent } }],
           tasks:   [{ id, course, date, title, kind, notes, done, doneAt, score, max, rep }] }]  // rep = repeat-series id
topics: [{ id, name,
           books: [{ id, title, author, status: reading|next|done, page, pages, notes,
                     started, finished, rating: 1-5, sessions: [{ id, date, from, to }] }],
           tasks: [{ id, title, kind, notes, done, doneAt }],
           log:   [{ id, date, text, kind: note|quote|question|word, book, page, answer, rv }] }]  // rv = last reviewed
kind: task | reading | assignment | quiz | exam   (missing = task; quiz/exam are highlighted)
```
Pure Study helpers (grades, syllabus parsing, class days, streaks, reading pace) live in `js/studyutil.js`.
Journal #tags are parsed from the entry text, not stored.
The default load has the fixed id `spring-2027`.

## Design system: "Warm Editorial Journal"
Paper and ink, editorial and calm, not a SaaS dashboard. Keep new UI inside this system.

- **Tokens** (`:root` at the top of `app.css`):
  - Paper: `--paper #F3EDE1` (with an SVG grain `--grain`), `--paper2`, `--sheet #FBF8F2` (cards), `--sheet2`.
  - Rules: `--rule/--rule2/--rule3`.
  - Ink: `--ink #2A251F`, `--ink2`, `--mut`, `--faint2`, `--faint`. Use faint shades only for decoration.
  - Colors: `--forest --ledger --terra --sage/--sagedk --ochre/--ochredk --slate --plum --rose`.
  - Status: `--good` (every completion is this green) and `--bad`.
  - Workout categories: `--lift --run --bike --circuit --rehab --event`.
  - Radii `--r-sm 3px`, `--r 4px`, `--r-lg 10px`. Shadows `--sh1 --sh2`. Easing `--ease`, transition `--t`.
  - Old names (`--card --card2 --line* --s1..s4 --bg`) are aliases. Don't remove them.
- **Section inks**: `--acc` comes from `body[data-sec]`.
  - home forest, budget ledger green, workout terracotta, worship ochre-brown, journal plum, study slate, Study › Personal sage.
  - An element can set `style="--acc:var(--h-xxx)"`; `--accbg`/`--accline` tints follow automatically.
- **Type**:
  - Fraunces (`--serif`) for page titles (h1 ~34–48px, italic `<em>` accents in the section ink), section heads
    (h2 22px), big figures and reading text.
  - DM Sans (`--text`) for body (15.5/1.55) and controls.
  - IBM Plex Mono (`--mono`) for small uppercase tracked labels (`.eyebrow`, `.kick`, `.fl` form labels), dates and
    ledger amounts.
- **Components**:
  - Paper cards (`.card`): sheet background, fine rule, soft warm shadow, nearly square.
  - Ruled rows; dotted leaders to amounts; double rule under totals.
  - Underline tabs (`.subnav`, `.vt`).
  - Mono stamps (`.tag .badge .kd .stamp`).
  - Square tick boxes (`.cli .box`, `.chk`) that fill green when done and pop (`.pop`, added in `main.js`).
  - Hairline progress bars (`.blbar .stprog .wkbar`).
  - Planner calendars (`.cal`) with shared hairlines, hatched out-of-range days, and today circled.
  - Empty states in italic serif; loading text uses `.loading` (gentle pulse).
  - The toast is ink with a check. Motion is subtle and all of it is off under `prefers-reduced-motion`.
- **Navigation**:
  - Desktop (≥860px): sidebar 236px on `--paper2` with an italic "Hub" wordmark and date, numbered serif sections,
    sans sub-links, and folding chevrons.
  - Phone (<860px): cream tab bar fixed at the bottom with an accent bar on the active tab.
  - Phone layout is an app shell: `html, body` don't scroll, `#app` is the scroller. This keeps the tab bar pinned on
    iPhone. Use `toTop()` to scroll to the top.
- **Section personalities**:
  - Home: newspaper front page.
  - Budget: ledger paper with a red margin line and mono figures; earmarks as envelopes.
  - Workout: training log on graph paper (only the logging cards).
  - Worship: reading journal with italic ruled heads and a drop cap.
  - Study: academic planner (agenda, exam cards, index-card courses); Personal is a reading journal and bookshelf.
- **CSS layers in `app.css`, in order**:
  1. Tokens and `@font-face`.
  2. Structural base rules.
  3. "Editorial journal layer".
  4. Home.
  5. Section styles.
  6. Study.
  7. "Refinement pass" (states, motion, empty states).
  8. Phone app-shell block, which must stay last.
- Desktop content width: page max 900px, or 1220px when the page has `.cols`, `.cal`, `.front` and the like
  (see the `#app:has(...)` rule).

## Testing approach
Nothing is committed for tests, because fixtures must not hold real data. Earlier sessions used Playwright
(pre-installed; `require('playwright')`):
- Serve the folder with `python3 -m http.server 8765`.
- Fake Supabase by routing `https://cdn.jsdelivr.net/**` to a small fake client script that holds made-up data.
- Fix the clock with `page.clock.install(...)`.
- Screenshot every route at 390×844 and 1440×900. On the phone, size the viewport to `#app.scrollHeight`, because
  only `#app` scrolls.

Check:
- Study flows (loads, courses, tasks, quick add, journal, books).
- Me/Hers filtering.
- Sync merge.
- The phone tab bar staying pinned.
- Reading check-offs.
- Budget recording.

Syntax-check a module with `node --check` on a `.mjs` copy.

## Where things stand
Done and live:
- Budget (reconcile, earmark links, trends).
- Workouts (records, last-time defaults, body weight/steps, events, timer, Me/Hers).
- Worship (Bible plan, catechism, confession).
- Journal (journals with templates, entries, month history).
- Study (This week overview, task kinds, course professor/meets, learning journal, book progress).
- The editorial redesign and a full refinement pass.

Known limits and ideas the user may raise:
- On iPhone, tapping the status bar may not scroll to the top (a side effect of the app shell).
- Study also has: grades with category weights, class days on the calendar, repeating tasks, syllabus paste,
  drag-to-reschedule (calendar and This week), journal kinds/tags/search/review, reading sessions and a finished shelf.
- Ideas not yet built: a Study week planner per course load.
