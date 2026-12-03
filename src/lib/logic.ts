// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Pure helpers shared by the views. No React in here, so they're easy to test.

import type { Person, Stage, Story, Task, TaskStatus, TaskType, Weight } from '../data/types';
import { STATUS_LABEL, TASK_LABEL } from '../data/types';

export const POINTS: Record<Weight, number> = { S: 1, M: 2, L: 3 };

// ---- Load ------------------------------------------------------------------

export type LoadState = 'ok' | 'near' | 'over';

export function loadFor(person: Person, tasks: Task[]) {
  const open = tasks.filter((t) => t.assigneeId === person.id && t.status !== 'done');
  const points = open.reduce((sum, t) => sum + POINTS[t.weight], 0);
  const capacity = person.capacity ?? 0;
  const ratio = capacity > 0 ? points / capacity : 0;
  const state: LoadState = ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok';
  return { points, capacity, ratio, state, open };
}

// ---- Deadlines & urgency -----------------------------------------------------

export type Urgency = 'now' | 'soon' | 'today' | 'later';

export const URGENCY_LABEL: Record<Urgency, string> = {
  now: 'Under 2 hours',
  soon: '2–6 hours',
  today: '6–24 hours',
  later: 'More than a day',
};

export function hoursUntil(isoTime: string, now: number) {
  return (Date.parse(isoTime) - now) / 3_600_000;
}

export function urgencyOf(hours: number): Urgency {
  if (hours < 2) return 'now';
  if (hours < 6) return 'soon';
  if (hours < 24) return 'today';
  return 'later';
}

