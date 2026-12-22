-- "Take mock": one button per paper. It resumes an open mock attempt, else serves the student's next untaken named
-- mock in order (the same for everyone), else the app builds a fresh mock from the pool on the server (no AI) and
-- start_own_mock checks it and saves it as the student's own mock, numbered after the named ones ("Mock 4", ...).

-- Own mocks belong to one student; named mocks have no owner. Named mock numbers stay unique per paper, own mock
-- numbers per student. What a student sees is my_mock_labels: their mocks numbered in the order they took them.
alter table public.mocks add column owner uuid references auth.users (id) on delete cascade;
alter table public.mocks drop constraint mocks_paper_number_key;
create unique index mocks_named_number on public.mocks (paper, number) where owner is null;
create unique index mocks_own_number on public.mocks (owner, paper, number) where owner is not null;

drop policy "live mocks for signed-in users" on public.mocks;
create policy "live named and own mocks" on public.mocks for select to authenticated
  using (status = 'live' and (owner is null or owner = (select auth.uid())));

create or replace view public.paper_mock_counts with (security_invoker = false) as
  select p.code as paper, count(m.id)::int as ready
  from public.papers p
  left join public.mocks m on m.paper = p.code and m.status = 'live' and m.owner is null
  group by p.code;

-- What the app may build a mock from: live questions without stems or keys, and whether this student has seen them.
create view public.mock_pool with (security_invoker = false) as
  select q.id, q.paper, q.case_id, q.topic_code, q.marks, q.difficulty, q.section,
    exists (
      select 1 from public.attempt_items ai join public.attempts a on a.id = ai.attempt_id
      where ai.question_id = q.id and a.user_id = (select auth.uid())
    ) as seen
  from public.questions q
  where q.status <> 'retired' and not private.is_hidden(q.id) and (select auth.uid()) is not null;
revoke all on public.mock_pool from public, anon, authenticated;
grant select on public.mock_pool to authenticated;

create view public.dmock_pool with (security_invoker = false) as
  select d.id, d.paper, d.topic_code, d.marks, d.section,
    exists (
      select 1 from public.attempt_ditems ad join public.attempts a on a.id = ad.attempt_id
      where ad.dquestion_id = d.id and a.user_id = (select auth.uid())
    ) as seen
  from public.dquestions d
  where d.status <> 'retired' and (select auth.uid()) is not null;
revoke all on public.dmock_pool from public, anon, authenticated;
grant select on public.dmock_pool to authenticated;

