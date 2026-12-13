-- How many live named mocks each paper has, for the home page (signed-out visitors included).
-- Only counts; the mocks themselves stay readable by signed-in users only.
create view public.paper_mock_counts with (security_invoker = false) as
  select p.code as paper, count(m.id)::int as ready
  from public.papers p
  left join public.mocks m on m.paper = p.code and m.status = 'live'
  group by p.code;
revoke all on public.paper_mock_counts from public, anon, authenticated;
grant select on public.paper_mock_counts to anon, authenticated;
