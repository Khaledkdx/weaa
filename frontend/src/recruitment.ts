import type { FormDefinition } from './types';
import { courierRecruitmentAttachments, courierRecruitmentFields, courierRecruitmentOptions, courierRecruitmentTitle } from './courierRecruitment';

export const recruitmentPath = '/join-us/jobs';
export const recruitmentFields = [
  { key: 'name', label: 'الاسم الكامل', min: 2, max: 160, autoComplete: 'name' },
  { key: 'phone', label: 'رقم الهاتف مع رمز البلد', min: 8, max: 40, autoComplete: 'tel' },
  { key: 'city', label: 'المدينة', min: 2, max: 100, autoComplete: 'address-level2' },
  { key: 'job_title', label: 'الوظيفة المطلوبة', min: 2, max: 160, autoComplete: 'off' },
  { key: 'education', label: 'المؤهل التعليمي', min: 2, max: 160, autoComplete: 'off' },
  { key: 'notes', label: 'ملاحظات', min: 1, max: 4000, autoComplete: 'off' },
] as const;
export type RecruitmentData = Record<typeof recruitmentFields[number]['key'], string>;
export const emptyRecruitmentData: RecruitmentData = { name: '', phone: '', city: '', job_title: '', education: '', notes: '' };
export const recruitmentForm: FormDefinition = {
  id: 'form:jobs', slug: 'jobs', title: courierRecruitmentTitle,
  description: 'سجّل بياناتك وأرفق الهوية ورخصة السير للتقديم على فرص العمل مع فريق مناديب وعاء.',
  audience: 'فرص العمل مع فريق المناديب', kind: 'join', enabled: true, submissionType: 'dashboard-courier',
  fields: [
    ...courierRecruitmentFields.map(field => ({ key: field.key, label: field.label, type: field.type === 'select' ? 'select' as const : field.type === 'tel' ? 'phone' as const : 'text' as const, required: true, options: Object.values(courierRecruitmentOptions[field.key] || {}) })),
    { key: 'relocationCities', label: 'إمكانية التنقل بين المدن', type: 'text', required: false, options: [] },
    ...courierRecruitmentAttachments.map(attachment => ({ key: attachment.key, label: attachment.label, type: 'file' as const, required: attachment.required, options: [] })),
  ],
};
