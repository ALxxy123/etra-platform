import { SOCIAL_HUB_URL } from '@etra/constants'
import { ArrowUpLeft, Lock } from 'lucide-react'
import './ClosedNotice.css'

/**
 * حالة «التسجيل مغلق» — بديل النموذج حين يُغلق الأدمن بوّابته.
 *
 * ## لماذا لوحة لا صفحة 404
 *
 * الإغلاق مؤقّت، والصفحة مفهرسة ومُشار إليها من روابط منشورة. فحذفها يكسر تلك
 * الروابط ويُسقط ترتيبها، بينما اللوحة تُبقي الزائر على السياق: يقرأ ما
 * البرنامج، ويعرف أن الباب سيُفتح، ولا يظنّ أن إترا ألغت المسار.
 *
 * ## لماذا تنتهي برابط الحسابات
 *
 * زائرٌ وصل إلى نموذج مغلق هو أكثر من يستحقّ أن يُخبَر بموعد الفتح، وليس لدينا
 * بريده لنراسله — النموذج هو ما كان سيعطينا إياه. فالمخرج الوحيد أن نحوّله إلى
 * قناة يملكها هو: حسابات إترا. ولهذا لا تنتهي اللوحة باعتذار بل بخطوة.
 *
 * والوجهة `SOCIAL_HUB_URL` لا حساب بعينه: صفحة واحدة تجمعها كلّها، فإضافة
 * حساب جديد لا تحتاج نشراً.
 *
 * ## النسختان
 *
 * `feature` لقسمٍ كامل يحلّ محلّ نموذج (صفحة المرشد)، و`inline` داخل بطاقة
 * ضيّقة (بطاقات `/collaborate`). النصّ والوجهة واحد، والفرق مقاسٌ لا مضمون —
 * فلا تفترق الرسالتان حين تُعدَّل إحداهما.
 */

const DEFAULT_NOTE =
  'أُغلق استقبال الطلبات مؤقتاً. نعلن عن فتحه من جديد عبر حسابات إترا الرسمية.'

export function ClosedNotice({
  title = 'التسجيل مغلق حالياً',
  note,
  variant = 'feature',
  className = '',
}: {
  title?: string
  note?: string
  variant?: 'feature' | 'inline'
  className?: string
}) {
  const body = note?.trim() || DEFAULT_NOTE

  return (
    <section
      className={`closed-notice closed-notice--${variant} ${className}`.trim()}
      role="status"
      aria-label={title}
    >
      <span className="closed-notice__icon" aria-hidden>
        <Lock size={variant === 'feature' ? 22 : 18} strokeWidth={1.8} />
      </span>

      <div className="closed-notice__body">
        <h3 className="closed-notice__title">{title}</h3>
        <p className="closed-notice__text">{body}</p>

        <div className="closed-notice__follow">
          <p className="closed-notice__follow-lead">
            يصلك إعلان إعادة الفتح أولاً عبر حساباتنا الرسمية.
          </p>
          {/*
            `noopener noreferrer` مع `target="_blank"`: الأول يمنع الصفحة
            المفتوحة من الوصول إلى `window.opener`، والثاني يمنع تسريب مسار
            الإحالة.
          */}
          <a
            className="closed-notice__cta"
            href={SOCIAL_HUB_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>تابع حسابات إترا</span>
            <ArrowUpLeft size={16} strokeWidth={2} aria-hidden />
            <span className="visually-hidden">(يفتح في تبويب جديد)</span>
          </a>
        </div>
      </div>
    </section>
  )
}
