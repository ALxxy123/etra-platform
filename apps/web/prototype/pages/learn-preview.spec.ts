import * as React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// الوحدة تُصيَّر بـJSX الكلاسيكي، فتقرأ `React` من النطاق العام عند الاستيراد.
;(globalThis as typeof globalThis & { React: typeof React }).React = React

const { embeddedVideoUrl, progressRequestPath } = await import('./learnScreens')

/**
 * عقد «المعاينة كطالب».
 *
 * الأدمن والمرشد يفتحان شاشتي التعلّم نفسيهما ليفحصا ما رُفع قبل نشره. وهذا
 * يعمل بلا تعديل صلاحيات: `ensureCanAccessCourse` يحوّلهما إلى
 * `ensureCanManageCourse`، فبنية المعسكر ورابط الفيديو متاحان لهما — حتى على
 * المسودّة. أما `/enrollments/*` فمتحكّمه كلّه `@Roles(STUDENT)`، فأي نداء له
 * من المعاينة يرتدّ ٤٠٣ ويُظهر خطأً على معاينة سليمة.
 *
 * الحارس هنا يمنع أمرين: عودة نداء التقدّم إلى مسار المعاينة، وانشقاق شاشة
 * معاينة ثانية عن شاشة الطالب — فيفحص الأدمن ما لا يراه الطالب.
 */

const screen = readFileSync(
  resolve(import.meta.dirname, 'learnScreens.tsx'),
  'utf8',
)

/** المصدر بلا تعليقات: التعليق يشرح القاعدة وقد يذكر ما تمنعه. */
const code = screen.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('مسار قراءة التقدّم', () => {
  it('لا يُنادى في المعاينة إطلاقاً', () => {
    expect(progressRequestPath('course-1', true)).toBeNull()
  })

  it('يُنادى بمعرّف المعسكر للطالب', () => {
    expect(progressRequestPath('course-1', false)).toBe(
      '/enrollments/course-1/progress',
    )
  })

  it('بلا معرّف لا مسار — لا نداء بـ`undefined` في الرابط', () => {
    expect(progressRequestPath(undefined, false)).toBeNull()
  })
})

describe('روابط الفيديو المضمّنة', () => {
  const EXPECTED = 'https://www.youtube-nocookie.com/embed/x9MH1-uPnpI?playsinline=1&rel=0&modestbranding=1&enablejsapi=1&iv_load_policy=3'

  it('تحوّل رابط مشاهدة YouTube إلى رابط المشغّل المضمّن', () => {
    expect(embeddedVideoUrl('https://www.youtube.com/watch?v=x9MH1-uPnpI')).toBe(EXPECTED)
  })

  it('تدعم الروابط المختصرة وShorts', () => {
    expect(embeddedVideoUrl('https://youtu.be/x9MH1-uPnpI')).toBe(EXPECTED)
    expect(embeddedVideoUrl('https://youtube.com/shorts/x9MH1-uPnpI')).toBe(EXPECTED)
  })

  it('يستخدم نطاق youtube-nocookie.com لتقليل التتبّع', () => {
    const url = embeddedVideoUrl('https://www.youtube.com/watch?v=x9MH1-uPnpI')
    expect(url).toContain('youtube-nocookie.com')
    expect(url).not.toContain('youtube.com/embed')
  })

  it('يُفعّل IFrame API لدعم التحكّم في الصوت', () => {
    expect(embeddedVideoUrl('https://www.youtube.com/watch?v=x9MH1-uPnpI')).toContain('enablejsapi=1')
  })

  it('تترك ملف الفيديو المباشر للمشغّل الأصلي وترفض النطاقات المنتحلة', () => {
    expect(embeddedVideoUrl('https://files.etra.sa/lesson.mp4')).toBeNull()
    expect(
      embeddedVideoUrl('https://youtube.com.evil.example/watch?v=x9MH1-uPnpI'),
    ).toBeNull()
  })
})

describe('شاشات المعاينة', () => {
  it('لا يمرّر رابط صفحة YouTube إلى عنصر video الأصلي', () => {
    expect(screen).toContain('embeddedVideoUrl(lesson.videoUrl)')
    expect(screen).toContain('src={embeddedUrl}')
  })

  it('تعيد استعمال شاشتي الطالب لا نسخةً ثانية تفترق عنهما', () => {
    expect(screen).toContain('<StudentCoursePage preview')
    expect(screen).toContain('<StudentLessonPage preview')
  })

  it('لا كتابة تقدّم من المعاينة — حارس في `markComplete` نفسها', () => {
    expect(screen).toContain('if (!lesson || preview) return')
  })

  it('كل نداء لمسار التسجيلات يمرّ بالدالّة الحارسة', () => {
    // التعليقات تُنزع: هي تشرح القاعدة وتذكر المسار، ولا تُنادي شيئاً.
    const calls = code.match(/['"`]\/enrollments\//g) ?? []
    // نداءان اثنان فقط: القراءة داخل `progressRequestPath`، والكتابة داخل
    // `markComplete` وهي محروسة بـ`preview` أعلاه. أيّ ثالث يجب أن يُراجَع.
    expect(calls).toHaveLength(2)
  })

  it('مسار المعاينة يطابق شكل مسار الطالب فلا تتفرّع بناة الروابط', () => {
    expect(screen).toContain("basePath: '/admin/preview/courses'")
    expect(screen).toContain("basePath: '/mentor/preview/courses'")
    expect(screen).toContain("const STUDENT_BASE_PATH = '/student/courses'")
  })

  it('لا رابط درسٍ مكتوب يدوياً بمسار الطالب داخل الشاشتين', () => {
    /*
     * الشاشتان تنتهيان عند أغلفة المعاينة؛ وما بعدها شاشة الاختبار وحدها،
     * وهي لا تُعاين (مسارات المحاولة والتسليم `@Roles(STUDENT)`) فيبقى
     * رابطها بمسار الطالب صحيحاً. الفحص محصور بما قبلها.
     */
    const learnViews = code.slice(0, code.indexOf('const PREVIEW_ROLE_PATHS'))
    expect(learnViews).not.toContain('`/student/courses/${')
  })

  it('يُعلن للمعاين أن ما يفعله لا يُحفظ', () => {
    expect(screen).toContain('learn-preview-banner')
    expect(screen).toContain('معاينة كطالب')
    expect(screen).toContain('لا يُحتسب تقدّم ولا تُصدر شهادة')
  })
})
