// The Newsroom Map: desks are rows, workflow stages are columns, and each story
// is a bubble in its desk's row and its stage's column. Bubble size = time to the
// next deadline (bigger = sooner). Blocked stories get a dashed red ring, so
// "urgent" and "stuck" never look the same.

import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import { memo, useMemo, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useDroppable } from '@dnd-kit/core';
import type { Desk, Person, Stage, Story, Task } from '../data/types';
import { STAGES } from '../data/types';
import { bubbleRadius, formatCountdown, hoursUntil, urgencyOf } from '../lib/logic';
import { TaskGlyph } from './ui';

export const MAP_W = 1000;
export const MAP_H = 720;
const LABEL_W = 168;
const HEAD_H = 44;
const PAD = 8;
const COL_W = (MAP_W - LABEL_W - PAD) / STAGES.length;

interface Placed { story: Story; r: number; x: number; y: number; hours: number; blockedTask: Task | undefined }

type Node = SimulationNodeDatum & { id: string; r: number };

// Pack the bubbles of each cell with a short, deterministic force run.
function layout(stories: Story[], desks: Desk[], tasks: Task[], now: number): Placed[] {
  const rowH = (MAP_H - HEAD_H - PAD) / desks.length;
  const out: Placed[] = [];
  desks.forEach((desk, row) => {
    STAGES.forEach((stage, col) => {
      const inCell = stories
        .filter((s) => s.deskId === desk.id && s.stage === stage.id)
        .sort((a, b) => a.id.localeCompare(b.id));
      if (!inCell.length) return;
      const x0 = LABEL_W + col * COL_W;
      const y0 = HEAD_H + row * rowH;
      const cx = x0 + COL_W / 2;
      const cy = y0 + rowH / 2;
      const nodes: Node[] = inCell.map((s, i) => {
        const r = bubbleRadius(hoursUntil(s.nextDeadline, now));
        return { id: s.id, r, x: cx + (i - (inCell.length - 1) / 2) * 2 * r, y: cy + (i % 2 ? 6 : -6) };
      });
      const sim = forceSimulation(nodes)
        .force('x', forceX(cx).strength(0.06))
        .force('y', forceY(cy).strength(0.12))
        .force('collide', forceCollide<Node>((d) => d.r + 6).iterations(3))
        .stop();
      for (let i = 0; i < 120; i++) sim.tick();
      nodes.forEach((n, i) => {
        const m = n.r + 6;
        const x = Math.min(Math.max(n.x ?? cx, x0 + m), x0 + COL_W - m);
        const y = Math.min(Math.max(n.y ?? cy, y0 + m), y0 + rowH - m);
        const story = inCell[i];
        out.push({
          story, r: n.r, x, y,
          hours: hoursUntil(story.nextDeadline, now),
          blockedTask: tasks.find((t) => t.storyId === story.id && t.status === 'blocked'),
        });
      });
    });
  });
  return out;
}

