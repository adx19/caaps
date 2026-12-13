-- Reports, the hide rule and the review after submit (plan block 5).

-- Settings the owner changes with SQL, e.g.
--   update private.settings set value = '2' where key = 'hide_threshold';
create table private.settings (
  key text primary key,
  value jsonb not null
);
alter table private.settings enable row level security;
revoke all on private.settings from public, anon, authenticated;
insert into private.settings (key, value) values ('hide_threshold', '1');

-- A question is hidden from new attempts once its reports reach the threshold, until a reviewer
-- approves it (approval means it was checked) or retires it (retired questions give full marks).
create function private.is_hidden(p_question uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select q.status = 'unreviewed'
    and (select count(*) from public.question_reports r where r.question_id = q.id)
      >= coalesce((select (value #>> '{}')::int from private.settings where key = 'hide_threshold'), 1)
  from public.questions q
  where q.id = p_question;
$$;
revoke all on function private.is_hidden(uuid) from public, anon;
-- Views check function rights as the caller, so paused_mocks needs this; it only answers yes or no.
grant execute on function private.is_hidden(uuid) to authenticated;

-- Named mocks holding a hidden question: random mock skips them and new attempts are refused.
create view public.paused_mocks with (security_invoker = false) as
  select distinct mi.mock_id
  from public.mock_items mi
  join public.mocks m on m.id = mi.mock_id and m.status = 'live'
  where private.is_hidden(mi.question_id);
revoke all on public.paused_mocks from public, anon, authenticated;
grant select on public.paused_mocks to authenticated;

-- Keys and explanations, only for the student's own submitted attempts.
create view public.student_review with (security_invoker = false) as
  select ai.attempt_id, ai.position, q.correct_index, q.explanation
  from public.attempt_items ai
  join public.attempts a on a.id = ai.attempt_id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.submitted_at is not null;
revoke all on public.student_review from public, anon, authenticated;
grant select on public.student_review to authenticated;

-- Reports come only through report_question, which checks the student saw the question.
drop policy "report once" on public.question_reports;

create function public.report_question(
  p_attempt uuid, p_position int, p_reason text, p_note text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.attempts;
  v_question uuid;
  v_rows int;
begin
  select * into v_attempt from public.attempts where id = p_attempt and user_id = (select auth.uid());
  if not found then
    raise exception 'attempt not found';
  end if;
  if v_attempt.submitted_at is null then
    raise exception 'attempt is not submitted';
  end if;
  select question_id into v_question from public.attempt_items
  where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;

  insert into public.question_reports (question_id, user_id, reason, note)
  values (v_question, (select auth.uid()), p_reason, nullif(btrim(p_note), ''))
  on conflict (question_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;
revoke all on function public.report_question(uuid, int, text, text) from public, anon;
grant execute on function public.report_question(uuid, int, text, text) to authenticated;

-- start_attempt: as before, but a paused mock cannot be started (an open attempt still resumes).
create or replace function public.start_attempt(p_mock uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_mock public.mocks;
  v_minutes int;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;

  select * into v_mock from public.mocks where id = p_mock and status = 'live';
  if not found then
    raise exception 'mock not found';
  end if;

  select id into v_id from public.attempts
  where user_id = v_user and mock_id = p_mock and submitted_at is null and deadline_at > now()
  order by started_at desc limit 1;
  if found then
    return v_id;
  end if;

  if exists (select 1 from public.paused_mocks where mock_id = p_mock) then
    raise exception 'mock is paused';
  end if;

  select coalesce((spec ->> 'minutes')::int, 54) into v_minutes
  from public.blueprints where id = v_mock.blueprint_id;

  insert into public.attempts (user_id, mode, mock_id, paper, deadline_at, max_score)
  select v_user, 'mock', p_mock, v_mock.paper, now() + make_interval(mins => v_minutes), sum(q.marks)
  from public.mock_items mi join public.questions q on q.id = mi.question_id
  where mi.mock_id = p_mock
  returning id into v_id;

  insert into public.attempt_items (attempt_id, position, question_id)
  select v_id, mi.position, mi.question_id from public.mock_items mi where mi.mock_id = p_mock;

  return v_id;
end;
$$;
