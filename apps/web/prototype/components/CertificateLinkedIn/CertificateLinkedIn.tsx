import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '../Button/Button'
import { Modal } from '../Modal/Modal'
import { copyText } from '../../lib/clipboard'
import './CertificateLinkedIn.css'

const LINKEDIN_CERTIFICATION = 'https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME'

export function CertificateLinkedIn({
  title,
  number,
  verificationCode,
  issuedAt,
  onClose,
}: {
  title: string
  number: string
  verificationCode: string
  issuedAt?: string
  onClose: () => void
}) {
  const [message, setMessage] = useState('')
  const issueDate = issuedAt ? new Date(issuedAt) : null
  const fields = [
    { label: 'اسم الشهادة', value: title },
    { label: 'الجهة المانحة', value: 'إترا تيك' },
    ...(issueDate && Number.isFinite(issueDate.getTime())
      ? [{ label: 'تاريخ الإصدار', value: new Intl.DateTimeFormat('ar-SA', { month: 'long', year: 'numeric', calendar: 'gregory', timeZone: 'Asia/Riyadh' }).format(issueDate) }]
      : []),
    { label: 'رقم الشهادة', value: number, ltr: true },
    { label: 'رابط التحقق', value: `${window.location.origin}/verify/${encodeURIComponent(verificationCode)}`, ltr: true },
  ]

  async function copy(label: string, value: string) {
    setMessage(await copyText(value) ? `تم نسخ ${label}` : 'تعذّر النسخ. يمكنك تحديد القيمة ونسخها يدويًا.')
  }

  return (
    <Modal open title="إضافة الشهادة إلى LinkedIn" onClose={onClose} footer={
      <a className="etra-btn etra-btn--primary etra-btn--md" href={LINKEDIN_CERTIFICATION} target="_blank" rel="noopener noreferrer">
        افتح نموذج LinkedIn <ExternalLink size={16} aria-hidden />
      </a>
    }>
      <p className="certificate-linkedin__intro">افتح نموذج «التراخيص والشهادات» في LinkedIn، ثم انسخ البيانات التالية إلى الحقول المطابقة.</p>
      <dl className="certificate-linkedin__fields">
        {fields.map(({ label, value, ltr }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><bdi dir={ltr ? 'ltr' : 'auto'}>{value}</bdi></dd>
            <Button variant="secondary" size="sm" aria-label={`نسخ ${label}`} onClick={() => void copy(label, value)}>نسخ</Button>
          </div>
        ))}
      </dl>
      <p className="certificate-linkedin__status" role="status">{message}</p>
    </Modal>
  )
}
