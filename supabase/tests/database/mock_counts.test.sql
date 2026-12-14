begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.papers (code, name, group_no) values ('P6', 'Test paper', 2);
insert into public.blueprints (id, paper, attempt, version, spec) values (9001, 'P6', 'JAN-2027', 1, '{}');
insert into public.mocks (paper, blueprint_id, number, title, status) values
  ('P6', 9001, 1, 'P6 Mock 1', 'live'),
  ('P6', 9001, 2, 'P6 Mock 2', 'live'),
  ('P6', 9001, 3, 'P6 Mock 3', 'retired');

set local role anon;
select results_eq($$ select ready from public.paper_mock_counts where paper = 'P6' $$, $$ values (2) $$,
  'signed-out visitors see how many live mocks a paper has');
select is((select count(*)::int from public.mocks), 0, 'but still cannot read the mocks themselves');
reset role;
-- P4 may already be seeded by the browser tests (practice only, no mocks).
insert into public.papers (code, name, group_no) values ('P4', 'Empty paper', 2) on conflict (code) do nothing;
set local role authenticated;
select results_eq($$ select ready from public.paper_mock_counts where paper = 'P4' $$, $$ values (0) $$,
  'a paper with no mocks shows 0');

select * from finish();
rollback;
