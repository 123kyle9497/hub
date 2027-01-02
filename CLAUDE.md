# Hub: notes for a new session

Read this first. It is the handoff from earlier sessions: what the app is, how it is built and shipped,
the rules that must not be broken, and the design system to stay consistent with.

## What it is
A free personal/family web app with a Planner in the middle and Budget, Workout, Worship, Journal and Study around it.
It is used as an iPhone home-screen app (PWA, iPhone 13, 390×844) and in Safari on a MacBook Air (about 1440×820).

**The model, in one line:** each section keeps its own things (a bill, a workout, a chapter, an entry, an assignment)
and its own features; every one of them gets its *time* in the Planner, which knows what still needs a time. A to-do can hold several of
them (Family worship: the reading, the catechism, the confession) and is then the one thing to plan; what only needs a day, not an hour,
waits in the "Any time" row on top of it.

- Code: GitHub `123kyle9497/hub` (private), branch `main`.
- Hosting: Cloudflare Workers at https://hub.ikylec.workers.dev. It deploys on every push to `main`. The app is plain files; the one
  piece of server is `worker/index.js`, which answers `/api/*` (it has Claude count a meal). `wrangler.jsonc` says how the two fit together.
  Every file in the repo is served publicly, this one included, except what `.assetsignore` lists.
- Data: Supabase (auth + Postgres with row-level security). `config.js` holds the URL and the publishable key.

## Rules that must not be broken
- Never put the Supabase secret / service_role key anywhere, and never ask the user for it. The publishable key in
  `config.js` is fine; RLS protects the data.
- The key for Claude is a secret of the Worker (Cloudflare > Workers & Pages > hub > Settings > Variables and Secrets, `ANTHROPIC_API_KEY`).
  The user enters it there. Never ask for it in chat, and never put it in the repo or in anything the browser gets. Only someone signed in can
  spend it, and new sign-ups are off in Supabase: that has to stay so.
- No personal data in the repo: no budget numbers, workout history, test fixtures made from real data, or the
  user's email. Personal data lives only in Supabase.
- Database changes: the user runs SQL in the Supabase SQL Editor themselves. Add a numbered file in `supabase/`
  (next is `011_…`) for schema. Paste small SQL in chat. Large private SQL (anything with personal data) goes in the
  user's private claude.ai artifact https://claude.ai/artifact/KYLwWBmC4ecJc78TWveBm9, never in the repo.
- Never change or drop stored data shapes. Only add optional fields. Old data must still render
  (example: old course colors are mapped to today's at render time by `ink()` in `js/util.js`).
- Preserve features and workflows unless the user asks otherwise. The user has said the core of Budget and Workout
  must stay as it is, and that the current workout plan's data must never be lost.

## Shipping a change
1. Edit files. There is no build step: plain ES modules. (Only the server part has one, and Cloudflare does it: it installs what `package.json`
   asks for and bundles `worker/`. Check a change to that with `npx wrangler deploy --dry-run`.)
2. If any file is added, or a cached file changes, bump the cache name in `sw.js` (`const C = 'hub-vNN'`, now
   **hub-v36**) and add new files to `SHELL` (fonts, js, data are all listed there). `WEB = 'hub-web-1'` is a second
   cache for the Bible text (`data/web/`), kept across versions; bump it only if those files change.
   Never skip the bump: on a slow signal a device opens from its own copy, and only a new name brings it the new version.
3. Commit to `main` and `git push -q origin main` (retry on network errors).
4. Verify the deploy: poll `https://hub.ikylec.workers.dev/sw.js` until it contains the new cache name.
   It usually takes about a minute. In this environment plain `sleep` is blocked, so wait with
   `timeout 10 tail -f /dev/null` inside a loop. For about half a minute after that Cloudflare still hands out some files of the old
   version: compare every file with the repo, and once more a minute later, before saying it's live. A device that opens the app in
   between can get files of both, which don't start together. Since hub-v33 it says "One moment" and tries again by itself (the script in
   `index.html`; `main.js` sets `hubOn` once everything is in), and a copy made then is put right later (`check` in `sw.js`).
5. Commit messages end with the session's Co-Authored-By / Claude-Session lines, as the system reminder gives them.

