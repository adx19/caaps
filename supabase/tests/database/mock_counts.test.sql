begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.blueprints (id, paper, attempt, version, spec) values (9001, 'X6', 'JAN-2027', 1, '{}');
insert into public.mocks (paper, blueprint_id, number, title, status) values
  ('X6', 9001, 1, 'X6 Mock 1', 'live'),
  ('X6', 9001, 2, 'X6 Mock 2', 'live'),
  ('X6', 9001, 3, 'X6 Mock 3', 'retired');

set local role anon;
select results_eq($$ select ready from public.paper_mock_counts where paper = 'X6' $$, $$ values (2) $$,
  'signed-out visitors see how many live mocks a paper has');
select is((select count(*)::int from public.mocks), 0, 'but still cannot read the mocks themselves');
reset role;
insert into public.papers (code, name, group_no) values ('X7', 'Empty paper', 2);
set local role authenticated;
select results_eq($$ select ready from public.paper_mock_counts where paper = 'X7' $$, $$ values (0) $$,
  'a paper with no mocks shows 0');

select * from finish();
rollback;
