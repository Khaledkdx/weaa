create extension if not exists pg_cron;
create extension if not exists http with schema extensions;

-- Configure the two named Vault secrets on the deployment target before enabling the job.
-- Use the Storage API so the backing files are deleted as well as their metadata.
select cron.schedule(
  'weekly-form-attachment-cleanup',
  '0 1 * * 0', -- Sundays at 01:00 UTC (04:00 in Saudi Arabia).
  $job$
  do $cleanup$
  declare
    project_url text;
    storage_key text;
    response_status integer;
  begin
    select decrypted_secret into strict project_url
      from vault.decrypted_secrets where name = 'weaa_attachment_cleanup_project_url';
    select decrypted_secret into strict storage_key
      from vault.decrypted_secrets where name = 'weaa_attachment_cleanup_api_key';

    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '30000');
    select status into strict response_status
      from extensions.http(row(
        'POST',
        project_url || '/storage/v1/bucket/join-attachments/empty',
        array[extensions.http_header('apikey', storage_key)],
        'application/json',
        '{}'
      )::extensions.http_request);

    if response_status not between 200 and 299 then
      raise exception 'Form attachment cleanup failed (HTTP %)', response_status;
    end if;
  end;
  $cleanup$;
  $job$
);

-- Require explicit setup on environments without the Vault secrets.
select cron.alter_job(
  jobid,
  active := (select count(*) = 2 from vault.secrets
             where name in ('weaa_attachment_cleanup_project_url', 'weaa_attachment_cleanup_api_key'))
)
from cron.job
where jobname = 'weekly-form-attachment-cleanup';
