begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

-- A full-paper mock whose Part II question 1 is two items, (a) and (b).
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 's1@example.com');
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Chapter one', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec) values (9301, 'X6', 'JAN-2027', 1, '{}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values ('a1000000-0000-0000-0000-000000000001', 'X6-Q1', 'X6', 'X6.C01', 'c', 'one', array['a','b','c','d'], 0, 'e', 1, 'easy', 'concept', 'JAN-2027');
insert into public.dquestions (id, local_id, paper, topic_code, concept, marks, difficulty, stem, parts, applicable_from)
select ('d1000000-0000-0000-0000-00000000000' || i)::uuid, 'X6-D' || i, 'X6', 'X6.C01', 'c', 7, 'easy', 'Stem ' || i,
  '[{"label": null, "marks": 7, "stem": "", "answer": [{"text": "==Point== text", "marks": 7, "key": "k"}]}]', 'JAN-2027'
from generate_series(1, 2) i;
insert into public.mocks (id, paper, blueprint_id, number, title) values ('b1000000-0000-0000-0000-000000000001', 'X6', 9301, 1, 'X6 Mock 1');
insert into public.mock_items (mock_id, position, question_id) values ('b1000000-0000-0000-0000-000000000001', 1, 'a1000000-0000-0000-0000-000000000001');
insert into public.mock_ditems (mock_id, position, dquestion_id, question_no, label) values
  ('b1000000-0000-0000-0000-000000000001', 1, 'd1000000-0000-0000-0000-000000000001', 1, '(a)'),
  ('b1000000-0000-0000-0000-000000000001', 2, 'd1000000-0000-0000-0000-000000000002', 1, '(b)');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select ok(set_config('test.f', public.start_attempt('b1000000-0000-0000-0000-000000000001', 23, true)::text, true) is not null,
  'a full-paper mock starts');
select results_eq(format($$ select position::int, question_no::int, label from public.attempt_ditems where attempt_id = %L order by position $$,
  current_setting('test.f')), $$ values (1, 1, '(a)'), (2, 1, '(b)') $$, 'Part II keeps each item''s question and sub-part');
select ok(set_config('test.w', public.start_dpractice('X6', 'X6.C01')::text, true) is not null, 'answer writing practice starts');
select is((select count(*)::int from public.attempt_ditems where attempt_id = current_setting('test.w')::uuid and question_no is null), 2,
  'practice items stand alone');

select * from finish();
rollback;
