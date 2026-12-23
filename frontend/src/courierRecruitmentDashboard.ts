import { createJoinRequest } from './data';
import { courierRecruitmentAttachments, courierRecruitmentFields, courierRecruitmentOptions, courierRecruitmentSlug, courierRecruitmentTitle, validateCourierRecruitment, type CourierRecruitmentDraft, type CourierRecruitmentReceipt } from './courierRecruitment';

// Reuse the site's private attachment storage and dashboard. No external recruitment API is called.
export function createCourierDashboardSubmission() {
  const uploads = new Map<File, string>();
  return async (input: CourierRecruitmentDraft): Promise<CourierRecruitmentReceipt> => {
    const draft = validateCourierRecruitment(input);
    const fields: Record<string, string> = {};
    for (const field of courierRecruitmentFields) {
      if (field.key === 'name' || field.key === 'phone') continue;
      const value = draft.values[field.key];
      fields[field.label] = courierRecruitmentOptions[field.key]?.[value] || value;
    }
    fields['إمكانية التنقل بين المدن'] = draft.anywhere ? 'جميع مناطق المملكة' : draft.relocationCities.join('، ') || 'لم يحدد';
    const documents = courierRecruitmentAttachments.flatMap(attachment => draft.files[attachment.key].map((file, index) => ({
      key: `${attachment.key}_${index + 1}`, label: `${attachment.label} (${index + 1})`, file,
    })));
    await createJoinRequest({
      form_slug: courierRecruitmentSlug,
      form_title: courierRecruitmentTitle,
      name: draft.values.name,
      phone: draft.values.phone,
      email: '',
      fields,
      status: 'طلب جديد',
      created_at_label: new Date().toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' }),
    }, documents, uploads);
    uploads.clear();
    return { message: 'تم استلام طلب توظيفك بنجاح' };
  };
}
