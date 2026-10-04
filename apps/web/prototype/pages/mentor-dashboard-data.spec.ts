import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./mentorScreens.tsx', import.meta.url),
  'utf8',
)

describe('mentor dashboard data truth', () => {
  it('uses explicit resource states and real mentor endpoints', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('DashboardResourceState')
    expect(source).toContain('`/users/mentor/students/${id}`')
    expect(source).toContain("'/reports/mentor/earnings'")
  })

  it('removes unsupported or inert mentor claims', () => {
    expect(source).not.toContain('EMPTY_EARNINGS')
    expect(source).not.toContain('formatArCurrency(0)')
    expect(source).not.toContain('تقييم جماعي')
    expect(source).not.toContain('اعتماد الشهادة')
    expect(source).not.toContain('مرشد معتمد')
  })

  /*
   * لا مُصيّر DOM في هذا المشروع، فتُفحص وصلات الشاشة على المصدر — نمط
   * `dashboard-contracts.spec.ts` نفسه. أمّا المنطق الحقيقي (فكّ الصفحة
   * والتراجع عن صفحة أُفرغت) فمُستخرَج دوالَّ نقيّة تُختبر في
   * `lib/pagedResource.spec.ts` سلوكاً لا نصّاً.
   */
  describe('ترقيم طابور المراجعة', () => {
    it('يطلب صفحة محدّدة بحجم مضبوط لا القائمة كلها', () => {
      expect(source).toContain(
        '`/assignments/submissions/pending?page=${submissionsPage}&pageSize=${SUBMISSIONS_PAGE_SIZE}`',
      )
      expect(source).toContain('select: (raw) => pageOf<MentorSubmission>(')
    })

    /* الانهيار الذي وُجدت `pageOf` لأجله: `.map` على كائن الصفحة. */
    it('لا يعامل كائن الصفحة معاملة المصفوفة في أيٍّ من المستهلكَين', () => {
      expect(source).toContain('submissionData.items.map(submissionRow)')
      expect(source).toContain('data.items.map(submissionRow)')
      expect(source).toContain('data.items.find((item) => item.id === r.id)')
      expect(source).not.toContain('submissionData.map(')
      expect(source).not.toContain('data.find((item) => item.id === r.id)')
    })

    it('لوحة المرشد لا تدير صفحة — الشاشة وحدها تديرها', () => {
      expect(source).toContain('function useMentorData(submissionsPage = 1)')
      // اللوحة وشاشة الطلاب تناديانه بلا معامل ⇒ الصفحة الأولى كما كانتا.
      expect(source).toContain(
        'const { user, dashboard, submissions, sessions, earnings } = useMentorData()',
      )
      expect(source).toContain('const { students } = useMentorData()')
      expect(source).toContain('useMentorData(page)')
    })

    it('يعرض شريط صفحات بنمط المشروع ويعطّل طرفيه', () => {
      expect(source).toContain('صفحة {page.toLocaleString(')
      expect(source).toContain('disabled={page <= 1}')
      expect(source).toContain('disabled={page >= data.totalPages}')
      expect(source).toContain('setPage((current) => current - 1)')
      expect(source).toContain('setPage((current) => current + 1)')
      // لا نمط ثانٍ: لا تمرير لا نهائي.
      expect(source).not.toContain('IntersectionObserver')
      expect(source).not.toContain('infinite')
    })

    it('يتراجع عن صفحة أُفرغت بعد التقييم عبر الدالّة النقيّة', () => {
      expect(source).toContain('shouldStepBackAfterEmptyPage({')
      // التراجع بعد نجاح الجلب لا قبله، والتقييم يُعيد الجلب أولاً.
      expect(source).toContain('submissions.retry()')
    })
  })

  describe('ترقيم سجلّ الأرباح وتصديره', () => {
    it('يطلب صفحة من سجلّ الأرباح لا التاريخ كلّه', () => {
      expect(source).toContain(
        '`/reports/mentor/earnings?page=${page}&pageSize=${EARNINGS_PAGE_SIZE}`',
      )
    })

    /* أهمّ تأكيدة هنا: الملف يحمل التاريخ كلّه لا الصفحة المعروضة. */
    it('يصدّر كل الصفحات لا `data.rows` وحدها', () => {
      expect(source).toContain('collectAllPages<MentorEarningsRow>')
      expect(source).toContain('pageSize=${EXPORT_FETCH_SIZE}')
      // لم يعد يُبنى الملف من الصفحة المعروضة.
      expect(source).not.toContain('data.rows.map((row) => [')
    })

    it('يمنع تصديراً موازياً ويعرض التقدّم', () => {
      expect(source).toContain('if (exporting) return')
      expect(source).toContain("disabled={!total || exporting !== null}")
      expect(source).toContain('جارٍ تجهيز الملف…')
    })

    it('لا ينزّل ملفاً عند الفشل ويعرض خطأً واضحاً', () => {
      // `downloadCsv` داخل `try` بعد اكتمال الجمع، والفشل يقفز إلى `catch`.
      expect(source).toContain('لم يُنزَّل شيء')
      expect(source).toContain('role="alert"')
    })

    it('لا ترتعش الأرقام العلوية عند تقليب الصفحات', () => {
      expect(source).toContain('const keptWhileLoading =')
      expect(source).toContain("earnings.status === 'loading' ? lastLoaded : null")
    })

    it('لوحة المرشد تقرأ monthAmount ولا تعتمد على rows', () => {
      expect(source).toContain('earnings.data.monthAmount')
    })
  })

  it('wires review, profile save, and CSV exports', () => {
    expect(source).toContain(
      'backendPatch(`/assignments/submissions/${selected.id}/review`',
    )
    expect(source).toContain("backendPatch<MentorProfileData>('/users/me'")
    expect(source).toContain('downloadCsv(')
  })
})
