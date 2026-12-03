// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// A person's panel: opens on the right when you click someone on the floor or
// in Staff load, the same way a story opens. Shows their load tonight, what
// they're working on (with the same status flags as the dependency web), the
// stories they wrote or edit, and their last 3 weeks.

import { useEffect } from 'react';
import type { Activity, Desk, Person, Story, Task } from '../data/types';
import { STAGES, TASK_STATUSES } from '../data/types';
import { hoursUntil, loadFor, timeAgo, weeklyPoints } from '../lib/logic';
import { CloseIcon, DeskFlag, LoadBar, Pips, StatusFlag, TaskIcon, UrgencyChip, WeekBars } from './ui';

interface Props {
  person: Person;
  desk: Desk | undefined;
  stories: Story[];
  tasks: Task[];
  activity: Activity[];
  now: number;
  onClose: () => void;
  onOpenStory: (story: Story) => void;
}

export function PersonClipping({ person, desk, stories, tasks, activity, now, onClose, onOpenStory }: Props) {
  // Escape closes the panel, unless it just cancelled a keyboard drag (the drag
  // library handles that Escape first and marks it with preventDefault).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const load = person.capacity != null ? loadFor(person, tasks) : null;
  const weeks = weeklyPoints(person.id, activity, now);
  const mine = tasks
    .filter((t) => t.assigneeId === person.id)
    .sort((a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) || a.dueAt.localeCompare(b.dueAt));
  const storyOf = (t: Task) => stories.find((s) => s.id === t.storyId);
  const bylines = stories.filter((s) => s.writerId === person.id || s.editorId === person.id)
    .sort((a, b) => a.nextDeadline.localeCompare(b.nextDeadline));
  const recent = activity.filter((a) => a.personId === person.id).slice(-6).reverse();

  return (
    <aside className="clipping clipping--person" aria-label={`Person: ${person.name}`} key={person.id}>
      <div className="clipping__paper">
        <button className="clipping__close" onClick={onClose} aria-label="Close person">
          <CloseIcon />
        </button>

        <div className="clipping__kicker">
          <DeskFlag deskId={person.deskId} name={desk?.name ?? person.deskId} />
          <span className="clipping__slug">{person.role}</span>
        </div>
        <h2 className="clipping__headline">{person.name}</h2>
        <div className="clipping__byline">
          {load ? `${load.open.length} open task${load.open.length === 1 ? '' : 's'} tonight` : 'No nightly load'}
        </div>

        {load && (
          <div className="person-sheet__load">
            <span>Tonight</span>
            <LoadBar points={load.points} capacity={load.capacity} state={load.state} width={180} />
            {load.state === 'over' && <span className="txt-blocked">Over capacity. Check before assigning more.</span>}
          </div>
        )}

        <h3 className="clipping__section">Tasks</h3>
        {mine.length === 0 ? (
          <p className="clipping__hint">Nothing assigned tonight.</p>
        ) : (
          <ul className="clipping__tasks">
            {mine.map((t) => {
              const s = storyOf(t);
              return (
                <li key={t.id} className={`ctask ctask--person is-${t.status}`}>
                  <TaskIcon type={t.type} size={16} />
                  <div className="ctask__main">
                    <div className="ctask__label">{t.label}</div>
                    {s && (
                      <button className="link" onClick={() => onOpenStory(s)} style={{ color: `var(--desk-${s.deskId})` }}>
                        {s.slug}
                      </button>
                    )}
                  </div>
                  <Pips weight={t.weight} color={t.status === 'blocked' ? 'var(--blocked)' : 'var(--ink)'} />
                  <StatusFlag status={t.status} />
                </li>
              );
            })}
          </ul>
        )}

        {bylines.length > 0 && (
          <>
            <h3 className="clipping__section">{person.role.endsWith('editor') ? 'Stories on their desk' : 'Their stories'}</h3>
            <ul className="person-sheet__stories">
              {bylines.map((s) => (
                <li key={s.id}>
                  <button className="person-sheet__story" onClick={() => onOpenStory(s)}>
                    <span className="person-sheet__slug" style={{ color: `var(--desk-${s.deskId})` }}>{s.slug}</span>
                    <span className="person-sheet__headline">{s.headline}</span>
                    <span className="person-sheet__meta">
                      {STAGES.find((x) => x.id === s.stage)?.label}
                      <UrgencyChip hours={hoursUntil(s.nextDeadline, now)} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <h3 className="clipping__section">Last 3 weeks</h3>
        <div className="person-sheet__weeks">
          <WeekBars weeks={weeks} max={Math.max(1, ...weeks)} />
          <span className="clipping__hint">Points assigned per week (S = 1, M = 2, L = 3).</span>
        </div>

        {recent.length > 0 && (
          <>
            <h3 className="clipping__section">Recent activity</h3>
            <ul className="clipping__history">
              {recent.map((a) => (
                <li key={a.id}>
                  <span>
                    {a.kind === 'assigned' ? 'Assigned' : a.kind === 'completed' ? 'Finished' : 'Handed off'} · <strong>{a.storySlug}</strong>
                    {a.note && a.kind !== 'handoff' ? ` · ${a.note}` : ''}
                  </span>
                  <span className="clipping__history-meta">{timeAgo(a.at, now)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
