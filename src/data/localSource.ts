// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Demo backend: keeps the seed data in this browser's localStorage so the app
// works with no Supabase project. Hand-offs are saved the same way, and other
// tabs on the same browser pick them up through the `storage` event.

import { validateStory, validateTask } from '../lib/logic';
import { generateSeed } from './seed';
import type { DataSource, HandoffInput } from './source';
import type { Handoff, Snapshot, Story, Task, TaskStatus } from './types';

const KEY = 'newsroom-pulse-demo-v4';
const MAX_AGE_MS = 8 * 3600_000; // re-seed so deadlines always look like "tonight"

interface Stored { baseMs: number; snap: Snapshot }

let memory: Stored | null = null; // fallback when storage is blocked

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Stored;
  } catch { /* storage blocked or bad JSON */ }
  return memory;
}

function write(s: Stored) {
  memory = s;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

function fresh(): Stored {
  const baseMs = Date.now();
  const s = { baseMs, snap: generateSeed(baseMs) };
  write(s);
  return s;
}

function current(): Stored {
  const s = read();
  if (!s || Date.now() - s.baseMs > MAX_AGE_MS) return fresh();
  return s;
}

function newId() {
  try { return crypto.randomUUID(); } catch { return `h-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
}

export function createLocalSource(): DataSource {
  return {
    kind: 'local',
    label: 'Demo data',
    async load() {
      return structuredClone(current().snap);
    },
    async handOff(input: HandoffInput) {
      const s = current();
      const story = s.snap.stories.find((x) => x.id === input.storyId);
      if (!story) throw new Error(`Story ${input.storyId} not found`);
      const h: Handoff = {
        id: newId(),
        storyId: input.storyId,
        fromStage: story.stage,
        toStage: input.toStage,
        toPersonId: input.toPersonId,
        byPersonId: input.byPersonId,
        at: new Date().toISOString(),
      };
      story.stage = input.toStage;
      s.snap.handoffs.unshift(h);
      s.snap.activity.push({
        id: `a-${h.id}`, at: h.at, personId: input.byPersonId, kind: 'handoff',
        storySlug: story.slug, taskType: null, weight: null, note: `${h.fromStage} → ${h.toStage}`,
      });
      write(s);
      return h;
    },
    async setTaskStatus(taskId: string, status: TaskStatus, byPersonId: string) {
      const s = current();
      const task = s.snap.tasks.find((t) => t.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      // Same rule as set_task_status() in schema.sql.
      const before = task.dependsOn.map((id) => s.snap.tasks.find((t) => t.id === id)).filter((t) => t && t.status !== 'done');
      if ((status === 'active' || status === 'done') && !task.assigneeId) {
        throw new Error(`Nobody has ${task.label} yet. Assign someone first.`);
      }
      if ((status === 'active' || status === 'done') && before.length) {
        throw new Error(`${task.label} is waiting on ${before.map((t) => t!.label).join(', ')}`);
      }
      task.status = status;
      if (status !== 'blocked') task.blockedReason = null;
      if (status === 'done' && task.assigneeId) {
        const story = s.snap.stories.find((x) => x.id === task.storyId);
        s.snap.activity.push({
          id: `a-${newId()}`, at: new Date().toISOString(), personId: task.assigneeId, kind: 'completed',
          storySlug: story?.slug ?? task.storyId, taskType: task.type, weight: task.weight, note: `marked done by ${byPersonId}`,
        });
      }
      write(s);
    },
    async saveTask(task: Task, byPersonId: string) {
      const s = current();
      if (!s.snap.stories.some((x) => x.id === task.storyId)) throw new Error(`Story ${task.storyId} not found`);
      // Same checks as save_task() in schema.sql.
      const problem = validateTask(task, s.snap.tasks);
      if (problem) throw new Error(problem);
      const i = s.snap.tasks.findIndex((t) => t.id === task.id);
      const prev = i >= 0 ? s.snap.tasks[i] : null;
      if (i >= 0) s.snap.tasks[i] = { ...task };
      else s.snap.tasks.push({ ...task });
      if (task.assigneeId && (!prev || prev.assigneeId !== task.assigneeId)) {
        const story = s.snap.stories.find((x) => x.id === task.storyId);
        s.snap.activity.push({
          id: `a-${newId()}`, at: new Date().toISOString(), personId: task.assigneeId, kind: 'assigned',
          storySlug: story?.slug ?? task.storyId, taskType: task.type, weight: task.weight, note: `${task.label} · assigned by ${byPersonId}`,
        });
      }
      write(s);
    },
    async deleteTask(taskId: string) {
      const s = current();
      s.snap.tasks = s.snap.tasks
        .filter((t) => t.id !== taskId)
        .map((t) => (t.dependsOn.includes(taskId) ? { ...t, dependsOn: t.dependsOn.filter((d) => d !== taskId) } : t));
      write(s);
    },
    async createStory(story: Story, tasks: Task[], handoffs: Handoff[], byPersonId: string, restore: boolean) {
      const s = current();
      // Same checks as create_story() in schema.sql.
      const print = s.snap.desks.filter((d) => d.kind === 'print').map((d) => d.id);
      const problem = validateStory(story, tasks, s.snap.stories, s.snap.people, print);
      if (problem) throw new Error(problem);
      s.snap.stories.push({ ...story, stage: restore ? story.stage : 'reporting' });
      s.snap.tasks.push(...tasks.map((t) => ({ ...t, storyId: story.id, ...(restore ? {} : { status: 'todo' as const, blockedReason: null }) })));
      if (restore) s.snap.handoffs.push(...handoffs);
      else {
        for (const t of tasks) {
          if (!t.assigneeId) continue;
          s.snap.activity.push({
            id: `a-${newId()}`, at: new Date().toISOString(), personId: t.assigneeId, kind: 'assigned',
            storySlug: story.slug, taskType: t.type, weight: t.weight, note: `${t.label} · assigned by ${byPersonId}`,
          });
        }
      }
      write(s);
    },
    async deleteStory(storyId: string) {
      const s = current();
      s.snap.stories = s.snap.stories.filter((x) => x.id !== storyId);
      s.snap.tasks = s.snap.tasks.filter((t) => t.storyId !== storyId);
      s.snap.handoffs = s.snap.handoffs.filter((h) => h.storyId !== storyId);
      write(s);
    },
    subscribe(onChange) {
      const handler = (e: StorageEvent) => { if (e.key === KEY) onChange(); };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
    async reset() {
      fresh();
    },
  };
}
