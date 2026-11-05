import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '../components/Button/Button';
import { Card } from '../components/Card/Card';
import { Container } from '../components/Container/Container';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { backendDelete, backendErrorMessage, backendPost, backendPostBlob, backendPostForm, backendPut } from '../lib/backendClient';
import { DashboardResourceState } from '../components/ResourceState/ResourceState';
import { certificateUploadError } from '../lib/certificateUpload';
import { uploadImage } from '../lib/storageUpload';
import { useBackendResource } from '../lib/useBackendResource';
import './adminCertificateTemplate.css';
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

type Key = 'studentName' | 'courseTitle' | 'certificateNumber' | 'issuedAt' | 'verificationCode' | 'verifyUrl' | 'mentorName';
type Field = { key: Key; x: number; y: number; width: number; fontSize: number; color: string; align: 'left' | 'center' | 'right' };
type Template = { backgroundUrl: string; backgroundKey: string; width: number; height: number; fields: Field[] };
type Participant = { enrollmentId: string; attendanceRate: number; hasPaid: boolean; student: { fullName: string; email: string } };

const LABELS: Record<Key, string> = {
  studentName: 'اسم الطالب', courseTitle: 'اسم المعسكر', certificateNumber: 'رقم الشهادة',
  issuedAt: 'تاريخ الإصدار', verificationCode: 'رمز التحقق', verifyUrl: 'رابط التحقق', mentorName: 'اسم المرشد',
};
const DEFAULT_FIELD: Field = { key: 'studentName', x: 50, y: 48, width: 70, fontSize: 5, color: '#17211B', align: 'center' };

export function AdminCertificateTemplate() {
  const { courseId = '' } = useParams();
  return <CertificateTemplateEditor key={courseId} courseId={courseId} />;
}