export function formatCountdown(hours: number) {
  if (hours < 0) {
    const h = -hours;
    return h < 1 ? `${Math.round(h * 60)}m overdue` : `${Math.floor(h)}h ${Math.round((h % 1) * 60)}m overdue`;
  }
  if (hours < 1) {
    const m = Math.max(1, Math.round(hours * 60));
    return m >= 60 ? '1h' : `${m}m`; // 59.6 minutes reads as "1h", not "60m"
  }
  if (hours < 24) {
    const m = Math.round((hours % 1) * 60);
    return m === 0 || m === 60 ? `${Math.round(hours)}h` : `${Math.floor(hours)}h ${m}m`;
  }
  const d = Math.floor(hours / 24);
  const h = Math.round(hours % 24);
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function formatClock(isoTime: string) {
  return new Date(isoTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function timeAgo(isoTime: string, now: number) {
  const mins = Math.round((now - Date.parse(isoTime)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// ---- Stories ---------------------------------------------------------------

export function tasksFor(story: Story, tasks: Task[]) {
  return tasks.filter((t) => t.storyId === story.id);
}

export function isBlocked(story: Story, tasks: Task[]) {
  return tasks.some((t) => t.storyId === story.id && t.status === 'blocked');
}

export function initials(name: string) {
  return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}

// ---- Rules: stage order and task dependencies ------------------------------------
// The same checks run everywhere a story can move (dragging a budget card, dragging
// a story on the floor, the hand-off buttons) and everywhere a task can change.
//
// 1. Stage order: reporting → desk edit → copy desk → ready. A story moves forward
//    one stop at a time. Sending it back is always allowed.
// 2. Each stop needs certain tasks finished first:
//      desk edit: sourcing is done
//      copy desk: sourcing and edits are done, and nothing is blocked
//      ready:     every task is done
// 3. A task can't start or finish until the tasks it depends on are done.

const STAGE_ORDER: Stage[] = ['reporting', 'desk', 'copy', 'ready'];
const NEEDS_DONE: Record<Stage, TaskType[] | 'all'> = {
  reporting: [],
  desk: ['source'],
  copy: ['source', 'edit'],
  ready: 'all',
};
const STAGE_NAME: Record<Stage, string> = { reporting: 'Reporting', desk: 'Desk edit', copy: 'Copy desk', ready: 'Ready to publish' };

export type Check = { ok: true } | { ok: false; reason: string; short: string };

const personName = (people: Person[], id: string | null) => (id ? people.find((p) => p.id === id)?.name ?? id : 'nobody yet');

export function canHandOff(story: Story, toStage: Stage, tasks: Task[], people: Person[]): Check {
  const from = STAGE_ORDER.indexOf(story.stage);
  const to = STAGE_ORDER.indexOf(toStage);
  if (to === from) return { ok: false, reason: `${story.slug} is already at ${STAGE_NAME[toStage]}.`, short: 'It’s here now' };
  if (to < from) return { ok: true }; // sending it back is always fine
  if (to > from + 1) {
    const next = STAGE_ORDER[from + 1];
    return { ok: false, reason: `Stories move one stop at a time. ${story.slug} goes to ${STAGE_NAME[next]} next.`, short: `Next stop: ${STAGE_NAME[next]}` };
  }
  const own = tasks.filter((t) => t.storyId === story.id);
  const need = NEEDS_DONE[toStage];
  const missing = own.filter((t) => t.status !== 'done' && (need === 'all' || need.includes(t.type)));
  if (missing.length) {
    const list = missing.map((t) => `${t.label} (${personName(people, t.assigneeId)}, ${STATUS_LABEL[t.status].toLowerCase()})`).join('; ');
    const types = [...new Set(missing.map((t) => TASK_LABEL[t.type]))].join(', ');
    return { ok: false, reason: `${STAGE_NAME[toStage]} has to wait for: ${list}.`, short: `Waiting on ${types}` };
  }
  const blocked = own.find((t) => t.status === 'blocked');
  if (blocked && (toStage === 'copy' || toStage === 'ready')) {
    return { ok: false, reason: `${blocked.label} is blocked. Unblock it before ${STAGE_NAME[toStage]}.`, short: `Blocked: ${TASK_LABEL[blocked.type]}` };
  }
  return { ok: true };
}

// Tasks this one is still waiting on.
export function waitingOn(task: Task, tasks: Task[]) {
  return task.dependsOn.map((id) => tasks.find((t) => t.id === id)).filter((t): t is Task => !!t && t.status !== 'done');
}

export function canSetStatus(task: Task, to: TaskStatus, tasks: Task[]): Check {
  if (task.status === to) return { ok: false, reason: `Already ${STATUS_LABEL[to].toLowerCase()}.`, short: 'No change' };
  if ((to === 'active' || to === 'done') && !task.assigneeId) {
    return { ok: false, reason: `Nobody has ${task.label} yet. Assign someone first.`, short: 'Unassigned' };
  }
  if (to === 'active' || to === 'done') {
    const before = waitingOn(task, tasks);
    if (before.length) {
      const names = before.map((t) => t.label).join(', ');
      return { ok: false, reason: `${task.label} has to wait for: ${names}.`, short: `After ${names}` };
    }
  }
  return { ok: true };
}

// The one next step offered for a task in the story panel.
export function nextStatus(task: Task): { to: TaskStatus; label: string } {
  if (task.status === 'todo') return { to: 'active', label: 'Start' };
  if (task.status === 'active') return { to: 'done', label: 'Mark done' };
  if (task.status === 'blocked') return { to: 'active', label: 'Unblock' };
  return { to: 'active', label: 'Reopen' };
}

// ---- Building the dependency web: assigning, linking, weighing tasks -------------
// Same rules on the server (save_task() in supabase/schema.sql) and in the demo
// backend (localSource.ts), so the web can't get into a state the floor can't show.

const refuse = (reason: string, short: string): Check => ({ ok: false, reason, short });

// Sensible defaults so adding a task is one or two clicks, not a form.
export const DEFAULT_WEIGHT: Record<TaskType, Weight> = { source: 'M', photo: 'M', factcheck: 'S', edit: 'M' };
export const DEFAULT_LABEL: Record<TaskType, string> = {
  source: 'Interview a source',
  photo: 'Photo',
  factcheck: 'Fact-check figures',
  edit: 'First read',
};

// Open tasks that are waiting on this one ("blocks 2").
export function blocksOf(task: Task, tasks: Task[]) {
  return tasks.filter((t) => t.status !== 'done' && t.dependsOn.includes(task.id));
}

// Does `fromId` wait on `targetId`, directly or through other tasks?
function waitsOn(fromId: string, targetId: string, tasks: Task[], seen = new Set<string>()): boolean {
  if (fromId === targetId) return true;
  if (seen.has(fromId)) return false;
  seen.add(fromId);
  const t = tasks.find((x) => x.id === fromId);
  return !!t && t.dependsOn.some((d) => waitsOn(d, targetId, tasks, seen));
}

// Can `task` be made to wait on `dep`?
export function canLink(task: Task, dep: Task, tasks: Task[], existing = false): Check {
  if (dep.id === task.id) return refuse('A task can’t depend on itself.', 'Same task');
  if (dep.storyId !== task.storyId) return refuse('Tasks can only depend on tasks in the same story.', 'Other story');
  if (waitsOn(dep.id, task.id, tasks)) return refuse(`${dep.label} already waits on ${task.label}, so this would make a loop.`, 'Would loop');
  // A link that was already there is kept even if the task has since started.
  if (!existing && (task.status === 'active' || task.status === 'done') && dep.status !== 'done') {
    return refuse(`${task.label} has already started, so it can’t wait on ${dep.label} now.`, 'Already started');
  }
  return { ok: true };
}

// The whole task, as it would be saved: every new link must pass canLink, and no
// link may make a loop.
export function validateTask(task: Task, tasks: Task[]): string | null {
  if (!task.label.trim()) return 'Give the task a name.';
  if ((task.status === 'active' || task.status === 'done') && !task.assigneeId) return `Nobody has ${task.label} yet. Assign someone first.`;
  const prev = tasks.find((t) => t.id === task.id);
  const world = [...tasks.filter((t) => t.id !== task.id), task];
  for (const depId of task.dependsOn) {
    const dep = world.find((t) => t.id === depId);
    if (!dep) return 'It depends on a task that no longer exists.';
    const check = canLink(task, dep, world, !!prev?.dependsOn.includes(depId));
    if (!check.ok) return check.reason;
  }
  return null;
}

// ---- New stories --------------------------------------------------------------------
// Same rules as create_story() in supabase/schema.sql.

// Slugs are the short names the newsroom uses for a story: capitals and dashes.
export function slugify(text: string, maxWords = 3) {
  return text.toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
    .slice(0, maxWords).join('-').slice(0, 30).replace(/-+$/, '');
}
export const SLUG_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
export const storyIdFor = (slug: string) => slug.toLowerCase();

// The story and its tasks, as they would be saved. Returns what's wrong, or null.
export function validateStory(story: Story, storyTasks: Task[], stories: Story[], people: Person[], printDeskIds: string[]): string | null {
  if (!SLUG_RE.test(story.slug)) return 'A slug is 2 to 30 capital letters, numbers or dashes, like CITY-BUDGET.';
  if (stories.some((s) => s.id === story.id || s.slug.toUpperCase() === story.slug.toUpperCase())) return `There’s already a story slugged ${story.slug}.`;
  if (!story.headline.trim()) return 'Give the story a headline.';
  if (!printDeskIds.includes(story.deskId)) return 'Pick one of the print desks.';
  if (!people.some((p) => p.id === story.writerId)) return 'Pick who is writing it.';
  if (!people.some((p) => p.id === story.editorId)) return 'Pick who is editing it.';
  if (Number.isNaN(Date.parse(story.nextDeadline))) return 'Pick when the draft is due.';
  for (const t of storyTasks) {
    const problem = validateTask(t, storyTasks);
    if (problem) return problem;
  }
  return null;
}

// Who to offer to write or edit a story on a desk: that desk's people first.
export function suggestStoryPeople(job: 'writer' | 'editor', deskId: string, people: Person[], tasks: Task[]) {
  const fits = (p: Person) => job === 'writer'
    ? p.deskId === deskId && !p.isStaff
    : (p.deskId === deskId && p.isStaff) || p.deskId === 'masthead';
  const byLoad = (a: Person, b: Person) => loadFor(a, tasks).ratio - loadFor(b, tasks).ratio || a.name.localeCompare(b.name);
  const others = (p: Person) => job === 'writer' ? p.deskId !== 'masthead' : p.isStaff;
  return {
    suggested: people.filter(fits).sort(byLoad),
    others: people.filter((p) => !fits(p) && others(p)).sort(byLoad),
  };
}

// person = null unassigns the task: nobody has it, and its desk sees it under "Needs someone".
export function canAssign(task: Task, person: Person | null): Check {
  if (task.status === 'done') return refuse(`${task.label} is already done.`, 'Done');
  if (!person) return task.assigneeId ? { ok: true } : refuse(`Nobody has ${task.label} yet.`, 'Unassigned');
  if (task.assigneeId === person.id) return refuse(`${person.name} already has this task.`, 'Has it');
  return { ok: true };
}

// Load if a task of this weight were added: for the preview segment.
export function loadWith(person: Person, tasks: Task[], weight: Weight) {
  const now = loadFor(person, tasks);
  const points = now.points + POINTS[weight];
  const ratio = now.capacity > 0 ? points / now.capacity : 0;
  const state: LoadState = ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok';
  return { ...now, after: points, afterRatio: ratio, afterState: state };
}

// Who to offer for a task: the people whose job it is, least loaded first, then
// everyone else who has a capacity.
export function suggestAssignees(type: TaskType, story: Story, people: Person[], tasks: Task[]) {
  const withLoad = people.filter((p) => p.capacity != null);
  const fits = (p: Person) => {
    if (type === 'photo') return p.deskId === 'multimedia';
    if (type === 'source') return p.id === story.writerId || (!p.isStaff && p.deskId === story.deskId);
    if (type === 'edit') return p.id === story.editorId || p.role === 'Managing editor' || (p.isStaff && p.deskId === story.deskId);
    return p.deskId === 'copy' || p.id === story.editorId; // fact-check
  };
  const byLoad = (a: Person, b: Person) => loadFor(a, tasks).ratio - loadFor(b, tasks).ratio || a.name.localeCompare(b.name);
  return {
    suggested: withLoad.filter(fits).sort(byLoad),
    others: withLoad.filter((p) => !fits(p)).sort(byLoad),
  };
}

// The desk an unassigned task waits on, so it shows up in that desk's Requests:
// photos go to the photo desk, fact-checks to the copy desk, sourcing and edits
// to the story's own desk.
export function deskForTask(task: Task, story: Story | undefined): string | null {
  if (task.type === 'photo') return 'multimedia';
  if (task.type === 'factcheck') return 'copy';
  return story?.deskId ?? null;
}

// ---- Who is looking ------------------------------------------------------------------
// masthead: EIC and managing editor see the whole floor.
// desk:     desk heads (desk editors, photo editor, copy chief) see their desk first,
//           with the work coming in to their people from other desks.
// staff:    reporters, photographers, copy editors start from their own work.
export type ViewRole = 'masthead' | 'desk' | 'staff';
export function roleOf(p: Person | undefined): ViewRole {
  if (!p || p.role === 'Editor-in-chief' || p.role === 'Managing editor') return 'masthead';
  if (p.isStaff && p.role !== 'Photographer' && p.role !== 'Copy editor') return 'desk';
  return 'staff';
}

// Who has the story when it sits in a stage (where it is on the floor).
export function ownerForStage(story: Story, stage: Story['stage'], people: Person[]) {
  if (stage === 'reporting') return story.writerId;
  if (stage === 'desk') return story.editorId;
  if (stage === 'copy') return people.find((p) => p.role === 'Copy chief')?.id ?? story.editorId;
  return people.find((p) => p.role === 'Managing editor')?.id ?? story.editorId;
}

// Points per week for the last 3 weeks (oldest first), for the history strip.
export function weeklyPoints(personId: string, activity: { at: string; personId: string; kind: string; weight: Weight | null }[], now: number) {
  const weeks = [0, 0, 0];
  for (const a of activity) {
    if (a.personId !== personId || a.kind !== 'assigned' || !a.weight) continue;
    const daysAgo = (now - Date.parse(a.at)) / 86_400_000;
    if (daysAgo < 0 || daysAgo >= 21) continue;
    weeks[2 - Math.floor(daysAgo / 7)] += POINTS[a.weight];
  }
  return weeks;
}
