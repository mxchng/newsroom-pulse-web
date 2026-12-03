# Newsroom Pulse (web)

**Live:** https://newsroom-pulse-one.vercel.app (Vercel, deploys automatically on every push to `main`; data in the Supabase project `newsroom-pulse`).

On the live site every change is saved to Supabase, so it's still there for whoever opens it next. Three things keep it that way:
- **Reset demo is team-only.** It wipes everyone's changes, so on the live site it only shows after you open the site once with `?team` (https://newsroom-pulse-one.vercel.app/?team). That browser remembers it.
- **The night doesn't go stale.** The seed is "production night" with deadlines a few hours out. When someone opens the app after more than an hour with nobody on it, `catch_up_clock()` (in `supabase/schema.sql`) moves every time forward by the length of the break, so the night picks up where it was left and changes stay as they were.
- **Adding and deleting stories.** "+ New story" in the Budget tab opens a blank story: desk, slug, headline, writer, editor, when the draft is due, and its tasks and links (the dependency web). It's saved in one go by `create_story()`; "Delete story" at the bottom of a story removes it (with Undo).
- **Supabase doesn't pause.** The free plan pauses a project after about a week without database activity. Vercel calls `api/keepalive.js` once a day (`crons` in `vercel.json`), which reads one row.

CIS 4120 implementation prototype: a live map of a student newsroom on production night.
Editors see the whole floor, desk heads see the requests coming to their desk, and reporters
and photographers get a short inbox on their phone (see "Demo logins").
React + TypeScript + Vite, Supabase (hosted Postgres) for data, Vercel for hosting.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
```

With no Supabase keys the app runs on **demo data stored in your browser** (same seed as
the database). "Reset demo" in the header puts it back to tonight's starting state.

## Connect Supabase

1. Create a project at supabase.com.
2. SQL Editor → paste and run `supabase/schema.sql`. (Already set up? Run it again: it adds `set_task_status()`, `save_task()`, `delete_task()` and the hand-off rules. It's safe to re-run.)
3. `cp .env.example .env.local` and fill in:
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Project Settings → API)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (only used by the seed script, never shipped to the browser)
4. Load the data: paste `supabase/seed.sql` into the SQL Editor and run it (no secret key needed), or use `npm run seed`. To reset later, click "Reset demo" in the app (live site: open it with `?team` first) or run `select reset_demo();`. After changing `src/data/seed.ts`, regenerate the SQL with `npx tsx scripts/seed-sql.ts`.
5. `npm run dev`. The header badge should say **Live · Supabase**.

## Deploy to Vercel

Import the repo in Vercel (framework preset: Vite), add `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` as environment variables, deploy. `vercel.json` rewrites every
path to `index.html` so `/styles`, `/hello` and `/story/<id>` work on refresh.

## Where each requirement lives

Our 7 approved technical requirements.

| # | Requirement | Where | How to check it |
|---|---|---|---|
| 1 | "Hello world": React + TypeScript, text read from Postgres on Supabase | `/hello`, `src/pages/HelloPage.tsx` | Open the Vercel URL on a laptop. With Supabase connected the text comes from the `app_meta` table (change the `hello` row and refresh), so the page shows the frontend, database and hosting working together. The header badge says "Live · Supabase". |
| 2 | "Hello styles": every style value defined once as a CSS variable | `/styles`, `src/styles/tokens.css` | The page shows each desk color, the urgency scale, the blocked outline, the load-bar states, each typeface and weight, and every task icon (plus S/M/L dots and lines and the task-state flags). Change a token and it changes everywhere. |
| 3 | Newsroom Map rendering | `src/components/NewsroomMap.tsx` | 25 stories across 5 print desks, plus the copy desk, the photo desk and the front-page board, drawn in SVG. Each story is a newspaper page in its desk's color; every page is the same size, and urgency is the countdown color. |
| 4 | Assigning a person to a task; a task is unassigned or assigned to a named person | `TaskTools.tsx` (`AssignPicker`, `AddTaskForm`), `src/data/store.tsx` (shared React state), `lib/logic.ts` (`canAssign`, `deskForTask`) | Open a story and tap who has a task, or "Nobody yet · assign" on an unassigned one. The picker suggests people (least busy first), previews their load with the task added and shows their last 3 weeks; "Assign to …" saves it, and "Unassign" makes it unassigned again. Unassigned tasks show a dashed "Unassigned" flag, a dashed badge on the page and in the Dependency Web, and appear under "Needs someone" in that desk's Requests (photos → photo desk, fact-checks → copy desk, sourcing and edits → the story's desk). An unassigned task can't be started. The state lives in one React context (`store.tsx`) shared by the floor, the sidebar and the Dependency Web, so they all update together. In the seed, SEPTA-CUTS's photo and TA-UNION's fact-check start unassigned. |
| 5 | Dependency graph, built per story | `DependencyWeb.tsx`, `Clipping.tsx`, `TaskTools.tsx` (`LinkEditor`, `AddTaskForm`) | Each story has its own graph. In a story: "+ Add a task" (type, name, size, who: defaults for its type), ⋯ → "Waits on" to link tasks (loops, other stories, and making a started task wait are refused with the reason), ⋯ → "Remove this task", and tap the dots for S → M → L. Tasks others wait on show "blocks N". Every change has Undo. Same rules in `save_task()` / `delete_task()` in `schema.sql`. |
| 6 | Drag to hand off (dnd-kit, touch), writing a hand-off record to Supabase, working with the pop-out sidebar | `EicView.tsx`, `StoryCard.tsx`, `NewsroomMap.tsx`, `Clipping.tsx`, `lib/logic.ts` | Drag a budget card, a page on the floor, or a popped-out story ("Drag to hand off" at the top of the clipping) onto one of 4 drop targets: the reporter, the desk editor, the copy desk or the front-page board. The target under the card is detected and lights up; ones that break a rule turn red. Mouse drag starts after 6px; touch after a 250ms hold, so scrolling never starts a drag; on phones the 4 targets appear as a bar at the bottom. Each drop calls `hand_off()` (same rules on the server), which writes a row to the `handoffs` table; an open clipping shows it at the top of "Hand-off history" right away. Rules: forward one stop at a time; desk edit needs sourcing done; copy desk needs sourcing + edits done and nothing blocked; ready needs every task done. |
| 7 | Web actions: hover, and popping articles out into the sidebar | `EicView.tsx` (tooltip), `Clipping.tsx`, `PersonClipping.tsx` | Hover a page: slug, desk, headline, stage and next deadline (and "1 task has nobody" if one is unassigned). Click: the story pops out as a newspaper clipping in the sidebar. People pop out the same way. On a phone, the first tap shows the title and the second opens it. |

Also built:

- **Views by role** ("Signed in as" or `?as=`, see below): the editor-in-chief and managing editor get the whole floor; desk heads get Requests; reporters and photographers get My work.
- **Accept loop across devices**: an assigned task waits in the person's My work until they Accept; Can't do it marks it blocked for their desk head; Mark done finishes it. With Supabase this shows on other devices within about a second (Realtime); without it, between tabs of one browser.
- **Load preview and history** before assigning, **S/M/L weights** (line thickness, dots and load bars update at once), and **Undo** on every hand-off, assignment and edit.
- **Seed data** (`src/data/seed.ts`, `npm run seed`): 25 stories, 22 people, 42 tasks with mixed sizes and states (2 unassigned), and 3 weeks of history. Taylor starts over capacity; OFF-CAMPUS-HOUSING starts blocked. "Reset demo" does the same in demo mode.
- **Slack** (`supabase/functions/post-handoff`): every hand-off can be posted to a channel; see "Slack" below.

## Demo logins

Pick who this device is signed in as from "Signed in as" in the header, or open a link with `?as=`:

| Login | `?as=` | Starts on |
|---|---|---|
| Lena Park, editor-in-chief | `lena` | Budget + the whole floor |
| Ava Thompson, managing editor | `ava` | Budget + the whole floor |
| Emmi Walsh, photo editor | `emmi` | Requests to the photo desk (an unassigned photo under "Needs someone", then the blocked one); floor shows incoming photo requests |
| Owen Diaz, City editor | `owen` | Requests to City; budget filtered to City |
| Priya Shah, copy chief | `priya` | Requests to the copy desk, starting with an unassigned fact-check under "Needs someone" |
| Taylor Moore / Rosa Lin, photographers | `taylor` / `rosa` | My work (Accept, Can't do it, Mark done) |
| Jamie Lee, reporter | `jamie` | My work |

This is a demo switch, not a real sign-in: it picks the starting view and who actions are recorded as. Data isn't restricted per person at the database level.

## Slack

1. In Slack, add an Incoming Webhook for the channel (e.g. `#the-chain`).
2. With the Supabase CLI: `supabase secrets set SLACK_WEBHOOK_URL=<webhook>` then `supabase functions deploy post-handoff`.
3. Set `VITE_SLACK_CHANNEL=#the-chain` in Vercel (and `.env.local`), and redeploy.

