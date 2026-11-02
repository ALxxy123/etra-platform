import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./studentScreens.tsx', import.meta.url),
  'utf8',
)

describe('student dashboard data truth', () => {
  it('uses explicit resource states for every dashboard read', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('DashboardResourceState')
  })

  it('does not invent activity, level, duration, or quiz outcomes', () => {
    expect(source).not.toContain('سبعة أيام متتالية')
    expect(source).not.toContain('المستوى: متوسط')
    expect(source).not.toContain('اختبارات ناجحة')
    expect(source).not.toContain('durationMinutes ?? 60')
  })

  /*
   * `GET /notifications` يُعيد `{ items, total, … }` لا مصفوفة. استهلاكه
   * مصفوفةً كان ينادي `.map` على كائن فتنهار شاشة الإشعارات، ويقرأ `.length`
   * من كائن في الرئيسية فيظهر «آخر نشاط» فارغاً أبداً.
   */
  it('unwraps the paginated notifications payload at every read', () => {
    const reads = [...source.matchAll(/path: '\/notifications',[\s\S]{0,300}?\}\)/g)]
    expect(reads.length).toBeGreaterThan(0)
    for (const [block] of reads) {
      expect(block, 'استهلاك /notifications بلا فكّ ترقيم').toContain(
        'pageItems',
      )
    }
  })

  /*
   * المعسكر المباشر لا دروس فيه ولا نسبة إنجاز، فإدخاله في متوسط التقدّم
   * يخفض المتوسط بصفرٍ لا يعني تعثّراً. المسجّل وحده يُحتسب — وهو ما ورثته
   * الدورات المحذوفة بعد أن صارت معسكرات مسجّلة.
   */
  it('keeps live bootcamps out of the progress average', () => {
    expect(source).toContain('const teachingCourses')
    expect(source).toContain('(course) => course.isRecorded')
  })

  /*
   * أثبته التدقيق بالمتصفّح: «إنجازاتي» كانت تعرض ٢٣٪ لطالبٍ في معسكر مسجّل
   * بـ٤٥٪ وآخر مباشر بلا نسبة — أي (٤٥+٠)÷٢. الفصل يجب أن يسري على كل شاشة تحسب
   * متوسطاً، لا على الرئيسية وحدها.
   */
  it('excludes live bootcamps from every progress average on every screen', () => {
    /*
     * ثلاث شاشات وقعت في العيب نفسه (الرئيسية، إنجازاتي، خريطة التقدّم).
     * فالحارس على **كل** متوسط في الملف: أي مصفوفة يُقسَم عليها يجب أن تكون
     * مُصفّاة إلى المسجّلة وحدها، لا مصفوفة التسجيلات الخام.
     */
    const averages = [
      ...source.matchAll(
        /(\w+)\s*\.reduce\(\(sum, course\) => sum \+ course\.progress, 0\)\s*\/\s*\n?\s*(\w+)\.length/g,
      ),
    ]
    expect(averages.length).toBeGreaterThan(0)
    for (const [, left, right] of averages) {
      expect(left, 'متوسط على مصفوفة غير مُصفّاة').toBe('teachingCourses')
      expect(right, 'قسمة على عدد غير مُصفّى').toBe('teachingCourses')
    }
  })

  /*
   * `{course.progress}٪` يطبع رقماً لاتينياً («45٪») بينما تعرض الرئيسية
   * «٤٥٪» للرقم نفسه. التناقض بين شاشتين في المنصة الواحدة يُقرأ إهمالاً.
   */
  it('formats every percentage through the Arabic formatter', () => {
    expect(source).not.toMatch(/\{\s*course\.progress\s*\}\s*٪/)
    expect(source).toContain('formatArPercent(currentCourse.progress)')
  })

  /*
   * الخادم يرسل `message` ولم تكن الشاشة تعرضه — عنوانٌ بلا محتوى ومعلومةٌ
   * محجوبة بلا سبب. و`type` كان يُطبع خاماً («SYSTEM») وسط واجهة عربية.
   */
  it('renders the notification body and a translated type', () => {
    expect(source).toContain('{notification.message}')
    expect(source).toContain('notificationTypeLabel(notification.type)')
    expect(source).not.toMatch(/\{\s*n\.type\s*\}/)
  })

  /*
   * بطاقة تحمل عنواناً بلا محتوى — `<Panel><p>المعلومات الشخصية</p></Panel>` —
   * تظهر للمستخدم صندوقاً فارغاً مكسوراً فوق نموذجه الحقيقي.
   */
  it('has no placeholder panel on the profile screen', () => {
    expect(source).not.toContain('<p className="is-active">المعلومات الشخصية</p>')
  })

  it('implements work-hub tabs as accessible controls', () => {
    const hub = readFileSync(new URL('./studentWorkHub.tsx', import.meta.url), 'utf8')
    expect(hub).toContain('role="tablist"')
    expect(hub).toContain("aria-selected={tab === 'assignments'}")
    expect(hub).toContain("aria-selected={tab === 'quizzes'}")
  })
})
