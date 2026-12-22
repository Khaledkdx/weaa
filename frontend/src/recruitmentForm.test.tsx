import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecruitmentForm } from './recruitmentForm';
import { createRecruitmentSubmission, RecruitmentError } from './recruitmentApi';
import { recruitmentFields } from './recruitment';

vi.mock('./recruitmentApi', async importOriginal => ({ ...await importOriginal<typeof import('./recruitmentApi')>(), createRecruitmentSubmission: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function fill() {
  vi.spyOn(HTMLFormElement.prototype, 'reportValidity').mockReturnValue(true);
  for (const field of recruitmentFields) fireEvent.change(document.querySelector(`[name="${field.key}"]`)!, { target: { value: field.key === 'phone' ? '+966500000000' : 'بيانات اختبار' } });
  fireEvent.change(document.querySelector('[name=cv_files]')!, { target: { files: [new File(['%PDF'], 'sample.pdf', { type: 'application/pdf' })] } });
}
describe('HR application interaction', () => {
  it('blocks double submission while awaiting HR and displays its code', async () => {
    let complete!: (value: { application_code: string; message: string }) => void;
    const send = vi.fn().mockReturnValue(new Promise(resolve => { complete = resolve; }));
    vi.mocked(createRecruitmentSubmission).mockReturnValue(send);
    const { container } = render(<RecruitmentForm />); fill();
    fireEvent.submit(container.querySelector('form')!); fireEvent.submit(container.querySelector('form')!);
    expect(send).toHaveBeenCalledOnce(); expect(container.querySelector('fieldset')?.disabled).toBe(true);
    complete({ application_code: 'JOB-000001', message: 'تم استلام طلبك' });
    await screen.findByText('JOB-000001'); expect(container.querySelector('form')).toBeNull();
  });
  it('preserves applicant fields and files on an uncertain delivery error', async () => {
    vi.mocked(createRecruitmentSubmission).mockReturnValue(vi.fn().mockRejectedValue(new Error('أعد المحاولة بنفس البيانات')));
    const { container } = render(<RecruitmentForm />); fill(); fireEvent.submit(container.querySelector('form')!);
    await screen.findByRole('alert');
    expect((container.querySelector('[name=name]') as HTMLInputElement).value).toBe('بيانات اختبار');
    expect(screen.getByText('sample.pdf')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'إرسال طلب التوظيف' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('does not invite resubmission for a duplicate and permits a different application after edits', async () => {
    const send = vi.fn().mockRejectedValue(new RecruitmentError('يوجد طلب سابق؛ لا تحتاج إلى إعادة تقديمه.', true));
    vi.mocked(createRecruitmentSubmission).mockReturnValue(send);
    const { container } = render(<RecruitmentForm />); fill(); fireEvent.submit(container.querySelector('form')!);
    await screen.findByRole('alert');
    expect((screen.getByRole('button', { name: 'إرسال طلب التوظيف' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(container.querySelector('form')!); expect(send).toHaveBeenCalledOnce();
    fireEvent.change(container.querySelector('[name=job_title]')!, { target: { value: 'وظيفة أخرى' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'إرسال طلب التوظيف' }) as HTMLButtonElement).disabled).toBe(false));
  });
});
