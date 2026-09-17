import { Lock } from 'lucide-react'
import './ClosedNotice.css'

/**
 * لوحة «الاستقبال مغلق حالياً» — بديل النموذج حين يُغلق الأدمن بوّابته.
 *
 * ## لماذا لوحة لا صفحة 404
 *
 * الإغلاق مؤقّت، والصفحة مفهرسة ومُشار إليها من روابط منشورة. فحذفها يكسر
 * تلك الروابط ويُسقط ترتيبها، بينما اللوحة تُبقي الزائر على السياق: يقرأ ما
 * البرنامج، ويعرف أن الباب سيُفتح، ولا يظنّ أن إترا ألغت المسار.
 *
 * ## الرسالة
 *
 * `note` رسالة الأدمن من لوحة الإعدادات. حين تُترك فارغة يظهر النصّ القياسي —
 * فلا تُعرض بطاقة بلا تفسير لمجرّد أن أحداً لم يكتب شيئاً.
 */

export function ClosedNotice({
  title = 'الاستقبال مغلق حالياً',
  note,
  className = '',
}: {
  title?: string
  note?: string
  className?: string
}) {
  const body =
    note?.trim() ||
    'أُغلق استقبال الطلبات مؤقتاً. تابع حسابات إترا لإعلان فتحه من جديد.'

  return (
    <div className={`closed-notice ${className}`.trim()} role="status">
      <span className="closed-notice__icon" aria-hidden>
        <Lock size={20} strokeWidth={1.8} />
      </span>
      <div>
        <p className="closed-notice__title">{title}</p>
        <p className="closed-notice__text">{body}</p>
      </div>
    </div>
  )
}
