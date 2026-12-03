// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Seed data for one production night, plus 3 weeks of history.
// Used two ways:
//   1. In the browser when Supabase isn't configured (demo mode).
//   2. By scripts/seed.ts to fill the Supabase tables.
// All times are relative to `baseMs` so the demo always looks like "tonight".

import type {
  Activity, Desk, Handoff, Person, Snapshot, Stage, Story, Task, TaskStatus, TaskType, Weight,
} from './types';

export const EIC_ID = 'lena';

const DESKS: Desk[] = [
  { id: 'campus', name: 'Campus', kind: 'print', sort: 1 },
  { id: 'city', name: 'City', kind: 'print', sort: 2 },
  { id: 'investigations', name: 'Investigations', kind: 'print', sort: 3 },
  { id: 'arts', name: 'Arts & Entertainment', kind: 'print', sort: 4 },
  { id: 'sports', name: 'Sports', kind: 'print', sort: 5 },
  { id: 'masthead', name: 'Masthead', kind: 'support', sort: 6 },
  { id: 'copy', name: 'Copy desk', kind: 'support', sort: 7 },
  { id: 'multimedia', name: 'Multimedia', kind: 'support', sort: 8 },
];

// 12 editors and photographers with a nightly capacity (in points: S=1, M=2, L=3),
// plus reporters, who get a smaller capacity for their own sourcing work.
const PEOPLE: Person[] = [
  { id: 'lena', name: 'Lena Park', role: 'Editor-in-chief', deskId: 'masthead', isStaff: true, capacity: 8 },
  { id: 'ava', name: 'Ava Thompson', role: 'Managing editor', deskId: 'masthead', isStaff: true, capacity: 8 },
  { id: 'ben', name: 'Ben Cho', role: 'Campus editor', deskId: 'campus', isStaff: true, capacity: 6 },
  { id: 'owen', name: 'Owen Diaz', role: 'City editor', deskId: 'city', isStaff: true, capacity: 6 },
  { id: 'sam', name: 'Sam Okafor', role: 'Investigations editor', deskId: 'investigations', isStaff: true, capacity: 6 },
  { id: 'nora', name: 'Nora Kim', role: 'Arts editor', deskId: 'arts', isStaff: true, capacity: 6 },
  { id: 'marcus', name: 'Marcus Bell', role: 'Sports editor', deskId: 'sports', isStaff: true, capacity: 6 },
  { id: 'priya', name: 'Priya Shah', role: 'Copy chief', deskId: 'copy', isStaff: true, capacity: 7 },
  { id: 'dana', name: 'Dana Fox', role: 'Copy editor', deskId: 'copy', isStaff: true, capacity: 7 },
  { id: 'emmi', name: 'Emmi Walsh', role: 'Photo editor', deskId: 'multimedia', isStaff: true, capacity: 6 },
  { id: 'taylor', name: 'Taylor Moore', role: 'Photographer', deskId: 'multimedia', isStaff: true, capacity: 5 },
  { id: 'rosa', name: 'Rosa Lin', role: 'Photographer', deskId: 'multimedia', isStaff: true, capacity: 5 },
  { id: 'jamie', name: 'Jamie Lee', role: 'Reporter', deskId: 'city', isStaff: false, capacity: 4 },
  { id: 'ana', name: 'Ana Ruiz', role: 'Reporter', deskId: 'campus', isStaff: false, capacity: 4 },
  { id: 'theo', name: 'Theo Grant', role: 'Reporter', deskId: 'campus', isStaff: false, capacity: 4 },
  { id: 'chris', name: 'Chris Wong', role: 'Reporter', deskId: 'campus', isStaff: false, capacity: 4 },
  { id: 'jordan', name: 'Jordan Reyes', role: 'Reporter', deskId: 'city', isStaff: false, capacity: 4 },
  { id: 'sofia', name: 'Sofia Haddad', role: 'Reporter', deskId: 'city', isStaff: false, capacity: 4 },
  { id: 'elena', name: 'Elena Novak', role: 'Reporter', deskId: 'investigations', isStaff: false, capacity: 4 },
  { id: 'grace', name: 'Grace Kim', role: 'Critic', deskId: 'arts', isStaff: false, capacity: 4 },
  { id: 'maya', name: 'Maya Patel', role: 'Reporter', deskId: 'sports', isStaff: false, capacity: 4 },
  { id: 'noah', name: 'Noah Brooks', role: 'Reporter', deskId: 'sports', isStaff: false, capacity: 4 },
];

