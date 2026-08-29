import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..', '..', '..', '..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

const PUBLIC_LAYOUT_TSX = 'apps/web/prototype/layouts/PublicLayout.tsx'
const PUBLIC_LAYOUT_CSS = 'apps/web/prototype/layouts/PublicLayout.css'
const DASH_CSS = 'apps/web/prototype/layouts/DashboardLayout.css'

/**
 * لوحات التحكّم تُصيَّر داخل `PublicLayout` المخصّص للموقع العام، وهذا مصدر
 * ثلاثة أعطال ظهرت للمستخدم على `/admin`. الاختبارات هنا تحرس إصلاحها.
 */
describe('قماش لوحة التحكّم وبنيتها', () => {
  it('لا يطرح ارتفاع رأسٍ لا يُعرض في اللوحة', () => {
    const css = read(DASH_CSS)
    const shell = css.slice(css.indexOf('.dash-shell'), css.indexOf('.dash-body'))

    // `calc(100vh - 80px)` كان يحجز مكاناً لرأس عام يخفيه `PublicLayout` على
    // مسارات اللوحة، فينقص ٨٠px تظهر منها خلفية الغلاف شريطاً بيجاً.
    expect(shell).toContain('min-height: 100vh')
    expect(shell).not.toMatch(/min-height:\s*calc\(100vh\s*-/)
  })

  it('الشريط الجانبي كذلك لا يُزاح ولا يقصر لرأسٍ غائب', () => {
    const css = read(DASH_CSS)
    const sidebar = css.slice(
      css.indexOf('.dash-sidebar {'),
      css.indexOf('.dash-sidebar__nav'),
    )

    // كان `top: 80px` مع `height: calc(100vh - 80px)` يبدأ به تحت أعلى الشاشة
    // ويقصر عنها — والشريط مخفيّ دون 1024px فلا يُعرض قطّ مع رأس عام.
    expect(sidebar).toMatch(/top:\s*0/)
    expect(sidebar).toMatch(/height:\s*100vh/)
    expect(sidebar).not.toMatch(/calc\(100vh\s*-/)
  })

  it('يعطي اللوحة قماشاً خاصاً بدل الورق البيج', () => {
    expect(read(PUBLIC_LAYOUT_CSS)).toMatch(/\.public-layout--dash\s*\{[^}]*background:/)
    expect(read(PUBLIC_LAYOUT_TSX)).toContain('public-layout--dash')
  })

  it('يحرّر عرض اللوحة من سقف الحاوية المشتركة', () => {
    expect(read(DASH_CSS)).toMatch(
      /\.dash-content\s+\.etra-container\s*\{[^}]*max-width:\s*none/,
    )
  })

  /**
   * المواصفة تسمح بعنصر `<main>` واحد، والمعرّف المكرّر يجعل رابط «تخطَّ إلى
   * المحتوى» يقفز إلى الغلاف لا إلى المحتوى. `DashboardLayout` يوفّر الاثنين،
   * فيتنازل عنهما الغلاف على مسارات اللوحة.
   */
  it('لا يُصيّر إلا عنصر main واحداً على مسارات اللوحة', () => {
    const tsx = read(PUBLIC_LAYOUT_TSX)
    const dash = read('apps/web/prototype/layouts/DashboardLayout.tsx')

    expect(dash).toContain('<main id="main-content"')
    // فرع اللوحة غلافٌ صامت: لا `<main>` ولا معرّف ولا رابط تخطٍّ ثانٍ.
    // (لا يُعدّ `<main>` في النصّ لأن التعليقات تذكره فيرتفع العدّ زوراً.)
    expect(tsx).toMatch(/isDashboardPath \? \(\s*<div className="public-main">/)
    expect(tsx).toMatch(/!isDashboardPath \? \(\s*<a className="skip-link"/)
  })

  /**
   * عطل بلّغ عنه المستخدم: «الأدمن ما يقدر يطلع إذا سجّل».
   *
   * كان زرّا الخروج الوحيدان داخل `.dash-mobile-bar` و`.dash-drawer`، وكلاهما
   * `display:none` فوق 1023px. فوق ذلك العرض لم يكن لأي دور مخرج من اللوحة،
   * والأدمن أشدّهم حصاراً: مساراته كلها تحت `/admin` ولا مدخل يعيده للموقع
   * العام، فيبقى تعديل شريط العنوان يدوياً هو الحلّ الوحيد.
   */
  it('يتيح تسجيل الخروج على سطح المكتب لا في الجوّال وحده', () => {
    const dash = read('apps/web/prototype/layouts/DashboardLayout.tsx')
    const css = read(DASH_CSS)

    // الزرّ موجود في الشريط الجانبي — وهو الظاهر وحده فوق 1023px.
    expect(dash).toContain('dash-sidebar__logout')
    expect(dash).toContain('dash-sidebar__footer')

    // ومخرج إلى الموقع العام بجانبه.
    expect(dash).toContain('dash-sidebar__site-link')

    // ولا يُخفى تذييل الشريط في أي استعلام وسائط.
    const desktopOnly = css.slice(0, css.indexOf('@media (max-width: 1023px)'))
    expect(desktopOnly).toContain('.dash-sidebar__footer')
    expect(desktopOnly).toContain('.dash-sidebar__logout')
  })
})
