// Supabase's free plan pauses a project after about a week without database
// activity, which would take the live site down until someone resumes it.
// Vercel calls this once a day (vercel.json "crons"). It reads one row, which
// counts as activity. It only reads, so it doesn't move the demo clock.
export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    res.status(500).json({ ok: false, error: 'Supabase env vars are not set' });
    return;
  }
  try {
    const r = await fetch(`${url}/rest/v1/app_meta?select=key&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status, at: new Date().toISOString() });
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e) });
  }
}
