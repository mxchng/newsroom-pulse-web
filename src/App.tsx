// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
import { DEMO_VIEWERS, useStore } from './data/store';
import { EicView } from './pages/EicView';
import { HelloPage } from './pages/HelloPage';
import { StylesPage } from './pages/StylesPage';
import { Link, navigate, usePath } from './router';

// On the live site, Reset demo wipes everyone's changes, including whatever a
// grader just did, so it only shows for the team: open the site once with
// ?team in the URL and this browser remembers it.
const TEAM_KEY = 'newsroom-pulse-team';
const TEAM = (() => {
  try {
    if (new URLSearchParams(window.location.search).has('team')) localStorage.setItem(TEAM_KEY, '1');
    return localStorage.getItem(TEAM_KEY) === '1';
  } catch {
    return false;
  }
})();

export function App() {
  const path = usePath();
  const { snap, error, source, reset, viewerId, setViewer } = useStore();
  const storyMatch = path.match(/^\/story\/([^/]+)/);
  const personMatch = path.match(/^\/person\/([^/]+)/);
  const page = path === '/styles' ? 'styles' : path === '/hello' ? 'hello' : 'map';
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  // Demo logins: switch who this device is signed in as (also ?as=taylor in the URL).
  const viewers = [...new Set([...DEMO_VIEWERS, viewerId])]
    .map((id) => snap?.people.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p);

  return (
    <div className={`app app--${page}`}>
      <header className="masthead">
        <Link to="/" className="masthead__logo">Newsroom Pulse</Link>
        <div className="masthead__dateline">
          <span>{today}</span>
        </div>
        <nav className="masthead__nav" aria-label="Pages">
          <Link to="/" className={page === 'map' ? 'is-active' : ''}>Map</Link>
          <Link to="/styles" className={page === 'styles' ? 'is-active' : ''}>Styles</Link>
          <Link to="/hello" className={page === 'hello' ? 'is-active' : ''}>Hello</Link>
        </nav>
        <div className="masthead__who">
          {viewers.length > 0 && (
            <label className="viewer">
              <span className="viewer__label">Signed in as</span>
              <select className="viewer__select" value={viewerId}
                onChange={(e) => { setViewer(e.target.value); navigate('/'); }}>
                {viewers.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
              </select>
            </label>
          )}
          {source && (
            <span className={`badge badge--${source.kind}`} title={source.kind === 'local' ? 'Supabase is not configured, so this uses seed data saved in your browser.' : 'Connected to Supabase'}>
              {source.label}
            </span>
          )}
          {source && (source.kind === 'local' || TEAM) && (
            <button
              className="btn btn--ghost btn--small"
              onClick={() => {
                // With Supabase this resets the shared database for everyone, so ask first.
                if (source.kind === 'supabase' && !window.confirm('Reset the shared database to tonight\'s starting state? This undoes everyone\'s changes.')) return;
                void reset();
              }}
              title={source.kind === 'supabase' ? "Reset the shared database to tonight's starting state (affects everyone)" : "Reset the demo data to tonight's starting state"}
            >
              Reset demo
            </button>
          )}
        </div>
      </header>

      {error && <div className="banner banner--error">Couldn't load data: {error}</div>}
      {!snap && !error && <div className="loading">Loading tonight's budget…</div>}

      {snap && page === 'map' && <EicView selectedId={storyMatch ? decodeURIComponent(storyMatch[1]) : null}
        selectedPersonId={personMatch ? decodeURIComponent(personMatch[1]) : null} creating={path === '/new'} />}
      {page === 'styles' && <StylesPage />}
      {page === 'hello' && <HelloPage />}
    </div>
  );
}
