import { useState } from "react"
import { Badge } from "../Badge/Badge"
import { Button } from "../Button/Button"
import { Modal } from "../Modal/Modal"
import { SaudiRiyalAmount } from "../SaudiRiyalAmount/SaudiRiyalAmount"
import { DashboardResourceState } from "../ResourceState/ResourceState"
import { copyText } from "../../lib/clipboard"
import { formatBootcampDateTime } from "../../lib/bootcamps"
import { formatArNumber } from "../../lib/formatAr"
import { useBackendResource } from "../../lib/useBackendResource"
import {
  CHECK_ICONS,
  OWNER_LABELS,
  SCOPE_NOTES,
  SESSION_STATE_LABELS,
  STATUS_LABELS,
  WORK_STATE_LABELS,
  sessionTone,
  statusTone,
  studentMessage,
  type StudentReadinessReport,
} from "../../lib/studentReadiness"
import "./StudentReadiness.css"

const PAYMENT_LABELS: Record<string, string> = {
  PAID: "مدفوعة",
  PENDING: "معلّقة",
  FAILED: "فاشلة",
  REFUNDED: "مستردّة",
}

const LESSON_DONE = "COMPLETED"

/**
 * كل ما يخصّ طالباً في معسكره، في نافذة واحدة: حكم الشهادة وعلى من الخطوة،
 * ثم كل مهمة ومشروع بحالته، والحضور جلسةً جلسة، والاختبارات والدروس والدفع.
 *
 * وُلدت من حالة حقيقية: الطالبة تقول «خلّصت كل شيء» والزرّ يقول «أكمل تسليم
 * جميع الواجبات» بلا اسم مهمة — فلا يعرف الأدمن من المخطئ.
 */
export function StudentReadinessModal({
  enrollmentId,
  error,
  busy,
  onClose,
  onIssue,
}: {
  enrollmentId: string | null
  /** رسالة فشل الإصدار التي فتحت النافذة، إن وُجدت. */
  error?: string | null
  busy: boolean
  onClose: () => void
  onIssue: (enrollmentId: string) => void
}) {
  const report = useBackendResource<StudentReadinessReport | null>({
    path: enrollmentId ? `/certificates/admin/enrollments/${enrollmentId}/readiness` : null,
    initial: null,
    isEmpty: (data) => data === null,
    errorMessage: "تعذّر تحميل تقرير الطالب.",
  })
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null)
  const data = report.data

  async function copyMessage() {
    if (!data) return
    setCopied((await copyText(studentMessage(data))) ? "ok" : "fail")
  }

  return (
    <Modal
      open={enrollmentId !== null}
      size="lg"
      title={data?.student?.fullName ? `ملف ${data.student.fullName}` : "ملف الطالب"}
      onClose={() => {
        setCopied(null)
        onClose()
      }}
      footer={
        data ? (
          <>
            {data.readiness.manualIssuable ? (
              <Button variant="primary" disabled={busy} onClick={() => onIssue(data.enrollmentId)}>
                تسليم شهادة
              </Button>
            ) : null}
            <Button variant="secondary" onClick={copyMessage}>
              نسخ رسالة للطالب
            </Button>
            <Button variant="ghost" onClick={report.retry}>
              تحديث
            </Button>
            {copied ? (
              <span className="readiness__copied" role="status">
                {copied === "ok" ? "نُسخت — الصقها في واتساب" : "تعذّر النسخ"}
              </span>
            ) : null}
          </>
        ) : null
      }
    >
      {error ? (
        <p className="admin-notice admin-notice--error" role="alert">
          رفض الإصدار: {error}. السبب بالتفصيل أدناه.
        </p>
      ) : null}
      <DashboardResourceState
        state={report}
        onRetry={report.retry}
        emptyTitle="لا تقرير"
        emptyDescription="تعذّر العثور على هذا التسجيل."
      >
        {(value) => (value ? <ReportBody data={value} /> : null)}
      </DashboardResourceState>
    </Modal>
  )
}

