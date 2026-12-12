const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createAttachmentHandler, MAX_FILE_BYTES } = require('./attachments-server.cjs');

const userId = '00000000-0000-4000-8000-000000000001';
const key = 'join-forms/00000000-0000-4000-8000-000000000002/identity.pdf';
const calls = [];
const env = { R2_ACCOUNT_ID: 'test', R2_BUCKET_NAME: 'private', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-test-key' };
const handle = createAttachmentHandler({ env,
  storage: {
    async put(path, bytes, type) { calls.push({ kind: 'put', path, bytes, type }); },
    async sign(path) { calls.push({ kind: 'sign', path }); return 'https://test.r2.cloudflarestorage.com/private/document?signature=test'; },
  },
  async fetchImpl(url, { headers }) {
    if (url.endsWith('/auth/v1/user')) return { ok: headers.Authorization !== 'Bearer invalid', status: 401, json: async () => ({ id: userId }) };
    assert.match(url, /admin_members\?user_id=eq\./);
    assert.equal(headers.apikey, 'public-test-key');
    return { ok: true, json: async () => headers.Authorization === 'Bearer admin' ? [{ user_id: userId }] : [] };
  },
});
const server = http.createServer((req, res) => void handle(req, res, new URL(req.url, 'http://localhost').pathname));
before(() => new Promise(resolve => server.listen(0, '127.0.0.1', () => { env.SITE_URL = `http://127.0.0.1:${server.address().port}`; resolve(); })));
after(() => new Promise(resolve => server.close(resolve)));

function request(path, body = Buffer.from('%PDF-1.7 test'), headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method: 'POST', path, headers: {
      Origin: env.SITE_URL, 'Content-Type': 'application/pdf', 'Content-Length': body.length, ...headers,
    } }, res => {
      let data = ''; res.on('data', c => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) }));
    });
    req.on('error', reject); req.end(body);
  });
}
const upload = '/api/attachments/upload?folder=join-forms&key=identity';
const sign = token => request('/api/attachments/sign', Buffer.from(JSON.stringify({ path: `r2:${key}` })), { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) });

test('uploads validated bytes to private R2 without exposing a public object URL', async () => {
  const result = await request(upload);
  assert.equal(result.status, 201);
  assert.match(result.body.path, /^r2:join-forms\/[0-9a-f-]{36}\/identity.pdf$/);
  const call = calls.at(-1);
  assert.equal(call.kind, 'put'); assert.equal(call.type, 'application/pdf');
  assert.equal(call.bytes.toString(), '%PDF-1.7 test');
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal('url' in result.body, false);
});
test('rejects cross-site uploads and missing origins before storing anything', async () => {
  const count = calls.length;
  assert.equal((await request(upload, undefined, { Origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await request(upload, undefined, { Origin: '' })).status, 403);
  assert.equal(calls.length, count);
});
test('rejects forged file types, arbitrary folders, and oversized uploads', async () => {
  const count = calls.length;
  assert.equal((await request(upload, Buffer.from('<html>not a pdf</html>'))).status, 422);
  assert.equal((await request('/api/attachments/upload?folder=private&key=identity')).status, 422);
  assert.equal((await request(upload, undefined, { 'Content-Length': MAX_FILE_BYTES + 1 })).status, 413);
  assert.equal(calls.length, count);
});
test('does not grant signed links to missing, invalid, or non-admin sessions', async () => {
  const count = calls.length;
  assert.equal((await sign()).status, 401);
  assert.equal((await sign('invalid')).status, 401);
  assert.equal((await sign('ordinary-user')).status, 403);
  assert.equal(calls.length, count);
});
test('grants an admin a short-lived link for an allowed attachment only', async () => {
  const result = await sign('admin');
  assert.equal(result.status, 200); assert.equal(result.body.expiresIn, 60);
  assert.equal(calls.at(-1).path, key);
  const count = calls.length;
  const invalid = await request('/api/attachments/sign', Buffer.from(JSON.stringify({ path: 'r2:../../private/key' })), { Authorization: 'Bearer admin', 'Content-Type': 'application/json' });
  assert.equal(invalid.status, 422); assert.equal(calls.length, count);
});
test('fails closed when storage is not configured', async () => {
  const account = env.R2_ACCOUNT_ID; delete env.R2_ACCOUNT_ID;
  try { assert.equal((await request(upload)).status, 503); }
  finally { env.R2_ACCOUNT_ID = account; }
});