## AI attribution

Most of this code was written with Claude (Anthropic) from our prompts, then reviewed, tested and adjusted by the team; each source file says so at the top. Reused code: the drag-and-drop library `@dnd-kit` (MIT), `@supabase/supabase-js` (MIT), the Newsreader, Inter and IBM Plex Mono fonts via `@fontsource` (SIL OFL), and the "centre the drag card on the cursor" modifier follows `snapCenterToCursor` from `@dnd-kit/modifiers`. The design (floor, pages, strings, rules, roles) is ours, from our research, sketches and Figma prototypes.

## The floor

The map carries over the phone prototype's idea: the app looks like the newsroom.

- **Print islands** (Campus, City, Investigations, Arts & Entertainment, Sports): reporters sit along the top, the desk editor at the head. A story sits in the **Reporting** half while the reporter has it and in the **Desk edit** half once the editor has it.
- **Copy desk**: the horseshoe ("the rim") with the copy chief and copy editor. Stories being copy edited sit inside it.
- **Front-page board**: stories ready to publish are pinned here, between the managing editor's and the EIC's glass offices.
- **Multimedia**: the photo editor and photographers, in their own office.
- **Stories** are drawn as small newspaper pages (desk-colored masthead, slug as the headline, a few lines of body text, the countdown at the foot). Every page is the same size and pages sit in rows, most urgent first.
- Everyone on the floor has a load bar (ok / near / over capacity): editors, photographers, copy editors and reporters.
- **Strings** run from a story to whoever it's waiting on: dashed red = not accepted yet, a knot = blocked, solid ink with a check = accepted. Thickness = task weight. The toggle shows blocked only (default), everything not yet accepted, or all; hovering a story always shows its strings.

So a story's stage is simply where it is on the floor: `reporting` → `desk` → `copy` → `ready`, and handing it off means moving it to the next spot.

## Layout

```
src/
  data/        types, seed, Supabase + demo backends, store (React context)
  lib/logic.ts load, urgency, hand-off and task rules: pure functions
  components/  map, dependency web, clipping, story card, small UI pieces
  pages/       EIC view, /styles, /hello
  styles/      tokens.css (the style guide) + app.css
supabase/schema.sql
scripts/seed.ts
```

Routing is a small hook in `src/router.tsx` (four routes didn't need a library).
Set `VITE_ROUTER=hash` to use `#styles`-style URLs on hosts without rewrites.
