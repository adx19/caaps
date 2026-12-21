begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): paper X7; two MCQs in a live mock that also has a Part II of two descriptive questions;
-- three descriptive questions in chapter X7.C01 (one retired) and one in X7.C02.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X7', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values
  ('X7.C01', 'X7', 'Chapter one', 'July, 2024'), ('X7.C02', 'X7', 'Chapter two', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec) values (9201, 'X7', 'JAN-2027', 1, '{"minutes": 23}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values
  ('a0000000-0000-0000-0000-000000000001', 'X7-T-Q1', 'X7', 'X7.C01', 'c', 'one', array['a','b','c','d'], 0, 'why one', 1, 'easy', 'concept', 'JAN-2027'),
  ('a0000000-0000-0000-0000-000000000002', 'X7-T-Q2', 'X7', 'X7.C01', 'c', 'two', array['a','b','c','d'], 1, 'why two', 2, 'easy', 'concept', 'JAN-2027');
insert into public.dquestions
  (id, local_id, paper, topic_code, concept, marks, difficulty, stem, parts, applicable_from, status)
select ('d0000000-0000-0000-0000-00000000000' || i)::uuid, 'X7-D-Q' || i, 'X7', case when i = 4 then 'X7.C02' else 'X7.C01' end,
  'c', 5, 'medium', 'Descriptive stem ' || i,
  '[{"label": "(a)", "marks": 3, "stem": "Part a", "answer": [{"text": "==First== point", "marks": 2, "key": "k1"}, {"text": "==Second==", "marks": 1, "key": "k2"}]},
    {"label": "(b)", "marks": 2, "stem": "Part b", "answer": [{"text": "==Third==", "marks": 2, "key": "k3"}]}]'::jsonb,
  'JAN-2027', case when i = 3 then 'retired' else 'unreviewed' end
