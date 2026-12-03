// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// Fills Supabase with the same seed data the demo mode uses.
// Usage:  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed
// (or put both in .env.local). Wipes the tables first, so it doubles as a reset.

import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { generateSeed } from '../src/data/seed';

function loadEnvFile(path: string) {
  try {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* file is optional */ }
}
loadEnvFile('.env.local');
loadEnvFile('.env');

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (see .env.example).');
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });
const seed = generateSeed(Date.now());

async function run(label: string, p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function main() {
  // Children first.
  await run('clear activity', db.from('activity').delete().gte('id', 0));
  await run('clear handoffs', db.from('handoffs').delete().not('id', 'is', null));
  await run('clear tasks', db.from('tasks').delete().neq('id', ''));
  await run('clear stories', db.from('stories').delete().neq('id', ''));
  await run('clear people', db.from('people').delete().neq('id', ''));
  await run('clear desks', db.from('desks').delete().neq('id', ''));

  await run('desks', db.from('desks').insert(seed.desks));
  await run('people', db.from('people').insert(seed.people.map((p) => ({
    id: p.id, name: p.name, role: p.role, desk_id: p.deskId, is_staff: p.isStaff, capacity: p.capacity,
  }))));
  await run('stories', db.from('stories').insert(seed.stories.map((s) => ({
    id: s.id, slug: s.slug, headline: s.headline, deck: s.deck, desk_id: s.deskId, writer_id: s.writerId,
    editor_id: s.editorId, stage: s.stage, next_deadline: s.nextDeadline, publish_at: s.publishAt,
  }))));
  await run('tasks', db.from('tasks').insert(seed.tasks.map((t) => ({
    id: t.id, story_id: t.storyId, type: t.type, label: t.label, weight: t.weight, status: t.status,
    assignee_id: t.assigneeId, due_at: t.dueAt, depends_on: t.dependsOn, blocked_reason: t.blockedReason,
  }))));
  await run('handoffs', db.from('handoffs').insert(seed.handoffs.map((h) => ({
    story_id: h.storyId, from_stage: h.fromStage, to_stage: h.toStage, to_person_id: h.toPersonId,
    by_person_id: h.byPersonId, created_at: h.at,
  }))));
  await run('activity', db.from('activity').insert(seed.activity.map((a) => ({
    at: a.at, person_id: a.personId, kind: a.kind, story_slug: a.storySlug,
    task_type: a.taskType, weight: a.weight, note: a.note,
  }))));
  await run('app_meta', db.from('app_meta').upsert({ key: 'hello', value: seed.hello }));

  console.log(
    `Seeded ${seed.stories.length} stories, ${seed.people.filter((p) => p.isStaff).length} staff, ` +
    `${seed.tasks.length} tasks, ${seed.activity.length} history rows.`,
  );
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
