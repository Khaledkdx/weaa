import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecruitmentSubmission, recruitmentEndpoint, validateRecruitment } from './recruitmentApi';
import type { RecruitmentData } from './recruitment';

const data: RecruitmentData = { name: 'متقدم اختبار', phone: '+٩٦٦ ٥٠٠٠٠٠٠٠٠', city: 'الرياض', job_title: 'محاسب', education: 'بكالوريوس', notes: 'لا يوجد' };
const response = (status: number, body: object, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers });
function pdf(contents = '%PDF-1.4', name = 'sample.pdf') {
  const file = new File([contents], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(contents).buffer });
  return file;
}
const success = () => response(201, { success: true, application_code: 'JOB-000001', message: 'تم الاستلام' });
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('HR application protocol (all requests mocked)', () => {
  it('sends only seven text parts and repeated cv_files, without auth or a manual Content-Type', async () => {
    const send = vi.fn().mockResolvedValue(success()); vi.stubGlobal('fetch', send);
    const result = await createRecruitmentSubmission()(data, [pdf(), pdf('%PDF-2', 'second.pdf')]);
    expect(result.application_code).toBe('JOB-000001');
    const [url, options] = send.mock.calls[0];
    expect(url).toBe(recruitmentEndpoint);
    expect(options.method).toBe('POST'); expect(options.credentials).toBe('omit'); expect(options.headers).toBeUndefined();
    expect(options.signal).toBeInstanceOf(AbortSignal);
    const body = options.body as FormData;
    expect([...body.keys()]).toEqual(['name', 'phone', 'city', 'job_title', 'education', 'notes', 'request_id', 'cv_files', 'cv_files']);
    expect(body.get('phone')).toBe('+966 500000000');
    expect(body.get('request_id')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    const stored = JSON.parse(sessionStorage.getItem('weaa_hr_application_retry')!);
    expect(Object.keys(stored).sort()).toEqual(['application_code', 'fingerprint', 'request_id']);
    expect(JSON.stringify(stored)).not.toContain(data.name);
    expect(JSON.stringify(stored)).not.toContain('sample.pdf');
  });

  it('reuses the UUID and file contents after a lost reply and page recreation, accepting 200', async () => {
    const send = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(response(200, { success: true, application_code: 'JOB-000001' })); vi.stubGlobal('fetch', send);
    await expect(createRecruitmentSubmission()(data, [pdf()])).rejects.toThrow('نفس البيانات');
    const accepted = await createRecruitmentSubmission()(data, [pdf()]);
    expect(accepted.application_code).toBe('JOB-000001');
    expect(send.mock.calls[0][1].body.get('request_id')).toBe(send.mock.calls[1][1].body.get('request_id'));
    await createRecruitmentSubmission()(data, [pdf()]);
    expect(send).toHaveBeenCalledTimes(2); // A completed request does not get sent again after a reload.
  });

  it('generates a new UUID when either text or file contents change', async () => {
    const send = vi.fn().mockRejectedValue(new TypeError('offline')); vi.stubGlobal('fetch', send);
    const submit = createRecruitmentSubmission();
    for (const [input, file] of [[data, pdf()], [{ ...data, city: 'جدة' }, pdf()], [{ ...data, city: 'جدة' }, pdf('%PDF-changed')]] as const) await expect(submit(input, [file])).rejects.toThrow();
    const ids = send.mock.calls.map(call => call[1].body.get('request_id'));
    expect(new Set(ids).size).toBe(3);
  });

  it('distinguishes a duplicate from a stale UUID conflict', async () => {
    const send = vi.fn().mockResolvedValueOnce(response(409, { success: false, duplicate: true })).mockResolvedValueOnce(response(409, { success: false })).mockResolvedValue(success()); vi.stubGlobal('fetch', send);
    const submit = createRecruitmentSubmission();
    await expect(submit(data, [pdf()])).rejects.toMatchObject({ duplicate: true });
    await expect(submit(data, [pdf()])).rejects.toThrow('المعرّف الجديد');
    await submit(data, [pdf()]);
    expect(send.mock.calls[1][1].body.get('request_id')).not.toBe(send.mock.calls[2][1].body.get('request_id'));
  });

  it('honors Retry-After without sending an automatic or early retry', async () => {
    const send = vi.fn().mockResolvedValueOnce(response(429, { success: false }, { 'Retry-After': '30' })).mockResolvedValue(success()); vi.stubGlobal('fetch', send);
    const now = vi.spyOn(Date, 'now').mockReturnValue(100000);
    const submit = createRecruitmentSubmission();
    await expect(submit(data, [pdf()])).rejects.toMatchObject({ retryAfter: 30 });
    await expect(submit(data, [pdf()])).rejects.toMatchObject({ retryAfter: 30 });
    expect(send).toHaveBeenCalledTimes(1);
    now.mockReturnValue(130001); await submit(data, [pdf()]);
    expect(send.mock.calls[0][1].body.get('request_id')).toBe(send.mock.calls[1][1].body.get('request_id'));
    now.mockRestore();
  });

  it.each([400, 403, 408, 413, 415, 500, 503])('surfaces HTTP %s without losing the retry ID', async status => {
    const send = vi.fn().mockResolvedValue(response(status, { success: false, message: 'سبب تجريبي' })); vi.stubGlobal('fetch', send);
    await expect(createRecruitmentSubmission()(data, [pdf()])).rejects.toThrow('سبب تجريبي');
    expect(JSON.parse(sessionStorage.getItem('weaa_hr_application_retry')!).request_id).toBeTruthy();
  });

  it('does not claim success for malformed success replies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(201, { success: true })));
    await expect(createRecruitmentSubmission()(data, [pdf()])).rejects.toThrow('تعذر تأكيد');
  });

  it('validates HR limits, international phones and file counts before sending', () => {
    expect(validateRecruitment({ ...data, phone: '+20 (100) 000-0000' }, [pdf()]).phone).toBe('+20 (100) 000-0000');
    for (const invalid of [{ name: 'أ' }, { city: 'أ' }, { job_title: 'أ' }, { education: 'أ' }, { notes: ' ' }, { notes: 'أ'.repeat(4001) }, { phone: '1234567' }, { phone: '1'.repeat(16) }, { name: '<b>اسم</b>' }]) expect(() => validateRecruitment({ ...data, ...invalid }, [pdf()])).toThrow();
    expect(() => validateRecruitment(data, [])).toThrow();
    expect(() => validateRecruitment(data, [pdf(), pdf(), pdf(), pdf()])).toThrow();
    expect(() => validateRecruitment(data, [new File(['word'], 'cv.doc')])).toThrow();
    const oversized = pdf(); Object.defineProperty(oversized, 'size', { value: 5242881 });
    expect(() => validateRecruitment(data, [oversized])).toThrow('يتجاوز');
  });
});
