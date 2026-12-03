// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Real backend: Supabase (hosted Postgres). Tables and the hand_off() function
// are in supabase/schema.sql. Reads go straight to the tables; the only write
// (a hand-off) goes through hand_off() so the stage change and the hand-off
// record are saved together.

import { createClient } from '@supabase/supabase-js';
import type { DataSource, HandoffInput } from './source';
import type { Activity, Desk, Handoff, Person, Snapshot, Story, Task, TaskStatus } from './types';

const taskRow = (t: Task) => ({
  id: t.id, story_id: t.storyId, type: t.type, label: t.label, weight: t.weight,
  status: t.status, assignee_id: t.assigneeId, due_at: t.dueAt, depends_on: t.dependsOn,
  blocked_reason: t.blockedReason,
});

// Slack posting is on only when the Edge Function is deployed (see README).
const SLACK_CHANNEL = import.meta.env.VITE_SLACK_CHANNEL as string | undefined;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const toDesk = (r: Row): Desk => ({ id: r.id, name: r.name, kind: r.kind, sort: r.sort });
const toPerson = (r: Row): Person => ({
  id: r.id, name: r.name, role: r.role, deskId: r.desk_id, isStaff: r.is_staff, capacity: r.capacity,
});
const toStory = (r: Row): Story => ({
  id: r.id, slug: r.slug, headline: r.headline, deck: r.deck ?? '', deskId: r.desk_id,
  writerId: r.writer_id, editorId: r.editor_id, stage: r.stage,
  nextDeadline: r.next_deadline, publishAt: r.publish_at,
});
const toTask = (r: Row): Task => ({
  id: r.id, storyId: r.story_id, type: r.type, label: r.label, weight: r.weight, status: r.status,
  assigneeId: r.assignee_id, dueAt: r.due_at, dependsOn: r.depends_on ?? [], blockedReason: r.blocked_reason,
});
const toHandoff = (r: Row): Handoff => ({
  id: r.id, storyId: r.story_id, fromStage: r.from_stage, toStage: r.to_stage,
  toPersonId: r.to_person_id, byPersonId: r.by_person_id, at: r.created_at,
});
const toActivity = (r: Row): Activity => ({
  id: String(r.id), at: r.at, personId: r.person_id, kind: r.kind, storySlug: r.story_slug,
  taskType: r.task_type, weight: r.weight, note: r.note,
});

export function createSupabaseSource(url: string, anonKey: string): DataSource {
  const db = createClient(url, anonKey);

  return {
    kind: 'supabase',
    label: 'Live · Supabase',

    async load(): Promise<Snapshot> {
      const since = new Date(Date.now() - 22 * 86_400_000).toISOString();
      const [desks, people, stories, tasks, handoffs, activity, hello] = await Promise.all([
        db.from('desks').select('*').order('sort'),
        db.from('people').select('*'),
        db.from('stories').select('*'),
        db.from('tasks').select('*'),
        db.from('handoffs').select('*').order('created_at', { ascending: false }).limit(500),
        db.from('activity').select('*').gte('at', since).order('at').limit(1000),
        db.from('app_meta').select('value').eq('key', 'hello').maybeSingle(),
      ]);
      for (const r of [desks, people, stories, tasks, handoffs, activity, hello]) {
        if (r.error) throw new Error(r.error.message);
      }
      return {
        desks: (desks.data ?? []).map(toDesk),
        people: (people.data ?? []).map(toPerson),
        stories: (stories.data ?? []).map(toStory),
        tasks: (tasks.data ?? []).map(toTask),
        handoffs: (handoffs.data ?? []).map(toHandoff),
        activity: (activity.data ?? []).map(toActivity),
        hello: (hello.data as Row | null)?.value ?? '(no hello row yet, run npm run seed)',
      };
    },

    async handOff(input: HandoffInput) {
      const { data, error } = await db.rpc('hand_off', {
        p_story_id: input.storyId,
        p_to_stage: input.toStage,
        p_to_person: input.toPersonId,
        p_by: input.byPersonId,
      });
      if (error) throw new Error(error.message);
      return toHandoff(data as Row);
    },

    async setTaskStatus(taskId: string, status: TaskStatus, byPersonId: string) {
      const { error } = await db.rpc('set_task_status', { p_task_id: taskId, p_status: status, p_by: byPersonId });
      if (error) throw new Error(error.message);
    },

    async saveTask(task: Task, byPersonId: string) {
      const { error } = await db.rpc('save_task', {
        p_task: taskRow(task),
        p_by: byPersonId,
      });
      if (error) throw new Error(error.message);
    },

    async deleteTask(taskId: string, byPersonId: string) {
      const { error } = await db.rpc('delete_task', { p_task_id: taskId, p_by: byPersonId });
      if (error) throw new Error(error.message);
    },

    async createStory(story: Story, tasks: Task[], handoffs: Handoff[], byPersonId: string, restore: boolean) {
      const { error } = await db.rpc('create_story', {
        p_story: {
          id: story.id, slug: story.slug, headline: story.headline, deck: story.deck, desk_id: story.deskId,
          writer_id: story.writerId, editor_id: story.editorId, stage: story.stage,
          next_deadline: story.nextDeadline, publish_at: story.publishAt,
        },
        p_tasks: tasks.map(taskRow),
        p_handoffs: handoffs.map((h) => ({
          id: h.id, from_stage: h.fromStage, to_stage: h.toStage, to_person_id: h.toPersonId,
          by_person_id: h.byPersonId, created_at: h.at,
        })),
        p_by: byPersonId,
        p_restore: restore,
      });
      if (error) throw new Error(error.message);
    },

    async deleteStory(storyId: string, byPersonId: string) {
      const { error } = await db.rpc('delete_story', { p_story_id: storyId, p_by: byPersonId });
      if (error) throw new Error(error.message);
    },

    ...(SLACK_CHANNEL ? {
      async postToSlack(text: string) {
        const { error } = await db.functions.invoke('post-handoff', { body: { text } });
        if (error) throw new Error(error.message);
      },
    } : {}),

    subscribe(onChange) {
      const channel = db
        .channel('newsroom-pulse')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'handoffs' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity' }, () => onChange())
        .subscribe();
      return () => { void db.removeChannel(channel); };
    },

    async catchUp() {
      const { data, error } = await db.rpc('catch_up_clock');
      if (error) throw new Error(error.message);
      return Number(data) || 0;
    },

    // Wipes the shared database and reloads tonight's seed (reset_demo() is
    // defined in supabase/seed.sql). Everyone connected sees the reset.
    async reset() {
      const { error } = await db.rpc('reset_demo');
      if (error) throw new Error(error.message);
    },
  };
}
