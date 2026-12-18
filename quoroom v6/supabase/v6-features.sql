-- ===========================================================================
--  QuoRoom v6 add-on: Mistake Notebook, badges and streaks, Study Rooms with
--  chat and live quizzes, "Want to try too?" links, offline quizzes,
--  CWA Planner, and the admin Room reports page.
--
--  Run this ONCE on your live database, after supabase/v5-fill-in.sql:
--    Supabase dashboard > SQL Editor > New query > paste this whole file > Run
--  You do NOT need to run the main schema (migrations/...quoroom.sql) again.
--
--  What it changes
--   * Adds new tables and columns only. No existing rows are changed or deleted.
--   * Adds new functions. Old app versions keep working with the old ones.
--   * Answers still never reach a phone before an attempt is finished:
--     live quizzes reveal an answer only after its timer ends, and challenge
--     links point to a frozen list of question ids, not the questions.
--   * Room chat messages are deleted after 30 days.
--
--  It runs as one transaction: if anything fails, nothing is changed.
--  Running it a second time is harmless.
-- ===========================================================================
begin;

-- ---------------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------------
-- Days follow Ghana time (Africa/Accra).
create or replace function public.qr_day(p timestamptz) returns date
language sql stable as $$ select (p at time zone 'Africa/Accra')::date $$;
create or replace function public.qr_today() returns date
language sql stable as $$ select public.qr_day(now()) $$;

create or replace function public.qr_my_programme() returns uuid
language sql stable security definer set search_path = public as $$
  select programme_id from public.profiles where id = auth.uid()
$$;
create or replace function public.qr_my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from public.profiles where id = auth.uid()), 'Someone')
$$;
create or replace function public.qr_first(p text) returns text
language sql immutable as $$ select split_part(trim(coalesce(p, 'Someone')), ' ', 1) $$;

-- Short codes without look-alike characters (no 0/O, 1/I).
create or replace function public.qr_code(n int) returns text
language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, n)
$$;

-- ---------------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------------
alter table public.attempts add column if not exists challenge_id text;      -- set when taken from a "Want to try too?" link
alter table public.attempts add column if not exists answered_at timestamptz; -- offline quizzes: when the answers were given
alter table public.attempts add column if not exists share_score boolean not null default false;
alter table public.attempts add column if not exists awarded jsonb;          -- badges this attempt earned
alter table public.profiles add column if not exists cwa_plan jsonb;         -- CWA Planner settings
alter table public.profiles add column if not exists rooms_rules_at timestamptz;
create index if not exists attempts_challenge on public.attempts (challenge_id) where challenge_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Badges and the daily streak
-- ---------------------------------------------------------------------------
create table if not exists public.badges (
  user_id uuid not null references auth.users(id) on delete cascade,
  badge text not null,
  count int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (user_id, badge)
);
create table if not exists public.activity_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  n int not null default 1,
  primary key (user_id, day)
);
alter table public.badges enable row level security;
alter table public.activity_days enable row level security;
drop policy if exists "own badges" on public.badges;
create policy "own badges" on public.badges for select to authenticated using (user_id = auth.uid());
drop policy if exists "own activity" on public.activity_days;
create policy "own activity" on public.activity_days for select to authenticated using (user_id = auth.uid());

