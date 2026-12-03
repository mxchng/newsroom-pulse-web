// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { canAssign, canHandOff, canSetStatus, ownerForStage, storyIdFor, validateStory, validateTask } from '../lib/logic';
import { EIC_ID } from './seed';
import { createSource, type DataSource } from './source';
import type { Activity, Handoff, Snapshot, Stage, Story, Task, TaskStatus, TaskType, Weight } from './types';
import { STAGES } from './types';

// Demo logins: who the app is "signed in" as on this device. Kept per browser, so a
// laptop can be the photo editor while a phone is the photographer. Open the app
// with ?as=taylor to pick one from a link.
export const DEMO_VIEWERS = ['lena', 'ava', 'emmi', 'owen', 'priya', 'taylor', 'rosa', 'jamie'];
const VIEWER_KEY = 'newsroom-pulse-viewer';
function initialViewer() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('as');
    if (fromUrl) { localStorage.setItem(VIEWER_KEY, fromUrl); return fromUrl; }
    return localStorage.getItem(VIEWER_KEY) ?? EIC_ID;
  } catch {
    return EIC_ID;
  }
}

export interface NewTaskInput { storyId: string; type: TaskType; label: string; weight: Weight; assigneeId: string | null; dependsOn: string[] }
// A new story as the form has it. Task ids are the form's own; dependsOn uses them.
export interface NewStoryInput {
  slug: string; headline: string; deck: string; deskId: string; writerId: string; editorId: string;
  nextDeadline: string; // ISO
  tasks: { id: string; type: TaskType; label: string; weight: Weight; assigneeId: string | null; dependsOn: string[] }[];
}
// Everything a deleted story had, so Undo can put it back exactly.
export interface RemovedStory { story: Story; tasks: Task[]; handoffs: Handoff[] }
export interface SlackNotice { id: number; ok: boolean; text: string }

interface StoreValue {
  snap: Snapshot | null;
  error: string | null;
  now: number;
  source: { kind: DataSource['kind']; label: string } | null;
  viewerId: string;
  setViewer(id: string): void;
  handOff(storyId: string, toStage: Stage): Promise<Handoff | null>;
  setTaskStatus(taskId: string, status: TaskStatus): Promise<void>;
  // Building the dependency web. Each returns what's needed to undo it.
  assignTask(taskId: string, personId: string | null): Promise<Task>; // the task before; null = unassign
  editTask(taskId: string, patch: Partial<Pick<Task, 'weight' | 'dependsOn' | 'label' | 'status' | 'blockedReason'>>): Promise<Task>;
  addTask(input: NewTaskInput): Promise<Task>;
  removeTask(taskId: string): Promise<Task[]>; // the removed task, then the tasks that waited on it
  restoreTasks(tasks: Task[]): Promise<void>;
  // Adding and removing stories (editors).
  addStory(input: NewStoryInput): Promise<Story>;
  removeStory(storyId: string): Promise<RemovedStory | null>;
  restoreStory(removed: RemovedStory): Promise<void>;
  // Slack: posting hand-offs to the newsroom channel (Supabase + Slack only).
  slack: { channel: string | null; on: boolean; setOn(on: boolean): void; notice: SlackNotice | null };
  reset(): Promise<void>;
}

