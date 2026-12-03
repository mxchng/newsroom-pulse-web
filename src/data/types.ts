// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Shared data shapes. The Supabase tables in supabase/schema.sql use the same
// fields in snake_case.

// Stages follow where the story physically is on the floor: with the reporter,
// with the desk editor, on the copy desk, or pinned to the front-page board.
export type Stage = 'reporting' | 'desk' | 'copy' | 'ready';
export type Weight = 'S' | 'M' | 'L';
export type TaskType = 'photo' | 'source' | 'factcheck' | 'edit';
export type TaskStatus = 'todo' | 'active' | 'blocked' | 'done';

export const STAGES: { id: Stage; label: string; due: string }[] = [
  { id: 'reporting', label: 'Reporting', due: 'Draft due' },
  { id: 'desk', label: 'Desk edit', due: 'Edits due' },
  { id: 'copy', label: 'Copy desk', due: 'Copy due' },
  { id: 'ready', label: 'Ready to publish', due: 'Publishes' },
];

// One set of status words, used by the dependency web, the status flags on the
// budget cards and the status filter, so they always match.
export const TASK_STATUSES: TaskStatus[] = ['blocked', 'active', 'todo', 'done'];
export const STATUS_LABEL: Record<TaskStatus, string> = {
  blocked: 'Blocked',
  active: 'Active',
  todo: 'To do',
  done: 'Done',
};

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
  capacity: number | null; // points per production night; null = no load bar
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
  assigneeId: string | null; // null = unassigned: nobody has it yet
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
