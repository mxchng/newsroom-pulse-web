// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Requirement 1: "Hello world" read from the database, to prove the frontend,
// database and hosting are connected.

import { useStore } from '../data/store';

export function HelloPage() {
  const { snap, source, error } = useStore();
  return (
    <main className="hello">
      <h1 className="hello__text">{snap ? snap.hello : error ? 'No connection' : '…'}</h1>
      <p className="hello__source">
        {source?.kind === 'supabase' && <>Read from the <code>app_meta</code> table in Supabase.</>}
        {source?.kind === 'local' && <>Read from demo data in this browser. Add your Supabase keys to <code>.env.local</code> to read it from the database instead.</>}
        {error && <> Error: {error}</>}
      </p>
      <p className="hello__ua">{navigator.userAgent}</p>
    </main>
  );
}
