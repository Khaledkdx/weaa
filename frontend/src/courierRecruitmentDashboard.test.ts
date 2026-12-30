import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCourierDashboardSubmission } from './courierRecruitmentDashboard';
import { createJoinRequest } from './data';
import { emptyCourierRecruitmentFiles, type CourierRecruitmentDraft } from './courierRecruitment';
import { joinRequestGroup } from './requestRouting';

vi.mock('./data', () => ({ createJoinRequest: vi.fn().mockResolvedValue(undefined) }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });
const draft = (): CourierRecruitmentDraft => ({
  values: { name: 'متقدم وهمي', phone: '+٩٦٦٥٠٠٠٠٠٠٠٠', identity_number: '٢٠٠٠٠٠٠٠٠٠', city: 'الرياض', owns_car: '0', profession: 'مندوب', marital_status: 'single', social_insurance_registered: '1', license_type: 'light' },
  anywhere: false, relocationCities: ['جدة', 'الرياض'],
  files: { ...emptyCourierRecruitmentFiles(), identity_files: [new File(['%PDF'], 'identity-demo.pdf')], license_files: [new File(['%PDF'], 'license-demo.pdf')] },
});

describe('courier recruitment dashboard delivery', () => {
  it('saves every field and document to the courier dashboard without any external API fetch', async () => {
    const send = vi.fn(); vi.stubGlobal('fetch', send);
    const receipt = await createCourierDashboardSubmission()(draft());
    expect(send).not.toHaveBeenCalled();
    const [request, documents] = vi.mocked(createJoinRequest).mock.calls[0];
    expect(request).toMatchObject({ form_slug: 'courier-recruitment', form_title: 'توظيف المناديب السعوديين', name: 'متقدم وهمي', phone: '+966500000000', email: '', status: 'طلب جديد', fields: {
      'رقم الهوية': '2000000000', 'المدينة الحالية': 'الرياض', 'هل تمتلك سيارة؟': 'لا', 'المهنة': 'مندوب', 'الحالة الاجتماعية': 'أعزب', 'هل مسجل بالتأمينات؟': 'نعم', 'نوع الرخصة': 'نقل خفيف', 'إمكانية التنقل بين المدن': 'جدة، الرياض',
    } });
    expect(documents).toEqual([
      expect.objectContaining({ key: 'identity_files_1', label: 'الهوية (1)', file: expect.any(File) }),
      expect.objectContaining({ key: 'license_files_1', label: 'رخصة السير (1)', file: expect.any(File) }),
    ]);
    expect(joinRequestGroup(request.form_slug)).toBe('courierRequests');
    expect(receipt).toEqual({ message: 'تم استلام طلب توظيفك بنجاح' });
  });
  it('keeps the upload cache on a failed save and reports success only after the dashboard save succeeds', async () => {
    vi.mocked(createJoinRequest).mockRejectedValueOnce(new Error('تعذر حفظ الطلب')).mockResolvedValueOnce(undefined);
    const submit = createCourierDashboardSubmission();
    const input = draft();
    await expect(submit(input)).rejects.toThrow('تعذر حفظ الطلب');
    const cache = vi.mocked(createJoinRequest).mock.calls[0][2]!;
    cache.set(input.files.identity_files[0], 'join-forms/demo/identity_files_1.pdf');
    await submit(input);
    expect(vi.mocked(createJoinRequest).mock.calls[1][2]).toBe(cache);
    expect(cache.size).toBe(0);
  });
  it('distinguishes all-Kingdom relocation from an unspecified preference and includes optional documents', async () => {
    const input = draft(); input.anywhere = true;
    input.files.photo_files.push(new File(['photo'], 'photo-demo.jpg'));
    input.files.additional_files.push(new File(['%PDF'], 'extra-demo.pdf'));
    const submit = createCourierDashboardSubmission();
    await submit(input);
    expect(vi.mocked(createJoinRequest).mock.calls[0][0].fields['إمكانية التنقل بين المدن']).toBe('جميع مناطق المملكة');
    expect(vi.mocked(createJoinRequest).mock.calls[0][1]).toHaveLength(4);
    input.anywhere = false; input.relocationCities = []; await submit(input);
    expect(vi.mocked(createJoinRequest).mock.calls[1][0].fields['إمكانية التنقل بين المدن']).toBe('لم يحدد');
  });
});
