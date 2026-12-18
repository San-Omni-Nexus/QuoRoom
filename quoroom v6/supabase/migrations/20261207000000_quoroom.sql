-- ===========================================================================
--  QuoRoom database (Supabase / Postgres)
--  Run this once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
--  Then run supabase/seed.sql the same way.
--
--  Security model
--   * Row Level Security is ON for every table. The browser only ever holds
--     the public "anon" key, so these rules are what protects the data.
--   * Students can read the course catalogue, slides, calendar and
--     announcements. They can NOT read the question bank: quiz questions reach
--     them only through start_quiz / get_attempt, without the answers, and
--     answers come back only after finish_attempt.
--   * Admins are people listed in public.admins (owner, editor, reviewer).
--     Nobody can make themselves an admin: the owner adds an email to
--     admin_invites, and that person claims it after signing in.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.colleges (
  id text primary key,
  name text not null,
  position int not null default 0
);

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  college_id text not null references public.colleges(id) on delete cascade,
  name text not null unique,
  years int not null default 4 check (years between 1 and 7)
);
create index on public.programmes (college_id);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.programmes(id) on delete cascade,
  year int not null check (year between 1 and 7),
  name text not null,
  code text,
  credit_hours numeric(4,1) not null default 3 check (credit_hours >= 0 and credit_hours <= 12),
  semester int not null default 1 check (semester in (1, 2)),
  created_at timestamptz not null default now()
);
create index on public.courses (programme_id, year);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  position int not null,               -- 1-based teaching order
  name text not null
);
create index on public.topics (course_id, position);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  kind text not null check (kind in ('Slides', 'Reference material', 'Past questions')),
  name text not null,
  storage_path text,                    -- path inside the "materials" storage bucket
  mime text,
  size bigint not null default 0,
  status text not null default 'reading' check (status in ('reading', 'ocr', 'check', 'ready', 'failed')),
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.materials (course_id);

create table public.material_topics (
  material_id uuid not null references public.materials(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  primary key (material_id, topic_id)
);
create index on public.material_topics (topic_id);

-- Text read out of each file, in page ranges (filled by process-material).
create table public.material_chunks (
  material_id uuid not null references public.materials(id) on delete cascade,
  start_page int not null,
  end_page int not null,
  text text not null default '',
  unclear int[] not null default '{}',
  primary key (material_id, start_page)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  question text not null,
  options text[] not null check (cardinality(options) between 2 and 6),
  answer int not null check (answer >= 0),
  explanation text not null default '',
  source text not null default '',
  -- pending: AI draft waiting for review
  -- approved: in the pool served to everyone
  -- live: written on the spot for one student (created_for), not reviewed
  -- removed: taken out, and dropped from every score it counted in
  state text not null default 'pending' check (state in ('pending', 'approved', 'live', 'removed')),
  is_live boolean not null default false,
  created_for uuid references auth.users(id) on delete set null,
  reports int not null default 0,
  open_reports int not null default 0,
  report_open boolean not null default false,
  reasons jsonb not null default '{}',
  created_by uuid,
  created_at timestamptz not null default now(),
  corrected_at timestamptz,
  removed_at timestamptz,
  check (answer < cardinality(options))
);
create index on public.questions (topic_id, state);
create index on public.questions (course_id, state);
create index on public.questions (created_for, created_at) where created_for is not null;
create index on public.questions (report_open) where report_open;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 1),
  email text,
  phone text not null,
  college_id text not null references public.colleges(id),
  programme_id uuid not null references public.programmes(id),
  year int not null check (year between 1 and 7),
  created_at timestamptz not null default now()
);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  role text not null check (role in ('owner', 'editor', 'reviewer')),
  scope text not null default 'Everything',
  created_at timestamptz not null default now()
);

