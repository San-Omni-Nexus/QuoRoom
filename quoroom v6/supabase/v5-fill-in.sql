-- ===========================================================================
--  QuoRoom v5 add-on: fill-in and case study questions, test timer, course reps
--
--  Run this ONCE on your live database, after the main schema:
--    Supabase dashboard > SQL Editor > New query > paste this whole file > Run
--  You do NOT need to run the main schema (migrations/...quoroom.sql) again.
--
--  What it changes
--   * Adds new columns only. Existing questions become "mcq" (multiple choice)
--     and keep working exactly as before. No rows are changed or deleted.
--   * Replaces some quiz functions so the database marks typed answers.
--     Students still never receive answers before they finish.
--   * Makes "Can manage" in Admins & roles real: an editor limited to one
--     programme or college can only change courses, topics, files and
--     questions there. Owners and "Everything" editors are not affected.
--
--  It runs as one transaction: if anything fails, nothing is changed.
--  Running it a second time is harmless.
-- ===========================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------------
-- kind:   mcq (multiple choice) | fill (typed answers) | case (scenario + parts)
-- blanks: fill only. One answer key per blank, e.g. ["voltage|p.d.", "=3"].
--         An inner list means "these blanks in any order".
-- parts:  case only. [{kind:"fill", q, blanks, why} | {kind:"mcq", q, opts, ans, why}]
-- Fill and case rows keep placeholder options so the old column rules still hold.
alter table public.questions add column if not exists kind text not null default 'mcq';
alter table public.questions add column if not exists blanks jsonb;
alter table public.questions add column if not exists parts jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'questions_kind_v5') then
    alter table public.questions add constraint questions_kind_v5 check (kind in ('mcq', 'fill', 'case'));
  end if;
end $$;

-- Per question in an attempt: typed answers, marks scored, marks available,
-- and which blanks or parts were right (for the results screen).
alter table public.attempts add column if not exists responses jsonb;
alter table public.attempts add column if not exists got int[];
alter table public.attempts add column if not exists out_of int[];
alter table public.attempts add column if not exists detail jsonb;
-- Optional test timer chosen by the student: when the attempt ends.
alter table public.attempts add column if not exists deadline timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Tolerant marking (same rules as js/core/marking.js)
-- ---------------------------------------------------------------------------
-- Lower case, no accents, punctuation and hyphens become spaces, apostrophes
-- vanish, decimal points inside numbers stay, a leading the/a/an is dropped.
create or replace function public.qr_norm(p text) returns text
language plpgsql immutable as $$
declare s text := coalesce(p, '');
begin
  s := normalize(s, NFKD);
  s := regexp_replace(s, '[̀-ͯ]', '', 'g');
  s := lower(s);
  s := regexp_replace(s, '([0-9])[.,]([0-9])', '\1' || chr(1) || '\2', 'g');
  s := regexp_replace(s, '[''’‘`]', '', 'g');
  s := regexp_replace(s, '[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e -¿‐-‧‰-⁞×÷]', ' ', 'g');
  s := replace(s, chr(1), '.');
  s := btrim(regexp_replace(s, '\s+', ' ', 'g'));
  return regexp_replace(s, '^(the|a|an) ', '');
end $$;

-- The number at the start of an answer: "3 A", "1,500", "3,5", "1/4", "1.5e-3", "1.5 x 10^-3".
create or replace function public.qr_num(p text) returns double precision
language plpgsql immutable as $$
declare t text := btrim(coalesce(p, '')); m text[]; v double precision;
begin
  t := translate(t, '−–', '--');
  t := regexp_replace(t, '([0-9]),([0-9]{3})(?![0-9])', '\1\2', 'g');
  t := regexp_replace(t, '([0-9]),([0-9]{1,2})(?![0-9])', '\1.\2', 'g');
  m := regexp_match(t, '^([-+]?[0-9]*\.?[0-9]+)\s*/\s*([-+]?[0-9]*\.?[0-9]+)');
  if m is not null and m[2]::double precision <> 0 then return m[1]::double precision / m[2]::double precision; end if;
  m := regexp_match(t, '^([-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?)(?:\s*[xX×*]\s*10\s*\^?\s*([-+]?[0-9]+))?');
  if m is null then return null; end if;
  v := m[1]::double precision;
  if m[2] is not null then v := v * power(10::double precision, m[2]::int); end if;
  return v;
exception when others then return null;
end $$;