function ReportBody({ data }: { data: StudentReadinessReport }) {
  const { readiness } = data
  const lessonsDone = data.lessons.filter((l) => l.status === LESSON_DONE).length
  const lessonsLeft = data.lessons.filter((l) => l.status !== LESSON_DONE)
  const ownCertificate = data.certificate

  return (
    <div className="readiness">
      <section className={`readiness__verdict readiness__verdict--${statusTone(readiness.status)}`}>
        <div className="readiness__verdict-head">
          <Badge tone={statusTone(readiness.status)}>{STATUS_LABELS[readiness.status]}</Badge>
          {readiness.waitingOn.length ? (
            <span className="readiness__waiting">
              الخطوة على:{" "}
              {readiness.waitingOn.map((owner) => (
                <strong key={owner} className={`readiness__owner readiness__owner--${owner.toLowerCase()}`}>
                  {OWNER_LABELS[owner]}
                </strong>
              ))}
            </span>
          ) : null}
        </div>
        <p className="readiness__headline">{readiness.headline}</p>
        {ownCertificate ? (
          <p className="readiness__muted">
            رقم الشهادة <span dir="ltr">{ownCertificate.certificateNumber}</span> — صدرت{" "}
            {formatBootcampDateTime(ownCertificate.issuedAt)}
          </p>
        ) : null}
      </section>

      {!data.official.consistent ? (
        <p className="admin-notice admin-notice--error" role="alert">
          تنبيه: الفحص الرسمي للشهادة يقول «{data.official.manual ?? "يمكن الإصدار"}» ويخالف هذا
          التفصيل. اعتمد الفحص الرسمي وأبلغ الفريق التقني.
        </p>
      ) : null}

      {readiness.nextSteps.length ? (
        <section>
          <h3 className="readiness__title">ما المطلوب ومن عليه</h3>
          <ol className="readiness__steps">
            {readiness.nextSteps.map((step, index) => (
              <li key={index}>
                <span className={`readiness__owner readiness__owner--${step.owner.toLowerCase()}`}>
                  {OWNER_LABELS[step.owner]}
                </span>
                <span>{step.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section>
        <h3 className="readiness__title">شروط الشهادة</h3>
        <ul className="readiness__checks">
          {readiness.checks.map((check) => (
            <li key={check.key} className={`readiness__check readiness__check--${check.state.toLowerCase()}`}>
              <span className="readiness__check-icon" aria-hidden="true">
                {CHECK_ICONS[check.state]}
              </span>
              <div>
                <strong>{check.label}</strong>
                {SCOPE_NOTES[check.scope] ? (
                  <small className="readiness__scope">{SCOPE_NOTES[check.scope]}</small>
                ) : null}
                <p>{check.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="readiness__title">
          المهام والمشاريع{" "}
          <small>
            المطلوب {formatArNumber(readiness.counts.requiredDone)} من{" "}
            {formatArNumber(readiness.counts.requiredTotal)} · المشاريع المعتمدة{" "}
            {formatArNumber(readiness.counts.projectsPassed)} من {formatArNumber(readiness.counts.projectsTotal)}
          </small>
        </h3>
        {readiness.work.length === 0 ? (
          <p className="readiness__muted">لا مهام في هذا المعسكر.</p>
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table readiness__table">
              <thead>
                <tr>
                  <th scope="col">المهمة</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">الدرجة</th>
                  <th scope="col">أُرسل / قُيّم</th>
                  <th scope="col">ملاحظة</th>
                </tr>
              </thead>
              <tbody>
                {readiness.work.map((item) => (
                  <tr key={item.id} className={item.blocking ? "readiness__row--blocking" : undefined}>
                    <th scope="row">
                      {item.title}
                      <small className="admin-table__sub">
                        {item.kind === "PROJECT" ? "مشروع" : "واجب"} ·{" "}
                        {item.countsForCertificate ? "يدخل في الشهادة" : "اختياري"}
                      </small>
                    </th>
                    <td>
                      <Badge tone={item.blocking ? "error" : item.state === "GRADED" ? "success" : "gray"}>
                        {WORK_STATE_LABELS[item.state]}
                      </Badge>
                      {item.submission?.certificatePassed === true ? (
                        <small className="admin-table__sub">اجتاز</small>
                      ) : null}
                    </td>
                    <td>
                      {item.submission?.score != null
                        ? `${formatArNumber(item.submission.score)} / ${formatArNumber(item.maxScore)}`
                        : "—"}
                    </td>
                    <td>
                      {item.submission?.submittedAt ? formatBootcampDateTime(item.submission.submittedAt) : "—"}
                      <small className="admin-table__sub">
                        {item.submission?.reviewedAt ? formatBootcampDateTime(item.submission.reviewedAt) : "لم يُقيَّم"}
                      </small>
                    </td>
                    <td className="readiness__note">
                      {item.blocking && item.owner ? (
                        <span className={`readiness__owner readiness__owner--${item.owner.toLowerCase()}`}>
                          {OWNER_LABELS[item.owner]}
                        </span>
                      ) : null}{" "}
                      {item.note}
                      {!item.blocking && item.submission?.feedback ? (
                        <small className="admin-table__sub">ملاحظة المرشد: {item.submission.feedback}</small>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h3 className="readiness__title">
          الحضور{" "}
          <small>
            حضر {formatArNumber(readiness.counts.sessionsAttended)} من{" "}
            {formatArNumber(readiness.counts.sessionsElapsed)} جلسة منقضية
          </small>
        </h3>
        {readiness.sessions.length === 0 ? (
          <p className="readiness__muted">لا جلسات.</p>
        ) : (
          <ul className="readiness__sessions">
            {readiness.sessions.map((session) => (
              <li key={session.id}>
                <Badge tone={sessionTone(session.state)}>{SESSION_STATE_LABELS[session.state]}</Badge>
                <span>{session.title}</span>
                <small>{formatBootcampDateTime(session.startAt)}</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.quizzes.length ? (
        <section>
          <h3 className="readiness__title">
            الاختبارات <small>للاطّلاع — لا تدخل في قرار الشهادة</small>
          </h3>
          <ul className="readiness__sessions">
            {data.quizzes.map((quiz) => (
              <li key={quiz.id}>
                <Badge tone={quiz.passed ? "success" : quiz.attempts ? "error" : "gray"}>
                  {quiz.passed ? "اجتاز" : quiz.attempts ? "لم يجتز" : "لم يحاول"}
                </Badge>
                <span>{quiz.title}</span>
                <small>
                  {quiz.bestScore != null ? `أعلى درجة ${formatArNumber(quiz.bestScore)}٪ · ` : ""}
                  {formatArNumber(quiz.attempts)} محاولة · النجاح {formatArNumber(quiz.passingScore)}٪
                </small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3 className="readiness__title">
          الدروس{" "}
          <small>
            أتمّ {formatArNumber(lessonsDone)} من {formatArNumber(data.lessons.length)}
          </small>
        </h3>
        {lessonsLeft.length ? (
          <details className="readiness__details">
            <summary>الدروس غير المكتملة ({formatArNumber(lessonsLeft.length)})</summary>
            <ul>
              {lessonsLeft.map((lesson) => (
                <li key={lesson.id}>
                  {lesson.moduleTitle} — {lesson.title}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="readiness__muted">{data.lessons.length ? "أتمّ كل الدروس." : "لا دروس."}</p>
        )}
      </section>

      <section>
        <h3 className="readiness__title">الطالب والتسجيل</h3>
        <dl className="readiness__facts">
          <div>
            <dt>البريد</dt>
            <dd dir="ltr">{data.student?.email ?? "—"}</dd>
          </div>
          <div>
            <dt>الجوال</dt>
            <dd dir="ltr">{data.student?.phone ?? "—"}</dd>
          </div>
          <div>
            <dt>آخر دخول</dt>
            <dd>{data.student?.lastLoginAt ? formatBootcampDateTime(data.student.lastLoginAt) : "—"}</dd>
          </div>
          <div>
            <dt>سجّل في</dt>
            <dd>{formatBootcampDateTime(data.enrollment.enrolledAt)}</dd>
          </div>
          <div>
            <dt>الوصول</dt>
            <dd>{data.enrollment.hasAccess ? "فعّال" : "مسحوب أو منتهٍ"}</dd>
          </div>
          <div>
            <dt>الاسم المطبوع</dt>
            <dd>{data.enrollment.confirmedName ?? "لم يؤكّده"}</dd>
          </div>
          <div>
            <dt>استبيان الختام</dt>
            <dd>
              {data.enrollment.feedbackAt ? formatBootcampDateTime(data.enrollment.feedbackAt) : "لم يرسله"}
            </dd>
          </div>
        </dl>
        {data.payments.length ? (
          <ul className="readiness__sessions">
            {data.payments.map((payment) => (
              <li key={payment.id}>
                <Badge tone={payment.status === "PAID" ? "success" : payment.status === "REFUNDED" ? "warning" : "gray"}>
                  {PAYMENT_LABELS[payment.status] ?? payment.status}
                </Badge>
                <SaudiRiyalAmount amount={payment.amount} />
                <small>{formatBootcampDateTime(payment.paidAt ?? payment.createdAt)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="readiness__muted">لا دفعات باسمه على هذا المعسكر.</p>
        )}
      </section>
    </div>
  )
}
