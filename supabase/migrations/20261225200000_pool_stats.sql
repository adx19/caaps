-- For the daily pool growth (`pnpm grow`, secret key only): per paper, the live questions and the most any one
-- student has seen, so a paper is topped up before its most active student runs out of unseen questions.
create function public.pool_stats()
returns table (paper text, live int, max_seen int)
language sql stable security definer set search_path = ''
as $$
  select p.code,
    (select count(*)::int from public.questions q
     where q.paper = p.code and q.status <> 'retired' and not private.is_hidden(q.id)),
    coalesce((
      select max(n)::int from (
        select count(distinct ai.question_id) as n
        from public.attempt_items ai join public.attempts a on a.id = ai.attempt_id
        where a.paper = p.code
        group by a.user_id
      ) s
    ), 0)
  from public.papers p;
$$;
revoke all on function public.pool_stats() from public, anon, authenticated;
grant execute on function public.pool_stats() to service_role;
