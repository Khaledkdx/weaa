import { describe, expect, it } from 'vitest';
import { normalizeCms } from './data';
import { saudiMobile, normalizeDigits } from './forms';
import { seed } from './seed';

describe('CMS compatibility', () => {
  it('restores the legacy CV form separately while retaining courier recruitment and historical links', () => {
    const legacy = { ...seed.joinForms[0], id: 'form:join-accountant', slug: 'join-accountant', title: 'إذا كنت محاسبًا', submissionType: 'supabase' };
    const section = { ...seed.homepageSections.find(section => section.id === 'join')!, cards: [{ ...seed.homepageSections[0].cards[0], destinationType: 'form', target: 'form:join-accountant' }] };
    const couriers = seed.joinForms.slice(1, 3);
    const raw = { ...seed, employmentFormRestored: false, joinForms: [legacy, ...couriers], homepageSections: [section] };
    const result = normalizeCms(raw);
    expect(result.joinForms.map(form => form.slug)).toEqual(['jobs', 'join-accountant', 'courier-internal', 'courier-external']);
    expect(result.joinForms.slice(2)).toEqual(couriers);
    expect(result.joinForms[1].title).toBe('نموذج التوظيف');
    expect(result.joinForms[1].fields.map(field => field.key)).toEqual(['name', 'phone', 'email', 'experience', 'cv']);
    expect(result.homepageSections[0].cards).toHaveLength(1);
    expect(result.homepageSections[0].cards[0]).toMatchObject({ title: 'نموذج التوظيف', target: '/join-us/join-accountant' });
    expect(normalizeCms(result)).toEqual(result);
    const both = normalizeCms({ ...raw, joinForms: [seed.joinForms[0], legacy, ...couriers] });
    expect(both.joinForms.filter(form => form.slug === 'jobs')).toHaveLength(1);
    expect(both.joinForms.filter(form => form.slug === 'join-accountant')).toHaveLength(1);
    expect(raw.joinForms[0].title).toBe('إذا كنت محاسبًا');
  });
  it('makes the saved employment CV optional once and keeps later dashboard edits', () => {
    const withCv = (required: boolean) => seed.joinForms.map(form => form.slug !== 'join-accountant' ? form : { ...form, fields: form.fields.map(field => field.key === 'cv' ? { ...field, required } : field) });
    const cv = (content: ReturnType<typeof normalizeCms>) => content.joinForms.find(form => form.slug === 'join-accountant')!.fields.find(field => field.key === 'cv')!.required;
    const result = normalizeCms({ ...seed, employmentCvOptional: undefined, joinForms: withCv(true) });
    expect(cv(result)).toBe(false);
    expect(result.joinForms).toEqual(seed.joinForms);
    expect(cv(normalizeCms({ ...seed, joinForms: withCv(true) }))).toBe(true);
  });
  it('restores a missing employment form and home card once into the current saved CMS', () => {
    const raw = { ...seed, employmentFormRestored: undefined, joinForms: seed.joinForms.filter(form => form.slug !== 'join-accountant'), homepageSections: seed.homepageSections.map(section => ({ ...section, cards: section.cards.filter(card => card.target !== '/join-us/join-accountant') })) };
    const result = normalizeCms(raw);
    expect(result.joinForms).toEqual(seed.joinForms);
    expect(result.homepageSections.find(section => section.id === 'join')?.cards.filter(card => card.target === '/join-us/join-accountant')).toHaveLength(1);
    expect(result.joinForms[0]).toEqual(seed.joinForms[0]);
    expect(normalizeCms(result)).toEqual(result);
  });
  it('renames the saved default employment title without changing its fields or availability', () => {
    const saved = { ...seed.joinForms[3], title: 'للتوظيف', enabled: false, fields: seed.joinForms[3].fields.slice(0, 3) };
    const result = normalizeCms({ ...seed, joinForms: [saved] });
    expect(result.joinForms).toEqual([{ ...saved, title: 'نموذج التوظيف' }]);
    expect(normalizeCms(result)).toEqual(result);
  });
  it('preserves later employment edits and removals after the one-time restoration', () => {
    const edited = { ...seed.joinForms[3], title: 'توظيف الفريق', enabled: false, fields: seed.joinForms[3].fields.slice(0, 3) };
    expect(normalizeCms({ ...seed, joinForms: [edited] }).joinForms).toEqual([edited]);
    const result = normalizeCms({ ...seed, joinForms: [], homepageSections: seed.homepageSections.map(section => ({ ...section, cards: [] })) });
    expect(result.joinForms).toEqual([]);
    expect(result.homepageSections.every(section => section.cards.length === 0)).toBe(true);
  });
  it('updates a saved employee jobs listing to the new courier fields without touching other forms', () => {
    const oldJobs = { ...seed.joinForms[0], title: 'التقديم على وظيفة', submissionType: 'hr-job', fields: [{ key: 'cv_files', label: 'السيرة الذاتية', type: 'file' as const, required: true, options: [] }] };
    const result = normalizeCms({ ...seed, joinForms: [oldJobs, ...seed.joinForms.slice(1)] });
    expect(result.joinForms[0].title).toBe('توظيف المناديب السعوديين');
    expect(result.joinForms[0].submissionType).toBe('dashboard-courier');
    expect(result.joinForms[0].fields.some(field => field.key === 'social_insurance_registered')).toBe(true);
    expect(result.joinForms[0].fields.some(field => field.key === 'cv_files')).toBe(false);
    expect(result.joinForms.slice(1)).toEqual(seed.joinForms.slice(1));
  });
  it('preserves current content and homepage order', () => {
    const result = normalizeCms({ ...seed, homepageSections: [seed.homepageSections[1], seed.homepageSections[0]], company: { ...seed.company, nameAr: 'عنوان معدل' } });
    expect(result.company.nameAr).toBe('عنوان معدل');
    expect(result.homepageSections.map(section => section.id)).toEqual(['founder', 'intro']);
  });
  it('replaces the earlier headquarters texts with the address on the map, and keeps an address set in the dashboard', () => {
    for (const old of ['جدة، حي المروة، شارع عبدالله اليماني', 'الرياض, حي الملز , شارع صلاح الدين الايوبي']) {
      const result = normalizeCms({ ...seed, company: { ...seed.company, headquarters: old, mapUrl: '', mapLocation: '' } });
      expect(result.company.headquarters).toBe('الرياض، حي الملز، طريق صلاح الدين الأيوبي، 12836');
      expect(result.company.mapLocation).toBe('24.6680315,46.7308749');
    }
    expect(normalizeCms({ ...seed, company: { ...seed.company, headquarters: 'الرياض، حي العليا' } }).company.headquarters).toBe('الرياض، حي العليا');
  });
  it('removes the old heavy transport card without changing other homepage cards', () => {
    const transport = seed.homepageSections.find(section => section.id === 'transport')!;
    const legacy = { ...transport, cards: [{ ...transport.cards[0], id: 'transport-0', title: 'النقل الثقيل' }, ...transport.cards] };
    const result = normalizeCms({ ...seed, homepageSections: [legacy], heavyTransportCardRemoved: false });
    expect(result.homepageSections[0].cards).toEqual(transport.cards);
    expect(normalizeCms(result).homepageSections[0].cards).toEqual(transport.cards);
    expect(seed.homepageSections.find(section => section.id === 'transport')?.cards.some(card => card.title === 'النقل الثقيل')).toBe(false);
  });
  it('moves only the three legacy services out of light without deleting them', () => {
    const oldItems = seed.generalInfo.map(item => ({ ...item, serviceCategory: 'light' }));
    const result = normalizeCms({ ...seed, generalInfo: oldItems, lightServicesUnlisted: false });
    expect(result.generalInfo.filter(item => item.serviceCategory === 'light').map(item => item.slug)).toEqual(['delivery', 'advisory']);
    expect(result.generalInfo.filter(item => item.serviceCategory === 'unlisted').map(item => item.slug)).toEqual(['warehousing', 'intercity', 'international']);
    expect(result.generalInfo.map(item => item.titleAr)).toEqual(oldItems.map(item => item.titleAr));
    expect(normalizeCms(result).generalInfo).toEqual(result.generalInfo);
  });
  it('also unlists the older CMS entries that have no slug', () => {
    const generalInfo = [
      { ...seed.generalInfo[0], id: 'service:التخزين', slug: undefined, serviceCategory: 'light' },
      { ...seed.generalInfo[2], id: 'service:الشحن بين المدن B2B', slug: undefined, serviceCategory: 'light' },
      { ...seed.generalInfo[3], id: 'service:الشحن الدولي', slug: undefined, serviceCategory: 'light' },
      seed.generalInfo[1],
    ];
    const result = normalizeCms({ ...seed, generalInfo, lightServicesUnlisted: false });
    expect(result.generalInfo.map(item => item.serviceCategory)).toEqual(['unlisted', 'unlisted', 'unlisted', 'light']);
    expect(result.generalInfo.map(item => item.slug)).toEqual(['warehousing', 'intercity', 'international', 'delivery']);
  });
  it('replaces the old company contact number in saved CMS content', () => {
    const result = normalizeCms({ ...seed, company: { ...seed.company, phone: '+966567018977' } });
    expect(result.company.phone).toBe('+966 11 511 0441');
    expect(normalizeCms({ ...seed, company: { ...seed.company, phone: '+966 12 345 6789' } }).company.phone).toBe('+966 12 345 6789');
  });
  it('does not restore removed join forms after migration', () => {
    const result = normalizeCms({ ...seed, joinForms: [], accountantFormMigrated: true, courierFormsMigrated: true });
    expect(result.joinForms).toEqual([]);
  });
  it('does not restore deleted pages after saving', () => {
    const result = normalizeCms({ ...seed, pages: { home: seed.pages.home } });
    expect(Object.keys(result.pages)).toEqual(['home']);
  });
  it('adds courier forms once to old content', () => {
    const result = normalizeCms({ joinForms: [], accountantFormMigrated: true, employmentFormRestored: true });
    expect(result.joinForms.map(form => form.slug)).toEqual(['courier-internal', 'courier-external']);
  });
  it('adds car labels to a saved internal form without overwriting edits or touching external', () => {
    const internal = { ...seed.joinForms[1], fields: seed.joinForms[1].fields.filter(field => !['owns_car', 'car_model', 'car_year'].includes(field.key)).map(field => field.key === 'name' ? { ...field, label: 'اسم المتقدم' } : field) };
    const external = structuredClone(seed.joinForms[2]);
    const raw = { ...seed, joinForms: [internal, external], courierCarFieldsMigrated: false };
    const result = normalizeCms(raw);
    expect(result.joinForms[0].fields.find(field => field.key === 'name')?.label).toBe('اسم المتقدم');
    expect(result.joinForms[0].fields.slice(-3).map(field => field.key)).toEqual(['owns_car', 'car_model', 'car_year']);
    expect(result.joinForms[1]).toEqual(external);
    expect(normalizeCms(result).joinForms[0].fields).toEqual(result.joinForms[0].fields);
    expect(internal.fields).toHaveLength(seed.joinForms[1].fields.length - 3);
  });
  it('does not restore a deleted courier form while migrating car fields', () => {
    const result = normalizeCms({ ...seed, joinForms: [], courierCarFieldsMigrated: false });
    expect(result.joinForms).toEqual([]);
  });
  it('adds the sponsorship label to saved internal forms once and preserves custom labels', () => {
    const internal = { ...seed.joinForms[1], fields: seed.joinForms[1].fields.filter(field => field.key !== 'sponsorship_transfer_count').map(field => field.key === 'city' ? { ...field, label: 'أماكن العمل' } : field) };
    const external = structuredClone(seed.joinForms[2]);
    const result = normalizeCms({ ...seed, joinForms: [internal, external], courierInternalDetailsMigrated: false });
    expect(result.joinForms[0].fields.find(field => field.key === 'sponsorship_transfer_count')?.required).toBe(false);
    expect(result.joinForms[0].fields.find(field => field.key === 'city')?.label).toBe('أماكن العمل');
    expect(result.joinForms[1]).toEqual(external);
    expect(normalizeCms(result).joinForms[0].fields).toEqual(result.joinForms[0].fields);
    expect(internal.fields.some(field => field.key === 'sponsorship_transfer_count')).toBe(false);
  });
  it('renames only legacy city and relocation labels', () => {
    const internal = { ...seed.joinForms[1], fields: seed.joinForms[1].fields.map(field => field.key === 'city' ? { ...field, label: 'المدينة' } : field.key === 'can_relocate' ? { ...field, label: 'قابلية الانتقال' } : field) };
    const result = normalizeCms({ ...seed, joinForms: [internal], courierInternalDetailsMigrated: false });
    expect(result.joinForms[0].fields.find(field => field.key === 'city')?.label).toBe('المدن');
    expect(result.joinForms[0].fields.find(field => field.key === 'can_relocate')?.label).toBe('قابلية الانتقال لمدينة أخرى');
  });
  it('adds the current profession to saved external forms once without overwriting edits', () => {
    const external = { ...seed.joinForms[2], fields: seed.joinForms[2].fields.filter(field => field.key !== 'profession').map(field => field.key === 'education' ? { ...field, label: 'المؤهل الدراسي' } : field) };
    const result = normalizeCms({ ...seed, joinForms: [external], courierExternalProfessionMigrated: false });
    expect(result.joinForms[0].fields.map(field => field.key)).toEqual(seed.joinForms[2].fields.map(field => field.key));
    expect(result.joinForms[0].fields.find(field => field.key === 'education')?.label).toBe('المؤهل الدراسي');
    expect(result.joinForms[0].fields.find(field => field.key === 'profession')?.label).toBe('المهنة الحالية');
    expect(normalizeCms(result).joinForms[0].fields).toEqual(result.joinForms[0].fields);
    expect(normalizeCms({ ...seed, joinForms: [], courierExternalProfessionMigrated: false }).joinForms).toEqual([]);
  });
});

describe('courier phone input', () => {
  it('normalizes Arabic and Persian digits', () => {
    expect(normalizeDigits('٥٠۱۲')).toBe('5012');
  });
  it('accepts Saudi local and international prefixes', () => {
    expect(saudiMobile('٠٥٦٧٠١٨٩٧٧')).toBe('567018977');
    expect(saudiMobile('+966 567018977')).toBe('567018977');
  });
});
