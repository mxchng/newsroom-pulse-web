// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Building a story's dependency web from the story panel:
// - AssignPicker: pick who does a task, seeing their load before and after
//   (the preview segment) and their last 3 weeks, then confirm.
// - WeightButton: one tap cycles S → M → L; every bar and line updates.
// - LinkEditor: what a task waits on (no loops; a started task can't gain an
//   unfinished prerequisite). The arrows in the web follow.
// - AddTaskForm: a new task with sensible defaults for its type.
// The rules live in lib/logic.ts and are checked again by the backend.

import { useMemo, useState } from 'react';
import type { NewTaskInput } from '../data/store';
import type { Activity, Person, Story, Task, TaskType, Weight } from '../data/types';
import { STATUS_LABEL, TASK_LABEL } from '../data/types';
import {
  canLink, DEFAULT_LABEL, DEFAULT_WEIGHT, initials, loadFor, loadWith, POINTS, suggestAssignees, weeklyPoints, type Check,
} from '../lib/logic';
import { Pips, TaskIcon, WeekBars } from './ui';

const WEIGHTS: Weight[] = ['S', 'M', 'L'];
const NEXT_WEIGHT: Record<Weight, Weight> = { S: 'M', M: 'L', L: 'S' };
const TYPES: TaskType[] = ['photo', 'source', 'factcheck', 'edit'];
const pts = (w: Weight) => `${POINTS[w]} pt${POINTS[w] > 1 ? 's' : ''}`;

// ---- Weight: one tap --------------------------------------------------------------

export function WeightButton({ task, onChange }: { task: Task; onChange: (w: Weight) => void }) {
  const next = NEXT_WEIGHT[task.weight];
  return (
    <button type="button" className="weight-btn" onClick={() => onChange(next)}
      title={`Weight ${task.weight} (${pts(task.weight)}). Tap for ${next}.`}
      aria-label={`Weight ${task.weight}, ${pts(task.weight)}. Change to ${next}.`}>
      <Pips weight={task.weight} color={task.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
      <span className="weight-btn__letter">{task.weight}</span>
    </button>
  );
}

// ---- Load bar with the "after" preview ---------------------------------------------

function PreviewBar({ person, tasks, weight, show }: { person: Person; tasks: Task[]; weight: Weight; show: boolean }) {
  const l = loadWith(person, tasks, weight);
  const pct = (x: number) => (l.capacity > 0 ? Math.min(x / l.capacity, 1) * 100 : 0);
  const over = (show ? l.after : l.points) > l.capacity;
  return (
    <span className={`pbar pbar--${l.state} ${show ? `is-preview pbar--after-${l.afterState}` : ''}`}>
      <span className="pbar__track">
        <span className="pbar__fill" style={{ width: `${pct(l.points)}%` }} />
        {show && <span className="pbar__ghost" style={{ left: `${pct(l.points)}%`, width: `${pct(l.after) - pct(l.points)}%` }} />}
        {over && <span className="pbar__over" />}
      </span>
      <span className="pbar__label">{show ? `${l.points} → ${l.after}/${l.capacity}` : `${l.points}/${l.capacity}`} pts</span>
    </span>
  );
}

// ---- Assign ---------------------------------------------------------------------------

export function AssignPicker({ task, story, people, tasks, activity, now, onAssign, onCancel }: {
  task: Task; story: Story; people: Person[]; tasks: Task[]; activity: Activity[]; now: number;
  onAssign: (personId: string | null) => void; onCancel: () => void; // null = unassign
}) {
  const { suggested, others } = useMemo(() => suggestAssignees(task.type, story, people, tasks), [task.type, story, people, tasks]);
  const holder = people.find((p) => p.id === task.assigneeId) ?? null;
  const [showAll, setShowAll] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pickId, setPickId] = useState<string | null>(null);
  const picked = people.find((p) => p.id === pickId) ?? null;

  const row = (p: Person) => {
    const current = p.id === task.assigneeId;
    const show = !current && (hoverId === p.id || pickId === p.id);
    return (
      <li key={p.id}>
        <button type="button" className={`assign__row ${pickId === p.id ? 'is-picked' : ''}`} disabled={current}
          aria-pressed={pickId === p.id}
          onMouseEnter={() => setHoverId(p.id)} onMouseLeave={() => setHoverId(null)}
          onFocus={() => setHoverId(p.id)} onBlur={() => setHoverId(null)}
          onClick={() => setPickId(p.id)}>
          <span className="assign__avatar" style={{ borderColor: `var(--desk-${p.deskId})` }}>{initials(p.name)}</span>
          <span className="assign__who">
            <span className="assign__name">{p.name}{current ? ' · has it now' : ''}</span>
            <span className="assign__role">{p.role}</span>
          </span>
          <PreviewBar person={p} tasks={tasks} weight={task.weight} show={show} />
        </button>
      </li>
    );
  };

  return (
    <div className="assign" role="group" aria-label={`Assign ${task.label}`}>
      <div className="assign__head">
        Assign <strong>{task.label}</strong>
        <span className="assign__weight"><Pips weight={task.weight} /> {pts(task.weight)}</span>
      </div>
      <div className={`assign__now ${holder ? '' : 'is-nobody'}`}>
        {holder ? <>Now: <strong>{holder.name}</strong> ({STATUS_LABEL[task.status].toLowerCase()})</> : 'Nobody has this task yet.'}
      </div>
      <div className="assign__group">Suggested · least busy first</div>
      <ul className="assign__list">{suggested.map(row)}</ul>
      {showAll ? (
        <>
          <div className="assign__group">Everyone else</div>
          <ul className="assign__list">{others.map(row)}</ul>
        </>
      ) : others.length > 0 && (
        <button type="button" className="link assign__more" onClick={() => setShowAll(true)}>Show everyone ({others.length} more)</button>
      )}
      {picked && <PickedHistory person={picked} task={task} tasks={tasks} activity={activity} now={now} />}
      <div className="assign__actions">
        <button type="button" className="btn btn--small btn--ink" disabled={!picked} onClick={() => picked && onAssign(picked.id)}>
          {picked ? `Assign to ${picked.name.split(' ')[0]}` : 'Pick someone'}
        </button>
        <button type="button" className="btn btn--ghost btn--small" onClick={onCancel}>Cancel</button>
        {holder && (
          <button type="button" className="btn btn--ghost btn--small assign__unassign"
            title={`Take ${task.label} off ${holder.name}. It shows under “Needs someone” for its desk.`}
            onClick={() => onAssign(null)}>
            Unassign
          </button>
        )}
      </div>
    </div>
  );
}

