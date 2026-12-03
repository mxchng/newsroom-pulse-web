// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// The newsroom on one screen, shaped by who is signed in (the demo logins):
// - EIC / managing editor: tonight's budget and staff load, the whole floor.
// - Desk heads (desk editors, photo editor, copy chief): "Requests" first, i.e.
//   the work assigned to their people, from every desk; the floor lights up
//   their desk and the strings coming in to it.
// - Reporters, photographers, copy editors: "My work" first, with Accept / Can't
//   do it / Mark done; the floor lights up their own stories.
// Left: the rail (budget cards filter by desk and by status, i.e. where the story
// is). Middle: the Newsroom Map. Right: the story clipping or a person's panel.
// Stories can be dragged from the budget or straight off the floor; both go through
// the same hand-off rules (lib/logic.ts canHandOff).

import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection,
  useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent, type Modifier,
} from '@dnd-kit/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clipping } from '../components/Clipping';
import { NewStory } from '../components/NewStory';
import { PersonClipping } from '../components/PersonClipping';
import { NewsroomMap, type StringMode } from '../components/NewsroomMap';
import { StoryCard, StoryCardBody } from '../components/StoryCard';
import { DeskFlag, Dropdown, LoadBar, NobodyFlag, StageFlag, StatusFlag, TaskIcon, UrgencyChip } from '../components/ui';
import { RuleError, useStore, type NewStoryInput, type NewTaskInput } from '../data/store';
import type { Person, Stage, Story, Task, TaskStatus } from '../data/types';
import { STAGES, STATUS_LABEL } from '../data/types';
import { canHandOff, canSetStatus, deskForTask, hoursUntil, isBlocked, loadFor, roleOf, waitingOn } from '../lib/logic';
import { navigate } from '../router';

// When the phone dock is showing, it wins over the map columns underneath it.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const list = hits.length ? hits : rectIntersection(args);
  const dock = list.filter((c) => String(c.id).startsWith('dock:'));
  return dock.length ? dock : list;
};

// Centre the drag card on the cursor. Drops are decided by where the pointer is,
// but people aim with the card: when it hung off to one side (a 300px card picked
// up from a 42px page), lining the card up with Desk edit left the pointer over
// Reporting, and the drop said "already in Reporting" instead of handing off.
// (Same idea as snapCenterToCursor in @dnd-kit/modifiers.) Keyboard drags have no
// pointer, so they're left alone.
const centreOnCursor: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!draggingNodeRect || !activatorEvent) return transform;
  const e = activatorEvent as MouseEvent & TouchEvent;
  const point = e.touches?.length ? e.touches[0] : e.changedTouches?.length ? e.changedTouches[0] : 'clientX' in e ? e : null;
  if (!point) return transform;
  return {
    ...transform,
    x: transform.x + point.clientX - draggingNodeRect.left - draggingNodeRect.width / 2,
    y: transform.y + point.clientY - draggingNodeRect.top - draggingNodeRect.height / 2,
  };
};

