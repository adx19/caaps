-- AI feedback (beta) for answer writing practice: the student photographs a handwritten answer and the server asks
-- Gemini (its own key) which of the question's marking points it covers. Photos are never stored; only the text
-- feedback is. Caps: 5 a student a day (calls that failed are not counted) and a site-wide daily cap sized to the
-- free quota (every call counted). Days are India days.

insert into private.settings (key, value) values ('feedback_daily_cap', '200'), ('feedback_per_student', '5');

-- The student agreed that, on Gemini's free tier, uploads may be used by Google to improve its products.
create table public.ai_feedback_consents (
  user_id uuid primary key references auth.users (id) on delete cascade,
  agreed_at timestamptz not null default now()
);
alter table public.ai_feedback_consents enable row level security;
create policy "own consent" on public.ai_feedback_consents for select to authenticated
  using (user_id = (select auth.uid()));

create table public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  attempt_id uuid not null,
  position smallint not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  -- {readable, covered: [{id, comment}], missed: [{id, comment}], suggestions: [text]}; ids are 'part.point'.
  result jsonb,
  created_at timestamptz not null default now(),
  foreign key (attempt_id, position) references public.attempt_ditems (attempt_id, position) on delete cascade
);
create index on public.ai_feedback (created_at);
create index on public.ai_feedback (user_id, created_at);
alter table public.ai_feedback enable row level security;
create policy "own feedback" on public.ai_feedback for select to authenticated
  using (user_id = (select auth.uid()));

create function private.india_today() returns timestamptz
language sql stable set search_path = ''
as $$ select date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' $$;

create function public.agree_ai_feedback() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.ai_feedback_consents (user_id) values ((select auth.uid())) on conflict do nothing;
end;
$$;

-- Uploads the student has left today.
create function public.feedback_left() returns int
language sql stable security definer set search_path = ''
as $$
  select greatest(0, (select (value #>> '{}')::int from private.settings where key = 'feedback_per_student')
    - (select count(*)::int from public.ai_feedback
       where user_id = (select auth.uid()) and status <> 'failed' and created_at >= private.india_today()));
$$;

-- Takes one of today's slots (serialised, so the caps hold under load) and returns the question with its marking
-- points for the server to send. Errors in the words the app shows.
create function public.start_ai_feedback(p_attempt uuid, p_position int)
returns table (feedback_id uuid, stem text, parts jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v public.attempts := private.own_attempt(p_attempt);
  v_item public.attempt_ditems;
  v_id uuid;
begin
  if not exists (select 1 from public.ai_feedback_consents where user_id = v.user_id) then
    raise exception 'agree first';
  end if;
  if v.mode <> 'dpractice' then
    raise exception 'AI feedback is for answer writing practice';
  end if;
  select * into v_item from public.attempt_ditems where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_feedback'));
  if public.feedback_left() = 0 then
    raise exception 'daily limit';
  end if;
  if (select count(*) from public.ai_feedback where created_at >= private.india_today())
     >= (select (value #>> '{}')::int from private.settings where key = 'feedback_daily_cap') then
    raise exception 'busy';
  end if;
  insert into public.ai_feedback (user_id, attempt_id, position) values (v.user_id, p_attempt, p_position)
  returning id into v_id;
  return query select v_id, d.stem, d.parts from public.dquestions d where d.id = v_item.dquestion_id;
end;
$$;

-- The student's own pending feedback, locked; errors in the words the app shows.
create function private.own_pending_feedback(p_id uuid) returns public.ai_feedback
language plpgsql security definer set search_path = ''
as $$
declare
  f public.ai_feedback;
begin
  select * into f from public.ai_feedback
  where id = p_id and user_id = (select auth.uid()) and status = 'pending' for update;
  if not found then
    raise exception 'feedback not found';
  end if;
  return f;
end;
$$;

-- Saves the feedback; a readable answer's missed points replace that answer's earlier AI ones in the error log.
create function public.finish_ai_feedback(p_id uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  f public.ai_feedback := private.own_pending_feedback(p_id);
  v_dq uuid;
  v_parts jsonb;
  v_point jsonb;
begin
  select ai.dquestion_id, d.parts into v_dq, v_parts
  from public.attempt_ditems ai join public.dquestions d on d.id = ai.dquestion_id
  where ai.attempt_id = f.attempt_id and ai.position = f.position;
  for v_point in
    select x from jsonb_array_elements(coalesce(p_result -> 'covered', '[]') || coalesce(p_result -> 'missed', '[]')) x
  loop
    if not (v_point ->> 'id' ~ '^\d+\.\d+$'
      and v_parts -> split_part(v_point ->> 'id', '.', 1)::int -> 'answer' -> split_part(v_point ->> 'id', '.', 2)::int
        is not null) then
      raise exception 'no such marking point';
    end if;
  end loop;
  update public.ai_feedback set status = 'done', result = p_result where id = f.id;
  if (p_result ->> 'readable')::boolean then
    delete from public.error_log where attempt_id = f.attempt_id and position = f.position and kind = 'ai_feedback';
    insert into public.error_log (user_id, kind, attempt_id, position, point, dquestion_id, note)
    select f.user_id, 'ai_feedback', f.attempt_id, f.position, m ->> 'id', v_dq, left(m ->> 'comment', 500)
    from jsonb_array_elements(coalesce(p_result -> 'missed', '[]')) m
    on conflict do nothing;
  end if;
end;
$$;

-- The call failed (Gemini error or limit): the student keeps the upload; the site cap still counts it.
create function public.fail_ai_feedback(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  f public.ai_feedback := private.own_pending_feedback(p_id);
begin
  update public.ai_feedback set status = 'failed' where id = f.id;
end;
$$;

revoke all on function public.agree_ai_feedback(), public.feedback_left(), public.start_ai_feedback(uuid, int),
  public.finish_ai_feedback(uuid, jsonb), public.fail_ai_feedback(uuid) from public, anon;
grant execute on function public.agree_ai_feedback(), public.feedback_left(), public.start_ai_feedback(uuid, int),
  public.finish_ai_feedback(uuid, jsonb), public.fail_ai_feedback(uuid) to authenticated;
revoke all on function private.own_pending_feedback(uuid), private.india_today() from public, anon, authenticated;

-- The error log shows an AI-missed point with its marking point, as for self-marking.
create or replace view public.my_error_log with (security_invoker = false) as
  select e.id, e.kind, e.created_at, e.revised_at, e.attempt_id, e.position, a.paper, a.mode,
    coalesce(q.topic_code, d.topic_code) as topic_code,
    coalesce(q.stem, d.stem) as stem,
    q.options, ai.chosen, q.correct_index, q.explanation, q.gen_meta -> 'calc' as calc,
    nullif(e.point, '') as point_id,
    case when e.kind in ('descriptive', 'ai_feedback')
      then (d.parts -> split_part(e.point, '.', 1)::int) - 'answer' end as part,
    case when e.kind in ('descriptive', 'ai_feedback')
      then d.parts -> split_part(e.point, '.', 1)::int -> 'answer' -> split_part(e.point, '.', 2)::int end as point,
    e.note
  from public.error_log e
  join public.attempts a on a.id = e.attempt_id
  left join public.questions q on q.id = e.question_id
  left join public.attempt_items ai on ai.attempt_id = e.attempt_id and ai.position = e.position and e.kind = 'mcq'
  left join public.dquestions d on d.id = e.dquestion_id
  where e.user_id = (select auth.uid());
