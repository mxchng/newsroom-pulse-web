// Requirement 2, "Hello styles": every item in the style guide on one page.
// Values are read back from the CSS variables in styles/tokens.css, so this page
// always shows what the app is actually using.

import { useEffect, useState } from 'react';
import { DeskFlag, LoadBar, Pips, StatusFlag, TaskIcon, UrgencyChip } from '../components/ui';
import type { TaskType, Weight } from '../data/types';
import { STATUS_LABEL, TASK_LABEL, TASK_STATUSES } from '../data/types';
import { bubbleRadius, URGENCY_LABEL, type Urgency } from '../lib/logic';

function useToken(name: string) {
  const [v, setV] = useState('');
  useEffect(() => setV(getComputedStyle(document.documentElement).getPropertyValue(name).trim()), [name]);
  return v;
}

function Token({ name }: { name: string }) {
  const value = useToken(name);
  return <span className="token"><code>{name}</code> <span className="token__value">{value}</span></span>;
}

const DESKS: [string, string][] = [
  ['campus', 'Campus'], ['city', 'City'], ['investigations', 'Investigations'], ['arts', 'Arts & Entertainment'],
  ['sports', 'Sports'], ['masthead', 'Masthead'], ['copy', 'Copy desk'], ['multimedia', 'Multimedia'],
];
const PAPER = ['--paper', '--paper-2', '--card', '--rule', '--ink', '--ink-2', '--ink-3', '--highlight'];
const URGENCIES: [Urgency, number][] = [['now', 1.2], ['soon', 4], ['today', 12], ['later', 40]];
const WEIGHTS: Weight[] = ['S', 'M', 'L'];
const TASKS: TaskType[] = ['photo', 'source', 'factcheck', 'edit'];

// A story as drawn on the floor: a newspaper page, sized by time to deadline.
function PageSwatch({ hours, deskId = 'city', blocked = false, box = 110 }: { hours: number; deskId?: string; blocked?: boolean; box?: number }) {
  const r = bubbleRadius(hours) * 0.82;
  const w = r * 1.56;
  const h = r * 2;
  const x = box / 2 - w / 2;
  const y = box / 2 - h / 2;
  const band = Math.max(4, h * 0.15);
  const color = `var(--desk-${deskId})`;
  return (
    <svg width={box} height={box} aria-hidden="true">
      {blocked && <rect x={x - 4.5} y={y - 4.5} width={w + 9} height={h + 9} rx={5} className="article__blocked" />}
      <rect x={x + 2.5} y={y + 2.5} width={w} height={h} rx={2.5} className="article__sheet" />
      <rect x={x} y={y} width={w} height={h} rx={2.5} className="article__page" style={{ stroke: color }} />
      <rect x={x} y={y} width={w} height={band} rx={2.5} style={{ fill: color, fillOpacity: 0.85 }} />
      {[0.38, 0.58, 0.78].map((f, i) => (
        <line key={i} x1={x + w * 0.18} x2={x + w * (i === 2 ? 0.58 : 0.82)} y1={y + h * f} y2={y + h * f} className="article__rule" />
      ))}
    </svg>
  );
}