function CertificateTemplateEditor({ courseId }: { courseId: string }) {
  const resource = useBackendResource<Template | null>({ path: `/certificates/admin/templates/${courseId}`, initial: null, isEmpty: () => false, errorMessage: 'تعذّر تحميل قالب الشهادة.' });
  const participants = useBackendResource<Participant[]>({ path: `/courses/bootcamps/${courseId}/participants`, initial: [], isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل المشاركين.' });
  const [draft, setDraft] = useState<Template | null>(null);
  const [selected, setSelected] = useState<Key>('studentName');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [attachmentEnrollment, setAttachmentEnrollment] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);

  useEffect(() => { if (!initialized.current && resource.status === 'success') { setDraft(resource.data); initialized.current = true; } }, [resource.data, resource.status]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const field = draft?.fields.find((item) => item.key === selected);
  const update = (key: Key, changes: Partial<Field>) => setDraft((value) => value ? ({ ...value, fields: value.fields.map((item) => item.key === key ? { ...item, ...changes } : item) }) : value);
  const moveTo = (event: PointerEvent<HTMLButtonElement>, key: Key) => {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    update(key, { x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)), y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)) });
  };
  const nudge = (event: KeyboardEvent<HTMLButtonElement>, key: Key) => {
    const current = draft?.fields.find((item) => item.key === key);
    if (!current || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    update(key, { x: Math.max(0, Math.min(100, current.x + (event.key === 'ArrowRight' ? 0.5 : event.key === 'ArrowLeft' ? -0.5 : 0))), y: Math.max(0, Math.min(100, current.y + (event.key === 'ArrowDown' ? 0.5 : event.key === 'ArrowUp' ? -0.5 : 0))) });
  };
  async function chooseImage(file?: File) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) return setNotice('اختر صورة PNG أو JPEG أو WEBP بحجم لا يتجاوز 5 ميجابايت.');
    setBusy(true); setNotice('');
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width < 100 || bitmap.height < 100 || bitmap.width * bitmap.height > 32_000_000) { bitmap.close(); throw new Error('أبعاد صورة القالب غير مناسبة.'); }
      let uploadFile = file;
      if (file.type === 'image/webp') {
        const element = document.createElement('canvas');
        element.width = bitmap.width; element.height = bitmap.height;
        element.getContext('2d')?.drawImage(bitmap, 0, 0);
        const png = await new Promise<Blob>((resolve, reject) => element.toBlob((blob) => blob ? resolve(blob) : reject(new Error('تعذّر تحويل WEBP')), 'image/png'));
        uploadFile = new File([png], file.name.replace(/\.webp$/i, '.png'), { type: 'image/png' });
      }
      const backgroundUrl = await uploadImage(uploadFile, 'certificate-templates');
      const path = decodeURIComponent(new URL(backgroundUrl).pathname);
      const prefix = path.indexOf('certificate-templates/');
      if (prefix < 0) throw new Error('رابط التخزين لا يحتوي مفتاح القالب');
      const backgroundKey = path.slice(prefix);
      setDraft((old) => ({ backgroundUrl, backgroundKey, width: bitmap.width, height: bitmap.height, fields: old?.fields?.length ? old.fields : [DEFAULT_FIELD] }));
      bitmap.close();
    } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر رفع القالب.')); } finally { setBusy(false); }
  }
  function toggle(key: Key) {
    if (!draft || key === 'studentName') return;
    setDraft({ ...draft, fields: draft.fields.some((item) => item.key === key) ? draft.fields.filter((item) => item.key !== key) : [...draft.fields, { ...DEFAULT_FIELD, key }] });
  }
  async function save() {
    if (!draft?.backgroundUrl || !draft.fields.some((item) => item.key === 'studentName')) return setNotice('ارفع صورة القالب وحدد موضع اسم الطالب.');
    setBusy(true); try { await backendPut(`/certificates/admin/templates/${courseId}`, draft); setNotice('حُفظ قالب الشهادة.'); resource.retry(); } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر حفظ القالب.')); } finally { setBusy(false); }
  }
  async function preview() {
    setBusy(true); try { const blob = await backendPostBlob(`/certificates/admin/templates/${courseId}/${draft ? 'preview' : 'default-preview'}`, draft ?? {}); setPreviewUrl(URL.createObjectURL(blob)); } catch (error) { setNotice(backendErrorMessage(error, 'تعذّرت معاينة PDF.')); } finally { setBusy(false); }
  }
  async function remove() {
    if (!(await confirmDialog('حذف قالب هذا المعسكر؟ الشهادات الصادرة ستحتفظ بنسختها.'))) return;
    setBusy(true); setNotice('');
    try { await backendDelete(`/certificates/admin/templates/${courseId}`); setDraft(null); setPreviewUrl(null); setNotice('حُذف القالب. ستستخدم الشهادات الجديدة قالب إترا الافتراضي.'); resource.retry(); }
    catch (error) { setNotice(backendErrorMessage(error, 'تعذّر حذف القالب.')); } finally { setBusy(false); }
  }
  async function attach() {
    if (!attachmentEnrollment || !attachment) return setNotice('اختر الطالب وملف الشهادة.');
    const invalid = certificateUploadError(attachment);
    if (invalid) return setNotice(invalid);
    setBusy(true); setNotice('');
    try {
      const form = new FormData(); form.append('enrollmentId', attachmentEnrollment); form.append('file', attachment);
      const result = await backendPostForm<{ alreadyIssued: boolean; emailed: boolean; pendingName?: boolean }>('/certificates/admin/attach', form);
      setNotice(result.pendingName ? 'انتظار تأكيد اسم الطالب' : result.alreadyIssued ? 'هذه الشهادة صادرة مسبقاً ولم تُستبدل.' : result.emailed ? 'أُرفقت الشهادة وظهرت للطالب وأُرسلت بالبريد.' : 'أُرفقت الشهادة وظهرت للطالب. تعذّر البريد ويمكن إعادة إرساله من إدارة الشهادات.');
      setAttachment(null);
    } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر إرفاق الشهادة.')); } finally { setBusy(false); }
  }
  async function issue(enrollmentId: string) {
    setBusy(true); try {
      const result = await backendPost<{ alreadyIssued: boolean; emailed: boolean; pendingName?: boolean }>(`/certificates/admin/issue`, { enrollmentId });
      setNotice(result.pendingName ? 'انتظار تأكيد اسم الطالب' : result.alreadyIssued
        ? 'هذه الشهادة صادرة مسبقاً.'
        : result.emailed
          ? 'صدرت الشهادة وأُرسلت للطالب.'
          : 'صدرت الشهادة، لكن تعذّر إرسال البريد ويمكن إعادة إرساله لاحقاً.');
    } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر تسليم الشهادة.')); } finally { setBusy(false); }
  }
  return <Container>
    <PageHeader title="قالب الشهادة وتسليمها" meta="شهادة إترا تصدر تلقائياً للطالب المؤهل، ويمكن للإدارة إصدارها أو إرفاق ملف خاص." />
    {notice ? <p role="status" className="admin-certificate-template__notice">{notice}</p> : null}
    <Card className="admin-certificate-template">
      <p>الإصدار التلقائي يتطلب إتمام جميع أيام المعسكر والمهام الإلزامية واستيفاء متطلبات الدفع. الإصدار اليدوي يخضع للتحقق من الأهلية على الخادم.</p>
      {resource.status === 'loading' ? <p role="status">جارٍ تحميل القالب…</p> : null}
      {['error', 'unauthorized', 'forbidden'].includes(resource.status) ? <p role="alert">{resource.error} <Button size="sm" onClick={resource.retry}>إعادة المحاولة</Button></p> : null}
      <label className="etra-btn etra-btn--secondary">رفع صورة القالب<input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || resource.status !== 'success'} onChange={(e) => { void chooseImage(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {draft ? <>
        <p>مقاس الشهادة يتبع أبعاد القالب؛ لن تُقص أطرافه. راجع معاينة PDF قبل الحفظ.</p>
        <div className="admin-certificate-template__workspace">
          <div ref={canvas} className="admin-certificate-template__canvas" style={{ aspectRatio: `${draft.width}/${draft.height}`, backgroundImage: `url(${draft.backgroundUrl})` }}>
            {draft.fields.map((item) => <button key={item.key} type="button" aria-label={`موضع ${LABELS[item.key]}`} className={`admin-certificate-template__field ${selected === item.key ? 'is-selected' : ''}`} style={{ left: `${item.x}%`, top: `${item.y}%`, width: `${item.width}%`, color: item.color, fontSize: `${item.fontSize}cqh` }} onClick={() => setSelected(item.key)} onFocus={() => setSelected(item.key)} onPointerDown={(e) => moveTo(e, item.key)} onPointerMove={(e) => { if (e.buttons) moveTo(e, item.key); }} onKeyDown={(e) => nudge(e, item.key)}>{LABELS[item.key]}</button>)}
          </div>
          <aside>
            {Object.entries(LABELS).map(([key, label]) => <label key={key}><input type="checkbox" checked={draft.fields.some((item) => item.key === key)} disabled={key === 'studentName'} onChange={() => toggle(key as Key)} /> {label}</label>)}
            {field ? <div className="admin-certificate-template__controls"><label>عرض المربع<input type="range" min="10" max="100" value={field.width} onChange={(e) => update(field.key, { width: Number(e.target.value) })} /></label><label>حجم الخط<input type="range" min="1" max="12" step="0.25" value={field.fontSize} onChange={(e) => update(field.key, { fontSize: Number(e.target.value) })} /></label><label>اللون<input type="color" value={field.color} onChange={(e) => update(field.key, { color: e.target.value })} /></label><label>المحاذاة<select value={field.align} onChange={(e) => update(field.key, { align: e.target.value as Field['align'] })}><option value="right">يمين</option><option value="center">وسط</option><option value="left">يسار</option></select></label></div> : null}
          </aside>
        </div>
        <div className="admin-certificate-template__actions"><Button onClick={() => void save()} disabled={busy}>حفظ القالب</Button><Button variant="secondary" onClick={() => void preview()} disabled={busy}>معاينة PDF — اسم قصير وطويل</Button><Button variant="danger" onClick={() => void remove()} disabled={busy}>حذف القالب</Button></div>
      </> : resource.status === 'success' ? <><p>قالب إترا الافتراضي فعّال لهذا المعسكر.</p><Button variant="secondary" disabled={busy} onClick={() => void preview()}>معاينة شهادة إترا الافتراضية</Button></> : null}
      {previewUrl ? <div className="admin-certificate-template__preview"><iframe src={previewUrl} title="معاينة PDF للشهادة" /><a href={previewUrl} download="certificate-preview.pdf" className="etra-btn etra-btn--secondary">تحميل المعاينة</a></div> : null}
    </Card>
    <Card className="admin-certificate-template__participants"><h2>شهادات المشاركين</h2><DashboardResourceState state={participants} onRetry={participants.retry} emptyTitle="لا مشاركين بعد" emptyDescription="يظهر الطلاب المسجلون في هذا المعسكر هنا.">{(rows) => <>
      <div className="admin-certificate-template__attachment"><h3>إرفاق شهادة خاصة لطالب</h3><p>PDF من صفحة واحدة، بحد أقصى 5 ميجابايت. سيظهر الملف الأصلي للطالب مع رابط تحقق المنصة. لا يمكن استبدال شهادة صادرة أو مسحوبة.</p><label>الطالب<select value={attachmentEnrollment} disabled={busy} onChange={(e) => setAttachmentEnrollment(e.target.value)}><option value="">اختر الطالب</option>{rows.map(row => <option value={row.enrollmentId} key={row.enrollmentId}>{row.student.fullName} — {row.student.email}</option>)}</select></label><label>ملف الشهادة<input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; setAttachment(file ?? null); if (file) setNotice(certificateUploadError(file) ?? ''); }} /></label><Button disabled={busy || !attachmentEnrollment || !attachment} onClick={() => void attach()}>{busy ? 'جارٍ تنفيذ الإجراء…' : 'إرفاق الشهادة للطالب'}</Button></div>
      {rows.map((row) => <div key={row.enrollmentId}><span>{row.student.fullName} — حضور {row.attendanceRate}%{row.hasPaid === false ? ' — لم يستوفِ الدفع' : ''}</span><Button size="sm" disabled={busy || row.hasPaid === false} onClick={() => void issue(row.enrollmentId)}>إصدار الشهادة يدوياً</Button></div>)}
    </>}</DashboardResourceState></Card>
  </Container>;
}
