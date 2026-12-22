-- Run just before a backup's data.sql, on a database the migrations have just built (see README, Backups):
-- empties the tables the dump fills, including rows the migrations seed, so its inserts do not collide.
do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('truncate table %I.%I cascade', t.schemaname, t.tablename);
  end loop;
end $$;
truncate auth.users cascade;
