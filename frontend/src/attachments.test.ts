import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ upload: vi.fn(), insert: vi.fn(), getSession: vi.fn(), sign: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({
  storage: { from: () => ({ upload: mocks.upload, createSignedUrl: mocks.sign }) },
  auth: { getSession: mocks.getSession }, from: () => ({ insert: mocks.insert }),
}) }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); vi.clearAllMocks(); });
function configure() {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test'); vi.stubEnv('VITE_ATTACHMENTS_PROVIDER', 'r2');
}
describe('R2 request attachments', () => {
  it('stores R2 references with the request and reuses successful uploads when saving is retried', async () => {
    configure();
    const path = 'r2:company-sales/00000000-0000-4000-8000-000000000001/cr.pdf';
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ path }) }); vi.stubGlobal('fetch', fetcher);
    mocks.insert.mockResolvedValueOnce({ error: {} }).mockResolvedValueOnce({ error: null });
    const { submitCompanySale } = await import('./data');
    const documents = [{ key: 'cr', label: 'السجل', file: new File(['%PDF-'], 'cr.pdf', { type: 'application/pdf' }) }];
    const request = { form_slug: 'company-sale-executive', form_title: 'تنفيذي', name: 'test', phone: '123', email: '', fields: {}, status: 'طلب جديد' };
    const uploads = new Map<File, string>();
    await expect(submitCompanySale(request, documents, uploads)).rejects.toThrow('تعذر حفظ الطلب');
    await submitCompanySale(request, documents, uploads);
    expect(fetcher).toHaveBeenCalledTimes(1); expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.insert.mock.calls[1][0].fields).toEqual({ 'company_document:السجل': path });
  });
  it('does not save a partial request when R2 rejects the upload', async () => {
    configure(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    const { createJoinRequest } = await import('./data');
    await expect(createJoinRequest({ form_slug: 'join', form_title: '', name: '', phone: '', email: '', fields: {}, status: 'طلب جديد' }, [{ key: 'id', label: 'الهوية', file: new File(['%PDF-'], 'id.pdf', { type: 'application/pdf' }) }])).rejects.toThrow('تعذر رفع الهوية');
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it('sends the admin session to the backend when opening private R2 attachments', async () => {
    configure(); mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } }, error: null });
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ url: 'https://private.r2.cloudflarestorage.com/file?signature=temporary' }) });
    vi.stubGlobal('fetch', fetcher);
    const { signRequestAttachment } = await import('./attachments');
    expect(await signRequestAttachment('r2:join-forms/test/id.pdf')).toContain('https://');
    expect(fetcher).toHaveBeenCalledWith('/api/attachments/sign', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer session-token' }) }));
  });
  it('keeps historical Supabase attachments on the legacy path', async () => {
    configure(); mocks.sign.mockResolvedValue({ data: { signedUrl: 'https://legacy.example/file' }, error: null });
    const { signRequestAttachment } = await import('./attachments');
    expect(await signRequestAttachment('join-forms/old/identity.pdf')).toBe('https://legacy.example/file');
    expect(mocks.getSession).not.toHaveBeenCalled();
  });
});
