begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture: two students; one mock of three questions in two units of one chapter, one question retired.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X6', 'Test paper', 2);
insert into public.topics (code, paper, parent_code, title, edition) values
  ('X6.C01', 'X6', null, 'Chapter one', 'July, 2024');
insert into public.topics (code, paper, parent_code, title, edition) values
  ('X6.C01.1', 'X6', 'X6.C01', 'Unit one', 'July, 2024'),
  ('X6.C01.2', 'X6', 'X6.C01', 'Unit two', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec) values (9001, 'X6', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from, status)
values
  ('a0000000-0000-0000-0000-000000000001', 'X6-T-Q1', 'X6', 'X6.C01.1', 'c', 'one', array['a','b','c','d'], 0, 'w', 1, 'easy', 'concept', 'JAN-2027', 'unreviewed'),
  ('a0000000-0000-0000-0000-000000000002', 'X6-T-Q2', 'X6', 'X6.C01.2', 'c', 'two', array['a','b','c','d'], 1, 'w', 2, 'easy', 'concept', 'JAN-2027', 'unreviewed'),
  ('a0000000-0000-0000-0000-000000000003', 'X6-T-Q3', 'X6', 'X6.C01.1', 'c', 'three', array['a','b','c','d'], 2, 'w', 1, 'easy', 'concept', 'JAN-2027', 'retired');
insert into public.mocks (id, paper, blueprint_id, number, title) values
  ('b0000000-0000-0000-0000-000000000001', 'X6', 9001, 1, 'X6 Mock 1');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000001', 3, 'a0000000-0000-0000-0000-000000000003');

-- Student one: Q1 right, Q2 wrong, Q3 (retired) answered; submitted at 19:00 UTC = 00:30 IST next day.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select set_config('test.a1', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true);
select public.save_answer(current_setting('test.a1')::uuid, 1, 0);
select public.save_answer(current_setting('test.a1')::uuid, 2, 0);
select public.save_answer(current_setting('test.a1')::uuid, 3, 0);
select public.submit_attempt(current_setting('test.a1')::uuid);
reset role;
update public.attempts set started_at = '2026-12-13 18:30:00+00', submitted_at = '2026-12-13 19:00:00+00',
  deadline_at = '2026-12-13 19:24:00+00' where id = current_setting('test.a1')::uuid;
-- An open attempt of student one does not count.
insert into public.attempts (user_id, mode, mock_id, paper, deadline_at, max_score)
  values ('11111111-1111-1111-1111-111111111111', 'mock', 'b0000000-0000-0000-0000-000000000001', 'X6', now() + interval '1 hour', 4);

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select results_eq(
  $$ select paper, mock_title, day_ist, score, max_score, answered, correct, seconds from public.my_attempts $$,
  $$ values ('X6', 'X6 Mock 1', date '2026-12-14', 2, 4, 2, 1, 1800) $$,
  'my_attempts: one row per submitted mock, IST day, retired question left out of answered and correct');
select results_eq(
  $$ select paper, chapter, title, answered, correct from public.my_chapter_accuracy where paper = 'X6' $$,
  $$ values ('X6', 'X6.C01', 'Chapter one', 2, 1) $$,
  'my_chapter_accuracy: units roll up to their chapter, retired questions left out');

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.my_attempts), 0, 'another student sees none of it');
select is((select count(*)::int from public.my_chapter_accuracy), 0, 'nor any chapter accuracy');
reset role;

set local role anon;
select throws_ok($$ select * from public.my_attempts $$, '42501', null, 'signed-out visitors cannot read my_attempts');
select throws_ok($$ select * from public.my_chapter_accuracy $$, '42501', null, 'nor my_chapter_accuracy');

select * from finish();
rollback;
