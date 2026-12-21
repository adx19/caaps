-- v2 block 2: descriptive (Part II) questions, answer writing practice by chapter, the full-paper mock
-- (Part I MCQs + Part II, one 180-minute timer), self-marking by ticking marking points, and the error log.

-- Descriptive questions. parts = [{label, marks, stem, answer: [{text, marks, key, calc?}]}]; the model
-- answer leaves the database only through dquestion_review and reveal_dquestion.
create table public.dquestions (
  id uuid primary key,
  local_id text not null unique,
  paper text not null references public.papers (code),
  topic_code text not null references public.topics (code),
  concept text not null,
  section text check (section in ('IT', 'GST', 'FM', 'SM')),
  marks int not null check (marks between 1 and 20),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  stem text not null,
  parts jsonb not null check (jsonb_typeof(parts) = 'array'),
  status text not null default 'unreviewed' check (status in ('unreviewed', 'approved', 'retired')),
  applicable_from text not null,
  applicable_to text,
  gen_meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.dquestions (paper, topic_code);
alter table public.dquestions enable row level security;
create policy "staff read dquestions" on public.dquestions for select to authenticated
  using ((select private.is_staff()));

-- A named mock's Part II, in order; a mock with Part II can be taken as a full paper.
create table public.mock_ditems (
  mock_id uuid not null references public.mocks (id) on delete cascade,
  position smallint not null,
  dquestion_id uuid not null references public.dquestions (id),
  primary key (mock_id, position)
);
alter table public.mock_ditems enable row level security;
create policy "part II of live mocks" on public.mock_ditems for select to authenticated
  using (exists (select 1 from public.mocks m where m.id = mock_id and m.status = 'live'));

alter table public.attempts drop constraint attempts_mode_check;
alter table public.attempts add constraint attempts_mode_check check (mode in ('mock', 'practice', 'dpractice'));
-- A full-paper mock: mode 'mock' with Part II; score and max_score stay Part I (the CAAPS score).
alter table public.attempts add column part2 boolean not null default false;

-- Part II questions of an attempt: the optional typed answer, when the model answer was shown, the ticks.
create table public.attempt_ditems (
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  position smallint not null,
  dquestion_id uuid not null references public.dquestions (id),
  typed text not null default '' check (length(typed) <= 20000),
  revealed_at timestamptz,
  -- Marking points the student says they earned, as 'part.point' (from 0), and their total.
  ticks text[] not null default '{}',
  self_marks numeric(5, 1),
  primary key (attempt_id, position)
);
alter table public.attempt_ditems enable row level security;
create policy "own attempt ditems" on public.attempt_ditems for select to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = (select auth.uid())));

-- Chapters that have descriptive questions (counts only), for answer writing practice.
create view public.dquestion_chapters with (security_invoker = false) as
  select d.paper, t.code as chapter, t.title, count(*)::int as questions
  from public.dquestions d
  join public.topics t on t.code = split_part(d.topic_code, '.', 1) || '.' || split_part(d.topic_code, '.', 2)
  where d.status <> 'retired'
  group by d.paper, t.code, t.title;
revoke all on public.dquestion_chapters from public, anon, authenticated;
grant select on public.dquestion_chapters to authenticated;

-- Stems and part questions of the student's own Part II questions, without the model answer.
create view public.student_dquestions with (security_invoker = false) as
  select d.id, d.paper, d.topic_code, d.section, d.marks, d.stem, d.status,
    (select jsonb_agg(jsonb_build_object('label', p -> 'label', 'marks', p -> 'marks', 'stem', p -> 'stem') order by o)
     from jsonb_array_elements(d.parts) with ordinality as x (p, o)) as parts
  from public.dquestions d
  where exists (
    select 1 from public.attempt_ditems ai
    join public.attempts a on a.id = ai.attempt_id
    where ai.dquestion_id = d.id and a.user_id = (select auth.uid())
  );
revoke all on public.student_dquestions from public, anon, authenticated;
grant select on public.student_dquestions to authenticated;

-- Model answers: once shown in practice, or for every question once the mock is submitted.
create view public.dquestion_review with (security_invoker = false) as
  select ai.attempt_id, ai.position, d.parts, ai.ticks, ai.self_marks
  from public.attempt_ditems ai
  join public.attempts a on a.id = ai.attempt_id
  join public.dquestions d on d.id = ai.dquestion_id
  where a.user_id = (select auth.uid())
    and (ai.revealed_at is not null or (a.mode = 'mock' and a.submitted_at is not null));
