import { useEffect, useRef, useState, type FormEvent } from 'react';
import { emptyRecruitmentData, recruitmentFields } from './recruitment';
import { createRecruitmentSubmission, RecruitmentError, type RecruitmentResult } from './recruitmentApi';

export function RecruitmentForm() {
  const [values, setValues] = useState({ ...emptyRecruitmentData });
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [result, setResult] = useState<RecruitmentResult | null>(null);
  const busy = useRef(false);
  const submission = useRef<ReturnType<typeof createRecruitmentSubmission> | null>(null);
  useEffect(() => {
    if (!waitUntil) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [waitUntil]);
  const changed = () => { setError(''); setDuplicate(false); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || duplicate || remaining > 0 || !event.currentTarget.reportValidity()) return;
    busy.current = true; setPending(true); setError('');
    try {
      submission.current ||= createRecruitmentSubmission();
      const accepted = await submission.current(values, files);
      setResult(accepted); setValues({ ...emptyRecruitmentData }); setFiles([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر إرسال الطلب. حاول مرة أخرى لاحقًا.');
      if (cause instanceof RecruitmentError) {
        setDuplicate(cause.duplicate);
        if (cause.retryAfter) { setRemaining(cause.retryAfter); setWaitUntil(Date.now() + cause.retryAfter * 1000); }
      }
    } finally { busy.current = false; setPending(false); }
  };
  if (result) return <section className="recruitment-success" role="status" aria-live="polite">
    <h2>{result.message}</h2><p>رقم طلبك: <strong dir="ltr">{result.application_code}</strong></p>
    <p>احتفظ برقم الطلب للمتابعة مع فريق الموارد البشرية.</p>
    <button type="button" className="action action-secondary" onClick={() => setResult(null)}>تقديم طلب آخر</button>
  </section>;
  return <form id="hr-job-form" className="form-grid recruitment-form" encType="multipart/form-data" onSubmit={event => void submit(event)} aria-busy={pending}>
    <fieldset className="recruitment-fields" disabled={pending}>
      {recruitmentFields.map(field => <label key={field.key} className={`form-control${field.key === 'notes' ? ' form-wide' : ''}`}>
        <span>{field.label} <b aria-label="مطلوب">*</b></span>
        {field.key === 'notes' ? <textarea name={field.key} required maxLength={field.max} rows={4} value={values.notes} onChange={event => { changed(); setValues(previous => ({ ...previous, notes: event.target.value })); }} placeholder="اذكر خبرتك أو المعلومات التي تود إضافتها. اكتب «لا يوجد» عند عدم وجود ملاحظات." /> :
          <input name={field.key} type={field.key === 'phone' ? 'tel' : 'text'} required minLength={field.key === 'phone' ? undefined : field.min} maxLength={field.max} autoComplete={field.autoComplete} dir={field.key === 'phone' ? 'ltr' : undefined} placeholder={field.key === 'phone' ? '+9665xxxxxxxx' : field.key === 'job_title' ? 'مثال: محاسب' : undefined} value={values[field.key]} onChange={event => { changed(); setValues(previous => ({ ...previous, [field.key]: event.target.value })); }} />}
      </label>)}
      <label className="form-control form-wide"><span>السيرة الذاتية <b aria-label="مطلوب">*</b></span>
        <input name="cv_files" type="file" required multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" aria-describedby="hr-cv-help" onChange={event => { changed(); setFiles(Array.from(event.target.files || [])); }} />
        <small id="hr-cv-help">من ملف واحد إلى ثلاثة ملفات بصيغة PDF أو JPG أو PNG، حتى 5 ميجابايت لكل ملف.</small>
      </label>
      {!!files.length && <ul className="recruitment-files form-wide" aria-label="الملفات المختارة">{files.map((file, index) => <li key={`${index}-${file.name}`}>{file.name}</li>)}</ul>}
    </fieldset>
    <div className="form-footer">
      <button type="submit" className="action action-primary" disabled={pending || duplicate || remaining > 0}>{pending ? 'جاري إرسال طلبك...' : remaining > 0 ? `يمكنك المحاولة بعد ${remaining} ثانية` : 'إرسال طلب التوظيف'}</button>
      <p id="hr-job-result" role={error ? 'alert' : 'status'} aria-live="polite" className={error ? 'error' : ''}>{error || (pending ? 'جاري رفع بياناتك وسيرتك الذاتية. يرجى الانتظار.' : '')}</p>
    </div>
  </form>;
}
