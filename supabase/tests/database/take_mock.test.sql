begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture (as postgres): paper X7 with 20 one-mark (Q1-Q3 a case) and 10 two-mark questions, Q30 retired;
-- named Mock 1 (MCQs only) and Mock 2 (with Part II); two descriptive questions; a second paper X6.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X7', 'Test paper', 2), ('X6', 'Other paper', 2);
insert into public.topics (code, paper, title, edition) values
  ('X7.C01', 'X7', 'Preliminary', 'July, 2024'), ('X6.C01', 'X6', 'Other', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec)
  values (9201, 'X7', 'JAN-2027', 1, '{"minutes": 23}');
insert into public.cases (id, local_id, paper, scenario)
  values ('c0000000-0000-0000-0000-000000000001', 'X7-T-C1', 'X7', 'A case.');
insert into public.questions
  (id, local_id, paper, case_id, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind,
   applicable_from, status)
select ('a0000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'X7-T-Q' || i, 'X7',
  case when i <= 3 then 'c0000000-0000-0000-0000-000000000001'::uuid end,
  'X7.C01', 'c', 'stem ' || i, array['a','b','c','d'], 0, 'why', case when i <= 20 then 1 else 2 end, 'easy',
  'concept', 'JAN-2027', case when i = 30 then 'retired' else 'unreviewed' end
from generate_series(1, 31) i;
update public.questions set paper = 'X6', topic_code = 'X6.C01'
  where id = 'a0000000-0000-0000-0000-000000000031';
insert into public.dquestions (id, local_id, paper, topic_code, concept, marks, difficulty, stem, parts, applicable_from)
select ('d0000000-0000-0000-0000-00000000000' || i)::uuid, 'X7-D-Q' || i, 'X7', 'X7.C01', 'c', 7, 'easy', 'write',
  '[]'::jsonb, 'JAN-2027'
from generate_series(1, 2) i;
insert into public.mocks (id, paper, blueprint_id, number, title) values
  ('b0000000-0000-0000-0000-000000000001', 'X7', 9201, 1, 'X7 Mock 1'),
  ('b0000000-0000-0000-0000-000000000002', 'X7', 9201, 2, 'X7 Mock 2');
insert into public.mock_items (mock_id, position, question_id) values
  ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000010'),
  ('b0000000-0000-0000-0000-000000000002', 1, 'a0000000-0000-0000-0000-000000000011');
insert into public.mock_ditems (mock_id, position, dquestion_id, question_no, label) values
  ('b0000000-0000-0000-0000-000000000002', 1, 'd0000000-0000-0000-0000-000000000001', 1, '(a)');

-- A valid own mock: the case (Q1-Q3), Q4-Q16 and Q21-Q27 (16 x 1 + 7 x 2).
create function pg_temp.valid() returns uuid[] language sql as $$
  select array_agg(('a0000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid order by i)
  from generate_series(1, 27) i where i <= 16 or i >= 21;
$$;
create function pg_temp.with_q(p_drop int, p_add int) returns uuid[] language sql as $$
  select array_remove(pg_temp.valid(), ('a0000000-0000-0000-0000-0000000000' || lpad(p_drop::text, 2, '0'))::uuid)
    || ('a0000000-0000-0000-0000-0000000000' || lpad(p_add::text, 2, '0'))::uuid;
$$;
grant execute on function pg_temp.valid() to authenticated;
grant execute on function pg_temp.with_q(int, int) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

-- Named mocks first, in order, same for everyone; an open attempt resumes.
select ok(set_config('test.a1', public.take_mock('X7', 23)::text, true) is not null, 'Take mock starts a mock');
select is((select mock_id from public.attempts where id = current_setting('test.a1')::uuid),
  'b0000000-0000-0000-0000-000000000001'::uuid, 'the first is named Mock 1');
select is(public.take_mock('X7', 180), current_setting('test.a1')::uuid, 'an open mock attempt resumes');
select is(public.submit_attempt(current_setting('test.a1')::uuid), 0, 'Mock 1 submitted');
select set_config('test.a2', public.take_mock('X7', 23)::text, true);
select is((select mock_id from public.attempts where id = current_setting('test.a2')::uuid),
  'b0000000-0000-0000-0000-000000000002'::uuid, 'then named Mock 2');
select public.submit_attempt((select id from public.attempts where mock_id = 'b0000000-0000-0000-0000-000000000002'));
select is(public.take_mock('X7', 23), null, 'with every named mock taken, the app has to build one');

-- The app's mock is checked before it is saved.
select throws_ok($$ select public.start_own_mock('X7', 23, false, (pg_temp.valid())[1:22]) $$, 'P0001',
  'a mock has 23 different questions', 'too few questions');
select throws_ok($$ select public.start_own_mock('X7', 23, false, pg_temp.with_q(4, 28)) $$, 'P0001',
  'a mock has 16 one-mark and 7 two-mark questions', 'wrong marks mix');
select throws_ok($$ select public.start_own_mock('X7', 23, false, pg_temp.with_q(1, 17)) $$, 'P0001',
  'a mock holds whole case scenarios only', 'part of a case');
select throws_ok($$ select public.start_own_mock('X7', 23, false, pg_temp.with_q(27, 30)) $$, 'P0001',
  'a question in this mock is not available', 'a retired question');
select throws_ok($$ select public.start_own_mock('X7', 23, false, pg_temp.with_q(27, 31)) $$, 'P0001',
  'a question in this mock is not available', 'a question of another paper');
select throws_ok($$ select public.start_own_mock('X7', 90, false, pg_temp.valid()) $$, 'P0001',
  'minutes must be 23 or 180', 'only 23 or 180 minutes');

select ok(set_config('test.a3', public.start_own_mock('X7', 23, false, pg_temp.valid())::text, true) is not null,
  'a valid own mock starts');
select is((select title from public.mocks m join public.attempts a on a.mock_id = m.id
  where a.id = current_setting('test.a3')::uuid), 'X7 Mock 3', 'it is labelled Mock 3 for this student');
select is((select count(*)::int from public.attempt_items where attempt_id = current_setting('test.a3')::uuid), 23,
  'it holds 23 questions');
select is((select max_score from public.attempts where id = current_setting('test.a3')::uuid), 30, '30 marks');
select is(public.start_own_mock('X7', 23, false, pg_temp.valid()), current_setting('test.a3')::uuid,
  'a second click resumes instead of building another');
select public.submit_attempt(current_setting('test.a3')::uuid);
select set_config('test.a4', public.start_own_mock('X7', 23, false, pg_temp.valid())::text, true);
select is((select title from public.mocks m join public.attempts a on a.mock_id = m.id
  where a.id = current_setting('test.a4')::uuid), 'X7 Mock 4', 'the next one is Mock 4');

-- Seen questions are marked for the app (Mock 1 held Q10; Q30 retired and Q31 of X6 are not in the pool).
select is((select count(*)::int from public.mock_pool where paper = 'X7'), 29, 'the pool has every live question');
select ok((select seen from public.mock_pool where id = 'a0000000-0000-0000-0000-000000000010'), 'a taken question is seen');
select ok(not (select seen from public.mock_pool where id = 'a0000000-0000-0000-0000-000000000020'),
  'an untaken question is not seen');
select is((select count(*)::int from public.dmock_pool where paper = 'X7'), 2, 'the Part II pool');

-- Own mocks are private; counts on the home page are named mocks only.
reset role;
select is((select ready from public.paper_mock_counts where paper = 'X7'), 2, 'only named mocks are counted');
set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.mocks where paper = 'X7'), 2, 'another student sees only the named mocks');

-- A full paper serves the next named mock with Part II; the app's list waits while a named mock is untaken.
select set_config('test.b2', public.take_mock('X7', 23, true)::text, true);
select is((select mock_id from public.attempts where id = current_setting('test.b2')::uuid),
  'b0000000-0000-0000-0000-000000000002'::uuid, 'the full paper is named Mock 2, the first with Part II');
select ok((select part2 from public.attempts where mock_id = 'b0000000-0000-0000-0000-000000000002'
  and user_id = '22222222-2222-2222-2222-222222222222'), 'as a full paper');
select public.submit_attempt((select id from public.attempts where mock_id = 'b0000000-0000-0000-0000-000000000002'
  and user_id = '22222222-2222-2222-2222-222222222222'));
select set_config('test.b1', public.start_own_mock('X7', 23, false, pg_temp.valid())::text, true);
select is((select mock_id from public.attempts where id = current_setting('test.b1')::uuid),
  'b0000000-0000-0000-0000-000000000001'::uuid, 'named Mock 1 is still served before an own mock');
select public.submit_attempt((select id from public.attempts where mock_id = 'b0000000-0000-0000-0000-000000000001'
  and user_id = '22222222-2222-2222-2222-222222222222'));
select throws_ok($$ select public.start_own_mock('X7', 180, true, pg_temp.valid()) $$, 'P0001',
  'a full paper needs Part II', 'a full own mock needs Part II');
select ok(set_config('test.f', public.start_own_mock('X7', 180, true, pg_temp.valid(),
  '[{"id": "d0000000-0000-0000-0000-000000000001", "question_no": 1, "label": "(a)"},
    {"id": "d0000000-0000-0000-0000-000000000002", "question_no": 1, "label": "(b)"}]')::text, true) is not null,
  'a full own mock starts');
select is((select count(*)::int from public.attempt_ditems where attempt_id = current_setting('test.f')::uuid), 2,
  'with its Part II');
select is((select title from public.mocks m join public.attempts a on a.mock_id = m.id
  where a.id = current_setting('test.f')::uuid), 'X7 Mock 3', 'numbered per student');
reset role;

-- A later named mock can still take a number a student's own mock uses.
select lives_ok($$ insert into public.mocks (id, paper, blueprint_id, number, title)
  values ('b0000000-0000-0000-0000-000000000003', 'X7', 9201, 3, 'X7 Mock 3') $$,
  'a named Mock 3 loads next to students'' own Mock 3');
insert into public.mock_items (mock_id, position, question_id)
  values ('b0000000-0000-0000-0000-000000000003', 1, 'a0000000-0000-0000-0000-000000000012');

-- ...but each student sees their mocks numbered in the order they took them, never one number twice.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select public.submit_attempt(current_setting('test.a4')::uuid);
select set_config('test.n3', public.take_mock('X7', 23)::text, true);
select is((select mock_id from public.attempts where id = current_setting('test.n3')::uuid),
  'b0000000-0000-0000-0000-000000000003'::uuid, 'the new named Mock 3 is served next');
-- One test transaction gives every attempt the same now(): spread the start times in the order they were taken
-- (student one: Mock 1, Mock 2, own 3, own 4, named Mock 3; student two: Mock 2, Mock 1, own).
reset role;
update public.attempts a set started_at = a.started_at + make_interval(mins => case
    when a.user_id = '11111111-1111-1111-1111-111111111111' then
      case when m.owner is null then (array[1, 2, 5])[m.number] else m.number end
    else case when m.owner is null then 3 - m.number else 3 end
  end)
from public.mocks m where m.id = a.mock_id and a.mode = 'mock';
set local role authenticated;
select is((select title from public.my_mock_labels where mock_id = 'b0000000-0000-0000-0000-000000000003'),
  'X7 Mock 5', 'to this student it is Mock 5, after their own Mocks 3 and 4');
select is((select array_agg(number order by number) from public.my_mock_labels where paper = 'X7'),
  array[1, 2, 3, 4, 5], 'five mocks, five different numbers');
select public.submit_attempt(current_setting('test.n3')::uuid);
select is((select mock_title from public.my_attempts where attempt_id = current_setting('test.n3')::uuid),
  'X7 Mock 5', 'Your ledger shows the same number');

-- Student two took named Mock 2 first (as a full paper), then Mock 1: in their order, Mock 1 and Mock 2.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select title from public.my_mock_labels where mock_id = 'b0000000-0000-0000-0000-000000000002'),
  'X7 Mock 1', 'the first mock a student took is their Mock 1');
select is((select title from public.my_mock_labels where mock_id = 'b0000000-0000-0000-0000-000000000001'),
  'X7 Mock 2', 'the second is their Mock 2');
select is((select count(*)::int from public.my_mock_labels), 3, 'only their own mocks are numbered');
reset role;

select * from finish();
rollback;
