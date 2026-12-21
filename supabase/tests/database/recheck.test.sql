begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): one mock of two questions.
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9001, 'X6', 'JAN-2027', 1, '{"minutes": 23}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values
  ('a0000000-0000-0000-0000-000000000001', 'X6-T-Q1', 'X6', 'X6.C01', 'c', 'one', array['a','b','c','d'], 0, 'why one', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000002', 'X6-T-Q2', 'X6', 'X6.C01', 'c', 'two', array['a','b','c','d'], 1, 'why two', 2, 'easy', 'concept', 'JAN-2027');
insert into public.mocks (id, paper, blueprint_id, number, title) values
  ('b0000000-0000-0000-0000-000000000001', 'X6', 9001, 1, 'X6 Mock 1');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002');

-- The re-check pass reports question 1 with the secret key: no student, reason recheck_failed.
set local role service_role;
select lives_ok($$ insert into public.question_reports (question_id, user_id, reason, note)
  values ('a0000000-0000-0000-0000-000000000001', null, 'recheck_failed', 'six: blind verifier answered B, key is A') $$,
  'a failed re-check is a report with no student');
reset role;
select ok(private.is_hidden('a0000000-0000-0000-0000-000000000001'), 'it hides the question like a student report');
set local role service_role;
select results_eq($$ select mock_id from public.paused_mocks $$,
  $$ values ('b0000000-0000-0000-0000-000000000001'::uuid) $$, 'and pauses its named mock');
select results_eq($$ select local_id, reasons from public.open_reports() $$,
  $$ values ('X6-T-Q1', array['recheck_failed']) $$, 'the owner sees it in open reports');
select is(public.review_question('X6-T-Q1', 'approved'), 0, 'approving it');
reset role;
select ok(not private.is_hidden('a0000000-0000-0000-0000-000000000001'), 'unhides it');

select throws_ok($$ insert into public.question_reports (question_id, user_id, reason)
  values ('a0000000-0000-0000-0000-000000000002', null, 'typo') $$, '23514', null,
  'a report with no student must be a re-check report');
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 's1@example.com');
select throws_ok($$ insert into public.question_reports (question_id, user_id, reason)
  values ('a0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'recheck_failed') $$,
  '23514', null, 'a student cannot file a re-check report');

select * from finish();
rollback;
