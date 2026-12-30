const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { synchronize } = require('./archive.cjs');
const { driveClient, sourceClient } = require('./clients.cjs');
const { createArchive } = require('./runtime.cjs');

const env = {
  SUPABASE_URL: 'https://test.invalid', SUPABASE_ANON_KEY: 'public-test', WEAA_DRIVE_SUPABASE_KEY: 'sb_secret_demo',
  WEAA_GOOGLE_CLIENT_ID: 'client', WEAA_GOOGLE_CLIENT_SECRET: 'demo', WEAA_GOOGLE_REFRESH_TOKEN: 'demo', WEAA_DRIVE_SYNC: '1',
};
const id = '11111111-1111-4111-8111-111111111111';
const base = { id, name: '=1+1', phone: '0500000000', email: 'test@example.invalid', status: 'طلب جديد', created_at: '2026-01-01T22:01:00Z' };
function mockDrive() {
  const files = new Map();
  const uploads = [];
  const drive = {
    index: async () => {}, find: key => files.get(key),
    adopt: name => [...files.values()].find(file => file.name === name && file.bytes),
    folder: async (key, name) => {
      if (!files.has(key)) files.set(key, { id: key, name, webViewLink: 'https://drive.google.com/folders/demo' });
      return files.get(key);
    },
    upload: async (key, name, parent, mime, bytes, current, snapshot) => {
      const file = { id: current?.id || String(files.size), webViewLink: 'https://drive.google.com/file/d/' + key,
        name, bytes, appProperties: { snapshot } };
      uploads.push(file);
      files.set(key, file);
      return file;
    },
  };
  return { drive, files, uploads };
}
test('backfill, re-open real Excel, retry missing files and refresh one workbook per form without duplicate uploads', async () => {
  const { drive, files, uploads } = mockDrive();
  const joins = [{ ...base, form_slug: 'join-accountant', form_title: 'للتوظيف',
    fields: { experience: 'تجربة', 'request_document:السيرة الذاتية': 'join-forms/' + id + '/cv.pdf' } },
    { ...base, id: '22222222', form_slug: 'company-sale', form_title: 'بيع شركة',
      fields: { 'company_document:وثيقة': 'company-sales/' + id + '/missing.pdf' }, attachment_path: '1234567890123_example.jpg' }];
  const service = { ...base, service_slug: 'new-service', service_title: 'نموذج/آخر', details: 'طلب تجريبي' };
  const source = { rows: async table => table === 'join_requests' ? joins : [service],
    download: async path => path.endsWith('missing.pdf') ? null : Buffer.from('test') };
  const result = await synchronize(source, drive);
  assert.equal(result.missing, 1); assert.equal(result.linked, 2); assert.equal(result.count, 3);
  const open = async group => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(files.get('workbook:' + group).bytes);
    assert.equal(book.worksheets.length, 1);
    return book.worksheets[0];
  };
  assert.equal(result.workbooks.length, 10);
  assert.equal(new Set(result.workbooks.map(book => book.url)).size, 10);
  assert.equal(files.get('workbook:join_requests:company-sale').name, 'بيع شركة مبدئي.xlsx');
  const empty = await open('join_requests:road-transport');
  assert.equal(empty.rowCount, 1); assert.equal(empty.getCell('B1').value, 'الاسم');
  const sheet = await open('join_requests:join-accountant');
  assert.equal(sheet.name, 'نموذج التوظيف'); assert.equal(sheet.rowCount, 2);
  assert.equal(sheet.getCell('B2').value, '=1+1');
  assert.equal(sheet.getCell('B2').formula, undefined);
  assert.equal(sheet.getCell('C2').value, '0500000000');
  assert.match(sheet.getCell('A2').value, /2026-01-02 01:01:00/);
  assert.equal(sheet.getCell('H2').text, 'السيرة الذاتية');
  assert.match(sheet.getCell('H2').hyperlink, /^https:\/\/drive.google.com/);
  assert(uploads.some(file => file.name.includes('السيرة الذاتية') && file.name.includes('2026-01-02')));
  assert.equal((await synchronize(source, drive)).changed, false);
  assert.equal(uploads.length, 12);
  service.status = 'مؤكد';
  source.download = async () => Buffer.from('recovered');
  const next = await synchronize(source, drive);
  assert.deepEqual(next.workbooks, result.workbooks); assert.equal(next.missing, 0);
  assert.equal(uploads.length, 15);
  const future = await open('service_requests:new-service');
  assert.equal(future.rowCount, 2); assert.equal(future.getCell('E2').value, 'مؤكد');
  joins.push({ ...base, id: '33333333', form_slug: 'another', form_title: 'نموذج آخر', fields: { 'متغير جديد': 'قيمة' } });
  assert.equal((await synchronize(source, drive)).workbooks.length, 11);
  assert.equal(uploads.length, 16);
  assert.equal(new Set(uploads.filter(file => file.name.endsWith('.xlsx')).map(file => file.name)).size, 11);
});
test('per-form workbooks made under another key are updated in place, not duplicated', async () => {
  const scope = { id:'old', name:'النقل البري.xlsx', parents:['root'], ownedByMe:true, shared:false, trashed:false,
    mimeType:'application/xlsx', webViewLink:'https://drive.google.com/file/d/old', appProperties:{ item:'other-key', original:'sum' } };
  const client = await driveClient(env, async url => String(url).includes('oauth2')
    ? Response.json({ access_token:'x', expires_in:3600 })
    : Response.json({ files:[scope, { ...scope, id:'folder', appProperties:{ item:'folder' }, mimeType:'application/vnd.google-apps.folder' }] }));
  await client.index();
  assert.equal(client.adopt('النقل البري.xlsx', 'root').id, 'old');
  assert.equal(client.adopt('النقل البري.xlsx', 'elsewhere'), undefined);
  assert.equal(client.adopt('آخر.xlsx', 'root'), undefined);
  const { drive, files } = mockDrive();
  files.set('other-key', { ...scope, bytes:Buffer.from('old') });
  const result = await synchronize({ rows: async () => [] }, drive);
  assert.equal(result.workbooks.find(book => book.form === 'النقل البري').count, 0);
  assert.equal(files.get('workbook:join_requests:road-transport').id, 'old');
});
test('an edited workbook is left alone while the other forms still update', async () => {
  const { drive, files } = mockDrive();
  const save = drive.upload;
  drive.upload = async (key, ...rest) => {
    if (key === 'workbook:join_requests:join-accountant') throw new Error('workbook-conflict');
    return save(key, ...rest);
  };
  await assert.rejects(synchronize({ rows: async () => [] }, drive), /workbook-conflict/);
  assert.equal(files.size, 9); // root folder and eight workbooks
});
test('only bucket paths are read, never arbitrary links or traversal', async () => {
  const { drive } = mockDrive();
  const result = await synchronize({ rows: async table => table === 'join_requests' ? [{ ...base, form_slug: 'x',
    fields: { 'request_document:أ': 'https://example.invalid', 'company_document:ب': 'join-forms/../private.pdf' } }] : [],
    download: () => assert.fail('unsafe path') }, drive);
  assert.equal(result.missing, 2);
});
test('reads every page even if the server caps page size, handles a removed object', async () => {
  const source = sourceClient(env, async (url, init) => {
    assert.equal(init.headers.apikey, env.WEAA_DRIVE_SUPABASE_KEY);
    if (url.pathname.startsWith('/storage/')) return Response.json({ statusCode: '404' }, { status: 400 });
    return Response.json(({ 'gt.a': [{id:'b'}], 'gt.b': [] })[url.searchParams.get('id')] ?? [{id:'a'}]);
  });
  assert.deepEqual(await source.rows('join_requests'), [{id:'a'}, {id:'b'}]);
  assert.equal(await source.download('demo.pdf'), null);
});
test('drive update checks revision, refuses edits, and uses the existing workbook ID', async () => {
  let modified = false, writes = 0;
  const item = { id:'abc', parents:['folder'], ownedByMe:true, shared:false, webViewLink:'https://drive.google.com/file/d/abc',
    appProperties: { item:'test', original:'sum', snapshot:'old' } };
  const drive = await driveClient(env, async (url, init) => {
    if (String(url).includes('oauth2')) return Response.json({ access_token:'x', expires_in:3600 });
    if (init.method === 'PUT') {
      assert.match(String(url), /upload\/drive\/v2\/files\/abc\?uploadType=multipart/);
      assert.equal(init.headers['If-Match'], '"version"');
      assert.match(init.body.toString(), /\r\n\r\ntest\r\n--weaa-/);
      writes++;
      return Response.json({id:'abc'});
    }
    if (String(url).includes('/v2/')) return Response.json({
      ...item, labels:{trashed:false}, parents:[{id:'folder'}], etag:'"version"', md5Checksum:modified ? 'edited' : 'sum',
      properties: Object.entries(item.appProperties).map(([key,value]) => ({ key, value, visibility:'PRIVATE' })),
    });
    return Response.json({...item,md5Checksum:'098f6bcd4621d373cade4e832627b4f6',appProperties:{...item.appProperties,snapshot:'new'}});
  });
  const write = () => drive.upload('workbook','test.xlsx','folder','application/octet-stream',Buffer.from('test'),item,'new');
  await write(); modified = true;
  await assert.rejects(write(), /workbook-conflict/); assert.equal(writes, 1);
});
test('admin checks fail closed and concurrent runs coalesce', async () => {
  let runs = 0, release;
  const runtime = createArchive(env, async (url, init) => {
    if (url.pathname === '/auth/v1/user') return Response.json({ id });
    return Response.json([{ user_id:id, active:init.headers.Authorization === 'Bearer admin' }]);
  }, async () => { runs++; await new Promise(resolve => { release = resolve; }); return { count: 7 }; });
  const call = token => runtime.handle({ method:'POST', headers:{authorization:token} }, null, (_, code, value) => ({code, value}));
  assert.equal((await call('Bearer inactive')).code, 403);
  assert.equal((await call('')).code, 403);
  assert.equal(runs, 0);
  assert((await call('Bearer admin')).value.running);
  await call('Bearer admin'); assert.equal(runs, 1); release();
});

