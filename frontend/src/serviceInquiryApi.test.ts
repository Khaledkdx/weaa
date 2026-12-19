import { afterEach, describe, expect, it, vi } from 'vitest';
import { serviceInquiryPayload, submitServiceInquiry } from './serviceInquiryApi';
import { createServiceRequest } from './data';
import type { DeliveryCache } from './requestDelivery';
import type { VehicleSelections } from './serviceInquiry';
vi.mock('./data', () => ({ createServiceRequest: vi.fn().mockResolvedValue(undefined) }));

const details = { name: ' أحمد ', company: ' شركة مثال ', phone: '٠٥١٢٣٤٥٦٧٨', city: ' جدة ' };
const selected = ['ترخيص النقل الخفيف للبضائع على الطرق البرية', 'عقد الهرم الماسي'];

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('service inquiry API', () => {
  it('normalizes the phone and sends the selected services to the public endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);

    await submitServiceInquiry(details, selected);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith('https://app.swarsafqa.com/api/public/customer-service-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: expect.any(String),
      credentials: 'omit',
    });
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.name).toBe('أحمد');
    expect(sent.phone).toBe('+966512345678');
    expect(sent.details).toContain(`تاريخ الطلب: ${sent.created_at_label}`);
    expect(sent.details).toContain('اسم الشركة: شركة مثال\n\nالمدينة: جدة');
    expect(createServiceRequest).toHaveBeenCalledWith(expect.objectContaining({ service_slug: 'logistics-inquiry', details: expect.stringContaining('الربط الخارجي: تم الإرسال') }));
    expect(serviceInquiryPayload(details, selected, undefined, new Date('2026-10-14T12:00:00Z'))).toEqual({
      service_slug: 'logistics-inquiry', service_title: 'طلب خدمات لوجستية',
      name: 'أحمد', phone: '+966512345678', email: '',
      details: 'اسم الشركة: شركة مثال\n\nالمدينة: جدة\n\nتاريخ الطلب: 14/10/2026, 15:00\n\nالتراخيص:\nالنقل الخفيف\n- ترخيص النقل الخفيف للبضائع على الطرق البرية\n\nالاستثمار:\n- عقد الهرم الماسي',
      status: 'طلب جديد', created_at_label: '14/10/2026, 15:00',
    });
  });

  it('records an external rejection in the dashboard without losing the local request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 422, json: async () => ({ success: false, message: 'اختر خدمة صحيحة' }) }));
    await submitServiceInquiry(details, selected);
    expect(createServiceRequest).toHaveBeenCalledWith(expect.objectContaining({ details: expect.stringContaining('سبب التعذر: اختر خدمة صحيحة') }));
  });

  it('saves locally even if the external connection fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await submitServiceInquiry(details, selected);
    expect(createServiceRequest).toHaveBeenCalledWith(expect.objectContaining({ details: expect.stringContaining('الربط الخارجي: يحتاج متابعة') }));
  });

  it('fails if the dashboard cannot save and does not duplicate an accepted upstream request on retry', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(createServiceRequest).mockRejectedValueOnce(new Error('تعذر حفظ الطلب'));
    const cache: DeliveryCache = { current: null };
    await expect(submitServiceInquiry(details, selected, undefined, cache)).rejects.toThrow('تعذر حفظ الطلب');
    await submitServiceInquiry(details, selected, undefined, cache);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(createServiceRequest).toHaveBeenCalledTimes(2);
  });

  it('sends the requirements of each selected car service to both destinations', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    const vehicles: VehicleSelections = {
      'سيارات إيجار شهري': { vehicleType: 'سيدان', modelYear: '2020', plateType: '', count: '1', contractDuration: '6 أشهر' },
      'سيارات تنتهي بالتمليك': { vehicleType: 'فان', modelYear: '2026', plateType: 'لوح صفراء', count: '100', contractDuration: '36 شهرًا' },
    };
    const types = ['سيارات إيجار شهري', 'سيارات تنتهي بالتمليك'];
    await submitServiceInquiry(details, types, undefined, undefined, vehicles);
    const request = JSON.parse(fetchMock.mock.calls[0][1].body);
    const vehicleDetails = 'مركبات:\nنقل خفيف\n- سيارات إيجار شهري\n  نوع السيارات: سيدان\n  موديل التصنيع: 2020\n  نوع لوحة السيارة: غير محدد\n  عدد السيارات المطلوب: 1\n  مدة العقد المتوقع: 6 أشهر\n- سيارات تنتهي بالتمليك\n  نوع السيارات: فان\n  موديل التصنيع: 2026\n  نوع لوحة السيارة: لوح صفراء\n  عدد السيارات المطلوب: 100\n  مدة العقد المتوقع: 36 شهرًا';
    expect(request.details).toContain(vehicleDetails);
    expect(createServiceRequest).toHaveBeenCalledWith(expect.objectContaining({ details: expect.stringContaining(vehicleDetails) }));
    await submitServiceInquiry(details, [types[0]], undefined, undefined, vehicles);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).details).not.toContain('فان');
  });

  it('rejects invalid required vehicle fields and out-of-range choices before submission', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const type = 'سيارات إيجار شهري';
    const valid = { vehicleType: 'سيدان', modelYear: '2026', plateType: '', count: '1', contractDuration: '6 أشهر' };
    for (const invalid of [{ vehicleType: ' ' }, { modelYear: '2019' }, { modelYear: '2027' }, { plateType: 'أخرى' }, { count: '0' }, { count: '101' }, { count: '1.5' }, { contractDuration: '' }]) {
      await expect(submitServiceInquiry(details, [type], undefined, undefined, { [type]: { ...valid, ...invalid } })).rejects.toThrow('أدخل قيمة صحيحة');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createServiceRequest).not.toHaveBeenCalled();
  });
});
