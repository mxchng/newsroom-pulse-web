// Pure helpers shared by the views. No React in here, so they're easy to test.

import { scaleLog } from 'd3-scale';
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
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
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

// Bubble radius: bigger the closer the next deadline is. A log scale keeps the
// difference between "1 hour" and "6 hours" visible, which matters more on a
// production night than "2 days" vs "3 days". Anything overdue gets the max.
export const R_MIN = 14;
export const R_MAX = 42;
const radiusScale = scaleLog().domain([1, 49]).range([R_MAX, R_MIN]).clamp(true);

export function bubbleRadius(hours: number) {
  return radiusScale(Math.max(0, hours) + 1);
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

const personName = (people: Person[], id: string) => people.find((p) => p.id === id)?.name ?? id;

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