create table public.admin_invites (
  email text primary key check (email = lower(email)),
  role text not null check (role in ('owner', 'editor', 'reviewer')),
  scope text not null default 'Everything',
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  topic_no int not null,               -- 1-based topic the student picked
  mode text not null check (mode in ('only', 'cum')),
  set_no int not null default 1,
  question_ids uuid[] not null,
  answers int[] not null,
  current int not null default 0,
  status text not null default 'in_progress' check (status in ('in_progress', 'finished', 'abandoned')),
  correct boolean[],
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.attempts (user_id, course_id);
create index on public.attempts using gin (question_ids);

create table public.reports (
  question_id uuid not null references public.questions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  title text not null,
  type text not null default 'Semester' check (type in ('Semester', 'Exams', 'Holiday', 'Deadline')),
  aud text not null default 'All students',
  draft boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.timetables (
  programme_id uuid not null references public.programmes(id) on delete cascade,
  year int not null,
  slots jsonb not null default '[]',
  primary key (programme_id, year)
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  aud text not null default 'All students',
  push boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  date date not null
);
create index on public.reminders (user_id);

create table public.settings (
  id int primary key default 1 check (id = 1),
  auto_top_up boolean not null default true,
  auto_hide boolean not null default true,
  hide_after int not null default 3,
  pool_target int not null default 60,
  daily_live_cap int not null default 200
);
insert into public.settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Who is an admin?  (security definer so policies can call them cheaply)
-- ---------------------------------------------------------------------------
create function public.my_admin_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.admins where user_id = auth.uid()
$$;
create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;
create function public.is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and role in ('owner', 'editor'))
$$;
create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and role = 'owner')
$$;

-- Profile email always comes from the sign-in account, not from the browser.
create function public.profiles_set_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email := (select email from auth.users where id = new.id);
  return new;
end $$;
create trigger profiles_set_email before insert or update on public.profiles
  for each row execute function public.profiles_set_email();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.colleges enable row level security;
alter table public.programmes enable row level security;
alter table public.courses enable row level security;
alter table public.topics enable row level security;
alter table public.materials enable row level security;
alter table public.material_topics enable row level security;
alter table public.material_chunks enable row level security;
alter table public.questions enable row level security;
alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.admin_invites enable row level security;
alter table public.attempts enable row level security;
alter table public.reports enable row level security;
alter table public.events enable row level security;
alter table public.timetables enable row level security;
alter table public.announcements enable row level security;
alter table public.reminders enable row level security;
alter table public.settings enable row level security;

-- Sign-up form needs colleges and programmes before the student has an account.
create policy "anyone reads colleges" on public.colleges for select to anon, authenticated using (true);
create policy "editors write colleges" on public.colleges for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "anyone reads programmes" on public.programmes for select to anon, authenticated using (true);
create policy "editors write programmes" on public.programmes for all to authenticated using (public.is_editor()) with check (public.is_editor());

create policy "signed in reads courses" on public.courses for select to authenticated using (true);
create policy "editors write courses" on public.courses for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "signed in reads topics" on public.topics for select to authenticated using (true);
create policy "editors write topics" on public.topics for all to authenticated using (public.is_editor()) with check (public.is_editor());

-- Students see slides, reference material and past questions.
create policy "students read slides, admins read all" on public.materials for select to authenticated
  using (kind in ('Slides', 'Reference material', 'Past questions') or public.is_admin());
create policy "editors write materials" on public.materials for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "read material topics" on public.material_topics for select to authenticated
  using (public.is_admin() or exists (select 1 from public.materials m where m.id = material_id and m.kind in ('Slides', 'Reference material', 'Past questions')));
create policy "editors write material topics" on public.material_topics for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "admins read material text" on public.material_chunks for select to authenticated using (public.is_admin());
create policy "editors write material text" on public.material_chunks for all to authenticated using (public.is_editor()) with check (public.is_editor());

-- The question bank (with answers) is admin-only.
create policy "admins read questions" on public.questions for select to authenticated using (public.is_admin());
create policy "editors write questions" on public.questions for all to authenticated using (public.is_editor()) with check (public.is_editor());

