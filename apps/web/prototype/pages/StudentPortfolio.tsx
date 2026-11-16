import { useEffect, useState } from 'react'
import { Award, ClipboardCheck, Printer } from 'lucide-react'
import {
  API_URL,
  backendGet,
  firstName,
  useBackendUser,
} from '../lib/backendClient'
import type { ResourceState } from '../lib/backendResource'
import { formatArNumber } from '../lib/formatAr'
import {
  buildPortfolioEntries,
  certificationProgress,
  type PortfolioSubmission,
} from '../lib/studentPortfolio'
import { useBackendResource } from '../lib/useBackendResource'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import './student-dashboard.css'
import './student-portfolio.css'

type Enrollment = {
  courseId: string
  progressPercent?: number | null
  course: { title: string; deliveryMode?: string | null }
}

type Certificate = {
  id: string
  certificateNumber: string
  verificationCode: string
  status: string
  issuedAt?: string | null
  course?: { title?: string | null } | null
}

type CourseAssignment = {
  id: string
  courseId: string
  title: string
  kind?: string | null
}

const EMPTY_SUBMISSIONS: PortfolioSubmission[] = []
const EMPTY_ENROLLMENTS: Enrollment[] = []
const EMPTY_CERTIFICATES: Certificate[] = []

function allowEmpty<T>(state: ResourceState<T>): ResourceState<T> {
  return state.status === 'empty'
    ? { status: 'success', data: state.data, error: null, errorStatus: null }
    : state
}

function formatDate(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return null
  return new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(
    new Date(value),
  )
}

