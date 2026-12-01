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
  stage          text not null check (stage in ('sourcing', 'writing', 'editing', 'ready')),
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
  assignee_id     text references people(id),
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

create table if not exists app_meta (
  key    text primary key,
  value  text not null
);

-- Row-level security: the prototype only has the EIC view, so anyone with the
-- anon key can read. Nobody can write to the tables directly; the only write
-- path is hand_off() below.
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
begin
  if p_to_stage not in ('sourcing', 'writing', 'editing', 'ready') then
    raise exception 'Unknown stage: %', p_to_stage;
  end if;

  select * into s from stories where id = p_story_id for update;
  if not found then
    raise exception 'Story not found: %', p_story_id;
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

-- Live updates (used to keep several open browsers in sync).
do $$
begin
  alter publication supabase_realtime add table stories, tasks, handoffs;
exception when duplicate_object then null;
end $$;