Going back: `worker/index.js` keeps its counts in a Durable Object, `Counter`. Once that's live, a version without it doesn't deploy (Cloudflare won't
drop one by itself). To undo a change, leave `worker/`, `wrangler.jsonc` and `package.json` as they are and take back the rest.

Cloudflare builds every branch that's pushed. `main` goes live. Any other becomes a test copy (a Preview) beside it, on the same Supabase but
without a key for Claude, and its bot links the copy on the pull request. A red cross on a branch now means something: it doesn't build.
(`previews` in `wrangler.jsonc` makes this work. Branches from before it always fail.) Nobody has opened such a copy yet: a cloud session can't
reach those addresses, and the bot says "Preview URL unavailable", so they may first need `"preview_urls": true` in `wrangler.jsonc` on `main`.

## Code map
### Shell
- `index.html`: `<main id="app">`, `<nav id="nav">`, login form. `manifest.webmanifest`, icons.
- `js/main.js`: hash router `render()`. The page is one of planner|budget|workout|worship|journal|study; an empty
  hash opens the planner and the old `#home` its Overview. It sets `body[data-sec]` / `body[data-sub]`, which drive the section color.
  - `SECTIONS` lists every section and its pages. Mac: dark sidebar with folding sections, "+ Add" and what's left to
    plan in each. Phone: tab bar at the bottom, the section's pages in its colored bar at the top.
  - `body.focus` hides all of that for writing and reading (`#worship/go`, a Bible or Confession chapter, a journal entry).
  - `quietRender()` redraws when another device changed something, but never while someone is typing or reading.
  - A page opens at its top. Back (the button, a swipe, or a link with class `back`) returns to where you were on it; another date
    on the same page stays put. `pageOf()` says what counts as the same page.
- `js/state.js`: one synced JSON blob `state.S`, in Supabase table `hub_state` and localStorage `hub2`. Merged three
  ways between devices: arrays of objects with an `id` merge by id, plain objects by key, lists of words or numbers by what was
  added and taken out, other arrays last one wins.
  `S.p` planner, `S.b` budget, `S.e` earmarks, `S.w` worship, `S.st` study, `S.j` journal, `S.wp` workout plans, `S.f` food goals, `S.mp` preset meals.
  `hub_state_history` keeps server-side backups.
  - **No device overwrites another.** A save says which copy it was made from (`updated_at`, kept as `hub2-at`) and only goes through if the
    server still has that one; otherwise it takes in the newer one first (`take`, `merge`) and tries again. `S._v` (which save of each
    window a copy builds on) shows when a save whose answer got lost did arrive. Versions before hub-v32 save without asking, so
    this only holds once every device has the new one.
  - Several windows on one device share `hub2`: `look()` takes in what another one kept (`_k` says who wrote what, never sent to the server).
  - Workouts do the same row by row. `workouts.js` has one way to change one: `saveSoon` keeps it on the device, `send` puts it on the server
    only over the copy it was changed from (`from`), else `merge`s the two first. Moves, pastes, tags and deletions (`gone`) go that way
    too, so all of it works without a signal. On the device, `hub-wo` is what the server last had and `hub-wo-out` what it doesn't have
    yet, each window's by itself; what a closed window left there is taken over by one that's open (`tidy`, told by a Web Lock).
  - **A form can be open while something else changes.** In the blob, a copy that comes in goes into the objects that are here already, each
    into the one with its id (`into` in `state.js`), so what a form or an Undo holds on to stays the real thing. Keep it that way: before
    hub-v33 such a form saved into thin air. Give `save(x, was)` the thing as it was when the form opened (workouts, events,
    exercises), and take a workout from the list again right before changing it (`latest()` in `program.js`). Small changes send only
    what changed (a tick on an event, a weight in `body.js`, whose steps the iPhone may have updated since), and so does a to-do's form.
- **On a weak signal, or none** (a gym, a basement) the app must open at once, never ask for the password and lose nothing:
  - `sw.js`: network first, but if the page takes over half a second or a file over two, all of it comes from the device's copy
    (two versions never mix). `main.js` shows a newer version as soon as it's here, unless you've already touched something.
  - `boot()`: a sign-in that couldn't be renewed for lack of signal isn't a missing one. It goes on with the saved copy and tries
    again: every 20 s, when the app comes back, when the phone is online again.
  - What's changed is kept on the device first and sent afterwards (`saveSoon`, `flush`, `state.save`), until it has arrived.
    An answer can be older than what changed here since it was asked for: `workouts.js` numbers every change (`touch`, `count`), the
    other lists ask again (`edits`), `state.pull` too (`sentN`). Keep to this in anything new that loads or saves.