from generate_series(1, 4) i;
insert into public.mocks (id, paper, blueprint_id, number, title) values ('b0000000-0000-0000-0000-000000000001', 'X7', 9201, 1, 'X7 Mock 1');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002');
insert into public.mock_ditems (mock_id, position, dquestion_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'd0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'd0000000-0000-0000-0000-000000000004');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select is((select count(*)::int from public.dquestions), 0, 'students cannot read the descriptive table');
select results_eq($$ select chapter, questions from public.dquestion_chapters where paper = 'X7' order by chapter $$,
  $$ values ('X7.C01', 2), ('X7.C02', 1) $$, 'chapters list their live descriptive questions, retired ones left out');
select is((select count(*)::int from public.mock_ditems), 2, 'the Part II of a live mock is listed');

-- Answer writing practice by chapter.
select throws_ok($$ select public.start_dpractice('X7', 'X7.C09') $$, 'P0001', 'no questions to practise', 'an empty chapter is refused');
select ok(set_config('test.w', public.start_dpractice('X7', 'X7.C01')::text, true) is not null, 'answer writing practice starts');
select is((select count(*)::int from public.attempt_ditems where attempt_id = current_setting('test.w')::uuid), 2,
  'it draws the chapter''s live questions only');
select is((select stem from public.student_dquestions where id = 'd0000000-0000-0000-0000-000000000001'), 'Descriptive stem 1',
  'the student reads the stem');
select is((select parts -> 0 ->> 'stem' from public.student_dquestions where id = 'd0000000-0000-0000-0000-000000000001'), 'Part a',
  'and each part''s question');
select is((select parts -> 0 -> 'answer' from public.student_dquestions where id = 'd0000000-0000-0000-0000-000000000001'), null,
  'but never the model answer before it is shown');
select is((select count(*)::int from public.dquestion_review), 0, 'no model answer before Show model answer');
select lives_ok(format('select public.save_typed(%L, 1, %L)', current_setting('test.w'), 'My answer'), 'a typed answer is saved');
select throws_ok(format('select public.save_ticks(%L, 1, array[%L])', current_setting('test.w'), '0.0'), 'P0001',
  'show the model answer first', 'ticks wait for the model answer');
select is((select public.reveal_dquestion(current_setting('test.w')::uuid, 1) -> 0 -> 'answer' -> 0 ->> 'key'), 'k1',
  'Show model answer returns the answer with its marking key');
select is((select typed from public.attempt_ditems where attempt_id = current_setting('test.w')::uuid and position = 1), 'My answer',
  'the typed answer is kept');
select throws_ok(format('select public.save_ticks(%L, 1, array[%L])', current_setting('test.w'), '0.9'), 'P0001',
  'no such marking point', 'only real points can be ticked');
select is(public.save_ticks(current_setting('test.w')::uuid, 1, array['0.0', '1.0']), 4.0::numeric,
  'ticked points are totalled (2 + 2 of 5)');
select results_eq($$ select kind, point from public.error_log order by point $$, $$ values ('descriptive', '0.1') $$,
  'the unticked point goes to the error log');
select is(public.save_ticks(current_setting('test.w')::uuid, 1, array['0.0']), 2.0::numeric, 'ticks can be changed');
select results_eq($$ select point from public.error_log order by point $$, $$ values ('0.1'), ('1.0') $$,
  'the error log follows the new ticks');

-- Full-paper mock: Part I MCQs and Part II, one 180-minute timer.
select ok(set_config('test.f', public.start_attempt('b0000000-0000-0000-0000-000000000001', 23, true)::text, true) is not null,
  'a full-paper mock starts');
select results_eq(format($$ select part2, round(extract(epoch from deadline_at - started_at) / 60)::int, max_score
  from public.attempts where id = %L $$, current_setting('test.f')), $$ values (true, 180, 3) $$,
  'it always runs 180 minutes and Part I carries the MCQ marks');
select is((select count(*)::int from public.attempt_ditems where attempt_id = current_setting('test.f')::uuid), 2,
  'Part II questions are in the attempt');
select is((select count(*)::int from public.dquestion_review where attempt_id = current_setting('test.f')::uuid), 0,
  'no model answer during the mock');
select throws_ok(format('select public.reveal_dquestion(%L, 1)', current_setting('test.f')), 'P0001',
  'submit the mock first', 'a mock cannot show model answers early');
select lives_ok(format('select public.save_typed(%L, 2, %L)', current_setting('test.f'), 'Part II answer'), 'typing during the mock');
select lives_ok(format('select public.save_answer(%L, 1, 3)', current_setting('test.f')), 'a wrong MCQ answer');
select lives_ok(format('select public.save_answer(%L, 2, 1)', current_setting('test.f')), 'a right MCQ answer');
select is(public.submit_attempt(current_setting('test.f')::uuid), 2, 'Part I is scored on submit');
select throws_ok(format('select public.save_typed(%L, 2, %L)', current_setting('test.f'), 'late'), 'P0001',
  'attempt is closed', 'no typing after submit');
select is((select count(*)::int from public.dquestion_review where attempt_id = current_setting('test.f')::uuid), 2,
  'after submit both model answers can be read');
select is(public.save_ticks(current_setting('test.f')::uuid, 2, array['0.0', '0.1', '1.0']), 5.0::numeric,
  'Part II is self-marked');
select results_eq(format($$ select kind, position::int from public.error_log where attempt_id = %L order by position $$,
  current_setting('test.f')), $$ values ('mcq', 1) $$, 'the wrong MCQ (and nothing else) is in the error log');
select is((select stem || ' / ' || correct_index || ' / ' || chosen from public.my_error_log where kind = 'mcq'), 'one / 0 / 3',
  'the error log shows the question, the key and the student''s answer');
select is((select point ->> 'key' from public.my_error_log where kind = 'descriptive' and point_id = '0.1'), 'k2',
  'and the missed marking point');
select lives_ok($$ select public.set_revised((select id from public.error_log where kind = 'mcq'), true) $$, 'mark revised');
select ok((select revised_at is not null from public.error_log where kind = 'mcq'), 'the entry is marked revised');

-- Practice MCQs feed the error log too.
select set_config('test.p', public.start_practice('X7', 10)::text, true);
select set_config('test.pos', (select position::text from public.attempt_items where attempt_id = current_setting('test.p')::uuid
  and question_id = 'a0000000-0000-0000-0000-000000000002'), true);
select is((select correct_index::int from public.answer_practice(current_setting('test.p')::uuid, current_setting('test.pos')::int, 0)), 1,
  'a wrong practice answer');
select is((select count(*)::int from public.error_log where attempt_id = current_setting('test.p')::uuid), 1,
  'is in the error log');

-- Another student sees none of it.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.my_error_log), 0, 'another student sees no error log entries');
select is((select count(*)::int from public.dquestion_review), 0, 'or model answers');
select throws_ok(format('select public.save_ticks(%L, 2, array[%L])', current_setting('test.f'), '0.0'), 'P0001',
  'attempt not found', 'or ticks someone else''s attempt');

select * from finish();
rollback;
