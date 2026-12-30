const { synchronize } = require('./archive.cjs');
const { sourceClient, driveClient } = require('./clients.cjs');

async function isAdmin(env, token, fetcher) {
  if (!/^Bearer [\w.-]+$/.test(token || '') || !env.SUPABASE_ANON_KEY || !env.SUPABASE_URL) return false;
  const base = new URL(env.SUPABASE_URL);
  if (base.protocol !== 'https:') return false;
  async function read(path) {
    const res = await fetcher(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: token } });
    return res.ok ? res.json() : null;
  }
  const user = await read('/auth/v1/user');
  if (!user?.id) return false;
  const members = await read('/rest/v1/admin_members?select=user_id,active&user_id=eq.' + encodeURIComponent(user.id));
  return Array.isArray(members) && members.some(member => member.user_id === user.id && member.active === true);
}

function createArchive(env = process.env, fetcher = fetch, sync = synchronize) {
  const enabled = env.WEAA_DRIVE_SYNC === '1';
  const configured = enabled && ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEAA_DRIVE_SUPABASE_KEY',
    'WEAA_GOOGLE_CLIENT_ID', 'WEAA_GOOGLE_CLIENT_SECRET', 'WEAA_GOOGLE_REFRESH_TOKEN'].every(key => !!env[key]);
  let running = false, last = {}, failure = '';
  async function run() {
    if (!configured || running) return;
    running = true;
    failure = '';
    try {
      const result = await sync(sourceClient(env, fetcher), await driveClient(env, fetcher));
      last = { ...result, completed: new Date().toISOString() };
    } catch (error) {
      const reason = error?.message || '';
      failure = reason === 'workbook-conflict' ? 'تغيّر أحد ملفات Excel خارج المزامنة. راجع النسخة قبل المتابعة.'
        : reason === 'private-folder' ? 'تحقق من خصوصية مجلد الأرشيف وملفاته.'
        : reason.startsWith('authorization') ? 'تعذر تجديد تفويض Google.'
        : 'تعذّرت المزامنة. ستتم إعادة المحاولة تلقائيًا.';
      console.error('Drive sync failed:', /^[a-z-]+(:\d{3})?$/.test(reason) ? reason : 'unexpected');
    } finally { running = false; }
  }
  function start() {
    if (!enabled) return;
    if (!configured) return console.error('Drive sync configuration incomplete');
    void run();
    return setInterval(() => void run(), 300000).unref();
  }
  async function handle(req, res, json) {
    if (!['GET', 'POST'].includes(req.method)) return json(res, 405, {});
    if (!configured) return json(res, 200, { configured: false });
    if (!await isAdmin(env, req.headers.authorization, fetcher).catch(() => false)) return json(res, 403, {});
    if (req.method === 'POST') void run();
    return json(res, 200, { ...last, configured, running, failure });
  }
  return { start, handle, run };
}
module.exports = { createArchive };