const DESK_EDITOR: Record<string, string> = {
  campus: 'ben', city: 'owen', investigations: 'sam', arts: 'nora', sports: 'marcus',
};

// [type, label, weight, status, assignee, dependsOn (indexes in this story), blockedReason]
type T = [TaskType, string, Weight, TaskStatus, string | null, number[]?, string?]; // assignee null = unassigned
// [desk, slug, headline, deck, writer, stage, hours until next deadline, tasks]
// Stage = where the story is on the floor right now.
type S = [string, string, string, string, string, Stage, number, T[]];

const STORIES: S[] = [
  // Campus
  ['campus', 'TUITION-HIKE', 'Trustees approve 4.2% tuition increase for next fall',
    'The vote came after a closed session. Student government says it was never consulted.',
    'ana', 'copy', 2.5, [
      ['edit', 'First read', 'M', 'done', 'ben'],
      ['factcheck', 'Check budget figures', 'M', 'active', 'dana', [0]],
    ]],
  ['campus', 'DINING-HOURS', 'Late-night dining cut at two college houses',
    'Dining services blames staffing. Students who work night shifts say they lose the most.',
    'theo', 'reporting', 6, [
      ['source', 'Dining services comment', 'S', 'active', 'theo'],
      ['photo', 'Dining hall after 10 p.m.', 'S', 'todo', 'taylor'],
    ]],
  ['campus', 'LIBRARY-24', 'Van Pelt pilots 24-hour access during finals',
    'The library will stay open overnight for three weeks, with ID checks after midnight.',
    'theo', 'ready', 20, [
      ['factcheck', 'Confirm hours with library', 'S', 'done', 'dana'],
    ]],
  ['campus', 'TA-UNION', 'Graduate TAs file for a union election',
    'Organizers say they have signatures from more than 60 percent of eligible workers.',
    'ana', 'reporting', 30, [
      ['source', 'Organizer + provost interviews', 'M', 'active', 'ana'],
      ['factcheck', 'Verify signature count', 'S', 'todo', null, [0]], // nobody on it yet
    ]],
  ['campus', 'SHUTTLE-ROUTE', 'New shuttle route skips the west campus dorms',
    'The transportation office says ridership data drove the change.',
    'chris', 'reporting', 11, [
      ['source', 'Ridership data request', 'S', 'todo', 'chris'],
      ['photo', 'Shuttle stop at rush hour', 'S', 'todo', 'rosa'],
    ]],
  ['campus', 'RECRUITMENT', 'Fraternity recruitment moves to the spring',
    'The interfraternity council says the change gives first-years time to settle in.',
    'theo', 'desk', 16, [
      ['factcheck', 'Check IFC numbers', 'S', 'todo', 'dana'],
      ['edit', 'First read', 'S', 'todo', 'ben'],
    ]],
  // City
  ['city', 'OFF-CAMPUS-HOUSING', 'New off-campus tower pushes rents up on 40th Street',
    'Tenants in older buildings nearby say landlords are matching the new prices.',
    'jamie', 'reporting', 1.5, [
      ['source', 'Interview tenants', 'M', 'done', 'jamie'],
      ['photo', 'Building exterior + tenants', 'M', 'blocked', 'taylor', [],
        'No photographer confirmed. Taylor is over capacity tonight.'],
      ['factcheck', 'Check rent figures', 'M', 'todo', 'dana', [0]],
      ['edit', 'First read', 'M', 'todo', 'owen', [1, 2]],
    ]],
  ['city', 'SEPTA-CUTS', 'SEPTA weekend cuts hit student commuters',
    'Three routes that stop near campus lose Sunday service in January.',
    'jordan', 'desk', 3, [
      ['edit', 'First read', 'M', 'active', 'owen'],
      ['factcheck', 'Check route changes', 'S', 'todo', 'priya', [0]],
      ['photo', 'Riders at 30th Street Station', 'M', 'todo', null], // nobody on it yet
    ]],
  ['city', 'NOISE-ORDINANCE', 'Council delays vote on noise rules near campus',
    'The bill would move quiet hours to 10 p.m. on weeknights.',
    'jamie', 'reporting', 26, [
      ['source', 'Councilmember comment', 'S', 'active', 'jamie'],
    ]],
  ['city', 'DINER-CLOSES', 'Baltimore Avenue diner closes after 31 years',
    'Regulars packed the counter on its last morning.',
    'sofia', 'ready', 8, [
      ['photo', 'Last breakfast service', 'S', 'done', 'rosa'],
    ]],
  ['city', 'BIKE-LANES', 'Protected bike lanes are coming to Spruce Street',
    'The city expects construction to start in the spring.',
    'jordan', 'reporting', 14, [
      ['source', 'Streets department comment', 'S', 'active', 'jordan'],
      ['photo', 'Spruce St. traffic', 'S', 'todo', 'rosa'],
    ]],
  // Investigations
  ['investigations', 'LAB-SAFETY', 'Inspection records show repeated lab safety violations',
    'Records obtained by the paper list 37 violations across four buildings since 2023.',
    'elena', 'copy', 4, [
      ['source', 'Records request', 'M', 'done', 'elena'],
      ['edit', 'Line edit', 'L', 'done', 'sam', [0]],
      ['factcheck', 'Verify every record', 'L', 'active', 'priya', [1]],
    ]],
  ['investigations', 'LANDLORD-FINES', 'Landlord with the most code violations rents to 300 students',
    'City data shows unpaid fines going back six years.',
    'elena', 'reporting', 60, [
      ['source', 'City data pull', 'L', 'active', 'elena'],
    ]],
  ['investigations', 'ADMISSIONS-DATA', 'Legacy admissions fell, but not by much',
    'A Pulse analysis of five years of admissions data.',
    'chris', 'reporting', 40, [
      ['factcheck', 'Rerun the analysis', 'M', 'todo', 'priya'],
    ]],
  ['investigations', 'PARKING-TICKETS', 'Campus police wrote 40% more parking tickets this fall',
    'Most were written on two blocks next to the hospital.',
    'jordan', 'reporting', 22, [
      ['source', 'Ticket data', 'M', 'active', 'jordan'],
      ['factcheck', 'Check totals', 'S', 'todo', 'dana', [0]],
    ]],
  // Arts & Entertainment
  ['arts', 'FALL-MUSICAL', "Review: Mask and Wig's fall show leans on nostalgia",
    "Strong vocals can't save a thin second act.",
    'grace', 'desk', 5, [
      ['photo', 'Dress rehearsal', 'S', 'done', 'rosa'],
      ['edit', 'Review edit', 'S', 'active', 'nora'],
    ]],
  ['arts', 'GALLERY-OPENING', 'Student gallery opens in a former bookstore',
    'The space will host rotating shows by student artists.',
    'grace', 'reporting', 18, [
      ['photo', 'Opening night', 'M', 'todo', 'emmi'],
    ]],
  ['arts', 'FILM-FEST', 'Film festival lineup leans local',
    'Eight of the twelve features are by Philadelphia directors.',
    'chris', 'reporting', 44, [
      ['source', 'Programmer interview', 'S', 'todo', 'chris'],
    ]],
  ['arts', 'ALBUM-REVIEW', "Review: An alumni band's debut is worth the wait",
    'Ten tracks, and almost none of them skippable.',
    'grace', 'ready', 9, [
      ['edit', 'Review edit', 'S', 'done', 'nora'],
    ]],
  ['arts', 'POETRY-SLAM', 'Poetry slam returns to the Rotunda',
    'Organizers expect their biggest crowd since 2019.',
    'sofia', 'reporting', 28, [
      ['edit', 'First read', 'S', 'todo', 'nora'],
    ]],
  // Sports
  ['sports', 'HOOPS-OPENER', "Men's basketball opens with an overtime win over Lafayette",
    'Two free throws with four seconds left sealed it.',
    'noah', 'desk', 1, [
      ['photo', 'Game selects', 'M', 'active', 'taylor'],
      ['edit', 'Gamer edit', 'S', 'active', 'marcus'],
    ]],
  ['sports', 'ROWING-COACH', 'Rowing hires a former Olympian as head coach',
    'She takes over a program that finished third at nationals.',
    'noah', 'ready', 7, [
      ['factcheck', 'Check results history', 'S', 'done', 'priya'],
    ]],
  ['sports', 'FOOTBALL-FINALE', "Football's season ends with a loss at Princeton",
    'The Quakers finish 5-5 after dropping four of their last five.',
    'maya', 'reporting', 10, [
      ['photo', 'Princeton game gallery', 'M', 'todo', 'taylor'],
    ]],
  ['sports', 'CLUB-BUDGET', 'Club sports budget cut by a third',
    'Teams say they will have to raise dues or skip tournaments.',
    'maya', 'reporting', 36, [
      ['source', 'Club presidents', 'M', 'active', 'maya'],
    ]],
  ['sports', 'MILE-RECORD', 'Sophomore breaks a 40-year-old indoor mile record',
    'She ran 4:31.8 at the Penn Classic.',
    'noah', 'desk', 12, [
      ['photo', 'Finish-line shot', 'S', 'active', 'rosa'],
      ['edit', 'First read', 'S', 'todo', 'marcus'],
    ]],
];

