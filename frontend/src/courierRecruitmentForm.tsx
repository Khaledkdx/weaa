import { useRef, useState, type FormEvent } from 'react';
import { courierCities } from './courierInternal';
import { validateFiles } from './forms';
import { createCourierDashboardSubmission } from './courierRecruitmentDashboard';
import { courierRecruitmentAttachments, courierRecruitmentFields, courierRecruitmentOptions, emptyCourierRecruitmentFiles, emptyCourierRecruitmentValues, validateCourierRecruitment, type CourierRecruitmentDraft, type CourierRecruitmentReceipt } from './courierRecruitment';

type Props = { onSubmit?: (draft: CourierRecruitmentDraft) => Promise<CourierRecruitmentReceipt> };
export function CourierRecruitmentForm({ onSubmit }: Props) {
  const [values, setValues] = useState({ ...emptyCourierRecruitmentValues });
  const [files, setFiles] = useState(emptyCourierRecruitmentFiles);
  const [relocationCities, setRelocationCities] = useState<string[]>([]);
  const [anywhere, setAnywhere] = useState(false);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<CourierRecruitmentReceipt | null>(null);
  const busy = useRef(false);
  const dashboardSubmit = useRef<ReturnType<typeof createCourierDashboardSubmission> | null>(null);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || !event.currentTarget.reportValidity()) return;
    busy.current = true; setPending(true); setError('');
    try {
      const draft = validateCourierRecruitment({ values, files, relocationCities, anywhere });
      await validateFiles(Object.values(draft.files).flat());
      dashboardSubmit.current ||= createCourierDashboardSubmission();
      const result = await (onSubmit || dashboardSubmit.current)(draft);
      setReceipt(result); setValues({ ...emptyCourierRecruitmentValues }); setFiles(emptyCourierRecruitmentFiles()); setRelocationCities([]); setAnywhere(false); setQuery('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إرسال الطلب. أعد المحاولة.'); }
    finally { busy.current = false; setPending(false); }
  };
  if (receipt) return <section className="recruitment-success" role="status" aria-live="polite"><h2>{receipt.message}</h2>
    {receipt.application_code && <p>رقم الطلب: <strong dir="ltr">{receipt.application_code}</strong></p>}
    <p>سيراجع فريق وعاء طلبك وبيانات التواصل المرفقة.</p>
    <button className="action action-secondary" type="button" onClick={() => setReceipt(null)}>تقديم طلب آخر</button>
  </section>;
  return <form id="courier-recruitment-form" className="form-grid recruitment-form" encType="multipart/form-data" aria-busy={pending} onSubmit={event => void submit(event)}>
    <fieldset className="recruitment-fields" disabled={pending} aria-label="بيانات المتقدم">
      {courierRecruitmentFields.map(field => <div key={field.key} className={field.key === 'city' ? 'form-wide courier-current-city' : 'courier-recruitment-field'}>
        <label className="form-control"><span>{field.label} <b aria-label="مطلوب">*</b></span>
          {field.type === 'select' ? <select name={field.key} required value={values[field.key]} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))}>
            <option value="">اختر</option>{Object.entries(courierRecruitmentOptions[field.key] || {}).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select> : <input name={field.key} type={field.type} required maxLength={field.max} inputMode={field.key === 'identity_number' ? 'numeric' : field.type === 'tel' ? 'tel' : undefined} dir={['phone', 'identity_number'].includes(field.key) ? 'ltr' : undefined} autoComplete={field.key === 'name' ? 'name' : field.key === 'phone' ? 'tel' : field.key === 'city' ? 'address-level2' : 'off'} list={field.key === 'city' ? 'courier-current-cities' : undefined} value={values[field.key]} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))} />}
        </label>
        {field.key === 'city' && <div className="courier-relocation"><datalist id="courier-current-cities">{courierCities.map(city => <option key={city} value={city} />)}</datalist>
          <span id="courier-relocation-label">إمكانية التنقل بين المدن <small>(اختياري)</small></span>
          <label className="courier-relocation-option"><input type="checkbox" checked={anywhere} onChange={event => { setAnywhere(event.target.checked); if (event.target.checked) setRelocationCities([]); }} />جميع مناطق المملكة</label>
          <details className="city-picker-menu"><summary>{anywhere ? 'جميع مناطق المملكة' : relocationCities.length ? `المدن المختارة (${relocationCities.length})` : 'اختيار مدن التنقل'}</summary>
            <div className="city-picker-content"><label className="form-control"><span>ابحث عن مدينة</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
              <div className="city-picker-results" role="group" aria-labelledby="courier-relocation-label">{courierCities.filter(city => city.includes(query.trim())).map(city => <label key={city} className="city-picker-option"><input type="checkbox" disabled={anywhere} checked={relocationCities.includes(city)} onChange={event => setRelocationCities(previous => event.target.checked ? [...previous, city] : previous.filter(value => value !== city))} />{city}</label>)}</div>
            </div>
          </details>
        </div>}
      </div>)}
      <div className="attachments form-wide"><h2>المرفقات</h2><p className="field-hint">PDF أو JPG أو PNG، حتى 5 ميجابايت للملف و20 ميجابايت إجمالًا، بحد أقصى 10 ملفات.</p>
        <div className="attachments-grid">{courierRecruitmentAttachments.map(attachment => <div className="attachment-control" key={attachment.key}>
          <label className="form-control"><span>{attachment.label} {attachment.required ? <b aria-label="مطلوب">*</b> : <small>(اختياري)</small>}</span>
            <input type="file" name={attachment.key} multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required={attachment.required && !files[attachment.key].length} onChange={event => { const selected = Array.from(event.target.files || []); setFiles(previous => ({ ...previous, [attachment.key]: [...previous[attachment.key], ...selected] })); event.target.value = ''; }} />
          </label>
          {files[attachment.key].map((file, index) => <div className="file-row" key={`${index}-${file.name}`}><span>{file.name}</span><button type="button" aria-label={`إزالة ${file.name}`} onClick={() => setFiles(previous => ({ ...previous, [attachment.key]: previous[attachment.key].filter((_, selected) => selected !== index) }))}>إزالة</button></div>)}
        </div>)}</div>
      </div>
    </fieldset>
    <div className="form-footer"><button type="submit" className="action action-primary" disabled={pending}>{pending ? 'جاري إرسال طلبك...' : 'إرسال طلب التوظيف'}</button><p role={error ? 'alert' : 'status'} aria-live="polite" className={error ? 'error' : ''}>{error || (pending ? 'جاري إرسال البيانات والمرفقات. يرجى الانتظار.' : '')}</p></div>
  </form>;
}
