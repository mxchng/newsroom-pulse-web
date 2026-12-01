// Shared data shapes. The Supabase tables in supabase/schema.sql use the same
// fields in snake_case.

export type Stage = 'sourcing' | 'writing' | 'editing' | 'ready';
export type Weight = 'S' | 'M' | 'L';
export type TaskType = 'photo' | 'source' | 'factcheck' | 'edit';
export type TaskStatus = 'todo' | 'active' | 'blocked' | 'done';

export const STAGES: { id: Stage; label: string; due: string }[] = [
  { id: 'sourcing', label: 'Sourcing', due: 'Sources due' },
  { id: 'writing', label: 'Writing', due: 'Draft due' },
  { id: 'editing', label: 'Editing', due: 'Edits due' },
  { id: 'ready', label: 'Ready to publish', due: 'Publishes' },
];

export const TASK_LABEL: Record<TaskType, string> = {
  photo: 'Photo',
  source: 'Source',
  factcheck: 'Fact-check',
  edit: 'Edit',
};

export interface Desk {
  id: string; // also the CSS token suffix: --desk-<id>
  name: string;
  kind: 'print' | 'support';
  sort: number;
}

export interface Person {
  id: string;
  name: string;
  role: string;
  deskId: string;
  isStaff: boolean;
  capacity: number | null; // points per production night; null for contributors
}

export interface Story {
  id: string;
  slug: string;
  headline: string;
  deck: string;
  deskId: string;
  writerId: string;
  editorId: string;
  stage: Stage;
  nextDeadline: string; // ISO
  publishAt: string; // ISO
}

export interface Task {
  id: string;
  storyId: string;
  type: TaskType;
  label: string;
  weight: Weight;
  status: TaskStatus;
  assigneeId: string;
  dueAt: string; // ISO
  dependsOn: string[];
  blockedReason: string | null;
}

export interface Handoff {
  id: string;
  storyId: string;
  fromStage: Stage;
  toStage: Stage;
  toPersonId: string | null;
  byPersonId: string;
  at: string; // ISO
}

export interface Activity {
  id: string;
  at: string; // ISO
  personId: string;
  kind: 'assigned' | 'completed' | 'handoff';
  storySlug: string;
  taskType: TaskType | null;
  weight: Weight | null;
  note: string | null;
}

export interface Snapshot {
  desks: Desk[];
  people: Person[];
  stories: Story[];
  tasks: Task[];
  handoffs: Handoff[];
  activity: Activity[];
  hello: string;
}