-- Spelling distance (letters added, dropped, changed or swapped), capped.
create or replace function public.qr_typo(a text, b text, mx int) returns int
language plpgsql immutable as $$
declare la int := length(a); lb int := length(b); w int := length(b) + 1; d int[]; i int; j int; c int;
begin
  if abs(la - lb) > mx then return mx + 1; end if;
  d := array_fill(0, array[(la + 1) * (lb + 1)]);
  for i in 0..la loop d[i * w + 1] := i; end loop;
  for j in 0..lb loop d[j + 1] := j; end loop;
  for i in 1..la loop
    for j in 1..lb loop
      c := case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end;
      d[i * w + j + 1] := least(d[(i - 1) * w + j + 1] + 1, d[i * w + j] + 1, d[(i - 1) * w + j] + c);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then
        d[i * w + j + 1] := least(d[i * w + j + 1], d[(i - 2) * w + j - 1] + 1);
      end if;
    end loop;
  end loop;
  return d[la * w + lb + 1];
end $$;

-- Does a typed answer match one blank's key?  See js/core/marking.js for the key format.
create or replace function public.qr_match(p_spec text, p_given text) returns boolean
language plpgsql immutable as $$
declare
  spec text := btrim(coalesce(p_spec, ''));
  g text; alt text; w text; base text; tp text;
  got double precision; want double precision; tol double precision; t double precision;
  pos int; fuzzy boolean; letters int; mx int;
begin
  g := public.qr_norm(p_given);
  if g = '' then return false; end if;
  if left(spec, 1) = '=' then
    got := public.qr_num(p_given);
    if got is null then return false; end if;
    foreach alt in array string_to_array(substr(spec, 2), '|') loop
      pos := greatest(strpos(alt, '±'), strpos(alt, '~'));
      base := btrim(case when pos > 0 then left(alt, pos - 1) else alt end);
      want := public.qr_num(base);
      continue when want is null;
      if pos = 0 then
        tol := abs(want) * 0.01;
      else
        tp := btrim(substr(alt, pos + 1));
        t := public.qr_num(regexp_replace(tp, '[%\s]+$', ''));
        continue when t is null;
        tol := case when tp ~ '%\s*$' then abs(want) * t / 100 else abs(t) end;
      end if;
      if abs(got - want) <= tol + 1e-9 then return true; end if;
    end loop;
    return false;
  end if;
  foreach alt in array string_to_array(spec, '|') loop
    alt := btrim(alt);
    fuzzy := left(alt, 1) = '~';
    if fuzzy then alt := substr(alt, 2); end if;
    w := public.qr_norm(alt);
    continue when w = '';
    if g = w or replace(g, ' ', '') = replace(w, ' ', '') then return true; end if;
    if fuzzy then
      letters := length(replace(w, ' ', ''));
      mx := case when letters >= 12 then 2 when letters >= 5 then 1 else 0 end;
      if mx > 0 and public.qr_typo(replace(g, ' ', ''), replace(w, ' ', ''), mx) <= mx then return true; end if;
    end if;
  end loop;
  return false;
end $$;

