-- Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
-- Newsroom Pulse schema. Paste into Supabase > SQL Editor and run once.
-- Then fill it with `npm run seed`.

create extension if not exists pgcrypto;

create table if not exists desks (
  id    text primary key,
  name  text not null,
  kind  text not null check (kind in ('print', 'support')),
  sort  int  not null default 0
);

create table if not exists people (
  id        text primary key,
  name      text not null,
  role      text not null,
  desk_id   text not null references desks(id),
  is_staff  boolean not null default true,
  capacity  int -- points per production night; null for contributors
);

create table if not exists stories (
  id             text primary key,
  slug           text not null unique,
  headline       text not null,
  deck           text,
  desk_id        text not null references desks(id),
  writer_id      text references people(id),
  editor_id      text references people(id),
  stage          text not null check (stage in ('reporting', 'desk', 'copy', 'ready')),
  next_deadline  timestamptz not null,
  publish_at     timestamptz
);

create table if not exists tasks (
  id              text primary key,
  story_id        text not null references stories(id) on delete cascade,
  type            text not null check (type in ('photo', 'source', 'factcheck', 'edit')),
  label           text not null,
  weight          text not null check (weight in ('S', 'M', 'L')),
  status          text not null check (status in ('todo', 'active', 'blocked', 'done')),
  assignee_id     text references people(id), -- null = unassigned: nobody has it yet
  due_at          timestamptz,
  depends_on      text[] not null default '{}',
  blocked_reason  text
);

create table if not exists handoffs (
  id            uuid primary key default gen_random_uuid(),
  story_id      text not null references stories(id) on delete cascade,
  from_stage    text not null,
  to_stage      text not null,
  to_person_id  text references people(id),
  by_person_id  text references people(id),
  created_at    timestamptz not null default now()
);

create table if not exists activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null,
  person_id   text not null references people(id),
  kind        text not null check (kind in ('assigned', 'completed', 'handoff')),
  story_slug  text not null,
  task_type   text,
  weight      text,
  note        text
);
create index if not exists activity_at_idx on activity (at);

-- Tasks can be unassigned (nobody has them yet). Safe to run on an existing database.
alter table tasks alter column assignee_id drop not null;

create table if not exists app_meta (
  key    text primary key,
  value  text not null
);

-- Row-level security: the prototype only has the EIC view, so anyone with the
-- anon key can read. Nobody can write to the tables directly; the only write
-- paths are hand_off() and set_task_status() below, which check the rules.
alter table desks    enable row level security;
alter table people   enable row level security;
alter table stories  enable row level security;
alter table tasks    enable row level security;
alter table handoffs enable row level security;
alter table activity enable row level security;
alter table app_meta enable row level security;

drop policy if exists read_all on desks;    create policy read_all on desks    for select to anon, authenticated using (true);
drop policy if exists read_all on people;   create policy read_all on people   for select to anon, authenticated using (true);
drop policy if exists read_all on stories;  create policy read_all on stories  for select to anon, authenticated using (true);
drop policy if exists read_all on tasks;    create policy read_all on tasks    for select to anon, authenticated using (true);
drop policy if exists read_all on handoffs; create policy read_all on handoffs for select to anon, authenticated using (true);
drop policy if exists read_all on activity; create policy read_all on activity for select to anon, authenticated using (true);
drop policy if exists read_all on app_meta; create policy read_all on app_meta for select to anon, authenticated using (true);

-- Move a story to a new stage and record the hand-off, in one transaction.
create or replace function hand_off(p_story_id text, p_to_stage text, p_to_person text, p_by text)
returns handoffs
language plpgsql
security definer
set search_path = public
as $$
declare
  s stories;
  h handoffs;
  stages text[] := array['reporting', 'desk', 'copy', 'ready'];
