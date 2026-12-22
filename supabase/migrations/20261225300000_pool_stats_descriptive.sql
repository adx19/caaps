-- pool_stats also counts descriptive questions, so `pnpm grow` tops up Part II items as well as MCQs.
drop function public.pool_stats();
create function public.pool_stats()
returns table (paper text, live int, max_seen int, dlive int, dmax_seen int)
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
    ), 0),
    (select count(*)::int from public.dquestions d where d.paper = p.code and d.status <> 'retired'),
    coalesce((
      select max(n)::int from (
        select count(distinct ad.dquestion_id) as n
        from public.attempt_ditems ad join public.attempts a on a.id = ad.attempt_id
        where a.paper = p.code
        group by a.user_id
      ) s
    ), 0)
  from public.papers p;
$$;
revoke all on function public.pool_stats() from public, anon, authenticated;
grant execute on function public.pool_stats() to service_role;
