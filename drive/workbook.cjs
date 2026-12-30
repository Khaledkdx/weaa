const ExcelJS = require('exceljs');

function tabName(title) {
  const name = String(title || '').replace(/[\x00-\x1f\\/:*?\[\]']/g, ' ').trim().slice(0, 31).trim();
  return !name || name.toLowerCase() === 'history' ? 'طلبات' : name;
}
function link(text, url) {
  if (!url || !/^https:\/\/(drive|docs)\.google\.com\//.test(url)) return 'غير متاح';
  return { text, hyperlink: url };
}
async function build(title, rows) {
  const book = new ExcelJS.Workbook();
  book.creator = 'WEAA';
  const sheet = book.addWorksheet(tabName(title), {
    views: [{ rightToLeft: true, state: 'frozen', xSplit: 2, ySplit: 1 }],
  });
  const common = ['تاريخ الطلب (الرياض)', 'الاسم', 'الجوال', 'البريد الإلكتروني', 'الحالة', 'النموذج', 'مجلد المرفقات'];
  const columns = new Map();
  const data = rows.map(row => {
    const extra = new Map();
    const add = (key, label, value) => {
      columns.set(key, label);
      extra.set(key, value);
    };
    row.documents.forEach((doc, i) => add('doc' + i, 'مرفق ' + (i+1), doc.url ? link(doc.label, doc.url) : doc.label + ' — غير متاح'));
    for (const [key, value] of row.fields) {
      const text = String(value ?? '');
      const label = key === 'experience' ? 'الخبرة' : key;
      for (let i = 0; i === 0 || i < text.length; i += 32000) {
        add(JSON.stringify([key, i]), label + (i ? ' (' + (i/32000 + 1) + ')' : ''), text.slice(i, i+32000));
      }
    }
    return { row, extra };
  });
  const labels = [...common, ...columns.values(), 'معرّف النموذج', 'معرّف الطلب'];
  const header = sheet.addRow(labels);
  header.height = 34;
  header.eachCell((cell, col) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF124B50' } };
    cell.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
    sheet.getColumn(col).width = col === labels.length ? 41 : col === 4 || cell.value === 'التفاصيل' ? 42 : Math.min(42, Math.max(24, String(cell.value).length + 5));
  });
  for (const { row: r, extra } of data) {
    const row = sheet.addRow([r.date, r.name, r.phone, r.email, r.status, r.title,
      r.folder ? link('فتح مجلد الطلب', r.folder) : 'لا توجد مرفقات',
      ...Array.from(columns.keys(), key => extra.get(key) ?? ''), r.slug, r.id]);
    row.height = 38;
    row.eachCell(cell => {
      cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
      cell.font = { name: 'Arial', size: 11, ...(cell.hyperlink ? { underline: true, color: { argb: 'FF005DB5' } } : {}) };
      if (row.number % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F6F5' } };
    });
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: labels.length } };
  return Buffer.from(await book.xlsx.writeBuffer());
}
module.exports = { build };