revoke all on public.dquestion_review from public, anon, authenticated;
grant select on public.dquestion_review to authenticated;

-- start_attempt with the full-paper option: Part II joins the MCQs and the timer is always 180 minutes.
drop function public.start_attempt(uuid, int);
create function public.start_attempt(p_mock uuid, p_minutes int default 54, p_full boolean default false)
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
    insert into public.attempt_ditems (attempt_id, position, dquestion_id)
    select v_id, md.position, md.dquestion_id from public.mock_ditems md where md.mock_id = p_mock;
  end if;

  return v_id;
end;
$$;
revoke all on function public.start_attempt(uuid, int, boolean) from public, anon;
grant execute on function public.start_attempt(uuid, int, boolean) to authenticated;

-- Answer writing practice: up to 5 live questions of one chapter, in random order. No timer, no score.
create function public.start_dpractice(p_paper text, p_chapter text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dquestions d
    where d.paper = p_paper and d.status <> 'retired'
      and (d.topic_code = p_chapter or d.topic_code like p_chapter || '.%')
  ) then
    raise exception 'no questions to practise';
  end if;

  insert into public.attempts (user_id, mode, paper, max_score)
  values (v_user, 'dpractice', p_paper, 0)
  returning id into v_id;
  insert into public.attempt_ditems (attempt_id, position, dquestion_id)
  select v_id, row_number() over (order by random()), d.id
  from (
    select d.id from public.dquestions d
    where d.paper = p_paper and d.status <> 'retired'
      and (d.topic_code = p_chapter or d.topic_code like p_chapter || '.%')
    order by random() limit 5
  ) d;
  update public.attempts set max_score = (
    select sum(d.marks) from public.attempt_ditems ai join public.dquestions d on d.id = ai.dquestion_id
    where ai.attempt_id = v_id
  ) where id = v_id;
  return v_id;
end;
$$;

-- The student's own attempt, locked for the change; errors in the words the app shows.
create function private.own_attempt(p_attempt uuid) returns public.attempts
language plpgsql security definer set search_path = ''
as $$
declare
  v public.attempts;
begin
  select * into v from public.attempts where id = p_attempt and user_id = (select auth.uid()) for update;
  if not found then
    raise exception 'attempt not found';
  end if;
  return v;
end;
$$;

-- Saves the optional typed answer: in practice any time, in a mock only while it is open.
create function public.save_typed(p_attempt uuid, p_position int, p_text text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.attempts := private.own_attempt(p_attempt);
begin
  if v.mode = 'mock' and (v.submitted_at is not null or v.deadline_at <= now()) then
    raise exception 'attempt is closed';
  end if;
  update public.attempt_ditems set typed = left(p_text, 20000)
  where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
end;
$$;

-- "Show model answer" in practice: returns the parts with the model answer and remembers it was shown.
create function public.reveal_dquestion(p_attempt uuid, p_position int) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.attempts := private.own_attempt(p_attempt);
  v_parts jsonb;
begin
  if v.mode = 'mock' and v.submitted_at is null then
    raise exception 'submit the mock first';
  end if;
  update public.attempt_ditems ai set revealed_at = coalesce(ai.revealed_at, now())
  from public.dquestions d
  where d.id = ai.dquestion_id and ai.attempt_id = p_attempt and ai.position = p_position
  returning d.parts into v_parts;
  if v_parts is null then
    raise exception 'no such question in this attempt';
  end if;
  return v_parts;
end;
$$;

-- The error log: wrong MCQs and unticked marking points, added automatically; room for AI feedback later.
create table public.error_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('mcq', 'descriptive', 'ai_feedback')),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  position smallint not null,
  -- Descriptive: the marking point, 'part.point'; '' for an MCQ.
  point text not null default '',
  question_id uuid references public.questions (id),
  dquestion_id uuid references public.dquestions (id),
  -- AI feedback (later): the missed point in the feedback's words.
  note text,
  created_at timestamptz not null default now(),
  revised_at timestamptz,
  unique (attempt_id, position, kind, point)
);
create index on public.error_log (user_id, created_at desc);
alter table public.error_log enable row level security;
create policy "own error log" on public.error_log for select to authenticated
  using (user_id = (select auth.uid()));