create policy "own profile or admin" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "create own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "admins read admins" on public.admins for select to authenticated using (public.is_admin());
create policy "owner manages admins" on public.admins for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner manages invites" on public.admin_invites for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Attempts and reports are written only through the functions below.
create policy "own attempts" on public.attempts for select to authenticated using (user_id = auth.uid());
create policy "own reports or admin" on public.reports for select to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "students read published events" on public.events for select to authenticated using (not draft or public.is_admin());
create policy "editors write events" on public.events for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "signed in reads timetables" on public.timetables for select to authenticated using (true);
create policy "editors write timetables" on public.timetables for all to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "signed in reads announcements" on public.announcements for select to authenticated using (true);
create policy "editors write announcements" on public.announcements for all to authenticated using (public.is_editor()) with check (public.is_editor());

create policy "own reminders" on public.reminders for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "signed in reads settings" on public.settings for select to authenticated using (true);
create policy "editors change settings" on public.settings for update to authenticated using (public.is_editor()) with check (public.is_editor());

-- ---------------------------------------------------------------------------
-- Admin sign-in: claim an invite
-- ---------------------------------------------------------------------------
create function public.claim_admin() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_inv public.admin_invites;
  v_role text;
begin
  if auth.uid() is null then return null; end if;
  select role into v_role from public.admins where user_id = auth.uid();
  if v_role is not null then return v_role; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  select * into v_inv from public.admin_invites where email = v_email;
  if not found then return null; end if;
  insert into public.admins (user_id, email, role, scope) values (auth.uid(), v_email, v_inv.role, v_inv.scope);
  delete from public.admin_invites where email = v_email;
  return v_inv.role;
end $$;

-- ---------------------------------------------------------------------------
-- Catalogue helpers for the admin side (save a whole list in one go)
-- ---------------------------------------------------------------------------
-- p_courses: [{id?, name, cr, sem, code?}] in any order. Courses missing from
-- the list are deleted (with their topics, files and questions).
create function public.save_courses(p_programme uuid, p_year int, p_courses jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c jsonb; keep uuid[] := '{}'; v_id uuid;
begin
  if not public.is_editor() then raise exception 'Only admins can change courses' using errcode = '42501'; end if;
  for c in select * from jsonb_array_elements(p_courses) loop
    v_id := null;
    if (c->>'id') ~* '^[0-9a-f-]{36}$' then
      update public.courses set name = c->>'name', credit_hours = (c->>'cr')::numeric, semester = coalesce((c->>'sem')::int, 1), code = c->>'code'
        where id = (c->>'id')::uuid and programme_id = p_programme and year = p_year returning id into v_id;
    end if;
    if v_id is null then
      insert into public.courses (programme_id, year, name, credit_hours, semester, code)
        values (p_programme, p_year, c->>'name', (c->>'cr')::numeric, coalesce((c->>'sem')::int, 1), c->>'code') returning id into v_id;
    end if;
    keep := keep || v_id;
  end loop;
  delete from public.courses where programme_id = p_programme and year = p_year and id <> all (keep);
end $$;

-- p_topics: [{id?, name}] in teaching order. Missing topics are deleted.
create function public.save_topics(p_course uuid, p_topics jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t jsonb; i int := 0; keep uuid[] := '{}'; v_id uuid;
begin
  if not public.is_editor() then raise exception 'Only admins can change topics' using errcode = '42501'; end if;
  for t in select * from jsonb_array_elements(p_topics) loop
    i := i + 1; v_id := null;
    if (t->>'id') ~* '^[0-9a-f-]{36}$' then
      update public.topics set position = i, name = t->>'name' where id = (t->>'id')::uuid and course_id = p_course returning id into v_id;
    end if;
    if v_id is null then
      insert into public.topics (course_id, position, name) values (p_course, i, t->>'name') returning id into v_id;
    end if;
    keep := keep || v_id;
  end loop;
  delete from public.topics where course_id = p_course and id <> all (keep);
end $$;

-- ---------------------------------------------------------------------------
-- Quizzes
-- ---------------------------------------------------------------------------
-- Same sizing as js/core/rules.js: "only" = 20; cumulative = 20,30,40,50 then 60;
-- the chosen topic gets 60%, the rest is split evenly over earlier topics.
create function public.quiz_mix(p_topic int, p_mode text) returns table (t int, c int)
language plpgsql immutable as $$
declare total int; own int; rest int; k int; base int; extra int; i int;
begin
  total := case when p_mode = 'only' then 20 else least(10 + 10 * p_topic, 60) end;
  if p_mode = 'only' or p_topic = 1 then t := p_topic; c := total; return next; return; end if;
  own := round(total * 0.6); rest := total - own; k := p_topic - 1;
  base := rest / k; extra := rest - base * k;
  for i in 1..k loop t := i; c := base + case when i <= extra then 1 else 0 end; return next; end loop;
  t := p_topic; c := own; return next;
end $$;

-- Can everyone be served this approved question right now?
create function public.servable(q public.questions, s public.settings) returns boolean
language sql immutable as $$
  select q.state = 'approved' and not (s.auto_hide and q.report_open and q.open_reports >= s.hide_after)
$$;

-- What the browser gets for an attempt: questions WITHOUT answers.
create function public.attempt_payload(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode, 'set', a.set_no,
    'answers', to_jsonb(a.answers), 'q', a.current,
    'questions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', u.qid,
        'topic', coalesce(tp.position - 1, 0),
        'q', coalesce(q.question, 'This question was removed. Pick any option to move on.'),
        'opts', coalesce(to_jsonb(q.options), '["A","B","C","D"]'::jsonb)
      ) order by u.o), '[]'::jsonb)
      from unnest(a.question_ids) with ordinality as u(qid, o)
      left join public.questions q on q.id = u.qid
      left join public.topics tp on tp.id = q.topic_id))
  from public.attempts a where a.id = p_id and a.user_id = auth.uid()