-- Mark a blank list against typed answers. Returns [true/false per box].
create or replace function public.qr_mark_blanks(p_specs jsonb, p_given jsonb) returns jsonb
language plpgsql immutable as $$
declare v_out jsonb := '[]'; s jsonb; free jsonb; k int := 0; j int; t int; idx int; g text;
begin
  if p_specs is null or jsonb_typeof(p_specs) <> 'array' then return v_out; end if;
  for s in select e from jsonb_array_elements(p_specs) with ordinality x(e, n) order by n loop
    if jsonb_typeof(s) = 'array' then
      free := s;
      for j in 0..jsonb_array_length(s) - 1 loop
        g := case when jsonb_typeof(p_given) = 'array' then p_given->>(k + j) end;
        idx := null;
        for t in 0..jsonb_array_length(free) - 1 loop
          if public.qr_match(free->>t, g) then idx := t; exit; end if;
        end loop;
        v_out := v_out || to_jsonb(idx is not null);
        if idx is not null then free := free - idx; end if;
      end loop;
      k := k + jsonb_array_length(s);
    else
      g := case when jsonb_typeof(p_given) = 'array' then p_given->>k end;
      v_out := v_out || to_jsonb(public.qr_match(s #>> '{}', g));
      k := k + 1;
    end if;
  end loop;
  return v_out;
end $$;

-- Which answer boxes are numbers (the app shows a number keypad). Reveals no answers.
create or replace function public.qr_boxes(p_specs jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(left(btrim(v #>> '{}'), 1) = '=' order by n, m), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_specs) = 'array' then p_specs else '[]'::jsonb end) with ordinality x(e, n),
       jsonb_array_elements(case when jsonb_typeof(e) = 'array' then e else jsonb_build_array(e) end) with ordinality y(v, m)
$$;

-- Mark one question. p_ans: option picked (multiple choice). p_resp: typed answers
-- (fill: ["...", ...]; case: [per part: option number or ["...", ...]]).
-- Returns {got, out, detail}.
create or replace function public.qr_mark(q public.questions, p_ans int, p_resp jsonb) returns jsonb
language plpgsql stable as $$
declare v_got int := 0; v_out int := 0; d jsonb := '[]'; p jsonb; a jsonb; ok jsonb; i int; n int;
begin
  if q.id is null then return jsonb_build_object('got', 0, 'out', 1, 'detail', null); end if;
  if q.kind = 'fill' then
    ok := public.qr_mark_blanks(q.blanks, p_resp);
    select count(*) filter (where v = 'true'), count(*) into v_got, n from jsonb_array_elements_text(ok) v;
    return jsonb_build_object('got', v_got, 'out', greatest(n, 1), 'detail', ok);
  elsif q.kind = 'case' then
    for i in 0..coalesce(jsonb_array_length(q.parts), 0) - 1 loop
      p := q.parts->i;
      a := case when jsonb_typeof(p_resp) = 'array' then p_resp->i end;
      if p->>'kind' = 'fill' then
        ok := public.qr_mark_blanks(p->'blanks', a);
        v_got := v_got + coalesce((select count(*) from jsonb_array_elements_text(ok) v where v = 'true'), 0);
        v_out := v_out + greatest(jsonb_array_length(ok), 1);
      else
        ok := to_jsonb(coalesce(jsonb_typeof(a) = 'number' and (a #>> '{}')::numeric = (p->>'ans')::numeric, false));
        if ok = 'true'::jsonb then v_got := v_got + 1; end if;
        v_out := v_out + 1;
      end if;
      d := d || jsonb_build_array(ok);
    end loop;
    return jsonb_build_object('got', v_got, 'out', greatest(v_out, 1), 'detail', d);
  end if;
  return jsonb_build_object('got', case when p_ans = q.answer then 1 else 0 end, 'out', 1, 'detail', to_jsonb(coalesce(p_ans = q.answer, false)));
end $$;

-- What the browser may see of a question before the student finishes: no answers.
create or replace function public.qr_public(q public.questions, p_qid uuid, p_pos int) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', p_qid, 'topic', coalesce(p_pos - 1, 0)) || case
    when q.id is null then jsonb_build_object('kind', 'mcq', 'q', 'This question was removed. Pick any option to move on.', 'opts', '["A","B","C","D"]'::jsonb)
    when q.kind = 'fill' then jsonb_build_object('kind', 'fill', 'q', q.question, 'nums', public.qr_boxes(q.blanks))
    when q.kind = 'case' then jsonb_build_object('kind', 'case', 'q', q.question, 'parts', (
      select coalesce(jsonb_agg(case when p->>'kind' = 'fill'
          then jsonb_build_object('kind', 'fill', 'q', p->>'q', 'nums', public.qr_boxes(p->'blanks'))
          else jsonb_build_object('kind', 'mcq', 'q', p->>'q', 'opts', p->'opts') end order by n), '[]'::jsonb)
      from jsonb_array_elements(coalesce(q.parts, '[]'::jsonb)) with ordinality x(p, n)))
    else jsonb_build_object('kind', 'mcq', 'q', q.question, 'opts', to_jsonb(q.options))
  end
$$;

-- ---------------------------------------------------------------------------
-- 3. Quiz functions (replaced; same names and inputs as before)
-- ---------------------------------------------------------------------------
create or replace function public.attempt_payload(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode, 'set', a.set_no,
    'answers', to_jsonb(a.answers), 'responses', coalesce(a.responses, '[]'::jsonb), 'q', a.current, 'deadline', a.deadline,
    'questions', (
      select coalesce(jsonb_agg(public.qr_public(q, u.qid, tp.position) order by u.o), '[]'::jsonb)
      from unnest(a.question_ids) with ordinality as u(qid, o)
      left join public.questions q on q.id = u.qid
      left join public.topics tp on tp.id = q.topic_id))
  from public.attempts a where a.id = p_id and a.user_id = auth.uid()
$$;

-- Start the student's timer for a fresh attempt (at most 4 hours). Returns the end time.
create or replace function public.set_attempt_deadline(p_id uuid, p_seconds int) returns timestamptz
language sql security definer set search_path = public as $$
  update public.attempts set deadline = now() + make_interval(secs => greatest(30, least(p_seconds, 14400)))
  where id = p_id and user_id = auth.uid() and status = 'in_progress' and deadline is null
  returning deadline
$$;

-- Save answers and position. p_responses: typed answers, one entry per question (null for multiple choice).
create or replace function public.save_progress_v5(p_id uuid, p_answers int[], p_responses jsonb, p_current int) returns void
language sql security definer set search_path = public as $$
  update public.attempts set answers = p_answers,
    responses = case when p_responses is null or pg_column_size(p_responses) < 200000 then p_responses else responses end,
    current = greatest(0, least(p_current, cardinality(question_ids) - 1))
  where id = p_id and user_id = auth.uid() and status = 'in_progress' and cardinality(p_answers) = cardinality(question_ids)
$$;

-- Scored review of a finished attempt. Questions removed or deleted after the
-- attempt are dropped. A multiple-choice question whose answer was corrected is
-- dropped; a typed-answer question that was edited is re-marked instead.
create or replace function public.attempt_review(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with a as (select * from public.attempts where id = p_id and user_id = auth.uid() and status = 'finished'),
  items as (
    select u.o, u.qid, coalesce(q.kind, 'mcq') as kind, q.question, q.options, q.answer, q.explanation, q.blanks, q.parts,
      a.answers[u.o] as yours_i, a.responses->(u.o::int - 1) as yours_r,
      coalesce(a.got[u.o], case when coalesce(a.correct[u.o], false) then 1 else 0 end) as got,
      coalesce(a.out_of[u.o], 1) as outn,
      a.detail->(u.o::int - 1) as detail,
      (q.id is null or q.state = 'removed' or (coalesce(q.kind, 'mcq') = 'mcq' and q.corrected_at is not null and q.corrected_at > a.finished_at)) as dropped
    from a, unnest(a.question_ids) with ordinality as u(qid, o) left join public.questions q on q.id = u.qid)
  select jsonb_build_object(
    'id', a.id, 'courseId', a.course_id, 'topic', a.topic_no, 'mode', a.mode, 'set', a.set_no, 'finishedAt', a.finished_at,
    'right', (select coalesce(sum(got), 0) from items where not dropped),
    'total', (select coalesce(sum(outn), 0) from items where not dropped),
    'questions', (select count(*) from items where not dropped),
    'dropped', (select count(*) from items where dropped),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', qid, 'kind', kind, 'q', coalesce(question, 'Question deleted'), 'opts', coalesce(to_jsonb(options), '[]'::jsonb),
        'ans', answer, 'why', explanation, 'blanks', blanks, 'parts', parts,
        'yours', case when kind = 'mcq' then to_jsonb(yours_i) else yours_r end,
        'correct', got >= outn, 'got', got, 'out', outn, 'detail', detail, 'dropped', dropped) order by o), '[]'::jsonb) from items))
  from a
$$;

create or replace function public.finish_attempt_v5(p_id uuid, p_answers int[], p_responses jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.attempts; q public.questions; r jsonb; i int;
  v_got int[] := '{}'; v_out int[] := '{}'; v_detail jsonb := '[]';
begin
  select * into a from public.attempts where id = p_id and user_id = auth.uid() and status = 'in_progress' for update;
  if not found or cardinality(p_answers) is distinct from cardinality(a.question_ids) then
    raise exception 'This attempt is already finished or was restarted.';
  end if;
  for i in 1..cardinality(a.question_ids) loop
    select * into q from public.questions where id = a.question_ids[i];
    r := public.qr_mark(q, p_answers[i], case when jsonb_typeof(p_responses) = 'array' then p_responses->(i - 1) end);
    v_got := v_got || (r->>'got')::int;
    v_out := v_out || (r->>'out')::int;
    v_detail := v_detail || jsonb_build_array(r->'detail');
  end loop;
  update public.attempts set answers = p_answers, responses = p_responses, got = v_got, out_of = v_out, detail = v_detail,
    correct = (select array_agg(g >= o order by k) from unnest(v_got, v_out) with ordinality x(g, o, k)),
    status = 'finished', finished_at = now()
  where id = p_id;
  return public.attempt_review(p_id);
end $$;

-- The old finish (used by phones still running the previous app version) now marks the same way.
create or replace function public.finish_attempt(p_id uuid, p_answers int[]) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return public.finish_attempt_v5(p_id, p_answers, (select responses from public.attempts where id = p_id and user_id = auth.uid()));
end $$;

-- Percentage score of one finished attempt, after drops (null if nothing counts).
create or replace function public.attempt_pct(a public.attempts) returns int
language sql stable security definer set search_path = public as $$
  select case when coalesce(sum(outn) filter (where not d), 0) = 0 then null
    else round(100.0 * sum(got) filter (where not d) / sum(outn) filter (where not d))::int end
  from (
    select (q.id is null or q.state = 'removed' or (coalesce(q.kind, 'mcq') = 'mcq' and q.corrected_at is not null and q.corrected_at > a.finished_at)) as d,
           coalesce(a.got[u.o], case when coalesce(a.correct[u.o], false) then 1 else 0 end) as got,
           coalesce(a.out_of[u.o], 1) as outn
    from unnest(a.question_ids) with ordinality as u(qid, o) left join public.questions q on q.id = u.qid) x
$$;

-- Re-mark every finished attempt that used this question (after its answers were edited).
create or replace function public.qr_remark(p_qid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare a public.attempts; q public.questions; r jsonb; i int; n int := 0;
begin
  select * into q from public.questions where id = p_qid;
  if not found then return 0; end if;
  for a in select * from public.attempts where question_ids @> array[p_qid] and status = 'finished' and got is not null for update loop
    for i in 1..cardinality(a.question_ids) loop
      if a.question_ids[i] = p_qid then
        r := public.qr_mark(q, a.answers[i], a.responses->(i - 1));
        a.got[i] := (r->>'got')::int;
        a.out_of[i] := (r->>'out')::int;
        a.correct[i] := a.got[i] >= a.out_of[i];
        a.detail := jsonb_set(coalesce(a.detail, '[]'::jsonb), array[(i - 1)::text], coalesce(r->'detail', 'null'::jsonb), true);
      end if;
    end loop;
    update public.attempts set got = a.got, out_of = a.out_of, correct = a.correct, detail = a.detail where id = a.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Who can manage what ("Can manage" in Admins & roles)
--    Everything | a college's name | a programme's name
-- ---------------------------------------------------------------------------
create or replace function public.scope_covers(p_programme uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins a
    left join public.programmes p on p.id = p_programme
    left join public.colleges c on c.id = p.college_id
    where a.user_id = auth.uid()
      and (a.role = 'owner' or a.scope = 'Everything' or a.scope = p.name or a.scope = c.name))
$$;
create or replace function public.is_editor_all() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and (role = 'owner' or (role = 'editor' and scope = 'Everything')))
$$;
create or replace function public.can_edit_programme(p_programme uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_editor() and public.scope_covers(p_programme)
$$;
create or replace function public.can_edit_course(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_editor() and public.scope_covers((select programme_id from public.courses where id = p_course))
$$;
create or replace function public.can_review_course(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and public.scope_covers((select programme_id from public.courses where id = p_course))
$$;
-- Storage paths are <course_id>/<material_id>/<file name>.
create or replace function public.can_edit_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.can_edit_course(split_part(p_name, '/', 1)::uuid);
exception when others then return false;
end $$;

drop policy if exists "editors write colleges" on public.colleges;
create policy "editors write colleges" on public.colleges for all to authenticated using (public.is_editor_all()) with check (public.is_editor_all());
drop policy if exists "editors write programmes" on public.programmes;
create policy "editors write programmes" on public.programmes for all to authenticated using (public.is_editor_all()) with check (public.is_editor_all());
drop policy if exists "programme editors update their programme" on public.programmes;
create policy "programme editors update their programme" on public.programmes for update to authenticated
  using (public.can_edit_programme(id)) with check (public.can_edit_programme(id));

drop policy if exists "editors write courses" on public.courses;
create policy "editors write courses" on public.courses for all to authenticated
  using (public.can_edit_programme(programme_id)) with check (public.can_edit_programme(programme_id));
drop policy if exists "editors write topics" on public.topics;
create policy "editors write topics" on public.topics for all to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists "editors write materials" on public.materials;
create policy "editors write materials" on public.materials for all to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists "editors write material topics" on public.material_topics;
create policy "editors write material topics" on public.material_topics for all to authenticated
  using (exists (select 1 from public.materials m where m.id = material_id and public.can_edit_course(m.course_id)))
  with check (exists (select 1 from public.materials m where m.id = material_id and public.can_edit_course(m.course_id)));
drop policy if exists "editors write material text" on public.material_chunks;
create policy "editors write material text" on public.material_chunks for all to authenticated
  using (exists (select 1 from public.materials m where m.id = material_id and public.can_edit_course(m.course_id)))
  with check (exists (select 1 from public.materials m where m.id = material_id and public.can_edit_course(m.course_id)));
drop policy if exists "editors write questions" on public.questions;
create policy "editors write questions" on public.questions for all to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists "editors write timetables" on public.timetables;
create policy "editors write timetables" on public.timetables for all to authenticated
  using (public.can_edit_programme(programme_id)) with check (public.can_edit_programme(programme_id));
drop policy if exists "editors write events" on public.events;
create policy "editors write events" on public.events for all to authenticated using (public.is_editor_all()) with check (public.is_editor_all());
drop policy if exists "editors write announcements" on public.announcements;
create policy "editors write announcements" on public.announcements for all to authenticated using (public.is_editor_all()) with check (public.is_editor_all());
drop policy if exists "editors change settings" on public.settings;
create policy "editors change settings" on public.settings for update to authenticated using (public.is_editor_all()) with check (public.is_editor_all());

drop policy if exists "editors upload files" on storage.objects;
create policy "editors upload files" on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and public.can_edit_path(name));
drop policy if exists "editors update files" on storage.objects;
create policy "editors update files" on storage.objects for update to authenticated
  using (bucket_id = 'materials' and public.can_edit_path(name));
drop policy if exists "editors delete files" on storage.objects;
create policy "editors delete files" on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and public.can_edit_path(name));

create or replace function public.save_courses(p_programme uuid, p_year int, p_courses jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c jsonb; keep uuid[] := '{}'; v_id uuid;
begin
  if not public.can_edit_programme(p_programme) then raise exception 'You can only change courses in the programmes you manage' using errcode = '42501'; end if;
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

create or replace function public.save_topics(p_course uuid, p_topics jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t jsonb; i int := 0; keep uuid[] := '{}'; v_id uuid;
begin
  if not public.can_edit_course(p_course) then raise exception 'You can only change topics in the programmes you manage' using errcode = '42501'; end if;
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
-- 5. Review queue (replaced): scoped, and typed answers are re-marked on edit
--   save for fill:  p_edits = {q, blanks, why}
--   save for case:  p_edits = {q, parts}
--   save for mcq:   p_edits = {q, opts, ans, why}   (as before)
-- ---------------------------------------------------------------------------
create or replace function public.review_question(p_id uuid, p_action text, p_edits jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.questions; v_recalc boolean := false; v_served boolean; v_n int := 0;
begin
  if not public.is_admin() then raise exception 'Only admins can review questions' using errcode = '42501'; end if;
  select * into q from public.questions where id = p_id for update;
  if not found then return jsonb_build_object('recalculated', false); end if;
  if not public.can_review_course(q.course_id) then raise exception 'You can only review questions in the programmes you manage' using errcode = '42501'; end if;
  v_served := q.state in ('approved', 'live');
  if p_action = 'approve' then
    update public.questions set state = 'approved', report_open = false, open_reports = 0 where id = p_id;
  elsif p_action = 'keep' then
    update public.questions set state = 'approved', is_live = false, report_open = false, open_reports = 0 where id = p_id;
  elsif p_action = 'save' and q.kind in ('fill', 'case') then
    if q.kind = 'fill' and jsonb_typeof(p_edits->'blanks') is distinct from 'array' then raise exception 'Give an answer for every blank'; end if;
    if q.kind = 'case' and jsonb_typeof(p_edits->'parts') is distinct from 'array' then raise exception 'A case study needs its parts'; end if;
    update public.questions set state = 'approved', is_live = false, report_open = false, open_reports = 0,
      question = coalesce(nullif(p_edits->>'q', ''), question),
      blanks = case when q.kind = 'fill' then p_edits->'blanks' else blanks end,
      parts = case when q.kind = 'case' then p_edits->'parts' else parts end,
      explanation = coalesce(p_edits->>'why', explanation)
    where id = p_id;
    if v_served then v_n := public.qr_remark(p_id); v_recalc := v_n > 0; end if;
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
  return jsonb_build_object('recalculated', v_recalc, 'remarked', v_n);
end $$;

create or replace function public.approve_all_pending() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Only admins can review questions' using errcode = '42501'; end if;
  update public.questions set state = 'approved' where state = 'pending' and not report_open and public.can_review_course(course_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- Typed answers students gave that were marked wrong, most common first, so an
-- admin can accept a correct one in a click.  [{part, box, text, n}]
create or replace function public.typed_answers(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_kind text;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select kind into v_kind from public.questions where id = p_id;
  return (with x as (
      select a.responses->(u.o::int - 1) as r, a.detail->(u.o::int - 1) as d
      from public.attempts a, unnest(a.question_ids) with ordinality as u(qid, o)
      where a.question_ids @> array[p_id] and a.status = 'finished' and u.qid = p_id),
    boxes as (
      select null::int as part, b.k::int - 1 as box, b.v as txt, (x.d->>(b.k::int - 1)) = 'true' as ok
      from x, jsonb_array_elements_text(case when v_kind = 'fill' and jsonb_typeof(x.r) = 'array' then x.r else '[]'::jsonb end) with ordinality b(v, k)
      union all
      select p.k::int - 1, b.k::int - 1, b.v, (x.d->(p.k::int - 1)->>(b.k::int - 1)) = 'true'
      from x, jsonb_array_elements(case when v_kind = 'case' and jsonb_typeof(x.r) = 'array' then x.r else '[]'::jsonb end) with ordinality p(v, k),
           jsonb_array_elements_text(case when jsonb_typeof(p.v) = 'array' then p.v else '[]'::jsonb end) with ordinality b(v, k)),
    g as (
      select part, box, min(btrim(txt)) as txt, count(*) as n from boxes
      where not coalesce(ok, false) and public.qr_norm(txt) <> ''
      group by part, box, public.qr_norm(txt) order by n desc, txt limit 40)
    select coalesce(jsonb_agg(jsonb_build_object('part', part, 'box', box, 'text', txt, 'n', n)), '[]'::jsonb) from g);
end $$;

-- What the signed-in admin may manage ("Everything", a college or a programme).
create or replace function public.my_admin_scope() returns text
language sql stable security definer set search_path = public as $$
  select case when role = 'owner' then 'Everything' else scope end from public.admins where user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- 6. Permissions
-- ---------------------------------------------------------------------------
revoke execute on function public.attempt_payload(uuid) from public, anon, authenticated;
revoke execute on function public.attempt_review(uuid) from public, anon, authenticated;
revoke execute on function public.attempt_pct(public.attempts) from public, anon, authenticated;
revoke execute on function public.qr_remark(uuid) from public, anon, authenticated;
revoke execute on function public.qr_mark(public.questions, int, jsonb) from public, anon, authenticated;
revoke execute on function public.qr_public(public.questions, uuid, int) from public, anon, authenticated;
revoke execute on function public.save_progress_v5(uuid, int[], jsonb, int) from public, anon;
revoke execute on function public.finish_attempt_v5(uuid, int[], jsonb) from public, anon;
revoke execute on function public.typed_answers(uuid) from public, anon;
revoke execute on function public.my_admin_scope() from public, anon;
revoke execute on function public.set_attempt_deadline(uuid, int) from public, anon;
grant execute on function
  public.save_progress_v5(uuid, int[], jsonb, int), public.finish_attempt_v5(uuid, int[], jsonb),
  public.typed_answers(uuid), public.my_admin_scope(), public.set_attempt_deadline(uuid, int),
  public.scope_covers(uuid), public.is_editor_all(), public.can_edit_programme(uuid), public.can_edit_course(uuid),
  public.can_review_course(uuid), public.can_edit_path(text),
  public.qr_norm(text), public.qr_num(text), public.qr_typo(text, text, int), public.qr_match(text, text),
  public.qr_mark_blanks(jsonb, jsonb), public.qr_boxes(jsonb)
to authenticated;

commit;

-- Quick check after running (optional): this should return true.
--   select public.qr_match('voltage|p.d.', '  P.D. ') and public.qr_match('=0.25±0.01', '1/4');
