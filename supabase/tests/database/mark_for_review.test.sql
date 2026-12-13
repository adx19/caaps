begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('P6', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('P6.C01', 'P6', 'Preliminary', 'July, 2024');
insert into public.blueprints (id, paper, attempt, version, spec) values (9001, 'P6', 'JAN-2027', 1, '{"minutes": 54}');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind, applicable_from)
values ('a0000000-0000-0000-0000-000000000001', 'P6-T-Q1', 'P6', 'P6.C01', 'c', 'one', array['a','b','c','d'], 0, 'e', 1, 'easy', 'concept', 'JAN-2027');
insert into public.mocks (id, paper, blueprint_id, number, title) values ('b0000000-0000-0000-0000-000000000001', 'P6', 9001, 1, 'P6 Mock 1');
insert into public.mock_items (mock_id, position, question_id)
  values ('b0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select ok(set_config('test.a', public.start_attempt('b0000000-0000-0000-0000-000000000001')::text, true) is not null, 'attempt started');
select lives_ok($$ select public.mark_for_review(current_setting('test.a')::uuid, 1, true) $$, 'a question can be marked for review');
select is((select marked_for_review from public.attempt_items where position = 1), true, 'the mark is saved');
select lives_ok($$ select public.mark_for_review(current_setting('test.a')::uuid, 1, false) $$, 'and cleared');
select is((select marked_for_review from public.attempt_items where position = 1), false, 'the mark is cleared');
select throws_ok($$ select public.mark_for_review(current_setting('test.a')::uuid, 7, true) $$, 'P0001',
  'no such question in this attempt', 'a position outside the attempt is refused');

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select throws_ok($$ select public.mark_for_review(current_setting('test.a')::uuid, 1, true) $$, 'P0001',
  'attempt not found', 'another student cannot mark my attempt');

set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is(public.submit_attempt(current_setting('test.a')::uuid), 0, 'submitted');
select throws_ok($$ select public.mark_for_review(current_setting('test.a')::uuid, 1, true) $$, 'P0001',
  'attempt is closed', 'no marks after submit');

reset role;
set local role anon;
select throws_ok($$ select public.mark_for_review('00000000-0000-0000-0000-000000000000', 1, true) $$, '42501', null,
  'signed-out visitors cannot call it');

select * from finish();
rollback;