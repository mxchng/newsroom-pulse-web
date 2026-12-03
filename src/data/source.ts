// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
import type { Handoff, Snapshot, Stage, Story, Task, TaskStatus } from './types';

export interface HandoffInput {
  storyId: string;
  fromStage: Stage;
  toStage: Stage;
  toPersonId: string | null;
  byPersonId: string;
}

// Everything the UI needs from a backend. Two versions: Supabase (real) and a
// browser-only demo that uses the same seed data.
export interface DataSource {
  kind: 'supabase' | 'local';
  label: string;
  load(): Promise<Snapshot>;
  handOff(input: HandoffInput): Promise<Handoff>;
  setTaskStatus(taskId: string, status: TaskStatus, byPersonId: string): Promise<void>;
  // Add or change a task (assignee, weight, links, name). Logs an "assigned"
  // activity when the assignee changes, which feeds everyone's history.
  saveTask(task: Task, byPersonId: string): Promise<void>;
  // Remove a task; tasks that waited on it stop waiting on it.
  deleteTask(taskId: string, byPersonId: string): Promise<void>;
  // Add a story with its tasks and links in one go (stage Reporting, tasks to do).
  // restore = put back a story that was just deleted, exactly as it was (Undo).
  createStory(story: Story, tasks: Task[], handoffs: Handoff[], byPersonId: string, restore: boolean): Promise<void>;
  // Take a story off the budget, with its tasks and hand-off history.
  deleteStory(storyId: string, byPersonId: string): Promise<void>;
  // Post a hand-off to the newsroom's Slack channel (Supabase + Slack only).
  postToSlack?(text: string): Promise<void>;
  subscribe(onChange: () => void): () => void;
  // Keep the demo night current after a long break (Supabase only; see
  // catch_up_clock() in supabase/schema.sql). Returns how many seconds it moved.
  catchUp?(): Promise<number>;
  reset(): Promise<void>;
}

export async function createSource(): Promise<DataSource> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (url && key) {
    const { createSupabaseSource } = await import('./supabaseSource');
    return createSupabaseSource(url, key);
  }
  const { createLocalSource } = await import('./localSource');
  return createLocalSource();
}