begin
  if p_to_stage not in ('reporting', 'desk', 'copy', 'ready') then
    raise exception 'Unknown stage: %', p_to_stage;
  end if;

  select * into s from stories where id = p_story_id for update;
  if not found then
    raise exception 'Story not found: %', p_story_id;
  end if;

  -- Same rules as canHandOff() in src/lib/logic.ts: forward one stop at a time,
  -- and each stop needs certain tasks done first. Sending a story back is allowed.
  if array_position(stages, p_to_stage) > array_position(stages, s.stage) then
    if array_position(stages, p_to_stage) > array_position(stages, s.stage) + 1 then
      raise exception 'Stories move one stop at a time';
    end if;
    if exists (
      select 1 from tasks t
      where t.story_id = p_story_id and t.status <> 'done'
        and (p_to_stage = 'ready'
          or (p_to_stage = 'desk' and t.type = 'source')
          or (p_to_stage = 'copy' and t.type in ('source', 'edit')))
    ) then
      raise exception 'Unfinished tasks have to be done before %', p_to_stage;
    end if;
    if p_to_stage in ('copy', 'ready') and exists (
      select 1 from tasks t where t.story_id = p_story_id and t.status = 'blocked'
    ) then
      raise exception 'A blocked task has to be unblocked before %', p_to_stage;
    end if;
  end if;

  update stories set stage = p_to_stage where id = p_story_id;

  insert into handoffs (story_id, from_stage, to_stage, to_person_id, by_person_id)
  values (p_story_id, s.stage, p_to_stage, p_to_person, p_by)
  returning * into h;

  insert into activity (at, person_id, kind, story_slug, note)
  values (now(), p_by, 'handoff', s.slug, s.stage || ' → ' || p_to_stage);

  return h;
end;
$$;

grant execute on function hand_off(text, text, text, text) to anon, authenticated;

-- Change a task's status. A task can't start or finish until the tasks it
-- depends on are done (same rule as canSetStatus() in src/lib/logic.ts).
create or replace function set_task_status(p_task_id text, p_status text, p_by text)
returns tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  t tasks;
  slug text;
begin
  if p_status not in ('todo', 'active', 'blocked', 'done') then
    raise exception 'Unknown status: %', p_status;
  end if;

  select * into t from tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found: %', p_task_id;
  end if;

  if p_status in ('active', 'done') and t.assignee_id is null then
    raise exception 'Nobody has % yet. Assign someone first.', t.label;
  end if;

  if p_status in ('active', 'done') and exists (
    select 1 from tasks d where d.id = any(t.depends_on) and d.status <> 'done'
  ) then
    raise exception '% is waiting on an earlier task', t.label;
  end if;

  update tasks
     set status = p_status,
         blocked_reason = case when p_status = 'blocked' then blocked_reason else null end
   where id = p_task_id
  returning * into t;

  if p_status = 'done' and t.assignee_id is not null then
    select s.slug into slug from stories s where s.id = t.story_id;
    insert into activity (at, person_id, kind, story_slug, task_type, weight, note)
    values (now(), t.assignee_id, 'completed', slug, t.type, t.weight, 'marked done by ' || p_by);
  end if;

  return t;
end;
$$;

grant execute on function set_task_status(text, text, text) to anon, authenticated;

-- Add or change a task: assign someone, change its weight or name, or change what
-- it waits on. Same rules as validateTask() in src/lib/logic.ts:
--   * a task can only wait on other tasks in the same story, never on itself,
--   * no loops (A waits on B waits on A),
--   * a task that has started can't gain a new prerequisite that isn't done.
-- Changing the assignee logs an "assigned" activity (their history and load).
create or replace function save_task(p_task jsonb, p_by text)
returns tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  t tasks;
  prev tasks;
  deps text[];
  new_deps text[];
  slug text;
