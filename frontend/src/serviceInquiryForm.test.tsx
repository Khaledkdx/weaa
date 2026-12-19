// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ServiceInquiry } from './serviceInquiryForm';
import { submitServiceInquiry } from './serviceInquiryApi';

vi.mock('./serviceInquiryApi', () => ({ submitServiceInquiry: vi.fn() }));
beforeEach(() => { vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); });

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); });

describe('service inquiry steps', () => {
  it('requires valid contact details and a service before review', () => {
    render(<ServiceInquiry />);
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('alert').textContent).toContain('الاسم');

    fireEvent.change(screen.getByRole('textbox', { name: 'الاسم *' }), { target: { value: 'عميل اختبار' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'اسم الشركة (اختياري)' }), { target: { value: 'شركة اختبار' } });
    fireEvent.change(screen.getByRole('textbox', { name: /رقم الجوال/ }), { target: { value: '+966512345678' } });
    expect((screen.getByRole('textbox', { name: /رقم الجوال/ }) as HTMLInputElement).value).toBe('512345678');
    fireEvent.change(screen.getByRole('textbox', { name: /رقم الجوال/ }), { target: { value: '0512345678' } });
    expect((screen.getByRole('textbox', { name: /رقم الجوال/ }) as HTMLInputElement).value).toBe('512345678');
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('alert').textContent).toContain('المدينة');
    fireEvent.change(screen.getByRole('textbox', { name: 'في أي مدينة *' }), { target: { value: 'جدة' } });
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('heading', { name: 'اختر الخدمات' })).toBeTruthy();
    const category = screen.getByText('مستودعات').closest('details');
    expect(category?.open).toBe(false);
    fireEvent.click(screen.getByText('مستودعات'));
    expect(category?.open).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('alert').textContent).toContain('اختر خدمة');
    fireEvent.click(screen.getByRole('checkbox', { name: 'إدارة مستودعات' }));
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('heading', { name: 'راجع طلبك' })).toBeTruthy();
    expect(screen.getByText('+966512345678')).toBeTruthy();
    expect(screen.getByText('شركة اختبار')).toBeTruthy();
    expect(screen.getByText('جدة')).toBeTruthy();
  });

  it('submits the reviewed request to the external service only once', async () => {
    vi.mocked(submitServiceInquiry).mockResolvedValue({ success: true });
    render(<ServiceInquiry />);
    fireEvent.change(screen.getByRole('textbox', { name: 'الاسم *' }), { target: { value: 'أحمد' } });
    fireEvent.change(screen.getByRole('textbox', { name: /رقم الجوال/ }), { target: { value: '512345678' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'في أي مدينة *' }), { target: { value: 'جدة' } });
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'إدارة مستودعات' }));
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    fireEvent.click(screen.getByRole('button', { name: /إرسال الطلب/ }));
    await waitFor(() => expect(submitServiceInquiry).toHaveBeenCalledWith(
      { name: 'أحمد', company: '', phone: '512345678', city: 'جدة' }, ['إدارة مستودعات'], { count: '', city: '', sponsorshipSpecs: '', ajeerSpecs: '' }, expect.objectContaining({ current: null }), {},
    ));
    expect(submitServiceInquiry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('تم إرسال طلبك بنجاح');
  });

  it('requires courier quantity and city only when couriers are selected', () => {
    render(<ServiceInquiry />);
    fireEvent.change(screen.getByRole('textbox', { name: 'الاسم *' }), { target: { value: 'عميل اختبار' } });
    fireEvent.change(screen.getByRole('textbox', { name: /رقم الجوال/ }), { target: { value: '512345678' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'في أي مدينة *' }), { target: { value: 'جدة' } });
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'مناديب نقل كفالة' }));
    expect(screen.getByRole('spinbutton', { name: /عدد المناديب المطلوب/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('alert').textContent).toContain('عدد المناديب');
    fireEvent.change(screen.getByRole('spinbutton', { name: /عدد المناديب المطلوب/ }), { target: { value: '5' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'المدينة *' }), { target: { value: 'الرياض' } });
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByRole('heading', { name: 'راجع طلبك' })).toBeTruthy();
    expect(screen.getByText('الرياض')).toBeTruthy();
  });

  it('collects separate car requirements for both selected rental services and reviews them before submission', async () => {
    vi.mocked(submitServiceInquiry).mockResolvedValue({ success: true });
    render(<ServiceInquiry />);
    fireEvent.change(screen.getByRole('textbox', { name: 'الاسم *' }), { target: { value: 'عميل اختبار' } });
    fireEvent.change(screen.getByRole('textbox', { name: /رقم الجوال/ }), { target: { value: '512345678' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'في أي مدينة *' }), { target: { value: 'جدة' } });
    const next = () => fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    next();
    fireEvent.click(screen.getByText('مركبات'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'سيارات إيجار شهري' }));
    expect(screen.queryByRole('group', { name: 'سيارات تنتهي بالتمليك' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'سيارات تنتهي بالتمليك' }));
    const monthly = within(screen.getByRole('group', { name: 'سيارات إيجار شهري' }));
    const ownership = within(screen.getByRole('group', { name: 'سيارات تنتهي بالتمليك' }));
    expect(monthly.getAllByRole('combobox')).toHaveLength(3);
    expect(Array.from((monthly.getByRole('combobox', { name: /موديل التصنيع/ }) as HTMLSelectElement).options).slice(1).map(option => option.value)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
    expect(Array.from((monthly.getByRole('combobox', { name: /عدد السيارات المطلوب/ }) as HTMLSelectElement).options).slice(1).map(option => option.value)).toEqual(Array.from({ length: 100 }, (_, index) => String(index + 1)));
    expect(Array.from((monthly.getByRole('combobox', { name: /نوع لوحة السيارة/ }) as HTMLSelectElement).options).map(option => option.value)).toEqual(['', 'لوح صفراء', 'لوح بيضاء']);
    next();
    expect(screen.getByRole('alert').textContent).toContain('نوع السيارات');
    const fill = (scope: typeof monthly, type: string, year: string, plate: string, count: string, duration: string) => {
      fireEvent.change(scope.getByRole('textbox', { name: /نوع السيارات/ }), { target: { value: type } });
      fireEvent.change(scope.getByRole('combobox', { name: /موديل التصنيع/ }), { target: { value: year } });
      fireEvent.change(scope.getByRole('combobox', { name: /نوع لوحة السيارة/ }), { target: { value: plate } });
      fireEvent.change(scope.getByRole('combobox', { name: /عدد السيارات المطلوب/ }), { target: { value: count } });
      fireEvent.change(scope.getByRole('textbox', { name: /مدة العقد المتوقع/ }), { target: { value: duration } });
    };
    fill(monthly, 'سيدان', '2020', '', '1', '6 أشهر');
    next();
    expect(screen.getByRole('alert').textContent).toContain('سيارات تنتهي بالتمليك');
    fill(ownership, 'فان', '2026', 'لوح بيضاء', '100', '36 شهرًا');
    next();
    expect(screen.getByText('سيدان')).toBeTruthy();
    expect(screen.getByText('فان')).toBeTruthy();
    expect(screen.getByText('غير محدد')).toBeTruthy();
    expect(screen.getByText('لوح بيضاء')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /رجوع/ }));
    expect((screen.getByRole('group', { name: 'سيارات إيجار شهري' }).querySelector('input') as HTMLInputElement).value).toBe('سيدان');
    next();
    fireEvent.click(screen.getByRole('button', { name: /إرسال الطلب/ }));
    await waitFor(() => expect(submitServiceInquiry).toHaveBeenCalledWith(
      expect.anything(), ['سيارات إيجار شهري', 'سيارات تنتهي بالتمليك'], expect.anything(), expect.anything(),
      {
        'سيارات إيجار شهري': { vehicleType: 'سيدان', modelYear: '2020', plateType: '', count: '1', contractDuration: '6 أشهر' },
        'سيارات تنتهي بالتمليك': { vehicleType: 'فان', modelYear: '2026', plateType: 'لوح بيضاء', count: '100', contractDuration: '36 شهرًا' },
      },
    ));
  });
});
