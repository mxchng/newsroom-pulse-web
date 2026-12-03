// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Supabase Edge Function: posts a hand-off to the newsroom's Slack channel
// ("the chain"), so people who live in Slack still see every hand-off.
//
// Set up (once):
//   1. In Slack, create an Incoming Webhook for the channel (e.g. #the-chain).
//   2. supabase secrets set SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
//   3. supabase functions deploy post-handoff
//   4. In Vercel (and .env.local), set VITE_SLACK_CHANNEL=#the-chain
// The app then calls this after each hand-off (see postToSlack in
// src/data/supabaseSource.ts). The webhook URL stays on the server.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const webhook = Deno.env.get('SLACK_WEBHOOK_URL');
  if (!webhook) return json({ error: 'SLACK_WEBHOOK_URL is not set' }, 500);

  let text: unknown = '';
  try {
    ({ text } = await req.json());
  } catch {
    // not JSON: handled below
  }
  if (typeof text !== 'string' || !text.trim() || text.length > 500) {
    return json({ error: 'Send { "text": "..." } (1–500 characters).' }, 400);
  }

  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) return json({ error: `Slack answered ${res.status}` }, 502);
  return json({ ok: true });
});
