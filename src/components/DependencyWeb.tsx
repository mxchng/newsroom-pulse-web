// Dependency Web for one story: the story in the middle, its tasks around it,
// and the people doing those tasks on the outside. Line thickness = task weight
// (S/M/L), dashed red = blocked, arrows between tasks = "has to happen first".

import type { Person, Story, Task } from '../data/types';
import { STATUS_LABEL } from '../data/types';
import { loadFor, initials } from '../lib/logic';
import { TaskGlyph, weightVar } from './ui';

const W = 460;
const H = 470;
const CX = W / 2;
const CY = 232;
const R1 = 108; // task ring
const R2 = 184; // people ring
const TW = 106; // task node width
const TH = 42;

const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (deg: number, r: number) => ({ x: CX + r * Math.cos(rad(deg)), y: CY + r * Math.sin(rad(deg)) });
const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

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

interface Props {
  story: Story;
  storyTasks: Task[];
  allTasks: Task[];
  people: Person[];
  selectedPersonId: string | null;
  onSelectPerson: (id: string | null) => void;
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

export function DependencyWeb({ story, storyTasks: unordered, allTasks, people, selectedPersonId, onSelectPerson }: Props) {
  const storyTasks = ringOrder(unordered);
  const n = storyTasks.length;
  const taskAngle = new Map<string, number>();
  storyTasks.forEach((t, i) => taskAngle.set(t.id, n === 1 ? -90 : -90 + (360 * (i + 0.5)) / n));

  // People: assignees sit behind their task; writer and editor fill the gaps.
  const placedPeople: { person: Person; angle: number; taskIds: string[]; role: string }[] = [];
  const byPerson = new Map<string, string[]>();
  storyTasks.forEach((t) => byPerson.set(t.assigneeId, [...(byPerson.get(t.assigneeId) ?? []), t.id]));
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

  const taskPos = (id: string) => at(taskAngle.get(id)!, R1);

  return (
    <svg className="web" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Dependency web for ${story.slug}`}>
      <defs>
        <marker id="web-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 1 9 5 0 9z" style={{ fill: 'var(--ink-2)' }} />
        </marker>
      </defs>

      {/* person → task / story lines */}
      {placedPeople.map(({ person, angle, taskIds }) => {
        const p = at(angle, R2);
        if (!taskIds.length) {
          return <line key={person.id} x1={p.x} y1={p.y} x2={CX} y2={CY} className="web__edge web__edge--person web__edge--loose" />;
        }
        return taskIds.map((tid) => {
          const t = taskPos(tid);
          return <line key={`${person.id}-${tid}`} x1={p.x} y1={p.y} x2={t.x} y2={t.y} className="web__edge web__edge--person" />;
        });
      })}

      {/* story → task lines, thickness by weight */}
      {storyTasks.map((t) => {
        const p = taskPos(t.id);
        return (
          <line key={t.id} x1={CX} y1={CY} x2={p.x} y2={p.y}
            className={`web__edge web__edge--task is-${t.status}`} style={{ strokeWidth: weightVar(t.weight) }} />
        );
      })}

      {/* task → task dependencies */}
      {storyTasks.flatMap((t) => t.dependsOn.map((depId) => {
        if (!taskAngle.has(depId)) return null;
        const a = taskPos(depId);
        const b = taskPos(t.id);
        // Bend the arrow away from the centre so it doesn't run through the story node.
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        let dx = mx - CX;
        let dy = my - CY;
        let bend = 34;
        if (Math.hypot(dx, dy) < 30) {
          // Opposite sides of the circle: go around the story instead of through it.
          dx = -(b.y - a.y);
          dy = b.x - a.x;
          bend = 120;
        }
        const len = Math.hypot(dx, dy) || 1;
        const cx = mx + (dx / len) * bend;
        const cy = my + (dy / len) * bend;
        // Stop the arrow at the edge of the target node.
        const ex = b.x - ((b.x - cx) / Math.hypot(b.x - cx, b.y - cy)) * (TH / 2 + 6);
        const ey = b.y - ((b.y - cy) / Math.hypot(b.x - cx, b.y - cy)) * (TH / 2 + 6);
        return <path key={`${depId}->${t.id}`} d={`M${a.x} ${a.y} Q${cx} ${cy} ${ex} ${ey}`} className="web__dep" markerEnd="url(#web-arrow)" />;
      }))}

      {/* story */}
      <g transform={`translate(${CX} ${CY})`}>
        <circle r={40} className="web__story-base" />
        <circle r={40} className="web__story" style={{ fill: `var(--desk-${story.deskId})`, stroke: `var(--desk-${story.deskId})` }} />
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
        const p = taskPos(t.id);
        return (
          <g key={t.id} transform={`translate(${p.x - TW / 2} ${p.y - TH / 2})`} className={`web__task is-${t.status}`}>
            <title>{`${t.label} · weight ${t.weight} · ${t.status}${t.blockedReason ? ` · ${t.blockedReason}` : ''}`}</title>
            <rect width={TW} height={TH} rx={7} className="web__task-box" />
            <TaskGlyph type={t.type} x={16} y={TH / 2} size={16} color={t.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
            <text x={30} y={17} className="web__task-label">{fit(t.label, 14)}</text>
            <text x={30} y={31} className="web__task-status">{STATUS_LABEL[t.status].toUpperCase()}</text>
            {[0, 1, 2].map((i) => (
              <circle key={i} cx={TW - 26 + i * 8} cy={30} r={2.6}
                className={i < ({ S: 1, M: 2, L: 3 } as const)[t.weight] ? 'web__pip is-on' : 'web__pip'} />
            ))}
          </g>
        );
      })}

      {/* people */}
      {placedPeople.map(({ person, angle, role }) => {
        const p = at(angle, R2);
        const load = person.capacity != null ? loadFor(person, allTasks) : null;
        const selected = selectedPersonId === person.id;
        const up = Math.sin(rad(angle)) < -0.25; // label above the dot in the top half
        return (
          <g key={person.id} transform={`translate(${p.x} ${p.y})`}
            className={`web__person ${selected ? 'is-selected' : ''}`}
            role="button" tabIndex={0}
            aria-label={`${person.name}, ${role}${load ? `, ${load.points} of ${load.capacity} points tonight` : ''}`}
            onClick={() => onSelectPerson(selected ? null : person.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectPerson(selected ? null : person.id); } }}
            data-person={person.id}
          >
            <circle r={17} className="web__person-dot" style={{ stroke: `var(--desk-${person.deskId})` }} />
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
