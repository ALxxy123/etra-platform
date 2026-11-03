import { useState } from 'react'
import { PhotoViewer } from './PhotoViewer'
import { photoUrlAt } from './photoUrl'
import './Avatar.css'

type Size = 'sm' | 'md' | 'lg' | 'xl' | 'xxl'

/** أبعاد العرض بالبكسل — تطابق `Avatar.css`. */
const SIZE_PX: Record<Size, number> = { sm: 32, md: 40, lg: 48, xl: 64, xxl: 96 }

export type AvatarProps = {
  name: string
  src?: string
  size?: Size
  className?: string
  /**
   * الصورة تُفتح مكبّرة بالنقر. لا تُفعَّل داخل زرّ أو رابط (صفّ قائمة مثلاً):
   * الزرّ داخل زرّ غير صالح، والنقرة يأخذها الصفّ لا الصورة.
   */
  viewable?: boolean
  /** وصف تحت الاسم في نافذة العرض — الدور مثلاً. */
  caption?: string
}

export function Avatar({ name, src, size = 'md', className = '', viewable = false, caption }: AvatarProps) {
  const initial = name.trim().charAt(0) || '?'
  /*
   * صورة كُسر رابطها ترجع إلى الحرف الأوّل.
   *
   * `<img>` بمصدر ساقط ترسم أيقونة الصورة المكسورة في المتصفّح — وهي أسوأ
   * من الحرف بكثير. والصور هنا مستضافة عندنا، لكنها تُحذف أو يُبدَّل النطاق.
   *
   * الفشل يُربط بالرابط نفسه لا بعَلَم يُصفَّر في `useEffect`: الصورة التي
   * تحجبها CSP تفشل فوراً — قبل أن يجري تأثير التركيب — فكان التصفير يأتي
   * بعد الخطأ ويُبقي `<img>` المكسورة على الشاشة (1.56.1).
   */
  const [failedSrc, setFailedSrc] = useState<string>()

  const [viewing, setViewing] = useState(false)

  const px = SIZE_PX[size]
  // ضعف المقاس لشاشات 2x — صورة قوقل الافتراضية ٩٦ تتحبّب في دائرة ٦٤ أو ٩٦.
  const imageSrc = src ? photoUrlAt(src, px * 2) : src
  const showImage = Boolean(imageSrc) && failedSrc !== imageSrc
  const onImageError = () => setFailedSrc(imageSrc)

  // حساب بلا صورة لا يُفتح: الحرف المكبّر لا يضيف شيئاً.
  if (viewable && showImage) {
    return (
      <>
        <button
          type="button"
          className={`etra-avatar etra-avatar--${size} etra-avatar--viewable ${className}`.trim()}
          aria-label={`عرض صورة ${name}`}
          title={`عرض صورة ${name}`}
          onClick={(event) => {
            event.stopPropagation()
            setViewing(true)
          }}
        >
          <img src={imageSrc} alt="" width={px} height={px} loading="lazy" decoding="async" onError={onImageError} />
        </button>
        {viewing ? (
          <PhotoViewer src={src!} name={name} caption={caption} onClose={() => setViewing(false)} />
        ) : null}
      </>
    )
  }

  return (
    /*
     * `aria-hidden` دائماً لا حين وجود صورة فقط.
     *
     * كان مشروطاً بوجود الصورة، فالحساب بلا صورة **يُقرأ** — ويسمع مستخدم
     * قارئ الشاشة حرفاً واحداً معزولاً («أ») قبل الاسم الكامل الذي يليه
     * مباشرة. الصورة الرمزية زخرفةٌ في الحالتين، والاسم مكتوب بجوارها.
     */
    <span
      className={`etra-avatar etra-avatar--${size} ${className}`.trim()}
      aria-hidden
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt=""
          /*
           * الأبعاد صريحة ليحجز المتصفّح مكانها قبل التحميل: بدونها تقفز
           * قائمة المجتمع كلّها مع كل صورة تصل.
           *
           * و`lazy` لأن صفحة فيها ثلاثون تعليقاً تحمّل ثلاثين صورة دفعةً
           * واحدة وأغلبها خارج الشاشة. الرافع يحدّ المخرَج بـ800×800 فلا
           * يُحمَّل ملفٌ ضخم في دائرة ٣٢ بكسل.
           */
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          onError={onImageError}
        />
      ) : (
        initial
      )}
    </span>
  )
}
