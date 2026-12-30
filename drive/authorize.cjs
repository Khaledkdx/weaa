// Run on the account owner's computer, never from the public web server.
const { createServer } = require('node:http');
const { readFileSync, writeFileSync } = require('node:fs');
const { randomBytes, createHash } = require('node:crypto');
const { join } = require('node:path');
const { homedir } = require('node:os');

const config = JSON.parse(readFileSync(process.argv[2], 'utf8')).installed;
if (!config?.client_id || !config.client_secret) throw new Error('Choose a Google OAuth Desktop app JSON file');
const state = randomBytes(32).toString('hex');
const verifier = randomBytes(48).toString('base64url');
const target = join(homedir(), '.weaa-drive-' + Date.now() + '.env');
let redirect;
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const url = new URL(req.url, redirect);
  if (url.pathname !== '/' || url.searchParams.get('state') !== state || !url.searchParams.get('code')) {
    res.writeHead(400); res.end('لم يتم التفويض.'); return;
  }
  server.close();
  clearTimeout(timer);
  try {
    const reply = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(30000), redirect: 'error',
      body: new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code'),
        client_id: config.client_id, client_secret: config.client_secret, redirect_uri: redirect, code_verifier: verifier }),
    });
    const data = await reply.json();
    if (!reply.ok || !data.refresh_token) throw new Error();
    writeFileSync(target, ['WEAA_GOOGLE_CLIENT_ID=' + config.client_id,
      'WEAA_GOOGLE_CLIENT_SECRET=' + config.client_secret, 'WEAA_GOOGLE_REFRESH_TOKEN=' + data.refresh_token, ''].join('\n'),
      { mode: 0o600, flag: 'wx' });
    console.log('حُفظت إعدادات Google محليًا في', target);
    res.end('تم تفويض Google Drive. ارجع إلى نافذة الأوامر لإكمال الإعداد.');
  } catch {
    process.exitCode = 1;
    res.writeHead(500); res.end('تعذر حفظ التفويض. راجع إعداد تطبيق Google وأعد المحاولة.');
  }
});
const timer = setTimeout(() => { server.close(); process.exitCode = 1; }, 300000);
server.listen(0, '127.0.0.1', () => {
  redirect = 'http://127.0.0.1:' + server.address().port + '/';
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: config.client_id, redirect_uri: redirect, state,
    response_type: 'code', access_type: 'offline', prompt: 'consent', scope: 'https://www.googleapis.com/auth/drive.file',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  console.log('افتح الرابط خلال خمس دقائق على هذا الجهاز واختر حساب حفظ النماذج', url.href);
});
