-- The three Group I papers exist from the start, so the home and papers pages always list them
-- ("Being prepared" until mocks are loaded). `pnpm load` upserts the same rows.
insert into public.papers (code, name, group_no) values
  ('P1', 'Advanced Accounting', 1),
  ('P2', 'Corporate and Other Laws', 1),
  ('P3', 'Taxation', 1)
on conflict (code) do nothing;
