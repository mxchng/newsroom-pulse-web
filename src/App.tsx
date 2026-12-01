import { useStore } from './data/store';
import { EicView } from './pages/EicView';
import { HelloPage } from './pages/HelloPage';
import { StylesPage } from './pages/StylesPage';
import { Link, usePath } from './router';

export function App() {
  const path = usePath();
  const { snap, error, source, reset } = useStore();
  const storyMatch = path.match(/^\/story\/([^/]+)/);
  const personMatch = path.match(/^\/person\/([^/]+)/);
  const page = path === '/styles' ? 'styles' : path === '/hello' ? 'hello' : 'map';
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const lena = snap?.people.find((p) => p.id === 'lena');

  return (
    <div className={`app app--${page}`}>
      <header className="masthead">
        <Link to="/" className="masthead__logo">Newsroom Pulse</Link>
        <div className="masthead__dateline">
          <span>{today}</span>
          <span className="masthead__sep">·</span>
          <span>Production night</span>
        </div>
        <nav className="masthead__nav" aria-label="Pages">
          <Link to="/" className={page === 'map' ? 'is-active' : ''}>Map</Link>
          <Link to="/styles" className={page === 'styles' ? 'is-active' : ''}>Styles</Link>
          <Link to="/hello" className={page === 'hello' ? 'is-active' : ''}>Hello</Link>
        </nav>
        <div className="masthead__who">
          {lena && <span className="masthead__viewer">EIC view · {lena.name}</span>}
          {source && (
            <span className={`badge badge--${source.kind}`} title={source.kind === 'local' ? 'Supabase is not configured, so this uses seed data saved in your browser.' : 'Connected to Supabase'}>
              {source.label}
            </span>
          )}
          {source?.kind === 'local' && (
            <button className="btn btn--ghost btn--small" onClick={() => void reset()} title="Reset the demo data to tonight's starting state">
              Reset demo
            </button>
          )}
        </div>
      </header>

      {error && <div className="banner banner--error">Couldn't load data: {error}</div>}
      {!snap && !error && <div className="loading">Loading tonight's budget…</div>}

      {snap && page === 'map' && <EicView selectedId={storyMatch ? decodeURIComponent(storyMatch[1]) : null}
        selectedPersonId={personMatch ? decodeURIComponent(personMatch[1]) : null} />}
      {page === 'styles' && <StylesPage />}
      {page === 'hello' && <HelloPage />}
    </div>
  );
}
