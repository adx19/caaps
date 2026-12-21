-- A full-paper mock's Part II question is made of items as sub-parts (a), (b), ... like ICAI's papers.
-- question_no and label are null for answer writing practice, where each item stands alone.
alter table public.mock_ditems add column question_no smallint, add column label text check (label ~ '^\([a-h]\)$');
alter table public.attempt_ditems add column question_no smallint, add column label text;

create or replace function public.start_attempt(p_mock uuid, p_minutes int default 54, p_full boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_mock public.mocks;
  v_minutes int := case when p_full then 180 else p_minutes end;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if v_minutes not in (54, 180) then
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
  if p_full and not exists (select 1 from public.mock_ditems where mock_id = p_mock) then
    raise exception 'this mock has no Part II';
  end if;

  insert into public.attempts (user_id, mode, mock_id, paper, deadline_at, max_score, part2)
  select v_user, 'mock', p_mock, v_mock.paper, now() + make_interval(mins => v_minutes), sum(q.marks), p_full
  from public.mock_items mi join public.questions q on q.id = mi.question_id
  where mi.mock_id = p_mock
  returning id into v_id;

  insert into public.attempt_items (attempt_id, position, question_id)
  select v_id, mi.position, mi.question_id from public.mock_items mi where mi.mock_id = p_mock;
  if p_full then
    insert into public.attempt_ditems (attempt_id, position, dquestion_id, question_no, label)
    select v_id, md.position, md.dquestion_id, md.question_no, md.label
    from public.mock_ditems md where md.mock_id = p_mock;
  end if;

  return v_id;
end;
$$;