- `js/db.js` (Supabase client, `cache` = localStorage `hub-*` keys, `everything(table)` = all rows: Supabase hands out at most
  1000 at a time), `js/dates.js` (`fmt` keeps its formatters: `toLocaleDateString` is slow enough to notice), `js/icons.js` (`ic(name)`).
- Some buttons are listened for on the whole page, by their `data-` name: `data-nx`, `data-quick`, `data-backups`, `data-plan`, `data-give`, `data-aim`,
  `data-fw`, `data-stop`, `data-rds`, `data-tg|read|chk`. Don't use those names for anything else (`data-out` once made "Take it out" ask to sign out).
- `js/util.js`: `$ $$ esc money sheet toast toTop safeUrl catColor ink`, plus two rules for redrawing (see below).

### Planner
Routes: `#planner[/day/<date>[/<block>]]`, `/week/<date>`, `/month/<yyyy-mm>`, `/list[/<section>]` (To-dos), `/overview`.
- `plandata.js` (`D`): the data and everything done to it (blocks, repeats, tasks, undo, free gaps, clock and length text).
  The shape of `S.p` is documented at the top. `D.emit()` refreshes every chip and strip in the app.
- `sources.js` (`So`): **the one place that knows every section.** It reads their things as "items" with a key
  (`wo:<id>`, `st:<load>:<task>`, `bl:<month>:<line>`… all listed at the top) and checks them off where they live.
  A new kind of plannable thing is added here and nowhere else. An item's kind is `once` (has an end), `daily`
  (comes round again) or `going` (ongoing: a book, a course). `wd` is a standing workout time: whatever is planned that day.
  `wd2` is the second one, for days with a morning and an evening workout (`halves()` says which goes where: by its name, else
  the first one first). A day with only one of the two holds everything. A block with `fit` is as long as that day's workout
  takes (`workoutMins`: the time or miles written down, else your usual for that kind); changing its length by hand fixes it.
- `planner.js`: the page. Mac: "To plan" list, the grid, and a panel with every detail of the selected block.
  Phone: week strip, day grid, a "To plan" tray and the details as sheets. `plandrag.js`: moving, stretching, sweeping out
  a new block, dragging in from the list (a finger has to rest 260 ms first). `V` holds what is showing.
- `plansheet.js`: what the sections use: `planChip(key)`, `planStrip(section)`, `planSheet` (give something a time),
  `autoPlace` ("Fit into today"), `paint` (a block's color), shared repeat and length fields.
- `usual.js`: "Your usual week" (planner menu, and an invitation on an empty planner): one sheet with everything that repeats
  weekly, its days and times and a picture of the week. Saving makes or changes repeating blocks from today on.
  "When do you train?" (`slotSheet` in `programview.js`, "Put it on the planner") does the same for workouts, a time per weekday.
- `quick.js` + `quickparse.js`: Add anything (N on a Mac, + on a phone): "Call Sam fri 3pm 30m #family".
- `todos.js`: the unstructured list and every section's to-dos on one page. `home.js`: Overview.
- `under.js`: a to-do's own form (`taskSheet`), "Put under something" (`underSheet`), one thing dropped onto another (`nest`), a new to-do
  around things (`groupSheet`) and the invitation to make worship one thing (`familyInvite`).

**Things under a to-do** (`refs` on the to-do, in order: keys, and `s:<id>` for its own steps). The to-do is what gets the time or the day;
what's under it is looked after (`So.cover`), left out of the lists, and done along with it (`it.parts`, `So.togglePart`; ticking the to-do ticks
all of it, ticking the last part ticks the to-do). One level only, and a thing is under one to-do at a time (`D.canHold`, `D.putUnder`, `D.takeOut`).
What comes round every day goes with the to-do: on its days, on a day that's skipped, and on the days between if it comes most days. What
has a day of its own doesn't, and a deadline that falls before the to-do's day still stands on its own. Times the things already had can
become the to-do's (`D.inherit`, `D.takeTimes`).