-- Give a badge. Repeatable badges count up (Gold x4); others are given once.
-- Returns true when something was given.
create or replace function public.qr_award(p_user uuid, p_badge text, p_repeat boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_repeat then
    insert into public.badges (user_id, badge) values (p_user, p_badge)
      on conflict (user_id, badge) do update set count = public.badges.count + 1, last_at = now();
    return true;
  end if;
  insert into public.badges (user_id, badge) values (p_user, p_badge) on conflict do nothing;
  return found;
end $$;

-- Current streak, best streak and rest days saved, worked out from practice days.
-- Every 7 days in a row earns a rest day (keep up to 2). A missed day uses one
-- automatically. Today doesn't break the streak until it is over.
create or replace function public.qr_streak(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date; first date; today date := public.qr_today(); cur int := 0; best int := 0; rest int := 0; run int := 0;
  active boolean; did_today boolean;
begin
  select min(day) into first from public.activity_days where user_id = p_user;
  if first is null then return jsonb_build_object('current', 0, 'best', 0, 'rest', 0, 'today', false); end if;
  d := first;
  while d <= today loop
    active := exists (select 1 from public.activity_days where user_id = p_user and day = d);
    if active then
      cur := cur + 1; run := run + 1;
      if run % 7 = 0 then rest := least(rest + 1, 2); end if;
    elsif d < today then
      if cur > 0 and rest > 0 then rest := rest - 1;   -- rest day used, streak kept
      else cur := 0; run := 0; rest := 0; end if;
    end if;
    best := greatest(best, cur);
    d := d + 1;
  end loop;
  did_today := exists (select 1 from public.activity_days where user_id = p_user and day = today);
  return jsonb_build_object('current', cur, 'best', best, 'rest', rest, 'today', did_today);
end $$;

-- Record a practice day and give any streak badges it unlocks. Returns new badge ids.
create or replace function public.qr_activity(p_user uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s jsonb; t int; out jsonb := '[]';
begin
  insert into public.activity_days (user_id, day) values (p_user, least(p_day, public.qr_today()))
    on conflict (user_id, day) do update set n = public.activity_days.n + 1;
  s := public.qr_streak(p_user);
  foreach t in array array[3, 7, 14, 30, 100] loop
    if (s->>'current')::int >= t and public.qr_award(p_user, 'streak' || t, false) then out := out || to_jsonb('streak' || t); end if;
  end loop;
  return out;
end $$;

-- Badges for one finished attempt. Returns the badge ids it earned.
create or replace function public.qr_award_attempt(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.attempts; pct int; nq int; prev int; b text; out jsonb := '[]';
  allowed double precision; took double precision; mastered boolean;
begin
  select * into a from public.attempts where id = p_id and status = 'finished';
  if not found then return out; end if;
  pct := public.attempt_pct(a);
  nq := cardinality(a.question_ids);
  if pct is null then return out; end if;

  -- Score badges: 20+ questions.
  if nq >= 20 then
    b := case when pct = 100 then 'perfect' when pct >= 90 then 'gold' when pct >= 80 then 'silver' when pct >= 70 then 'bronze' end;
    if b is not null then perform public.qr_award(a.user_id, b, true); out := out || to_jsonb(b); end if;
  end if;

  -- Speed badges: timed online attempts with 70%+.
  if a.deadline is not null and a.answered_at is null and pct >= 70 then
    allowed := extract(epoch from a.deadline - a.started_at);
    took := extract(epoch from a.finished_at - a.started_at);
    if allowed > 0 then
      b := case when took <= allowed / 3 then 'lightning' when took <= allowed / 2 then 'quick' end;
      if b is not null then perform public.qr_award(a.user_id, b, true); out := out || to_jsonb(b); end if;
    end if;
  end if;

  -- Improvement badges: against the last finished attempt on the same topic and mode.
  select public.attempt_pct(p) into prev from public.attempts p
    where p.user_id = a.user_id and p.course_id = a.course_id and p.topic_no = a.topic_no and p.mode = a.mode
      and p.status = 'finished' and p.id <> a.id and p.finished_at <= a.finished_at
    order by p.finished_at desc limit 1;
  if prev is not null then
    if pct - prev >= 10 then perform public.qr_award(a.user_id, 'climber', true); out := out || '"climber"'::jsonb; end if;
    if prev < 50 and pct >= 70 then perform public.qr_award(a.user_id, 'comeback', true); out := out || '"comeback"'::jsonb; end if;
  end if;

  -- Course master: best score 80%+ on every topic of the course (once per course).
  if pct >= 80 then
    select bool_and(exists (
        select 1 from public.attempts x where x.user_id = a.user_id and x.course_id = a.course_id and x.topic_no = t.position
          and x.status = 'finished' and public.attempt_pct(x) >= 80)) and count(*) > 0
      into mastered from public.topics t where t.course_id = a.course_id;
    if mastered and public.qr_award(a.user_id, 'master:' || a.course_id, false) then out := out || '"master"'::jsonb; end if;
  end if;

  -- Streak: a quiz of 10+ questions counts for the day it was answered.
  if nq >= 10 then
    out := out || public.qr_activity(a.user_id, public.qr_day(
      case when a.answered_at is not null and a.answered_at > now() - interval '48 hours' then a.answered_at else a.finished_at end));
  end if;
  update public.attempts set awarded = out where id = p_id;
  return out;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Mistake Notebook
-- ---------------------------------------------------------------------------
-- One row per question a student got wrong. Due dates: 1 day after a wrong
-- answer, 3 days after the first right one. Two right answers on different
-- days = mastered. A wrong answer later sends it back to the start.
create table if not exists public.mistakes (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  wrong int not null default 1,
  rights int not null default 0,
  last_right date,
  due date,
  status text not null default 'new' check (status in ('new', 'learning', 'mastered')),
  tag text check (tag in ('unknown', 'careless', 'misread')),
  note text check (length(note) <= 500),
  yours jsonb,
  attempt_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, question_id)
);
create index if not exists mistakes_due on public.mistakes (user_id, due);
alter table public.mistakes enable row level security;
drop policy if exists "own mistakes" on public.mistakes;
create policy "own mistakes" on public.mistakes for select to authenticated using (user_id = auth.uid());

-- Save the wrong answers of a finished attempt into its owner's notebook.
create or replace function public.qr_note_mistakes(p_id uuid, p_due date default null) returns int
language plpgsql security definer set search_path = public as $$
declare a public.attempts; i int; n int := 0; q public.questions; v jsonb;
begin
  select * into a from public.attempts where id = p_id and status = 'finished';
  if not found then return 0; end if;
  for i in 1..cardinality(a.question_ids) loop
    continue when coalesce(a.got[i], case when coalesce(a.correct[i], false) then 1 else 0 end) >= coalesce(a.out_of[i], 1);
    select * into q from public.questions where id = a.question_ids[i];
    continue when not found or q.state = 'removed';
    v := case when coalesce(q.kind, 'mcq') = 'mcq' then to_jsonb(a.answers[i]) else a.responses->(i - 1) end;
    insert into public.mistakes as m (user_id, question_id, course_id, due, yours, attempt_id)
      values (a.user_id, q.id, q.course_id, coalesce(p_due, public.qr_today() + 1), v, a.id)
      on conflict (user_id, question_id) do update set wrong = m.wrong + 1, rights = 0, last_right = null,
        due = coalesce(p_due, public.qr_today() + 1), status = 'learning', yours = excluded.yours, attempt_id = excluded.attempt_id, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- The notebook, with answers and explanations (only for questions this student
-- has already finished, so nothing is revealed early).
create or replace function public.my_mistakes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.question_id, 'courseId', m.course_id, 'topic', coalesce(t.position, 1) - 1,
      'kind', coalesce(q.kind, 'mcq'), 'q', q.question, 'opts', to_jsonb(q.options), 'ans', q.answer,
      'blanks', q.blanks, 'parts', q.parts, 'why', q.explanation,
      'yours', m.yours, 'wrong', m.wrong, 'rights', m.rights, 'due', m.due, 'status', m.status,
      'tag', m.tag, 'note', m.note, 'at', m.updated_at) order by m.due nulls last, m.updated_at desc), '[]'::jsonb)
  from public.mistakes m
  join public.questions q on q.id = m.question_id and q.state <> 'removed'
  left join public.topics t on t.id = q.topic_id
  where m.user_id = auth.uid()
$$;

create or replace function public.set_mistake(p_question uuid, p_tag text, p_note text) returns void
language sql security definer set search_path = public as $$
  update public.mistakes set tag = case when p_tag in ('unknown', 'careless', 'misread') then p_tag end,
    note = nullif(left(trim(coalesce(p_note, '')), 500), ''), updated_at = now()
  where user_id = auth.uid() and question_id = p_question
$$;