function PickedHistory({ person, task, tasks, activity, now }: { person: Person; task: Task; tasks: Task[]; activity: Activity[]; now: number }) {
  const load = loadFor(person, tasks);
  const after = loadWith(person, tasks, task.weight);
  const weeks = weeklyPoints(person.id, activity, now);
  return (
    <div className="assign__history" aria-live="polite">
      <div className="assign__history-head">
        <strong>{person.name}</strong>
        <span>{load.open.length} open task{load.open.length === 1 ? '' : 's'} tonight</span>
      </div>
      {after.afterState === 'over' && (
        <div className="txt-blocked assign__warn">This puts {person.name.split(' ')[0]} over capacity ({after.after}/{after.capacity} pts).</div>
      )}
      <div className="assign__history-body">
        <ul className="assign__open">
          {load.open.length === 0 && <li>Nothing open tonight.</li>}
          {load.open.map((t) => <li key={t.id}><TaskIcon type={t.type} size={12} /> {t.label} <Pips weight={t.weight} /></li>)}
        </ul>
        <div className="assign__weeks">
          <WeekBars weeks={weeks} max={Math.max(1, ...weeks)} />
          <span className="assign__weeks-label">Points assigned per week</span>
        </div>
      </div>
    </div>
  );
}

// ---- What a task waits on ---------------------------------------------------------

