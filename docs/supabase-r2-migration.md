# Supabase records and private Cloudflare R2 attachments

The React application retains Supabase for CMS records, requests, administrator
authentication, and payments. New images and PDFs are stored in a private R2 bucket
through the existing Hostinger Node application. Website hosting stays on Hostinger.

## New Supabase organization and project

The organization **Weaa Platform** has been created:
<https://supabase.com/dashboard/org/xlvtctfubzszvwnyjfiz>.

Its production project is **Weaa Production** (`mtbwiyomxacciukkhyjv`, Frankfurt):
<https://supabase.com/dashboard/project/mtbwiyomxacciukkhyjv>.

A free project slot must be available before provisioning a production project.
Free-project limits are account-wide for organizations where the account is an
owner or administrator, not reset by creating another organization.

1. Use the existing `Weaa Production` project in this organization on the Free plan.
   The five repository migrations and administrator membership have already been
   provisioned and checked. Do not create another project or rerun applied SQL.
2. For subsequent schema changes, apply only migrations absent from its migration
   history, in filename order (for example with `supabase db push --remote=mtbwiyomxacciukkhyjv`).
3. In Auth, set the site URL to `https://www.weaa-sa.com`, allow any required
   redirect URLs, and disable public signups. Create the intended administrator.
4. Add that Auth user to the administrative allowlist using a privileged SQL session:

```sql
insert into public.admin_members (user_id)
select id from auth.users where email = 'YOUR_ADMIN_EMAIL'
on conflict (user_id) do update set active = true;
```

5. Verify admin login, anonymous request submission, and denial of request reads
   to anonymous users and signed-in users outside the allowlist.
6. Configure the existing payment Edge Functions and their secrets if payments are
   enabled. Update the Stripe webhook destination only after testing the new
   functions; changing the frontend URL alone does not move webhook traffic.

The R2 migration removes the public Supabase Storage upload policy. Historical
Storage metadata is retained, and authorized administrators retain read access.
Only create a fresh project after confirming how existing records will be recovered.

## Private R2 bucket

1. Authenticate to the intended Cloudflare account and enable R2 if necessary.
   Enabling a metered subscription/payment method requires the account owner's action.
2. Create `weaa-attachments` with Standard storage. Keep public access and the
   `r2.dev` public URL disabled. Do not publish identity or company documents.
3. Create object read/write credentials scoped to this bucket. Configure these
   **server-side environment variables** on the Hostinger Node app:

```text
R2_ACCOUNT_ID
R2_BUCKET_NAME=weaa-attachments
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
SITE_URL=https://www.weaa-sa.com
SUPABASE_URL=https://YOUR_NEW_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_NEW_PROJECT_PUBLIC_KEY
```

No service-role key or R2 secret is required in the browser. The server verifies
the Supabase user and that user's active `admin_members` membership before issuing
a download link. Links expire after 60 seconds. Uploads accept JPEG, PNG, or PDF up
to 5 MiB, validate their file signatures, require a matching Origin, and are rate
limited to 120 attempts per source socket address per ten minutes per Node process.
Deployments behind a shared proxy should use an additional edge rate limit; the
application deliberately does not trust arbitrary forwarded-IP headers.

Because bytes are uploaded through the Node server, no browser CORS rule or
public R2 bucket is needed. Configure the proxy/app upload limit to at least 5 MiB.

## React build and deployment

Use a private `frontend/.env.production` (already ignored by Git):

```text
VITE_SUPABASE_URL=https://YOUR_NEW_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_NEW_PROJECT_PUBLIC_KEY
VITE_ATTACHMENTS_PROVIDER=r2
```

Install root and frontend dependencies with `npm ci`. The root AWS SDK dependencies
are runtime dependencies and must be installed on Hostinger before starting the app.
Run server tests with `npm test`, then frontend tests and `npm run build` from
`frontend/`. Copy the contents of `frontend/dist/` into `site/` for production only
once both cloud services and their environment variables are configured.

For local Vite work, run `node --env-file=.env server.js` with `PORT=3008` and set
`SITE_URL` to Vite's actual browser origin. Vite proxies `/api/attachments` to this
server without rewriting Host. Alternatively use `WEAA_PREVIEW=1` to serve a built
frontend from the Node server and use that server's origin as `SITE_URL`.

Keep the existing production deployment until an end-to-end check confirms:

- A real submission stores a record in the new Supabase project and an object in R2.
- Retrying a failed database insert reuses the already uploaded objects.
- An administrator can open that object using a short-lived signed URL.
- A normal user and an anonymous visitor cannot obtain a download link.
- CMS edits, existing external courier/service integrations, and enabled payments work.

## Existing records and attachments

The old project must not be deleted. Requests and CMS content need a verified
export/import before replacing their production connection if they are to be retained.
Old Supabase file references remain compatible with the legacy reader only while
the configured Supabase project actually contains the historical objects. Changing
projects does not copy objects or grant access to files in the original project.

New references have the `r2:` prefix. When recovering old objects, copy and verify
them into R2 first, then update matching request references to `r2:OBJECT_KEY`.
Never rewrite references for files that have not been copied successfully.
Never delete rows directly from `storage.objects` to free storage: that only
removes metadata and can leave the physical files orphaned.

With `VITE_ATTACHMENTS_PROVIDER=r2`, an R2 configuration failure returns an explicit
upload error. It never silently falls back to storing new files in Supabase.
The legacy upload mode exists only for an intentional rollback to a deployment and
database policy set that still support Supabase Storage uploads.