-- Results of a mistake drill: [{id, right}]. Returns {badges, mastered}.
create or replace function public.drill_finish(p_results jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r jsonb; m public.mistakes; today date := public.qr_today(); newly int := 0; n int := 0; out jsonb := '[]'; total int;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    select * into m from public.mistakes where user_id = uid and question_id = (r->>'id')::uuid for update;
    continue when not found;
    n := n + 1;
    if (r->>'right')::boolean then
      if m.status <> 'mastered' and (m.last_right is null or m.last_right < today) then
        m.rights := m.rights + 1; m.last_right := today;
        if m.rights >= 2 then m.status := 'mastered'; m.due := null; newly := newly + 1;
        else m.status := 'learning'; m.due := today + 3; end if;
      end if;
    else
      m.wrong := m.wrong + 1; m.rights := 0; m.last_right := null; m.due := today + 1; m.status := 'learning';
    end if;
    update public.mistakes set rights = m.rights, last_right = m.last_right, status = m.status, due = m.due, wrong = m.wrong, updated_at = now()
      where user_id = uid and question_id = m.question_id;
  end loop;
  select count(*) into total from public.mistakes where user_id = uid and status = 'mastered';
  if total >= 25 and public.qr_award(uid, 'slayer', false) then out := out || '"slayer"'::jsonb; end if;
  if n >= 3 or (n > 0 and not exists (select 1 from public.mistakes where user_id = uid and due <= today)) then
    out := out || public.qr_activity(uid, today);
  end if;
  return jsonb_build_object('badges', out, 'mastered', newly);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Finishing an attempt (v6): marks, fills the notebook, gives badges.
--    p_answered_at: for quizzes answered offline, when the answers were given.
-- ---------------------------------------------------------------------------
create or replace function public.finish_attempt_v6(p_id uuid, p_answers int[], p_responses jsonb, p_answered_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; b jsonb;
begin
  r := public.finish_attempt_v5(p_id, p_answers, p_responses);
  if p_answered_at is not null then
    update public.attempts set answered_at = least(greatest(p_answered_at, started_at), now()) where id = p_id;
  end if;
  perform public.qr_note_mistakes(p_id);
  b := public.qr_award_attempt(p_id);
  return r || jsonb_build_object('badges', b, 'streak', public.qr_streak(auth.uid()));
end $$;

-- Badges, streak and counts for the Progress & Badges page.
create or replace function public.my_progress() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'streak', public.qr_streak(auth.uid()),
    'badges', (select coalesce(jsonb_agg(jsonb_build_object('id', badge, 'count', count, 'first', first_at, 'last', last_at)), '[]'::jsonb)
               from public.badges where user_id = auth.uid()),
    'days', (select coalesce(jsonb_agg(day order by day), '[]'::jsonb) from public.activity_days
             where user_id = auth.uid() and day > public.qr_today() - 35))
$$;

-- Paused attempts no longer list challenge attempts (they open from their link).
create or replace function public.my_quiz_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'courseId', course_id, 'topic', topic_no, 'mode', mode,
        'q', current, 'total', cardinality(question_ids))), '[]'::jsonb)
      from public.attempts where user_id = auth.uid() and status = 'in_progress' and challenge_id is null),
    'results', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode,
        'pct', public.attempt_pct(a), 'finishedAt', a.finished_at, 'challenge', a.challenge_id) order by a.finished_at), '[]'::jsonb)
      from public.attempts a where a.user_id = auth.uid() and a.status = 'finished'),
    'reported', (select coalesce(jsonb_agg(question_id), '[]'::jsonb) from public.reports where user_id = auth.uid()))
$$;

-- ---------------------------------------------------------------------------
-- 5. Study Rooms: a lounge per programme and year, plus study groups
-- ---------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lounge', 'group')),
  programme_id uuid not null references public.programmes(id) on delete cascade,
  year int,
  name text not null check (length(trim(name)) between 2 and 40),
  about text check (length(about) <= 140),
  course_id uuid references public.courses(id) on delete set null,
  open boolean not null default true,
  code text unique,
  owner uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists rooms_one_lounge on public.rooms (programme_id, year) where kind = 'lounge';
create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  name text not null default 'Someone',
  last_read timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists room_members_user on public.room_members (user_id);
create table if not exists public.room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null default 'Someone',
  body text not null default '' check (length(body) <= 1000),
  link jsonb,
  kind text not null default 'text' check (kind in ('text', 'system')),
  deleted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists room_messages_room on public.room_messages (room_id, created_at desc);
create index if not exists room_messages_old on public.room_messages (created_at);
create table if not exists public.room_mutes (
  user_id uuid not null references auth.users(id) on delete cascade,
  muted uuid not null references auth.users(id) on delete cascade,
  primary key (user_id, muted)
);
create table if not exists public.room_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.room_messages(id) on delete cascade,
  reporter uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'Something else',
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  unique (message_id, reporter)
);
create table if not exists public.room_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz,                -- null = until lifted
  reason text,
  by uuid,
  created_at timestamptz not null default now()
);

-- Live quiz tables (functions in section 7)
create table if not exists public.live_quizzes (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  host uuid references auth.users(id) on delete set null,
  course_id uuid not null references public.courses(id) on delete cascade,
  label text not null,
  question_ids uuid[] not null,
  secs int not null default 20,
  status text not null default 'lobby' check (status in ('lobby', 'running', 'done')),
  current int not null default 0,          -- 0-based question index
  q_started timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.live_players (
  quiz_id uuid not null references public.live_quizzes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (quiz_id, user_id)
);
create table if not exists public.live_answers (
  quiz_id uuid not null references public.live_quizzes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  q int not null,
  choice int not null,
  correct boolean not null,
  points int not null,
  at timestamptz not null default now(),
  primary key (quiz_id, user_id, q)
);
alter table public.live_quizzes enable row level security;   -- read only through the functions below
alter table public.live_players enable row level security;
alter table public.live_answers enable row level security;

create or replace function public.qr_is_member(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.room_members where room_id = p_room and user_id = auth.uid())
$$;
create or replace function public.qr_banned(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.room_bans where user_id = p_user and (until is null or until > now()))
$$;
create or replace function public.qr_can_moderate(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and public.scope_covers((select programme_id from public.rooms where id = p_room))
$$;

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_messages enable row level security;
alter table public.room_mutes enable row level security;
alter table public.room_reports enable row level security;
alter table public.room_bans enable row level security;
drop policy if exists "see rooms of my programme" on public.rooms;
create policy "see rooms of my programme" on public.rooms for select to authenticated
  using (programme_id = public.qr_my_programme() or public.qr_is_member(id) or public.is_admin());
drop policy if exists "see members of my rooms" on public.room_members;
create policy "see members of my rooms" on public.room_members for select to authenticated
  using (public.qr_is_member(room_id) or public.is_admin());
-- Members read the last 30 days of their rooms. Older messages are deleted.
drop policy if exists "read my rooms for 30 days" on public.room_messages;
create policy "read my rooms for 30 days" on public.room_messages for select to authenticated
  using ((public.qr_is_member(room_id) or public.is_admin()) and created_at > now() - interval '30 days');
drop policy if exists "own mutes" on public.room_mutes;
create policy "own mutes" on public.room_mutes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "admins read room reports" on public.room_reports;
create policy "admins read room reports" on public.room_reports for select to authenticated using (public.is_admin());
drop policy if exists "own ban or admin" on public.room_bans;
create policy "own ban or admin" on public.room_bans for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Delete messages older than 30 days (a batch at a time; called as people chat).
create or replace function public.qr_rooms_cleanup() returns int
language sql security definer set search_path = public as $$
  with gone as (delete from public.room_messages where id in (
    select id from public.room_messages where created_at < now() - interval '30 days' limit 500) returning 1)
  select count(*)::int from gone
$$;

create or replace function public.qr_room_json(r public.rooms) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'about', r.about, 'open', r.open,
    'code', case when exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = auth.uid()) then r.code end,
    'courseId', r.course_id, 'owner', r.owner = auth.uid(),
    'members', (select count(*) from public.room_members m where m.room_id = r.id),
    'member', exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = auth.uid()),
    'unread', (select count(*) from public.room_messages x join public.room_members m on m.room_id = x.room_id and m.user_id = auth.uid()
               where x.room_id = r.id and x.created_at > m.last_read and x.created_at > now() - interval '30 days' and x.user_id is distinct from auth.uid()),
    'last', (select jsonb_build_object('name', x.name, 'body', case when x.deleted then 'Message removed' else left(x.body, 80) end, 'at', x.created_at)
             from public.room_messages x where x.room_id = r.id and x.created_at > now() - interval '30 days' order by x.created_at desc limit 1),
    'live', (select jsonb_build_object('id', l.id, 'label', l.label, 'status', l.status) from public.live_quizzes l
             where l.room_id = r.id and l.status in ('lobby', 'running') and l.created_at > now() - interval '3 hours' order by l.created_at desc limit 1))
