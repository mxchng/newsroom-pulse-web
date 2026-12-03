// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// "+ New story": a blank clipping to fill in. The same tools the story panel uses
// build its dependency web (add a task, assign it, change its weight, set what it
// waits on), and the web redraws as you go. Nothing is saved until "Add to budget";
// then the story, its tasks and links are saved together (create_story()).

import { useMemo, useRef, useState } from 'react';
import type { NewStoryInput, NewTaskInput } from '../data/store';
import type { Activity, Desk, Person, Story, Task } from '../data/types';
import { TASK_LABEL } from '../data/types';
import {
  blocksOf, DEFAULT_LABEL, DEFAULT_WEIGHT, formatClock, loadFor, slugify, storyIdFor, suggestAssignees,
  suggestStoryPeople, validateStory, waitingOn,
} from '../lib/logic';
import { DependencyWeb } from './DependencyWeb';
import { AddTaskForm, AssignPicker, LinkEditor, WeightButton } from './TaskTools';
import { CloseIcon, DeskFlag, Dropdown, NobodyFlag, StageFlag, StatusFlag, TaskIcon, UrgencyChip } from './ui';

const DRAFT = '__draft__';
const HOUR = 3_600_000;
const DUE_HOURS = [1, 2, 3, 4, 6, 8, 12, 24, 48];

type Tool = { taskId: string; tool: 'assign' | 'links' };

interface Props {
  desks: Desk[]; // print desks
  people: Person[];
  stories: Story[];
  tasks: Task[];
  activity: Activity[];
  now: number;
  defaultDeskId: string;
  onCancel: () => void;
  onCreate: (input: NewStoryInput) => Promise<boolean>; // true when saved
}