const ARCHIVE_SLUGS: Record<string, string[]> = {
  campus: ['PROVOST-SEARCH', 'HOMECOMING', 'MEAL-PLANS', 'GSA-ELECTION', 'WIFI-OUTAGE', 'HOUSING-LOTTERY'],
  city: ['ZONING-VOTE', 'TROLLEY-REPAIRS', 'FOOD-TRUCKS', 'RENT-STRIKE', 'PARK-CLEANUP'],
  investigations: ['CONTRACTS-AUDIT', 'DORM-INSPECTIONS', 'DONOR-NAMES'],
  arts: ['JAZZ-WEEK', 'MUSEUM-NIGHT', 'IMPROV-SHOW', 'BOOK-FAIR'],
  sports: ['FIELD-HOCKEY', 'SOCCER-SEMIS', 'SWIM-OPENER', 'XC-REGIONALS', 'VOLLEYBALL'],
};

// Small deterministic PRNG so every seed run gives the same history.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const STAGE_ORDER: Stage[] = ['reporting', 'reporting', 'desk', 'ready'];

export function generateSeed(baseMs: number = Date.now()): Snapshot {
  const rand = mulberry32(4120);
  const pick = <X,>(xs: X[]) => xs[Math.floor(rand() * xs.length)];

  const stories: Story[] = [];
  const tasks: Task[] = [];
  const handoffs: Handoff[] = [];
  const activity: Activity[] = [];
  let actN = 0;
  const act = (a: Omit<Activity, 'id'>) => activity.push({ id: `a${++actN}`, ...a });

  STORIES.forEach(([deskId, slug, headline, deck, writerId, stage, hours, ts], si) => {
    const id = slug.toLowerCase();
    const deadline = baseMs + hours * HOUR;
    const editorId = DESK_EDITOR[deskId];
    stories.push({
      id, slug, headline, deck, deskId, writerId, editorId, stage,
      nextDeadline: iso(deadline),
      publishAt: iso(deadline + (stage === 'ready' ? 0 : 6 * HOUR)),
    });

    ts.forEach(([type, label, weight, status, assigneeId, deps, blockedReason], ti) => {
      const taskId = `${id}-${ti + 1}`;
      tasks.push({
        id: taskId, storyId: id, type, label, weight, status, assigneeId,
        dueAt: iso(deadline - (ts.length - ti - 1) * 0.5 * HOUR),
        dependsOn: (deps ?? []).map((d) => `${id}-${d + 1}`),
        blockedReason: blockedReason ?? null,
      });
      const assignedAt = baseMs - (2 + ((si * 7 + ti * 3) % 20)) * HOUR;
      if (assigneeId) {
        act({ at: iso(assignedAt), personId: assigneeId, kind: 'assigned', storySlug: slug, taskType: type, weight, note: label });
        if (status === 'done') {
          act({ at: iso(Math.min(baseMs - HOUR / 2, assignedAt + 3 * HOUR)), personId: assigneeId, kind: 'completed', storySlug: slug, taskType: type, weight, note: label });
        }
      }
    });

    // One earlier hand-off into the current stage, so each story has a history.
    const idx = STAGE_ORDER.indexOf(stage);
    if (idx > 0) {
      const from = STAGE_ORDER[idx - 1];
      const at = baseMs - (1 + (si % 5) * 4) * HOUR;
      const toPersonId = stage === 'desk' ? editorId : stage === 'copy' ? 'priya' : stage === 'ready' ? 'ava' : writerId;
      handoffs.push({ id: `h-seed-${id}`, storyId: id, fromStage: from, toStage: stage, toPersonId, byPersonId: editorId, at: iso(at) });
      act({ at: iso(at), personId: editorId, kind: 'handoff', storySlug: slug, taskType: null, weight: null, note: `${from} → ${stage}` });
    }
  });

  // Three weeks of past work. Production nights (Sun–Thu) are busier, and the
  // photographers get busier in the last week, which is why Taylor is overloaded now.
  const typeFor = (p: Person): TaskType =>
    p.deskId === 'multimedia' ? 'photo' : p.deskId === 'copy' ? pick<TaskType>(['factcheck', 'factcheck', 'edit']) : 'edit';
  const staff = PEOPLE.filter((p) => p.isStaff && p.id !== EIC_ID);
  for (let daysAgo = 21; daysAgo >= 1; daysAgo--) {
    const dayStart = baseMs - daysAgo * 24 * HOUR;
    const dow = new Date(dayStart).getDay(); // 0 = Sunday
    const production = dow >= 0 && dow <= 4;
    const week = daysAgo > 14 ? 0 : daysAgo > 7 ? 1 : 2;
    for (const p of staff) {
      let n = production ? 1 + Math.floor(rand() * 2.4) : Math.floor(rand() * 1.4);
      if (p.deskId === 'multimedia' && p.id !== 'emmi') n += week; // photo requests ramp up
      if (p.id === 'taylor' && week === 2 && production) n += 1;
      const pool = ARCHIVE_SLUGS[DESK_EDITOR[p.deskId] ? p.deskId : pick(Object.keys(ARCHIVE_SLUGS))];
      for (let k = 0; k < n; k++) {
        const r = rand();
        const weight: Weight = r < 0.5 ? 'S' : r < 0.85 ? 'M' : 'L';
        const type = typeFor(p);
        const slug = pick(pool);
        const at = dayStart + (10 + rand() * 11) * HOUR;
        act({ at: iso(at), personId: p.id, kind: 'assigned', storySlug: slug, taskType: type, weight, note: null });
        act({ at: iso(at + (1 + rand() * 6) * HOUR), personId: p.id, kind: 'completed', storySlug: slug, taskType: type, weight, note: null });
      }
      if (p.role.endsWith('editor') && production && rand() < 0.7) {
        act({ at: iso(dayStart + (18 + rand() * 4) * HOUR), personId: p.id, kind: 'handoff', storySlug: pick(pool), taskType: null, weight: null, note: 'copy → ready' });
      }
    }
  }
  activity.sort((a, b) => a.at.localeCompare(b.at));

  return {
    desks: DESKS,
    people: PEOPLE,
    stories,
    tasks,
    handoffs,
    activity,
    hello: 'Hello world',
  };
}
