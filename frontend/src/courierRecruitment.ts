// These are local form keys. They are not an asserted contract for the external courier or HR APIs.
export const courierRecruitmentTitle = 'توظيف المناديب السعوديين';
export const courierRecruitmentSlug = 'courier-recruitment';
export const courierRecruitmentFields = [
  { key: 'name', label: 'الاسم', type: 'text', max: 160 },
  { key: 'phone', label: 'رقم التواصل', type: 'tel', max: 40 },
  { key: 'identity_number', label: 'رقم الهوية', type: 'text', max: 10 },
  { key: 'city', label: 'المدينة الحالية', type: 'text', max: 100 },
  { key: 'owns_car', label: 'هل تمتلك سيارة؟', type: 'select', max: 1 },
  { key: 'profession', label: 'المهنة', type: 'text', max: 160 },
  { key: 'marital_status', label: 'الحالة الاجتماعية', type: 'select', max: 20 },
  { key: 'social_insurance_registered', label: 'هل مسجل بالتأمينات؟', type: 'select', max: 1 },
  { key: 'license_type', label: 'نوع الرخصة', type: 'select', max: 20 },
] as const;
export type CourierRecruitmentKey = typeof courierRecruitmentFields[number]['key'];
export type CourierRecruitmentValues = Record<CourierRecruitmentKey, string>;
export const emptyCourierRecruitmentValues: CourierRecruitmentValues = {
  name: '', phone: '', identity_number: '', city: '', owns_car: '', profession: '', marital_status: '', social_insurance_registered: '', license_type: '',
};
export const courierRecruitmentOptions: Partial<Record<CourierRecruitmentKey, Record<string, string>>> = {
  owns_car: { '1': 'نعم', '0': 'لا' },
  social_insurance_registered: { '1': 'نعم', '0': 'لا' },
  marital_status: { single: 'أعزب', married: 'متزوج', divorced: 'مطلق', widowed: 'أرمل' },
  license_type: { private: 'خصوصي', public: 'عمومي', light: 'نقل خفيف', heavy: 'نقل ثقيل', motorcycle: 'دراجة نارية', equipment: 'معدات / أشغال عامة', none: 'لا توجد رخصة', other: 'أخرى' },
};
export const courierRecruitmentAttachments = [
  { key: 'identity_files', label: 'الهوية', required: true },
  { key: 'license_files', label: 'رخصة السير', required: true },
  { key: 'photo_files', label: 'الصورة الشخصية', required: false },
  { key: 'additional_files', label: 'مستندات أخرى', required: false },
] as const;
export type CourierRecruitmentAttachmentKey = typeof courierRecruitmentAttachments[number]['key'];
export type CourierRecruitmentFiles = Record<CourierRecruitmentAttachmentKey, File[]>;
export const emptyCourierRecruitmentFiles = (): CourierRecruitmentFiles => ({ identity_files: [], license_files: [], photo_files: [], additional_files: [] });
export type CourierRecruitmentDraft = {
  values: CourierRecruitmentValues;
  relocationCities: string[];
  anywhere: boolean;
  files: CourierRecruitmentFiles;
};
export type CourierRecruitmentReceipt = { message: string; application_code?: string };
const digits = (value: string) => value.replace(/[٠-٩۰-۹]/g, digit => String(Math.max('٠١٢٣٤٥٦٧٨٩'.indexOf(digit), '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))));

export function validateCourierRecruitment(draft: CourierRecruitmentDraft): CourierRecruitmentDraft {
  const values = Object.fromEntries(courierRecruitmentFields.map(field => [field.key, draft.values[field.key].trim()])) as CourierRecruitmentValues;
  values.phone = digits(values.phone);
  values.identity_number = digits(values.identity_number);
  for (const field of courierRecruitmentFields) {
    const value = values[field.key];
    if (!value) throw new Error(`أدخل ${field.label.replace('؟', '')}.`);
    if (value.length > field.max || /<[^>]*>/.test(value)) throw new Error(`تحقق من ${field.label.replace('؟', '')}.`);
    const options = courierRecruitmentOptions[field.key];
    if (options && !Object.hasOwn(options, value)) throw new Error(`اختر قيمة صحيحة لحقل ${field.label.replace('؟', '')}.`);
  }
  if (!/^\+?[\d ()-]+$/.test(values.phone) || values.phone.replace(/\D/g, '').length < 8 || values.phone.replace(/\D/g, '').length > 15) throw new Error('أدخل رقم تواصل صحيحًا من 8 إلى 15 رقمًا، ويفضل مع رمز البلد.');
  if (!/^\d{10}$/.test(values.identity_number)) throw new Error('رقم الهوية يجب أن يتكون من 10 أرقام.');
  for (const attachment of courierRecruitmentAttachments) {
    if (attachment.required && !draft.files[attachment.key].length) throw new Error(`أرفق ${attachment.label}.`);
  }
  return { values, files: { ...draft.files }, anywhere: draft.anywhere, relocationCities: draft.anywhere ? [] : [...new Set(draft.relocationCities)] };
}
