import { supabase } from './backend';

const provider = import.meta.env.VITE_ATTACHMENTS_PROVIDER || 'supabase';

export async function uploadRequestAttachment(file: File, folder: string, documentKey: string): Promise<string> {
  if (provider === 'r2') {
    const params = new URLSearchParams({ folder, key: documentKey.replace(/[^A-Za-z0-9_-]/g, '_') });
    const response = await fetch(`/api/attachments/upload?${params}`, {
      method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || typeof result?.path !== 'string' || !result.path.startsWith(`r2:${folder}/`)) throw new Error('تعذر رفع المرفق. حاول مرة أخرى.');
    return result.path;
  }
  if (provider !== 'supabase' || !supabase) throw new Error('خدمة المرفقات غير متاحة حاليًا.');
  const extension = file.name.split('.').pop()?.toLowerCase() || 'pdf';
  const path = `${folder}/${crypto.randomUUID()}/${documentKey.replace(/[^A-Za-z0-9_-]/g, '_')}.${extension}`;
  const { error } = await supabase.storage.from('join-attachments').upload(path, file, { upsert: false });
  if (error) throw new Error('تعذر رفع المرفق. حاول مرة أخرى.');
  return path;
}

export async function signRequestAttachment(path: string): Promise<string> {
  if (!supabase) throw new Error('سجّل الدخول لفتح المرفق.');
  if (path.startsWith('r2:')) {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) throw new Error('سجّل الدخول لفتح المرفق.');
    const response = await fetch('/api/attachments/sign', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ path }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || typeof result?.url !== 'string' || !result.url.startsWith('https://')) throw new Error('تعذر فتح المستند. حاول مرة أخرى.');
    return result.url;
  }
  if (!/^(join-forms|company-sales)\//.test(path) && !/^\d+_[A-Za-z0-9._-]+$/.test(path)) throw new Error('مسار المرفق غير صالح.');
  const { data, error } = await supabase.storage.from('join-attachments').createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new Error('هذا المرفق غير متاح حاليًا.');
  return data.signedUrl;
}