begin
  deps := coalesce(array(select jsonb_array_elements_text(coalesce(p_task->'depends_on', '[]'::jsonb))), '{}');
  if coalesce(trim(p_task->>'label'), '') = '' then
    raise exception 'Give the task a name';
  end if;
  if (p_task->>'id') = any(deps) then
    raise exception 'A task can''t depend on itself';
  end if;
  if exists (
    select 1 from unnest(deps) d
    where not exists (select 1 from tasks x where x.id = d and x.story_id = p_task->>'story_id')
  ) then
    raise exception 'Tasks can only depend on tasks in the same story';
  end if;
  if exists (
    with recursive up(id) as (
      select unnest(deps)
      union
      select unnest(x.depends_on) from tasks x join up on x.id = up.id
    )
    select 1 from up where up.id = p_task->>'id'
  ) then
    raise exception 'That dependency would make a loop';
  end if;

  select * into prev from tasks where id = p_task->>'id' for update;
  new_deps := array(select unnest(deps) except select unnest(coalesce(prev.depends_on, '{}')));
  -- A task with nobody on it (assignee_id null) can't be started or finished.
  if (p_task->>'status') in ('active', 'done') and nullif(p_task->>'assignee_id', '') is null then
    raise exception 'Nobody has % yet. Assign someone first.', p_task->>'label';
  end if;

  if (p_task->>'status') in ('active', 'done') and exists (
    select 1 from tasks d where d.id = any(new_deps) and d.status <> 'done'
  ) then
    raise exception 'A task that has started can''t wait on an unfinished one';
  end if;

  insert into tasks (id, story_id, type, label, weight, status, assignee_id, due_at, depends_on, blocked_reason)
  values (p_task->>'id', p_task->>'story_id', p_task->>'type', p_task->>'label', p_task->>'weight',
          p_task->>'status', nullif(p_task->>'assignee_id', ''), (p_task->>'due_at')::timestamptz, deps,
          nullif(p_task->>'blocked_reason', ''))
  on conflict (id) do update
     set type = excluded.type, label = excluded.label, weight = excluded.weight, status = excluded.status,
         assignee_id = excluded.assignee_id, due_at = excluded.due_at, depends_on = excluded.depends_on,
         blocked_reason = excluded.blocked_reason
  returning * into t;

  if t.assignee_id is not null and (prev.id is null or prev.assignee_id is distinct from t.assignee_id) then
    select s.slug into slug from stories s where s.id = t.story_id;
    insert into activity (at, person_id, kind, story_slug, task_type, weight, note)
    values (now(), t.assignee_id, 'assigned', slug, t.type, t.weight, t.label || ' · assigned by ' || p_by);
  end if;

  return t;
end;
$$;

grant execute on function save_task(jsonb, text) to anon, authenticated;

