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
test('backfill, re-open real Excel, retry missing files and refresh the same workbook without duplicate uploads', async () => {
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
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(files.get('workbook').bytes);
  assert.equal(book.worksheets.length, 3);
  const sheet = book.getWorksheet('نموذج التوظيف');
  assert.equal(sheet.getCell('B2').value, '=1+1');
  assert.equal(sheet.getCell('B2').formula, undefined);
  assert.equal(sheet.getCell('C2').value, '0500000000');
  assert.match(sheet.getCell('A2').value, /2026-01-02 01:01:00/);
  assert.equal(sheet.getCell('H2').text, 'السيرة الذاتية');
  assert.match(sheet.getCell('H2').hyperlink, /^https:\/\/drive.google.com/);
  assert(uploads.some(file => file.name.includes('السيرة الذاتية') && file.name.includes('2026-01-02')));
  assert.equal((await synchronize(source, drive)).changed, false);
  assert.equal(uploads.length, 3);
  service.status = 'مؤكد';
  source.download = async () => Buffer.from('recovered');
  const next = await synchronize(source, drive);
  assert.equal(next.workbook, result.workbook); assert.equal(next.missing, 0);
  assert.equal(uploads.length, 5);
  const refresh = new ExcelJS.Workbook();
  await refresh.xlsx.load(files.get('workbook').bytes);
  const future = refresh.getWorksheet('نموذج آخر');
  assert.equal(future.rowCount, 2); assert.equal(future.getCell('E2').value, 'مؤكد');
  joins.push({ ...base, id: '33333333', form_slug: 'another', form_title: 'نموذج آخر', fields: { 'متغير جديد': 'قيمة' } });
  await synchronize(source, drive);
  const more = new ExcelJS.Workbook();
  await more.xlsx.load(files.get('workbook').bytes);
  assert.equal(more.worksheets.length, 4);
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
