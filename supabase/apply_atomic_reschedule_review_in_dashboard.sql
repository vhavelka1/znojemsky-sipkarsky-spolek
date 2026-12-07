create or replace function public.review_match_reschedule_request(
  p_request_id uuid,
  p_approve boolean,
  p_reviewer_id uuid,
  p_review_note text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match_id uuid;
  v_requested_scheduled_at timestamptz;
begin
  update public.match_reschedule_requests
  set status = case when p_approve then 'approved'::public.match_reschedule_request_status else 'rejected'::public.match_reschedule_request_status end,
      reviewed_by_user_id = p_reviewer_id,
      reviewed_at = now(),
      review_note = p_review_note
  where id = p_request_id and status = 'pending' and deleted_at is null
  returning match_id, requested_scheduled_at into v_match_id, v_requested_scheduled_at;

  if not found then return false; end if;

  if p_approve then
    update public.matches set scheduled_at = v_requested_scheduled_at
    where id = v_match_id and deleted_at is null;
    if not found then raise exception 'Zápas nebyl nalezen.'; end if;
  end if;
  return true;
end;
$$;

revoke all on function public.review_match_reschedule_request(uuid, boolean, uuid, text) from public, anon, authenticated;
grant execute on function public.review_match_reschedule_request(uuid, boolean, uuid, text) to service_role;
