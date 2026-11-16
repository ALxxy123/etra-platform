import { useEffect, useRef, useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { SelectField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { RATING_LABELS, SKILLS_OPTIONS } from "../components/BootcampFeedbackForm/BootcampFeedbackForm";
import { backendErrorMessage, backendPatch } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";
import "./admin-bootcamp-feedback.css";

/**
 * آراء ختام المعسكرات — ما يكتبه الطالب قبل استلام شهادته.
 *
 * الملخّص يحسبه الخادم على كل ردود النطاق، والقائمة أحدث ٢٠٠ رد؛ فلا يتغيّر
 * المتوسط بتغيّر ما يتّسع له الجدول.
 *
 * ومنها يُعتمد «رأي النشر»: النص الذي كتبه الطالب ليظهر في صفحة المعسكر
 * العامة. لا يُحرَّر هنا — يُعتمد كما هو أو يُرفض — وبقية الإجابات لا تُنشر.
 */

type SkillsImpact = "FULLY" | "PARTIALLY" | "NOT_REALLY";
type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED";

const REVIEW_STATUS: Record<ReviewStatus, { label: string; pill: string }> = {
  PENDING: { label: "بانتظار الاعتماد", pill: "admin-pill--pending" },
  APPROVED: { label: "منشور", pill: "admin-pill--ok" },
  REJECTED: { label: "مرفوض", pill: "admin-pill--muted" },
};

export type FeedbackResponse = {
  id: string;
  overallRating: number;
  hadIssues: boolean;
  issuesDetails: string | null;
  improvementSuggestions: string | null;
  skillsImpact: SkillsImpact;
  etraSuggestions: string | null;
  createdAt: string;
  /** رأي كتبه الطالب للنشر؛ `null` = لم يكتب. استجابة أقدم من الحقل لا تحمله. */
  publicReview?: string | null;
  publicReviewStatus?: ReviewStatus | null;
  course: { id: string; title: string } | null;
  student: { fullName: string | null; email: string | null } | null;
};

type FeedbackReport = {
  summary: {
    count: number;
    averageRating: number | null;
    ratingDistribution: [number, number, number, number, number];
    issuesCount: number;
    skillsImpact: Record<SkillsImpact, number>;
  };
  /** عدد آراء النشر المنتظرة في النطاق كله، لا في الصفحة المعروضة. */
  pendingReviews?: number;
  responses: FeedbackResponse[];
};

const EMPTY: FeedbackReport = {
  summary: { count: 0, averageRating: null, ratingDistribution: [0, 0, 0, 0, 0], issuesCount: 0, skillsImpact: { FULLY: 0, PARTIALLY: 0, NOT_REALLY: 0 } },
  responses: [],
};

const SKILL_LABEL = Object.fromEntries(SKILLS_OPTIONS.map((option) => [option.value, option.label])) as Record<SkillsImpact, string>;

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

function submittedOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Riyadh", calendar: "gregory", numberingSystem: "arab" }).format(date);
}

function Stars({ value }: { value: number }) {
  return (
    <span className="feedback-admin__stars" aria-label={`${formatArNumber(value)} من ٥`}>
      <span aria-hidden="true">{"★".repeat(value)}<span className="feedback-admin__stars-off">{"★".repeat(5 - value)}</span></span>
    </span>
  );
}

function feedbackQuery(courseId: string, review: string): string {
  const query = new URLSearchParams();
  if (courseId) query.set("courseId", courseId);
  if (review) query.set("review", review);
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** رأي النشر داخل بطاقة الرد: النص كما سيظهر للعموم، وحالته، وقرار الأدمن. */
function ReviewDecision({ row, status, busy, error, onDecide }: {
  row: FeedbackResponse;
  status: ReviewStatus | null;
  busy: boolean;
  error: string | null;
  onDecide: (decision: "APPROVED" | "REJECTED") => void;
}) {
  const current = status ?? "PENDING";
  return (
    <section className="feedback-admin__review" aria-label={`رأي النشر من ${row.student?.fullName ?? "طالب"}`}>
      <header>
        <strong>رأي معدّ للنشر</strong>
        <span className={`admin-pill ${REVIEW_STATUS[current].pill}`}>{REVIEW_STATUS[current].label}</span>
      </header>
      <blockquote>{row.publicReview}</blockquote>
      <p className="etra-caption">يُنشر في صفحة المعسكر كما هو، بالاسم الأول والنجوم فقط. بقية إجابات الاستبيان لا تُنشر.</p>
      <div className="feedback-admin__review-actions">
        {current !== "APPROVED" ? <Button variant="primary" size="sm" disabled={busy} onClick={() => onDecide("APPROVED")}>{busy ? "جارٍ الحفظ…" : "اعتماد ونشر"}</Button> : null}
        {current !== "REJECTED" ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => onDecide("REJECTED")}>{current === "APPROVED" ? "إلغاء النشر" : "رفض"}</Button> : null}
      </div>
      {error ? <p className="feedback-admin__review-error" role="alert">{error}</p> : null}
    </section>
  );
}

export function AdminBootcampFeedback() {
  const [courseId, setCourseId] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [review, setReview] = useState<"" | ReviewStatus>("");
  // قرارات هذه الجلسة فوق ما حمّله الخادم: البطاقة تتبدّل فوراً بلا إعادة تحميل.
  const [decided, setDecided] = useState<Record<string, ReviewStatus>>({});
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<{ id: string; message: string } | null>(null);
  const lock = useRef(false);
  // قائمة المعسكرات من التحميل غير المرشّح: الترشيح يضيّق الردود لا الخيارات.
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const report = useBackendResource<FeedbackReport>({
    path: `/certificates/admin/feedback${feedbackQuery(courseId, review)}`,
    initial: EMPTY,
    isEmpty: (data) => data.summary.count === 0,
    errorMessage: "تعذّر تحميل آراء المعسكرات.",
  });

  useEffect(() => {
    if (courseId || review || report.status !== "success") return;
    const map = new Map<string, string>();
    for (const row of report.data.responses) if (row.course) map.set(row.course.id, row.course.title);
    setCourses([...map].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title, "ar")));
  }, [courseId, review, report.status, report.data.responses]);

  async function decide(row: FeedbackResponse, decision: "APPROVED" | "REJECTED") {
    if (lock.current || !row.publicReview) return;
    lock.current = true;
    setDeciding(row.id);
    setDecisionError(null);
    try {
      // النص المعروض يُرسل مع القرار: الخادم يرفض إن عدّله الطالب بعد التحميل.
      await backendPatch(`/certificates/admin/feedback/${row.id}/review`, { decision, reviewedText: row.publicReview });
      setDecided((current) => ({ ...current, [row.id]: decision }));
    } catch (error) {
      setDecisionError({ id: row.id, message: backendErrorMessage(error, "تعذّر حفظ القرار. حاول مرة أخرى.") });
    } finally {
      lock.current = false;
      setDeciding(null);
    }
  }

  const statusOf = (row: FeedbackResponse): ReviewStatus | null => (row.publicReview ? decided[row.id] ?? row.publicReviewStatus ?? null : null);
  // العدّاد من الخادم، ناقصاً ما حُسم في هذه الجلسة من المنتظر.
  const settledHere = report.data.responses.filter((row) => row.publicReviewStatus === "PENDING" && decided[row.id]).length;
  const pendingReviews = Math.max(0, (report.data.pendingReviews ?? 0) - settledHere);

  const { summary } = report.data;
  const rows = onlyIssues ? report.data.responses.filter((row) => row.hadIssues) : report.data.responses;

  return (
    <Container>
      <PageHeader title="آراء المعسكرات" meta="استبيان ختام المعسكر الذي يعبّئه الطالب قبل استلام شهادته." />

      <Card className="admin-card">
        <div className="admin-toolbar feedback-admin__filters">
          <SelectField label="المعسكر" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            <option value="">كل المعسكرات</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </SelectField>
          <SelectField label="رأي النشر" value={review} onChange={(event) => setReview(event.target.value as "" | ReviewStatus)}>
            <option value="">كل الردود</option>
            <option value="PENDING">بانتظار الاعتماد{pendingReviews ? ` (${formatArNumber(pendingReviews)})` : ""}</option>
            <option value="APPROVED">منشور</option>
            <option value="REJECTED">مرفوض</option>
          </SelectField>
          <label className="feedback-admin__toggle">
            <input type="checkbox" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)} />
            من أبلغوا عن صعوبات فقط
          </label>
        </div>
      </Card>

      {pendingReviews > 0 && review !== "PENDING" ? (
        <p className="feedback-admin__queue" role="status">
          <span>{formatArNumber(pendingReviews)} رأي بانتظار اعتمادك للنشر في صفحات المعسكرات.</span>
          <button type="button" onClick={() => setReview("PENDING")}>راجعها الآن</button>
        </p>
      ) : null}

      <DashboardResourceState state={report} onRetry={report.retry} emptyTitle={review ? "لا آراء بهذه الحالة" : "لا ردود بعد"} emptyDescription={review ? "غيّر ترشيح «رأي النشر» لعرض بقية الردود." : "تظهر هنا إجابات الطلاب حين يستلمون شهادات المعسكرات."}>
        {() => (
          <>
            <div className="admin-stat-grid">
              <Card>
                <p className="etra-caption">عدد الردود</p>
                <p className="etra-h3">{formatArNumber(summary.count)}</p>
              </Card>
              <Card>
                <p className="etra-caption">متوسط التقييم</p>
                <p className="etra-h3">{summary.averageRating === null ? "—" : `${formatArNumber(summary.averageRating, { maximumFractionDigits: 1 })} / ٥`}</p>
              </Card>
              <Card>
                <p className="etra-caption">أبلغوا عن صعوبات</p>
                <p className="etra-h3">{formatArNumber(percent(summary.issuesCount, summary.count))}٪</p>
                <p className="etra-caption">{formatArNumber(summary.issuesCount)} من {formatArNumber(summary.count)}</p>
              </Card>
              <Card>
                <p className="etra-caption">بنى المعسكر مهاراتهم تماماً</p>
                <p className="etra-h3">{formatArNumber(percent(summary.skillsImpact.FULLY, summary.count))}٪</p>
              </Card>
            </div>

            <div className="feedback-admin__breakdowns">
              <Card>
                <h2 className="etra-h4">توزيع التقييم</h2>
                <ul className="feedback-admin__bars">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = summary.ratingDistribution[star - 1] ?? 0;
                    return (
                      <li key={star}>
                        <span>{formatArNumber(star)} ★ <span className="etra-caption">{RATING_LABELS[star]}</span></span>
                        <span className="feedback-admin__bar" aria-hidden="true"><span style={{ inlineSize: `${percent(count, summary.count)}%` }} /></span>
                        <span>{formatArNumber(count)}</span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
              <Card>
                <h2 className="etra-h4">هل بنى المعسكر مهاراتهم؟</h2>
                <ul className="feedback-admin__bars">
                  {SKILLS_OPTIONS.map((option) => {
                    const count = summary.skillsImpact[option.value];
                    return (
                      <li key={option.value}>
                        <span>{option.label}</span>
                        <span className="feedback-admin__bar" aria-hidden="true"><span style={{ inlineSize: `${percent(count, summary.count)}%` }} /></span>
                        <span>{formatArNumber(count)}</span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </div>

            <h2 className="etra-h4 feedback-admin__heading">الردود {summary.count > report.data.responses.length ? <span className="etra-caption">(أحدث {formatArNumber(report.data.responses.length)})</span> : null}</h2>
            {rows.length === 0 ? <p className="admin-empty-line">لا ردود تطابق الترشيح.</p> : null}
            <div className="feedback-admin__list">
              {rows.map((row) => (
                <Card key={row.id} className="feedback-admin__response">
                  <header>
                    <div>
                      <strong>{row.student?.fullName ?? "—"}</strong>
                      <span className="etra-caption"> · {row.course?.title ?? "—"} · {submittedOn(row.createdAt)}</span>
                    </div>
                    <Stars value={row.overallRating} />
                  </header>
                  <dl>
                    <div><dt>صعوبات تقنية</dt><dd>{row.hadIssues ? <span className="admin-pill admin-pill--danger">نعم</span> : <span className="admin-pill admin-pill--ok">لا</span>}{row.issuesDetails ? <p>{row.issuesDetails}</p> : null}</dd></div>
                    <div><dt>بناء المهارات</dt><dd>{SKILL_LABEL[row.skillsImpact]}</dd></div>
                    {row.improvementSuggestions ? <div><dt>اقتراحات للمعسكر</dt><dd><p>{row.improvementSuggestions}</p></dd></div> : null}
                    {row.etraSuggestions ? <div><dt>اقتراحات لإترا</dt><dd><p>{row.etraSuggestions}</p></dd></div> : null}
                  </dl>
                  {row.publicReview ? <ReviewDecision row={row} status={statusOf(row)} busy={deciding === row.id} error={decisionError?.id === row.id ? decisionError.message : null} onDecide={(decision) => void decide(row, decision)} /> : null}
                </Card>
              ))}
            </div>
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}
