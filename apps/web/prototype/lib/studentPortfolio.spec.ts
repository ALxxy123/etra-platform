import { describe, expect, it } from 'vitest'
import {
  buildPortfolioEntries,
  certificationProgress,
  selectDashboardAction,
} from './studentPortfolio'

describe('student achievement portfolio', () => {
  it('includes only evaluated submissions and never exposes private submission files or content', () => {
    const entries = buildPortfolioEntries(
      [
        {
        id: 'graded',
        assignmentId: 'project-1',
        status: 'GRADED',
        score: 87,
        feedback: 'حل واضح',
        content: 'private answer',
        fileUrl: 'https://private.example/file.pdf',
        submittedAt: '2026-09-01T08:00:00.000Z',
        assignment: { title: 'تحليل البيانات', courseId: 'course-1' },
        },
        {
        id: 'pending',
        assignmentId: 'project-2',
        status: 'SUBMITTED',
        score: null,
        assignment: { title: 'قيد المراجعة', courseId: 'course-1' },
        },
      ],
      [
        { id: 'project-1', title: 'تحليل البيانات', courseId: 'course-1', kind: 'PROJECT' },
        { id: 'project-2', title: 'قيد المراجعة', courseId: 'course-1', kind: 'PROJECT' },
        { id: 'homework-1', title: 'واجب', courseId: 'course-1', kind: 'HOMEWORK' },
      ],
    )

    expect(entries).toEqual([
      {
        id: 'graded',
        assignmentId: 'project-1',
        title: 'تحليل البيانات',
        courseId: 'course-1',
        score: 87,
        feedback: 'حل واضح',
        submittedAt: '2026-09-01T08:00:00.000Z',
      },
    ])
    expect(JSON.stringify(entries)).not.toContain('private')
  })

  it('reports certificate progress from recorded enrollment progress and issued certificates only', () => {
    expect(
      certificationProgress(
        [
          { courseId: 'one', progressPercent: 65, deliveryMode: 'RECORDED' },
          { courseId: 'live', progressPercent: 0, deliveryMode: 'LIVE' },
        ],
        [{ courseTitle: 'المعسكر المكتمل' }],
      ),
    ).toEqual({ issued: 1, inProgress: 1 })
  })

  it('prioritizes returned mentor feedback ahead of the current learning programme', () => {
    expect(
      selectDashboardAction(
        [
          {
            id: 'returned',
            status: 'RETURNED',
            feedback: 'عدّل الاستعلام',
            assignment: { title: 'تطبيق SQL', courseId: 'course-2' },
          },
        ],
        { courseId: 'course-1', title: 'تحليل البيانات', recorded: true },
      ),
    ).toEqual({
      kind: 'feedback',
      title: 'راجع ملاحظات المرشد على «تطبيق SQL»',
      detail: 'عدّل الاستعلام',
      href: '/student/assignments/returned',
      action: 'اقرأ الملاحظات',
    })
  })

  it('links directly to returned work even when the current bootcamp is live', () => {
    expect(
      selectDashboardAction(
        [{ id: 'returned', status: 'RETURNED', assignment: { title: 'مشروع' } }],
        { courseId: 'live', title: 'المعسكر المباشر', recorded: false },
      ),
    ).toMatchObject({ kind: 'feedback', href: '/student/assignments/returned' })
  })

  it('does not claim the account is clear when assignments are unavailable', () => {
    expect(selectDashboardAction([], null, false)).toEqual({
      kind: 'assignments',
      title: 'تعذّر تحديد خطوتك التالية',
      detail: 'لم نتمكن من تحميل حالة تسليماتك الآن.',
      href: '/student/assignments',
      action: 'حاول من صفحة الواجبات',
    })
  })
})