$$;

-- Build a fresh question set.
--  1. Unseen approved questions (plus live ones already written for this student).
--  2. If a topic runs short, return status "short" with what is missing; the
--     app asks the live-questions function to write them, then calls again.
--  3. With p_allow_short (AI unavailable), top up with questions seen before.
create function public.start_quiz(p_course uuid, p_topic int, p_mode text, p_allow_short boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.settings;
  m record;
  v_tid uuid;
  v_seen uuid[];
  v_picked uuid[] := '{}';
  v_got uuid[];
  v_more uuid[];
  v_short jsonb := '[]';
  v_set int;
  v_id uuid;
  v_n int;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_mode not in ('only', 'cum') then raise exception 'Unknown quiz mode'; end if;
  select * into s from public.settings where id = 1;
  select coalesce(array_agg(distinct x), '{}') into v_seen
    from public.attempts a, unnest(a.question_ids) x where a.user_id = v_uid and a.course_id = p_course;

  for m in select * from public.quiz_mix(p_topic, p_mode) loop
    select id into v_tid from public.topics where course_id = p_course and position = m.t;
    if v_tid is null then continue; end if;
    select coalesce(array_agg(id), '{}') into v_got from (
      select q.id from public.questions q
      where q.topic_id = v_tid and q.id <> all (v_seen) and q.id <> all (v_picked)
        and (public.servable(q, s) or (q.state = 'live' and q.created_for = v_uid))
      order by (q.state = 'live'), random() limit m.c) x;
    v_n := coalesce(array_length(v_got, 1), 0);
    if v_n < m.c then
      if p_allow_short then
        select coalesce(array_agg(id), '{}') into v_more from (
          select q.id from public.questions q
          where q.topic_id = v_tid and q.id <> all (v_picked) and q.id <> all (v_got)
            and (public.servable(q, s) or (q.state = 'live' and q.created_for = v_uid))
          order by random() limit m.c - v_n) x;
        v_got := v_got || v_more;
      else
        v_short := v_short || jsonb_build_object('topic_id', v_tid, 'topic', m.t, 'count', m.c - v_n);
      end if;
    end if;
    v_picked := v_picked || v_got;
  end loop;

  if jsonb_array_length(v_short) > 0 then return jsonb_build_object('status', 'short', 'needs', v_short); end if;
  v_n := coalesce(array_length(v_picked, 1), 0);
  if v_n = 0 then return jsonb_build_object('status', 'empty'); end if;

  update public.attempts set status = 'abandoned'
    where user_id = v_uid and course_id = p_course and topic_no = p_topic and mode = p_mode and status = 'in_progress';
  select count(*) + 1 into v_set from public.attempts
    where user_id = v_uid and course_id = p_course and topic_no = p_topic and mode = p_mode;
  insert into public.attempts (user_id, course_id, topic_no, mode, set_no, question_ids, answers)
    values (v_uid, p_course, p_topic, p_mode, v_set, v_picked, array_fill(null::int, array[v_n]))
    returning id into v_id;
  return public.attempt_payload(v_id) || jsonb_build_object('status', 'ok', 'fresh', true);
end $$;

create function public.get_attempt(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.attempt_payload(p_id) || jsonb_build_object('fresh', false)
  where exists (select 1 from public.attempts where id = p_id and user_id = auth.uid() and status = 'in_progress')
$$;

create function public.save_progress(p_id uuid, p_answers int[], p_current int) returns void
language sql security definer set search_path = public as $$
  update public.attempts set answers = p_answers, current = greatest(0, least(p_current, cardinality(question_ids) - 1))
  where id = p_id and user_id = auth.uid() and status = 'in_progress' and cardinality(p_answers) = cardinality(question_ids)
$$;

-- Scored review of a finished attempt. A question is dropped from the score if
-- it was removed, deleted, or had its answer corrected after the attempt.
create function public.attempt_review(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with a as (select * from public.attempts where id = p_id and user_id = auth.uid() and status = 'finished'),
  items as (
    select u.o, q.question, q.options, q.answer, q.explanation, a.answers[u.o] as yours, coalesce(a.correct[u.o], false) as correct,
      (q.id is null or q.state = 'removed' or (q.corrected_at is not null and q.corrected_at > a.finished_at)) as dropped
    from a, unnest(a.question_ids) with ordinality as u(qid, o) left join public.questions q on q.id = u.qid)
  select jsonb_build_object(
    'id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode, 'set', a.set_no, 'finishedAt', a.finished_at,
    'right', (select count(*) from items where not dropped and correct),
    'total', (select count(*) from items where not dropped),
    'dropped', (select count(*) from items where dropped),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('q', coalesce(question, 'Question deleted'), 'opts', coalesce(to_jsonb(options), '[]'::jsonb),
        'ans', answer, 'why', explanation, 'yours', yours, 'correct', correct, 'dropped', dropped) order by o), '[]'::jsonb) from items))
  from a
