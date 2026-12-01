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
2. SQL Editor → paste and run `supabase/schema.sql`.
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
| 3 | Newsroom Map + Dependency Web | `src/components/NewsroomMap.tsx`, `DependencyWeb.tsx` | 25 stories, 5 desks (rows) × 4 stages (columns), drawn in SVG. Bubble size = time to next deadline (log scale, so 1h vs 6h is easy to see). Click a story to open its Dependency Web. |
| 4 | Drag to hand off (dnd-kit) | `src/pages/EicView.tsx`, `StoryCard.tsx` | Drag a budget card onto one of the 4 stage columns. Mouse drag starts after 6px; touch drag after a 250ms hold, and moving 8px before that counts as a scroll. On phones a 4-target dock appears at the bottom. The drop calls `hand_off()`, which saves a row in `handoffs`. |
| 5 | Hover + sidebar | `NewsroomMap.tsx` (tooltip), `Clipping.tsx` | Hover a bubble to see title, desk and deadline. Click it and the story pops out as a newspaper clipping in the sidebar. On an iPhone the first tap shows the title, the second opens it. |
| 6 | Seed data | `src/data/seed.ts`, `scripts/seed.ts` | 25 stories, 12 staff, 40 tasks (mixed S/M/L and statuses), 3 weeks of history. Taylor (photographer) starts over capacity; OFF-CAMPUS-HOUSING starts blocked. |

## Layout

```
src/
  data/        types, seed, Supabase + demo backends, store (React context)
  lib/logic.ts load, urgency, bubble size: pure functions
  components/  map, dependency web, clipping, story card, small UI pieces
  pages/       EIC view, /styles, /hello
  styles/      tokens.css (the style guide) + app.css
supabase/schema.sql
scripts/seed.ts
```

Routing is a small hook in `src/router.tsx` (four routes didn't need a library).
Set `VITE_ROUTER=hash` to use `#styles`-style URLs on hosts without rewrites.
