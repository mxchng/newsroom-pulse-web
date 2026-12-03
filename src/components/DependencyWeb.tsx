// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Dependency Web for one story: the story in the middle, its tasks around it,
// and the people doing those tasks on the outside. Line thickness = task weight
// (S/M/L), dashed red = blocked, arrows between tasks = "has to happen first",
// and a "blocks N" tag on any task that other open tasks are waiting on. The task
// being edited in the panel below is highlighted with its arrows.
//
// Task boxes are sized to their (wrapped) names, the rings grow only as far as
// needed to keep boxes and people apart, every line starts and stops at the edge
// of what it connects, and the picture is cropped to what's drawn.

import type { Person, Story, Task } from '../data/types';
import { STATUS_LABEL } from '../data/types';
import { blocksOf, loadFor, initials } from '../lib/logic';
import { TaskGlyph, weightVar } from './ui';

const STORY_R = 40;
const PERSON_R = 17;
const TW = 150; // task box width: room for ~17 characters of the name per line
const LABEL_X = 30; // where the name starts (after the icon)
const LINE_H = 13;
const LABEL_CHARS = 17;
const CHAR_W = 6.4; // rough width of an 11px Inter character, for collision checks
const MIN_W = 400; // don't blow up a story with one task to fill the panel
const PAD = 10;

type Pt = { x: number; y: number };
type Box = { x: number; y: number; hw: number; hh: number }; // centre + half sizes

const rad = (deg: number) => (deg * Math.PI) / 180;
const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
// The task ring is wider than it is tall, because the boxes are.
const onRing = (deg: number, r: number): Pt => ({ x: r * 1.3 * Math.cos(rad(deg)), y: r * Math.sin(rad(deg)) });

function circularMean(degs: number[]) {
  const x = degs.reduce((s, d) => s + Math.cos(rad(d)), 0);
  const y = degs.reduce((s, d) => s + Math.sin(rad(d)), 0);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function freeAngle(used: number[]) {
  let best = 90;
  let bestGap = -1;
  for (let a = -180; a < 180; a += 15) {
    const gap = used.length ? Math.min(...used.map((u) => angleGap(a, u))) : 360;
    if (gap > bestGap + 0.01) { best = a; bestGap = gap; }
  }
  return best;
}

function fit(text: string, max: number) {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

// Break a task name into lines of up to `max` characters, at spaces. A single word
// longer than a line is split (it never is with real task names).
function wrap(text: string, max = LABEL_CHARS) {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/)) {
    let w = word;
    while (w.length > max) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, max)); w = w.slice(max); }
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

const overlaps = (a: Box, b: Box, gap: number) => Math.abs(a.x - b.x) < a.hw + b.hw + gap && Math.abs(a.y - b.y) < a.hh + b.hh + gap;
const inBox = (p: Pt, b: Box, grow = 0) => Math.abs(p.x - b.x) < b.hw + grow && Math.abs(p.y - b.y) < b.hh + grow;
const boxHitsCircle = (b: Box, c: Pt, r: number) => {
  const dx = Math.max(Math.abs(c.x - b.x) - b.hw, 0);
  const dy = Math.max(Math.abs(c.y - b.y) - b.hh, 0);
  return Math.hypot(dx, dy) < r;
};

// Where the line from a box's centre towards `toward` leaves the box.
function boxEdge(b: Box, toward: Pt, gap = 0): Pt {
  const dx = toward.x - b.x;
  const dy = toward.y - b.y;
  if (!dx && !dy) return { x: b.x, y: b.y };
  const t = Math.min(dx ? (b.hw + gap) / Math.abs(dx) : Infinity, dy ? (b.hh + gap) / Math.abs(dy) : Infinity);
  return { x: b.x + dx * t, y: b.y + dy * t };
}
function circleEdge(c: Pt, r: number, toward: Pt): Pt {
  const d = Math.hypot(toward.x - c.x, toward.y - c.y) || 1;
  return { x: c.x + ((toward.x - c.x) / d) * r, y: c.y + ((toward.y - c.y) / d) * r };
}
const qAt = (t: number, a: Pt, c: Pt, b: Pt): Pt => ({
  x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
  y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
});

interface Props {
  story: Story;
  storyTasks: Task[];
  allTasks: Task[];
  people: Person[];
  selectedPersonId: string | null;
  onSelectPerson: (id: string | null) => void;
  focusTaskId?: string | null;
}

