-- Local stack only: the Supabase CLI runs this after migrations on `supabase start` (new database)
-- and `supabase db reset`; `supabase db push` never sends it to the hosted project.
-- Browser and database tests use paper codes X1-X9, which no ICAI paper uses, so test papers never
-- share a code with a real one. The hosted project keeps the P1-P6 check from the first migration.
alter table public.papers
  drop constraint papers_code_check,
  add constraint papers_code_check check (code ~ '^(P[1-6]|X[1-9])$');
alter table public.topics
  drop constraint topics_code_check,
  add constraint topics_code_check check (code ~ '^(P[1-6]|X[1-9])\.C\d{2}(\.\d+)?$');