$$;

create function public.finish_attempt(p_id uuid, p_answers int[]) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.attempts a set
    answers = p_answers,
    correct = (select array_agg(coalesce(p_answers[u.o] = q.answer, false) order by u.o)
               from unnest(a.question_ids) with ordinality as u(qid, o) left join public.questions q on q.id = u.qid),
    status = 'finished', finished_at = now()
  where a.id = p_id and a.user_id = auth.uid() and a.status = 'in_progress' and cardinality(p_answers) = cardinality(a.question_ids);
  if not found then raise exception 'This attempt is already finished or was restarted.'; end if;
  return public.attempt_review(p_id);
end $$;

-- Percentage score of one finished attempt, after drops (null if nothing counts).
create function public.attempt_pct(a public.attempts) returns int
language sql stable security definer set search_path = public as $$
  select case when count(*) filter (where not d) = 0 then null
    else round(100.0 * count(*) filter (where not d and c) / count(*) filter (where not d))::int end
  from (
    select (q.id is null or q.state = 'removed' or (q.corrected_at is not null and q.corrected_at > a.finished_at)) as d,
           coalesce(a.correct[u.o], false) as c
    from unnest(a.question_ids) with ordinality as u(qid, o) left join public.questions q on q.id = u.qid) x
$$;

-- Everything the student app needs about the student's own quizzes.
create function public.my_quiz_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'courseId', course_id, 'topic', topic_no, 'mode', mode,
        'q', current, 'total', cardinality(question_ids))), '[]'::jsonb)
      from public.attempts where user_id = auth.uid() and status = 'in_progress'),
    'results', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode,
        'pct', public.attempt_pct(a), 'finishedAt', a.finished_at) order by a.finished_at), '[]'::jsonb)
      from public.attempts a where a.user_id = auth.uid() and a.status = 'finished'),
    'reported', (select coalesce(jsonb_agg(question_id), '[]'::jsonb) from public.reports where user_id = auth.uid()))
