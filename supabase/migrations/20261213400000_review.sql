-- Owner review of reported questions (`pnpm reports`, `pnpm review`). Both run with the secret key only.

-- One row per unreviewed question with reports: its reasons, notes and the named mocks it pauses.
create function public.open_reports()
returns table (local_id text, paper text, reports int, reasons text[], notes text[], paused_mocks text[])
language sql stable security definer set search_path = ''
as $$
  select q.local_id, q.paper, count(*)::int,
    array_agg(r.reason order by r.created_at, r.id),
    coalesce(array_agg(r.note order by r.created_at, r.id) filter (where r.note is not null), array[]::text[]),
    case when private.is_hidden(q.id) then coalesce(
      (select array_agg(m.title order by m.number) from public.mock_items mi
       join public.mocks m on m.id = mi.mock_id and m.status = 'live' where mi.question_id = q.id),
      array[]::text[]) else array[]::text[] end
  from public.question_reports r
  join public.questions q on q.id = r.question_id
  where q.status = 'unreviewed'
  group by q.id
  order by count(*) desc, q.local_id;
$$;
revoke all on function public.open_reports() from public, anon, authenticated;
grant execute on function public.open_reports() to service_role;

-- Approve (checked and fine: unhidden, kept) or retire (full marks for everyone: past submitted attempts
-- are re-scored). Either clears the hide rule. Returns how many submitted attempts were re-scored.
create function public.review_question(p_local_id text, p_status text) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_question public.questions;
  v_attempt uuid;
  v_count int := 0;
begin
  if p_status not in ('approved', 'retired') then
    raise exception 'status must be approved or retired';
  end if;
  select * into v_question from public.questions where local_id = p_local_id for update;
  if not found then
    raise exception 'no such question';
  end if;
  if v_question.status = 'retired' then
    raise exception 'question is retired';
  end if;

  update public.questions set status = p_status where id = v_question.id;
  if p_status = 'retired' then
    for v_attempt in
      select distinct a.id from public.attempts a
      join public.attempt_items ai on ai.attempt_id = a.id
      where ai.question_id = v_question.id and a.submitted_at is not null
    loop
      perform private.score_attempt(v_attempt);
      v_count := v_count + 1;
    end loop;
  end if;
  return v_count;
end;
$$;
revoke all on function public.review_question(text, text) from public, anon, authenticated;
grant execute on function public.review_question(text, text) to service_role;

-- The secret key can read paused_mocks too (the view checks is_hidden rights as the caller).
grant execute on function private.is_hidden(uuid) to service_role;
