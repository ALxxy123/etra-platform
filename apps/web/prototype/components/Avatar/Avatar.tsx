import { useEffect, useState } from 'react'
import './Avatar.css'

type Size = 'sm' | 'md' | 'lg' | 'xl'

/** أبعاد العرض بالبكسل — تطابق `Avatar.css`. */
const SIZE_PX: Record<Size, number> = { sm: 32, md: 40, lg: 48, xl: 64 }

export type AvatarProps = {
  name: string
  src?: string
  size?: Size
  className?: string
}

export function Avatar({ name, src, size = 'md', className = '' }: AvatarProps) {
  const initial = name.trim().charAt(0) || '?'
  /*
   * صورة كُسر رابطها ترجع إلى الحرف الأوّل.
   *
   * `<img>` بمصدر ساقط ترسم أيقونة الصورة المكسورة في المتصفّح — وهي أسوأ
   * من الحرف بكثير. والصور هنا مستضافة عندنا، لكنها تُحذف أو يُبدَّل النطاق.
   */
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])

  const px = SIZE_PX[size]
  const showImage = Boolean(src) && !failed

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
          src={src}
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
          onError={() => setFailed(true)}
        />
      ) : (
        initial
      )}
    </span>
  )
}
