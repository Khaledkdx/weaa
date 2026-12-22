import type { FormDefinition } from './types';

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
  id: 'form:jobs', slug: 'jobs', title: 'التقديم على وظيفة',
  description: 'انضم إلى فريق وعاء. سجّل معلوماتك والوظيفة المطلوبة وأرفق سيرتك الذاتية ليراجعها فريق الموارد البشرية.',
  audience: 'فرص العمل في فريق وعاء', kind: 'join', enabled: true, submissionType: 'hr-job',
  fields: [
    ...recruitmentFields.map(field => ({ key: field.key, label: field.label, type: field.key === 'notes' ? 'textarea' as const : field.key === 'phone' ? 'phone' as const : 'text' as const, required: true, options: [] })),
    { key: 'cv_files', label: 'السيرة الذاتية', type: 'file', required: true, options: [] },
  ],
};