$$;

-- Everything for the Study Rooms tab. Puts the student in their lounge.
create or replace function public.rooms_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; lounge public.rooms; pname text;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'Finish your profile first'; end if;
  select * into lounge from public.rooms where kind = 'lounge' and programme_id = p.programme_id and year = p.year;
  if not found then
    select name into pname from public.programmes where id = p.programme_id;
    insert into public.rooms (kind, programme_id, year, name, open)
      values ('lounge', p.programme_id, p.year, left(pname, 30) || ' Y' || p.year || ' lounge', true)
      on conflict do nothing;
    select * into lounge from public.rooms where kind = 'lounge' and programme_id = p.programme_id and year = p.year;
  end if;
  insert into public.room_members (room_id, user_id, name) values (lounge.id, p.id, p.full_name)
    on conflict (room_id, user_id) do update set name = excluded.name;
  -- Leave lounges of other years (after "Moved up a year").
  delete from public.room_members m using public.rooms r
    where m.room_id = r.id and m.user_id = p.id and r.kind = 'lounge' and r.id <> lounge.id;
  perform public.qr_rooms_cleanup();
  return jsonb_build_object(
    'rulesOk', p.rooms_rules_at is not null,
    'banned', (select jsonb_build_object('until', until, 'reason', reason) from public.room_bans where user_id = p.id and (until is null or until > now())),
    'lounge', public.qr_room_json(lounge),
    'mine', (select coalesce(jsonb_agg(public.qr_room_json(r) order by r.created_at), '[]'::jsonb) from public.rooms r
             join public.room_members m on m.room_id = r.id and m.user_id = p.id where r.kind = 'group'),
    'open', (select coalesce(jsonb_agg(public.qr_room_json(r) order by r.created_at desc), '[]'::jsonb) from public.rooms r
             where r.kind = 'group' and r.open and r.programme_id = p.programme_id
               and not exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = p.id)
               and (select count(*) from public.room_members m where m.room_id = r.id) < 30),
    'mutes', (select coalesce(jsonb_agg(muted), '[]'::jsonb) from public.room_mutes where user_id = p.id));
end $$;

create or replace function public.rooms_accept_rules() returns void
language sql security definer set search_path = public as $$
  update public.profiles set rooms_rules_at = now() where id = auth.uid()
$$;

