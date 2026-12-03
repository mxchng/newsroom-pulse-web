// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// The sidebar: the story "pops off" the map as a newspaper clipping, with its
// Dependency Web, tasks, and hand-off history. Editors build the web here:
// assign people, change weights, set what waits on what, add and remove tasks.

import { useDraggable } from '@dnd-kit/core';
import { useEffect, useState } from 'react';
import type { NewTaskInput } from '../data/store';
import type { Activity, Desk, Handoff, Person, Stage, Story, Task, Weight } from '../data/types';
import { STAGES, TASK_LABEL } from '../data/types';
import type { TaskStatus } from '../data/types';
import { blocksOf, canHandOff, canSetStatus, hoursUntil, loadFor, nextStatus, timeAgo, waitingOn, weeklyPoints } from '../lib/logic';
import { DependencyWeb } from './DependencyWeb';
import { AddTaskForm, AssignPicker, LinkEditor, WeightButton } from './TaskTools';
import { CloseIcon, DeskFlag, LoadBar, NobodyFlag, Pips, StageFlag, StatusFlag, TaskIcon, UrgencyChip, WeekBars } from './ui';

interface Props {
  story: Story;
  desk: Desk | undefined;
  tasks: Task[];
  people: Person[];
  handoffs: Handoff[];
  activity: Activity[];
  now: number;
  onClose: () => void;
  onHandOff: (story: Story, stage: Stage) => void;
  onSetStatus: (task: Task, status: TaskStatus) => void;
  // Building the web (editors only). Each resolves true when it saved.
  canEdit: boolean;
  viewerId: string;
  onAssign: (task: Task, personId: string | null) => Promise<boolean>; // null = unassign
  onEditTask: (task: Task, patch: { weight?: Weight; dependsOn?: string[] }, summary: string) => Promise<boolean>;
  onAddTask: (input: NewTaskInput) => Promise<boolean>;
  onRemoveTask: (task: Task) => Promise<boolean>;
  onDeleteStory: (story: Story) => Promise<boolean>;
}

type Tool = { taskId: string; tool: 'assign' | 'links' };

