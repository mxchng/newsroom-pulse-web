import { useDraggable } from '@dnd-kit/core';
import type { Desk, Person, Story, Task } from '../data/types';
import { STAGES, TASK_STATUSES } from '../data/types';
import { hoursUntil } from '../lib/logic';
import { DeskFlag, StatusFlag, UrgencyChip } from './ui';

interface CardProps {
  story: Story;
  desk: Desk | undefined;
  tasks: Task[];
  people: Person[];
  now: number;
  selected?: boolean;
  onOpen?: (story: Story) => void;
}

// The card itself, without drag behaviour (also used inside the drag overlay).
export function StoryCardBody({ story, desk, tasks, people, now }: CardProps) {
  const hours = hoursUntil(story.nextDeadline, now);
  const stage = STAGES.find((s) => s.id === story.stage)!;
  const blocked = tasks.find((t) => t.status === 'blocked');
  const blockedOwner = blocked && people.find((p) => p.id === blocked.assigneeId);
  // Same order as the status filter: blocked first, done last.
  const ordered = [...tasks].sort((a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status));
  return (
    <>
      <div className="card__top">
        <span className="card__slug">{story.slug}</span>
        <UrgencyChip hours={hours} />
      </div>
      <div className="card__headline">{story.headline}</div>
      <div className="card__meta">
        <DeskFlag deskId={story.deskId} name={desk?.name ?? story.deskId} />
        <span className="card__stage">{stage.label}</span>
      </div>
      {ordered.length > 0 && (
        <div className="card__flags" aria-label="Tasks">
          {ordered.map((t) => <StatusFlag key={t.id} status={t.status} type={t.type} label={t.label} />)}
        </div>
      )}
      {blocked && (
        <div className="card__blocked">
          Blocked: {blocked.label.toLowerCase()}{blockedOwner ? ` (${blockedOwner.name})` : ''}
        </div>
      )}
    </>
  );
}

// Draggable version used in the budget list. Drag starts after a 6px mouse move
// or a 250ms press-and-hold on touch (set on the sensors in EicView), so a plain
// click opens the story and a normal swipe still scrolls the list.
export function StoryCard(props: CardProps) {
  const { story, selected, onOpen, tasks } = props;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `story:${story.id}`,
    data: { storyId: story.id },
  });
  const blocked = tasks.some((t) => t.status === 'blocked');
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      aria-roledescription="draggable story"
      aria-label={`${story.slug}: ${story.headline}. Press space to pick up, or enter to open.`}
      className={`card ${blocked ? 'card--blocked' : ''} ${selected ? 'is-selected' : ''} ${isDragging ? 'is-dragging' : ''}`}
      onClick={() => onOpen?.(story)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isDragging) onOpen?.(story);
        listeners?.onKeyDown?.(e);
      }}
      data-story={story.id}
    >
      <StoryCardBody {...props} />
    </div>
  );
}