create or replace function public.qr_system_message(p_room uuid, p_body text, p_link jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into public.room_messages (room_id, user_id, name, body, link, kind) values (p_room, null, 'QuoRoom', left(p_body, 1000), p_link, 'system')
$$;

create or replace function public.room_create(p_name text, p_open boolean, p_about text default null, p_course uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms; tries int := 0;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'Finish your profile first'; end if;
  if public.qr_banned(p.id) then raise exception 'You can''t start groups right now.'; end if;
  if (select count(*) from public.rooms where owner = p.id and kind = 'group') >= 5 then raise exception 'You can run up to 5 groups. Close one first.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Give the group a name.'; end if;
  loop
    begin
      insert into public.rooms (kind, programme_id, name, about, course_id, open, code, owner)
        values ('group', p.programme_id, left(trim(p_name), 40), nullif(left(trim(coalesce(p_about, '')), 140), ''), p_course, coalesce(p_open, true), public.qr_code(6), p.id)
        returning * into r;
      exit;
    exception when unique_violation then
      tries := tries + 1; if tries > 5 then raise; end if;
    end;
  end loop;
  insert into public.room_members (room_id, user_id, role, name) values (r.id, p.id, 'owner', p.full_name);
  perform public.qr_system_message(r.id, public.qr_first(p.full_name) || ' started the group.');
  return public.qr_room_json(r);
end $$;

-- Join an open group of your programme by id, or any group by its invite code.
create or replace function public.room_join(p_room uuid default null, p_code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'Finish your profile first'; end if;
  if p_code is not null then
    select * into r from public.rooms where kind = 'group' and code = upper(trim(p_code));
    if not found then raise exception 'No group has that code. Check it and try again.'; end if;
  else
    select * into r from public.rooms where id = p_room and kind = 'group' and open and programme_id = p.programme_id;
    if not found then raise exception 'That group is private. Ask a member for its code.'; end if;
  end if;
  if exists (select 1 from public.room_members where room_id = r.id and user_id = p.id) then return public.qr_room_json(r); end if;
  if (select count(*) from public.room_members where room_id = r.id) >= 30 then raise exception 'That group is full (30 people).'; end if;
  insert into public.room_members (room_id, user_id, name) values (r.id, p.id, p.full_name);
  perform public.qr_system_message(r.id, public.qr_first(p.full_name) || ' joined.');
  return public.qr_room_json(r);
end $$;

create or replace function public.room_leave(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rooms; nxt uuid;
begin
  select * into r from public.rooms where id = p_room and kind = 'group';
  if not found then raise exception 'You can''t leave your lounge.'; end if;
  delete from public.room_members where room_id = p_room and user_id = auth.uid();
  if not found then return; end if;
  if r.owner = auth.uid() then
    select user_id into nxt from public.room_members where room_id = p_room order by joined_at limit 1;
    if nxt is null then delete from public.rooms where id = p_room; return; end if;
    update public.rooms set owner = nxt where id = p_room;
    update public.room_members set role = 'owner' where room_id = p_room and user_id = nxt;
  end if;
  perform public.qr_system_message(p_room, public.qr_first(public.qr_my_name()) || ' left.');
end $$;

-- Group owner (or an admin) removes someone.
create or replace function public.room_remove(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rooms; who text;
begin
  select * into r from public.rooms where id = p_room;
  if not found or r.kind <> 'group' then raise exception 'Only study group owners can remove people.'; end if;
  if r.owner is distinct from auth.uid() and not public.qr_can_moderate(p_room) then raise exception 'Only the group owner can remove people.'; end if;
  if p_user = r.owner then raise exception 'The owner can''t be removed.'; end if;
  delete from public.room_members where room_id = p_room and user_id = p_user returning name into who;
  if who is not null then perform public.qr_system_message(p_room, public.qr_first(who) || ' was removed by the group owner.'); end if;
end $$;

create or replace function public.room_members_list(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'role', role, 'me', user_id = auth.uid()) order by role desc, name), '[]'::jsonb)
  from public.room_members where room_id = p_room and (public.qr_is_member(p_room) or public.is_admin())
$$;

-- Send a message. Members only, not while banned, at most one every 2 seconds.
-- Phone numbers are hidden. p_link: {type: "slides"|"quiz"|"live", ...} for in-app links.
create or replace function public.room_send(p_room uuid, p_body text, p_link jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m public.room_members; body text; v_row public.room_messages;
begin
  select * into m from public.room_members where room_id = p_room and user_id = uid;
  if not found then raise exception 'Join this room first.'; end if;
  if public.qr_banned(uid) then raise exception 'You can''t send messages right now. An admin paused your chat access.'; end if;
  if (select rooms_rules_at from public.profiles where id = uid) is null then raise exception 'Accept the room rules first.'; end if;
  if exists (select 1 from public.room_messages where user_id = uid and created_at > now() - interval '2 seconds') then
    raise exception 'Slow down a little: one message every 2 seconds.';
  end if;
  body := left(trim(coalesce(p_body, '')), 1000);
  body := regexp_replace(body, '(\+?\d[\d\s().-]{7,}\d)', '[number hidden]', 'g');
  if body = '' and p_link is null then raise exception 'Type a message first.'; end if;
  if p_link is not null and (jsonb_typeof(p_link) <> 'object' or p_link->>'type' not in ('slides', 'quiz', 'live') or pg_column_size(p_link) > 600) then p_link := null; end if;
  insert into public.room_messages (room_id, user_id, name, body, link) values (p_room, uid, m.name, body, p_link) returning * into v_row;
  update public.room_members set last_read = now() where room_id = p_room and user_id = uid;
  if random() < 0.05 then perform public.qr_rooms_cleanup(); end if;
  return to_jsonb(v_row);
end $$;

create or replace function public.room_read(p_room uuid) returns void
language sql security definer set search_path = public as $$
  update public.room_members set last_read = now() where room_id = p_room and user_id = auth.uid()
$$;

create or replace function public.room_report(p_message uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select room_id into rid from public.room_messages where id = p_message;
  if rid is null or not public.qr_is_member(rid) then raise exception 'You can only report messages in your rooms.'; end if;
  insert into public.room_reports (message_id, reporter, reason) values (p_message, auth.uid(), left(coalesce(p_reason, 'Something else'), 60))
    on conflict (message_id, reporter) do nothing;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Admin: Room reports (reported messages) and bans
-- ---------------------------------------------------------------------------
create or replace function public.admin_room_reports() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'reports', (select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', msg.id, 'body', msg.body, 'deleted', msg.deleted, 'author', msg.name, 'authorId', msg.user_id,
        'room', r.name, 'programme', pg.name, 'at', max(rep.created_at), 'sentAt', msg.created_at, 'count', count(*),
        'reasons', jsonb_agg(distinct rep.reason)) as x
      from public.room_reports rep join public.room_messages msg on msg.id = rep.message_id
      join public.rooms r on r.id = msg.room_id join public.programmes pg on pg.id = r.programme_id
      where rep.status = 'open' and public.scope_covers(r.programme_id)
      group by msg.id, r.name, pg.name) s),
    'bans', (select coalesce(jsonb_agg(jsonb_build_object('userId', b.user_id, 'name', coalesce(p.full_name, 'Student'), 'until', b.until, 'reason', b.reason) order by b.created_at desc), '[]'::jsonb)
             from public.room_bans b left join public.profiles p on p.id = b.user_id where b.until is null or b.until > now())) end
$$;

-- p_action: dismiss | delete | ban (also deletes). p_days: ban length, null = until lifted.
create or replace function public.admin_moderate(p_message uuid, p_action text, p_days int default 7) returns void
language plpgsql security definer set search_path = public as $$
declare msg public.room_messages;
begin
  select * into msg from public.room_messages where id = p_message;
  if not found then raise exception 'That message was already deleted.'; end if;
  if not public.qr_can_moderate(msg.room_id) then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_action in ('delete', 'ban') then update public.room_messages set deleted = true, body = '', link = null where id = p_message; end if;
  if p_action = 'ban' and msg.user_id is not null then
    insert into public.room_bans (user_id, until, reason, by)
      values (msg.user_id, case when p_days is null then null else now() + make_interval(days => p_days) end, 'Reported message', auth.uid())
      on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, by = excluded.by, created_at = now();
  end if;
  update public.room_reports set status = 'done' where message_id = p_message;
end $$;

create or replace function public.admin_unban(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  delete from public.room_bans where user_id = p_user;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Live quizzes in a room: same question at the same time, 20 s each.
--    The answer is sent only after a question's time is up.
-- ---------------------------------------------------------------------------
create or replace function public.live_create(p_room uuid, p_course uuid, p_topics int[], p_count int default 10) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.settings; qids uuid[]; cname text; v_id uuid; lbl text;
begin
  if not public.qr_is_member(p_room) then raise exception 'Join this room first.'; end if;
  if public.qr_banned(uid) then raise exception 'You can''t start live quizzes right now.'; end if;
  update public.live_quizzes set status = 'done' where room_id = p_room and status <> 'done' and created_at < now() - interval '3 hours';
  if exists (select 1 from public.live_quizzes where room_id = p_room and status <> 'done') then raise exception 'A live quiz is already on in this room. Join that one.'; end if;
  select * into s from public.settings where id = 1;
  select coalesce(array_agg(x.id), '{}') into qids from (
    select q.id from public.questions q join public.topics t on t.id = q.topic_id
    where q.course_id = p_course and t.position = any (p_topics) and coalesce(q.kind, 'mcq') = 'mcq' and public.servable(q, s)
    order by random() limit greatest(5, least(coalesce(p_count, 10), 20))) x;
  if cardinality(qids) < 3 then raise exception 'Not enough multiple-choice questions in those topics yet. Pick more topics.'; end if;
  select coalesce(nullif(code, ''), name) into cname from public.courses where id = p_course;
  lbl := cname || ' · ' || case when cardinality(p_topics) = 1 then 'Topic ' || p_topics[1] else 'Topics ' || array_to_string(p_topics, ', ') end;
  insert into public.live_quizzes (room_id, host, course_id, label, question_ids) values (p_room, uid, p_course, lbl, qids) returning live_quizzes.id into v_id;
  insert into public.live_players (quiz_id, user_id, name) values (v_id, uid, public.qr_my_name());
  perform public.qr_system_message(p_room, public.qr_first(public.qr_my_name()) || ' started a live quiz: ' || lbl || ' (' || cardinality(qids) || ' questions). Tap to join.',
    jsonb_build_object('type', 'live', 'id', v_id));
  return v_id;
end $$;

create or replace function public.live_join(p_quiz uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.live_quizzes;
begin
  select * into l from public.live_quizzes where id = p_quiz;
  if not found or not public.qr_is_member(l.room_id) then raise exception 'Join the room first.'; end if;
  if l.status = 'done' then raise exception 'This live quiz has ended.'; end if;
  insert into public.live_players (quiz_id, user_id, name) values (p_quiz, auth.uid(), public.qr_my_name()) on conflict do nothing;
end $$;

create or replace function public.live_start(p_quiz uuid) returns void
language sql security definer set search_path = public as $$
  update public.live_quizzes set status = 'running', current = 0, q_started = now() + interval '3 seconds'
  where id = p_quiz and host = auth.uid() and status = 'lobby'
$$;

create or replace function public.live_end(p_quiz uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.live_quizzes;
begin
  select * into l from public.live_quizzes where id = p_quiz for update;
  if not found then return; end if;
  if l.host is distinct from auth.uid() and not public.qr_can_moderate(l.room_id) then raise exception 'Only the host can end the quiz.'; end if;
  if l.status <> 'done' then perform public.qr_live_done(p_quiz); end if;
end $$;

-- Finish: the winner of a quiz with 4+ players gets Room champ; every player
-- who answered gets a practice day.
create or replace function public.qr_live_done(p_quiz uuid) returns void
language plpgsql security definer set search_path = public as $$
declare w uuid; n int; p record;
begin
  update public.live_quizzes set status = 'done' where id = p_quiz;
  select count(*) into n from public.live_players where quiz_id = p_quiz;
  select user_id into w from public.live_answers where quiz_id = p_quiz group by user_id order by sum(points) desc, min(at) limit 1;
  if n >= 4 and w is not null then perform public.qr_award(w, 'champ', true); end if;
  for p in select distinct user_id from public.live_answers where quiz_id = p_quiz loop
    perform public.qr_activity(p.user_id, public.qr_today());
  end loop;
end $$;

-- Move the quiz along: 20 s per question, then 6 s showing the answer. If every
-- player has answered, the answer shows straight away.
create or replace function public.qr_live_tick(p_quiz uuid) returns public.live_quizzes
language plpgsql security definer set search_path = public as $$
declare l public.live_quizzes; players int; answered int;
begin
  select * into l from public.live_quizzes where id = p_quiz for update;
  if l.status = 'lobby' and l.created_at < now() - interval '1 hour' then perform public.qr_live_done(p_quiz); l.status := 'done'; end if;
  if l.status <> 'running' then return l; end if;
  loop
    if now() >= l.q_started and now() < l.q_started + make_interval(secs => l.secs) then
      select count(*) into players from public.live_players where quiz_id = p_quiz;
      select count(*) into answered from public.live_answers where quiz_id = p_quiz and q = l.current;
      if players > 0 and answered >= players then
        l.q_started := now() - make_interval(secs => l.secs);
        update public.live_quizzes set q_started = l.q_started where id = p_quiz;
      end if;
    end if;
    exit when now() < l.q_started + make_interval(secs => l.secs + 6);
    if l.current + 1 >= cardinality(l.question_ids) then
      perform public.qr_live_done(p_quiz); l.status := 'done'; exit;
    end if;
    l.current := l.current + 1;
    l.q_started := greatest(now(), l.q_started + make_interval(secs => l.secs + 6));
    update public.live_quizzes set current = l.current, q_started = l.q_started where id = p_quiz;
  end loop;
  return l;
end $$;

create or replace function public.live_state(p_quiz uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); l public.live_quizzes; v_q public.questions; phase text; left_ms int; mine int; out jsonb;
begin
  select * into l from public.live_quizzes where id = p_quiz;
  if not found or not public.qr_is_member(l.room_id) then raise exception 'Join the room first.'; end if;
  l := public.qr_live_tick(p_quiz);
  phase := case when l.status = 'lobby' then 'lobby' when l.status = 'done' then 'done'
    when now() < l.q_started then 'countdown'
    when now() < l.q_started + make_interval(secs => l.secs) then 'question' else 'reveal' end;
  left_ms := case phase when 'countdown' then extract(epoch from l.q_started - now()) * 1000
    when 'question' then extract(epoch from l.q_started + make_interval(secs => l.secs) - now()) * 1000
    when 'reveal' then extract(epoch from l.q_started + make_interval(secs => l.secs + 6) - now()) * 1000 else 0 end;
  out := jsonb_build_object('id', l.id, 'roomId', l.room_id, 'label', l.label, 'status', l.status, 'phase', phase, 'left', greatest(left_ms, 0),
    'host', l.host = uid, 'total', cardinality(l.question_ids), 'current', l.current, 'secs', l.secs,
    'joined', exists (select 1 from public.live_players where quiz_id = p_quiz and user_id = uid),
    'players', (select coalesce(jsonb_agg(name order by joined_at), '[]'::jsonb) from public.live_players where quiz_id = p_quiz),
    'board', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'points', coalesce(s.pts, 0), 'me', p.user_id = uid) order by coalesce(s.pts, 0) desc, p.joined_at), '[]'::jsonb)
              from public.live_players p left join (select user_id, sum(points) pts from public.live_answers where quiz_id = p_quiz group by user_id) s on s.user_id = p.user_id));
  if phase in ('question', 'reveal') then
    select * into v_q from public.questions where id = l.question_ids[l.current + 1];
    select choice into mine from public.live_answers where quiz_id = p_quiz and user_id = uid and q = l.current;
    out := out || jsonb_build_object('question', jsonb_build_object('q', coalesce(v_q.question, 'Question removed'), 'opts', coalesce(to_jsonb(v_q.options), '["A","B","C","D"]'::jsonb)),
      'mine', mine, 'answered', (select count(*) from public.live_answers where quiz_id = p_quiz and q = l.current));
    if phase = 'reveal' then
      out := out || jsonb_build_object('ans', v_q.answer, 'why', v_q.explanation,
        'counts', (select coalesce(jsonb_object_agg(choice, n), '{}'::jsonb) from (select choice, count(*) n from public.live_answers where quiz_id = p_quiz and q = l.current group by choice) c));
    end if;
  end if;
  return out;
end $$;

create or replace function public.live_answer(p_quiz uuid, p_q int, p_choice int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); l public.live_quizzes; v_q public.questions; ok boolean; pts int; took double precision;
begin
  l := public.qr_live_tick(p_quiz);
  if l.id is null or l.status <> 'running' or l.current <> p_q or now() < l.q_started or now() >= l.q_started + make_interval(secs => l.secs) then
    return jsonb_build_object('ok', false, 'reason', 'Time''s up for that question.');
  end if;
  if not exists (select 1 from public.live_players where quiz_id = p_quiz and user_id = uid) then
    if not public.qr_is_member(l.room_id) then raise exception 'Join the room first.'; end if;
    insert into public.live_players (quiz_id, user_id, name) values (p_quiz, uid, public.qr_my_name()) on conflict do nothing;
  end if;
  select * into v_q from public.questions where id = l.question_ids[p_q + 1];
  ok := v_q.id is not null and p_choice = v_q.answer;
  took := extract(epoch from now() - l.q_started);
  pts := case when ok then 500 + round(500 * greatest(0, 1 - took / l.secs))::int else 0 end;
  insert into public.live_answers (quiz_id, user_id, q, choice, correct, points) values (p_quiz, uid, p_q, p_choice, ok, pts)
    on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 8. "Want to try too?" links: a frozen set of question ids from one attempt.
-- ---------------------------------------------------------------------------
create table if not exists public.challenges (
  code text primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  topic_no int not null,
  mode text not null,
  question_ids uuid[] not null,
  show_score boolean not null default true,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create unique index if not exists challenges_attempt on public.challenges (attempt_id);
alter table public.challenges enable row level security;   -- through the functions below only

create or replace function public.challenge_create(p_attempt uuid, p_show boolean) returns text
language plpgsql security definer set search_path = public as $$
declare a public.attempts; c text; tries int := 0;
begin
  select * into a from public.attempts where id = p_attempt and user_id = auth.uid() and status = 'finished';
  if not found then raise exception 'Finish the quiz first.'; end if;
  update public.challenges set show_score = coalesce(p_show, true) where attempt_id = p_attempt returning code into c;
  if c is not null then return c; end if;
  loop
    begin
      insert into public.challenges (code, owner, attempt_id, course_id, topic_no, mode, question_ids, show_score)
        values (public.qr_code(6), a.user_id, a.id, a.course_id, a.topic_no, a.mode, a.question_ids, coalesce(p_show, true))
        returning code into c;
      return c;
    exception when unique_violation then
      tries := tries + 1; if tries > 5 then raise; end if;
    end;
  end loop;
end $$;

create or replace function public.challenge_info(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', ch.code, 'owner', public.qr_first(p.full_name), 'mine', ch.owner = auth.uid(),
    'courseId', ch.course_id, 'courseName', co.name, 'courseCode', co.code, 'topic', ch.topic_no, 'mode', ch.mode,
    'topicName', (select name from public.topics where course_id = ch.course_id and position = ch.topic_no),
    'count', cardinality(ch.question_ids),
    'ownerPct', case when ch.show_score then public.attempt_pct(oa) end,
    'ownerRight', case when ch.show_score then (select coalesce(sum(x), 0) from unnest(oa.got) x) end,
    'ownerTotal', case when ch.show_score then (select coalesce(sum(x), 0) from unnest(oa.out_of) x) end,
    'expired', ch.expires_at < now(),
    'done', (select id from public.attempts where challenge_id = ch.code and user_id = auth.uid() and status = 'finished' order by finished_at desc limit 1),
    'inProgress', (select id from public.attempts where challenge_id = ch.code and user_id = auth.uid() and status = 'in_progress' limit 1))
  from public.challenges ch join public.courses co on co.id = ch.course_id
  left join public.profiles p on p.id = ch.owner
  left join public.attempts oa on oa.id = ch.attempt_id
  where ch.code = upper(trim(p_code))
$$;

create or replace function public.challenge_start(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); ch public.challenges; qids uuid[]; v_id uuid; n int;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into ch from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'That link doesn''t work. Ask your friend to send it again.'; end if;
  if ch.owner = uid then raise exception 'This is your own quiz. Send the link to a friend.'; end if;
  select a.id into v_id from public.attempts a where a.challenge_id = ch.code and a.user_id = uid and a.status = 'in_progress' limit 1;
  if v_id is not null then return public.attempt_payload(v_id) || jsonb_build_object('status', 'ok', 'fresh', false); end if;
  if ch.expires_at < now() then raise exception 'This link has expired (links last 14 days).'; end if;
  select coalesce(array_agg(u.qid order by u.o), '{}') into qids
    from unnest(ch.question_ids) with ordinality u(qid, o) join public.questions q on q.id = u.qid and q.state <> 'removed';
  n := cardinality(qids);
  if n = 0 then raise exception 'The questions in this quiz were removed.'; end if;
  insert into public.attempts (user_id, course_id, topic_no, mode, set_no, question_ids, answers, challenge_id)
    values (uid, ch.course_id, ch.topic_no, ch.mode, 1, qids, array_fill(null::int, array[n]), ch.code)
    returning attempts.id into v_id;
  return public.attempt_payload(v_id) || jsonb_build_object('status', 'ok', 'fresh', true);
end $$;

-- After trying a friend's quiz: how you both did. Comparisons with the friend
-- show only if they chose to show their score.
create or replace function public.challenge_compare(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ch public.challenges; me public.attempts; o public.attempts; both_n int; only_me int; only_o int;
begin
  select * into ch from public.challenges where code = upper(trim(p_code));
  if not found then return null; end if;
  select * into me from public.attempts where challenge_id = ch.code and user_id = auth.uid() and status = 'finished' order by finished_at desc limit 1;
  if not found then return null; end if;
  select * into o from public.attempts where id = ch.attempt_id;
  select count(*) filter (where m and w), count(*) filter (where m and not w), count(*) filter (where w and not m)
    into both_n, only_me, only_o
    from (select coalesce(me.correct[i], false) m, coalesce(o.correct[j], false) w
          from unnest(me.question_ids) with ordinality a(qid, i) join unnest(o.question_ids) with ordinality b(qid, j) on a.qid = b.qid) x;
  return jsonb_build_object('owner', (select public.qr_first(full_name) from public.profiles where id = ch.owner),
    'mePct', public.attempt_pct(me), 'shared', me.share_score,
    'ownerPct', case when ch.show_score then public.attempt_pct(o) end,
    'both', case when ch.show_score then both_n end, 'onlyMe', case when ch.show_score then only_me end, 'onlyOwner', case when ch.show_score then only_o end);
end $$;

create or replace function public.challenge_share(p_code text, p_on boolean) returns void
language sql security definer set search_path = public as $$
  update public.attempts set share_score = coalesce(p_on, false) where challenge_id = upper(trim(p_code)) and user_id = auth.uid() and status = 'finished'
$$;

-- For the sender: who tried each of your links (scores only from those who shared).
create or replace function public.my_challenges() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', ch.code, 'attemptId', ch.attempt_id, 'expires', ch.expires_at,
    'course', (select coalesce(co.code, co.name) from public.courses co where co.id = ch.course_id), 'topic', ch.topic_no, 'mode', ch.mode,
    'tried', (select count(distinct user_id) from public.attempts where challenge_id = ch.code and status = 'finished'),
    'shared', (select coalesce(jsonb_agg(jsonb_build_object('name', public.qr_first(p.full_name), 'pct', public.attempt_pct(a))), '[]'::jsonb)
               from public.attempts a join public.profiles p on p.id = a.user_id where a.challenge_id = ch.code and a.status = 'finished' and a.share_score))), '[]'::jsonb)
  from public.challenges ch where ch.owner = auth.uid() and ch.created_at > now() - interval '60 days'