export function StylesPage() {
  return (
    <main className="styles">
      <header className="styles__head">
        <h1>Hello styles</h1>
        <p>Every value below comes from <code>src/styles/tokens.css</code>. Change a token there and it changes everywhere in the app.</p>
      </header>

      <section className="sg">
        <h2>Desk colors</h2>
        <div className="sg__grid">
          {DESKS.map(([id, name]) => (
            <div key={id} className="swatch">
              <span className="swatch__chip" style={{ background: `var(--desk-${id})` }} />
              <span className="swatch__tint" style={{ background: `var(--desk-${id})` }} />
              <div className="swatch__name">{name}</div>
              <Token name={`--desk-${id}`} />
            </div>
          ))}
        </div>
      </section>

      <section className="sg">
        <h2>Flags</h2>
        <p className="sg__note">Desk flags are tinted with the desk color. Status flags use the same words, borders and fills as the task boxes in the dependency web.</p>
        <div className="sg__stack">
          <div className="sg__line">{DESKS.slice(0, 5).map(([id, name]) => <DeskFlag key={id} deskId={id} name={name} />)}</div>
          <div className="sg__line">
            {TASK_STATUSES.map((st) => <StatusFlag key={st} status={st} type="photo" />)}
            <span className="sg__label">{TASK_STATUSES.map((st) => STATUS_LABEL[st]).join(' · ')}</span>
          </div>
        </div>
      </section>

      <section className="sg">
        <h2>Paper &amp; ink</h2>
        <div className="sg__grid">
          {PAPER.map((t) => (
            <div key={t} className="swatch">
              <span className="swatch__chip swatch__chip--outlined" style={{ background: `var(${t})` }} />
              <Token name={t} />
            </div>
          ))}
        </div>
      </section>

      <section className="sg">
        <h2>The floor &amp; strings</h2>
        <p className="sg__note">The map is drawn as the newsroom floor. Strings run from a story to whoever it is waiting on.</p>
        <div className="sg__grid">
          {['--floor', '--furniture', '--board', '--glass'].map((t) => (
            <div key={t} className="swatch">
              <span className="swatch__chip swatch__chip--outlined" style={{ background: `var(${t})` }} />
              <Token name={t} />
            </div>
          ))}
        </div>
        <div className="sg__row" style={{ marginTop: 14 }}>
          {[
            { label: 'Waiting to be accepted', cls: 'string string--waiting', knot: false, check: false, token: '--string-waiting' },
            { label: 'Blocked (knot)', cls: 'string string--waiting', knot: true, check: false, token: '--string-waiting' },
            { label: 'Accepted (check)', cls: 'string string--accepted', knot: false, check: true, token: '--string-accepted' },
          ].map((x) => (
            <div key={x.label} className="sg__cell">
              <svg width="160" height="56" aria-hidden="true">
                <g className={x.cls}>
                  <path d="M12 14 Q80 56 148 14" style={{ strokeWidth: 'var(--weight-m)' }} />
                  {x.knot && <g transform="translate(80 35)" className="string__knot"><circle r={5.5} /><path d="M-3 -3 3 3M3 -3 -3 3" /></g>}
                  {x.check && <g transform="translate(128 26)" className="string__check"><circle r={6} /><path d="m-2.8 0.2 1.9 1.9 3.6-3.8" /></g>}
                </g>
              </svg>
              <div className="sg__label">{x.label}</div>
              <Token name={x.token} />
            </div>
          ))}
        </div>
      </section>

      <section className="sg">
        <h2>Urgency scale</h2>
        <p className="sg__note">Time to the next deadline. Shown as the chip color, and as page size on the floor.</p>
        <div className="sg__row">
          {URGENCIES.map(([u, h]) => (
            <div key={u} className="sg__cell">
              <PageSwatch hours={h} box={96} />
              <UrgencyChip hours={h} />
              <div className="sg__label">{URGENCY_LABEL[u]}</div>
              <Token name={`--urgency-${u}`} />
            </div>
          ))}
        </div>
      </section>

      <section className="sg">
        <h2>Blocked outline</h2>
        <p className="sg__note">Blocked is always a dashed red outline. Urgent is size and chip color. They're separate on purpose: urgent ≠ stuck.</p>
        <div className="sg__row">
          <div className="sg__cell">
            <PageSwatch hours={1.2} blocked />
            <div className="sg__label">Urgent and blocked</div>
          </div>
          <div className="sg__cell">
            <PageSwatch hours={1.2} />
            <div className="sg__label">Urgent, not blocked</div>
          </div>
          <div className="sg__cell">
            <PageSwatch hours={40} blocked />
            <div className="sg__label">Blocked, not urgent</div>
          </div>
          <div className="sg__cell sg__cell--wide">
            <div className="card card--blocked card--static">
              <div className="card__top"><span className="card__slug">OFF-CAMPUS-HOUSING</span></div>
              <div className="card__headline">Blocked story card</div>
              <div className="card__meta"><DeskFlag deskId="city" name="City" /><span className="card__stage">Reporting</span></div>
              <div className="card__flags"><StatusFlag status="blocked" type="photo" /><StatusFlag status="todo" type="factcheck" /></div>
              <div className="card__blocked">Blocked: building exterior + tenants</div>
            </div>
            <Token name="--blocked" />
          </div>
        </div>
      </section>

      <section className="sg">
        <h2>Load-bar states</h2>
        <div className="sg__stack">
          <div className="sg__line"><LoadBar points={3} capacity={6} state="ok" width={160} /><span className="sg__label">OK, under 80%</span><Token name="--load-ok" /></div>
          <div className="sg__line"><LoadBar points={6} capacity={7} state="near" width={160} /><span className="sg__label">Near capacity, 80–100%</span><Token name="--load-near" /></div>
          <div className="sg__line"><LoadBar points={7} capacity={5} state="over" width={160} /><span className="sg__label">Over capacity</span><Token name="--load-over" /></div>
        </div>
      </section>

      <section className="sg">
        <h2>Task weight: S / M / L pips and lines</h2>
        <div className="sg__stack">
          {WEIGHTS.map((w) => (
            <div key={w} className="sg__line">
              <span className="sg__weight">{w}</span>
              <Pips weight={w} />
              <svg width="120" height="16" aria-hidden="true">
                <line x1="4" y1="8" x2="116" y2="8" style={{ stroke: 'var(--ink)', strokeWidth: `var(--weight-${w.toLowerCase()})`, strokeLinecap: 'round' }} />
              </svg>
              <span className="sg__label">{w === 'S' ? '1 point' : w === 'M' ? '2 points' : '3 points'}</span>
              <Token name={`--weight-${w.toLowerCase()}`} />
            </div>
          ))}
        </div>
      </section>

      <section className="sg">
        <h2>Typefaces &amp; weights</h2>
        <div className="type">
          <div className="type__row"><span className="type__meta">Newsreader 700 · headlines</span><span style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, fontSize: 34 }}>Trustees approve tuition increase</span></div>
          <div className="type__row"><span className="type__meta">Newsreader 600 · section heads</span><span style={{ fontFamily: 'var(--font-serif)', fontWeight: 600, fontSize: 24 }}>Newsroom Map</span></div>
          <div className="type__row"><span className="type__meta">Newsreader 400 · body</span><span style={{ fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 18 }}>Tenants in older buildings nearby say landlords are matching the new prices.</span></div>
          <div className="type__row"><span className="type__meta">Newsreader 400 italic · decks</span><span style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 18 }}>Strong vocals can't save a thin second act.</span></div>
          <div className="type__row"><span className="type__meta">Inter 600 · labels</span><span style={{ fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: 13, letterSpacing: '0.06em' }}>READY TO PUBLISH</span></div>
          <div className="type__row"><span className="type__meta">Inter 500 · UI</span><span style={{ fontFamily: 'var(--font-sans)', fontWeight: 500, fontSize: 15 }}>Hand off to Editing</span></div>
          <div className="type__row"><span className="type__meta">Inter 400 · small text</span><span style={{ fontFamily: 'var(--font-sans)', fontWeight: 400, fontSize: 13 }}>By Jamie Lee · Edited by Owen Diaz</span></div>
          <div className="type__row"><span className="type__meta">IBM Plex Mono 500 · slugs</span><span style={{ fontFamily: 'var(--font-mono)', fontWeight: 500, fontSize: 14 }}>OFF-CAMPUS-HOUSING</span></div>
          <div className="type__row"><span className="type__meta">IBM Plex Mono 400 · times</span><span style={{ fontFamily: 'var(--font-mono)', fontWeight: 400, fontSize: 14 }}>1h 30m · 9:40 PM</span></div>
        </div>
        <div className="sg__tokens"><Token name="--font-serif" /><Token name="--font-sans" /><Token name="--font-mono" /></div>
      </section>

      <section className="sg">
        <h2>Task icons</h2>
        <div className="sg__row">
          {TASKS.map((t) => (
            <div key={t} className="sg__cell sg__cell--icon">
              <div className="sg__icons">
                <TaskIcon type={t} size={16} />
                <TaskIcon type={t} size={24} />
                <TaskIcon type={t} size={36} />
                <span style={{ color: 'var(--blocked)' }}><TaskIcon type={t} size={24} /></span>
              </div>
              <div className="sg__label">{TASK_LABEL[t]}</div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
