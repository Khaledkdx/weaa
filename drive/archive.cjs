const { createHash } = require('node:crypto');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' });
const titles = new Map(Object.entries({
  'join-accountant': 'نموذج التوظيف', 'courier-recruitment': 'توظيف المناديب السعوديين',
  'courier-internal': 'مناديب داخل المملكة', 'courier-external': 'مناديب خارج المملكة',
  'company-sale': 'بيع شركة مبدئي', 'company-sale-executive': 'بيع شركة تنفيذي',
  'road-transport': 'النقل البري', 'logistics-inquiry': 'الخدمات اللوجستية', 'contact-message': 'رسائل التواصل',
}));

function prepare(table, row) {
  const join = table === 'join_requests';
  const slug = join ? row.form_slug : row.service_slug;
  const title = (join ? row.form_title : row.service_title) || slug;
  const date = row.created_at ? dateFormat.format(new Date(row.created_at)) : row.created_at_label || '';
  const fields = [], documents = [];
  if (join) {
    for (const [key, value] of Object.entries(row.fields || {})) {
      const prefix = /^(?:request_document|company_document):/.exec(key);
      if (prefix) documents.push({ label: key.slice(prefix[0].length), path: value });
      else fields.push([key, typeof value === 'string' ? value : JSON.stringify(value)]);
    }
    if (row.attachment_path) documents.push({ label: 'المرفق الأصلي', path: row.attachment_path });
  } else fields.push(['التفاصيل', row.details]);
  const form = titles.get(slug) || title;
  const name = [clean(row.name || 'بدون اسم').slice(0, 65), clean(form).slice(0, 45), clean(date).replace(/ /g, '-'), row.id.slice(0, 8)].join(' - ');
  return { id: row.id, key: table + ':' + row.id, group: table + ':' + slug, form, title, slug, date,
    name: row.name, phone: row.phone, email: row.email, status: row.status, fields, documents, fileName: name };
}

function extension(path) {
  if (typeof path !== 'string' || !/^(?:(?:join-forms|company-sales)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+|\d{13}_[A-Za-z0-9._-]+)\.(pdf|jpe?g|png)$/i.test(path)) return null;
  return path.split('.').pop().toLowerCase();
}

async function synchronize(source, drive) {
  const rows = [];
  for (const table of ['join_requests', 'service_requests']) {
    for (const row of await source.rows(table)) rows.push(prepare(table, row));
  }
  rows.sort((a,b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  await drive.index();
  const root = await drive.folder('root', 'وعاء - طلبات النماذج');
  let missing = 0, linked = 0;
  const groups = new Map();
  let position = 0;
  async function copyRow(row) {
    if (!row.documents.length) return;
    const group = drive.find('form:' + row.group, root.id);
    let folder = drive.find('request:' + row.key, group?.id);
    if (folder && !group) throw new Error('folder-moved');
    for (const doc of row.documents) {
      const ext = extension(doc.path);
      if (ext) {
        const key = 'file:' + digest([row.key, doc.path]);
        let file = drive.find(key, folder?.id);
        if (file && !folder) throw new Error('folder-moved');
        if (!file && (!source.has || source.has(doc.path))) {
          const bytes = await source.download(doc.path);
          if (bytes) {
            if (!groups.has(row.group)) groups.set(row.group, drive.folder('form:' + row.group, clean(row.form).slice(0, 90), root.id));
            const form = await groups.get(row.group);
            folder = await drive.folder('request:' + row.key, row.fileName, form.id);
            const title = row.fileName + ' - ' + clean(doc.label).slice(0, 65) + '.' + ext;
            const mime = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';
            file = await drive.upload(key, title, folder.id, mime, bytes);
          }
        }
        if (file) doc.url = file.webViewLink;
      }
      if (doc.url) linked++;
      else missing++;
    }
    if (folder) row.folder = folder.webViewLink;
  }
  let failure;
  async function worker() {
    while (!failure && position < rows.length) {
      try { await copyRow(rows[position++]); }
      catch (error) { failure = error; }
    }
  }
  await Promise.all(Array.from({length: source.parallel || 2}, worker));
  if (failure) throw failure;
  const fingerprint = digest(['workbook-v1', rows]);
  const current = drive.find('workbook', root.id);
  const changed = current?.appProperties?.snapshot !== fingerprint;
  const book = changed ? await drive.upload('workbook', 'طلبات وعاء.xlsx', root.id,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    await require('./workbook.cjs').build(rows), current, fingerprint) : current;
  return { count: rows.length, linked, missing, changed, workbook: book.webViewLink, folder: root.webViewLink };
}

module.exports = { prepare, synchronize, digest };