$$;

-- ---------------------------------------------------------------------------
-- 9. Live chat: let Supabase Realtime send new messages to open rooms
--    (it still applies the read rules above to every listener).
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_messages') then
    alter publication supabase_realtime add table public.room_messages;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 10. One-off: put existing wrong answers into notebooks (due today) and
--     existing quiz days into streak history. Only runs on the first go.
-- ---------------------------------------------------------------------------
do $$ declare a record; begin
  if not exists (select 1 from public.mistakes) then
    for a in select id from public.attempts where status = 'finished' order by finished_at loop
      perform public.qr_note_mistakes(a.id, public.qr_today());
    end loop;
  end if;
end $$;
insert into public.activity_days (user_id, day)
  select distinct user_id, public.qr_day(finished_at) from public.attempts where status = 'finished' and cardinality(question_ids) >= 10
  on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 11. Permissions
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke execute on function
  public.qr_award(uuid, text, boolean), public.qr_streak(uuid), public.qr_activity(uuid, date), public.qr_award_attempt(uuid),
  public.qr_note_mistakes(uuid, date), public.qr_live_done(uuid), public.qr_live_tick(uuid), public.qr_rooms_cleanup(),
  public.qr_system_message(uuid, text, jsonb)
from public, anon, authenticated;
revoke execute on function
  public.my_mistakes(), public.set_mistake(uuid, text, text), public.drill_finish(jsonb),
  public.finish_attempt_v6(uuid, int[], jsonb, timestamptz), public.my_progress(),
  public.rooms_home(), public.rooms_accept_rules(), public.room_create(text, boolean, text, uuid), public.room_join(uuid, text),
  public.room_leave(uuid), public.room_remove(uuid, uuid), public.room_members_list(uuid), public.room_send(uuid, text, jsonb),
  public.room_read(uuid), public.room_report(uuid, text),
  public.admin_room_reports(), public.admin_moderate(uuid, text, int), public.admin_unban(uuid),
  public.live_create(uuid, uuid, int[], int), public.live_join(uuid), public.live_start(uuid), public.live_end(uuid),
  public.live_state(uuid), public.live_answer(uuid, int, int),
  public.challenge_create(uuid, boolean), public.challenge_info(text), public.challenge_start(text), public.challenge_compare(text),
  public.challenge_share(text, boolean), public.my_challenges()