export function NewStory({ desks, people, stories, tasks, activity, now, defaultDeskId, onCancel, onCreate }: Props) {
  const [deskId, setDeskId] = useState(defaultDeskId);
  const [headline, setHeadline] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [writerPick, setWriterPick] = useState('');
  const [editorPick, setEditorPick] = useState('');
  const [dueHours, setDueHours] = useState(4);
  const [drafts, setDrafts] = useState<Task[]>([]);
  const [tool, setTool] = useState<Tool | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const counter = useRef(0);

  // Loads include the tasks drafted here, so every bar shows what saving would do.
  const allTasks = useMemo(() => [...tasks, ...drafts], [tasks, drafts]);
  // Order (and the default pick) uses tonight's load without the drafts, so the
  // default writer doesn't change while tasks are being added for them.
  const writers = useMemo(() => suggestStoryPeople('writer', deskId, people, tasks), [deskId, people, tasks]);
  const editors = useMemo(() => suggestStoryPeople('editor', deskId, people, tasks), [deskId, people, tasks]);
  const deskEditor = people.find((p) => p.deskId === deskId && p.isStaff)?.id;
  const writerId = writerPick || writers.suggested[0]?.id || writers.others[0]?.id || '';
  const editorId = editorPick || deskEditor || editors.suggested[0]?.id || '';
  const finalSlug = slugTouched ? slug : slugify(headline, 2);
  const deadline = new Date(now + dueHours * HOUR).toISOString();
  const desk = desks.find((d) => d.id === deskId);

  const draftStory: Story = {
    id: DRAFT, slug: finalSlug || 'NEW-STORY', headline, deck: '', deskId, writerId, editorId,
    stage: 'reporting', nextDeadline: deadline, publishAt: deadline,
  };
  const problem = validateStory({ ...draftStory, id: storyIdFor(finalSlug), slug: finalSlug }, drafts, stories, people, desks.map((d) => d.id));
  const started = headline.trim() !== '' || slugTouched;

  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? '—';
  const personOptions = (list: { suggested: Person[]; others: Person[] }) => [
    ...list.suggested.map((p) => ({ p, group: 'Suggested · least busy first' })),
    ...list.others.map((p) => ({ p, group: 'Everyone else' })),
  ].map(({ p, group }) => {
    const l = loadFor(p, allTasks);
    return { value: p.id, label: `${p.name} · ${p.role}${l.capacity ? ` · ${l.points}/${l.capacity} pts` : ''}`, group };
  });

  // ---- Draft tasks ----
  const toggle = (taskId: string, kind: Tool['tool']) =>
    setTool((cur) => (cur?.taskId === taskId && cur.tool === kind ? null : { taskId, tool: kind }));
  const draftTask = (input: Omit<NewTaskInput, 'storyId'>): Task => ({
    id: `d${++counter.current}`, storyId: DRAFT, type: input.type, label: input.label.trim(), weight: input.weight,
    status: 'todo', assigneeId: input.assigneeId, dueAt: deadline, dependsOn: input.dependsOn, blockedReason: null,
  });
  const update = (id: string, patch: Partial<Task>) => setDrafts((ds) => ds.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remove = (id: string) => {
    setDrafts((ds) => ds.filter((t) => t.id !== id).map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== id) })));
    setTool(null);
  };
  // The usual chain: the writer sources it, the editor reads it, the copy desk checks it.
  const addUsual = () => {
    const source = draftTask({ type: 'source', label: DEFAULT_LABEL.source, weight: DEFAULT_WEIGHT.source, assigneeId: writerId || null, dependsOn: [] });
    const edit = draftTask({ type: 'edit', label: DEFAULT_LABEL.edit, weight: DEFAULT_WEIGHT.edit, assigneeId: editorId || null, dependsOn: [source.id] });
    const checker = suggestAssignees('factcheck', draftStory, people, allTasks).suggested.find((p) => p.deskId === 'copy');
    const check = draftTask({ type: 'factcheck', label: DEFAULT_LABEL.factcheck, weight: DEFAULT_WEIGHT.factcheck, assigneeId: checker?.id ?? null, dependsOn: [edit.id] });
    setDrafts([source, edit, check]);
  };

  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    const ok = await onCreate({
      slug: finalSlug, headline, deck: '', deskId, writerId, editorId,
      nextDeadline: new Date(Date.now() + dueHours * HOUR).toISOString(),
      tasks: drafts.map(({ id, type, label, weight, assigneeId, dependsOn }) => ({ id, type, label, weight, assigneeId, dependsOn })),
    });
    if (!ok) setSaving(false);
  };

  const row = (t: Task) => {
    const open = tool?.taskId === t.id ? tool.tool : null;
    const before = waitingOn(t, drafts);
    const blocks = blocksOf(t, drafts);
    return (
      <li key={t.id} className={`ctask is-todo ${open ? 'is-open' : ''}`}>
        <div className="ctask__line">
          <TaskIcon type={t.type} size={16} />
          <div className="ctask__label">{t.label}</div>
          {t.assigneeId ? <StatusFlag status="todo" /> : <NobodyFlag />}
        </div>
        <div className="ctask__line ctask__line--meta">
          <span className="ctask__who">
            {TASK_LABEL[t.type]} ·{' '}
            <button type="button" className={`link ctask__assignee ${t.assigneeId ? '' : 'is-nobody'}`} aria-expanded={open === 'assign'}
              onClick={() => toggle(t.id, 'assign')}>
              {t.assigneeId ? name(t.assigneeId) : 'Nobody yet · assign'}
            </button>
            {before.length > 0 && <span className="ctask__after"> · after {before.map((b) => b.label).join(', ')}</span>}
            {blocks.length > 0 && <span className="ctask__blocks"> · blocks {blocks.length}</span>}
          </span>
          <WeightButton task={t} onChange={(w) => update(t.id, { weight: w })} />
          <button type="button" className={`icon-btn ctask__more ${open === 'links' ? 'is-on' : ''}`} aria-expanded={open === 'links'}
            aria-label={`Change what ${t.label} waits on, or remove it`} title="What it waits on · remove"
            onClick={() => toggle(t.id, 'links')}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
          </button>
        </div>
        {open === 'assign' && (
          <AssignPicker task={t} story={draftStory} people={people} tasks={allTasks} activity={activity} now={now}
            onAssign={(pid) => { update(t.id, { assigneeId: pid }); setTool(null); }}
            onCancel={() => setTool(null)} />
        )}
        {open === 'links' && (
          <div className="ctask__tools">
            <LinkEditor task={t} storyTasks={drafts} tasks={drafts} onChange={(deps) => update(t.id, { dependsOn: deps })} />
            <button type="button" className="btn btn--ghost btn--small ctask__remove" onClick={() => remove(t.id)}>Remove this task</button>
          </div>
        )}
      </li>
    );
  };

  return (
    <aside className="clipping" aria-label="New story">
      <div className="clipping__paper">
        <button type="button" className="clipping__close" onClick={onCancel} aria-label="Cancel new story">
          <CloseIcon />
        </button>

        <div className="clipping__kicker">
          <DeskFlag deskId={deskId} name={desk?.name ?? deskId} /> <span className="clipping__slug">{finalSlug || 'NEW-STORY'}</span>
        </div>
        <textarea className="newstory__headline" placeholder="Headline" aria-label="Headline" rows={2} maxLength={140} autoFocus
          value={headline} onChange={(e) => setHeadline(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />

        <div className="newstory__fields">
          <Dropdown label="Desk" value={deskId}
            onChange={(v) => { setDeskId(v); setWriterPick(''); setEditorPick(''); }}
            options={desks.map((d) => ({ value: d.id, label: d.name }))}
            face={<DeskFlag deskId={deskId} name={desk?.name ?? deskId} />} />
          <label className="field">
            <span className="dropdown__label">Slug</span>
            <input className="field__input field__input--mono" value={finalSlug} maxLength={30} spellCheck={false}
              placeholder="CITY-BUDGET"
              onChange={(e) => { setSlug(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '-')); setSlugTouched(true); }} />
          </label>
          <Dropdown label="Writer" value={writerId} onChange={setWriterPick} options={personOptions(writers)}
            face={<span className="dropdown__all">{name(writerId)}</span>} />
          <Dropdown label="Editor" value={editorId} onChange={setEditorPick} options={personOptions(editors)}
            face={<span className="dropdown__all">{name(editorId)}</span>} />
          <Dropdown label="Draft due" value={String(dueHours)} onChange={(v) => setDueHours(Number(v))}
            options={DUE_HOURS.map((h) => ({ value: String(h), label: `In ${h < 24 ? `${h}h` : `${h / 24}d`} · ${formatClock(new Date(now + h * HOUR).toISOString())}` }))}
            face={<span className="dropdown__all">{formatClock(deadline)}</span>} />
          <div className="newstory__status">
            <StageFlag stage="reporting" />
            <UrgencyChip hours={dueHours} prefix="Draft due" />
          </div>
        </div>

        <h3 className="clipping__section">Dependency web</h3>
        {drafts.length > 0 && (
          <DependencyWeb story={draftStory} storyTasks={drafts} allTasks={allTasks} people={people}
            selectedPersonId={null} onSelectPerson={() => {}} focusTaskId={tool?.taskId ?? null} />
        )}
        {adding ? (
          <AddTaskForm story={draftStory} storyTasks={drafts} people={people} tasks={allTasks}
            onAdd={(input) => { setDrafts((ds) => [...ds, draftTask(input)]); setAdding(false); }}
            onCancel={() => setAdding(false)} />
        ) : (
          <div className="newstory__adds">
            <button type="button" className="btn btn--ghost btn--small" onClick={() => { setAdding(true); setTool(null); }}>+ Add a task</button>
            {drafts.length === 0 && (
              <button type="button" className="btn btn--ghost btn--small" onClick={addUsual}
                title="Interview a source (writer) → First read (editor) → Fact-check (copy desk)">
                + Source → edit → fact-check
              </button>
            )}
          </div>
        )}

        {drafts.length > 0 && (
          <>
            <h3 className="clipping__section">Tasks</h3>
            <ul className="clipping__tasks">{drafts.map(row)}</ul>
          </>
        )}

        <div className="newstory__actions">
          <button type="button" className="btn btn--ink" disabled={!!problem || saving} onClick={() => void save()}>{saving ? 'Adding…' : 'Add to budget'}</button>
          <button type="button" className="btn btn--ghost" onClick={onCancel}>Cancel</button>
        </div>
        {problem && started && <p className="txt-blocked newstory__problem">{problem}</p>}
      </div>
    </aside>
  );
}
