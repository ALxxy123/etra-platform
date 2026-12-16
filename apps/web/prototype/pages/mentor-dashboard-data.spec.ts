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
  describe('طابور المراجعة في لوحة المرشد', () => {
    it('يطلب صفحة محدّدة بحجم مضبوط لا القائمة كلها', () => {
      expect(source).toContain(
        '`/assignments/submissions/pending?page=${submissionsPage}&pageSize=${SUBMISSIONS_PAGE_SIZE}`',
      )
      expect(source).toContain('select: (raw) => pageOf<MentorSubmission>(')
    })

    /* الانهيار الذي وُجدت `pageOf` لأجله: `.map` على كائن الصفحة. */
    it('لا يعامل كائن الصفحة معاملة المصفوفة', () => {
      expect(source).toContain('submissionData.items.map(submissionRow)')
      expect(source).not.toContain('submissionData.map(')
    })

    it('لوحة المرشد وشاشة الطلاب تقرآن الصفحة الأولى بلا إدارة صفحات', () => {
      expect(source).toContain('function useMentorData(submissionsPage = 1)')
      expect(source).toContain(
        'const { user, dashboard, submissions, sessions, earnings } = useMentorData()',
      )
      expect(source).toContain('const { students } = useMentorData()')
    })
  })

  /*
   * شاشة «الواجبات والمشاريع» صارت مركز التسليمات (1.105.0): كل تسليمات
   * النطاق بتبويبات وعدّادات وبحث وتصفية وترقيم **من الخادم**. المنطق النقيّ
   * في `lib/submissionReview.spec.ts`؛ هنا وصلات الشاشة على المصدر.
   */
  describe('مركز التسليمات والتقييمات', () => {
    const center = readFileSync(new URL('./mentorSubmissionsCenter.tsx', import.meta.url), 'utf8')

    it('يحلّ محلّ طابور SUBMITTED وحده في شاشة الواجبات', () => {
      expect(source).toContain('<MentorSubmissionsCenter />')
      expect(source).not.toContain('تسليمات بانتظار المراجعة')
    })

    it('يجلب صفحةً مصفّاة من الخادم لا القائمة كلها', () => {
      expect(center).toContain('`/assignments/submissions/review?${query}`')
      expect(center).toContain('buildReviewQuery(filters)')
      expect(center).not.toContain('collectAllPages')
      expect(center).toContain('data.totalPages')
    })

    it('يعرض التبويبات بعدّادات الخادم ويتراجع عن صفحة أُفرغت', () => {
      expect(center).toContain('role="tablist"')
      expect(center).toContain('counts[tab.key]')
      expect(center).toContain('filters.page > data.totalPages')
    })

    it('يرسل نسخة الصفّ مع كل كتابة، ويمرّ التعديل وإعادة الفتح بالتأكيد', () => {
      expect(center).toContain('expectedVersion: detail.version')
      expect(center).toContain('/assignments/submissions/${detail.id}/impact')
      expect(center).toContain('/assignments/submissions/${detail.id}/review')
      expect(center).toContain('/assignments/submissions/${detail.id}/reopen')
      expect(center).toContain('else void toConfirm(action)')
    })

    it('يمنع النقر المتكرر أثناء التنفيذ', () => {
      expect(center).toContain('if (!detail || busy) return')
      expect(center).toContain('disabled={!canConfirm}')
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

  it('wires profile save and CSV exports', () => {
    expect(source).toContain("backendPatch<MentorProfileData>('/users/me'")
    expect(source).toContain('downloadCsv(')
  })
})