export function LinkEditor({ task, storyTasks, tasks, onChange }: {
  task: Task; storyTasks: Task[]; tasks: Task[]; onChange: (dependsOn: string[]) => void;
}) {
  const others = storyTasks.filter((t) => t.id !== task.id);
  if (!others.length) return <p className="clipping__hint">There are no other tasks in this story to wait on.</p>;
  return (
    <div className="links" role="group" aria-label={`What ${task.label} waits on`}>
      <span className="links__label">Waits on</span>
      {others.map((o) => {
        const on = task.dependsOn.includes(o.id);
        const check: Check = on ? { ok: true } : canLink(task, o, tasks);
        return (
          <button key={o.id} type="button" className={`link-chip ${on ? 'is-on' : ''}`} aria-pressed={on} disabled={!check.ok}
            title={check.ok ? (on ? `Stop waiting on ${o.label}` : `Wait on ${o.label}`) : check.reason}
            onClick={() => onChange(on ? task.dependsOn.filter((d) => d !== o.id) : [...task.dependsOn, o.id])}>
            <TaskIcon type={o.type} size={12} />
            {o.label}
            {!check.ok && <span className="link-chip__why"> · {check.short}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---- Add a task -----------------------------------------------------------------------

const NOBODY = '__nobody__';

export function AddTaskForm({ story, storyTasks, people, tasks, onAdd, onCancel }: {
  story: Story; storyTasks: Task[]; people: Person[]; tasks: Task[];
  onAdd: (input: NewTaskInput) => void; onCancel: () => void;
}) {
  const [type, setType] = useState<TaskType>('photo');
  const [label, setLabel] = useState(DEFAULT_LABEL.photo);
  const [labelTouched, setLabelTouched] = useState(false);
  const [weight, setWeight] = useState<Weight>(DEFAULT_WEIGHT.photo);
  const [assigneeId, setAssigneeId] = useState('');
  const [dependsOn, setDependsOn] = useState<string[]>([]);
  const { suggested, others } = useMemo(() => suggestAssignees(type, story, people, tasks), [type, story, people, tasks]);
  // '' = the default (least busy suggested person); NOBODY = leave it unassigned.
  const who: string | null = assigneeId === NOBODY ? null : assigneeId || suggested[0]?.id || others[0]?.id || null;

  const pickType = (t: TaskType) => {
    setType(t);
    if (!labelTouched) setLabel(DEFAULT_LABEL[t]);
    setWeight(DEFAULT_WEIGHT[t]);
    setAssigneeId('');
  };
  const option = (p: Person) => {
    const l = loadFor(p, tasks);
    return <option key={p.id} value={p.id}>{p.name} · {p.role} · {l.points}/{l.capacity} pts</option>;
  };

  return (
    <form className="addtask" aria-label="Add a task"
      onSubmit={(e) => { e.preventDefault(); if (label.trim()) onAdd({ storyId: story.id, type, label, weight, assigneeId: who, dependsOn }); }}>
      <div className="addtask__row">
        <span className="addtask__label">Type</span>
        <div className="seg" role="radiogroup" aria-label="Task type">
          {TYPES.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} className={`seg__btn ${type === t ? 'is-on' : ''}`} onClick={() => pickType(t)}>
              <TaskIcon type={t} size={12} /> {TASK_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <label className="addtask__row">
        <span className="addtask__label">Name</span>
        <input className="addtask__input" value={label} maxLength={60} required
          onChange={(e) => { setLabel(e.target.value); setLabelTouched(true); }} />
      </label>
      <div className="addtask__row">
        <span className="addtask__label">Weight</span>
        <div className="seg" role="radiogroup" aria-label="Weight">
          {WEIGHTS.map((w) => (
            <button key={w} type="button" role="radio" aria-checked={weight === w} className={`seg__btn ${weight === w ? 'is-on' : ''}`} onClick={() => setWeight(w)}>
              <Pips weight={w} /> {w}
            </button>
          ))}
        </div>
      </div>
      <label className="addtask__row">
        <span className="addtask__label">Who</span>
        <select className="addtask__input" value={who ?? NOBODY} onChange={(e) => setAssigneeId(e.target.value)}>
          {suggested.length > 0 && <optgroup label="Suggested · least busy first">{suggested.map(option)}</optgroup>}
          {others.length > 0 && <optgroup label="Everyone else">{others.map(option)}</optgroup>}
          <option value={NOBODY}>Nobody yet (leave it unassigned)</option>
        </select>
      </label>
      {storyTasks.length > 0 && (
        <div className="addtask__row addtask__row--top">
          <span className="addtask__label">Waits on</span>
          <div className="links">
            {storyTasks.map((o) => {
              const on = dependsOn.includes(o.id);
              return (
                <button key={o.id} type="button" className={`link-chip ${on ? 'is-on' : ''}`} aria-pressed={on}
                  onClick={() => setDependsOn(on ? dependsOn.filter((d) => d !== o.id) : [...dependsOn, o.id])}>
                  <TaskIcon type={o.type} size={12} />{o.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="assign__actions">
        <button type="submit" className="btn btn--small btn--ink" disabled={!label.trim()}>Add task</button>
        <button type="button" className="btn btn--ghost btn--small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
