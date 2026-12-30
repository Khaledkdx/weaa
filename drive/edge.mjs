import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import clients from './clients.cjs';
import archive from './archive.cjs';

export async function handle(request, env, run = archive.synchronize) {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const supplied = request.headers.get('x-weaa-trigger') || '';
  if (!/^[a-f0-9]{64}$/.test(env.WEAA_DRIVE_TRIGGER) || !/^[a-f0-9]{64}$/.test(supplied) ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(env.WEAA_DRIVE_TRIGGER))) {
    return new Response(null, { status: 403 });
  }
  const paths = await request.json().catch(() => null);
  if (!Array.isArray(paths) || !paths.every(p => typeof p === 'string')) return new Response(null, { status: 400 });
  try {
    const available = new Set(paths);
    const source = clients.sourceClient({ ...env, WEAA_DRIVE_SUPABASE_KEY: env.SUPABASE_SERVICE_ROLE_KEY });
    source.has = path => available.has(path);
    const { count, linked, missing, changed } = await run(source, await clients.driveClient(env));
    return Response.json({ count, linked, missing, changed });
  } catch (error) {
    const code = /^(?:drive|read|authorization|download):\d{3}$|^(?:private-folder|duplicate|folder-moved|workbook-conflict)$/.test(error.message)
      ? error.message : 'sync-failed';
    return Response.json({ code }, { status: 502 });
  }
}

if (typeof Deno !== 'undefined') {
  const env = Object.fromEntries(['WEAA_GOOGLE_CLIENT_ID', 'WEAA_GOOGLE_CLIENT_SECRET', 'WEAA_GOOGLE_REFRESH_TOKEN',
    'WEAA_DRIVE_TRIGGER', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].map(key => [key, Deno.env.get(key)]));
  Deno.serve(request => handle(request, env));
}
