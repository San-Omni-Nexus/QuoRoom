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
