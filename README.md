# Newsroom Pulse (web)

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
4. `npm run seed` loads the data. Run it again any time to reset (e.g. before each user test).
5. `npm run dev`. The header badge should say **Live · Supabase**.

## Deploy to Vercel

Import the repo in Vercel (framework preset: Vite), add `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` as environment variables, deploy. `vercel.json` rewrites every
path to `index.html` so `/styles`, `/hello` and `/story/<id>` work on refresh.

## Where each requirement lives

Numbered as in our Meeting II technical requirements.

| # | Requirement | Where | How to check it |
|---|---|---|---|
| 1 | Hello world from the database | `/hello`, `src/pages/HelloPage.tsx` | Open the Vercel URL on a laptop and on an iPhone. With Supabase connected the text comes from the `app_meta` table; change the `hello` row and refresh. |
| 2 | Hello styles | `/styles`, `src/styles/tokens.css` | Every desk color, urgency level, blocked outline, load-bar state, S/M/L pip and line, flag, typeface and task icon is on the page, all from CSS variables. Change a token and it changes everywhere. |
| 3 | Realtime accept loop across devices | `src/data/store.tsx`, `supabaseSource.ts`, `TaskTools.tsx` (`AssignPicker`), `EicView.tsx` (`MyWork`) | Laptop signed in as the photo editor reassigns a photo task; the photographer's phone (`?as=rosa`) shows it under "Waiting for you to accept" within about a second (Supabase Realtime). Accept / Mark done on the phone updates the laptop's floor and Dependency Web. A story's blocked outline clears as soon as the blocked task is reassigned, restarted or done. Without Supabase this works between tabs of one browser. |
| 4 | Newsroom Map + Dependency Web | `src/components/NewsroomMap.tsx`, `DependencyWeb.tsx` | 25 stories on the newsroom floor in SVG: 5 Print islands, the copy desk and the front-page board. Each story is a newspaper page; every page is the same size (changed after the critique: urgency is the countdown color, not size). Click a page: its Dependency Web opens in the sidebar. |
| 5 | Role-based desk views | `App.tsx` ("Signed in as"), `EicView.tsx`, `lib/logic.ts` (`roleOf`) | Demo logins: EIC, managing editor, photo editor, City editor, photographer, reporter (or `?as=<id>` in the URL). EIC/ME open the whole floor; desk heads open "Requests" (work assigned to their people, from every desk) and the floor lights up their desk and the strings coming in to it; reporters/photographers open "My work". |
| 6 | Drag to hand off (dnd-kit) + rules | `EicView.tsx`, `StoryCard.tsx`, `NewsroomMap.tsx`, `lib/logic.ts` | Drag a budget card or a page on the floor to one of 4 spots (reporter, desk editor, copy desk, front-page board). Mouse drag starts after 6px; touch after a 250ms hold, so scrolling never drags. Rules (`canHandOff`): forward one stop at a time; desk edit needs sourcing done; copy desk needs sourcing + edits done and nothing blocked; ready needs every task done. Refused spots turn red while dragging. The drop writes a hand-off row (`hand_off()` in `schema.sql`, which checks the same rules). |
| 7 | Hover + sidebars | `NewsroomMap.tsx` (tooltip), `Clipping.tsx`, `PersonClipping.tsx` | Hover a page: title, desk, deadline. Click: the story pops out as a clipping. People pop out the same way. On a phone, first tap shows the title, second opens it. |
| 8 | Realistic seed data | `src/data/seed.ts`, `scripts/seed.ts` | `npm run seed`: 25 stories, 22 people (12 editors/photographers + reporters), 40 tasks with mixed S/M/L and statuses, 3 weeks of history. Taylor starts over capacity; OFF-CAMPUS-HOUSING starts blocked. "Reset demo" does the same in demo mode. |
| 9 | Slack (Edge Function) | `supabase/functions/post-handoff`, `supabaseSource.ts` (`postToSlack`) | With the function deployed and `VITE_SLACK_CHANNEL` set, every hand-off is posted in the channel (toggle in the map header). The webhook URL stays on the server. See "Slack" below. |

Also built for the critique feedback and the approved list:

- **Assign with workload preview and history** (`AssignPicker`): tap who has a task. Suggested people come first, least busy first; hovering shows their load bar with a preview segment for this task (red if it would put them over); picking someone shows their open tasks and last 3 weeks; confirming saves and logs an "assigned" activity.
- **Weighted tasks**: tap the dots on a task to cycle S → M → L; line thickness, pips, load bars and the floor update at once.
- **Build the Dependency Web**: ⋯ on a task sets what it waits on (no loops; a started task can't gain an unfinished prerequisite) or removes it; "+ Add a task" adds one with defaults for its type. Tasks other tasks wait on show "blocks N". Every change has Undo. Same rules in `save_task()` / `delete_task()` in `schema.sql`.
- **Undo** on every hand-off, status change and edit.

## Demo logins

Pick who this device is signed in as from "Signed in as" in the header, or open a link with `?as=`:

| Login | `?as=` | Starts on |
|---|---|---|
| Lena Park, editor-in-chief | `lena` | Budget + the whole floor |
| Ava Thompson, managing editor | `ava` | Budget + the whole floor |
| Emmi Walsh, photo editor | `emmi` | Requests to the photo desk; floor shows incoming photo requests |
| Owen Diaz, City editor | `owen` | Requests to City; budget filtered to City |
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
