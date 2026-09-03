import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '../components/Button/Button';
import { Card } from '../components/Card/Card';
import { Container } from '../components/Container/Container';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { backendDelete, backendErrorMessage, backendPost, backendPostBlob, backendPut } from '../lib/backendClient';
import { uploadImage } from '../lib/storageUpload';
import { useBackendResource } from '../lib/useBackendResource';
import './adminCertificateTemplate.css';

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
  const resource = useBackendResource<Template | null>({ path: `/certificates/admin/templates/${courseId}`, initial: null, isEmpty: () => false, errorMessage: 'تعذّر تحميل قالب الشهادة.' });
  const participants = useBackendResource<Participant[]>({ path: `/courses/bootcamps/${courseId}/participants`, initial: [], isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل المشاركين.' });
  const [draft, setDraft] = useState<Template | null>(null);
  const [selected, setSelected] = useState<Key>('studentName');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const canvas = useRef<HTMLDivElement>(null);

  useEffect(() => { if (resource.data && !draft) setDraft(resource.data); }, [resource.data, draft]);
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
    setBusy(true); setNotice('');
    try {
      const bitmap = await createImageBitmap(file);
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
    if (!draft) return setNotice('ارفع القالب أولاً.');
    setBusy(true); try { const blob = await backendPostBlob(`/certificates/admin/templates/${courseId}/preview`, draft); window.open(URL.createObjectURL(blob), '_blank', 'noopener,noreferrer'); } catch (error) { setNotice(backendErrorMessage(error, 'تعذّرت معاينة PDF.')); } finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm('حذف قالب هذا المعسكر؟ الشهادات الصادرة ستحتفظ بنسختها.')) return;
    await backendDelete(`/certificates/admin/templates/${courseId}`); setDraft(null); setNotice('حُذف القالب.'); resource.retry();
  }
  async function issue(enrollmentId: string) {
    setBusy(true); try {
      const result = await backendPost<{ alreadyIssued: boolean; emailed: boolean }>(`/certificates/admin/issue`, { enrollmentId });
      setNotice(result.alreadyIssued
        ? 'هذه الشهادة صادرة مسبقاً.'
        : result.emailed
          ? 'صدرت الشهادة وأُرسلت للطالب.'
          : 'صدرت الشهادة، لكن تعذّر إرسال البريد ويمكن إعادة إرساله لاحقاً.');
    } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر تسليم الشهادة.')); } finally { setBusy(false); }
  }
  const ratio = draft ? draft.width / draft.height : 0;
  return <Container>
    <PageHeader title="قالب الشهادة" meta="ارفع تصميم المعسكر، ثم ضع اسم الطالب وبقية البيانات بدقة." />
    {notice ? <p role="status" className="admin-certificate-template__notice">{notice}</p> : null}
    <Card className="admin-certificate-template">
      <label className="etra-btn etra-btn--secondary">رفع صورة القالب<input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => void chooseImage(e.target.files?.[0])} /></label>
      {draft ? <>
        {Math.abs(ratio - 1.414) > 0.15 ? <p role="alert">تنبيه: نسبة الصورة بعيدة عن A4 أفقي وقد تُقص أطرافها.</p> : null}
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
      </> : <p>لم يُرفع قالب لهذا المعسكر بعد. ستبقى الشهادة الافتراضية فعالة.</p>}
    </Card>
    <Card className="admin-certificate-template__participants"><h2>تسليم شهادات المشاركين</h2>{participants.data.map((row) => <div key={row.enrollmentId}><span>{row.student.fullName} — حضور {row.attendanceRate}%{row.hasPaid === false ? ' — ⚠️ لم يدفع' : ''}</span><Button size="sm" disabled={busy || row.hasPaid === false} title={row.hasPaid === false ? 'لا تُصدر شهادة لطالب لم يدفع ثمن المعسكر' : undefined} onClick={() => void issue(row.enrollmentId)}>تسليم شهادة</Button></div>)}</Card>
  </Container>;
}
