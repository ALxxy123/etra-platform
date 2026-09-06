import { GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../Badge/Badge'
import { StudentDiscountNotice } from '../StudentDiscountNotice/StudentDiscountNotice'
import {
  formatVerifiedUntil,
  methodLabel,
  type StudentMark,
  type StudentStatus,
} from '../../lib/studentVerification'
import { useStudentMark } from '../../lib/useStudentMark'
import './StudentVerifiedMark.css'

/**
 * علامة «طالب جامعي موثَّق» — إشهارُ ما مُنح، لا ما يُدعى إليه.
 *
 * `StudentDiscountNotice` تدعو **غير** الموثَّق إلى التوثيق ثم تصمت بعده،
 * فبقي الموثَّق بلا أثرٍ ظاهر لصفته: خصمه يقع داخل مبلغ الفاتورة فحسب. ومن
 * لا يرى صفته لا يعرف أنها انتهت، ولا يفرّق بين «خُصم منّي» و«نسيتُ التوثيق».
 *
 * ⚠️ **لا تحسب ولا تمنح.** `verified` قرارُ الخادم (`isStudentActive`)
 * والنسبة إعدادٌ يقرؤه، والمبلغ المستحقّ من `POST /payments/quote` وحده.
 */

// ─────────────────────── العرض (خالص، بلا نداء شبكة) ───────────────────────

function MarkChip({ mark, className }: { mark: StudentMark; className: string }) {
  return (
    <Badge
      tone={mark.tone}
      className={`student-mark-chip ${className}`.trim()}
      title={mark.expiryNote || 'خصمك يُطبَّق تلقائياً عند الشراء'}
    >
      <GraduationCap size={14} strokeWidth={2} aria-hidden />
      <span>{mark.label}</span>
      {mark.discountLabel ? (
        <span className="student-mark-chip__discount">
          · {mark.discountLabel}
        </span>
      ) : null}
    </Badge>
  )
}

function MarkPanel({
  mark,
  status,
  className,
}: {
  mark: StudentMark
  status: StudentStatus
  className: string
}) {
  return (
    <div
      className={`student-mark-panel student-mark-panel--${mark.tone} ${className}`.trim()}
    >
      <span className="student-mark-panel__icon" aria-hidden>
        <GraduationCap size={22} strokeWidth={1.8} />
      </span>
      <div className="student-mark-panel__body">
        <p className="student-mark-panel__title">
          <strong>{mark.label}</strong>
          {mark.discountLabel ? (
            <Badge tone={mark.tone}>{mark.discountLabel}</Badge>
          ) : null}
        </p>
        <dl className="student-mark-panel__facts">
          {status.university ? (
            <>
              <dt>الجامعة</dt>
              <dd>{status.university.name}</dd>
            </>
          ) : null}
          {status.studentEmail ? (
            <>
              <dt>البريد الجامعي</dt>
              {/* بريد لاتيني وسط واجهة عربية — يحتاج اتجاهه */}
              <dd dir="ltr">{status.studentEmail}</dd>
            </>
          ) : null}
          {formatVerifiedUntil(status.verifiedUntil) ? (
            <>
              <dt>سارٍ حتى</dt>
              <dd>{formatVerifiedUntil(status.verifiedUntil)}</dd>
            </>
          ) : null}
          {methodLabel(status.method) ? (
            <>
              <dt>طريقة التوثيق</dt>
              <dd>{methodLabel(status.method)}</dd>
            </>
          ) : null}
        </dl>
        <p className="student-mark-panel__hint">
          {mark.expiryNote ||
            'الخصم يُطبَّق تلقائياً عند الشراء — لا حاجة لكود.'}
        </p>
        <Link className="student-mark-panel__link" to="/student/verification">
          تفاصيل التوثيق
        </Link>
      </div>
    </div>
  )
}

// ─────────────────────────── ما تستعمله الشاشات ───────────────────────────

/**
 * شارة سطر واحد بجوار بقية شارات المستخدم.
 *
 * تُخفي نفسها لغير الموثَّق — ولا تعرض هيكل تحميل: وميضُ شارةٍ ثم اختفاؤها
 * أسوأ من غيابها.
 */
export function StudentVerifiedMark({ className = '' }: { className?: string }) {
  const { mark } = useStudentMark()
  if (!mark) return null
  return <MarkChip mark={mark} className={className} />
}

/**
 * صفة الطالب في صفحة الحساب: لوحُ التفاصيل للموثَّق، والدعوة لغيره.
 *
 * الفرعان في مكوّن واحد لأنهما يقرآن الحالة نفسها — ومكوّنان متجاوران كانا
 * سيناديان `/student-verification/me` مرّتين، وأسوأ: يعرضان «طالب جامعي؟
 * وثّق بريدك» تحت لوحِ «حسابك موثَّق» في اللحظة بينهما.
 */
export function StudentVerificationSummary({
  className = '',
}: {
  className?: string
}) {
  const { mark, status, loading } = useStudentMark()
  if (loading) return null
  if (mark && status) {
    return <MarkPanel mark={mark} status={status} className={className} />
  }
  return <StudentDiscountNotice subject="مشترياتك" className={className} />
}
