import type { Handoff, Snapshot, Stage, TaskStatus } from './types';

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
  subscribe(onChange: () => void): () => void;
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
