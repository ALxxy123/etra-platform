import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const routes = read('../AppRoutes.tsx')
const nav = read('../nav/config.ts')
const pages = read('./lifecycleScreens.tsx')
const camps = read('./studentBootcamps.tsx')
const home = read('./studentScreens.tsx')
const checkout = read('./publicScreens.tsx')
const product = read('./bootcampScreens.tsx')
const legal = read('./legalScreens.tsx')
const refund = read('./refundScreens.tsx')

describe('مسارات رسائل الرحلة وتحكّماتها', () => {
  it('تفضيلات البريد داخل حساب الطالب، والمسار العام القديم يحوّل إليها', () => {
    expect(routes).toContain('path="email-preferences" element={<StudentEmailPreferences />}')
    expect(routes).toContain('<Navigate to="/student/email-preferences" replace />')
    expect(nav).toContain('/student/email-preferences')
    expect(pages).toContain("'/lifecycle/preferences'")
  })

  it('الإيقاف من البريد يتطلب تأكيداً صريحاً — فتح الرابط لا يغيّر شيئاً', () => {
    expect(routes).toContain('path="email/unsubscribe"')
    expect(pages).toContain('backendGet<UnsubscribeCheck>')
    expect(pages).toContain("external ? '/announcements/external-unsubscribe' : '/lifecycle/unsubscribe'")
    expect(pages).toContain('backendPost(unsubscribePath, { token }, false)')
    expect(pages).toContain('تأكيد الإيقاف')
  })

  it('لوحة الإدارة: قواعد، ومعاينة معزولة، وإرسال تجريبي لبريد الأدمن وحده، وسبب إلزامي', () => {
    expect(routes).toContain('path="lifecycle" element={<AdminLifecyclePage />}')
    expect(nav).toContain('/admin/lifecycle')
    expect(pages).toContain('/lifecycle/admin/overview')
    expect(pages).toContain('/lifecycle/admin/messages')
    expect(pages).toContain('/lifecycle/admin/test')
    expect(pages).toContain('إرسال تجريبي لبريدي')
    expect(pages).toContain('sandbox=""')
    expect(pages).toContain('السبب (إلزامي)')
    expect(pages).not.toContain('window.prompt')
  })

  it('لا يعرض ما لا نعرفه: لا «تم التسليم» ولا «مرتدة»', () => {
    expect(pages).not.toContain('تم التسليم')
    expect(pages).not.toContain('مرتدة')
  })
})

describe('الإفصاح عن مدة الشهرين', () => {
  it('قبل الدفع وفي صفحة المنتج', () => {
    expect(checkout).toContain('مدة الوصول: شهران تقويميان')
    expect(product).toContain('شهران تقويميان من تفعيل تسجيلك')
  })

  it('في الشروط والاسترداد', () => {
    expect(legal).toContain('مدة الوصول إلى المعسكر')
    expect(refund).toContain('انتهاء مدة الوصول')
  })

  it('المعسكر المنتهي يبقى ظاهراً بحالته وما بقي متاحاً', () => {
    expect(camps).toContain('accessExpired')
    expect(camps).toContain('ExpiredBootcampView')
    expect(camps).toContain('/student/invoices')
    expect(camps).toContain('/student/certificates')
    expect(camps).toContain('/student/support')
  })

  it('«ما المتبقي قبل انتهاء وصولي؟» مبنية على الدروس والمهام الفعلية', () => {
    expect(camps).toContain('ما المتبقي قبل انتهاء وصولي؟')
    expect(camps).toContain('learning.outline.next.lessonId')
    expect(camps).toContain('#work-${row.id}')
  })

  it('الرئيسية لا تقترح «متابعة» معسكر منتهٍ', () => {
    expect(home).toContain('course.hasAccess')
  })
})