-- An open mock attempt of the paper, else the next untaken, unpaused named mock (with Part II for a full paper),
-- started; null when every named mock is taken and the app has to build one.
create function public.take_mock(p_paper text, p_minutes int default 23, p_full boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
  v_mock uuid;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select id into v_id from public.attempts
  where user_id = v_user and paper = p_paper and mode = 'mock' and submitted_at is null and deadline_at > now()
  order by started_at desc limit 1;
  if found then
    return v_id;
  end if;

  select m.id into v_mock from public.mocks m
  where m.paper = p_paper and m.status = 'live' and m.owner is null
    and not exists (select 1 from public.attempts a where a.user_id = v_user and a.mock_id = m.id)
    and not exists (select 1 from public.paused_mocks pm where pm.mock_id = m.id)
    and (not p_full or exists (select 1 from public.mock_ditems md where md.mock_id = m.id))
  order by m.number limit 1;
  if not found then
    return null;
  end if;
  return public.start_attempt(v_mock, p_minutes, p_full);
end;
$$;
revoke all on function public.take_mock(text, int, boolean) from public, anon;
grant execute on function public.take_mock(text, int, boolean) to authenticated;

-- Saves and starts a mock the app built for this student, after checking it: 23 different live questions of the
-- paper, 16 x 1 + 7 x 2, the blueprint's section counts, whole cases only; for a full paper, live descriptive
-- questions of the paper as Part II. A named mock still untaken, or an open attempt, is served instead.
create function public.start_own_mock(
  p_paper text, p_minutes int, p_full boolean, p_questions uuid[], p_dquestions jsonb default '[]'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_bp public.blueprints;
  v_id uuid;
  v_mock uuid;
  v_number int;
  v_section jsonb;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if (case when p_full then 180 else p_minutes end) not in (23, 180) then
    raise exception 'minutes must be 23 or 180';
  end if;
  -- One student's clicks run one at a time, so a double click cannot build two mocks.
  perform pg_advisory_xact_lock(hashtext('own_mock:' || v_user::text || ':' || p_paper));
  v_id := public.take_mock(p_paper, p_minutes, p_full);
  if v_id is not null then
    return v_id;
  end if;

  if coalesce(cardinality(p_questions), 0) <> 23
    or (select count(distinct x) from unnest(p_questions) x) <> 23 then
    raise exception 'a mock has 23 different questions';
  end if;
  if exists (
    select 1 from unnest(p_questions) x left join public.questions q on q.id = x
    where q.id is null or q.paper <> p_paper or q.status = 'retired' or private.is_hidden(q.id)
  ) then
    raise exception 'a question in this mock is not available';
  end if;
  if (select count(*) filter (where q.marks = 1) from public.questions q where q.id = any (p_questions)) <> 16 then
    raise exception 'a mock has 16 one-mark and 7 two-mark questions';
  end if;
  if exists (
    select 1 from public.questions q
    where q.case_id in (select case_id from public.questions where id = any (p_questions) and case_id is not null)
      and q.status <> 'retired' and not private.is_hidden(q.id) and not q.id = any (p_questions)
  ) then
    raise exception 'a mock holds whole case scenarios only';
  end if;

  select * into v_bp from public.blueprints where paper = p_paper order by version desc, id desc limit 1;
  if not found then
    raise exception 'this paper has no blueprint';
  end if;
  for v_section in select * from jsonb_array_elements(coalesce(v_bp.spec -> 'sections', '[]')) loop
    if (select count(*) from public.questions q where q.id = any (p_questions) and q.section = v_section ->> 'name')
         <> (v_section ->> 'questions')::int
      or (select coalesce(sum(q.marks), 0) from public.questions q
          where q.id = any (p_questions) and q.section = v_section ->> 'name') <> (v_section ->> 'marks')::int then
      raise exception 'section % does not match the blueprint', v_section ->> 'name';
    end if;
  end loop;

  if p_full and jsonb_array_length(p_dquestions) = 0 then
    raise exception 'a full paper needs Part II';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_dquestions) e
    left join public.dquestions d on d.id = (e ->> 'id')::uuid
    where d.id is null or d.paper <> p_paper or d.status = 'retired'
  ) then
    raise exception 'a Part II question in this mock is not available';
  end if;

  -- Numbered in the order this student takes mocks, as my_mock_labels shows them (above any own number so far).
  select greatest(
    (select count(distinct mock_id) from public.attempts
     where user_id = v_user and paper = p_paper and mode = 'mock' and mock_id is not null),
    (select coalesce(max(number), 0) from public.mocks where paper = p_paper and owner = v_user)
  ) + 1 into v_number;
  insert into public.mocks (paper, blueprint_id, number, title, owner)
  values (p_paper, v_bp.id, v_number, p_paper || ' Mock ' || v_number, v_user)
  returning id into v_mock;
  insert into public.mock_items (mock_id, position, question_id)
  select v_mock, t.ord, t.x from unnest(p_questions) with ordinality t(x, ord);
  if p_full then
    insert into public.mock_ditems (mock_id, position, dquestion_id, question_no, label)
    select v_mock, t.ord, (t.e ->> 'id')::uuid, (t.e ->> 'question_no')::smallint, t.e ->> 'label'
    from jsonb_array_elements(p_dquestions) with ordinality t(e, ord);
  end if;
  return public.start_attempt(v_mock, p_minutes, p_full);
end;
$$;
revoke all on function public.start_own_mock(text, int, boolean, uuid[], jsonb) from public, anon;
grant execute on function public.start_own_mock(text, int, boolean, uuid[], jsonb) to authenticated;

-- The number each student sees: their mocks of a paper in the order they first started them (Mock 1, 2, ...),
-- so a named mock loaded later never shows the same number as one of their own mocks.
create view public.my_mock_labels with (security_invoker = false) as
  select s.mock_id, s.paper, s.number::int as number, s.paper || ' Mock ' || s.number as title
  from (
    select a.mock_id, a.paper,
      row_number() over (partition by a.paper order by min(a.started_at), a.mock_id) as number
    from public.attempts a
    where a.user_id = (select auth.uid()) and a.mode = 'mock' and a.mock_id is not null
    group by a.paper, a.mock_id
  ) s;
revoke all on public.my_mock_labels from public, anon, authenticated;
grant select on public.my_mock_labels to authenticated;

-- Your ledger names each mock by that number too.
create or replace view public.my_attempts with (security_invoker = false) as
  select a.id as attempt_id, a.paper, l.title as mock_title, a.submitted_at,
    (a.submitted_at at time zone 'Asia/Kolkata')::date as day_ist,
    a.score, a.max_score,
    (count(*) filter (where ai.chosen is not null and q.status <> 'retired'))::int as answered,
    (count(*) filter (where ai.correct and q.status <> 'retired'))::int as correct,
    greatest(0, extract(epoch from least(a.submitted_at, a.deadline_at) - a.started_at))::int as seconds
  from public.attempts a
  join public.my_mock_labels l on l.mock_id = a.mock_id
  join public.attempt_items ai on ai.attempt_id = a.id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.mode = 'mock' and a.submitted_at is not null
  group by a.id, l.title;