$$;

-- A student reports a question they were actually served.
create function public.report_question(p_question uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.attempts where user_id = auth.uid() and question_ids @> array[p_question]) then
    raise exception 'You can only report questions from your own quizzes.';
  end if;
  insert into public.reports (question_id, user_id, reason) values (p_question, auth.uid(), left(p_reason, 60))
    on conflict do nothing;
  if found then
    update public.questions set reports = reports + 1, open_reports = open_reports + 1, report_open = true,
      reasons = reasons || jsonb_build_object(left(p_reason, 60), coalesce((reasons->>left(p_reason, 60))::int, 0) + 1)
    where id = p_question;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Review queue (admins)
--   approve: draft goes into the pool      keep: reported, checked, correct
--   save:    edited and approved; if the answer changed on a question students
--            already answered, it is dropped from those earlier scores
--   remove:  out of quizzes and dropped from every score     undo: back to waiting
-- ---------------------------------------------------------------------------
create function public.review_question(p_id uuid, p_action text, p_edits jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.questions; v_recalc boolean := false; v_served boolean;
begin
  if not public.is_admin() then raise exception 'Only admins can review questions' using errcode = '42501'; end if;
  select * into q from public.questions where id = p_id for update;
  if not found then return jsonb_build_object('recalculated', false); end if;
  v_served := q.state in ('approved', 'live');
  if p_action = 'approve' then
    update public.questions set state = 'approved', report_open = false, open_reports = 0 where id = p_id;
  elsif p_action = 'keep' then
    update public.questions set state = 'approved', is_live = false, report_open = false, open_reports = 0 where id = p_id;
  elsif p_action = 'save' then
    v_recalc := v_served and (p_edits->>'ans')::int is distinct from q.answer;
    update public.questions set state = 'approved', is_live = false, report_open = false, open_reports = 0,
      question = p_edits->>'q',
      options = array(select jsonb_array_elements_text(p_edits->'opts')),
      answer = (p_edits->>'ans')::int,
      explanation = coalesce(p_edits->>'why', ''),
      corrected_at = case when v_recalc then now() else corrected_at end
    where id = p_id;
  elsif p_action = 'remove' then
    v_recalc := v_served;
    update public.questions set state = 'removed', removed_at = now(), report_open = false, open_reports = 0 where id = p_id;
  elsif p_action = 'undo' then
    update public.questions set state = 'pending', removed_at = null where id = p_id;
  else
    raise exception 'Unknown review action %', p_action;
  end if;
  return jsonb_build_object('recalculated', v_recalc);
end $$;

create function public.approve_all_pending() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Only admins can review questions' using errcode = '42501'; end if;
  update public.questions set state = 'approved' where state = 'pending' and not report_open;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Admin dashboard numbers
-- ---------------------------------------------------------------------------
create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'students', (select count(*) from public.profiles),
    'active7', (select count(distinct user_id) from public.attempts where started_at > now() - interval '7 days'),
    'quizzes', (select count(*) from public.attempts where status = 'finished'),
    'avg', (select round(avg(public.attempt_pct(a))) from public.attempts a where status = 'finished'),
    'liveToday', (select count(*) from public.questions where state = 'live' and created_at > now() - interval '1 day'),
    'byProgramme', (select coalesce(jsonb_agg(r order by r.students desc), '[]'::jsonb) from (
        select p.name, count(distinct pr.id) as students,
          count(distinct a.user_id) filter (where a.started_at > now() - interval '7 days') as active,
          count(a.id) filter (where a.status = 'finished') as quizzes,
          round(avg(public.attempt_pct(a)) filter (where a.status = 'finished')) as avg
        from public.programmes p join public.profiles pr on pr.programme_id = p.id
        left join public.attempts a on a.user_id = pr.id
        group by p.name limit 20) r),
    'weakTopics', (select coalesce(jsonb_agg(r order by r.avg), '[]'::jsonb) from (
        select t.name as topic, c.name as course, round(avg(public.attempt_pct(a))) as avg, count(*) as quizzes
        from public.attempts a join public.courses c on c.id = a.course_id
        join public.topics t on t.course_id = a.course_id and t.position = a.topic_no
        where a.status = 'finished' group by t.name, c.name having count(*) >= 3
        order by avg limit 6) r));
