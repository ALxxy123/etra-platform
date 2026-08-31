import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * مسار المعسكرات — **تمرير المؤشّر بلا تقطيع**.
 *
 * كان المرور على البطاقات يهتزّ. والسبب خمسة أشياء متراكبة، كلٌّ منها وحده
 * محتمَل ومجتمعةً تُنتج ارتجافاً ظاهراً:
 *
 * ١. **حلقة بين التمرير والمؤشّر**: `scrollIntoView` السلس كان يعمل على كل
 *    تفعيل أياً كان مصدره. فالشريط يتحرّك تحت مؤشّرٍ ثابت، فتخرج البطاقة
 *    وتدخل جارتها، فيقع `pointerenter` جديد فيمرّر ثانيةً — تذبذب لا يقف.
 * ٢. **إطار انهيار بين بطاقتين**: `onPointerLeave` لكل بطاقة كان يُفرغ
 *    المعاينة، والانتقال إلى الجارة حدثان منفصلان — فبينهما إطارٌ لا
 *    موسَّع فيه: ينكمش الشريط كلّه ثم يتوسّع. وميض.
 * ٣. **`onScroll` بلا خنق**: قياس `getBoundingClientRect()` لكل بطاقة على
 *    كل حدث تمرير — عشرات القياسات القسرية للتخطيط في الثانية.
 * ٤. **معالجات متغيّرة المرجع**: `cardProps` بـ`useCallback([state])` تولّد
 *    كائناً جديداً لكل بطاقة عند كل مرور، فتُعاد كلّها تصييراً.
 * ٥. **`scroll-snap` يصارع المتحرّكة**: يعيد المحاذاة كلّما تغيّر عرض بطاقة،
 *    والعرض يتغيّر على مدى المتحرّكة كلّها.
 */

const read = (path: string) =>
  readFileSync(resolve(import.meta.dirname, path), 'utf8')

const screen = read('bootcampScreens.tsx')
const hook = read('../lib/useInteractiveCatalogue.ts')
const card = read('../components/CampCard/CampCard.tsx')
const railCss = read('bootcamps.css')
const cardCss = read('../components/CampCard/CampCard.css')

describe('١ — لا حلقة بين التمرير والمؤشّر', () => {
  it('التمرير التلقائي يتبع المصدر لا مجرّد البطاقة النشطة', () => {
    expect(hook).toContain('autoScrollId')
    expect(hook).toContain("state.source === 'keyboard'")
  })

  it('أثر `scrollIntoView` معلّق على `autoScrollId` وحده', () => {
    const effect = screen.slice(
      screen.indexOf('if (!autoScrollId) return;'),
      screen.indexOf('const moveRail'),
    )
    expect(effect).toContain('scrollIntoView')
    expect(effect).toContain('}, [autoScrollId, bootcamps]);')
    // البطاقة النشطة أياً كان مصدرها لم تعد تقود التمرير.
    expect(screen).not.toContain('catalogue.pinnedId ?? catalogue.previewId')
  })
})

describe('٢ — لا إطار انهيار بين بطاقتين', () => {
  it('البطاقة لا تملك `onPointerLeave` خاصاً بها', () => {
    expect(card).not.toContain('onPointerLeave={onPointerLeave}')
  })

  it('المغادرة تُلتقط عند حاوية الشريط مرّة واحدة', () => {
    expect(hook).toContain('onRailPointerLeave')
    expect(screen).toContain('onPointerLeave={catalogue.onRailPointerLeave}')
  })
})

describe('٣ — مزامنة الموضع مخنوقة بإطار', () => {
  it('قياسٌ واحد لكل إطار عرض لا لكل حدث تمرير', () => {
    const sync = screen.slice(
      screen.indexOf('const syncRailIndex'),
      screen.indexOf('<div className="camp-catalogue"'),
    )
    expect(sync).toContain('if (syncFrameRef.current !== null) return;')
    expect(sync).toContain('requestAnimationFrame')
  })

  it('القياسات تُجمع كلّها قبل أي كتابة — لا قياس بين قياسين', () => {
    const sync = screen.slice(
      screen.indexOf('const syncRailIndex'),
      screen.indexOf('<div className="camp-catalogue"'),
    )
    const reads = sync.indexOf('getBoundingClientRect().right,')
    const write = sync.indexOf('setRailIndex((current)')
    expect(reads).toBeGreaterThan(-1)
    expect(write).toBeGreaterThan(reads)
  })

  it('لا تُعاد الحالة إن لم يتغيّر الموضع', () => {
    expect(screen).toContain('current === closestIndex ? current : closestIndex')
  })
})

describe('٤ — معالجات ثابتة المرجع', () => {
  it('المعالجات تُبنى مرّة وتُحفظ بمعرّفها فلا تُعاد كل البطاقات تصييراً', () => {
    expect(hook).toContain('handlersFor')
    expect(hook).toContain('handlers.set(id, next)')
  })

  it('المصالحة تتبع القائمة لا كل تفاعل، وبحدثٍ واحد', () => {
    expect(hook).toContain("dispatch({ type: 'reconcile', visibleIds: visible })")
    expect(hook).toContain('}, [handlers, visible])')
  })

  it('معالجات ما لم يعد معروضاً تُقلَّم فلا تتراكم', () => {
    expect(hook).toContain('if (!visible.has(id)) handlers.delete(id)')
  })
})

describe('٥ — الالتقاط لا يصارع المتحرّكة', () => {
  it('يتوقّف ما دامت بطاقة موسَّعة', () => {
    expect(screen).toContain('camp-grid--settling')
    expect(railCss).toMatch(
      /\.camp-grid--rail\.camp-grid--settling\s*\{[^}]*scroll-snap-type:\s*none/s,
    )
  })

  it('إعادة التخطيط محبوسة داخل البطاقة', () => {
    expect(railCss).toMatch(
      /\.camp-grid--rail\s*>\s*\.camp-card\s*\{[^}]*contain:\s*layout paint/s,
    )
  })

  it('لا انتقال معلَّق على خاصّية لا تتحرّك', () => {
    const rule = railCss.slice(
      railCss.indexOf('.camp-grid--rail > .camp-card {'),
      railCss.indexOf('.camp-grid--rail > .camp-card--expanded'),
    )
    expect(rule).toContain('flex-basis')
    expect(rule).not.toContain('transform 0.18s')
  })

  it('العمودان يتناسبان من أول إطار فلا يُسحق المتن ثم ينفرج', () => {
    // `minmax(280px, …)` كان يعطي الوسائط ٢٨٠ من أصل ٣٢٠ في بداية التوسّع.
    const expanded = cardCss.slice(
      cardCss.indexOf('.camp-card--expanded {'),
      cardCss.indexOf('.camp-card--pinned'),
    )
    expect(expanded).toContain('grid-template-columns: minmax(0, 0.95fr)')
    expect(expanded).not.toContain('minmax(280px')
  })
})

describe('المعسكرات على الرئيسية', () => {
  const landing = read('editorial/LandingPage.tsx')

  it('تستعمل مسار `/bootcamps` نفسه لا نسخةً ساكنة منه', () => {
    expect(landing).toContain('<BootcampCatalogue')
    expect(landing).not.toContain('selectEditorialBootcamps')
  })

  it('تعرض كل المعسكرات لا بطاقتين مختارتين', () => {
    expect(landing).toContain('bootcamps={bootcamps.data}')
  })

  it('تحمل شارة «جديد» ومسار التحميل كصفحة المعسكرات', () => {
    expect(landing).toContain('newestPublishedId')
    expect(landing).toContain('<CampGridSkeleton />')
  })
})
