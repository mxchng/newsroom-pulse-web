// Pure helpers shared by the views. No React in here, so they're easy to test.

import { scaleLog } from 'd3-scale';
import type { Person, Story, Task, Weight } from '../data/types';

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
