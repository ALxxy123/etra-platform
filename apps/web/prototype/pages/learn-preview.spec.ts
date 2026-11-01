import * as React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// الوحدة تُصيَّر بـJSX الكلاسيكي، فتقرأ `React` من النطاق العام عند الاستيراد.
;(globalThis as typeof globalThis & { React: typeof React }).React = React

const { progressRequestPath } = await import('./learnScreens')
const { youtubeVideoId, youtubePlayerVars } = await import(
  '../lib/youtubePlayer'
)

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
  it('تستخرج معرّف الفيديو من رابط المشاهدة', () => {
    expect(youtubeVideoId('https://www.youtube.com/watch?v=x9MH1-uPnpI')).toBe(
      'x9MH1-uPnpI',
    )
  })

  it('تدعم الروابط المختصرة وShorts', () => {
    expect(youtubeVideoId('https://youtu.be/x9MH1-uPnpI')).toBe('x9MH1-uPnpI')
    expect(youtubeVideoId('https://youtube.com/shorts/x9MH1-uPnpI')).toBe(
      'x9MH1-uPnpI',
    )
  })

  it('تترك ملف الفيديو المباشر للمشغّل الأصلي وترفض النطاقات المنتحلة', () => {
    expect(youtubeVideoId('https://files.etra.sa/lesson.mp4')).toBeNull()
    expect(
      youtubeVideoId('https://youtube.com.evil.example/watch?v=x9MH1-uPnpI'),
    ).toBeNull()
  })
})

/**
 * الدرس مدفوع، ومشغّل YouTube الأصلي يعرض فوقه اسم القناة و«Watch on YouTube»
 * وقائمة «نسخ رابط الفيديو» — أي يسلّم رابط المحتوى لكل من يفتحه. و`controls: 0`
 * وحدها ما يُخفي ذلك كلّه؛ فأي عودة إليها تُعيد تسريب الرابط بصمت.
 */
describe('وسائط المشغّل', () => {
  const vars = youtubePlayerVars()

  it('تُطفئ واجهة YouTube بالكامل فلا يظهر رابط خارج إترا', () => {
    expect(vars.controls).toBe(0)
    expect(vars.fs).toBe(0)
    expect(vars.rel).toBe(0)
  })

  it('تُبقي التشغيل داخل الصفحة على الجوال', () => {
    expect(vars.playsinline).toBe(1)
  })
})

describe('شاشات المعاينة', () => {
  /*
   * رابط صفحة YouTube ليس ملف فيديو: تمريره إلى `<video>` يترك المشغّل عند
   * 0:00 بلا خطأ ظاهر. فيُفحص أولاً، ولا يبلغ المشغّل الأصلي إلا ملف مباشر.
   */
  it('يعرض درس YouTube بمشغّل إترا لا بإطار YouTube مكشوفاً', () => {
    expect(code).toContain('lessonVideoSource(lesson.videoUrl)')
    expect(code).toContain('<YouTubeVideo')
    expect(code).not.toContain('youtube-nocookie.com/embed')
  })

  /*
   * رابط مشاركة Google Drive بلغ `<video>` فرأى الطلاب مشغّلاً أسود على 0:00.
   * لا يبلغ المشغّل الأصلي إلا ما صنّفته الدالة المشتركة ملفاً، وفشله يُقال.
   */
  it('لا يمرّر إلى `<video>` إلا ملفاً مباشراً، ويقول فشله بكلمات', () => {
    expect(code).toContain("source?.kind === 'file' && lesson.videoUrl")
    expect(code).toContain("if (source?.kind === 'unsupported') return <VideoLinkProblem />")
    expect(code).toContain('onError={() => setFileFailed(true)}')
  })

  it('تعيد استعمال شاشتي الطالب لا نسخةً ثانية تفترق عنهما', () => {
    expect(screen).toContain('<StudentCoursePage preview')
    expect(screen).toContain('<StudentLessonPage preview')
  })

  it('لا كتابة تقدّم من المعاينة — حارس في `markComplete` نفسها', () => {
    expect(screen).toContain('if (!lesson || preview) return')
  })

  /*
   * القاعدة لا العدد: كل نداء لـ`/enrollments/*` يجب أن يكون خلف حارس
   * المعاينة. كان الاختبار يعدّ النداءات (اثنان)، فانكسر حين أُضيف تسجيل بدء
   * الدرس — نداءٌ مشروع ومحروس. العدّ يمنع الإضافة ولا يثبت الحراسة.
   *
   * القراءة تمرّ بـ`progressRequestPath` (مُختبَرة أعلاه)، وكل كتابة داخل
   * خطّاف (`useEffect`/`useCallback`) يبدأ بخروجٍ عند `preview`.
   */
  it('كل نداء لمسار التسجيلات خلف حارس المعاينة', () => {
    const sites = [...code.matchAll(/['"`]\/enrollments\//g)].map((m) => m.index ?? 0)
    expect(sites.length).toBeGreaterThan(0)
    for (const site of sites) {
      const before = code.slice(0, site)
      const hook = Math.max(before.lastIndexOf('useEffect('), before.lastIndexOf('useCallback('))
      const fn = before.lastIndexOf('function progressRequestPath(')
      if (fn > hook) {
        // مسار القراءة: الدالّة نفسها تعيد null في المعاينة.
        expect(code.slice(fn, site)).toContain('if (preview || !courseId) return null')
        continue
      }
      expect(hook, `نداء تسجيلات خارج أي خطّاف عند ${site}`).toBeGreaterThan(-1)
      expect(code.slice(hook, site)).toMatch(/if \([^)]*\bpreview\b[^)]*\) return/)
    }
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
