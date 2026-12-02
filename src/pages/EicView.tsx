// Editor-in-chief view: the whole newsroom on one screen.
// Left: tonight's budget (draggable story cards, filter by desk and by status, i.e.
// where the story is: reporting, desk edit, copy desk, ready) and staff load.
// Middle: the Newsroom Map. Right: the story clipping or a person's panel, when one is open.
// Stories can be dragged from the budget or straight off the floor; both go through
// the same hand-off rules (lib/logic.ts canHandOff).

import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection,
  useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent, type Modifier,
} from '@dnd-kit/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clipping } from '../components/Clipping';
import { PersonClipping } from '../components/PersonClipping';
import { NewsroomMap, type StringMode } from '../components/NewsroomMap';
import { StoryCard, StoryCardBody } from '../components/StoryCard';
import { DeskFlag, Dropdown, LoadBar, StageFlag, TaskIcon, UrgencyChip } from '../components/ui';
import { RuleError, useStore } from '../data/store';
import type { Stage, Story, Task, TaskStatus } from '../data/types';
import { STAGES, STATUS_LABEL } from '../data/types';
import { canHandOff, hoursUntil, isBlocked, loadFor } from '../lib/logic';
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

export function EicView({ selectedId, selectedPersonId }: { selectedId: string | null; selectedPersonId: string | null }) {
  const { snap, now, handOff, setTaskStatus } = useStore();
  const [tab, setTab] = useState<'budget' | 'staff'>('budget');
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
        text: `${via}: ${story.slug} → ${STAGES.find((s) => s.id === toStage)?.label}${to ? ` (${to.name})` : ''}. Hand-off saved.`,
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
  }, [handOff, showToast, snap]);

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

  const printDesks = useMemo(() => (snap?.desks ?? []).filter((d) => d.kind === 'print').sort((a, b) => a.sort - b.sort), [snap]);
  const budget = useMemo(
    () => [...(snap?.stories ?? [])].sort((a, b) => a.nextDeadline.localeCompare(b.nextDeadline)),
    [snap],
  );
  // Status = where the story is now (same names as the zones on the floor).
  const filtered = budget.filter((s) => (!deskFilter || s.deskId === deskFilter) && (!stageFilter || s.stage === stageFilter));

  if (!snap) return null;

  const selected = selectedId ? snap.stories.find((s) => s.id === selectedId) ?? null : null;
  const selectedPerson = !selected && selectedPersonId ? snap.people.find((p) => p.id === selectedPersonId) ?? null : null;
  const activeStory = activeId ? snap.stories.find((s) => s.id === activeId) ?? null : null;
  const staff = snap.people.filter((p) => p.capacity != null)
    .map((p) => ({ p, load: loadFor(p, snap.tasks) }))
    .sort((a, b) => b.load.ratio - a.load.ratio);
  const overCount = staff.filter((s) => s.load.state === 'over').length;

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
      <div className={`eic ${selected || selectedPerson ? 'has-clipping' : ''}`}>
        <section className="rail" aria-label="Tonight's budget">
          <div className="rail__tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'budget'} className={tab === 'budget' ? 'is-active' : ''} onClick={() => setTab('budget')}>
              Budget <span className="rail__count">{snap.stories.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'staff'} className={tab === 'staff' ? 'is-active' : ''} onClick={() => setTab('staff')}>
              Staff load {overCount > 0 && <span className="rail__count rail__count--alert">{overCount} over</span>}
            </button>
          </div>

          {tab === 'budget' ? (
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
          ) : (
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
                personId={selectedPerson?.id ?? null}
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
            onSetStatus={(task, status) => void doSetStatus(task, status)} />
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

function StoryTooltip({ story, rect, now, deskName, blocked, touch, onOpen }: {
  story: Story; rect: DOMRect | null; now: number; deskName: string; blocked: boolean; touch: boolean; onOpen: () => void;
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
