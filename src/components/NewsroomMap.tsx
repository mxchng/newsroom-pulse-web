// The Newsroom Map, drawn as the newsroom floor (same idea as the phone prototype).
//
// - Each Print desk is an island: reporters along the top, the desk editor at the
//   head. A story sits in the REPORTING half while the reporter has it and moves to
//   the DESK EDIT half when the editor has it.
// - Stories on the copy desk sit inside the horseshoe ("the rim").
// - Stories ready to publish are pinned to the front-page board by the EIC's office.
// - Red strings run from a story to whoever it's waiting on. Dashed red = not
//   accepted yet, a knot = blocked, solid ink with a check = accepted.
// - Each story is a newspaper page; page size = time to the next deadline (bigger = sooner).
// - Click a person to open their panel; drag a page to hand the story off.

import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import { memo, useMemo, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { Desk, Person, Stage, Story, Task, Weight } from '../data/types';
import { bubbleRadius, formatCountdown, hoursUntil, initials, loadFor, ownerForStage, urgencyOf, type Check } from '../lib/logic';
import { TaskGlyph } from './ui';

export const MAP_W = 1100;
export const MAP_H = 652;
const FLOOR_SCALE = 0.82; // pages are a bit smaller on the floor than the bubble scale

type Rect = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

// ---- Floor plan ------------------------------------------------------------------

const ISLANDS: Record<string, Rect> = {
  campus: { x: 16, y: 206, w: 340, h: 204 },
  city: { x: 380, y: 206, w: 340, h: 204 },
  investigations: { x: 744, y: 206, w: 340, h: 204 },
  arts: { x: 16, y: 432, w: 340, h: 204 },
  sports: { x: 380, y: 432, w: 340, h: 204 },
};
const COPY: Rect = { x: 744, y: 432, w: 340, h: 204 };
const READY: Rect = { x: 392, y: 16, w: 382, h: 166 };
const MM: Rect = { x: 790, y: 16, w: 294, h: 166 };
const EIC: Rect = { x: 16, y: 16, w: 196, h: 166 };
const ME: Rect = { x: 226, y: 16, w: 150, h: 166 };

function island(r: Rect) {
  const table = { x: r.x + 8, y: r.y + 50, w: r.w - 74, h: r.h - 82 };
  const split = table.x + table.w * 0.6;
  return {
    table,
    split,
    reporting: { x: table.x, y: table.y, w: split - table.x, h: table.h },
    desk: { x: split, y: table.y, w: table.x + table.w - split, h: table.h },
    editorSeat: { x: r.x + r.w - 30, y: table.y + table.h / 2 - 8 },
    reporterSeat: (i: number) => ({ x: table.x + 28 + i * 48, y: table.y - 12 }),
  };
}
const COPY_INNER: Rect = { x: COPY.x + 78, y: COPY.y + 74, w: 184, h: 122 };
const READY_PINS: Rect = { x: READY.x + 12, y: READY.y + 40, w: READY.w - 24, h: READY.h - 50 };

// Where each stage sits for a story on a given desk.
function zoneRect(stage: Stage, deskId: string): Rect {
  if (stage === 'copy') return COPY_INNER;
  if (stage === 'ready') return READY_PINS;
  const isl = island(ISLANDS[deskId] ?? ISLANDS.campus);
  return stage === 'desk' ? isl.desk : isl.reporting;
}

// Drop zones: the story's own island (reporter half, editor half), the copy desk,
// and the front-page board. That's four targets for any story.
export interface DropZone { id: string; stage: Stage; deskId: string | null; rect: Rect; label: string }
function dropZones(desks: Desk[], people: Person[]): DropZone[] {
  const zones: DropZone[] = [];
  for (const d of desks) {
    const r = ISLANDS[d.id];
    if (!r) continue;
    const isl = island(r);
    const editor = people.find((p) => p.deskId === d.id && p.role.endsWith('editor'));
    zones.push({ id: `zone:reporting:${d.id}`, stage: 'reporting', deskId: d.id, rect: { x: r.x, y: r.y + 26, w: isl.split - r.x, h: r.h - 26 }, label: 'Back to the reporter' });
    zones.push({ id: `zone:desk:${d.id}`, stage: 'desk', deskId: d.id, rect: { x: isl.split, y: r.y + 26, w: r.x + r.w - isl.split, h: r.h - 26 }, label: `Desk edit${editor ? ` · ${editor.name}` : ''}` });
  }
  zones.push({ id: 'zone:copy', stage: 'copy', deskId: null, rect: COPY, label: 'Copy desk' });
  zones.push({ id: 'zone:ready', stage: 'ready', deskId: null, rect: READY, label: 'Ready to publish' });
  return zones;
}

// Where everyone sits.
function seatMap(people: Person[]): Map<string, Pt> {
  const seats = new Map<string, Pt>();
  const reporterIndex: Record<string, number> = {};
  let photographers = 0;
  for (const p of people) {
    if (p.role === 'Editor-in-chief') seats.set(p.id, { x: EIC.x + 98, y: EIC.y + 92 });
    else if (p.role === 'Managing editor') seats.set(p.id, { x: ME.x + 75, y: ME.y + 78 });
    else if (p.deskId === 'copy') seats.set(p.id, p.role === 'Copy chief' ? { x: COPY.x + 24, y: COPY.y + 132 } : { x: COPY.x + COPY.w - 24, y: COPY.y + 132 });
    else if (p.deskId === 'multimedia') {
      const i = p.role === 'Photo editor' ? 0 : 1 + photographers++;
      seats.set(p.id, { x: MM.x + 58 + i * 88, y: MM.y + 80 });
    } else if (ISLANDS[p.deskId]) {
      const isl = island(ISLANDS[p.deskId]);
      if (p.role.endsWith('editor')) seats.set(p.id, isl.editorSeat);
      else {
        const i = reporterIndex[p.deskId] ?? 0;
        reporterIndex[p.deskId] = i + 1;
        seats.set(p.id, isl.reporterSeat(i));
      }
    }
  }
  return seats;
}

// ---- Bubble packing ----------------------------------------------------------------

interface Placed { story: Story; r: number; x: number; y: number; hours: number; blockedTask: Task | undefined }
type Node = SimulationNodeDatum & { id: string; r: number };

function layout(stories: Story[], tasks: Task[], now: number): Placed[] {
  const groups = new Map<string, Story[]>();
  for (const s of stories) {
    const key = s.stage === 'copy' || s.stage === 'ready' ? s.stage : `${s.stage}:${s.deskId}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const out: Placed[] = [];
  groups.forEach((group) => {
    const zone = zoneRect(group[0].stage, group[0].deskId);
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    const sorted = [...group].sort((a, b) => a.id.localeCompare(b.id));
    const nodes: Node[] = sorted.map((s, i) => {
      const r = bubbleRadius(hoursUntil(s.nextDeadline, now)) * FLOOR_SCALE;
      const spread = Math.min(zone.w / (sorted.length + 1), 70);
      return { id: s.id, r, x: cx + (i - (sorted.length - 1) / 2) * spread, y: cy + (i % 2 ? 8 : -8) };
    });
    const sim = forceSimulation(nodes)
      .force('x', forceX(cx).strength(0.05))
      .force('y', forceY(cy).strength(0.1))
      .force('collide', forceCollide<Node>((d) => d.r * 1.12 + 5).iterations(3))
      .stop();
    for (let i = 0; i < 140; i++) {
      sim.tick();
      for (const n of nodes) {
        const mx = n.r * 0.78 + 5; // half page width
        const my = n.r + 5;        // half page height
        n.x = Math.min(Math.max(n.x ?? cx, zone.x + mx), zone.x + zone.w - mx);
        n.y = Math.min(Math.max(n.y ?? cy, zone.y + my), zone.y + zone.h - my);
      }
    }
    nodes.forEach((n, i) => {
      const story = sorted[i];
      out.push({
        story, r: n.r, x: n.x ?? cx, y: n.y ?? cy,
        hours: hoursUntil(story.nextDeadline, now),
        blockedTask: tasks.find((t) => t.storyId === story.id && t.status === 'blocked'),
      });
    });
  });
  return out;
}

// ---- Strings ------------------------------------------------------------------------

export type StringMode = 'blocked' | 'waiting' | 'all';
const STRING_W: Record<Weight, string> = { S: 'var(--weight-s)', M: 'var(--weight-m)', L: 'var(--weight-l)' };

interface Thread { id: string; storyId: string; task: Task; from: Pt; to: Pt; c: Pt }

function threads(placed: Placed[], tasks: Task[], people: Person[], seats: Map<string, Pt>): Thread[] {
  const out: Thread[] = [];
  for (const p of placed) {
    const holder = ownerForStage(p.story, p.story.stage, people);
    for (const t of tasks) {
      if (t.storyId !== p.story.id || t.status === 'done' || t.assigneeId === holder) continue;
      const to = seats.get(t.assigneeId);
      if (!to) continue;
      const from = { x: p.x, y: p.y };
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      // A string hangs: pull the control point down a little, more for long ones.
      const c = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 18 + dist * 0.12 };
      out.push({ id: t.id, storyId: p.story.id, task: t, from, to, c });
    }
  }
  return out;
}

const qAt = (t: number, a: Pt, c: Pt, b: Pt) => ({
  x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
  y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
});

// ---- Component ----------------------------------------------------------------------

interface MapProps {
  stories: Story[];
  desks: Desk[]; // print desks (one island each)
  tasks: Task[];
  people: Person[];
  now: number;
  selectedId: string | null;
  previewId: string | null;
  focusId: string | null; // hovered / previewed / selected story: always show its strings
  personId: string | null; // selected person: light up their stories and strings
  stringMode: StringMode;
  dragging: { deskId: string; stage: Stage } | null;
  dropCheck: ((stage: Stage) => Check) | null; // the rules, for the story being dragged
  onSelectPerson: (person: Person) => void;
  onHover: (story: Story | null, rect?: DOMRect) => void;
  onPreview: (story: Story, rect: DOMRect) => void; // first tap on touch
  onSelect: (story: Story) => void;
}

export function NewsroomMap(props: MapProps) {
  const { stories, desks, tasks, people, now, selectedId, focusId, personId, stringMode, dragging, dropCheck } = props;
  const seats = useMemo(() => seatMap(people), [people]);
  const placed = useMemo(() => layout(stories, tasks, now), [stories, tasks, now]);
  const zones = useMemo(() => dropZones(desks, people), [desks, people]);
  const allThreads = useMemo(() => threads(placed, tasks, people, seats), [placed, tasks, people, seats]);
  // A person's stories: the ones they wrote, edit, or have an open task on.
  const related = useMemo(() => {
    if (!personId) return null;
    const ids = new Set<string>();
    for (const s of stories) if (s.writerId === personId || s.editorId === personId) ids.add(s.id);
    for (const t of tasks) if (t.assigneeId === personId && t.status !== 'done') ids.add(t.storyId);
    return ids;
  }, [personId, stories, tasks]);
  const isFocused = (th: Thread) => th.storyId === focusId || (!!personId && th.task.assigneeId === personId);
  const anyFocus = !!focusId || !!personId;
  // Always show the focused story's (or person's) strings; otherwise it depends on the toggle.
  const shown = allThreads.filter((th) =>
    isFocused(th) ||
    stringMode === 'all' ||
    (stringMode === 'waiting' && th.task.status !== 'active') ||
    th.task.status === 'blocked');
  const count = (stage: Stage, deskId?: string) => stories.filter((s) => s.stage === stage && (!deskId || s.deskId === deskId)).length;
  const deskStories = (deskId: string) => stories.filter((s) => s.deskId === deskId && (s.stage === 'reporting' || s.stage === 'desk')).length;

  return (
    <div className="map floor" style={{ aspectRatio: `${MAP_W} / ${MAP_H}` }}>
      <svg className="map__svg" viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Newsroom floor: stories at the desk that has them">
        <defs>
          <pattern id="carpet" width="22" height="22" patternUnits="userSpaceOnUse">
            <path d="M22 0H0V22" fill="none" className="floor__grid" />
          </pattern>
        </defs>
        <rect width={MAP_W} height={MAP_H} className="floor__bg" />
        <rect width={MAP_W} height={MAP_H} fill="url(#carpet)" />

        {/* EIC's glass office */}
        <g>
          <rect x={EIC.x} y={EIC.y} width={EIC.w} height={EIC.h} rx={6} className="floor__glass" />
          <rect x={EIC.x + 4} y={EIC.y + 4} width={EIC.w - 8} height={EIC.h - 8} rx={4} className="floor__glass-inner" />
          <text x={EIC.x + 14} y={EIC.y + 24} className="floor__label">EDITOR-IN-CHIEF</text>
          <rect x={EIC.x + 48} y={EIC.y + 124} width={100} height={22} rx={4} className="floor__furniture" />
        </g>
        {/* Managing editor */}
        <g>
          <text x={ME.x + 8} y={ME.y + 24} className="floor__label">MANAGING EDITOR</text>
          <rect x={ME.x + 25} y={ME.y + 124} width={100} height={22} rx={4} className="floor__furniture" />
        </g>
        {/* Front-page board */}
        <g>
          <rect x={READY.x} y={READY.y} width={READY.w} height={READY.h} rx={6} className="floor__board" />
          <text x={READY.x + 14} y={READY.y + 24} className="floor__label floor__label--ink">FRONT PAGE · READY TO PUBLISH</text>
          <text x={READY.x + READY.w - 14} y={READY.y + 24} className="floor__count" textAnchor="end">{count('ready')} pinned</text>
        </g>
        {/* Multimedia */}
        <g>
          <text x={MM.x + 8} y={MM.y + 24} className="floor__label">MULTIMEDIA · PHOTO</text>
          <rect x={MM.x + 16} y={MM.y + 124} width={MM.w - 32} height={22} rx={4} className="floor__furniture" />
        </g>
        {/* Print islands */}
        {desks.map((d) => {
          const r = ISLANDS[d.id];
          if (!r) return null;
          const isl = island(r);
          return (
            <g key={d.id}>
              <text x={r.x + 8} y={r.y + 18} className="floor__desk">{d.name}</text>
              <text x={r.x + r.w - 8} y={r.y + 18} className="floor__count" textAnchor="end">{deskStories(d.id)} on the desk</text>
              <rect x={isl.table.x} y={isl.table.y} width={isl.table.w} height={isl.table.h} rx={14} className="floor__table" style={{ stroke: `var(--desk-${d.id})` }} />
              <rect x={isl.table.x} y={isl.table.y} width={6} height={isl.table.h} rx={3} style={{ fill: `var(--desk-${d.id})` }} />
              <line x1={isl.split} x2={isl.split} y1={isl.table.y + 8} y2={isl.table.y + isl.table.h - 8} className="floor__split" />
              <text x={isl.table.x + 14} y={isl.table.y + isl.table.h - 8} className="floor__zone">REPORTING · {count('reporting', d.id)}</text>
              <text x={isl.split + 8} y={isl.table.y + isl.table.h - 8} className="floor__zone">DESK EDIT · {count('desk', d.id)}</text>
            </g>
          );
        })}
        {/* Copy desk: the rim */}
        <g>
          <text x={COPY.x + 8} y={COPY.y + 18} className="floor__desk">Copy desk</text>
          <text x={COPY.x + COPY.w - 8} y={COPY.y + 18} className="floor__count" textAnchor="end">{count('copy')} on the rim</text>
          <path d={`M${COPY.x + 52} ${COPY.y + 200} V${COPY.y + 92} Q${COPY.x + 52} ${COPY.y + 48} ${COPY.x + 96} ${COPY.y + 48} H${COPY.x + COPY.w - 96} Q${COPY.x + COPY.w - 52} ${COPY.y + 48} ${COPY.x + COPY.w - 52} ${COPY.y + 92} V${COPY.y + 200}`}
            className="floor__rim-edge" />
          <path d={`M${COPY.x + 52} ${COPY.y + 200} V${COPY.y + 92} Q${COPY.x + 52} ${COPY.y + 48} ${COPY.x + 96} ${COPY.y + 48} H${COPY.x + COPY.w - 96} Q${COPY.x + COPY.w - 52} ${COPY.y + 48} ${COPY.x + COPY.w - 52} ${COPY.y + 92} V${COPY.y + 200}`}
            className="floor__rim" />
        </g>

        {/* Strings (under the bubbles and seats) */}
        <g className="strings">
          {shown.map((th) => {
            const waiting = th.task.status !== 'active';
            const focused = isFocused(th);
            const dim = anyFocus && !focused;
            const knot = qAt(0.5, th.from, th.c, th.to);
            const tick = qAt(0.82, th.from, th.c, th.to);
            return (
              <g key={th.id} className={`string ${waiting ? 'string--waiting' : 'string--accepted'} ${dim ? 'is-dim' : ''}`} data-task={th.id}>
                {/* Thickness = task weight for the story you're looking at (and blocked ones). */}
                <path d={`M${th.from.x} ${th.from.y} Q${th.c.x} ${th.c.y} ${th.to.x} ${th.to.y}`}
                  style={{ strokeWidth: focused || th.task.status === 'blocked' ? STRING_W[th.task.weight] : '1.2px' }} />
                {th.task.status === 'blocked' && (
                  <g transform={`translate(${knot.x} ${knot.y})`} className="string__knot">
                    <circle r={5.5} />
                    <path d="M-3 -3 3 3M3 -3 -3 3" />
                  </g>
                )}
                {!waiting && (
                  <g transform={`translate(${tick.x} ${tick.y})`} className="string__check">
                    <circle r={6} />
                    <path d="m-2.8 0.2 1.9 1.9 3.6-3.8" />
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* People */}
        {people.map((p) => {
          const at = seats.get(p.id);
          if (!at) return null;
          return <Seat key={p.id} person={p} at={at} tasks={tasks} you={p.role === 'Editor-in-chief'}
            selected={p.id === personId} dim={!!personId && p.id !== personId} onSelect={props.onSelectPerson} />;
        })}

        {/* Stories */}
        {placed.map((p) => (
          <Article key={p.story.id} p={p} selected={p.story.id === selectedId} preview={p.story.id === props.previewId}
            dim={(!!selectedId && p.story.id !== selectedId) || (!!related && !related.has(p.story.id))}
            onHover={props.onHover} onPreview={props.onPreview} onSelect={props.onSelect} />
        ))}
      </svg>

      {/* Drop targets (HTML so dnd-kit can measure them). Only the four that make
          sense for the dragged story are switched on. */}
      <div className={`map__drops ${dragging ? 'is-active' : ''}`}>
        {zones.map((z) => {
          const enabled = !!dragging && (z.deskId === null || z.deskId === dragging.deskId);
          const current = !!dragging && enabled && z.stage === dragging.stage;
          // Spots the rules don't allow stay droppable (so a drop explains why), but look refused.
          const check = enabled && !current && dropCheck ? dropCheck(z.stage) : null;
          return <FloorDropZone key={z.id} zone={z} enabled={enabled} current={current} refused={check && !check.ok ? check.short : null} />;
        })}
      </div>
    </div>
  );
}

function FloorDropZone({ zone, enabled, current, refused }: { zone: DropZone; enabled: boolean; current: boolean; refused: string | null }) {
  const { setNodeRef, isOver } = useDroppable({ id: zone.id, data: { stage: zone.stage }, disabled: !enabled });
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div ref={setNodeRef}
      className={`map__drop ${enabled ? 'is-enabled' : ''} ${isOver ? 'is-over' : ''} ${current ? 'is-current' : ''} ${refused ? 'is-refused' : ''}`}
      style={{ left: pct(zone.rect.x, MAP_W), top: pct(zone.rect.y, MAP_H), width: pct(zone.rect.w, MAP_W), height: pct(zone.rect.h, MAP_H) }}
      data-zone={zone.id} data-stage={zone.stage}>
      <span className="map__drop-label">{current ? 'It’s here now' : refused ? `${zone.label} · ${refused}` : zone.label}</span>
    </div>
  );
}

// People are clickable, like stories: their panel opens on the right.
const Seat = memo(function Seat({ person, at, tasks, you, selected, dim, onSelect }: {
  person: Person; at: Pt; tasks: Task[]; you: boolean; selected: boolean; dim: boolean; onSelect: (p: Person) => void;
}) {
  const load = person.isStaff ? loadFor(person, tasks) : null;
  const r = person.isStaff ? 14 : 10;
  return (
    <g className={`seat ${person.isStaff ? 'seat--staff' : 'seat--reporter'} ${selected ? 'is-selected' : ''} ${dim ? 'is-dim' : ''}`}
      transform={`translate(${at.x} ${at.y})`} data-person={person.id}
      role="button" tabIndex={0}
      aria-label={`${person.name}, ${person.role}${load ? `, ${load.points} of ${load.capacity} points tonight` : ''}. Open their panel.`}
      onClick={() => onSelect(person)}
      onKeyDown={(e: KeyboardEvent<SVGGElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(person); } }}>
      <title>{`${person.name} · ${person.role}${load ? ` · ${load.points}/${load.capacity} pts tonight` : ''}`}</title>
      {selected && <circle r={r + 5} className="seat__halo" />}
      <circle r={r + 6} className="seat__hit" />
      <circle r={r} className="seat__dot" style={{ stroke: `var(--desk-${person.deskId})` }} />
      <text y={person.isStaff ? 3.5 : 3} className={person.isStaff ? 'seat__initials' : 'seat__initials seat__initials--sm'}>{initials(person.name)}</text>
      {load && (
        <g transform={`translate(-15 ${r + 4})`}>
          <rect width={30} height={4} rx={2} className="seat__track" />
          <rect width={30 * Math.min(1, load.ratio)} height={4} rx={2} className={`seat__load seat__load--${load.state}`} />
        </g>
      )}
      {person.isStaff && <text y={r + 20} className="seat__name">{person.name}</text>}
      {you && (
        <g transform={`translate(${r + 6} ${-r + 2})`}>
          <rect width={26} height={14} rx={3} className="seat__you" />
          <text x={13} y={10} className="seat__you-text">You</text>
        </g>
      )}
    </g>
  );
});

// Split a slug onto at most two lines that fit across the page.
function slugLines(slug: string, width: number) {
  const max = Math.max(4, Math.floor((width * 0.86) / 4.9));
  if (slug.length <= max) return [slug];
  const parts = slug.split('-');
  let best = [slug.slice(0, max - 1) + '…'];
  for (let i = 1; i < parts.length; i++) {
    const a = parts.slice(0, i).join('-');
    const b = parts.slice(i).join('-');
    if (a.length <= max && b.length <= max) return [a, b];
    if (a.length <= max) best = [a, b.length > max ? b.slice(0, max - 1) + '…' : b];
  }
  return best;
}

// A story on the floor is drawn as a newspaper page (as in the Figma prototype):
// a masthead band in the desk's color, the slug, and the countdown. Page size
// still means "due sooner". Hover, tap-to-preview and click work as before, and
// the page can be dragged to a spot on the floor to hand the story off.
const PAGE_W = 1.56; // page width / r
const PAGE_H = 2;    // page height / r

const Article = memo(function Article({ p, selected, preview, dim, onHover, onPreview, onSelect }: {
  p: Placed; selected: boolean; preview: boolean; dim: boolean;
  onHover: MapProps['onHover']; onPreview: MapProps['onPreview']; onSelect: MapProps['onSelect'];
}) {
  const { story, r, x, y, hours, blockedTask } = p;
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `map:${story.id}`, data: { storyId: story.id } });
  // Mouse and touch start a drag; the keyboard opens the story (drag by keyboard from the budget card).
  const { onKeyDown: _keyboardDrag, ...dragListeners } = listeners ?? {};
  void _keyboardDrag;
  const pointerType = useRef<string>('mouse');
  const w = r * PAGE_W;
  const h = r * PAGE_H;
  const left = -w / 2;
  const top = -h / 2;
  const band = Math.max(4, h * 0.15);
  const lines = r >= 15 ? slugLines(story.slug, w) : [];
  const showTime = r >= 21;
  const color = `var(--desk-${story.deskId})`;
  const u = urgencyOf(hours);
  const rectOf = (el: Element) => el.getBoundingClientRect();
  const lh = 8.5;
  const block = lines.length * lh + (showTime ? lh + 1.5 : 0);
  const firstBaseline = top + band + (h - band - block) / 2 + 6.5;
  const ring = blockedTask ? 9 : 4.5;

  return (
    <g
      ref={setNodeRef as unknown as (el: SVGGElement | null) => void}
      {...dragListeners}
      className={`article ${selected ? 'is-selected' : ''} ${preview ? 'is-preview' : ''} ${dim ? 'is-dim' : ''} ${story.stage === 'ready' ? 'is-pinned' : ''} ${isDragging ? 'is-lifted' : ''}`}
      style={{ transform: `translate(${x}px, ${y}px)` }}
      tabIndex={0}
      role="button"
      aria-roledescription="draggable story"
      aria-label={`${story.slug}: ${story.headline}. Next deadline in ${formatCountdown(hours)}.${blockedTask ? ' Blocked.' : ''}`}
      data-story={story.id}
      onPointerDown={(e: PointerEvent<SVGGElement>) => { pointerType.current = e.pointerType; }}
      onPointerEnter={(e: PointerEvent<SVGGElement>) => { if (e.pointerType === 'mouse') onHover(story, rectOf(e.currentTarget)); }}
      onPointerLeave={(e: PointerEvent<SVGGElement>) => { if (e.pointerType === 'mouse') onHover(null); }}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) onHover(story, rectOf(e.currentTarget)); }}
      onBlur={() => onHover(null)}
      onClick={(e: MouseEvent<SVGGElement>) => {
        // Touch has no hover: the first tap shows the title, the second opens it.
        if (pointerType.current === 'touch' && !preview) onPreview(story, rectOf(e.currentTarget));
        else onSelect(story);
        pointerType.current = 'mouse';
      }}
      onKeyDown={(e: KeyboardEvent<SVGGElement>) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(story); }
      }}
    >
      {blockedTask && <rect x={left - 4.5} y={top - 4.5} width={w + 9} height={h + 9} rx={5} className="article__blocked" />}
      {(selected || preview) && <rect x={left - ring} y={top - ring} width={w + ring * 2} height={h + ring * 2} rx={6} className="article__halo" />}
      <rect x={left + 2.5} y={top + 2.5} width={w} height={h} rx={2.5} className="article__sheet" />
      <rect x={left} y={top} width={w} height={h} rx={2.5} className="article__page" style={{ stroke: color }} />
      <rect x={left} y={top} width={w} height={h} rx={2.5} className="article__tint" style={{ fill: color }} />
      <path d={`M${left} ${top + band} V${top + 2.5} Q${left} ${top} ${left + 2.5} ${top} H${left + w - 2.5} Q${left + w} ${top} ${left + w} ${top + 2.5} V${top + band} Z`}
        className="article__band" style={{ fill: color }} />
      {lines.length === 0 && [0.34, 0.56, 0.78].map((f, i) => (
        <line key={i} x1={left + w * 0.18} x2={left + w * (i === 2 ? 0.58 : 0.82)} y1={top + h * f} y2={top + h * f} className="article__rule" />
      ))}
      {lines.map((line, i) => (
        <text key={i} y={firstBaseline + i * lh} className="article__slug">{line}</text>
      ))}
      {showTime && (
        <text y={firstBaseline + lines.length * lh + 1.5} className="article__time" style={{ fill: `var(--urgency-${u})` }}>
          {formatCountdown(hours)}
        </text>
      )}
      {story.stage === 'ready' && <circle cy={top + 1} r={3.2} className="article__pin" />}
      {blockedTask && (
        <g transform={`translate(${w / 2 + 3} ${top - 3})`}>
          <circle r={9} className="article__badge" />
          <TaskGlyph type={blockedTask.type} x={0} y={0} size={12} color="var(--blocked)" />
        </g>
      )}
    </g>
  );
});
