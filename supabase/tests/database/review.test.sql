begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): one student, two mocks of two questions each.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com');
insert into public.papers (code, name, group_no) values ('P6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('P6.C01', 'P6', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9001, 'P6', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values
  ('a0000000-0000-0000-0000-000000000001', 'P6-T-Q1', 'P6', 'P6.C01', 'c', 'one', array['a','b','c','d'], 0, 'why one', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000002', 'P6-T-Q2', 'P6', 'P6.C01', 'c', 'two', array['a','b','c','d'], 1, 'why two', 2, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000003', 'P6-T-Q3', 'P6', 'P6.C01', 'c', 'three', array['a','b','c','d'], 2, 'why three', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000004', 'P6-T-Q4', 'P6', 'P6.C01', 'c', 'four', array['a','b','c','d'], 3, 'why four', 1, 'easy', 'concept', 'JAN-2027');
insert into public.mocks (id, paper, blueprint_id, number, title) values
  ('b0000000-0000-0000-0000-000000000001', 'P6', 9001, 1, 'P6 Mock 1'),
  ('b0000000-0000-0000-0000-000000000002', 'P6', 9001, 2, 'P6 Mock 2');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000002', 1, 'a0000000-0000-0000-0000-000000000003'),
  ('b0000000-0000-0000-0000-000000000002', 2, 'a0000000-0000-0000-0000-000000000004');

-- The student answers question 1 wrong and question 2 right (score 2 of 3), then reports question 1.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select set_config('test.a1', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true);
select public.save_answer(current_setting('test.a1')::uuid, 1, 1);
select public.save_answer(current_setting('test.a1')::uuid, 2, 1);
select is(public.submit_attempt(current_setting('test.a1')::uuid), 2, 'the student scores 2 of 3');
select public.report_question(current_setting('test.a1')::uuid, 1, 'wrong_key', 'Key should be b.');
select throws_ok($$ select * from public.open_reports() $$, '42501', null, 'students cannot list reports');
select throws_ok($$ select public.review_question('P6-T-Q1', 'approved') $$, '42501', null,
  'students cannot review questions');
reset role;
-- A second report on question 3 (mock 2), added directly as the owner would see it.
insert into public.question_reports (question_id, user_id, reason)
  values ('a0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'typo');

set local role service_role;
select results_eq(
  $$ select local_id, paper, reports, reasons, notes, paused_mocks from public.open_reports() where paper = 'P6' order by local_id $$,
  $$ values ('P6-T-Q1', 'P6', 1, array['wrong_key'], array['Key should be b.'], array['P6 Mock 1']),
            ('P6-T-Q3', 'P6', 1, array['typo'], array[]::text[], array['P6 Mock 2']) $$,
  'open reports list each reported question with its reasons, notes and paused mocks');

select throws_ok($$ select public.review_question('P6-T-Q9', 'approved') $$, 'P0001', 'no such question',
  'an unknown question is refused');
select throws_ok($$ select public.review_question('P6-T-Q1', 'unreviewed') $$, 'P0001',
  'status must be approved or retired', 'only approve or retire');

-- Retiring question 1 gives full marks in the submitted attempt and unpauses mock 1.
select is(public.review_question('P6-T-Q1', 'retired'), 1, 'retiring re-scores the one submitted attempt');
select is((select score from public.attempts where id = current_setting('test.a1')::uuid), 3,
  'the past attempt now has full marks for the retired question');
select is((select marks from public.attempt_items where attempt_id = current_setting('test.a1')::uuid and position = 1), 1,
  'the retired question gives its marks');
select is((select count(*)::int from public.paused_mocks where mock_id = 'b0000000-0000-0000-0000-000000000001'), 0,
  'mock 1 is no longer paused');
select throws_ok($$ select public.review_question('P6-T-Q1', 'approved') $$, 'P0001', 'question is retired',
  'a retired question stays retired');

-- Approving question 3 keeps it and unpauses mock 2; no attempt changes.
select is(public.review_question('P6-T-Q3', 'approved'), 0, 'approving re-scores nothing');
select is((select status from public.questions where local_id = 'P6-T-Q3'), 'approved', 'question 3 is approved');
select is((select count(*)::int from public.paused_mocks where mock_id = 'b0000000-0000-0000-0000-000000000002'), 0,
  'mock 2 is no longer paused');
select is((select count(*)::int from public.open_reports() where paper = 'P6'), 0, 'no open reports remain');

select * from finish();
rollback;
