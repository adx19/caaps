begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): paper X7, one descriptive question with three marking points, a live mock with it as
-- Part II, two students.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X7', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X7.C01', 'X7', 'Chapter one', 'July, 2024');
insert into public.dquestions
  (id, local_id, paper, topic_code, concept, marks, difficulty, stem, parts, applicable_from)
values ('d0000000-0000-0000-0000-000000000001', 'X7-D-Q1', 'X7', 'X7.C01', 'c', 5, 'medium', 'Descriptive stem',
  '[{"label": "(a)", "marks": 3, "stem": "Part a", "answer": [{"text": "==First== point", "marks": 2, "key": "k1"}, {"text": "==Second==", "marks": 1, "key": "k2"}]},
    {"label": "(b)", "marks": 2, "stem": "Part b", "answer": [{"text": "==Third==", "marks": 2, "key": "k3"}]}]'::jsonb,
  'JAN-2027');
insert into public.blueprints (id, paper, attempt, version, spec) values (9201, 'X7', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.mocks (id, paper, blueprint_id, number, title) values ('b0000000-0000-0000-0000-000000000001', 'X7', 9201, 1, 'X7 Mock 1');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values ('a0000000-0000-0000-0000-000000000001', 'X7-T-Q1', 'X7', 'X7.C01', 'c', 'one', array['a','b','c','d'], 0, 'why', 1, 'easy', 'concept', 'JAN-2027');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001');
insert into public.mock_ditems (mock_id, position, dquestion_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'd0000000-0000-0000-0000-000000000001');
update private.settings set value = '6' where key = 'feedback_daily_cap';

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select set_config('test.p', public.start_dpractice('X7', 'X7.C01')::text, true);

-- Consent comes first.
select is((select count(*)::int from public.ai_feedback_consents), 0, 'no consent yet');
select throws_ok($$ select public.start_ai_feedback(current_setting('test.p')::uuid, 1) $$, 'P0001',
  'agree first', 'no feedback before the student agrees');
select lives_ok($$ select public.agree_ai_feedback() $$, 'the student agrees');
select lives_ok($$ select public.agree_ai_feedback() $$, 'agreeing twice is fine');
select is((select count(*)::int from public.ai_feedback_consents), 1, 'one consent row');

-- A slot gives the server the question and its marking points.
select set_config('test.f', (select feedback_id::text from public.start_ai_feedback(current_setting('test.p')::uuid, 1)), true);
select is((select stem from public.start_ai_feedback(current_setting('test.p')::uuid, 1)), 'Descriptive stem',
  'the slot returns the question');
select is((select jsonb_array_length(parts) from public.start_ai_feedback(current_setting('test.p')::uuid, 1)), 2,
  'with its parts and marking points');
select throws_ok($$ select public.start_ai_feedback(current_setting('test.p')::uuid, 9) $$, 'P0001',
  'no such question in this attempt', 'only a question of the attempt');

-- Finishing saves the feedback and puts the missed points in the error log, in the feedback's words.
select lives_ok($$ select public.finish_ai_feedback(current_setting('test.f')::uuid, '{"readable": true,
  "covered": [{"id": "0.0", "comment": "Stated clearly."}],
  "missed": [{"id": "0.1", "comment": "Second point not mentioned."}, {"id": "1.0", "comment": "Part (b) left out."}],
  "suggestions": ["Write the section number."]}'::jsonb) $$, 'the server saves the feedback');
select is((select status from public.ai_feedback where id = current_setting('test.f')::uuid), 'done', 'it is done');
select results_eq($$ select kind, point_id, note, point ->> 'key' from public.my_error_log order by point_id $$,
  $$ values ('ai_feedback', '0.1', 'Second point not mentioned.', 'k2'), ('ai_feedback', '1.0', 'Part (b) left out.', 'k3') $$,
  'missed points go to the error log with their marking point');
select throws_ok($$ select public.finish_ai_feedback(current_setting('test.f')::uuid, '{"readable": true, "covered": [], "missed": [], "suggestions": []}'::jsonb) $$,
  'P0001', 'feedback not found', 'a finished feedback cannot be changed');
select throws_ok($$ select public.finish_ai_feedback((select feedback_id from public.start_ai_feedback(current_setting('test.p')::uuid, 1)),
  '{"readable": true, "covered": [], "missed": [{"id": "5.0", "comment": "x"}], "suggestions": []}'::jsonb) $$,
  'P0001', 'no such marking point', 'only the question''s own marking points');

-- A new feedback on the same answer replaces its missed points.
select public.finish_ai_feedback((select feedback_id from public.start_ai_feedback(current_setting('test.p')::uuid, 1)),
  '{"readable": true, "covered": [], "missed": [{"id": "0.0", "comment": "First point missing."}], "suggestions": []}'::jsonb);
select results_eq($$ select point_id from public.my_error_log where kind = 'ai_feedback' $$, $$ values ('0.0') $$,
  'the latest feedback''s missed points replace the earlier ones');
-- An unreadable photo saves no missed points.
select public.finish_ai_feedback((select feedback_id from public.start_ai_feedback(current_setting('test.p')::uuid, 1)),
  '{"readable": false, "covered": [], "missed": [{"id": "0.0", "comment": "x"}], "suggestions": []}'::jsonb);
select results_eq($$ select point_id from public.my_error_log where kind = 'ai_feedback' $$, $$ values ('0.0') $$,
  'an unreadable photo leaves the error log as it was');

-- Daily caps: 5 per student, counting finished and pending calls (3 done and 2 pending so far).
select is(public.feedback_left(), 0, 'the student has used today''s 5');
select throws_ok($$ select public.start_ai_feedback(current_setting('test.p')::uuid, 1) $$, 'P0001',
  'daily limit', 'a sixth upload today is refused');
reset role;
-- A failed call does not use one of the student's 5.
update public.ai_feedback set status = 'failed' where status = 'pending';
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is(public.feedback_left(), 2, 'failed calls give the uploads back');
select lives_ok($$ select public.fail_ai_feedback((select feedback_id from public.start_ai_feedback(current_setting('test.p')::uuid, 1))) $$,
  'the server marks a call that failed');
select is(public.feedback_left(), 2, 'and the student keeps that upload');

-- The site-wide cap (6 here, every call counted, failed ones too) stops the next student.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select set_config('test.p2', public.start_dpractice('X7', 'X7.C01')::text, true);
select public.agree_ai_feedback();
select throws_ok($$ select public.start_ai_feedback(current_setting('test.p2')::uuid, 1) $$, 'P0001',
  'busy', 'the site cap stops every student for the day');
select is((select count(*)::int from public.ai_feedback), 0, 'students see only their own feedback');
select throws_ok($$ select public.finish_ai_feedback(current_setting('test.f')::uuid, '{"readable": true, "covered": [], "missed": [], "suggestions": []}'::jsonb) $$,
  'P0001', 'feedback not found', 'nor finish another student''s');

-- Only answer writing practice: a mock's Part II is not sent.
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select set_config('test.m', public.start_attempt('b0000000-0000-0000-0000-000000000001', 180, true)::text, true);
select throws_ok($$ select public.start_ai_feedback(current_setting('test.m')::uuid, 1) $$, 'P0001',
  'AI feedback is for answer writing practice', 'not in a mock');

reset role;
set local role anon;
select throws_ok($$ select public.agree_ai_feedback() $$, '42501', null, 'signed-out visitors cannot');
reset role;

select * from finish();
rollback;
