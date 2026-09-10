import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { Skeleton } from '../components/Skeleton/Skeleton'

/*
 * تحميل الشاشات عند الحاجة.
 *
 * كانت كل شاشات الأدوار الخمسة في حزمة واحدة (1.28MB خام): زائر الصفحة
 * الرئيسية يحمّل لوحة الأدمن ورسومها البيانية ورافع الفيديو، والطالب يحمّل
 * شاشات المالية. الآن كل ملف شاشات قطعة مستقلّة تُجلب حين يُفتح مسارها.
 */

/** علامة «أعدنا التحميل مرّة» — تمنع حلقة إعادة تحميل لا تنتهي. */
const RELOAD_FLAG = 'etra-chunk-reload'

/**
 * قطعة لم تُجلب بعد نشرٍ جديد: الصفحة المفتوحة تحمل أسماء قطع بهاش قديم حذفها
 * النشر، فيفشل الاستيراد بلا ذنب للمستخدم. إعادة تحميل واحدة تجلب الفهرس
 * الجديد بأسمائه الجديدة؛ وإن فشل مجدداً فالعطل حقيقي ويصل حدّ الخطأ.
 */
async function withStaleChunkRecovery<M>(loader: () => Promise<M>): Promise<M> {
  try {
    const module = await loader()
    try {
      sessionStorage.removeItem(RELOAD_FLAG)
    } catch {
      // التخزين محجوب (وضع خاص صارم) — لا شيء يُمسح
    }
    return module
  } catch (error) {
    let reloaded = true
    try {
      reloaded = sessionStorage.getItem(RELOAD_FLAG) === '1'
      if (!reloaded) sessionStorage.setItem(RELOAD_FLAG, '1')
    } catch {
      // بلا تخزين لا نضمن ألّا تتكرّر إعادة التحميل — نترك الخطأ يظهر
    }
    if (!reloaded && typeof window !== 'undefined') {
      window.location.reload()
      // الصفحة تُعاد الآن؛ وعدٌ لا يُحسم يمنع وميض شاشة الخطأ قبلها.
      return new Promise<M>(() => undefined)
    }
    throw error
  }
}

/**
 * `React.lazy` لتصدير مُسمّى — ملفات الشاشات هنا تصدّر عدّة شاشات بأسمائها
 * لا تصديراً افتراضياً واحداً. النوع المُعاد هو نوع المكوّن نفسه، فخصائصه
 * (`role` في المعاينة، `readOnly` في المنح) تبقى مفحوصة عند الاستعمال.
 */
export function lazyNamed<M, K extends keyof M>(
  loader: () => Promise<M>,
  name: K,
): LazyExoticComponent<ComponentType<Props<M[K]>>> {
  return lazy(async () => ({
    default: (await withStaleChunkRecovery(loader))[name] as ComponentType<Props<M[K]>>,
  }))
}

/** خصائص مكوّن؛ `never` لتصديرٍ ليس مكوّناً — فيفشل استعماله في JSX عند الفحص. */
type Props<C> = C extends ComponentType<infer P> ? P : never

/**
 * ما يُرى أثناء جلب شاشة: هيكل بسيط بمكان المحتوى، والإطار حوله (الرأس
 * والقائمة الجانبية) باقٍ لأن الحدّ داخل التخطيط لا فوقه. والانتقال بين
 * المسارات يمرّ عبر `startTransition` في الموجّه، فتبقى الشاشة السابقة ظاهرة
 * حتى تصل التالية — هذا الهيكل يُرى في الفتح الأول وحده غالباً.
 */
export function RouteFallback() {
  return (
    <div className="route-fallback" role="status" aria-live="polite">
      <span className="route-fallback__label">جارٍ تحميل الصفحة…</span>
      <Skeleton variant="title" />
      <Skeleton variant="text" />
      <Skeleton variant="text" />
      <Skeleton variant="image" />
    </div>
  )
}
