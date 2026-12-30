import { useEffect, useState } from 'react';
import { supabase } from './data';

type Archive = {
  configured: boolean; running?: boolean; failure?: string; completed?: string;
  workbooks?: { form: string; count: number; url: string }[]; folder?: string; count?: number; linked?: number; missing?: number;
};

async function checkDrive(method: 'GET' | 'POST'): Promise<Archive> {
  const session = await supabase?.auth?.getSession();
  const token = session?.data.session?.access_token;
  if (!token) return { configured: false };
  const response = await fetch('/api/admin/drive-sync', {
    method, headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export function DriveSync() {
  const [archive, setArchive] = useState<Archive>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: number;
    const poll = async () => {
      try {
        const result = await checkDrive('GET');
        if (!active) return;
        setArchive(result); setError(false);
        if (!result.configured) return;
        timer = window.setTimeout(poll, result.running ? 5000 : 60000);
      } catch {
        if (active) { setError(true); timer = window.setTimeout(poll, 60000); }
      }
    };
    if (!sending) void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [sending]);
  async function sync() {
    setSending(true);
    try { setArchive(await checkDrive('POST')); setError(false); }
    catch { setError(true); }
    finally { setSending(false); }
  }
  if (error) return <p className="admin-warning" role="alert">تعذر التحقق من مزامنة Google Drive.</p>;
  if (!archive) return null;
  if (!archive.configured) return <p className="admin-warning">مزامنة Excel مع Google Drive غير مفعّلة. يلزم ربط الحساب على الخادم.</p>;
  const busy = sending || archive.running;
  return <section aria-label="مزامنة Google Drive" className="admin-toolbar">
    <div aria-live="polite">
      <strong>ملف Excel مستقل لكل نموذج</strong>
      <div>{archive.completed ? 'آخر مزامنة بتوقيت الرياض ' + new Date(archive.completed).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' }) : 'بانتظار أول مزامنة'}</div>
      {archive.completed && <div>{archive.count} طلب · {archive.linked} مرفق على Drive{archive.missing ? ' · ' + archive.missing + ' مرفق غير متاح' : ''}</div>}
      {archive.failure && <div role="alert">{archive.failure}</div>}
    </div>
    {archive.workbooks?.map(book => <a className="admin-link" key={book.url} href={book.url} target="_blank" rel="noopener noreferrer">{book.form} ({book.count})</a>)}
    {archive.folder && <a className="admin-link" href={archive.folder} target="_blank" rel="noopener noreferrer">فتح مجلد Drive</a>}
    <button type="button" className="admin-link" disabled={busy} onClick={() => void sync()}>{busy ? 'جارٍ رفع الطلبات…' : 'مزامنة الآن'}</button>
  </section>;
}