In a to-do's own form its steps are a checklist: a box each (for one that repeats, ticked for the day it's on next, kept in `ck`), the name
editable in place, an Add button, and a pasted list becomes one step per line (bullets and numbers taken off).

**Without a time**: `So.strip(day)` is the "Any time" row (three lines on a phone, then "n more"), also on top of the week, in the month
and in the agenda. A to-do of your own with a day but no length is there by itself; `So.needs` decides: what was said (`plan`), else a length,
a deadline without a day, or something under it that needs a time. Anything else gets there with `So.anyTime`, kept in
`S.p.days[date][key]`: `any`, `skip` (not that day) or `done` (a book or course, for the day); `'*'` in place of the date is every time it
comes round. Dragging works both ways: a block pulled up to the row loses its time, something pulled down from it gets one.

**A to-do that repeats** is a thing of its own on each of its days (`fromMine(t, d)`), not one record that moves on when it's ticked: `hist`
says how each day went and `ck` which steps were done. `date` is still the next of its days, so versions before hub-v33 read it as before.
One that comes often isn't overdue when missed, it makes way for the next (`often`); a rarer one waits (`late`).

A block holds things by reference (`refs: [key]`), so checking off a block checks off the workout, bill or chapter itself.
A block on the grid shows whole lines only: `room()` gives its text a height, and css wraps what doesn't fit out of sight.
`lanes.js` decides how overlapping blocks share the width: a long block (work) keeps all of it and what falls inside lies on top,
beside its name; anything else stands side by side. Where a block gets narrow its name wins over its time and its circle
(`whenIn()` picks the longest way to tell the time that still fits, and a block of 44px or more may use two lines).
Adding up a day goes through `D.own`/`D.total`, so overlapping time never counts twice.
An occurrence's id is the block's id, or `id@date` for a repeating one. Edits ask for this one / from here on / all.

