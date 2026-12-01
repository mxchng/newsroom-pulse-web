// Small building blocks used across the app and on /styles.

import type { CSSProperties, ReactNode } from 'react';
import type { TaskStatus, TaskType, Weight } from '../data/types';
import { STATUS_LABEL } from '../data/types';
import { formatCountdown, initials, urgencyOf, type LoadState } from '../lib/logic';

// ---- Icons (24px grid, stroke = currentColor) -------------------------------

const TASK_PATHS: Record<TaskType, ReactNode> = {
  photo: (
    <>
      <path d="M4.5 7.5h3l1.6-2.5h5.8l1.6 2.5h3a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5Z" />
      <circle cx="12" cy="13.2" r="3.6" />
    </>
  ),
  source: (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 20c0-3.2 2.5-5.6 5.5-5.6s5.5 2.4 5.5 5.6" />
      <path d="M15 3.5h6v5h-2.6L16.5 10.5V8.5H15Z" />
    </>
  ),
  factcheck: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.4 15.4 5.1 5.1" />
      <path d="m7.6 10.6 2 2 3.6-4" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20l1.1-4.3L15.8 5a2 2 0 0 1 2.9 0l.3.3a2 2 0 0 1 0 2.9L8.3 18.9Z" />
      <path d="m14 6.8 3.2 3.2" />
    </>
  ),
};

export function TaskIcon({ type, size = 16, style }: { type: TaskType; size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      {TASK_PATHS[type]}
    </svg>
  );
}

// Same icon, but as a <g> for use inside a bigger SVG.
export function TaskGlyph({ type, x, y, size = 16, color = 'currentColor' }: { type: TaskType; x: number; y: number; size?: number; color?: string }) {
  const s = size / 24;
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${s})`} fill="none" style={{ stroke: color }}
      strokeWidth={1.8 / Math.max(s, 0.6)} strokeLinecap="round" strokeLinejoin="round">
      {TASK_PATHS[type]}
    </g>
  );
}

export function CloseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

// ---- Weight pips -----------------------------------------------------------

const PIP_COUNT: Record<Weight, number> = { S: 1, M: 2, L: 3 };

export function Pips({ weight, color = 'var(--ink)' }: { weight: Weight; color?: string }) {
  const n = PIP_COUNT[weight];
  return (
    <span className="pips" aria-label={`Weight ${weight}`} title={`Weight ${weight} (${n} pt${n > 1 ? 's' : ''})`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="pip" style={i < n ? { background: color, borderColor: color } : undefined} />
      ))}
    </span>
  );
}

export function weightVar(weight: Weight) {
  return weight === 'S' ? 'var(--weight-s)' : weight === 'M' ? 'var(--weight-m)' : 'var(--weight-l)';
}

// ---- Load bar --------------------------------------------------------------

export function LoadBar({ points, capacity, state, width = 120, showLabel = true }: {
  points: number; capacity: number; state: LoadState; width?: number; showLabel?: boolean;
}) {
  const pct = capacity > 0 ? Math.min(points / capacity, 1) : 0;
  const over = capacity > 0 && points > capacity;
  return (
    <span className={`loadbar loadbar--${state}`} title={`${points} of ${capacity} points tonight`}>
      <span className="loadbar__track" style={{ width }}>
        <span className="loadbar__fill" style={{ width: `${pct * 100}%` }} />
        {over && <span className="loadbar__over" />}
      </span>
      {showLabel && <span className="loadbar__label">{points}/{capacity} pts</span>}
    </span>
  );
}

// ---- Chips -----------------------------------------------------------------

export function UrgencyChip({ hours, prefix }: { hours: number; prefix?: string }) {
  const u = urgencyOf(hours);
  return (
    <span className={`chip chip--urgency chip--${u}`}>
      <span className="chip__dot" />
      {prefix ? `${prefix} ` : ''}
      {hours < 0 ? formatCountdown(hours) : `in ${formatCountdown(hours)}`}
    </span>
  );
}

// Small rounded flags used on the budget cards, in the filters and in the panels.
// Desk flag: tinted with the desk's color from the style guide.
export function DeskFlag({ deskId, name, as = 'span', active, onClick, count }: {
  deskId: string; name: string; as?: 'span' | 'button'; active?: boolean; onClick?: () => void; count?: number;
}) {
  const style = { '--flag': `var(--desk-${deskId})` } as CSSProperties;
  const body = (
    <>
      <span className="flag__dot" />
      {name}
      {count !== undefined && <span className="flag__count">{count}</span>}
    </>
  );
  return as === 'button'
    ? <button type="button" className={`flag flag--desk ${active ? 'is-on' : ''}`} style={style} aria-pressed={!!active} onClick={onClick}>{body}</button>
    : <span className="flag flag--desk" style={style}>{body}</span>;
}

// Status flag: same colors, borders and words as the task boxes in the dependency web.
export function StatusFlag({ status, type, label, as = 'span', active, onClick, count }: {
  status: TaskStatus; type?: TaskType; label?: string; as?: 'span' | 'button'; active?: boolean; onClick?: () => void; count?: number;
}) {
  const body = (
    <>
      {type && <TaskIcon type={type} size={11} />}
      <span className="flag__status">{STATUS_LABEL[status]}</span>
      {count !== undefined && <span className="flag__count">{count}</span>}
    </>
  );
  const title = label ? `${label} · ${STATUS_LABEL[status]}` : STATUS_LABEL[status];
  return as === 'button'
    ? <button type="button" className={`flag flag--status is-${status} ${active ? 'is-on' : ''}`} aria-pressed={!!active} onClick={onClick} title={title}>{body}</button>
    : <span className={`flag flag--status is-${status}`} title={title}>{body}</span>;
}

export function DeskTag({ deskId, name }: { deskId: string; name: string }) {
  return (
    <span className="desk-tag" style={{ color: `var(--desk-${deskId})` }}>
      <span className="desk-tag__swatch" style={{ background: `var(--desk-${deskId})` }} />
      {name}
    </span>
  );
}

export function Avatar({ name, deskId, size = 28 }: { name: string; deskId: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, borderColor: `var(--desk-${deskId})` }}>
      {initials(name)}
    </span>
  );
}
