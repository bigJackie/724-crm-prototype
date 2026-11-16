create or replace function public.crm_save_record(
  p_collection_key text,
  p_record_key text,
  p_payload jsonb,
  p_expected_version bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  saved_version bigint;
  current_version bigint;
begin
  if p_expected_version is null or p_expected_version < 0 then
    raise exception 'p_expected_version must be zero or greater';
  end if;

  if p_expected_version = 0 then
    insert into public.crm_records (collection_key, record_key, payload, row_version)
    values (p_collection_key, p_record_key, p_payload, 1)
    on conflict (collection_key, record_key) do nothing
    returning row_version into saved_version;
  else
    update public.crm_records
       set payload = p_payload,
           row_version = row_version + 1,
           updated_at = now()
     where collection_key = p_collection_key
       and record_key = p_record_key
       and row_version = p_expected_version
    returning row_version into saved_version;
  end if;

  if saved_version is not null then
    return jsonb_build_object('ok', true, 'row_version', saved_version);
  end if;

  select row_version into current_version
    from public.crm_records
   where collection_key = p_collection_key
     and record_key = p_record_key;

  return jsonb_build_object('ok', false, 'row_version', current_version);
end;
$$;

revoke execute on function public.crm_save_record(text, text, jsonb, bigint) from public;
grant execute on function public.crm_save_record(text, text, jsonb, bigint) to anon, authenticated;
