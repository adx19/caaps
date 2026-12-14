-- Practice mode: 10, 25 or 50 questions drawn from a paper's live questions, whole cases kept
-- together. Each key and explanation is revealed only after that question's answer is saved.
-- Practice is never submitted or scored, so it stays out of the CAAPS score, Your ledger and
-- topic accuracy (those read submitted mock attempts only).

create function public.start_practice(p_paper text, p_count int) returns uuid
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
  ) then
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

-- Saves the first answer to one practice question and returns its key and explanation.
-- Answering again changes nothing and returns the saved answer with the key.
create function public.answer_practice(p_attempt uuid, p_position int, p_chosen int)
returns table (chosen smallint, correct_index smallint, explanation text)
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
  select ai.chosen, q.correct_index, q.explanation
  from public.attempt_items ai join public.questions q on q.id = ai.question_id
  where ai.attempt_id = p_attempt and ai.position = p_position and ai.chosen is not null;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
end;
$$;
revoke all on function public.start_practice(text, int), public.answer_practice(uuid, int, int)
  from public, anon;
grant execute on function public.start_practice(text, int), public.answer_practice(uuid, int, int)
  to authenticated;

-- Keys and explanations of the student's own answered practice questions (for a reload).
create view public.practice_review with (security_invoker = false) as
  select ai.attempt_id, ai.position, ai.chosen, q.correct_index, q.explanation
  from public.attempt_items ai
  join public.attempts a on a.id = ai.attempt_id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.mode = 'practice' and ai.chosen is not null;
revoke all on public.practice_review from public, anon, authenticated;
grant select on public.practice_review to authenticated;

-- Mock functions refuse practice attempts: submitting one would open every key in student_review.
create or replace function public.save_answer(p_attempt uuid, p_position int, p_chosen int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.attempts;
begin
  select * into v_attempt from public.attempts where id = p_attempt and user_id = (select auth.uid());
  if not found then
    raise exception 'attempt not found';
  end if;
  if v_attempt.mode <> 'mock' then
    raise exception 'not a mock';
  end if;
  if v_attempt.submitted_at is not null or v_attempt.deadline_at <= now() then
    raise exception 'attempt is closed';
  end if;

  update public.attempt_items set chosen = p_chosen, answered_at = now()
  where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
end;
$$;

create or replace function public.submit_attempt(p_attempt uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.attempts;
begin
  select * into v_attempt from public.attempts
  where id = p_attempt and user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'attempt not found';
  end if;
  if v_attempt.mode <> 'mock' then
    raise exception 'not a mock';
  end if;
  if v_attempt.submitted_at is not null then
    return v_attempt.score;
  end if;
  return private.finalize_attempt(
    p_attempt, case when v_attempt.deadline_at <= now() then 'deadline' else 'user' end
  );
end;
$$;

-- Reports: a mock question after submit, a practice question once answered.
create or replace function public.report_question(
  p_attempt uuid, p_position int, p_reason text, p_note text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.attempts;
  v_item public.attempt_items;
  v_rows int;
begin
  select * into v_attempt from public.attempts where id = p_attempt and user_id = (select auth.uid());
  if not found then
    raise exception 'attempt not found';
  end if;
  if v_attempt.mode = 'mock' and v_attempt.submitted_at is null then
    raise exception 'attempt is not submitted';
  end if;
  select * into v_item from public.attempt_items
  where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
  if v_attempt.mode = 'practice' and v_item.chosen is null then
    raise exception 'answer the question first';
  end if;

  insert into public.question_reports (question_id, user_id, reason, note)
  values (v_item.question_id, (select auth.uid()), p_reason, nullif(btrim(p_note), ''))
  on conflict (question_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;
