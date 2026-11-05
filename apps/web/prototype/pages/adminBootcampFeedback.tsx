import { useEffect, useState } from "react";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { SelectField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { RATING_LABELS, SKILLS_OPTIONS } from "../components/BootcampFeedbackForm/BootcampFeedbackForm";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";
import "./admin-bootcamp-feedback.css";

/**
 * آراء ختام المعسكرات — ما يكتبه الطالب قبل استلام شهادته.
 *
 * الملخّص يحسبه الخادم على كل ردود النطاق، والقائمة أحدث ٢٠٠ رد؛ فلا يتغيّر
 * المتوسط بتغيّر ما يتّسع له الجدول.
 */

type SkillsImpact = "FULLY" | "PARTIALLY" | "NOT_REALLY";

export type FeedbackResponse = {
  id: string;
  overallRating: number;
  hadIssues: boolean;
  issuesDetails: string | null;
  improvementSuggestions: string | null;
  skillsImpact: SkillsImpact;
  etraSuggestions: string | null;
  createdAt: string;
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

export function AdminBootcampFeedback() {
  const [courseId, setCourseId] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  // قائمة المعسكرات من التحميل غير المرشّح: الترشيح يضيّق الردود لا الخيارات.
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const report = useBackendResource<FeedbackReport>({
    path: courseId ? `/certificates/admin/feedback?courseId=${encodeURIComponent(courseId)}` : "/certificates/admin/feedback",
    initial: EMPTY,
    isEmpty: (data) => data.summary.count === 0,
    errorMessage: "تعذّر تحميل آراء المعسكرات.",
  });

  useEffect(() => {
    if (courseId || report.status !== "success") return;
    const map = new Map<string, string>();
    for (const row of report.data.responses) if (row.course) map.set(row.course.id, row.course.title);
    setCourses([...map].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title, "ar")));
  }, [courseId, report.status, report.data.responses]);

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
          <label className="feedback-admin__toggle">
            <input type="checkbox" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)} />
            من أبلغوا عن صعوبات فقط
          </label>
        </div>
      </Card>

      <DashboardResourceState state={report} onRetry={report.retry} emptyTitle="لا ردود بعد" emptyDescription="تظهر هنا إجابات الطلاب حين يستلمون شهادات المعسكرات.">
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
                </Card>
              ))}
            </div>
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}