// A move or status change the rules don't allow (shown to the person as-is).
export class RuleError extends Error {}

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snap, setSnapState] = useState<Snapshot | null>(null);
  // The latest snapshot, for callbacks that run later: the Undo button in a toast
  // keeps the handOff / setTaskStatus from the render it was made in, so they must
  // not read a stale `snap`.
  const snapRef = useRef<Snapshot | null>(null);
  const setSnap = useCallback((next: Snapshot | null | ((cur: Snapshot | null) => Snapshot | null)) => {
    const value = typeof next === 'function' ? next(snapRef.current) : next;
    snapRef.current = value;
    setSnapState(value);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sourceRef = useRef<DataSource | null>(null);
  const [sourceInfo, setSourceInfo] = useState<StoreValue['source']>(null);
  const [viewerId, setViewerId] = useState(initialViewer);
  const viewerRef = useRef(viewerId);
  const setViewer = useCallback((id: string) => {
    viewerRef.current = id;
    setViewerId(id);
    try { localStorage.setItem(VIEWER_KEY, id); } catch { /* ignore */ }
  }, []);
  const slackChannel = (import.meta.env.VITE_SLACK_CHANNEL as string | undefined) ?? null;
  const [slackOn, setSlackOn] = useState(true);
  const slackOnRef = useRef(slackOn);
  slackOnRef.current = slackOn;
  const [slackNotice, setSlackNotice] = useState<SlackNotice | null>(null);

  const reload = useCallback(async () => {
    const src = sourceRef.current;
    if (!src) return;
    try {
      setSnap(await src.load());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    createSource().then((src) => {
      if (cancelled) return;
      sourceRef.current = src;
      setSourceInfo({ kind: src.kind, label: src.label });
      // Bring the night up to date first (no-op unless it's been idle for an hour),
      // then load. If catching up fails, load anyway.
      void (src.catchUp?.() ?? Promise.resolve(0)).catch(() => 0).then(() => reload());
      // Live updates: refetch shortly after any change (several rows can change at once).
      unsubscribe = src.subscribe(() => {
        clearTimeout(timer);
        timer = setTimeout(() => void reload(), 150);
      });
    }).catch((e) => setError(String(e)));
    return () => { cancelled = true; unsubscribe(); clearTimeout(timer); };
  }, [reload]);

  // While the app is on screen, tell the database every 5 minutes so it knows the
  // night is still going; coming back to the tab after a long break catches up.
  useEffect(() => {
    const beat = () => {
      const src = sourceRef.current;
      if (!src?.catchUp || document.visibilityState !== 'visible') return;
      src.catchUp().then((moved) => { if (moved > 0) void reload(); }).catch(() => {});
    };
    const id = setInterval(beat, 5 * 60_000);
    document.addEventListener('visibilitychange', beat);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', beat); };
  }, [reload]);

  // The clock drives the countdowns, so tick every 30 seconds.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const handOff = useCallback(async (storyId: string, toStage: Stage) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return null;
    const story = snap.stories.find((s) => s.id === storyId);
    if (!story || story.stage === toStage) return null;
    // Stage order + task dependencies (lib/logic.ts). Every way of moving a story
    // ends up here, so the rule can't be skipped from one place but not another.
    const check = canHandOff(story, toStage, snap.tasks, snap.people);
    if (!check.ok) throw new RuleError(check.reason);
    const toPersonId = ownerForStage(story, toStage, snap.people);
    const before = snap;
    const optimistic: Handoff = {
      id: `pending-${Date.now()}`, storyId, fromStage: story.stage, toStage, toPersonId, byPersonId: viewerRef.current,
      at: new Date().toISOString(),
    };
    // Move the page right away; put it back if the save fails.
    setSnap({
      ...snap,
      stories: snap.stories.map((s) => (s.id === storyId ? { ...s, stage: toStage } : s)),
      handoffs: [optimistic, ...snap.handoffs],
    });
    try {
      const saved = await src.handOff({ storyId, fromStage: story.stage, toStage, toPersonId, byPersonId: viewerRef.current });
      setSnap((cur) => cur && { ...cur, handoffs: cur.handoffs.map((h) => (h.id === optimistic.id ? saved : h)) });
      // Also post it in the newsroom's Slack channel, where hand-offs already happen.
      if (src.postToSlack && slackOnRef.current) {
        const name = (id: string | null) => snap.people.find((p) => p.id === id)?.name;
        const label = (st: Stage) => STAGES.find((x) => x.id === st)?.label ?? st;
        const text = `${story.slug}: ${label(story.stage)} → ${label(toStage)}${toPersonId ? ` (${name(toPersonId)})` : ''} · moved by ${name(viewerRef.current) ?? viewerRef.current} in Newsroom Pulse`;
        src.postToSlack(text)
          .then(() => setSlackNotice({ id: Date.now(), ok: true, text: `Posted in ${slackChannel}.` }))
          .catch((e) => setSlackNotice({ id: Date.now(), ok: false, text: `Couldn't post to Slack: ${e instanceof Error ? e.message : e}` }));
      }
      return saved;
    } catch (e) {
      setSnap(before);
      throw e;
    }
  }, [setSnap]);

  const setTaskStatus = useCallback(async (taskId: string, status: TaskStatus) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return;
    const task = snap.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const check = canSetStatus(task, status, snap.tasks);
    if (!check.ok) throw new RuleError(check.reason);
    const before = snap;
    setSnap({
      ...snap,
      tasks: snap.tasks.map((t) => (t.id === taskId ? { ...t, status, blockedReason: status === 'blocked' ? t.blockedReason : null } : t)),
    });
    try {
      await src.setTaskStatus(taskId, status, viewerRef.current);
    } catch (e) {
      setSnap(before);
      throw e;
    }
  }, [setSnap]);

  // Save one task (new or changed). Checks the linking rules first, updates the
  // screen right away, and puts it back if the save fails.
  const putTask = useCallback(async (next: Task, check = true) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return;
    if (check) {
      const problem = validateTask(next, snap.tasks);
      if (problem) throw new RuleError(problem);
    }
    const prev = snap.tasks.find((t) => t.id === next.id);
    const story = snap.stories.find((s) => s.id === next.storyId);
    const assigned: Activity[] = next.assigneeId && (!prev || prev.assigneeId !== next.assigneeId) ? [{
      id: `pending-${Date.now()}`, at: new Date().toISOString(), personId: next.assigneeId, kind: 'assigned',
      storySlug: story?.slug ?? next.storyId, taskType: next.type, weight: next.weight, note: next.label,
    }] : [];
    const before = snap;
    setSnap({
      ...snap,
      tasks: prev ? snap.tasks.map((t) => (t.id === next.id ? next : t)) : [...snap.tasks, next],
      activity: [...snap.activity, ...assigned],
    });
    try {
      await src.saveTask(next, viewerRef.current);
    } catch (e) {
      setSnap(before);
      throw e;
    }
  }, [setSnap]);

  const findTask = (taskId: string) => {
    const task = snapRef.current?.tasks.find((t) => t.id === taskId);
    if (!task) throw new RuleError('That task no longer exists.');
    return task;
  };

  // A new assignee has to accept it, so it goes back to "to do". personId = null
  // unassigns it: nobody has it, and it shows under "Needs someone" for its desk.
  const assignTask = useCallback(async (taskId: string, personId: string | null) => {
    const task = findTask(taskId);
    const person = personId ? snapRef.current?.people.find((p) => p.id === personId) ?? null : null;
    if (personId && !person) throw new RuleError('That person isn’t on tonight’s staff.');
    const check = canAssign(task, person);
    if (!check.ok) throw new RuleError(check.reason);
    await putTask({ ...task, assigneeId: personId, status: 'todo', blockedReason: null });
    return task;
  }, [putTask]);

  const editTask = useCallback(async (taskId: string, patch: Partial<Pick<Task, 'weight' | 'dependsOn' | 'label' | 'status' | 'blockedReason'>>) => {
    const task = findTask(taskId);
    await putTask({ ...task, ...patch });
    return task;
  }, [putTask]);

  const addTask = useCallback(async (input: NewTaskInput) => {
    const story = snapRef.current?.stories.find((s) => s.id === input.storyId);
    if (!story) throw new RuleError('That story no longer exists.');
    const id = `${input.storyId}-${Date.now().toString(36)}`;
    const task: Task = {
      id, storyId: input.storyId, type: input.type, label: input.label.trim(), weight: input.weight,
      status: 'todo', assigneeId: input.assigneeId, dueAt: story.nextDeadline, dependsOn: input.dependsOn, blockedReason: null,
    };
    await putTask(task);
    return task;
  }, [putTask]);

  const removeTask = useCallback(async (taskId: string) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return [];
    const task = findTask(taskId);
    const waiting = snap.tasks.filter((t) => t.dependsOn.includes(taskId));
    const before = snap;
    setSnap({
      ...snap,
      tasks: snap.tasks
        .filter((t) => t.id !== taskId)
        .map((t) => (t.dependsOn.includes(taskId) ? { ...t, dependsOn: t.dependsOn.filter((d) => d !== taskId) } : t)),
    });
    try {
      await src.deleteTask(taskId, viewerRef.current);
    } catch (e) {
      setSnap(before);
      throw e;
    }
    return [task, ...waiting];
  }, [setSnap]);

  // Undo: put tasks back exactly as they were (no rule checks: it was a valid state).
  const restoreTasks = useCallback(async (tasks: Task[]) => {
    for (const t of tasks) await putTask(t, false);
  }, [putTask]);

  // Build the story and its tasks the way they'll be saved: stage Reporting, every
  // task "to do", due dates spaced half an hour apart up to the story's deadline
  // (like the seed), publishing 6 hours after the draft is due.
  const addStory = useCallback(async (input: NewStoryInput) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) throw new RuleError('Still loading.');
    const slug = input.slug.trim().toUpperCase();
    const id = storyIdFor(slug);
    const deadline = Date.parse(input.nextDeadline);
    const story: Story = {
      id, slug, headline: input.headline.trim(), deck: input.deck.trim(), deskId: input.deskId,
      writerId: input.writerId, editorId: input.editorId, stage: 'reporting',
      nextDeadline: new Date(deadline).toISOString(), publishAt: new Date(deadline + 6 * 3600_000).toISOString(),
    };
    const newId = new Map(input.tasks.map((t, i) => [t.id, `${id}-${i + 1}`]));
    const n = input.tasks.length;
    const tasks: Task[] = input.tasks.map((t, i) => ({
      id: newId.get(t.id)!, storyId: id, type: t.type, label: t.label.trim(), weight: t.weight, status: 'todo',
      assigneeId: t.assigneeId, dueAt: new Date(deadline - (n - i - 1) * 1800_000).toISOString(),
      dependsOn: t.dependsOn.map((d) => newId.get(d)).filter((d): d is string => !!d), blockedReason: null,
    }));
    const print = snap.desks.filter((d) => d.kind === 'print').map((d) => d.id);
    const problem = validateStory(story, tasks, snap.stories, snap.people, print);
    if (problem) throw new RuleError(problem);
    const at = new Date().toISOString();
    const assigned: Activity[] = tasks.filter((t) => t.assigneeId).map((t) => ({
      id: `pending-${t.id}`, at, personId: t.assigneeId!, kind: 'assigned', storySlug: slug, taskType: t.type, weight: t.weight, note: t.label,
    }));
    const before = snap;
    setSnap({ ...snap, stories: [...snap.stories, story], tasks: [...snap.tasks, ...tasks], activity: [...snap.activity, ...assigned] });
    try {
      await src.createStory(story, tasks, [], viewerRef.current, false);
    } catch (e) {
      setSnap(before);
      throw e;
    }
    return story;
  }, [setSnap]);

  const removeStory = useCallback(async (storyId: string) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return null;
    const story = snap.stories.find((s) => s.id === storyId);
    if (!story) throw new RuleError('That story no longer exists.');
    const removed: RemovedStory = {
      story,
      tasks: snap.tasks.filter((t) => t.storyId === storyId),
      handoffs: snap.handoffs.filter((h) => h.storyId === storyId && !h.id.startsWith('pending-')),
    };
    const before = snap;
    setSnap({
      ...snap,
      stories: snap.stories.filter((s) => s.id !== storyId),
      tasks: snap.tasks.filter((t) => t.storyId !== storyId),
      handoffs: snap.handoffs.filter((h) => h.storyId !== storyId),
    });
    try {
      await src.deleteStory(storyId, viewerRef.current);
    } catch (e) {
      setSnap(before);
      throw e;
    }
    return removed;
  }, [setSnap]);

  // Undo a delete: the story comes back where it was, with its tasks and history.
  const restoreStory = useCallback(async ({ story, tasks, handoffs }: RemovedStory) => {
    const src = sourceRef.current;
    const snap = snapRef.current;
    if (!src || !snap) return;
    if (snap.stories.some((s) => s.id === story.id)) return;
    const before = snap;
    setSnap({ ...snap, stories: [...snap.stories, story], tasks: [...snap.tasks, ...tasks], handoffs: [...handoffs, ...snap.handoffs] });
    try {
      await src.createStory(story, tasks, handoffs, viewerRef.current, true);
    } catch (e) {
      setSnap(before);
      throw e;
    }
  }, [setSnap]);

  const reset = useCallback(async () => {
    await sourceRef.current?.reset();
    await reload();
  }, [reload]);

  return (
    <StoreContext.Provider value={{
      snap, error, now, source: sourceInfo, viewerId, setViewer, handOff, setTaskStatus,
      assignTask, editTask, addTask, removeTask, restoreTasks, addStory, removeStory, restoreStory,
      slack: { channel: sourceInfo?.kind === 'supabase' ? slackChannel : null, on: slackOn, setOn: setSlackOn, notice: slackNotice },
      reset,
    }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside <StoreProvider>');
  return v;
}
