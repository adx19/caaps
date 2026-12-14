begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): two students, two mocks of two questions each.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9001, 'X6', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values
  ('a0000000-0000-0000-0000-000000000001', 'X6-T-Q1', 'X6', 'X6.C01', 'c', 'one', array['a','b','c','d'], 0, 'why one', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000002', 'X6-T-Q2', 'X6', 'X6.C01', 'c', 'two', array['a','b','c','d'], 1, 'why two', 2, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000003', 'X6-T-Q3', 'X6', 'X6.C01', 'c', 'three', array['a','b','c','d'], 2, 'why three', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000004', 'X6-T-Q4', 'X6', 'X6.C01', 'c', 'four', array['a','b','c','d'], 3, 'why four', 1, 'easy', 'concept', 'JAN-2027');
insert into public.mocks (id, paper, blueprint_id, number, title) values
  ('b0000000-0000-0000-0000-000000000001', 'X6', 9001, 1, 'X6 Mock 1'),
  ('b0000000-0000-0000-0000-000000000002', 'X6', 9001, 2, 'X6 Mock 2');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000002', 1, 'a0000000-0000-0000-0000-000000000003'),
  ('b0000000-0000-0000-0000-000000000002', 2, 'a0000000-0000-0000-0000-000000000004');

select is((select (value #>> '{}')::int from private.settings where key = 'hide_threshold'), 1,
  'the hide threshold defaults to 1');

-- Student one takes mock 1.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select ok(set_config('test.a1', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true) is not null,
  'student one starts mock 1');
select public.save_answer(current_setting('test.a1')::uuid, 1, 0);
select is((select count(*)::int from public.student_review), 0, 'no key or explanation before submit');
select throws_ok($$ select public.report_question(current_setting('test.a1')::uuid, 1, 'typo', null) $$, 'P0001',
  'attempt is not submitted', 'reporting waits for submit');
select public.submit_attempt(current_setting('test.a1')::uuid);

select results_eq(
  $$ select position::int, correct_index::int, explanation from public.student_review order by position $$,
  $$ values (1, 0, 'why one'), (2, 1, 'why two') $$,
  'after submit the review shows each key and explanation');
select is(public.report_question(current_setting('test.a1')::uuid, 1, 'wrong_key', '  Key looks wrong.  '), true,
  'a report is saved');
select is(public.report_question(current_setting('test.a1')::uuid, 1, 'unclear', null), false,
  'a second report of the same question is ignored');
select results_eq($$ select reason, note from public.question_reports $$, $$ values ('wrong_key', 'Key looks wrong.') $$,
  'the student sees their one report, note trimmed');
select throws_ok($$ select public.report_question(current_setting('test.a1')::uuid, 2, 'rude', null) $$, '23514', null,
  'an unknown reason is refused');
select throws_ok($$ select public.report_question(current_setting('test.a1')::uuid, 2, 'other', repeat('x', 501)) $$, '23514', null,
  'a note over 500 characters is refused');
select throws_ok($$ select public.report_question(current_setting('test.a1')::uuid, 9, 'other', null) $$, 'P0001',
  'no such question in this attempt', 'a position outside the attempt is refused');
select throws_ok(
  $$ insert into public.question_reports (question_id, user_id, reason)
     values ('a0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'typo') $$,
  '42501', null, 'reports go through report_question only (no direct insert)');

-- One report hides question 1, so mock 1 is paused for new attempts.
select results_eq($$ select mock_id from public.paused_mocks where mock_id::text like 'b0000000%' $$, $$ values ('b0000000-0000-0000-0000-000000000001'::uuid) $$,
  'a mock with a hidden question is listed as paused');

-- Student two cannot see student one's review, and cannot start the paused mock.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.student_review), 0, 'another student sees no review rows');
select throws_ok($$ select public.report_question(current_setting('test.a1')::uuid, 2, 'other', null) $$, 'P0001',
  'attempt not found', 'another student cannot report through someone else''s attempt');
select throws_ok($$ select public.start_attempt('b0000000-0000-0000-0000-000000000001') $$, 'P0001',
  'mock is paused', 'a paused mock cannot be started');
select ok(set_config('test.a2', public.start_attempt('b0000000-0000-0000-0000-000000000002')::text, true) is not null,
  'student two starts mock 2');
reset role;

-- A report arriving while student two is in mock 2 does not lock them out.
insert into public.question_reports (question_id, user_id, reason)
  values ('a0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'typo');
set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is(public.start_attempt('b0000000-0000-0000-0000-000000000002'), current_setting('test.a2')::uuid,
  'an attempt already open resumes even if its mock is paused since');
reset role;

-- The threshold is a setting; an approved question is never hidden.
update private.settings set value = '2' where key = 'hide_threshold';
select is((select count(*)::int from public.paused_mocks where mock_id::text like 'b0000000%'), 0, 'with threshold 2, one report hides nothing');
update private.settings set value = '1' where key = 'hide_threshold';
update public.questions set status = 'approved' where id = 'a0000000-0000-0000-0000-000000000001';
select results_eq($$ select mock_id from public.paused_mocks where mock_id::text like 'b0000000%' $$, $$ values ('b0000000-0000-0000-0000-000000000002'::uuid) $$,
  'an approved question is not hidden by earlier reports');

set local role anon;
select throws_ok($$ select * from public.paused_mocks $$, '42501', null, 'signed-out visitors cannot read paused mocks');
select throws_ok($$ select * from public.student_review $$, '42501', null, 'signed-out visitors cannot read reviews');
reset role;

select * from finish();
rollback;
