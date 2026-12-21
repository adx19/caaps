begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): paper X7 (14 questions, so any draw order fills a set of 10), a live mock of 3 questions (one a calculation with its working in gen_meta),
-- one case of 3 questions and 5 standalone questions for practice.
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 's1@example.com');
insert into public.papers (code, name, group_no) values ('X7', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X7.C01', 'X7', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9101, 'X7', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.cases (id, local_id, paper, scenario)
  values ('c0000000-0000-0000-0000-000000000001', 'X7-T-C1', 'X7', 'A case.');
insert into public.questions
  (id, local_id, paper, case_id, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind,
   applicable_from, gen_meta)
select ('a0000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'X7-T-Q' || i, 'X7',
  case when i between 4 and 6 then 'c0000000-0000-0000-0000-000000000001'::uuid end,
  'X7.C01', 'c', 'stem ' || i, array['a','b','c','d'], 0, 'why ' || i, 1, 'easy',
  case when i = 1 then 'calculation' else 'concept' end, 'JAN-2027',
  case when i = 1 then '{"calc": {"inputs": {"fee": 1000, "directors": 15}, "steps": [{"name": "total_fee", "expr": "fee * directors"}], "answer": "total_fee", "unit": "INR", "tolerance": 0.5}}'::jsonb
       else '{}'::jsonb end
from generate_series(1, 14) i;
insert into public.mocks (id, paper, blueprint_id, number, title)
  values ('b0000000-0000-0000-0000-000000000001', 'X7', 9101, 1, 'X7 Mock 1');
insert into public.mock_items (mock_id, position, question_id)
select 'b0000000-0000-0000-0000-000000000001', i, ('a0000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid
from generate_series(1, 3) i;

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

-- Timer choice: 54 minutes (exam pace) or 180 minutes (relaxed); nothing else.
select throws_ok($$ select public.start_attempt('b0000000-0000-0000-0000-000000000001', 90) $$, 'P0001',
  'minutes must be 54 or 180', 'only 54 or 180 minutes');
select ok(set_config('test.a', public.start_attempt('b0000000-0000-0000-0000-000000000001', 180)::text, true) is not null,
  'a relaxed mock starts');
select is((select round(extract(epoch from deadline_at - started_at) / 60)::int from public.attempts
  where id = current_setting('test.a')::uuid), 180, 'the relaxed mock has 180 minutes');
select is(public.start_attempt('b0000000-0000-0000-0000-000000000001', 54), current_setting('test.a')::uuid,
  'an open attempt resumes with the minutes it started with');
select is((select round(extract(epoch from deadline_at - started_at) / 60)::int from public.attempts
  where id = current_setting('test.a')::uuid), 180, 'resuming keeps 180 minutes');
select ok(public.start_attempt('b0000000-0000-0000-0000-000000000001') = current_setting('test.a')::uuid,
  'start_attempt without minutes still works (54 by default)');

-- Workings: the calc of a calculation question, only once the key may be shown.
select is((select count(*)::int from public.student_review), 0, 'no key or working before submitting');
select is(public.submit_attempt(current_setting('test.a')::uuid), 0, 'submitted with no answers');
select is((select calc -> 'steps' -> 0 ->> 'name' from public.student_review where position = 1), 'total_fee',
  'the results review gives the working of the calculation question');
select is((select calc from public.student_review where position = 2), null, 'a concept question has no working');

-- Practice: case scenarios only.
select ok(set_config('test.p', public.start_practice('X7', 10, true)::text, true) is not null,
  'a case-only practice set starts');
select is((select count(*)::int from public.attempt_items ai join public.student_questions q on q.id = ai.question_id
  where ai.attempt_id = current_setting('test.p')::uuid and q.case_id is null), 0, 'it holds case questions only');
select is((select count(*)::int from public.attempt_items where attempt_id = current_setting('test.p')::uuid), 3,
  'the whole case is drawn');
select ok(set_config('test.p2', public.start_practice('X7', 10)::text, true) is not null,
  'start_practice without the case option still works');
select is((select count(*)::int from public.attempt_items where attempt_id = current_setting('test.p2')::uuid), 10,
  'a mixed set draws 10');

-- The practice answer and its reload give the working too (a set of 25 holds all 14, question 1 included).
select set_config('test.p2', public.start_practice('X7', 25)::text, true);
select set_config('test.pos', (select ai.position::text from public.attempt_items ai
  where ai.attempt_id = current_setting('test.p2')::uuid and ai.question_id = 'a0000000-0000-0000-0000-000000000001'), true);
select is(
  (select calc ->> 'answer' from public.answer_practice(current_setting('test.p2')::uuid, current_setting('test.pos')::int, 1)),
  'total_fee', 'answering a calculation question returns its working');
select is((select calc ->> 'unit' from public.practice_review where position = current_setting('test.pos')::int
  and attempt_id = current_setting('test.p2')::uuid), 'INR', 'the reload gives the working too');
reset role;

-- A paper with no cases refuses a case-only set.
insert into public.papers (code, name, group_no) values ('X6', 'Test paper 2', 2);
insert into public.topics (code, paper, title, edition) values ('X6.C01', 'X6', 'Preliminary', 'July, 2024');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values ('a0000000-0000-0000-0000-000000000099', 'X6-T-Q1', 'X6', 'X6.C01', 'c', 'one', array['a','b','c','d'], 0, 'e', 1,
  'easy', 'concept', 'JAN-2027');
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select throws_ok($$ select public.start_practice('X6', 10, true) $$, 'P0001', 'no case scenarios to practise',
  'no cases, no case-only set');

select * from finish();
rollback;
