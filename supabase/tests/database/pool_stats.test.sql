begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture: paper X7 with 5 live questions and 1 retired; student 1 has seen 3 of them, student 2 one.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 's1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 's2@example.com');
insert into public.papers (code, name, group_no) values ('X7', 'Test paper', 2);
insert into public.topics (code, paper, title, edition) values ('X7.C01', 'X7', 'Preliminary', 'July, 2024');
insert into public.questions
  (id, local_id, paper, topic_code, concept, stem, options, correct_index, explanation, marks, difficulty, kind,
   applicable_from, status)
select ('a0000000-0000-0000-0000-00000000000' || i)::uuid, 'X7-T-Q' || i, 'X7', 'X7.C01', 'c', 's', array['a','b','c','d'],
  0, 'why', 1, 'easy', 'concept', 'JAN-2027', case when i = 6 then 'retired' else 'unreviewed' end
from generate_series(1, 6) i;
insert into public.attempts (id, user_id, mode, paper, max_score) values
  ('e0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'practice', 'X7', 3),
  ('e0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'practice', 'X7', 2),
  ('e0000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'practice', 'X7', 1);
insert into public.attempt_items (attempt_id, position, question_id) values
  ('e0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000001', 2, 'a0000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000002', 1, 'a0000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000002', 2, 'a0000000-0000-0000-0000-000000000003'),
  ('e0000000-0000-0000-0000-000000000003', 1, 'a0000000-0000-0000-0000-000000000001');

-- Descriptive: 3 live (1 retired); student 2 has seen 2 of them.
insert into public.dquestions (id, local_id, paper, topic_code, concept, marks, difficulty, stem, parts, applicable_from, status)
select ('d0000000-0000-0000-0000-00000000000' || i)::uuid, 'X7-D-Q' || i, 'X7', 'X7.C01', 'c', 5, 'easy', 'write',
  '[]'::jsonb, 'JAN-2027', case when i = 4 then 'retired' else 'unreviewed' end
from generate_series(1, 4) i;
insert into public.attempt_ditems (attempt_id, position, dquestion_id) values
  ('e0000000-0000-0000-0000-000000000003', 1, 'd0000000-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000003', 2, 'd0000000-0000-0000-0000-000000000002');

set local role service_role;
select is((select dlive from public.pool_stats() where paper = 'X7'), 3, 'live descriptive questions');
select is((select dmax_seen from public.pool_stats() where paper = 'X7'), 2, 'the most descriptive questions one student has seen');
select is((select live from public.pool_stats() where paper = 'X7'), 5, 'live questions, retired left out');
select is((select max_seen from public.pool_stats() where paper = 'X7'), 3,
  'the most any one student has seen, each question once');
reset role;

set local role authenticated;
select throws_ok($$ select * from public.pool_stats() $$, '42501', null, 'students cannot read pool stats');
reset role;

select * from finish();
rollback;
