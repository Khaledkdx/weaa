import { recruitmentFields, type RecruitmentData } from './recruitment';

export const recruitmentEndpoint = 'https://app.swarsafqa.com/api/public/job-applications';
const storageKey = 'weaa_hr_application_retry';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type RetryRecord = { fingerprint: string; request_id: string; application_code?: string };
export type RecruitmentResult = { application_code: string; message: string };
export class RecruitmentError extends Error {
  constructor(message: string, public readonly duplicate = false, public readonly retryAfter = 0) { super(message); }
}

export function validateRecruitment(data: RecruitmentData, files: File[]): RecruitmentData {
  const normalized = Object.fromEntries(recruitmentFields.map(field => [field.key, data[field.key].trim()])) as RecruitmentData;
  for (const field of recruitmentFields) {
    const value = normalized[field.key];
    if (!value) throw new RecruitmentError(field.key === 'notes' ? 'اكتب ملاحظاتك أو «لا يوجد» عند عدم وجود ملاحظات.' : `أدخل ${field.label}.`);
    if (field.key !== 'phone' && (value.length < field.min || value.length > field.max)) throw new RecruitmentError(`${field.label}: من ${field.min} إلى ${field.max} حرفًا.`);
    if (/<[^>]*>/.test(value)) throw new RecruitmentError('اكتب البيانات كنص دون وسوم HTML.');
  }
  const phone = normalized.phone.replace(/[٠-٩۰-۹]/g, digit => String(Math.max('٠١٢٣٤٥٦٧٨٩'.indexOf(digit), '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))));
  const digits = phone.replace(/\D/g, '');
  if (!/^\+?[\d ()-]+$/.test(phone) || digits.length < 8 || digits.length > 15) throw new RecruitmentError('أدخل رقم هاتف من 8 إلى 15 رقمًا، ويفضل مع رمز البلد.');
  normalized.phone = phone;
  if (files.length < 1 || files.length > 3) throw new RecruitmentError('أرفق من ملف واحد إلى ثلاثة ملفات للسيرة الذاتية.');
  for (const file of files) {
    if (file.size > 5 * 1024 * 1024) throw new RecruitmentError(`الملف ${file.name} يتجاوز 5 ميجابايت.`);
    if (!/\.(pdf|jpe?g|png)$/i.test(file.name) || (file.type && !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))) throw new RecruitmentError('السيرة الذاتية تقبل PDF أو JPG أو PNG فقط.');
  }
  return normalized;
}

async function digest(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Only the retry ID, content fingerprint and success code are kept; never applicant data or CV files.
export function createRecruitmentSubmission() {
  let last: RetryRecord | null = null;
  let retryAt = 0;
  const read = () => {
    try {
      const record = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as RetryRecord | null;
      return record && typeof record.fingerprint === 'string' && uuidV4.test(record.request_id) ? record : null;
    } catch { return null; }
  };
  const remember = (record: RetryRecord) => {
    last = record;
    try { sessionStorage.setItem(storageKey, JSON.stringify(record)); } catch { /* Memory retry still works. */ }
  };
  return async (input: RecruitmentData, selectedFiles: File[]): Promise<RecruitmentResult> => {
    if (Date.now() < retryAt) throw new RecruitmentError('انتظر قبل إعادة المحاولة.', false, Math.ceil((retryAt - Date.now()) / 1000));
    const data = validateRecruitment(input, selectedFiles);
    const files = [...selectedFiles];
    const hashes = await Promise.all(files.map(async file => ({ name: file.name, size: file.size, hash: await digest(await file.arrayBuffer()) })));
    const fingerprint = await digest(new TextEncoder().encode(JSON.stringify({ data, files: hashes })).buffer);
    const previous = last || read();
    const record: RetryRecord = previous?.fingerprint === fingerprint ? previous : { fingerprint, request_id: crypto.randomUUID() };
    if (record.application_code) return { application_code: record.application_code, message: 'سبق استلام هذا الطلب بنجاح' };
    remember(record);
    const body = new FormData();
    for (const field of recruitmentFields) body.append(field.key, data[field.key]);
    body.append('request_id', record.request_id);
    for (const file of files) body.append('cv_files', file, file.name);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch(recruitmentEndpoint, { method: 'POST', body, credentials: 'omit', signal: controller.signal });
      const result = await response.json().catch(() => null);
      if ((response.status === 200 || response.status === 201) && result?.success === true && typeof result.application_code === 'string' && result.application_code) {
        remember({ ...record, application_code: result.application_code });
        return { application_code: result.application_code, message: typeof result.message === 'string' ? result.message : 'تم استلام طلبك بنجاح' };
      }
      if (response.status === 409 && result?.duplicate === true) throw new RecruitmentError('يوجد طلب سابق لهذا الرقم والوظيفة؛ لا تحتاج إلى إعادة تقديمه.', true);
      if (response.status === 409) {
        remember({ fingerprint, request_id: crypto.randomUUID() });
        throw new RecruitmentError('تغيّرت بيانات المحاولة السابقة. تحقق من البيانات ثم أعد الإرسال بالمعرّف الجديد.');
      }
      if (response.status === 429) {
        const header = response.headers.get('Retry-After');
        const seconds = header && /^\d+$/.test(header) ? Number(header) : header ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : 60;
        const wait = Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
        retryAt = Date.now() + wait * 1000;
        throw new RecruitmentError('وصلت المحاولات إلى الحد المسموح. انتظر قبل المحاولة مجددًا.', false, wait);
      }
      const messages: Record<number, string> = {
        400: 'تحقق من البيانات والملفات المرفقة.',
        403: 'تعذر قبول الطلب من هذا الموقع. تواصل مع فريق وعاء للتحقق من إعدادات الربط.',
        413: 'حجم الملف أكبر من الحد المسموح. أرفق ملفًا أصغر.',
        415: 'تعذر قبول صيغة الطلب. تواصل مع فريق وعاء.',
        408: 'انتهت مهلة الخادم. أعد المحاولة لاحقًا بنفس البيانات والملفات.',
        500: 'تعذر تأكيد استلام الطلب. أعد المحاولة لاحقًا بنفس البيانات والملفات.',
        503: 'الخدمة غير متاحة مؤقتًا. أعد المحاولة لاحقًا بنفس البيانات والملفات.',
      };
      throw new RecruitmentError(typeof result?.message === 'string' ? result.message : messages[response.status] || 'تعذر تأكيد الاستلام. أعد المحاولة لاحقًا بنفس البيانات والملفات.');
    } catch (error) {
      if (error instanceof RecruitmentError) throw error;
      if (error instanceof Error && error.name === 'AbortError') throw new RecruitmentError('انتهت مهلة الاتصال. أعد المحاولة بنفس البيانات والملفات؛ سنستخدم معرّف المحاولة نفسه.');
      throw new RecruitmentError('تعذر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة بنفس البيانات والملفات.');
    } finally { clearTimeout(timeout); }
  };
}
