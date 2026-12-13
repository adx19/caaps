-- "Your ledger": a student's own submitted mocks and chapter accuracy (plan: analytics = SQL views,
-- days in IST). Owner-rights views, each filtered to the signed-in student; retired questions are
-- left out of answered and correct (scoring rule 7).

create view public.my_attempts with (security_invoker = false) as
  select a.id as attempt_id, a.paper, m.title as mock_title, a.submitted_at,
    (a.submitted_at at time zone 'Asia/Kolkata')::date as day_ist,
    a.score, a.max_score,
    (count(*) filter (where ai.chosen is not null and q.status <> 'retired'))::int as answered,
    (count(*) filter (where ai.correct and q.status <> 'retired'))::int as correct,
    greatest(0, extract(epoch from least(a.submitted_at, a.deadline_at) - a.started_at))::int as seconds
  from public.attempts a
  join public.mocks m on m.id = a.mock_id
  join public.attempt_items ai on ai.attempt_id = a.id
  join public.questions q on q.id = ai.question_id
  where a.user_id = (select auth.uid()) and a.mode = 'mock' and a.submitted_at is not null
  group by a.id, m.title;
revoke all on public.my_attempts from public, anon, authenticated;
grant select on public.my_attempts to authenticated;

create view public.my_chapter_accuracy with (security_invoker = false) as
  select c.paper, c.code as chapter, c.title,
    (count(*) filter (where ai.chosen is not null))::int as answered,
    (count(*) filter (where ai.correct))::int as correct
  from public.attempts a
  join public.attempt_items ai on ai.attempt_id = a.id
  join public.questions q on q.id = ai.question_id and q.status <> 'retired'
  join public.topics t on t.code = q.topic_code
  join public.topics c on c.code = coalesce(t.parent_code, t.code)
  where a.user_id = (select auth.uid()) and a.mode = 'mock' and a.submitted_at is not null
  group by c.paper, c.code, c.title;
revoke all on public.my_chapter_accuracy from public, anon, authenticated;
grant select on public.my_chapter_accuracy to authenticated;
