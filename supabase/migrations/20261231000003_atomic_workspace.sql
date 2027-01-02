-- Install after 0001 and 0002. No data changes at installation.
create or replace function public.save_career_workspace(
  p_owner text, p_expected timestamptz, p_payload jsonb, p_rows jsonb
) returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  stamp timestamptz;
begin
  if p_expected is null then
    insert into public.os_career_workspaces(owner_key,payload) values (p_owner,p_payload)
      on conflict do nothing returning updated_at into stamp;
  else
    update public.os_career_workspaces set payload=p_payload
      where owner_key=p_owner and updated_at=p_expected
      returning updated_at into stamp;
  end if;
  if stamp is null then return null; end if;
  if stamp = p_expected then raise exception 'Retry transaction'; end if;

  delete from public.os_career_profiles where owner_key=p_owner;
  insert into public.os_career_profiles
    select * from jsonb_populate_recordset(null::public.os_career_profiles, jsonb_build_array(p_rows->'profileRow'));

  delete from public.os_career_evidence_items where owner_key=p_owner;
  insert into public.os_career_evidence_items
    select * from jsonb_populate_recordset(null::public.os_career_evidence_items, p_rows->'evidenceRows');

  delete from public.os_career_jobs where owner_key=p_owner;
  insert into public.os_career_jobs
    select * from jsonb_populate_recordset(null::public.os_career_jobs, p_rows->'jobRows');

  delete from public.os_career_application_events where owner_key=p_owner;
  insert into public.os_career_application_events
    select * from jsonb_populate_recordset(null::public.os_career_application_events, p_rows->'appEventRows');

  delete from public.os_career_review_time_logs where owner_key=p_owner;
  insert into public.os_career_review_time_logs
    select * from jsonb_populate_recordset(null::public.os_career_review_time_logs, p_rows->'timeLogRows');

  delete from public.os_career_trial_batches where owner_key=p_owner;
  insert into public.os_career_trial_batches
    select * from jsonb_populate_recordset(null::public.os_career_trial_batches, p_rows->'trialBatchRows');

  return stamp;
end;
$$;
revoke all on function public.save_career_workspace(text,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_career_workspace(text,timestamptz,jsonb,jsonb) to service_role;
