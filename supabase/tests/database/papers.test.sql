begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

set local role anon;
select results_eq(
  $$ select code, name from public.papers where code in ('P1', 'P2', 'P3') order by code $$,
  $$ values ('P1', 'Advanced Accounting'), ('P2', 'Corporate and Other Laws'), ('P3', 'Taxation') $$,
  'the three Group I papers always exist, before any content is loaded');
select results_eq(
  $$ select paper, ready from public.paper_mock_counts where paper in ('P1', 'P2', 'P3') order by paper $$,
  $$ values ('P1', 0), ('P2', 0), ('P3', 0) $$,
  'each shows 0 mocks until mocks are loaded');

select * from finish();
rollback;