-- Remove a task. Tasks that waited on it stop waiting on it.
create or replace function delete_task(p_task_id text, p_by text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update tasks set depends_on = array_remove(depends_on, p_task_id) where p_task_id = any(depends_on);
  delete from tasks where id = p_task_id;
end;
$$;

grant execute on function delete_task(text, text) to anon, authenticated;

-- Add a story to tonight's budget with its tasks and what waits on what, in one
-- transaction. Same rules as validateStory() in src/lib/logic.ts. A new story
-- starts in Reporting and its tasks start as "to do"; each assigned task logs an
-- "assigned" activity (their history and load), like save_task().
-- p_restore = true puts back a story that was just deleted (the Undo after
-- "Delete story"): its stage, task statuses and hand-off history come back as they
-- were, and no new activity is logged.
create or replace function create_story(p_story jsonb, p_tasks jsonb, p_handoffs jsonb, p_by text, p_restore boolean default false)
returns stories
language plpgsql
security definer
set search_path = public
as $$
declare
  s stories;
  ids text[];
  tasks_in jsonb := coalesce(p_tasks, '[]'::jsonb);
begin
  if coalesce(p_story->>'slug', '') !~ '^[A-Z0-9][A-Z0-9-]{1,29}$' then
    raise exception 'A slug is 2 to 30 capital letters, numbers or dashes, like CITY-BUDGET';
  end if;
  if coalesce(trim(p_story->>'headline'), '') = '' then
    raise exception 'Give the story a headline';
  end if;
  if exists (select 1 from stories where id = p_story->>'id' or upper(slug) = upper(p_story->>'slug')) then
    raise exception 'There''s already a story slugged %', p_story->>'slug';
  end if;
  if not exists (select 1 from desks where id = p_story->>'desk_id' and kind = 'print') then
    raise exception 'Pick one of the print desks';
  end if;
  if not exists (select 1 from people where id = p_story->>'writer_id') then
    raise exception 'Pick who is writing it';
  end if;
  if not exists (select 1 from people where id = p_story->>'editor_id') then
    raise exception 'Pick who is editing it';
  end if;

  ids := array(select x->>'id' from jsonb_array_elements(tasks_in) x);
  if exists (select 1 from jsonb_array_elements(tasks_in) x where coalesce(trim(x->>'label'), '') = '') then
    raise exception 'Give every task a name';
  end if;
  if exists (
    select 1 from jsonb_array_elements(tasks_in) x, jsonb_array_elements_text(coalesce(x->'depends_on', '[]'::jsonb)) d
    where d = x->>'id' or not d = any(ids)
  ) then
    raise exception 'A task can only wait on another task in this story';
  end if;

  insert into stories (id, slug, headline, deck, desk_id, writer_id, editor_id, stage, next_deadline, publish_at)
  values (p_story->>'id', p_story->>'slug', trim(p_story->>'headline'), nullif(trim(p_story->>'deck'), ''),
          p_story->>'desk_id', p_story->>'writer_id', p_story->>'editor_id',
          case when p_restore then p_story->>'stage' else 'reporting' end,
          (p_story->>'next_deadline')::timestamptz, (p_story->>'publish_at')::timestamptz)
  returning * into s;

  insert into tasks (id, story_id, type, label, weight, status, assignee_id, due_at, depends_on, blocked_reason)
  select x->>'id', s.id, x->>'type', trim(x->>'label'), x->>'weight',
         case when p_restore then x->>'status' else 'todo' end,
         nullif(x->>'assignee_id', ''), (x->>'due_at')::timestamptz,
         array(select jsonb_array_elements_text(coalesce(x->'depends_on', '[]'::jsonb))),
         case when p_restore then nullif(x->>'blocked_reason', '') end
  from jsonb_array_elements(tasks_in) x;

  if exists (
    with recursive up(start, id) as (
      select t.id, unnest(t.depends_on) from tasks t where t.story_id = s.id
      union
      select up.start, unnest(x.depends_on) from tasks x join up on x.id = up.id
    )
    select 1 from up where up.start = up.id
  ) then
    raise exception 'Those links would make a loop';
  end if;
  if exists (select 1 from tasks t where t.story_id = s.id and t.status in ('active', 'done') and t.assignee_id is null) then
    raise exception 'A task that has started needs someone on it';
  end if;

  if p_restore then
    insert into handoffs (id, story_id, from_stage, to_stage, to_person_id, by_person_id, created_at)
    select (h->>'id')::uuid, s.id, h->>'from_stage', h->>'to_stage', nullif(h->>'to_person_id', ''),
           nullif(h->>'by_person_id', ''), (h->>'created_at')::timestamptz
    from jsonb_array_elements(coalesce(p_handoffs, '[]'::jsonb)) h
    where (h->>'id') ~ '^[0-9a-f-]{36}$';
  else
    insert into activity (at, person_id, kind, story_slug, task_type, weight, note)
    select now(), t.assignee_id, 'assigned', s.slug, t.type, t.weight, t.label || ' · assigned by ' || p_by
    from tasks t where t.story_id = s.id and t.assignee_id is not null;
  end if;

  return s;
end;
$$;

grant execute on function create_story(jsonb, jsonb, jsonb, text, boolean) to anon, authenticated;

-- Take a story off the budget. Its tasks and hand-off history go with it; past
-- activity stays in people's history.
create or replace function delete_story(p_story_id text, p_by text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from stories where id = p_story_id;
end;
$$;

grant execute on function delete_story(text, text) to anon, authenticated;

-- Live updates (used to keep several open browsers in sync).
do $$
begin
  alter publication supabase_realtime add table stories, tasks, handoffs;
exception when duplicate_object then null;
end $$;

-- Activity too, so someone's history updates on every screen when they're assigned.
do $$
begin
  alter publication supabase_realtime add table activity;
exception when duplicate_object then null;
end $$;

-- The demo clock. The seed is "production night" with deadlines a few hours out,
-- so left alone for a few days every story would read as days overdue. The app
-- calls this when it opens and every few minutes while it's on screen. After a
-- break of more than an hour it moves every time in the database forward by the
-- length of the break, so the night picks up where it was left and nobody's
-- changes are lost. Safe to run on an existing database.
create or replace function catch_up_clock()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  last timestamptz;
  gap  interval;
begin
  perform pg_advisory_xact_lock(4120);  -- one caller at a time
  select value::timestamptz into last from app_meta where key = 'clock';
  if last is not null and now() - last > interval '1 hour' then
    gap := now() - last;
    update stories  set next_deadline = next_deadline + gap, publish_at = publish_at + gap where true;
    update tasks    set due_at = due_at + gap where due_at is not null;
    update handoffs set created_at = created_at + gap where true;
    update activity set at = at + gap where true;
  end if;
  insert into app_meta (key, value) values ('clock', now()::text)
  on conflict (key) do update set value = excluded.value;
  return coalesce(extract(epoch from gap)::integer, 0);
end;
$$;
grant execute on function catch_up_clock() to anon, authenticated;
