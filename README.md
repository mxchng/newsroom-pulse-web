# Newsroom Pulse (web)

CIS 4120 implementation prototype: the editor-in-chief's view of a student newsroom.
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
2. SQL Editor → paste and run `supabase/schema.sql`. (Already set up? Run it again: it adds `set_task_status()` and the hand-off rules. It's safe to re-run.)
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

| # | Requirement | Where | How to check it |
|---|---|---|---|
| 1 | Hello world from the database | `/hello`, `src/pages/HelloPage.tsx` | Open the Vercel URL on a laptop and on an iPhone. Change the `hello` row in `app_meta` and refresh. |
| 2 | Hello styles | `/styles`, `src/styles/tokens.css` | Every desk color, urgency level, blocked outline, load-bar state, S/M/L pip and line, typeface and task icon is on the page. Change a token and it changes everywhere. |
| 3 | Newsroom Map + Dependency Web | `src/components/NewsroomMap.tsx`, `DependencyWeb.tsx` | The map is the newsroom floor (see below), drawn in SVG: 25 stories on 5 Print islands plus the copy desk and front-page board. Each story is a newspaper page in its desk's color. Every page is the same size, laid out in rows (most urgent first); the countdown color shows how close the deadline is. Click a page to open its Dependency Web; click a person to open their panel (load, tasks, stories, last 3 weeks). |
| 4 | Drag to hand off (dnd-kit) + rules | `src/pages/EicView.tsx`, `StoryCard.tsx`, `NewsroomMap.tsx`, `src/lib/logic.ts` | Drag a budget card **or a page on the floor** to one of 4 spots: back to the reporter, the desk editor, the copy desk, or the front-page board. Rules (`canHandOff`): forward one stop at a time; desk edit needs sourcing done; copy desk needs sourcing + edits done and nothing blocked; ready needs every task done. Spots that break a rule turn red while you drag, and dropping there explains why. Tasks can't start or finish before the tasks they depend on (`canSetStatus`). The same rules run in `hand_off()` and `set_task_status()` in `schema.sql`. Mouse drag starts after 6px; touch drag after a 250ms hold. |
| 5 | Hover + sidebar | `NewsroomMap.tsx` (tooltip), `Clipping.tsx`, `PersonClipping.tsx` | Hover a page to see title, desk and deadline. Click it and the story pops out as a newspaper clipping in the sidebar (Dependency Web, tasks with Start / Mark done / Unblock, hand-off). People pop out the same way. On an iPhone the first tap shows the title, the second opens it. |
| 7 | Budget flags + filters | `StoryCard.tsx`, `EicView.tsx`, `ui.tsx` (`DeskFlag`, `StageFlag`, `Dropdown`) | Each card keeps its desk-colored stripe and shows a desk flag (desk color), a status flag (Reporting, Desk edit, Copy desk, Ready to publish) and its open tasks with weight pips. Two dropdowns at the top of the left sidebar filter by desk and by status. |
| 6 | Seed data | `src/data/seed.ts`, `scripts/seed.ts` | 25 stories, 12 staff, 40 tasks (mixed S/M/L and statuses), 3 weeks of history. Taylor (photographer) starts over capacity; OFF-CAMPUS-HOUSING starts blocked. |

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
