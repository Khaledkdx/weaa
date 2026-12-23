import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CourierRecruitmentForm } from './courierRecruitmentForm';
import { courierRecruitmentFields } from './courierRecruitment';
import { createJoinRequest } from './data';

vi.mock('./data', () => ({ createJoinRequest: vi.fn().mockResolvedValue(undefined) }));
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function file(name: string) {
  const value = new File(['%PDF-1.4'], name, { type: 'application/pdf' });
  Object.defineProperty(value, 'slice', { value: () => ({ arrayBuffer: async () => new Uint8Array([37, 80, 68, 70, 45]).buffer }) });
  return value;
}
function fill(container: HTMLElement) {
  vi.spyOn(HTMLFormElement.prototype, 'reportValidity').mockReturnValue(true);
  const values = { name: 'متقدم اختبار', phone: '+٩٦٦٥٠٠٠٠٠٠٠٠', identity_number: '٢٠٠٠٠٠٠٠٠٠', city: 'الرياض', owns_car: '0', profession: 'مندوب', marital_status: 'single', social_insurance_registered: '0', license_type: 'light' };
  for (const [name, value] of Object.entries(values)) fireEvent.change(container.querySelector(`[name="${name}"]`)!, { target: { value } });
  return values;
}
describe('replacement courier recruitment form', () => {
  it('saves through the dashboard by default without contacting an external recruitment API', async () => {
    const network = vi.fn(); vi.stubGlobal('fetch', network);
    const { container } = render(<CourierRecruitmentForm />); fill(container);
    fireEvent.change(container.querySelector('[name=identity_files]')!, { target: { files: [file('identity.pdf')] } });
    fireEvent.change(container.querySelector('[name=license_files]')!, { target: { files: [file('license.pdf')] } });
    fireEvent.submit(container.querySelector('form')!);
    await screen.findByText('تم استلام طلب توظيفك بنجاح');
    expect(createJoinRequest).toHaveBeenCalledWith(expect.objectContaining({ form_slug: 'courier-recruitment', name: 'متقدم اختبار' }), expect.any(Array), expect.any(Map));
    expect(network).not.toHaveBeenCalled();
  });
  it('contains only the requested fields and four attachment categories', () => {
    const { container } = render(<CourierRecruitmentForm onSubmit={vi.fn()} />);
    const names = [...container.querySelectorAll('[name]')].map(element => element.getAttribute('name'));
    expect(names).toEqual([...courierRecruitmentFields.map(field => field.key), 'identity_files', 'license_files', 'photo_files', 'additional_files']);
    expect(screen.getByText('جميع مناطق المملكة', { selector: 'label' })).toBeTruthy();
    for (const name of ['identity_files', 'license_files']) expect((container.querySelector(`[name=${name}]`) as HTMLInputElement).required).toBe(true);
    for (const name of ['photo_files', 'additional_files']) expect((container.querySelector(`[name=${name}]`) as HTMLInputElement).required).toBe(false);
  });
  it('requires identity and license files, accepts no for both yes/no questions and optional relocation', async () => {
    const submit = vi.fn().mockResolvedValue({ message: 'تم استلام طلبك' });
    const { container } = render(<CourierRecruitmentForm onSubmit={submit} />); fill(container);
    fireEvent.submit(container.querySelector('form')!);
    expect((await screen.findByRole('alert')).textContent).toContain('أرفق الهوية');
    fireEvent.change(container.querySelector('[name=identity_files]')!, { target: { files: [file('identity.pdf')] } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('أرفق رخصة السير'));
    fireEvent.change(container.querySelector('[name=license_files]')!, { target: { files: [file('license.pdf')] } });
    fireEvent.submit(container.querySelector('form')!);
    await screen.findByText('تم استلام طلبك');
    expect(submit).toHaveBeenCalledOnce();
    const draft = submit.mock.calls[0][0];
    expect(draft.values).toMatchObject({ identity_number: '2000000000', phone: '+966500000000', owns_car: '0', social_insurance_registered: '0' });
    expect(draft.relocationCities).toEqual([]); expect(draft.anywhere).toBe(false);
    expect(draft.files.photo_files).toEqual([]); expect(draft.files.additional_files).toEqual([]);
  });
  it('preserves all fields and attachments on failure and submits selected relocation preferences', async () => {
    const submit = vi.fn().mockRejectedValue(new Error('تعذر الحفظ'));
    const { container } = render(<CourierRecruitmentForm onSubmit={submit} />); fill(container);
    fireEvent.change(container.querySelector('[name=identity_files]')!, { target: { files: [file('identity.pdf')] } });
    fireEvent.change(container.querySelector('[name=license_files]')!, { target: { files: [file('license.pdf')] } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'جدة' }));
    fireEvent.submit(container.querySelector('form')!);
    await screen.findByText('تعذر الحفظ');
    expect((container.querySelector('[name=name]') as HTMLInputElement).value).toBe('متقدم اختبار');
    expect(screen.getByText('identity.pdf')).toBeTruthy();
    expect(submit.mock.calls[0][0].relocationCities).toEqual(['جدة']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'جميع مناطق المملكة' }));
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0]).toMatchObject({ anywhere: true, relocationCities: [] });
  });
});