export function StudentPortfolio() {
  const user = useBackendUser()
  const submissions = useBackendResource({
    path: '/assignments/mine',
    initial: EMPTY_SUBMISSIONS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل تسليماتك المُقيَّمة.',
  })
  const enrollments = useBackendResource({
    path: '/enrollments/my-courses',
    initial: EMPTY_ENROLLMENTS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل تقدّمك التعليمي.',
  })
  const certificates = useBackendResource({
    path: '/certificates/mine',
    initial: EMPTY_CERTIFICATES,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل شهاداتك.',
  })
  const [catalogPartial, setCatalogPartial] = useState(false)
  const [catalogRetry, setCatalogRetry] = useState(0)
  const [assignmentCatalog, setAssignmentCatalog] = useState<
    ResourceState<CourseAssignment[]>
  >({ status: 'loading', data: [], error: null, errorStatus: null })

  useEffect(() => {
    if (enrollments.status === 'loading') return
    if (enrollments.status === 'error') {
      setAssignmentCatalog({
        status: 'error',
        data: [],
        error: 'تعذّر تحديد مشاريع معسكراتك.',
        errorStatus: enrollments.errorStatus,
      })
      return
    }
    let active = true
    setAssignmentCatalog({
      status: 'loading',
      data: [],
      error: null,
      errorStatus: null,
    })
    setCatalogPartial(false)
    void Promise.allSettled(
      enrollments.data.map((row) =>
        backendGet<CourseAssignment[]>(`/assignments?courseId=${row.courseId}`),
      ),
    )
      .then((rows) => {
        if (!active) return
        setCatalogPartial(rows.some((row) => row.status === 'rejected'))
        setAssignmentCatalog({
          status: 'success',
          data: rows.flatMap((row) => row.status === 'fulfilled' ? row.value : []),
          error: null,
          errorStatus: null,
        })
      })
      .catch(() => {
        if (!active) return
        setAssignmentCatalog({
          status: 'error',
          data: [],
          error: 'تعذّر تحميل قائمة المشاريع. حاول مجدداً.',
          errorStatus: null,
        })
      })
    return () => {
      active = false
    }
  }, [catalogRetry, enrollments.data, enrollments.errorStatus, enrollments.status])

  const entries = buildPortfolioEntries(
    submissions.data,
    assignmentCatalog.data,
  )
  const issuedCertificates = certificates.data.filter(
    (certificate) => certificate.status === 'ISSUED',
  )
  const progress = certificationProgress(
    enrollments.data.map((row) => ({
      courseId: row.courseId,
      progressPercent: row.progressPercent,
      deliveryMode: row.course.deliveryMode,
    })),
    issuedCertificates.map((row) => ({
      courseTitle: row.course?.title ?? row.certificateNumber,
    })),
  )

  return (
    <section className="student-page student-portfolio">
      <header className="student-page__header student-portfolio__header">
        <div>
          <p className="student-page__eyebrow">ملف خاص داخل حسابك</p>
          <h1>ملف الإنجاز</h1>
          <p className="student-portfolio__intro">
            ملخّص قابل للطباعة لما أُنجز وتقيَّم فعلياً في حسابك. لا يُنشر هذا
            الملف تلقائياً؛ اطبعه أو احفظه PDF عندما تريد مشاركته.
          </p>
        </div>
        <Button variant="secondary" to="/student/alumni-projects">مشاريعي في المعرض</Button>
        <Button
          variant="primary"
          disabled={
            !['success', 'empty'].includes(submissions.status) ||
            !['success', 'empty'].includes(enrollments.status) ||
            !['success', 'empty'].includes(certificates.status) ||
            assignmentCatalog.status !== 'success' || catalogPartial
          }
          onClick={() => window.print()}
        >
          <Printer size={17} aria-hidden /> طباعة أو حفظ PDF
        </Button>
      </header>

      <DashboardResourceState
        state={allowEmpty(enrollments)}
        emptyTitle="لا توجد بيانات تعلّم بعد"
        onRetry={enrollments.retry}
      >
        {() => (
          <DashboardResourceState
            state={allowEmpty(submissions)}
            emptyTitle="لا توجد تسليمات بعد"
            onRetry={submissions.retry}
          >
            {() => (
              <DashboardResourceState
                state={allowEmpty(certificates)}
                emptyTitle="لا توجد شهادات بعد"
                onRetry={certificates.retry}
              >
                {() => (
                  <DashboardResourceState
                    state={assignmentCatalog}
                    emptyTitle="لا توجد مشاريع في معسكراتك"
                    onRetry={() => setCatalogRetry((value) => value + 1)}
                  >
                    {() => (
                    <>
                    {catalogPartial && <p role="status">تعذّر تحميل مشاريع بعض المعسكرات. المعروض ملخص جزئي. <button type="button" onClick={() => setCatalogRetry((value) => value + 1)}>إعادة المحاولة</button></p>}
                    <article className="student-panel student-portfolio__identity">
                      <div>
                        <p>ملف إنجاز المتعلم</p>
                        <h2>{user?.fullName ?? 'متعلم إترا'}</h2>
                        
                      </div>
                      <Badge tone="brand">ملف خاص بصاحب الحساب</Badge>
                    </article>

                    <div className="student-portfolio__summary">
                      <article className="student-panel">
                        <ClipboardCheck aria-hidden />
                        <strong>{formatArNumber(entries.length)}</strong>
                        <span>مشاريع مُقيَّمة</span>
                      </article>
                      <article className="student-panel">
                        <Award aria-hidden />
                        <strong>{formatArNumber(progress.issued)}</strong>
                        <span>شهادات صادرة</span>
                      </article>
                      <article className="student-panel">
                        <Award aria-hidden />
                        <strong>{formatArNumber(progress.inProgress)}</strong>
                        <span>معسكرات مسجّلة قيد التقدّم</span>
                      </article>
                    </div>

                    <section
                      className="student-portfolio__section"
                      aria-labelledby="portfolio-work"
                    >
                      <div className="student-portfolio__section-head">
                        <div>
                          <p>دليل العمل</p>
                          <h2 id="portfolio-work">المشاريع المُقيَّمة</h2>
                        </div>
                        <span>
                          تظهر الدرجة كما سجلها المرشد، من دون تحويلها إلى نسبة.
                        </span>
                      </div>
                      {entries.length ? (
                        <div className="student-portfolio__work-grid">
                          {entries.map((entry) => (
                            <article
                              className="student-panel student-portfolio__work"
                              key={entry.id}
                            >
                              <Badge tone="success">تم التقييم</Badge>
                              <h3>{entry.title}</h3>
                              <dl>
                                <div>
                                  <dt>الدرجة المسجّلة</dt>
                                  <dd>
                                    {entry.score == null
                                      ? 'لم تُسجّل درجة'
                                      : formatArNumber(entry.score)}
                                  </dd>
                                </div>
                                {formatDate(entry.submittedAt) ? (
                                  <div>
                                    <dt>تاريخ التسليم</dt>
                                    <dd>{formatDate(entry.submittedAt)}</dd>
                                  </div>
                                ) : null}
                              </dl>
                              {entry.feedback ? (
                                <blockquote>
                                  <strong>ملاحظات المرشد</strong>
                                  <p>{entry.feedback}</p>
                                </blockquote>
                              ) : (
                                <p className="student-empty-line">
                                  لا توجد ملاحظات مكتوبة على هذا التقييم.
                                </p>
                              )}
                            </article>
                          ))}
                        </div>
                      ) : (
                        <article className="student-panel student-portfolio__empty">
                          <ClipboardCheck aria-hidden />
                          <h3>لا توجد مشاريع مُقيَّمة بعد</h3>
                          <p>
                            ستظهر هنا المشاريع بعد أن يمنحها المرشد تقييماً
                            نهائياً.
                          </p>
                        </article>
                      )}
                    </section>

                    <section
                      className="student-portfolio__section"
                      aria-labelledby="portfolio-certificates"
                    >
                      <div className="student-portfolio__section-head">
                        <div>
                          <p>اعتمادات صادرة</p>
                          <h2 id="portfolio-certificates">الشهادات</h2>
                        </div>
                      </div>
                      {issuedCertificates.length ? (
                        <div className="student-portfolio__certificates">
                          {issuedCertificates.map((certificate) => (
                            <article
                              className="student-panel"
                              key={certificate.id}
                            >
                              <Award aria-hidden />
                              <div>
                                <h3>
                                  {certificate.course?.title ?? 'شهادة إترا'}
                                </h3>
                                <p>{certificate.certificateNumber}</p>
                                {formatDate(certificate.issuedAt) ? (
                                  <small>
                                    صدرت في {formatDate(certificate.issuedAt)}
                                  </small>
                                ) : null}
                              </div>
                              <a
                                className="etra-btn etra-btn--secondary etra-btn--sm"
                                href={`${API_URL}/certificates/document/${certificate.verificationCode}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                عرض الشهادة
                              </a>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <article className="student-panel student-portfolio__empty">
                          <Award aria-hidden />
                          <h3>لا توجد شهادات صادرة بعد</h3>
                          <p>تظهر الشهادات هنا بعد استيفاء متطلبات إصدارها.</p>
                        </article>
                      )}
                    </section>

                    <footer className="student-portfolio__footer">
                      أُنشئ هذا الملخص من حساب {firstName(user?.fullName)} في
                      إترا. روابط الشهادات فقط قابلة للتحقق العام؛ تفاصيل
                      التسليمات تبقى خاصة حتى يطبعها صاحب الحساب أو يحفظها.
                    </footer>
                  </>
                    )}
                  </DashboardResourceState>
                )}
              </DashboardResourceState>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </section>
  )
}