// Order the tasks around the ring so tasks that depend on each other sit next
// to each other (fewer arrows crossing the middle). Brute force is fine: a story
// has at most a handful of tasks.
function ringOrder(tasks: Task[]): Task[] {
  if (tasks.length < 3 || tasks.length > 7) return tasks;
  const idx = new Map(tasks.map((t, i) => [t.id, i]));
  const edges = tasks.flatMap((t, i) => t.dependsOn.filter((d) => idx.has(d)).map((d) => [idx.get(d)!, i]));
  if (!edges.length) return tasks;
  const n = tasks.length;
  let best: number[] = tasks.map((_, i) => i);
  let bestCost = Infinity;
  const perm = (prefix: number[], rest: number[]) => {
    if (!rest.length) {
      const pos = new Map(prefix.map((t, p) => [t, p]));
      let cost = 0;
      for (const [a, b] of edges) {
        const d = Math.abs(pos.get(a)! - pos.get(b)!);
        cost += Math.min(d, n - d) - 1;
      }
      if (cost < bestCost) { bestCost = cost; best = prefix; }
      return;
    }
    rest.forEach((r, i) => perm([...prefix, r], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  perm([0], tasks.map((_, i) => i).slice(1));
  return best.map((i) => tasks[i]);
}

const STORY: Pt = { x: 0, y: 0 }; // everything is laid out around (0, 0), then cropped

export function DependencyWeb({ story, storyTasks: unordered, allTasks, people, selectedPersonId, onSelectPerson, focusTaskId = null }: Props) {
  const storyTasks = ringOrder(unordered);
  const n = storyTasks.length;
  const taskAngle = new Map<string, number>();
  storyTasks.forEach((t, i) => taskAngle.set(t.id, n === 1 ? -90 : -90 + (360 * (i + 0.5)) / n));

  // ---- Task boxes: sized to the wrapped name; push the ring out until none touch.
  const labels = new Map(storyTasks.map((t) => [t.id, wrap(t.label)]));
  const height = (id: string) => 14 + labels.get(id)!.length * LINE_H + 14;
  let ringR = 70;
  const boxesAt = (r: number) => new Map(storyTasks.map((t) => {
    const p = onRing(taskAngle.get(t.id)!, r);
    return [t.id, { x: p.x, y: p.y, hw: TW / 2, hh: height(t.id) / 2 } as Box];
  }));
  let boxes = boxesAt(ringR);
  const crowded = (bs: Map<string, Box>) => {
    const list = [...bs.values()];
    return list.some((b, i) => boxHitsCircle(b, STORY, STORY_R + 14) || list.slice(i + 1).some((o) => overlaps(b, o, 12)));
  };
  while (crowded(boxes) && ringR < 400) { ringR += 4; boxes = boxesAt(ringR); }
  const box = (id: string) => boxes.get(id)!;

  // ---- People: assignees sit behind their task; writer and editor fill the gaps.
  const placedPeople: { person: Person; angle: number; taskIds: string[]; role: string }[] = [];
  const byPerson = new Map<string, string[]>();
  storyTasks.forEach((t) => { if (t.assigneeId) byPerson.set(t.assigneeId, [...(byPerson.get(t.assigneeId) ?? []), t.id]); });
  byPerson.forEach((taskIds, pid) => {
    const person = people.find((p) => p.id === pid);
    if (person) placedPeople.push({ person, angle: circularMean(taskIds.map((id) => taskAngle.get(id)!)), taskIds, role: person.role });
  });
  for (const [pid, role] of [[story.writerId, 'Byline'], [story.editorId, 'Desk editor']] as const) {
    if (byPerson.has(pid)) continue;
    const person = people.find((p) => p.id === pid);
    if (!person) continue;
    const used = [...taskAngle.values(), ...placedPeople.map((p) => p.angle)];
    placedPeople.push({ person, angle: freeAngle(used), taskIds: [], role });
  }

  // Each person moves out along their angle until their dot, load bar and name
  // clear the story, every task box and the people already placed.
  const taken: Box[] = [...boxes.values()];
  const people2 = placedPeople.map((pp) => {
    const load = pp.person.capacity != null ? loadFor(pp.person, allTasks) : null;
    const up = Math.sin(rad(pp.angle)) < -0.25; // label above the dot in the top half
    const nameW = pp.person.name.length * CHAR_W;
    // The dot plus its name (and load bar) as one box, offset above or below the dot.
    const extent = (p: Pt): Box => {
      const below = (load ? 38 : 31) + 4;
      const above = -(load ? 31 : 24) - 12;
      const top = up ? p.y + above : p.y - PERSON_R;
      const bottom = up ? p.y + PERSON_R : p.y + below;
      return { x: p.x, y: (top + bottom) / 2, hw: Math.max(PERSON_R, nameW / 2), hh: (bottom - top) / 2 };
    };
    let r = ringR + 30;
    let p = onRing(pp.angle, r);
    while (r < 600 && (boxHitsCircle(extent(p), STORY, STORY_R + 8) || taken.some((b) => overlaps(extent(p), b, 8)))) {
      r += 4;
      p = onRing(pp.angle, r);
    }
    taken.push(extent(p));
    return { ...pp, at: p, load, up, extent: extent(p) };
  });

  // ---- Dependency arrows: try a few bends and keep the first that stays clear of
  // the story and of every box (its own two included, past the ends).
  const deps = storyTasks.flatMap((t) => t.dependsOn.filter((d) => taskAngle.has(d)).map((depId) => {
    const from = box(depId);
    const to = box(t.id);
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const out = Math.hypot(mx, my) > 1 ? { x: mx / Math.hypot(mx, my), y: my / Math.hypot(mx, my) } : { x: 0, y: -1 };
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const perp = { x: -(to.y - from.y) / len, y: (to.x - from.x) / len };
    const candidates: Pt[] = [];
    for (const bend of [20, 40, 65, 95, 130, 170]) candidates.push({ x: mx + out.x * bend, y: my + out.y * bend });
    for (const bend of [60, 110, 160, 220]) for (const s of [1, -1]) candidates.push({ x: mx + perp.x * bend * s, y: my + perp.y * bend * s });
    const others = [...boxes.entries()].filter(([id]) => id !== depId && id !== t.id).map(([, b]) => b);
    const hits = (c: Pt) => {
      const a = boxEdge(from, c, 2);
      const b = boxEdge(to, c, 6);
      let count = 0;
      for (let i = 1; i < 24; i++) {
        const q = qAt(i / 24, a, c, b);
        if (Math.hypot(q.x, q.y) < STORY_R + 4) count++;
        if (others.some((o) => inBox(q, o, 4))) count++;
        if (i > 2 && i < 22 && (inBox(q, from, -1) || inBox(q, to, -1))) count++;
      }
      return count;
    };
    let best = candidates[0];
    let bestHits = Infinity;
    for (const c of candidates) {
      const h = hits(c);
      if (h < bestHits) { best = c; bestHits = h; }
      if (h === 0) break;
    }
    const a = boxEdge(from, best, 2);
    const b = boxEdge(to, best, 6);
    return { key: `${depId}->${t.id}`, a, c: best, b, focus: depId === focusTaskId || t.id === focusTaskId };
  }));

  // ---- Crop to what's drawn.
  const xs: number[] = [-STORY_R, STORY_R];
  const ys: number[] = [-STORY_R, STORY_R];
  for (const b of boxes.values()) { xs.push(b.x - b.hw, b.x + b.hw); ys.push(b.y - b.hh, b.y + b.hh); }
  for (const p of people2) { xs.push(p.extent.x - p.extent.hw, p.extent.x + p.extent.hw); ys.push(p.extent.y - p.extent.hh, p.extent.y + p.extent.hh); }
  for (const d of deps) for (let i = 0; i <= 10; i++) { const q = qAt(i / 10, d.a, d.c, d.b); xs.push(q.x); ys.push(q.y); }
  let minX = Math.min(...xs) - PAD;
  let maxX = Math.max(...xs) + PAD;
  const minY = Math.min(...ys) - PAD;
  const maxY = Math.max(...ys) + PAD;
  if (maxX - minX < MIN_W) { const grow = (MIN_W - (maxX - minX)) / 2; minX -= grow; maxX += grow; }

  return (
    <svg className="web" viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} role="img" aria-label={`Dependency web for ${story.slug}`}>
      <defs>
        <marker id="web-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 1 9 5 0 9z" style={{ fill: 'var(--ink-2)' }} />
        </marker>
      </defs>

      {/* person → task / story lines, edge to edge */}
      {people2.map(({ person, at, taskIds }) => {
        if (!taskIds.length) {
          const a = circleEdge(at, PERSON_R, STORY);
          const b = circleEdge(STORY, STORY_R, at);
          return <line key={person.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="web__edge web__edge--person web__edge--loose" />;
        }
        return taskIds.map((tid) => {
          const b = boxEdge(box(tid), at);
          const a = circleEdge(at, PERSON_R, b);
          return <line key={`${person.id}-${tid}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="web__edge web__edge--person" />;
        });
      })}

      {/* story → task lines, thickness by weight */}
      {storyTasks.map((t) => {
        const b = boxEdge(box(t.id), STORY);
        const a = circleEdge(STORY, STORY_R, b);
        return (
          <line key={t.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
            className={`web__edge web__edge--task is-${t.status}`} style={{ strokeWidth: weightVar(t.weight) }} />
        );
      })}

      {/* task → task dependencies */}
      {deps.map((d) => (
        <path key={d.key} d={`M${d.a.x} ${d.a.y} Q${d.c.x} ${d.c.y} ${d.b.x} ${d.b.y}`} className={`web__dep ${d.focus ? 'is-focus' : ''}`} markerEnd="url(#web-arrow)" />
      ))}

      {/* story */}
      <g>
        <circle r={STORY_R} className="web__story-base" />
        <circle r={STORY_R} className="web__story" style={{ fill: `var(--desk-${story.deskId})`, stroke: `var(--desk-${story.deskId})` }} />
        {story.slug.split('-').length > 1 && story.slug.length > 11 ? (
          <>
            <text y={-2} className="web__story-slug">{fit(story.slug.split('-').slice(0, Math.ceil(story.slug.split('-').length / 2)).join('-'), 12)}</text>
            <text y={10} className="web__story-slug">{fit(story.slug.split('-').slice(Math.ceil(story.slug.split('-').length / 2)).join('-'), 12)}</text>
          </>
        ) : (
          <text y={4} className="web__story-slug">{story.slug}</text>
        )}
      </g>

      {/* tasks */}
      {storyTasks.map((t) => {
        const b = box(t.id);
        const lines = labels.get(t.id)!;
        const th = b.hh * 2;
        const statusY = 14 + lines.length * LINE_H + 5;
        const blocks = blocksOf(t, allTasks).length;
        const tag = `blocks ${blocks}`;
        const tagW = 10 + tag.length * 4.9;
        return (
          <g key={t.id} transform={`translate(${b.x - b.hw} ${b.y - b.hh})`}
            className={`web__task is-${t.status} ${t.assigneeId ? '' : 'is-unassigned'} ${t.id === focusTaskId ? 'is-focus' : ''} ${focusTaskId && t.id !== focusTaskId ? 'is-quiet' : ''}`}>
            <title>{`${t.label} · weight ${t.weight} · ${t.assigneeId ? t.status : 'unassigned'}${t.blockedReason ? ` · ${t.blockedReason}` : ''}`}</title>
            <rect width={TW} height={th} rx={7} className="web__task-box" />
            <TaskGlyph type={t.type} x={16} y={th / 2} size={16} color={t.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
            {lines.map((line, i) => (
              <text key={i} x={LABEL_X} y={17 + i * LINE_H} className="web__task-label">{line}</text>
            ))}
            <text x={LABEL_X} y={statusY} className="web__task-status">{t.assigneeId ? STATUS_LABEL[t.status].toUpperCase() : 'UNASSIGNED'}</text>
            {[0, 1, 2].map((i) => (
              <circle key={i} cx={TW - 26 + i * 8} cy={statusY - 3} r={2.6}
                className={i < ({ S: 1, M: 2, L: 3 } as const)[t.weight] ? 'web__pip is-on' : 'web__pip'} />
            ))}
            {blocks > 0 && (
              <g transform={`translate(${TW - 8 - tagW} -7)`} className="web__blocks">
                <rect width={tagW} height={14} rx={7} className="web__blocks-pill" />
                <text x={tagW / 2} y={10} className="web__blocks-text">{tag}</text>
              </g>
            )}
          </g>
        );
      })}

      {/* people */}
      {people2.map(({ person, at, role, load, up }) => {
        const selected = selectedPersonId === person.id;
        return (
          <g key={person.id} transform={`translate(${at.x} ${at.y})`}
            className={`web__person ${selected ? 'is-selected' : ''}`}
            role="button" tabIndex={0}
            aria-label={`${person.name}, ${role}${load ? `, ${load.points} of ${load.capacity} points tonight` : ''}`}
            onClick={() => onSelectPerson(selected ? null : person.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectPerson(selected ? null : person.id); } }}
            data-person={person.id}
          >
            <circle r={PERSON_R} className="web__person-dot" style={{ stroke: `var(--desk-${person.deskId})` }} />
            <text y={4} className="web__person-initials">{initials(person.name)}</text>
            {load && (
              <g transform={`translate(-16 ${up ? -25 : 21})`}>
                <rect width={32} height={4} rx={2} className="web__load-track" />
                <rect width={32 * Math.min(1, load.ratio)} height={4} rx={2} className={`web__load web__load--${load.state}`} />
              </g>
            )}
            <text y={up ? (load ? -31 : -24) : load ? 38 : 31} className="web__person-name">{person.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
