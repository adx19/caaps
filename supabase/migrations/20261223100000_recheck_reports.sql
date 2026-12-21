-- The re-check pass (`pnpm recheck`) reports a question that a second checker now fails. It is a report with no
-- student, so it hides the question and pauses its named mocks exactly as a student report does, until
-- `pnpm review` approves or retires it.
alter table public.question_reports alter column user_id drop not null;
alter table public.question_reports drop constraint question_reports_reason_check;
alter table public.question_reports add constraint question_reports_reason_check
  check (reason in ('wrong_key', 'unclear', 'outdated_law', 'typo', 'other', 'recheck_failed'));
alter table public.question_reports add constraint question_reports_checker_check
  check ((user_id is null) = (reason = 'recheck_failed'));