from public, anon;
grant execute on function
  public.my_mistakes(), public.set_mistake(uuid, text, text), public.drill_finish(jsonb),
  public.finish_attempt_v6(uuid, int[], jsonb, timestamptz), public.my_progress(), public.my_quiz_state(),
  public.rooms_home(), public.rooms_accept_rules(), public.room_create(text, boolean, text, uuid), public.room_join(uuid, text),
  public.room_leave(uuid), public.room_remove(uuid, uuid), public.room_members_list(uuid), public.room_send(uuid, text, jsonb),
  public.room_read(uuid), public.room_report(uuid, text),
  public.admin_room_reports(), public.admin_moderate(uuid, text, int), public.admin_unban(uuid),
  public.live_create(uuid, uuid, int[], int), public.live_join(uuid), public.live_start(uuid), public.live_end(uuid),
  public.live_state(uuid), public.live_answer(uuid, int, int),
  public.challenge_create(uuid, boolean), public.challenge_info(text), public.challenge_start(text), public.challenge_compare(text),
  public.challenge_share(text, boolean), public.my_challenges(),
  public.qr_is_member(uuid), public.qr_banned(uuid), public.qr_can_moderate(uuid), public.qr_my_programme(), public.qr_my_name(),
  public.qr_room_json(public.rooms), public.qr_day(timestamptz), public.qr_today(), public.qr_first(text), public.qr_code(int)
to authenticated;


-- ---------------------------------------------------------------------------
-- Reference material and past questions: visible and openable for students
-- (same as student-references.sql, included here so one file does it all).
-- ---------------------------------------------------------------------------
drop policy if exists "students read slides, admins read all" on public.materials;
create policy "students read slides, admins read all" on public.materials for select to authenticated
  using (kind in ('Slides', 'Reference material', 'Past questions') or public.is_admin());
drop policy if exists "read material topics" on public.material_topics;
create policy "read material topics" on public.material_topics for select to authenticated
  using (public.is_admin() or exists (select 1 from public.materials m where m.id = material_id and m.kind in ('Slides', 'Reference material', 'Past questions')));
drop policy if exists "students open slides" on storage.objects;
create policy "students open slides" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and (public.is_admin() or exists (
    select 1 from public.materials m where m.storage_path = storage.objects.name and m.kind in ('Slides', 'Reference material', 'Past questions'))));

commit;
