// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// The Newsroom Map, drawn as the newsroom floor (same idea as the phone prototype).
//
// - Each Print desk is an island: reporters along the top, the desk editor at the
//   head. A story sits in the REPORTING half while the reporter has it and moves to
//   the DESK EDIT half when the editor has it.
// - Stories on the copy desk sit inside the horseshoe ("the rim").
// - Stories ready to publish are pinned to the front-page board by the EIC's office.
// - Red strings run from a story to whoever it's waiting on. Dashed red = not
//   accepted yet, a knot = blocked, solid ink with a check = accepted.
// - Each story is a newspaper page. Every page is the same size, laid out in neat rows
//   (most urgent first, left to right); the countdown color shows how close the deadline is.
// - Click a person to open their panel; drag a page to hand the story off.

import { memo, useMemo, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { Desk, Person, Stage, Story, Task, Weight } from '../data/types';
import { formatCountdown, hoursUntil, initials, loadFor, ownerForStage, urgencyOf, type Check } from '../lib/logic';
import { TaskGlyph } from './ui';

export const MAP_W = 1100;
export const MAP_H = 652;

// Every story page is the same size.
export const PAGE_W = 42;
export const PAGE_H = 52;
const GAP_X = 6;
const GAP_Y = 6;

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
  const table = { x: r.x + 8, y: r.y + 56, w: r.w - 74, h: r.h - 64 };
  const split = table.x + table.w * 0.6;
  // Where pages go: inside each half of the table, clear of the desk stripe on
  // the left and the REPORTING / DESK EDIT labels along the bottom.
  const top = table.y + 8;
  const h = table.h - 30;
  return {
    table,
    split,
    reporting: { x: table.x + 12, y: top, w: split - 6 - (table.x + 12), h },
    desk: { x: split + 6, y: top, w: table.x + table.w - 8 - (split + 6), h },
    editorSeat: { x: r.x + r.w - 30, y: table.y + table.h / 2 - 8 },
    reporterSeat: (i: number) => ({ x: table.x + 28 + i * 48, y: table.y - 18 }),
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
    if (p.role === 'Editor-in-chief') seats.set(p.id, { x: EIC.x + EIC.w / 2, y: EIC.y + 88 });
    else if (p.role === 'Managing editor') seats.set(p.id, { x: ME.x + ME.w / 2, y: ME.y + 88 });
    else if (p.deskId === 'copy') seats.set(p.id, p.role === 'Copy chief' ? { x: COPY.x + 24, y: COPY.y + 132 } : { x: COPY.x + COPY.w - 24, y: COPY.y + 132 });
    else if (p.deskId === 'multimedia') {
      const i = p.role === 'Photo editor' ? 0 : 1 + photographers++;
      seats.set(p.id, { x: MM.x + 59 + i * 88, y: MM.y + 88 });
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

// ---- Page layout -------------------------------------------------------------------
// Pages sit in rows inside their zone, most urgent first. If a zone ever has more
// stories than fit, the pages in a row overlap a little (like a pile of papers)
// instead of shrinking, so every page stays the same size.

interface Placed { story: Story; x: number; y: number; hours: number; blockedTask: Task | undefined; nobodyTask: Task | undefined }

function gridIn(zone: Rect, n: number): Pt[] {
  const cols = Math.max(1, Math.floor((zone.w + GAP_X) / (PAGE_W + GAP_X)));
  const maxRows = Math.max(1, Math.floor((zone.h + GAP_Y) / (PAGE_H + GAP_Y)));
  let perRow = cols;
  let rows = Math.ceil(n / cols);
  let stepX = PAGE_W + GAP_X;
  if (rows > maxRows) {
    rows = maxRows;
    perRow = Math.ceil(n / rows);
    stepX = perRow > 1 ? Math.min(stepX, (zone.w - PAGE_W) / (perRow - 1)) : 0;
  }
  const stepY = PAGE_H + GAP_Y;
  const blockH = PAGE_H + (rows - 1) * stepY;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const inRow = Math.min(perRow, n - row * perRow);
    const rowW = PAGE_W + (inRow - 1) * stepX;
    pts.push({
      x: zone.x + (zone.w - rowW) / 2 + col * stepX + PAGE_W / 2,
      y: zone.y + (zone.h - blockH) / 2 + row * stepY + PAGE_H / 2,
    });
  }
  return pts;
}

function layout(stories: Story[], tasks: Task[], now: number): Placed[] {
  const groups = new Map<string, Story[]>();
  for (const s of stories) {
    const key = s.stage === 'copy' || s.stage === 'ready' ? s.stage : `${s.stage}:${s.deskId}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const out: Placed[] = [];
  groups.forEach((group) => {
    const zone = zoneRect(group[0].stage, group[0].deskId);
    const sorted = [...group].sort((a, b) => a.nextDeadline.localeCompare(b.nextDeadline) || a.id.localeCompare(b.id));
    const pts = gridIn(zone, sorted.length);
    sorted.forEach((story, i) => {
      out.push({
        story, x: pts[i].x, y: pts[i].y,
        hours: hoursUntil(story.nextDeadline, now),
        blockedTask: tasks.find((t) => t.storyId === story.id && t.status === 'blocked'),
        nobodyTask: tasks.find((t) => t.storyId === story.id && !t.assigneeId && t.status !== 'done'),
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
      if (t.storyId !== p.story.id || t.status === 'done' || !t.assigneeId || t.assigneeId === holder) continue;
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
  viewerId?: string; // who is signed in: their seat says "You"
  // A desk head's desk: light up these stories and the strings to these people.
  lens?: { storyIds: Set<string>; personIds: Set<string> } | null;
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
  const lens = props.lens ?? null;
  const seats = useMemo(() => seatMap(people), [people]);
  const placed = useMemo(() => layout(stories, tasks, now), [stories, tasks, now]);
  const zones = useMemo(() => dropZones(desks, people), [desks, people]);
  const allThreads = useMemo(() => threads(placed, tasks, people, seats), [placed, tasks, people, seats]);
  // A person's stories: the ones they wrote, edit, or have an open task on.
  const related = useMemo(() => {
    if (!personId) return lens ? lens.storyIds : null;
    const ids = new Set<string>();
    for (const s of stories) if (s.writerId === personId || s.editorId === personId) ids.add(s.id);
    for (const t of tasks) if (t.assigneeId === personId && t.status !== 'done') ids.add(t.storyId);
    return ids;
  }, [personId, stories, tasks, lens]);
  const isFocused = (th: Thread) => th.storyId === focusId || (!!personId && th.task.assigneeId === personId)
    || (!personId && !!lens && !!th.task.assigneeId && lens.personIds.has(th.task.assigneeId));
  const anyFocus = !!focusId || !!personId || !!lens;
  // Always show the focused story's (or person's) strings; otherwise it depends on the toggle.
  const shown = allThreads.filter((th) =>
    isFocused(th) ||
    stringMode === 'all' ||
    (stringMode === 'waiting' && th.task.status !== 'active') ||
    th.task.status === 'blocked');
  const count = (stage: Stage, deskId?: string) => stories.filter((s) => s.stage === stage && (!deskId || s.deskId === deskId)).length;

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

        {/* Offices: editor-in-chief, managing editor and the photo desk, boxed the same way */}
        {[
          { r: EIC, label: 'EDITOR-IN-CHIEF' },
          { r: ME, label: 'MANAGING EDITOR' },
          { r: MM, label: 'MULTIMEDIA · PHOTO' },
        ].map(({ r, label }) => (
          <g key={label}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={6} className="floor__glass" />
            <rect x={r.x + 4} y={r.y + 4} width={r.w - 8} height={r.h - 8} rx={4} className="floor__glass-inner" />
            <text x={r.x + 14} y={r.y + 24} className="floor__label">{label}</text>
          </g>
        ))}
        {/* Front-page board */}
        <g>
          <rect x={READY.x} y={READY.y} width={READY.w} height={READY.h} rx={6} className="floor__board" />
          <text x={READY.x + 14} y={READY.y + 24} className="floor__label floor__label--ink">FRONT PAGE · READY TO PUBLISH</text>
        </g>
        {/* Print islands */}
        {desks.map((d) => {
          const r = ISLANDS[d.id];
          if (!r) return null;
          const isl = island(r);
          return (
            <g key={d.id}>
              <text x={r.x + 8} y={r.y + 18} className="floor__desk">{d.name}</text>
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
          <path d={`M${COPY.x + 52} ${COPY.y + 200} V${COPY.y + 92} Q${COPY.x + 52} ${COPY.y + 48} ${COPY.x + 96} ${COPY.y + 48} H${COPY.x + COPY.w - 96} Q${COPY.x + COPY.w - 52} ${COPY.y + 48} ${COPY.x + COPY.w - 52} ${COPY.y + 92} V${COPY.y + 200}`}
            className="floor__rim-edge" />
          <path d={`M${COPY.x + 52} ${COPY.y + 200} V${COPY.y + 92} Q${COPY.x + 52} ${COPY.y + 48} ${COPY.x + 96} ${COPY.y + 48} H${COPY.x + COPY.w - 96} Q${COPY.x + COPY.w - 52} ${COPY.y + 48} ${COPY.x + COPY.w - 52} ${COPY.y + 92} V${COPY.y + 200}`}
            className="floor__rim" />
        </g>

        {/* Strings (under the pages and seats) */}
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
          return <Seat key={p.id} person={p} at={at} tasks={tasks} you={p.id === props.viewerId}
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
  // Everyone with a capacity gets a load bar (editors, photographers and reporters).
  const load = person.capacity != null ? loadFor(person, tasks) : null;
  const r = person.isStaff ? 14 : 10;
  const barW = person.isStaff ? 30 : 22;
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
        <g transform={`translate(${-barW / 2} ${r + (person.isStaff ? 4 : 3)})`}>
          <rect width={barW} height={4} rx={2} className="seat__track" />
          <rect width={barW * Math.min(1, load.ratio)} height={4} rx={2} className={`seat__load seat__load--${load.state}`} />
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

// Wrap a slug onto up to three lines that fit across a page, breaking after the
// hyphens (TUITION- / HIKE). A word that's too long on its own is cut with "…".
const SLUG_CHARS = 9;
function slugLines(slug: string, max = SLUG_CHARS, maxLines = 3) {
  const parts = slug.split('-');
  const words = parts.map((p, i) => (i < parts.length - 1 ? `${p}-` : p));
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + w).length <= max || (cur + w).replace(/-$/, '').length <= max) cur += w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  const cut = (l: string) => {
    const t = l.length > max ? l.replace(/-$/, '') : l;
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };
  const out = lines.slice(0, maxLines).map(cut);
  if (lines.length > maxLines) out[maxLines - 1] = `${out[maxLines - 1].replace(/[-…]$/, '').slice(0, max - 1)}…`;
  return out;
}

// The page itself, with no behaviour (also drawn on /styles). Looks like the
// article icons in the Figma prototype: a rounded sheet with a heavy ink outline,
// a masthead band in the desk's color, the slug as the headline, a few grey lines
// of body text, and the countdown at the foot in its urgency color.
const TEXT_LINE = [0.82, 0.66, 0.5];
export function PageArt({ slug, deskId, hours, pinned = false }: { slug: string; deskId: string; hours: number; pinned?: boolean }) {
  const w = PAGE_W;
  const h = PAGE_H;
  const left = -w / 2;
  const top = -h / 2;
  const band = 6;
  const color = `var(--desk-${deskId})`;
  const lines = slugLines(slug);
  const x0 = left + 4.5;
  const lh = 6.6;
  const first = top + 15;
  const last = first + (lines.length - 1) * lh;
  const timeY = top + h - 5;
  const bodyStart = last + 4.5;
  const bodyEnd = timeY - 7.5;
  // Overdue: "1h 36m overdue" doesn't fit across a page, so the page says LATE on
  // its own line (in place of the last line of body text) and the time sits under it.
  const late = hours < 0;
  const bodyLines = Math.max(0, Math.min(late ? (lines.length >= 3 ? 0 : 1) : 3, Math.floor((bodyEnd - bodyStart) / 4.2) + 1));
  return (
    <>
      <rect x={left} y={top} width={w} height={h} rx={4} className="article__page" />
      <path d={`M${left} ${top + band} V${top + 4} Q${left} ${top} ${left + 4} ${top} H${left + w - 4} Q${left + w} ${top} ${left + w} ${top + 4} V${top + band} Z`}
        className="article__band" style={{ fill: color }} />
      <line x1={left + 4} x2={left + w - 4} y1={top + band + 2.5} y2={top + band + 2.5} className="article__rule" />
      {lines.map((line, i) => (
        <text key={i} x={x0} y={first + i * lh} className="article__slug">{line}</text>
      ))}
      {Array.from({ length: bodyLines }, (_, i) => (
        <line key={i} x1={x0} x2={x0 + (w - 9) * TEXT_LINE[i]} y1={bodyStart + i * 4.2} y2={bodyStart + i * 4.2} className="article__text" />
      ))}
      {late && <text x={x0} y={timeY - 7.5} className="article__late">LATE</text>}
      <text x={x0} y={timeY} className="article__time" style={{ fill: `var(--urgency-${urgencyOf(hours)})` }}>
        {formatCountdown(late ? -hours : hours)}
      </text>
      <rect x={left} y={top} width={w} height={h} rx={4} className="article__tint" style={{ fill: color }} />
      <rect x={left} y={top} width={w} height={h} rx={4} className="article__outline" />
      {pinned && <circle cy={top + 1} r={3.2} className="article__pin" />}
    </>
  );
}

// A story on the floor is drawn as a newspaper page (as in the Figma prototype):
// a masthead band in the desk's color, the slug, and the countdown in its urgency
// color. Hover, tap-to-preview and click work as before, and the page can be
// dragged to a spot on the floor to hand the story off.
const Article = memo(function Article({ p, selected, preview, dim, onHover, onPreview, onSelect }: {
  p: Placed; selected: boolean; preview: boolean; dim: boolean;
  onHover: MapProps['onHover']; onPreview: MapProps['onPreview']; onSelect: MapProps['onSelect'];
}) {
  const { story, x, y, hours, blockedTask, nobodyTask } = p;
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `map:${story.id}`, data: { storyId: story.id } });
  // Mouse and touch start a drag; the keyboard opens the story (drag by keyboard from the budget card).
  const { onKeyDown: _keyboardDrag, ...dragListeners } = listeners ?? {};
  void _keyboardDrag;
  const pointerType = useRef<string>('mouse');
  const w = PAGE_W;
  const h = PAGE_H;
  const left = -w / 2;
  const top = -h / 2;
  const rectOf = (el: Element) => el.getBoundingClientRect();
  const ring = blockedTask ? 9 : 4.5;

  // The page is positioned by an outer group so the draggable group itself has no
  // transform: dnd-kit measures the dragged node with its own transform removed,
  // which put the drag card hundreds of pixels away from the cursor.
  return (
    <g className="article-slot" style={{ transform: `translate(${x}px, ${y}px)` }}>
    <g
      ref={setNodeRef as unknown as (el: SVGGElement | null) => void}
      {...dragListeners}
      className={`article ${selected ? 'is-selected' : ''} ${preview ? 'is-preview' : ''} ${dim ? 'is-dim' : ''} ${story.stage === 'ready' ? 'is-pinned' : ''} ${isDragging ? 'is-lifted' : ''}`}
      tabIndex={0}
      role="button"
      aria-roledescription="draggable story"
      aria-label={`${story.slug}: ${story.headline}. Next deadline ${hours < 0 ? formatCountdown(hours) : `in ${formatCountdown(hours)}`}.${blockedTask ? ' Blocked.' : ''}${nobodyTask ? ' A task has nobody on it.' : ''}`}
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
      {blockedTask && <rect x={left - 4.5} y={top - 4.5} width={w + 9} height={h + 9} rx={7} className="article__blocked" />}
      {(selected || preview) && <rect x={left - ring} y={top - ring} width={w + ring * 2} height={h + ring * 2} rx={8} className="article__halo" />}
      <PageArt slug={story.slug} deskId={story.deskId} hours={hours} pinned={story.stage === 'ready'} />
      {blockedTask && (
        <g transform={`translate(${w / 2 + 3} ${top - 3})`}>
          <circle r={9} className="article__badge" />
          <TaskGlyph type={blockedTask.type} x={0} y={0} size={12} color="var(--blocked)" />
        </g>
      )}
      {!blockedTask && nobodyTask && (
        <g transform={`translate(${w / 2 + 3} ${top - 3})`}>
          <title>{`${nobodyTask.label}: nobody on it yet`}</title>
          <circle r={9} className="article__badge article__badge--nobody" />
          <TaskGlyph type={nobodyTask.type} x={0} y={0} size={12} color="var(--ink-2)" />
        </g>
      )}
    </g>
    </g>
  );
});
