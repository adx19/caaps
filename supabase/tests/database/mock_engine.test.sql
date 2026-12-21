begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): two students, one paper, a blueprint, four questions and a live mock of three.
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com', '{"full_name": "Student One"}'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com', '{}');
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9001, 'X6', 'JAN-2027', 1, '{"minutes": 23}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values
  ('a0000000-0000-0000-0000-000000000001', 'X6-T-Q1', 'X6', 'X6.C01', 'c', 'one', array['a','b','c','d'], 0, 'e', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000002', 'X6-T-Q2', 'X6', 'X6.C01', 'c', 'two', array['a','b','c','d'], 1, 'e', 2, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000003', 'X6-T-Q3', 'X6', 'X6.C01', 'c', 'three', array['a','b','c','d'], 2, 'e', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000004', 'X6-T-Q4', 'X6', 'X6.C01', 'c', 'not in a mock', array['a','b','c','d'], 3, 'e', 1, 'easy', 'concept', 'JAN-2027');
insert into public.mocks (id, paper, blueprint_id, number, title)
  values ('b0000000-0000-0000-0000-000000000001', 'X6', 9001, 1, 'X6 Mock 1');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000001', 3, 'a0000000-0000-0000-0000-000000000003');

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0,
  'RLS is on for every public table');
select is((select role from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'student',
  'first sign-in creates a student profile');
select is((select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'Student One',
  'the profile takes the Google name');
select hasnt_column('public', 'student_questions', 'correct_index', 'the student view has no answer key');
select hasnt_column('public', 'student_questions', 'explanation', 'the student view has no explanation');
select is((select count(*)::int from cron.job where jobname = 'submit-overdue-attempts' and schedule = '* * * * *'), 1,
  'pg_cron submits overdue attempts every minute');

-- Signed out.
set local role anon;
select is((select count(*)::int from public.papers where code = 'X6'), 1, 'anyone can read papers');
select throws_ok($$ select public.start_attempt('b0000000-0000-0000-0000-000000000001') $$, '42501', null,
  'signed-out visitors cannot start an attempt');
reset role;

-- Student one starts the mock.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is((select count(*)::int from public.questions), 0, 'students cannot read the questions table');
select is((select count(*)::int from public.student_questions), 0, 'no questions are visible before an attempt');
select ok(set_config('test.a1', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true) is not null, 'start_attempt returns an attempt id');
select is(public.start_attempt('b0000000-0000-0000-0000-000000000001'), current_setting('test.a1')::uuid,
  'start_attempt resumes the open attempt');
select is((select count(*)::int from public.attempt_items), 3, 'one attempt item per mock question');
select is((select count(*)::int from public.student_questions), 3, 'the view shows only the attempt''s questions');
select ok((select deadline_at = started_at + interval '23 minutes' from public.attempts),
  'the exam-pace deadline is 23 minutes after the start');
select throws_ok($$ select public.start_attempt('b0000000-0000-0000-0000-000000000001', 54) $$, 'P0001',
  'minutes must be 23 or 180', 'the old 54-minute timer is refused');
select lives_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 1, 3) $$, 'an answer saves');
select lives_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 1, 0) $$, 'an answer changes');
select lives_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 2, 0) $$, 'a wrong answer saves');
select is((select chosen from public.attempt_items where position = 1), 0::smallint, 'the last saved answer is kept');
select is((select correct from public.attempt_items where position = 1), null::boolean,
  'correctness is not revealed before submit');
select throws_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 9, 0) $$, 'P0001',
  'no such question in this attempt', 'a position outside the attempt is refused');

-- Student two cannot see or touch it.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.attempts), 0, 'another student sees no attempts');
select is((select count(*)::int from public.student_questions), 0, 'another student sees no questions');
select throws_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 1, 1) $$, 'P0001',
  'attempt not found', 'another student cannot answer my attempt');
select throws_ok($$ select public.submit_attempt(current_setting('test.a1')::uuid) $$, 'P0001',
  'attempt not found', 'another student cannot submit my attempt');

-- Student one submits: 1-mark correct = 1, 2-mark wrong = 0, unanswered = 0.
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is(public.submit_attempt(current_setting('test.a1')::uuid), 1, 'score counts marks of correct answers only');
select is(public.submit_attempt(current_setting('test.a1')::uuid), 1, 'a second submit returns the same score');
select is((select submit_reason from public.attempts where id = current_setting('test.a1')::uuid), 'user',
  'a submit by the student is recorded as such');
select throws_ok($$ select public.save_answer(current_setting('test.a1')::uuid, 3, 2) $$, 'P0001',
  'attempt is closed', 'no answers after submit');
update public.profiles set role = 'owner' where id = '11111111-1111-1111-1111-111111111111';

-- A new attempt runs past its deadline.
select ok(set_config('test.a2', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true) is not null, 'start_attempt opens a second attempt');
select isnt(current_setting('test.a2'), current_setting('test.a1'), 'a new attempt starts after a submit');
select lives_ok($$ select public.save_answer(current_setting('test.a2')::uuid, 3, 2) $$, 'answer before the deadline');
reset role;
select is((select role from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'student',
  'a student cannot change their own role');
update public.attempts set deadline_at = now() - interval '1 second' where id = current_setting('test.a2')::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select throws_ok($$ select public.save_answer(current_setting('test.a2')::uuid, 1, 0) $$, 'P0001',
  'attempt is closed', 'no answers after the deadline');
reset role;
select is(private.submit_overdue(), 1, 'the cron function submits one overdue attempt');
select is((select submit_reason from public.attempts where id = current_setting('test.a2')::uuid), 'deadline',
  'an overdue attempt is submitted with reason deadline');
select is((select score from public.attempts where id = current_setting('test.a2')::uuid), 1,
  'at auto-submit the last saved answers count');

-- A retired question gives everyone who saw it its full marks.
update public.questions set status = 'retired' where id = 'a0000000-0000-0000-0000-000000000002';
select is(private.score_attempt(current_setting('test.a1')::uuid), 3, 're-scoring returns the new score');
select is((select score from public.attempts where id = current_setting('test.a1')::uuid), 3,
  'a retired question counts its full marks');

select * from finish();
rollback;