end $$;

-- ---------------------------------------------------------------------------
-- Function permissions. Supabase lets anon/authenticated run public functions
-- by default; take that away from the internal helpers.
-- ---------------------------------------------------------------------------
revoke execute on function public.attempt_payload(uuid) from public, anon, authenticated;
revoke execute on function public.attempt_review(uuid) from public, anon, authenticated;
revoke execute on function public.attempt_pct(public.attempts) from public, anon, authenticated;
revoke execute on function public.profiles_set_email() from public, anon, authenticated;
revoke execute on function public.start_quiz(uuid, int, text, boolean) from public, anon;
revoke execute on function public.get_attempt(uuid) from public, anon;
revoke execute on function public.save_progress(uuid, int[], int) from public, anon;
revoke execute on function public.finish_attempt(uuid, int[]) from public, anon;
revoke execute on function public.my_quiz_state() from public, anon;
revoke execute on function public.report_question(uuid, text) from public, anon;
revoke execute on function public.review_question(uuid, text, jsonb) from public, anon;
revoke execute on function public.approve_all_pending() from public, anon;
revoke execute on function public.admin_stats() from public, anon;
revoke execute on function public.save_courses(uuid, int, jsonb) from public, anon;
revoke execute on function public.save_topics(uuid, jsonb) from public, anon;
revoke execute on function public.claim_admin() from public, anon;

-- ---------------------------------------------------------------------------
-- File storage: one private bucket. Path: <course_id>/<material_id>/<file name>
-- Students may open slide files; everything else is admin-only.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('materials', 'materials', false, 52428800)
on conflict (id) do nothing;

create policy "students open slides" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and (public.is_admin() or exists (
    select 1 from public.materials m where m.storage_path = storage.objects.name and m.kind in ('Slides', 'Reference material', 'Past questions'))));
create policy "editors upload files" on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and public.is_editor());
create policy "editors update files" on storage.objects for update to authenticated
  using (bucket_id = 'materials' and public.is_editor());
create policy "editors delete files" on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and public.is_editor());
-- QuoRoom: table and function permissions for the website's keys.
-- Safe to run more than once. Row Level Security still decides which rows
-- each person can see or change; these lines only let the API reach the tables.
grant usage on schema public to anon, authenticated;
grant select on public.colleges, public.programmes to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

grant execute on function
  public.my_admin_role(), public.is_admin(), public.is_editor(), public.is_owner(),
  public.claim_admin(), public.save_courses(uuid, int, jsonb), public.save_topics(uuid, jsonb),
  public.start_quiz(uuid, int, text, boolean), public.get_attempt(uuid),
  public.save_progress(uuid, int[], int), public.finish_attempt(uuid, int[]),
  public.my_quiz_state(), public.report_question(uuid, text),
  public.review_question(uuid, text, jsonb), public.approve_all_pending(), public.admin_stats(),
  public.quiz_mix(int, text), public.servable(public.questions, public.settings)
to authenticated;
grant execute on function public.is_admin(), public.is_editor(), public.is_owner() to anon;

-- Password sign-in (EMAIL_CODES off): lets the admin page check whether an email
-- has an invite before creating its account. Returns only true/false.
create or replace function public.is_invited(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_invites where email = lower(trim(p_email)))
$$;
grant execute on function public.is_invited(text) to anon, authenticated;
