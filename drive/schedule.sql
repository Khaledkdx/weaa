-- Run once as postgres in the target project after deploying weaa-drive-sync.
-- The URL and trigger are kept in Vault. No credentials in cron.job.
do $check$
begin
  if (select count(*) from vault.secrets where name in ('weaa_drive_project_url', 'weaa_drive_trigger')) <> 2 then
    raise exception 'Configure Drive secrets in Vault first';
  end if;
end;
$check$;

select cron.schedule('weaa-drive-sync', '*/5 * * * *', $job$
do $sync$
declare
  project_url text;
  trigger_token text;
  inventory text;
  response_status integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('weaa-drive-sync')) then return; end if;
  select decrypted_secret into strict project_url from vault.decrypted_secrets where name = 'weaa_drive_project_url';
  select decrypted_secret into strict trigger_token from vault.decrypted_secrets where name = 'weaa_drive_trigger';
  if project_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co$' or trigger_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Drive configuration';
  end if;
  select coalesce(jsonb_agg(name), '[]'::jsonb)::text into inventory
    from storage.objects where bucket_id = 'join-attachments';
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '90000');
  select status into strict response_status
    from extensions.http(row(
      'POST', project_url || '/functions/v1/weaa-drive-sync',
      array[extensions.http_header('X-Weaa-Trigger', trigger_token)],
      'application/json', inventory
    )::extensions.http_request);
  if response_status is distinct from 200 then
    raise exception 'Drive sync failed (HTTP %)', response_status;
  end if;
end;
$sync$;
$job$);
