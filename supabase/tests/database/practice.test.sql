begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): paper X6 with one case of 3 questions and 9 standalone questions
-- (one retired, one hidden by a report), so 10 usable questions in 8 units.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Preliminary', 'July, 2024');
insert into public.cases (id, local_id, paper, scenario)
  values ('c0000000-0000-0000-0000-000000000001', 'X6-T-C1', 'X6', 'A case.');
insert into public.questions
  (id, local_id, paper, case_id, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from, status)
select ('a0000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'X6-T-Q' || i, 'X6',
  case when i <= 3 then 'c0000000-0000-0000-0000-000000000001'::uuid end,
  'X6.C01', 'c', 'stem ' || i, array['a','b','c','d'], i % 4, 'why ' || i, 1 + (i % 2), 'easy', 'concept', 'JAN-2027',
  case when i = 11 then 'retired' else 'unreviewed' end
from generate_series(1, 12) i;
insert into public.question_reports (question_id, user_id, reason)
  values ('a0000000-0000-0000-0000-000000000012', '22222222-2222-2222-2222-222222222222', 'typo');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select throws_ok($$ select public.start_practice('X6', 7) $$, 'P0001', 'count must be 10, 25 or 50',
  'only 10, 25 or 50 questions');
select throws_ok($$ select public.start_practice('P9', 10) $$, 'P0001', 'no questions to practise',
  'a paper with no questions is refused');

select ok(set_config('test.p1', public.start_practice('X6', 10)::text, true) is not null, 'student one starts practice');
select is((select mode from public.attempts where id = current_setting('test.p1')::uuid), 'practice', 'it is a practice attempt');
select is((select count(*)::int from public.attempt_items where attempt_id = current_setting('test.p1')::uuid), 10,
  '10 questions drawn');
select is((select count(*)::int from public.attempt_items ai where attempt_id = current_setting('test.p1')::uuid
  and ai.question_id in ('a0000000-0000-0000-0000-000000000011', 'a0000000-0000-0000-0000-000000000012')), 0,
  'retired and hidden questions are never drawn');
select is(
  (select max(position) - min(position) from public.attempt_items ai
   join public.student_questions q on q.id = ai.question_id
   where ai.attempt_id = current_setting('test.p1')::uuid and q.case_id is not null), 2::smallint,
  'the whole case is drawn, its questions next to each other');
select is((select count(*)::int from public.student_questions where id in
  (select question_id from public.attempt_items where attempt_id = current_setting('test.p1')::uuid)), 10,
  'the student can read the drawn stems and options');

-- No key or explanation leaves the database before an answer is saved.
select is((select count(*)::int from public.practice_review), 0, 'no key or explanation before answering');
select is((select count(*)::int from public.student_review), 0, 'the mock review shows nothing for practice');
select throws_ok(format('select public.submit_attempt(%L)', current_setting('test.p1')), 'P0001', 'not a mock',
  'practice cannot be submitted (that would open every key)');
select throws_ok(format('select public.save_answer(%L, 1, 0)', current_setting('test.p1')), 'P0001', 'not a mock',
  'mock answers cannot be saved into practice');
select throws_ok(format('select public.report_question(%L, 1, %L, null)', current_setting('test.p1'), 'typo'), 'P0001',
  'answer the question first', 'reporting waits for the answer');

select set_config('test.q1', (select question_id::text from public.attempt_items
  where attempt_id = current_setting('test.p1')::uuid and position = 1), true);
-- Fixture question i has key i % 4 and explanation 'why i'; i is the end of its stem.
select set_config('test.i', (select substr(stem, 6) from public.student_questions
  where id = current_setting('test.q1')::uuid), true);
select results_eq(
  format('select correct_index::int, explanation from public.answer_practice(%L, 1, 0)', current_setting('test.p1')),
  format($$ values (%s %% 4, 'why %s') $$, current_setting('test.i'), current_setting('test.i')),
  'answering returns that question''s key and explanation');
reset role;
select results_eq(
  format($$ select chosen::int, correct, marks, answered_at is not null from public.attempt_items
     where attempt_id = %L and position = 1 $$, current_setting('test.p1')),
  format($$ select 0, correct_index = 0, case when correct_index = 0 then marks::int else 0 end, true
     from public.questions where id = %L $$, current_setting('test.q1')),
  'the answer is saved and marked');
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select results_eq($$ select position::int from public.practice_review $$, $$ values (1) $$,
  'only the answered question is revealed');
select results_eq(
  format('select chosen::int from public.answer_practice(%L, 1, 3)', current_setting('test.p1')), $$ values (0) $$,
  'the first answer stands; answering again only shows it again');
select throws_ok(format('select public.answer_practice(%L, 99, 0)', current_setting('test.p1')), 'P0001',
  'no such question in this attempt', 'a position outside the attempt is refused');
select throws_ok(format('select public.answer_practice(%L, 2, 4)', current_setting('test.p1')), '23514', null,
  'an option outside 0-3 is refused');
select is(public.report_question(current_setting('test.p1')::uuid, 1, 'unclear', null), true,
  'an answered practice question can be reported');

-- Practice stays out of the ledger and topic accuracy.
select is((select count(*)::int from public.my_attempts), 0, 'practice is not in Your ledger');
select is((select count(*)::int from public.my_chapter_accuracy), 0, 'practice is not in topic accuracy');

-- Questions repeat across sessions: two sessions of 10 from 10 usable questions.
select ok(public.start_practice('X6', 10) <> current_setting('test.p1')::uuid, 'a second session is a new attempt');

-- Another student sees nothing of student one's practice.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.practice_review), 0, 'another student sees no practice keys');
select throws_ok(format('select public.answer_practice(%L, 2, 0)', current_setting('test.p1')), 'P0001',
  'attempt not found', 'another student cannot answer in someone else''s practice');

set local role anon;
select throws_ok($$ select public.start_practice('X6', 10) $$, '42501', null, 'signed-out visitors cannot practise');
select throws_ok($$ select * from public.practice_review $$, '42501', null, 'signed-out visitors cannot read practice keys');
reset role;

select * from finish();
rollback;
