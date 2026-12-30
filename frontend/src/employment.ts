import type { FormDefinition, HomeCard } from './types';

// Keep the original URL and request slug so historical applications remain in the same dashboard section.
export const employmentPath = '/join-us/join-accountant';
export const employmentForm: FormDefinition = {
  id: 'form:join-accountant', slug: 'join-accountant', title: 'نموذج التوظيف',
  description: 'قدّم بياناتك وخبراتك وسيرتك الذاتية للتوظيف في فريق وعاء.',
  audience: 'طلبات التوظيف', kind: 'join', enabled: true, submissionType: 'supabase',
  fields: [
    { key: 'name', label: 'الاسم', type: 'text', required: true, options: [] },
    { key: 'phone', label: 'الجوال', type: 'phone', required: true, options: [] },
    { key: 'email', label: 'البريد الإلكتروني', type: 'email', required: true, options: [] },
    { key: 'experience', label: 'الخبرة', type: 'textarea', required: true, options: [] },
    { key: 'cv', label: 'السيرة الذاتية', type: 'file', required: false, options: [] },
  ],
};
export const employmentHomepageCard: HomeCard = {
  id: 'employment', title: employmentForm.title, description: 'قدّم خبراتك وسيرتك الذاتية', imageUrl: '',
  buttonLabel: 'قدّم الآن', destinationType: 'page', target: employmentPath, enabled: true,
};