### Budget
`budget.js` (month ledger, `#budget`), `money.js` (`#budget/tasks`: money to-dos `S.b.tasks`, and bills = budget lines with an
optional `due` day of the month; `src` ties a line's monthly copies together), `earmarks.js`, `trends.js`.
An earmark's or part's amount can be set outright (press it): the difference is logged as a shift to or from "Not earmarked", never
as money in or out of savings, so it can be undone from History. Past zero, "Not earmarked" reads as over-earmarked, in red.
Checking off a money to-do that has a budget line offers to record the amount. `S.b.lastCard` = the last account used.

### Workout
`workout.js` (tabs + the Me/Hers/Both switch, which sits in the section's bar on a wide window) plus:
- `today.js` (logging, timer, "Coming up"), `history.js`, `library.js`, `exercises.js`, `workouts.js` (table `workouts`,
  `person` = me|her), `progress.js` (`lastBox()` = the one-line "Last" strip), `events.js`/`eventsview.js`,
  `body.js` (weight/steps in `daily_log`, with the food log on top), `timer.js`, `picker.js`.
- `plan.js`: the month Calendar (`#workout/plan`). Hover for a preview, drag to move (⌥/Alt to copy), click to select then
  ⌘C/⌘X/⌘V, Undo bar. Clicking a day opens a small card. Delete/Backspace deletes selected workouts (with Undo). On a phone:
  press and hold a day to pick its workouts up. Copies are fresh plans (logs stay behind). The week view was removed at the
  user's request; old `plan/week/…` links open the month.
- `charts.js` is History › Charts: one small chart per exercise, done (filled) then planned (hollow). `PINNED` lists the
  charts shown by default, in order; the search box finds any other exercise.
- **Workout plan** (`#workout/program`, `/p/<plan>`, `/t/<track>`): `program.js` (logic, `S.wp` documented at the top) and
  `programview.js` (page). **The workouts in the calendar are the plan.** The page reads each exercise's progression out of
  them, so nothing is stored twice. `S.wp` only holds plan names and dates, goals, notes, a change log and dealt-with misses.
  - **How a progression is read** (`tracks()`): reps first, then weight (6, 7, 8 at one weight, then the next) is one ladder, so a
    step counts by both (`q`). Warm-up sets, and exercises whose note starts with "Warm-up", are left out. Weeks that are lighter
    for most lifts, or say so in their notes, are light weeks (`light`): drawn as dots, never a step down. A few numbers that keep
    coming back (`wave`) are steady, not going up. Runs and rides go by distance, time or minutes of hard work.
  - A missed or short workout shows under "Needs a look" with choices and the new curve before anything is saved. The advice
    follows the plan's own light weeks: one missed lift is done in the next one, two missed weeks restart the block, a missed run
    or ride is skipped, otherwise pick up where you left off or leave the plan as it is. One answer covers the whole workout, and
    each exercise can still have its own. Being ahead on something offers to skip a step or move the rest up.
  - Patterns (`rule()`): weight each time, or reps first and then weight, keeping the light weeks. New progressions use the same.
  - Goals (`goalState`): a lift is reached when that many sets have the reps at that weight, and its bar climbs the progression's
    ladder. "Your plan is heading for these" suggests goals from where each progression tops out.
  - The page: this week beside the goals, then every progression across the full width, then every week and the hand-over.
  - Changing planned numbers keeps the originals in `item.plan0 = { sets | segs }`; "put it back" and Undo use it. Never drop it.
  - Two plans in a row: the first one ends where the next one starts, and "Then:" shows how each lift carries over.

**Rides, FTP and heart rate** (since 2027-01-02): interval rides are any 30–45 min Peloton Power Zone (Max) or Zwift power ride, interval runs
the set intervals outdoors or a Peloton treadmill class of the same length, long runs and rides anywhere. Workouts whose notes changed keep
what they said before in `item.before`. An FTP test is an item with `test: 'ftp'` (exercise "FTP test", Bike), planned on the morning ride of every
sixth Friday (Peloton and TrainerRoad both say 4–6 weeks). On a ride, Today has boxes for `actual.ftp`, `actual.hr` (whole ride) and `actual.whr`
(hard parts), plus `actual.p20` (20-minute average) on a test; FTP is `ftp` or 95% of `p20` (`ftpOf`, `ftpTests`, `ftpOn` in `progress.js`).
The plan page has an FTP card, History › Charts an FTP chart.

**Food** (`#workout/body[/<date>]`, first thing on Body, and a line in the Overview): say what you ate in your own words, with links, weights or photos,
and Claude counts it. Everything can be put right by hand, and a meal had often is one tap.
- `foodview.js` is the page: the day, the box to write in, a meal's form, goals. `food.js` has the meals and what's done to them, documented at
  the top. One meal is a row of `meals` (`supabase/010_food.sql`), its foods in `items`. Each food keeps its numbers the way the label gives them
  (`kcal` … for `per` units) beside how much was eaten (`qty`), so changing an amount changes the rest: `macros.js`, which the server uses too.
  Nothing else adds up a meal. The day's sums for the charts beyond five weeks come from the view `meal_days`.
- `run` says which count the foods are from, `hand:…` that they were changed by hand since. Two counts never end up mixed in one meal, and what was
  changed by hand is never replaced by a count nobody asked for (`mix` in `food.js`).
- **Goals are part of the workout plan** (`fuel.js`, documented at the top). A plan's `food` holds the ranges for a day without training; each workout in the calendar
  adds what it burns, 80% as carbs and 20% as fat, so nothing is stored per day and a moved workout takes its food along. A missed or skipped one counts for nothing, one that's
  logged counts as done. `Fuel.aim(date)` is the only place that says what a day's goal is: the plan the day is in, else the goals typed in by hand (`S.f`). The form is
  `fuelSheet` in `foodview.js`, opened from the plan page and from Body; a new plan's form starts from the numbers of the plan next to it.
- **Presets** (`S.mp`, in `food.js`): meals to add with one tap, made from scratch, or from a meal with "Keep as a preset". `mealSheet(id, start, true)` is their form.
- `rows.js` keeps a table the way `workouts.js` keeps workouts (on the device first, sent only over the copy it was changed from, merged otherwise,
  taken over from a closed window), written so that another table can use it. Workouts have their own copy of this on purpose.
- `pics.js`: photos wait in IndexedDB until they're in the private bucket `meal-photos` (`<user>/<id>.jpg`), and stay on the device for a month.
- Counting: the app saves the meal, then asks `POST /api/meal/<id>`. The server reads it as the person who asks (their sign-in, so RLS holds), asks
  Claude and writes the foods into the row, so it gets there even when the phone is put away meanwhile. Asked again while it's going on, it listens
  in; asked again afterwards, it gives what came out. Nothing is paid for twice. `asks` in `food.js` remembers what's still to be counted and tries again.
  A key that's missing or no longer accepted (they can run out) shows as a card with the steps on Body.
- The model is `MODEL` in `worker/index.js` (`claude-opus-5-6`, the user's choice on 2026-12-26, a few cents a meal), what it's told is `SYSTEM` there.
  It gets what was typed, the photos and the count before, nothing else about the person. It opens links and searches with Anthropic's own web tools.

### Worship
`worship.js`: Today, one part at a time (`#worship/go/<part>/<date>`), Catechism (with practice), Confession, Bible
(`#worship/bible/<book>/<chapter>`). When a to-do that comes that day holds the reading, catechism or confession (`groupOn`), the page wears its
name, goes in its order and lists what else is in it. `bible.js` loads `data/web/<book>.json`: the World English Bible, public domain
(format and source in `data/web/README.txt`); ESV links go to esv.org. `S.w` is documented at the top of `worship.js`.

### Journal
`journal.js` (`S.j`, documented at the top): journals with a template each (cadence, readings, prayers, sections), the
writing page, `#journal/prayers` (prayers kept and answered), `#journal/history` (calendar + search). A reading's next chapter
comes from the latest finished entry written after the reading's `set` time. Unsaved typing is kept per device in cache `jdraft`.

### Study
- `studying.js`: `#study` = Studying: courses you're taking, books you're reading, topics, each with a weekly aim (`wk`), its
  regular times and what's next. `#study/b/<topic>/<book>` = one book. This is what the planner is fed from.
- `study.js`: `#study/week` (`#study/w/<date>`), `#study/weber` = course-load calendar,
  `#study/l/<loadId>/(plan/<yyyy-mm>|day/<date>|courses|c/<courseId>)`, `#study/personal[/<topicId>]`.
- `studyutil.js`: pure helpers (grades, syllabus parsing, class days, streaks, reading pace).

```
loads:  [{ id, name, start, end, off: [date],            // off = no-class days
           courses: [{ id, name, desc, prof, meets, color, links: [{ id, title, url }], wk, ses,
                       days: [0-6, Mon=0], time: 'HH:MM', until: 'HH:MM', weights: { kind: percent } }],
           tasks:   [{ id, course, date, title, kind, notes, done, doneAt, score, max, rep, est }] }]  // rep = repeat-series id
topics: [{ id, name, wk, ses,                            // wk = minutes a week to aim for, ses = minutes a session
           books: [{ id, title, author, status: reading|next|done, page, pages, notes, wk, ses, by, color,
                     started, finished, rating: 1-5, sessions: [{ id, date, from, to }] }],            // by = finish by
           tasks: [{ id, title, kind, notes, done, doneAt, date, est }],
           log:   [{ id, date, text, kind: note|quote|question|word, book, page, answer, rv }] }]      // rv = last reviewed
kind: task | reading | assignment | quiz | exam   (missing = task; quiz/exam are highlighted)
```
All later fields are optional. The default load has the fixed id `spring-2027`. Journal #tags are parsed from the text, not stored.

### Rules for redrawing
- `afterPress(f)`: leaving a text box by pressing a button fires `change` in the middle of the press. Redraw with
  `afterPress`, or the button is gone before the click lands. Safari drops the click even when only the text or icon
  inside the button is replaced. It waits for that very press to end, however slow it is.
- `settle(box, f)` / `inUse(host)`: a date or time box fires `change` for each digit and each turn of the iPhone's wheel.
  Never replace one while it is in use: it shuts the wheel and drops digits. Save through `settle`, skip redraws `inUse`.
- For what's typed into a date or time box Safari only says `input` and keeps `change` back. `util.js` says `change` for it, so
  listening for `change` is enough. Safari also doesn't go into such a box from its label: focus it in code.

## Design system
Clean, dense and calm, with **solid color**. White cards on a cool light grey, near-black ink, and one strong color per
section that it wears everywhere: its bar, its buttons and its blocks in the planner.

- **Tokens** (top of `app.css`): `--bg #F2F4F8`, `--sheet #fff`, `--sheet2`, `--paper2`, rules `--rule/2/3`,
  ink `--ink #15171F`, `--ink2`, `--mut`, `--faint2` (the lightest grey for text), `--faint` (decoration only), status `--good --bad --warn`, `--now` (time line).
- **Section color**, three forms: `--c-x` solid fill, `--on-x` the text on it, `--t-x` a readable text shade on white.
  planner `#15171F`, budget `#00816A` (text `#00775F`), workout `#D4400C`, worship `#F5B32E` (dark text on it), journal `#8E24AA`,
  study `#2A6DF0`, your own to-dos `#4B5468` or their area's color. `body[data-sec]` sets `--acc` (text), `--fill`/`--onfill`
  (solid) and `--accbg`/`--accline` (tints). Blocks and ticks take `--k`/`--on` from `paint()`.
- **Workout kinds**: `--lift --run --bike --circuit --rehab --event`.
- **Type**: Figtree (`--text`) for everything; Fraunces (`--read`) only for text you read or write at length (Bible, catechism,
  journal, quotes). Numbers are tabular. No uppercase tracked labels.
- **Shape**: radii 8/12/18 (`--r-sm --r --r-lg`), hairline borders, almost no shadow except on things that float.
- **Pieces**: `.card` (+ `.pad`), `.shead` section heads, `.tick` round check, `.pchip` plan chip (outline = no time yet,
  solid = planned), `.pstrip` planner strip, `.phero`/dark hero cards, `.opt` choice chips, `.cal` calendars, `sheet()` for every form.
- **Layout**: a page is 900px wide, or 1240px if it has `.cols`, `.cal`, `.pgs` and the like (see `#app:has(...)`).
  `.cols` = one column on phones (order with `style="order:n"`), two from 1100px.
- **Phone** (<860px): `html, body` don't scroll, `#app` is the scroller, so the tab bar stays pinned on iPhone. Use `toTop()`.
  Inputs are 16px (Safari zooms in on anything smaller) and touch targets about 40px: small buttons and links get an invisible
  `::after` that reaches past their edges (one list, in the phone part of `app.css`; add new ones there), and a to-do's whole row is its button.
  With the keyboard open, `keyboard()` in `util.js` sets `--kb` and `--vt`, and forms fill what's left of the screen.
  A finger resting on a bar or on the planner's grid selects nothing and opens no link preview, and two quick taps don't zoom
  (the `pointer:coarse` rule near the end of `app.css`); two fingers still zoom.
- **Legible**: text is at least 4.5:1 against what's behind it, on solid colors too. A button on a solid color is darker than it (`--veil`), never lighter.
- **Safari**: selects, dates and search boxes are reset (`appearance:none`) and drawn by us. Needs Safari 16.2+.
- **CSS order in `app.css`** (later wins): tokens, base, shell; controls, sheets, charts; planner; budget, workout; shared
  section pieces, workout plan; overview; worship, journal; study; phone, motion and print, which must stay last.
- Charts: thin marks, hairline grid, a few labels in ink, a tooltip on hover/touch/arrow keys. Motion is off under
  `prefers-reduced-motion`.
- Old names (`--serif --mono --card --s1 --line` …) are aliases. Class names already taken by something else:
  `.bk .rlog .big .bar .goal .gl .lb .wsa .sq .ok .flash`.

## Testing approach
Nothing is committed for tests, because fixtures must not hold real data. Earlier sessions used Playwright
(pre-installed; `require('playwright')`):
- Serve the folder with `python3 -m http.server 8765`.
- Fake Supabase by routing `https://cdn.jsdelivr.net/**` to a small fake client script that holds made-up data.
- Fix the clock with `page.clock.install(...)`.
- Screenshot every route at 390×844 and 1440×820. On the phone, size the viewport to `#app.scrollHeight`, because
  only `#app` scrolls.

**Safari's engine runs here too**, and finds things Chromium doesn't (lost clicks, unsaved times). Install it with
`apt-get install -y --no-install-recommends webkit2gtk-driver xvfb locales`, then drive `WebKitWebDriver` over HTTP with
`/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser --automation` on an `Xvfb` display and an `en_US.UTF-8` locale.
- WebDriver can't answer requests itself, so the test server puts the fake client and the clock into the files it serves.
- Its window can't be narrower than about 450px: for the phone, load the app in a 390×844 `iframe`.
- A thin adapter with Playwright's method names lets the same tests run on both. Native drag and touch can't be driven.
  Wait for a button to stand still before pressing it, or a form that's still sliding in makes it look like a lost click.

**The server part** runs here with `npx wrangler dev`: give it `--var SUPABASE_URL:http://127.0.0.1:… --var ANTHROPIC_BASE_URL:http://127.0.0.1:…
--var ANTHROPIC_API_KEY:x` and let one pretend server answer for both (Claude's answers are a stream of events). It serves the app too, so the whole
way from typing a meal to its count can be tried without the real ones.

Check:
- To-dos: put under each other by the form, by "Put under something" and by dragging (also with things that already have a time), taken out
  again, ticked from every place that shows them, on the days a repeating one comes and on those it doesn't; the "Any time" row with a mouse
  and a finger; a day, a time or "any time" in quick add; undo after each. Also with a device that still runs the version before.
- Planner: the usual week (first time and changing it later), a day with two workouts, blocks that follow the workout's length, quick add, drag, stretch, sweep, drag in from the list, repeats (one / from here / all), undo, fit into today,
  checking off a block of each section, typing in date and time boxes, a second device's change arriving mid-edit.
- Data: open every page with data as the live version left it and compare all of it before and after (nothing may change);
  then let the live version change the new data and see that it loses nothing. Two devices can be on different versions.
- The update itself: install the live version with its service worker, swap the files, reopen, then go offline. Also open and update it while
  the server hands out old and new files mixed.
- Several devices at once: run the real `state.js` and `workouts.js` in Node with a pretend server and clock, 2 or 3 devices (or two windows
  sharing storage) making random changes on signals that are slow, lose answers or are gone, closing at any moment, clocks that are off.
  In the end every change must be on the server and on every device, and what was taken out must stay out. Thousands of runs take a minute.
  Also with forms open: something held for a while, then changed and saved. In the app: open each kind of form, let another device's change
  come in, then save.
- Signal: a server that answers slowly, stops halfway, never answers or is gone, with and without a new version out. The real Supabase
  library (from npm) against a pretend server, with a sign-in that ran out. Changes made while a save or a list is still on its way.
- iPhone: a pretend `visualViewport` for the keyboard, and `47px`/`34px` in place of `env(safe-area-inset-…)` for the notch.
- Blocks: many random days in day and week view at every zoom, scrolled: no half-cut lines, nothing lying over a name, and pressing anywhere
  but the circle opens the block. Pages open at the top and Back returns to the same spot.
- Nothing misses fitting by a few pixels, sticks out of its box or lies over something else: measure every page and form at both sizes.
  The middle of every button must hit that button (`elementFromPoint`), and all text must pass 4.5:1.
- Workout plan: a miss, two missed weeks, a short day, a day ahead, undo, putting numbers back, the hand-over to the next plan, for a
  plan that adds weight each time and for one that climbs in reps first, with warm-ups and light weeks.
- Food: words, a link with a weight, photos; put right by hand, by telling Claude more, by both at once from two devices; closed while it's being
  counted; no signal, then one; no key, no credit, a busy or refusing Claude; before `010_food.sql` was run; signing out with a photo not sent yet. Presets: made, changed, deleted, undone.
  Goals: a plan with and without them, none and typed in, a day with two workouts, a long ride, a missed workout, the next plan, a second device.
- Study flows (loads, courses, tasks, quick add, journal, books). Me/Hers filtering. Sync merge. Reading check-offs.
  Budget recording. The phone tab bar staying pinned.

Syntax-check a module with `node --check` on a `.mjs` copy.

## Where things stand
Done: the Planner and everything feeding it, the workout plan, richer Study, Worship and Journal, money to-dos, the
redesign in solid colors, things under a to-do, things for a day without a time, and the food log.

Known limits and ideas the user may raise:
- Tried on WebKitGTK 2.52 (Safari's engine) but not on a real iPhone or Mac. Look first at dragging with a finger, the date and
  time wheels, and the home-screen app.
- The food log was built against a pretend Claude. Its first real counts may show something to change in `SYSTEM` (`worker/index.js`).
- On iPhone, tapping the status bar may not scroll to the top (a side effect of the app shell). A new app icon shows only
  after removing the app from the home screen and adding it again.
- `fonts/dmsans*`, `fonts/plexmono*` and their licenses belong to the earlier look and are no longer loaded.
- Not built: notifications (they need a server to send them), and syncing with Apple or Google Calendar.