test('inventory skips removed objects and preserves links after source cleanup', async () => {
  const { drive, files } = mockDrive();
  const path = 'join-forms/' + id + '/sample.pdf';
  const row = { ...base, form_slug: 'courier-recruitment', fields: { 'request_document:الهوية': path } };
  const source = { rows: async table => table === 'join_requests' ? [row] : [],
    has: () => false, download: () => assert.fail('absent from storage') };
  assert.equal((await synchronize(source, drive)).missing, 1);
  assert.equal(files.size, 10);
  source.has = p => p === path;
  source.download = async () => Buffer.from('sample');
  assert.equal((await synchronize(source, drive)).linked, 1);
  source.has = () => false;
  assert.equal((await synchronize(source, drive)).changed, false);
  files.delete('form:join_requests:courier-recruitment');
  await assert.rejects(synchronize(source, drive), /folder-moved/);
});

test('scheduled worker checks the dedicated token, filters inventory and omits links', async () => {
  const { handle } = await import('./edge.mjs');
  const token = 'a'.repeat(64);
  const config = { ...env, SUPABASE_SERVICE_ROLE_KEY: env.WEAA_DRIVE_SUPABASE_KEY, WEAA_DRIVE_TRIGGER: token };
  const post = (key, body = '["saved"]') => new Request('https://test.invalid', {
    method:'POST', headers:{'X-Weaa-Trigger':key}, body,
  });
  for (const key of ['', 'b'.repeat(64), 'bad']) assert.equal((await handle(post(key), config)).status, 403);
  assert.equal((await handle(post(token, '{}'), config)).status, 400);
  const result = await handle(post(token), config, async source => {
    assert.equal(source.has('saved'), true);
    assert.equal(source.has('absent'), false);
    return { count:2, linked:1, missing:1, changed:true, workbooks:['private'] };
  });
  assert.deepEqual(await result.json(), { count:2, linked:1, missing:1, changed:true });
});
