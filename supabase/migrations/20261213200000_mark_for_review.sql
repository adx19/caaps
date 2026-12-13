-- Mark for review, saved on the server so it survives a reload or another device.

create function public.mark_for_review(p_attempt uuid, p_position int, p_marked boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt public.attempts;
begin
  select * into v_attempt from public.attempts where id = p_attempt and user_id = (select auth.uid());
  if not found then
    raise exception 'attempt not found';
  end if;
  if v_attempt.submitted_at is not null or v_attempt.deadline_at <= now() then
    raise exception 'attempt is closed';
  end if;

  update public.attempt_items set marked_for_review = p_marked
  where attempt_id = p_attempt and position = p_position;
  if not found then
    raise exception 'no such question in this attempt';
  end if;
end;
$$;

revoke all on function public.mark_for_review(uuid, int, boolean) from public, anon;
grant execute on function public.mark_for_review(uuid, int, boolean) to authenticated;