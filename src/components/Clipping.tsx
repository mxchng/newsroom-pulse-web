// The sidebar: the story "pops off" the map as a newspaper clipping, with its
// Dependency Web, tasks, and hand-off history.

import { useEffect, useState } from 'react';
import type { Activity, Desk, Handoff, Person, Stage, Story, Task } from '../data/types';
import { STAGES, TASK_LABEL } from '../data/types';
import { hoursUntil, loadFor, timeAgo, weeklyPoints, formatClock } from '../lib/logic';
import { DependencyWeb } from './DependencyWeb';
import { CloseIcon, LoadBar, Pips, TaskIcon, UrgencyChip } from './ui';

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
}

export function Clipping({ story, desk, tasks, people, handoffs, activity, now, onClose, onHandOff }: Props) {
  const [personId, setPersonId] = useState<string | null>(null);
  useEffect(() => setPersonId(null), [story.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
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

        <div className="clipping__kicker" style={{ color: `var(--desk-${story.deskId})` }}>
          {desk?.name ?? story.deskId} <span className="clipping__slug">· {story.slug}</span>
        </div>
        <h2 className="clipping__headline">{story.headline}</h2>
        <div className="clipping__byline">
          By {writer?.name ?? 'staff'}{editor ? ` · Edited by ${editor.name}` : ''}
        </div>
        <p className="clipping__deck">{story.deck}</p>

        <div className="clipping__meta">
          <span className="chip chip--stage">{stage.label}</span>
          <UrgencyChip hours={hoursUntil(story.nextDeadline, now)} prefix={stage.due} />
          <span className="clipping__clock">{formatClock(story.nextDeadline)}</span>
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
          selectedPersonId={personId} onSelectPerson={setPersonId} />
        <p className="clipping__hint">Line thickness = task weight. Tap a person to see their workload.</p>

        {person && <PersonPanel person={person} tasks={tasks} activity={activity} now={now} onClose={() => setPersonId(null)} />}

        <h3 className="clipping__section">Tasks</h3>
        <ul className="clipping__tasks">
          {storyTasks.map((t) => (
            <li key={t.id} className={`ctask is-${t.status}`}>
              <TaskIcon type={t.type} size={16} />
              <div className="ctask__main">
                <div className="ctask__label">{t.label}</div>
                <div className="ctask__who">{TASK_LABEL[t.type]} · {name(t.assigneeId)}</div>
              </div>
              <Pips weight={t.weight} color={t.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
              <span className={`status status--${t.status}`}>{t.status}</span>
            </li>
          ))}
        </ul>

        <h3 className="clipping__section">Hand off</h3>
        <div className="clipping__handoff">
          {STAGES.map((s) => (
            <button key={s.id} className="btn btn--stage" disabled={s.id === story.stage}
              onClick={() => onHandOff(story, s.id)}>
              {s.id === story.stage ? `In ${s.label}` : s.label}
            </button>
          ))}
        </div>
        <p className="clipping__hint">Or drag the story card from the budget to that spot on the floor.</p>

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
      </div>
    </aside>
  );
}

function PersonPanel({ person, tasks, activity, now, onClose }: {
  person: Person; tasks: Task[]; activity: Activity[]; now: number; onClose: () => void;
}) {
  const load = person.isStaff ? loadFor(person, tasks) : null;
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
        <span className="weeks">
          {weeks.map((w, i) => (
            <span key={i} className="weeks__col">
              <span className="weeks__bar" style={{ height: `${(w / max) * 36}px` }} />
              <span className="weeks__num">{w}</span>
              <span className="weeks__label">{i === 2 ? 'This wk' : i === 1 ? 'Last wk' : '2 wks'}</span>
            </span>
          ))}
        </span>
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