interface Toast { id: number; text: string; undo?: () => void; error?: boolean }
type Tab = 'mine' | 'requests' | 'budget' | 'staff';
const STATUS_ORDER: Record<TaskStatus, number> = { blocked: 0, todo: 1, active: 2, done: 3 };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function EicView({ selectedId, selectedPersonId, creating = false }: { selectedId: string | null; selectedPersonId: string | null; creating?: boolean }) {
  const {
    snap, now, handOff, setTaskStatus, viewerId, assignTask, editTask, addTask, removeTask, restoreTasks,
    addStory, removeStory, restoreStory, slack,
  } = useStore();
  const [tab, setTab] = useState<Tab>('budget');
  const [deskFilter, setDeskFilter] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<Stage | null>(null);
  const [hover, setHover] = useState<{ story: Story; rect: DOMRect } | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [stringMode, setStringMode] = useState<StringMode>('blocked');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Press and hold for 250ms before a touch drag starts; moving more than 8px
    // first means the person is scrolling, so no drag.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  );

  const showToast = useCallback((t: Omit<Toast, 'id'>) => {
    clearTimeout(toastTimer.current);
    setToast({ ...t, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Who is signed in decides the starting point (see the note at the top).
  const viewer = snap?.people.find((p) => p.id === viewerId);
  const role = roleOf(viewer);
  const viewerDesk = viewer?.deskId ?? null;
  const viewerDeskIsPrint = !!snap?.desks.some((d) => d.id === viewerDesk && d.kind === 'print');
  useEffect(() => {
    setTab(role === 'staff' ? 'mine' : role === 'desk' ? 'requests' : 'budget');
    setDeskFilter(role === 'desk' && viewerDeskIsPrint ? viewerDesk : null);
    setStageFilter(null);
  }, [viewerId, role, viewerDesk, viewerDeskIsPrint]);

  // A failed Slack post shouldn't be silent (the hand-off itself is already saved).
  useEffect(() => {
    if (slack.notice && !slack.notice.ok) showToast({ text: slack.notice.text, error: true });
  }, [slack.notice, showToast]);

  // Tooltips are pinned to the screen: drop the hover one when anything scrolls,
  // and re-measure the tap-preview one so it follows its page.
  const [, setScrollTick] = useState(0);
  useEffect(() => {
    const onScroll = () => { setHover(null); setScrollTick((n) => n + 1); };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  const doHandOff = useCallback(async (story: Story, toStage: Stage, via: string) => {
    if (story.stage === toStage) {
      showToast({ text: `${story.slug} is already in ${STAGES.find((s) => s.id === toStage)?.label}.` });
      return;
    }
    const from = story.stage;
    try {
      const h = await handOff(story.id, toStage);
      if (!h) return;
      const to = snap?.people.find((p) => p.id === h.toPersonId);
      showToast({
        text: `${via}: ${story.slug} → ${STAGES.find((s) => s.id === toStage)?.label}${to ? ` (${to.name})` : ''}. Hand-off saved${slack.channel && slack.on ? `, posting in ${slack.channel}` : ''}.`,
        undo: () => {
          handOff(story.id, from)
            .then((back) => { if (back) showToast({ text: `Moved ${story.slug} back to ${STAGES.find((s) => s.id === from)?.label}.` }); })
            .catch((e) => showToast({ text: `Couldn't undo: ${e instanceof Error ? e.message : e}`, error: true }));
        },
      });
    } catch (e) {
      if (e instanceof RuleError) showToast({ text: `Can't move ${story.slug} yet. ${e.message}`, error: true });
      else showToast({ text: `Couldn't save the hand-off: ${e instanceof Error ? e.message : e}`, error: true });
    }
  }, [handOff, showToast, snap, slack.channel, slack.on]);

  const doSetStatus = useCallback(async (task: Task, status: TaskStatus) => {
    const from = task.status;
    try {
      await setTaskStatus(task.id, status);
      showToast({
        text: `${task.label}: ${STATUS_LABEL[from]} → ${STATUS_LABEL[status]}.`,
        undo: () => {
          setTaskStatus(task.id, from)
            .then(() => showToast({ text: `${task.label}: back to ${STATUS_LABEL[from]}.` }))
            .catch((e) => showToast({ text: `Couldn't undo: ${e instanceof Error ? e.message : e}`, error: true }));
        },
      });
    } catch (e) {
      showToast({ text: e instanceof RuleError ? e.message : `Couldn't save: ${e instanceof Error ? e.message : e}`, error: true });
    }
  }, [setTaskStatus, showToast]);

  // Building the dependency web. Each shows what happened, with Undo.
  const nameOf = useCallback((id: string | null) => (id ? snap?.people.find((p) => p.id === id)?.name ?? id : 'nobody yet'), [snap]);
  const undoWith = useCallback((fn: () => Promise<unknown>, done: string) => () => {
    fn().then(() => showToast({ text: done })).catch((e) => showToast({ text: `Couldn't undo: ${errText(e)}`, error: true }));
  }, [showToast]);

  // personId = null unassigns the task.
  const doAssign = useCallback(async (task: Task, personId: string | null) => {
    try {
      const prev = await assignTask(task.id, personId);
      showToast({
        text: personId
          ? `${task.label} → ${nameOf(personId)}. Waiting for them to accept.`
          : `${task.label} is unassigned. Its desk sees it under “Needs someone”.`,
        undo: undoWith(() => restoreTasks([prev]),
          prev.assigneeId ? `${task.label} is back with ${nameOf(prev.assigneeId)}.` : `${task.label} has nobody on it again.`),
      });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [assignTask, restoreTasks, nameOf, undoWith, showToast]);

  const doEditTask = useCallback(async (task: Task, patch: Parameters<typeof editTask>[1], summary: string) => {
    try {
      const prev = await editTask(task.id, patch);
      showToast({ text: summary, undo: undoWith(() => restoreTasks([prev]), `${task.label}: change undone.`) });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [editTask, restoreTasks, undoWith, showToast]);

  const doAddTask = useCallback(async (input: NewTaskInput) => {
    try {
      const t = await addTask(input);
      showToast({
        text: t.assigneeId
          ? `Added “${t.label}” for ${nameOf(t.assigneeId)}. Waiting for them to accept.`
          : `Added “${t.label}” with nobody on it yet. Its desk sees it under “Needs someone”.`,
        undo: undoWith(() => removeTask(t.id), `Removed “${t.label}”.`),
      });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [addTask, removeTask, nameOf, undoWith, showToast]);

  const doRemoveTask = useCallback(async (task: Task) => {
    try {
      const removed = await removeTask(task.id);
      showToast({ text: `Removed “${task.label}”.`, undo: undoWith(() => restoreTasks(removed), `“${task.label}” is back.`) });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [removeTask, restoreTasks, undoWith, showToast]);

  const doAddStory = useCallback(async (input: NewStoryInput) => {
    try {
      const s = await addStory(input);
      navigate(`/story/${s.id}`);
      showToast({
        text: `Added ${s.slug} to tonight's budget.`,
        undo: undoWith(() => { navigate('/'); return removeStory(s.id); }, `Took ${s.slug} off the budget.`),
      });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [addStory, removeStory, undoWith, showToast]);

  const doDeleteStory = useCallback(async (story: Story) => {
    try {
      const removed = await removeStory(story.id);
      navigate('/');
      showToast({
        text: `Deleted ${story.slug}.`,
        undo: removed ? undoWith(() => restoreStory(removed).then(() => navigate(`/story/${story.id}`)), `${story.slug} is back.`) : undefined,
      });
      return true;
    } catch (e) {
      showToast({ text: errText(e), error: true });
      return false;
    }
  }, [removeStory, restoreStory, undoWith, showToast]);

  const printDesks = useMemo(() => (snap?.desks ?? []).filter((d) => d.kind === 'print').sort((a, b) => a.sort - b.sort), [snap]);
  const budget = useMemo(
    () => [...(snap?.stories ?? [])].sort((a, b) => a.nextDeadline.localeCompare(b.nextDeadline)),
    [snap],
  );
  // Status = where the story is now (same names as the zones on the floor).
  const filtered = budget.filter((s) => (!deskFilter || s.deskId === deskFilter) && (!stageFilter || s.stage === stageFilter));

  if (!snap) return null;

  const canEdit = role !== 'staff';
  const newStory = creating && canEdit;
  const selected = !newStory && selectedId ? snap.stories.find((s) => s.id === selectedId) ?? null : null;
  const selectedPerson = !selected && selectedPersonId ? snap.people.find((p) => p.id === selectedPersonId) ?? null : null;
  const activeStory = activeId ? snap.stories.find((s) => s.id === activeId) ?? null : null;
  const staff = snap.people.filter((p) => p.capacity != null)
    .map((p) => ({ p, load: loadFor(p, snap.tasks) }))
    .sort((a, b) => b.load.ratio - a.load.ratio);
  const overCount = staff.filter((s) => s.load.state === 'over').length;

  const storyOf = (t: Task) => snap.stories.find((x) => x.id === t.storyId);
  const deskName = (id: string) => snap.desks.find((d) => d.id === id)?.name ?? id;
  const byStatus = (a: Task, b: Task) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.dueAt.localeCompare(b.dueAt);

  // Desk heads: the work assigned to their desk's people, from every desk, plus
  // tasks nobody has yet that their desk would take (photos → photo desk, etc.).
  const deskPeople = new Set(snap.people.filter((p) => p.deskId === viewerDesk).map((p) => p.id));
  const requests = role === 'desk' ? snap.tasks.filter((t) => t.status !== 'done'
    && (t.assigneeId ? deskPeople.has(t.assigneeId) : deskForTask(t, storyOf(t)) === viewerDesk)).sort(byStatus) : [];
  // Everyone else: their own tasks.
  const mine = role === 'staff' ? snap.tasks.filter((t) => t.assigneeId === viewerId).sort(byStatus) : [];
  const waitingForMe = mine.filter((t) => t.status === 'todo').length;
  // What the floor lights up when nothing is selected: the desk head's desk and
  // the strings coming in to it; for staff, their own stories (see personId below).
  const lens = role === 'desk' && !selectedPerson ? {
    storyIds: new Set(snap.stories.filter((x) => x.deskId === viewerDesk || requests.some((t) => t.storyId === x.id)).map((x) => x.id)),
    personIds: deskPeople,
  } : null;
  const tabs: Tab[] = role === 'staff' ? ['mine', 'budget'] : role === 'desk' ? ['requests', 'budget', 'staff'] : ['budget', 'staff'];

  const open = (story: Story) => { setPreviewId(null); setHover(null); navigate(`/story/${story.id}`); };
  const openPerson = (id: string) => { setPreviewId(null); setHover(null); navigate(`/person/${id}`); };
  const dropCheck = activeStory ? (stage: Stage) => canHandOff(activeStory, stage, snap.tasks, snap.people) : null;

  const onDragStart = (e: DragStartEvent) => {
    setHover(null);
    setPreviewId(null);
    setActiveId((e.active.data.current?.storyId as string) ?? null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const storyId = e.active.data.current?.storyId as string | undefined;
    const stage = e.over?.data.current?.stage as Stage | undefined;
    const story = snap.stories.find((s) => s.id === storyId);
    if (!story || !stage) return;
    void doHandOff(story, stage, `Dropped on ${STAGES.find((s) => s.id === stage)?.label}`);
  };

  const tooltipStory = hover?.story ?? (previewId ? snap.stories.find((s) => s.id === previewId) ?? null : null);

  return (
    // autoScroll is off: every drop target is already on screen (the columns run the
    // full height of the map, and the phone dock is fixed to the bottom).
    <DndContext sensors={sensors} collisionDetection={collision} autoScroll={false} onDragStart={onDragStart} onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}>
      <div className={`eic eic--${role} ${selected || selectedPerson || newStory ? 'has-clipping' : ''}`}>
        <section className="rail" aria-label="Tonight's budget">
          <div className="rail__tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'is-active' : ''} onClick={() => setTab(t)}>
                {t === 'mine' && <>My work {waitingForMe > 0 && <span className="rail__count rail__count--alert">{waitingForMe} new</span>}</>}
                {t === 'requests' && <>Requests <span className="rail__count">{requests.length}</span></>}
                {t === 'budget' && <>Budget <span className="rail__count">{snap.stories.length}</span></>}
                {t === 'staff' && <>Staff load {overCount > 0 && <span className="rail__count rail__count--alert">{overCount} over</span>}</>}
              </button>
            ))}
          </div>

          {tab === 'mine' && (
            <MyWork viewer={viewer} tasks={mine} allTasks={snap.tasks} storyOf={storyOf} now={now} onOpen={open}
              onSetStatus={(t, st) => void doSetStatus(t, st)}
              onDecline={(t) => void doEditTask(t, { status: 'blocked', blockedReason: `${viewer?.name ?? 'They'} can’t take this one` },
                `${t.label}: marked as can’t do. It shows as blocked so the desk can reassign it.`)} />
          )}
          {tab === 'requests' && (
            <TaskList tasks={requests} storyOf={storyOf} deskName={deskName} nameOf={nameOf} viewerDesk={viewerDesk} now={now} onOpen={open}
              empty={`Nothing is assigned to ${deskName(viewerDesk ?? '')} right now.`} />
          )}
          {tab === 'budget' && (
            <>
              <div className="filters" aria-label="Filter the budget">
                <Dropdown
                  label="Desk"
                  value={deskFilter ?? ''}
                  onChange={(v) => setDeskFilter(v || null)}
                  options={[
                    { value: '', label: 'All desks' },
                    ...printDesks.map((d) => ({
                      value: d.id,
                      label: `${d.name} (${budget.filter((s) => s.deskId === d.id && (!stageFilter || s.stage === stageFilter)).length})`,
                    })),
                  ]}
                  face={deskFilter
                    ? <DeskFlag deskId={deskFilter} name={printDesks.find((d) => d.id === deskFilter)?.name ?? deskFilter} />
                    : <span className="dropdown__all">All desks</span>}
                />
                <Dropdown
                  label="Status"
                  value={stageFilter ?? ''}
                  onChange={(v) => setStageFilter((v || null) as Stage | null)}
                  options={[
                    { value: '', label: 'All statuses' },
                    ...STAGES.map((st) => ({
                      value: st.id,
                      label: `${st.label} (${budget.filter((s) => s.stage === st.id && (!deskFilter || s.deskId === deskFilter)).length})`,
                    })),
                  ]}
                  face={stageFilter ? <StageFlag stage={stageFilter} /> : <span className="dropdown__all">All statuses</span>}
                />
              </div>
              <div className="rail__list">
                {canEdit && (
                  <button type="button" className="btn btn--ghost btn--small rail__new" onClick={() => navigate('/new')}>+ New story</button>
                )}
                {filtered.length === 0 && (
                  <p className="rail__empty">
                    No stories match.{' '}
                    <button className="link" onClick={() => { setDeskFilter(null); setStageFilter(null); }}>Show all</button>
                  </p>
                )}
                {filtered.map((s) => (
                  <StoryCard key={s.id} story={s} desk={snap.desks.find((d) => d.id === s.deskId)}
                    tasks={snap.tasks.filter((t) => t.storyId === s.id)} people={snap.people} now={now}
                    selected={s.id === selectedId} onOpen={open} />
                ))}
              </div>
            </>
          )}
          {tab === 'staff' && (
            <ul className="staff">
              {staff.map(({ p, load }) => (
                <li key={p.id} className={`staff__row ${p.id === selectedPersonId ? 'is-selected' : ''}`} role="button" tabIndex={0}
                  onClick={() => openPerson(p.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPerson(p.id); } }}>
                  <div className="staff__who">
                    <span className="staff__name">{p.name}</span>
                    <span className="staff__role">{p.role}</span>
                  </div>
                  <LoadBar points={load.points} capacity={load.capacity} state={load.state} width={96} />
                  <div className="staff__tasks">
                    {load.open.map((t) => (
                      <span key={t.id} className={t.status === 'blocked' ? 'is-blocked' : ''} title={t.label}>
                        <TaskIcon type={t.type} size={13} />
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="main" aria-label="Newsroom map">
          <div className="main__scroll" onClick={(e) => { if (e.target === e.currentTarget) setPreviewId(null); }}>
            <header className="main__head">
              <div>
                <h1 className="main__title">Newsroom Map</h1>
              </div>
              {slack.channel && (
                <label className="slack-toggle" title="Also post every hand-off in the newsroom's Slack channel">
                  <input type="checkbox" checked={slack.on} onChange={(e) => slack.setOn(e.target.checked)} />
                  Post hand-offs in <strong>{slack.channel}</strong>
                </label>
              )}
              <div className="strings-toggle" role="group" aria-label="Which strings to show">
                <span className="strings-toggle__label">Show strings</span>
                {(['blocked', 'waiting', 'all'] as const).map((m) => (
                  <button key={m} className={stringMode === m ? 'is-active' : ''} aria-pressed={stringMode === m} onClick={() => setStringMode(m)}>
                    {m === 'blocked' ? 'Blocked' : m === 'waiting' ? 'Not accepted' : 'All'}
                  </button>
                ))}
              </div>
            </header>
            <div className="legend" aria-label="Legend">
              <span className="legend__item"><svg width="18" height="20" aria-hidden="true"><rect x="2" y="2" width="14" height="16" rx="2" className="legend__blocked" /></svg>Blocked</span>
              <span className="legend__item"><svg width="34" height="14" aria-hidden="true"><path d="M2 4 Q17 14 32 4" className="legend__string legend__string--waiting" /></svg>Waiting to be accepted</span>
              <span className="legend__item"><svg width="34" height="14" aria-hidden="true"><path d="M2 4 Q17 14 32 4" className="legend__string legend__string--accepted" /></svg>Accepted</span>
              <span className="legend__item"><svg width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="7" className="legend__nobody" /></svg>Nobody on it</span>
              <span className="legend__item legend__urgency">
                {(['now', 'soon', 'today', 'later'] as const).map((u) => (
                  <span key={u} className={`legend__u chip--${u}`}><span className="chip__dot" />{u === 'now' ? '<2h' : u === 'soon' ? '2–6h' : u === 'today' ? '6–24h' : '1d+'}</span>
                ))}
              </span>
            </div>
            <div className="main__map">
              <NewsroomMap
                stories={snap.stories} desks={printDesks} tasks={snap.tasks} people={snap.people} now={now}
                selectedId={selectedId} previewId={previewId}
                focusId={hover?.story.id ?? previewId ?? selectedId}
                personId={selectedPerson?.id ?? (role === 'staff' ? viewerId : null)}
                lens={lens}
                viewerId={viewerId}
                stringMode={stringMode}
                dragging={activeStory ? { deskId: activeStory.deskId, stage: activeStory.stage } : null}
                dropCheck={dropCheck}
                onSelectPerson={(p) => openPerson(p.id)}
                onHover={(story, rect) => setHover(story && rect ? { story, rect } : null)}
                onPreview={(story) => setPreviewId(story.id)}
                onSelect={open}
              />
            </div>
          </div>

        </section>

        {selected && (
          <Clipping story={selected} desk={snap.desks.find((d) => d.id === selected.deskId)}
            tasks={snap.tasks} people={snap.people} handoffs={snap.handoffs} activity={snap.activity} now={now}
            onClose={() => navigate('/')}
            onHandOff={(story, stage) => void doHandOff(story, stage, 'Moved')}
            onSetStatus={(task, status) => void doSetStatus(task, status)}
            canEdit={canEdit} viewerId={viewerId}
            onAssign={doAssign} onEditTask={doEditTask} onAddTask={doAddTask} onRemoveTask={doRemoveTask}
            onDeleteStory={doDeleteStory} />
        )}
        {newStory && (
          <NewStory desks={printDesks} people={snap.people} stories={snap.stories} tasks={snap.tasks} activity={snap.activity} now={now}
            defaultDeskId={printDesks.some((d) => d.id === viewerDesk) ? viewerDesk! : printDesks[0]?.id ?? ''}
            onCancel={() => navigate('/')} onCreate={doAddStory} />
        )}
        {selectedPerson && (
          <PersonClipping person={selectedPerson} desk={snap.desks.find((d) => d.id === selectedPerson.deskId)}
            stories={snap.stories} tasks={snap.tasks} activity={snap.activity} now={now}
            onClose={() => navigate('/')} onOpenStory={open} />
        )}
      </div>

      {tooltipStory && !activeId && (
        <StoryTooltip story={tooltipStory} rect={hover?.rect ?? findPageRect(tooltipStory.id)} now={now}
          deskName={snap.desks.find((d) => d.id === tooltipStory.deskId)?.name ?? ''}
          blocked={isBlocked(tooltipStory, snap.tasks)} touch={!hover && !!previewId}
          unassigned={snap.tasks.filter((t) => t.storyId === tooltipStory.id && !t.assigneeId && t.status !== 'done').length}
          onOpen={() => open(tooltipStory)} />
      )}

      <HandoffDock visible={!!activeStory} currentStage={activeStory?.stage ?? null} check={dropCheck} />

      <DragOverlay dropAnimation={null} modifiers={[centreOnCursor]}>
        {activeStory ? (
          <div className="card card--overlay">
            <StoryCardBody story={activeStory} desk={snap.desks.find((d) => d.id === activeStory.deskId)}
              tasks={snap.tasks.filter((t) => t.storyId === activeStory.id)} people={snap.people} now={now} />
          </div>
        ) : null}
      </DragOverlay>

      {toast && (
        <div className={`toast ${toast.error ? 'toast--error' : ''}`} role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && <button className="toast__undo" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>}
        </div>
      )}
    </DndContext>
  );
}

function findPageRect(storyId: string) {
  const el = document.querySelector(`.article[data-story="${CSS.escape(storyId)}"]`);
  return el ? el.getBoundingClientRect() : null;
}

function StoryTooltip({ story, rect, now, deskName, blocked, unassigned, touch, onOpen }: {
  story: Story; rect: DOMRect | null; now: number; deskName: string; blocked: boolean; unassigned: number; touch: boolean; onOpen: () => void;
}) {
  if (!rect) return null;
  const stage = STAGES.find((s) => s.id === story.stage)!;
  const above = rect.top > 150;
  const left = Math.min(Math.max(rect.left + rect.width / 2, 150), window.innerWidth - 150);
  return (
    <div className={`tooltip ${above ? 'tooltip--above' : 'tooltip--below'} ${touch ? 'tooltip--touch' : ''}`}
      style={{ left, top: above ? rect.top - 8 : rect.bottom + 8 }} role="tooltip">
      <div className="tooltip__kicker" style={{ color: `var(--desk-${story.deskId})` }}>{deskName} · {story.slug}</div>
      <div className="tooltip__headline">{story.headline}</div>
      <div className="tooltip__meta">
        <span>{stage.label}</span>
        <UrgencyChip hours={hoursUntil(story.nextDeadline, now)} prefix={stage.due} />
        {blocked && <span className="txt-blocked">Blocked</span>}
        {unassigned > 0 && <span className="txt-nobody">{unassigned === 1 ? '1 task has nobody' : `${unassigned} tasks have nobody`}</span>}
      </div>
      {touch && <button className="tooltip__open" onClick={onOpen}>Tap again to open</button>}
    </div>
  );
}

// Phone-only drop targets that appear at the bottom of the screen while dragging.
function HandoffDock({ visible, currentStage, check }: { visible: boolean; currentStage: Stage | null; check: ((s: Stage) => { ok: boolean }) | null }) {
  return (
    <div className={`dock ${visible ? 'is-visible' : ''}`} aria-hidden={!visible}>
      <div className="dock__title">Drop on a stage to hand off</div>
      <div className="dock__targets">
        {STAGES.map((s) => (
          <DockTarget key={s.id} stage={s.id} label={s.label} current={currentStage === s.id} enabled={visible}
            refused={!!check && currentStage !== s.id && !check(s.id).ok} />
        ))}
      </div>
    </div>
  );
}

function DockTarget({ stage, label, current, enabled, refused }: { stage: Stage; label: string; current: boolean; enabled: boolean; refused: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `dock:${stage}`, data: { stage }, disabled: !enabled });
  return (
    <div ref={setNodeRef} className={`dock__target ${isOver ? 'is-over' : ''} ${current ? 'is-current' : ''} ${refused ? 'is-refused' : ''}`} data-stage={stage}>
      {label}
    </div>
  );
}

// ---- Desk heads: requests to their desk --------------------------------------------

const GROUPS: { status: TaskStatus; title: string }[] = [
  { status: 'blocked', title: 'Blocked' },
  { status: 'todo', title: 'Waiting to be accepted' },
  { status: 'active', title: 'In progress' },
  { status: 'done', title: 'Done' },
];

function TaskList({ tasks, storyOf, deskName, nameOf, viewerDesk, now, onOpen, empty }: {
  tasks: Task[]; storyOf: (t: Task) => Story | undefined; deskName: (id: string) => string; nameOf: (id: string | null) => string;
  viewerDesk: string | null; now: number; onOpen: (s: Story) => void; empty: string;
}) {
  if (!tasks.length) return <p className="rail__empty">{empty}</p>;
  const row = (t: Task) => {
    const story = storyOf(t);
    if (!story) return null;
    return (
      <li key={t.id}>
        <button type="button" className={`req is-${t.status} ${t.assigneeId ? '' : 'is-nobody'}`} onClick={() => onOpen(story)}>
          <span className="req__top">
            <TaskIcon type={t.type} size={14} />
            <span className="req__label">{t.label}</span>
            {t.assigneeId ? <StatusFlag status={t.status} /> : <NobodyFlag />}
          </span>
          <span className="req__meta">
            <span className="req__slug" style={{ color: `var(--desk-${story.deskId})` }}>{story.slug}</span>
            {story.deskId !== viewerDesk && <span> · from {deskName(story.deskId)}</span>}
            <span> · {nameOf(t.assigneeId)}</span>
            <UrgencyChip hours={hoursUntil(t.dueAt, now)} />
          </span>
        </button>
      </li>
    );
  };
  // Tasks nobody has come first: someone on this desk needs to pick them up.
  const sections = [
    { key: 'nobody', title: 'Needs someone', group: tasks.filter((t) => !t.assigneeId) },
    ...GROUPS.map(({ status, title }) => ({ key: status, title, group: tasks.filter((t) => !!t.assigneeId && t.status === status) })),
  ];
  return (
    <div className="rail__list tasklist">
      {sections.map(({ key, title, group }) => group.length > 0 && (
        <section key={key} className="tasklist__group" aria-label={title}>
          <h3 className="tasklist__title">{title} <span className="rail__count">{group.length}</span></h3>
          <ul>{group.map(row)}</ul>
        </section>
      ))}
    </div>
  );
}

// ---- Reporters, photographers, copy editors: their own work ---------------------

function MyWork({ viewer, tasks, allTasks, storyOf, now, onOpen, onSetStatus, onDecline }: {
  viewer: Person | undefined; tasks: Task[]; allTasks: Task[]; storyOf: (t: Task) => Story | undefined; now: number;
  onOpen: (s: Story) => void; onSetStatus: (t: Task, s: TaskStatus) => void; onDecline: (t: Task) => void;
}) {
  if (!tasks.length) return <p className="rail__empty">Nothing assigned to {viewer?.name.split(' ')[0] ?? 'you'} tonight.</p>;
  return (
    <div className="rail__list tasklist">
      {GROUPS.map(({ status, title }) => {
        const group = tasks.filter((t) => t.status === status);
        if (!group.length) return null;
        return (
          <section key={status} className="tasklist__group" aria-label={title}>
            <h3 className="tasklist__title">{status === 'todo' ? 'Waiting for you to accept' : title} <span className="rail__count">{group.length}</span></h3>
            <ul>
              {group.map((t) => {
                const story = storyOf(t);
                if (!story) return null;
                const start = canSetStatus(t, 'active', allTasks);
                const finish = canSetStatus(t, 'done', allTasks);
                const before = waitingOn(t, allTasks);
                return (
                  <li key={t.id} className={`mine is-${t.status}`}>
                    <div className="req__top">
                      <TaskIcon type={t.type} size={14} />
                      <span className="req__label">{t.label}</span>
                      <UrgencyChip hours={hoursUntil(t.dueAt, now)} />
                    </div>
                    <button type="button" className="mine__story" onClick={() => onOpen(story)}>
                      <span className="req__slug" style={{ color: `var(--desk-${story.deskId})` }}>{story.slug}</span> · {story.headline}
                    </button>
                    {t.blockedReason && <div className="mine__why">{t.blockedReason}</div>}
                    {before.length > 0 && t.status !== 'done' && <div className="mine__why mine__why--wait">After {before.map((b) => b.label).join(', ')}</div>}
                    {t.status !== 'done' && (
                      <div className="mine__actions">
                        {t.status === 'todo' && (
                          <>
                            <button className="btn btn--small btn--ink" disabled={!start.ok} title={start.ok ? undefined : start.reason} onClick={() => onSetStatus(t, 'active')}>Accept</button>
                            <button className="btn btn--small btn--ghost" onClick={() => onDecline(t)}>Can’t do it</button>
                          </>
                        )}
                        {t.status === 'blocked' && (
                          <button className="btn btn--small" disabled={!start.ok} title={start.ok ? undefined : start.reason} onClick={() => onSetStatus(t, 'active')}>I can do it now</button>
                        )}
                        {t.status === 'active' && (
                          <button className="btn btn--small btn--ink" disabled={!finish.ok} title={finish.ok ? undefined : finish.reason} onClick={() => onSetStatus(t, 'done')}>Mark done</button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