-- Ticks the marking points the student earned; the rest go to the error log. Returns the marks earned.
create function public.save_ticks(p_attempt uuid, p_position int, p_ticks text[]) returns numeric
language plpgsql security definer set search_path = ''
as $$
declare
  v public.attempts := private.own_attempt(p_attempt);
  v_item public.attempt_ditems;
  v_parts jsonb;
  v_marks numeric := 0;
  v_tick text;
  v_point jsonb;
begin
  select * into v_item from public.attempt_ditems where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
  if v_item.revealed_at is null and not (v.mode = 'mock' and v.submitted_at is not null) then
    raise exception 'show the model answer first';
  end if;
  select parts into v_parts from public.dquestions where id = v_item.dquestion_id;
  foreach v_tick in array coalesce(p_ticks, '{}') loop
    v_point := case when v_tick ~ '^\d+\.\d+$' then
      v_parts -> split_part(v_tick, '.', 1)::int -> 'answer' -> split_part(v_tick, '.', 2)::int end;
    if v_point is null then
      raise exception 'no such marking point';
    end if;
    v_marks := v_marks + (v_point ->> 'marks')::numeric;
  end loop;

  update public.attempt_ditems set ticks = (select array_agg(distinct t) from unnest(p_ticks) t), self_marks = v_marks
  where attempt_id = p_attempt and position = p_position;
  delete from public.error_log where attempt_id = p_attempt and position = p_position and kind = 'descriptive';
  insert into public.error_log (user_id, kind, attempt_id, position, point, dquestion_id)
  select v.user_id, 'descriptive', p_attempt, p_position, (p.o - 1) || '.' || (a.o - 1), v_item.dquestion_id
  from jsonb_array_elements(v_parts) with ordinality as p (part, o),
    jsonb_array_elements(p.part -> 'answer') with ordinality as a (point, o)
  where not ((p.o - 1) || '.' || (a.o - 1)) = any (coalesce(p_ticks, '{}'));
  return v_marks;
end;
$$;

create function public.set_revised(p_id uuid, p_revised boolean) returns void
language sql security definer set search_path = ''
as $$
  update public.error_log set revised_at = case when p_revised then now() end
  where id = p_id and user_id = (select auth.uid());
$$;

revoke all on function public.start_dpractice(text, text), public.save_typed(uuid, int, text),
  public.reveal_dquestion(uuid, int), public.save_ticks(uuid, int, text[]), public.set_revised(uuid, boolean)
  from public, anon;
grant execute on function public.start_dpractice(text, text), public.save_typed(uuid, int, text),
  public.reveal_dquestion(uuid, int), public.save_ticks(uuid, int, text[]), public.set_revised(uuid, boolean)
  to authenticated;
revoke all on function private.own_attempt(uuid) from public, anon, authenticated;

-- A wrong MCQ answer (mock scoring or a practice answer) goes to the error log.
create function private.log_wrong_mcq() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.error_log (user_id, kind, attempt_id, position, question_id)
  select a.user_id, 'mcq', new.attempt_id, new.position, new.question_id
  from public.attempts a where a.id = new.attempt_id
  on conflict do nothing;
  return new;
end;
$$;
create trigger log_wrong_mcq after update of correct on public.attempt_items
  for each row when (new.chosen is not null and new.correct = false and old.correct is distinct from false)
  execute function private.log_wrong_mcq();

-- The student's error log with what each entry needs for revision.
create view public.my_error_log with (security_invoker = false) as
  select e.id, e.kind, e.created_at, e.revised_at, e.attempt_id, e.position, a.paper, a.mode,
    coalesce(q.topic_code, d.topic_code) as topic_code,
    coalesce(q.stem, d.stem) as stem,
    q.options, ai.chosen, q.correct_index, q.explanation, q.gen_meta -> 'calc' as calc,
    nullif(e.point, '') as point_id,
    case when e.kind = 'descriptive' then (d.parts -> split_part(e.point, '.', 1)::int) - 'answer' end as part,
    case when e.kind = 'descriptive'
      then d.parts -> split_part(e.point, '.', 1)::int -> 'answer' -> split_part(e.point, '.', 2)::int end as point,
    e.note
  from public.error_log e
  join public.attempts a on a.id = e.attempt_id
  left join public.questions q on q.id = e.question_id
  left join public.attempt_items ai on ai.attempt_id = e.attempt_id and ai.position = e.position and e.kind = 'mcq'
  left join public.dquestions d on d.id = e.dquestion_id
  where e.user_id = (select auth.uid());
revoke all on public.my_error_log from public, anon, authenticated;
grant select on public.my_error_log to authenticated;