export function Clipping({
  story, desk, tasks, people, handoffs, activity, now, onClose, onHandOff, onSetStatus,
  canEdit, viewerId, onAssign, onEditTask, onAddTask, onRemoveTask, onDeleteStory,
}: Props) {
  const [personId, setPersonId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { setPersonId(null); setTool(null); setAdding(false); setDeleting(false); }, [story.id]);
  const toggle = (taskId: string, kind: Tool['tool']) =>
    setTool((cur) => (cur?.taskId === taskId && cur.tool === kind ? null : { taskId, tool: kind }));

  // Escape closes the panel, unless it just cancelled a keyboard drag (the drag
  // library handles that Escape first and marks it with preventDefault).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const storyTasks = tasks.filter((t) => t.storyId === story.id);
  const blocked = storyTasks.filter((t) => t.status === 'blocked');
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? '—';
  const writer = people.find((p) => p.id === story.writerId);
  const editor = people.find((p) => p.id === story.editorId);
  const stage = STAGES.find((s) => s.id === story.stage)!;
  const history = handoffs.filter((h) => h.storyId === story.id).sort((a, b) => b.at.localeCompare(a.at));
  const person = personId ? people.find((p) => p.id === personId) : null;

  return (
    <aside className="clipping" aria-label={`Story: ${story.headline}`} key={story.id}>
      <div className="clipping__paper">
        <button className="clipping__close" onClick={onClose} aria-label="Close story">
          <CloseIcon />
        </button>

        <div className="clipping__kicker">
          <DeskFlag deskId={story.deskId} name={desk?.name ?? story.deskId} /> <span className="clipping__slug">{story.slug}</span>
        </div>
        <h2 className="clipping__headline">{story.headline}</h2>
        <div className="clipping__byline">
          By {writer?.name ?? 'staff'}{editor ? ` · Edited by ${editor.name}` : ''}
        </div>

        <div className="clipping__meta">
          <StageFlag stage={story.stage} />
          <UrgencyChip hours={hoursUntil(story.nextDeadline, now)} prefix={stage.due} />
          <DragHandle storyId={story.id} slug={story.slug} />
        </div>

        {blocked.map((t) => (
          <div key={t.id} className="clipping__blocked">
            <TaskIcon type={t.type} size={16} />
            <div>
              <strong>Blocked: {t.label}</strong>
              {t.blockedReason && <div>{t.blockedReason}</div>}
            </div>
          </div>
        ))}

        <h3 className="clipping__section">Dependency web</h3>
        <DependencyWeb story={story} storyTasks={storyTasks} allTasks={tasks} people={people}
          selectedPersonId={personId} onSelectPerson={setPersonId} focusTaskId={tool?.taskId ?? null} />
        {canEdit && (adding ? (
          <AddTaskForm story={story} storyTasks={storyTasks} people={people} tasks={tasks}
            onAdd={(input) => { void onAddTask(input).then((ok) => { if (ok) setAdding(false); }); }}
            onCancel={() => setAdding(false)} />
        ) : (
          <button type="button" className="btn btn--ghost btn--small clipping__add" onClick={() => { setAdding(true); setTool(null); }}>
            + Add a task
          </button>
        ))}

        {person && <PersonPanel person={person} tasks={tasks} activity={activity} now={now} onClose={() => setPersonId(null)} />}

        <h3 className="clipping__section">Tasks</h3>
        <ul className="clipping__tasks">
          {storyTasks.length === 0 && <li className="clipping__hint">No tasks yet.</li>}
          {storyTasks.map((t) => {
            const next = nextStatus(t);
            const check = canSetStatus(t, next.to, tasks);
            const before = waitingOn(t, tasks);
            const blocks = blocksOf(t, tasks);
            // Editors can act on any task; everyone else only on their own.
            const mine = canEdit || t.assigneeId === viewerId;
            const open = tool?.taskId === t.id ? tool.tool : null;
            return (
              <li key={t.id} className={`ctask is-${t.status} ${open ? 'is-open' : ''}`}>
                <div className="ctask__line">
                  <TaskIcon type={t.type} size={16} />
                  <div className="ctask__label">{t.label}</div>
                  {t.assigneeId ? <StatusFlag status={t.status} /> : <NobodyFlag />}
                </div>
                <div className="ctask__line ctask__line--meta">
                  <span className="ctask__who">
                    {TASK_LABEL[t.type]} ·{' '}
                    {canEdit && t.status !== 'done' ? (
                      <button type="button" className={`link ctask__assignee ${t.assigneeId ? '' : 'is-nobody'}`} aria-expanded={open === 'assign'}
                        title={t.assigneeId ? 'Reassign or unassign' : 'Assign someone'} onClick={() => toggle(t.id, 'assign')}>
                        {t.assigneeId ? name(t.assigneeId) : 'Nobody yet · assign'}
                      </button>
                    ) : t.assigneeId ? name(t.assigneeId) : <span className="ctask__nobody">Nobody yet</span>}
                    {before.length > 0 && <span className="ctask__after"> · after {before.map((b) => b.label).join(', ')}</span>}
                    {blocks.length > 0 && <span className="ctask__blocks"> · blocks {blocks.length}</span>}
                  </span>
                  {canEdit ? (
                    <WeightButton task={t} onChange={(w) => { void onEditTask(t, { weight: w }, `${t.label}: weight ${t.weight} → ${w}.`); }} />
                  ) : (
                    <Pips weight={t.weight} color={t.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
                  )}
                  {mine && (
                    <button className="btn btn--small ctask__action" disabled={!check.ok}
                      title={check.ok ? `${next.label}: ${t.label}` : check.reason}
                      onClick={() => onSetStatus(t, next.to)}>
                      {next.label}
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" className={`icon-btn ctask__more ${open === 'links' ? 'is-on' : ''}`} aria-expanded={open === 'links'}
                      aria-label={`Change what ${t.label} waits on, or remove it`} title="What it waits on · remove"
                      onClick={() => toggle(t.id, 'links')}>
                      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                    </button>
                  )}
                </div>
                {open === 'assign' && (
                  <AssignPicker task={t} story={story} people={people} tasks={tasks} activity={activity} now={now}
                    onAssign={(pid) => { void onAssign(t, pid).then((ok) => { if (ok) setTool(null); }); }}
                    onCancel={() => setTool(null)} />
                )}
                {open === 'links' && (
                  <div className="ctask__tools">
                    <LinkEditor task={t} storyTasks={storyTasks} tasks={tasks}
                      onChange={(deps) => {
                        const added = deps.find((d) => !t.dependsOn.includes(d));
                        const removed = t.dependsOn.find((d) => !deps.includes(d));
                        const label = (id?: string) => storyTasks.find((x) => x.id === id)?.label ?? 'a task';
                        void onEditTask(t, { dependsOn: deps }, added ? `${t.label} now waits on ${label(added)}.` : `${t.label} no longer waits on ${label(removed)}.`);
                      }} />
                    <button type="button" className="btn btn--ghost btn--small ctask__remove"
                      onClick={() => { void onRemoveTask(t).then((ok) => { if (ok) setTool(null); }); }}>
                      Remove this task
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <h3 className="clipping__section">Hand off</h3>
        <div className="clipping__handoff">
          {STAGES.map((s) => {
            const check = s.id === story.stage ? null : canHandOff(story, s.id, tasks, people);
            return (
              <button key={s.id} className={`btn btn--stage ${check && !check.ok ? 'is-refused' : ''}`}
                disabled={s.id === story.stage || (!!check && !check.ok)}
                title={check && !check.ok ? check.reason : undefined}
                onClick={() => onHandOff(story, s.id)}>
                {s.id === story.stage ? `In ${s.label}` : s.label}
                {check && !check.ok && <span className="btn__why">{check.short}</span>}
              </button>
            );
          })}
        </div>

        {history.length > 0 && (
          <>
            <h3 className="clipping__section">Hand-off history</h3>
            <ul className="clipping__history">
              {history.map((h) => (
                <li key={h.id}>
                  <span>{STAGES.find((s) => s.id === h.fromStage)?.label} → <strong>{STAGES.find((s) => s.id === h.toStage)?.label}</strong></span>
                  <span className="clipping__history-meta">
                    {h.toPersonId ? `to ${name(h.toPersonId)} · ` : ''}by {name(h.byPersonId)} · {timeAgo(h.at, now)}
                    {h.id.startsWith('pending-') ? ' · saving…' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        {canEdit && (deleting ? (
          <div className="addtask clipping__delete" role="group" aria-label={`Delete ${story.slug}`}>
            <span>Delete {story.slug}{storyTasks.length ? ` and its ${storyTasks.length} task${storyTasks.length === 1 ? '' : 's'}` : ''}?</span>
            <div className="assign__actions">
              <button type="button" className="btn btn--small btn--danger"
                onClick={() => { void onDeleteStory(story).then((ok) => { if (!ok) setDeleting(false); }); }}>
                Delete
              </button>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setDeleting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn--ghost btn--small btn--danger clipping__delete" onClick={() => setDeleting(true)}>
            Delete story
          </button>
        ))}
      </div>
    </aside>
  );
}

function PersonPanel({ person, tasks, activity, now, onClose }: {
  person: Person; tasks: Task[]; activity: Activity[]; now: number; onClose: () => void;
}) {
  const load = person.capacity != null ? loadFor(person, tasks) : null;
  const weeks = weeklyPoints(person.id, activity, now);
  const max = Math.max(1, ...weeks);
  return (
    <div className="person-panel">
      <div className="person-panel__head">
        <div>
          <div className="person-panel__name">{person.name}</div>
          <div className="person-panel__role">{person.role}</div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close person"><CloseIcon size={14} /></button>
      </div>
      {load && (
        <div className="person-panel__row">
          <span>Tonight</span>
          <LoadBar points={load.points} capacity={load.capacity} state={load.state} width={140} />
        </div>
      )}
      <div className="person-panel__row person-panel__row--top">
        <span>Last 3 weeks</span>
        <WeekBars weeks={weeks} max={max} />
      </div>
      {load && load.open.length > 0 && (
        <div className="person-panel__open">
          {load.open.length} open task{load.open.length > 1 ? 's' : ''}:{' '}
          {load.open.map((t) => `${t.label} (${t.weight})`).join(', ')}
        </div>
      )}
    </div>
  );
}

// Drag the popped-off story itself onto a stop on the floor to hand it off. It uses
// the same drag-and-drop as the floor pages and budget cards (the drop is handled in
// EicView), so the same rules, Undo and hand-off record apply.
function DragHandle({ storyId, slug }: { storyId: string; slug: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `clip:${storyId}`, data: { storyId } });
  return (
    <button ref={setNodeRef} type="button" className={`clipping__drag ${isDragging ? 'is-dragging' : ''}`}
      title="Drag onto a stop on the floor to hand it off" {...attributes} {...listeners}
      aria-label={`Drag ${slug} onto a stop on the floor to hand it off`}>
      <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true">
        {[2.5, 7, 11.5].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.3} />))}
      </svg>
      Drag to hand off
    </button>
  );
}
