-- v2: the student picks 54 minutes (exam pace) or 180 minutes (relaxed) per mock (same CAAPS score);
-- the working of a calculation question (gen_meta.calc) is shown with its key; practice can draw case
-- scenarios only.

-- start_attempt with a timer choice. An open attempt resumes with the minutes it started with.
drop function public.start_attempt(uuid);
create function public.start_attempt(p_mock uuid, p_minutes int default 54) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_mock public.mocks;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_minutes not in (54, 180) then
    raise exception 'minutes must be 54 or 180';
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

  insert into public.attempts (user_id, mode, mock_id, paper, deadline_at, max_score)
  select v_user, 'mock', p_mock, v_mock.paper, now() + make_interval(mins => p_minutes), sum(q.marks)
  from public.mock_items mi join public.questions q on q.id = mi.question_id
  where mi.mock_id = p_mock
  returning id into v_id;

  insert into public.attempt_items (attempt_id, position, question_id)
  select v_id, mi.position, mi.question_id from public.mock_items mi where mi.mock_id = p_mock;

  return v_id;
end;
$$;
revoke all on function public.start_attempt(uuid, int) from public, anon;
grant execute on function public.start_attempt(uuid, int) to authenticated;

-- Workings with the key: the calc steps of a calculation question (null for a concept question).
create or replace view public.student_review with (security_invoker = false) as
  select ai.attempt_id, ai.position, q.correct_index, q.explanation, q.gen_meta -> 'calc' as calc
  from public.attempt_items ai
  join public.attempts a on a.id = ai.attempt_id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.submitted_at is not null;

create or replace view public.practice_review with (security_invoker = false) as
  select ai.attempt_id, ai.position, ai.chosen, q.correct_index, q.explanation, q.gen_meta -> 'calc' as calc
  from public.attempt_items ai
  join public.attempts a on a.id = ai.attempt_id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.mode = 'practice' and ai.chosen is not null;

drop function public.answer_practice(uuid, int, int);
create function public.answer_practice(p_attempt uuid, p_position int, p_chosen int)
returns table (chosen smallint, correct_index smallint, explanation text, calc jsonb)
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.attempts
    where id = p_attempt and user_id = (select auth.uid()) and mode = 'practice'
  ) then
    raise exception 'attempt not found';
  end if;

  update public.attempt_items ai
  set chosen = p_chosen, answered_at = now(),
      correct = (p_chosen = q.correct_index),
      marks = case when p_chosen = q.correct_index then q.marks else 0 end
  from public.questions q
  where q.id = ai.question_id and ai.attempt_id = p_attempt and ai.position = p_position
    and ai.chosen is null;

  return query
  select ai.chosen, q.correct_index, q.explanation, q.gen_meta -> 'calc'
  from public.attempt_items ai join public.questions q on q.id = ai.question_id
  where ai.attempt_id = p_attempt and ai.position = p_position and ai.chosen is not null;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
end;
$$;
revoke all on function public.answer_practice(uuid, int, int) from public, anon;
grant execute on function public.answer_practice(uuid, int, int) to authenticated;

-- Practice with an option to draw case scenarios only (whole cases, as before).
drop function public.start_practice(text, int);
create function public.start_practice(p_paper text, p_count int, p_cases_only boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
  v_left int := p_count;
  v_pos int := 0;
  v_unit record;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_count not in (10, 25, 50) then
    raise exception 'count must be 10, 25 or 50';
  end if;
  if not exists (
    select 1 from public.questions q
    where q.paper = p_paper and q.status <> 'retired' and not private.is_hidden(q.id)
      and (not p_cases_only or q.case_id is not null)
  ) then
    if p_cases_only then
      raise exception 'no case scenarios to practise';
    end if;
    raise exception 'no questions to practise';
  end if;

  insert into public.attempts (user_id, mode, paper, max_score)
  values (v_user, 'practice', p_paper, 0)
  returning id into v_id;

  -- A case and each standalone question is one unit; units come in random order and a unit
  -- goes in whole only if it still fits.
  for v_unit in
    select array_agg(q.id order by q.local_id) as ids, count(*)::int as n
    from public.questions q
    where q.paper = p_paper and q.status <> 'retired' and not private.is_hidden(q.id)
      and (not p_cases_only or q.case_id is not null)
    group by coalesce(q.case_id, q.id)
    order by random()
  loop
    exit when v_left = 0;
    continue when v_unit.n > v_left;
    insert into public.attempt_items (attempt_id, position, question_id)
    select v_id, v_pos + o, u.id from unnest(v_unit.ids) with ordinality as u (id, o);
    v_pos := v_pos + v_unit.n;
    v_left := v_left - v_unit.n;
  end loop;

  update public.attempts set max_score = (
    select coalesce(sum(q.marks), 0) from public.attempt_items ai
    join public.questions q on q.id = ai.question_id where ai.attempt_id = v_id
  ) where id = v_id;
  return v_id;
end;
$$;
revoke all on function public.start_practice(text, int, boolean) from public, anon;
grant execute on function public.start_practice(text, int, boolean) to authenticated;