// Split a slug onto at most two lines that fit inside the bubble.
function slugLines(slug: string, r: number) {
  const max = Math.max(4, Math.floor((2 * r * 0.84) / 5.5));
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

interface MapProps {
  stories: Story[];
  desks: Desk[];
  tasks: Task[];
  people: Person[];
  now: number;
  selectedId: string | null;
  previewId: string | null;
  draggingStage: Stage | null; // stage of the story being dragged, if any
  onHover: (story: Story | null, rect?: DOMRect) => void;
  onPreview: (story: Story, rect: DOMRect) => void; // first tap on touch
  onSelect: (story: Story) => void;
}

export function NewsroomMap(props: MapProps) {
  const { stories, desks, tasks, people, now, selectedId, draggingStage } = props;
  const placed = useMemo(() => layout(stories, desks, tasks, now), [stories, desks, tasks, now]);
  const rowH = (MAP_H - HEAD_H - PAD) / desks.length;

  return (
    <div className="map" style={{ aspectRatio: `${MAP_W} / ${MAP_H}` }}>
      <svg className="map__svg" viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Newsroom map: stories by desk and stage">
        {/* Desk rows */}
        {desks.map((desk, row) => {
          const y = HEAD_H + row * rowH;
          const editor = people.find((p) => p.deskId === desk.id && p.role.endsWith('editor'));
          return (
            <g key={desk.id}>
              <rect x={0} y={y} width={MAP_W} height={rowH} className={row % 2 ? 'map__row map__row--alt' : 'map__row'} />
              <rect x={0} y={y + 10} width={4} height={rowH - 20} rx={2} style={{ fill: `var(--desk-${desk.id})` }} />
              <text x={16} y={y + rowH / 2 - 4} className="map__desk">{desk.name}</text>
              {editor && <text x={16} y={y + rowH / 2 + 14} className="map__editor">{editor.name}</text>}
            </g>
          );
        })}
        {/* Stage columns */}
        {STAGES.map((stage, col) => {
          const x = LABEL_W + col * COL_W;
          const count = stories.filter((s) => s.stage === stage.id).length;
          return (
            <g key={stage.id}>
              <line x1={x} x2={x} y1={10} y2={MAP_H - PAD} className="map__colrule" />
              <text x={x + COL_W / 2} y={26} className="map__stage">{stage.label.toUpperCase()}</text>
              <text x={x + COL_W / 2} y={39} className="map__count">{count} {count === 1 ? 'story' : 'stories'}</text>
            </g>
          );
        })}
        <line x1={0} x2={MAP_W} y1={HEAD_H} y2={HEAD_H} className="map__headrule" />

        {placed.map((p) => (
          <Bubble key={p.story.id} p={p} selected={p.story.id === selectedId} preview={p.story.id === props.previewId}
            dim={!!selectedId && p.story.id !== selectedId}
            onHover={props.onHover} onPreview={props.onPreview} onSelect={props.onSelect} />
        ))}
      </svg>

      {/* Drop targets for hand-offs: one per stage column (HTML, so dnd-kit can measure them). */}
      <div className={`map__drops ${draggingStage ? 'is-active' : ''}`}>
        {STAGES.map((stage, col) => (
          <StageDropColumn key={stage.id} stage={stage.id} label={stage.label} current={draggingStage === stage.id}
            left={((LABEL_W + col * COL_W) / MAP_W) * 100} width={(COL_W / MAP_W) * 100} />
        ))}
      </div>
    </div>
  );
}

function StageDropColumn({ stage, label, left, width, current }: { stage: Stage; label: string; left: number; width: number; current: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${stage}`, data: { stage } });
  return (
    <div ref={setNodeRef} className={`map__drop ${isOver ? 'is-over' : ''} ${current ? 'is-current' : ''}`}
      style={{ left: `${left}%`, width: `${width}%` }} data-stage={stage}>
      <span className="map__drop-label">{current ? `Already in ${label}` : `Hand off to ${label}`}</span>
    </div>
  );
}

const Bubble = memo(function Bubble({ p, selected, preview, dim, onHover, onPreview, onSelect }: {
  p: Placed; selected: boolean; preview: boolean; dim: boolean;
  onHover: MapProps['onHover']; onPreview: MapProps['onPreview']; onSelect: MapProps['onSelect'];
}) {
  const { story, r, x, y, hours, blockedTask } = p;
  const pointerType = useRef<string>('mouse');
  const lines = r >= 21 ? slugLines(story.slug, r) : [];
  const showTime = r >= 27;
  const color = `var(--desk-${story.deskId})`;
  const u = urgencyOf(hours);
  const rectOf = (el: Element) => el.getBoundingClientRect();
  const textTop = showTime ? -(lines.length * 10) / 2 - 1 : -((lines.length - 1) * 10) / 2 + 3;

  return (
    <g
      className={`bubble ${selected ? 'is-selected' : ''} ${preview ? 'is-preview' : ''} ${dim ? 'is-dim' : ''}`}
      style={{ transform: `translate(${x}px, ${y}px)` }}
      tabIndex={0}
      role="button"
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
      {blockedTask && <circle r={r + 5} className="bubble__blocked" />}
      {(selected || preview) && <circle r={r + (blockedTask ? 10 : 5)} className="bubble__halo" />}
      <circle r={r} className="bubble__body" style={{ fill: color, stroke: color }} />
      {lines.map((line, i) => (
        <text key={i} y={textTop + i * 10} className="bubble__slug">{line}</text>
      ))}
      {showTime && (
        <text y={textTop + lines.length * 10 + 2} className="bubble__time" style={{ fill: `var(--urgency-${u})` }}>
          {formatCountdown(hours)}
        </text>
      )}
      {blockedTask && (
        <g transform={`translate(${(r + 8) * 0.64} ${-(r + 8) * 0.77})`}>
          <circle r={10} className="bubble__badge" />
          <TaskGlyph type={blockedTask.type} x={0} y={0} size={13} color="var(--blocked)" />
        </g>
      )}
    </g>
  );
});
