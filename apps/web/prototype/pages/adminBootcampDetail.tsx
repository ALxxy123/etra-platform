import { useMemo, useState } from "react";
import { AdminClassroomSessions } from "../components/LiveClassroomEntry/LiveClassroomEntry";
import { Link, useParams } from "react-router-dom";
import {
  Award,
  BadgeCheck,
  CalendarClock,
  Clapperboard,
  Coins,
  Lock,
  LockOpen,
  Megaphone,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField, TextAreaField } from "../components/InputField/InputField";
import { Modal } from "../components/Modal/Modal";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../components/StatCard/StatCard";
import { StudentReadinessModal } from "../components/StudentReadiness/StudentReadinessModal";
import {
  backendDelete,
  backendErrorMessage,
  backendPost,
} from "../lib/backendClient";
import { formatBootcampDateTime } from "../lib/bootcamps";
import {
  PARTICIPANT_CSV_HEADERS,
  PARTICIPANT_FILTERS,
  attendanceText,
  enrollmentClosed,
  filterParticipants,
  participantCsvRows,
  rateTone,
  riskLabel,
  worstSession,
  type BootcampParticipant,
  type CurvePoint,
  type ParticipantFilter,
} from "../lib/bootcampPerformance";
import { datedFileName, downloadCsv } from "../lib/csv";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import {
  BUCKET_LABELS,
  STATUS_LABELS,
  bucketCounts,
  inBucket,
  statusTone,
  summaryLine,
  type ReadinessBucket,
  type ReadinessSummary,
} from "../lib/studentReadiness";
import "./admin-tables.css";

/**
 * تفاصيل معسكر واحد للأدمن: مَن اشتراه، وكيف يؤدّي كلٌّ منهم، ومنحنى تسرّب
 * الجلسات، وأداء المرشد — مع أزرار القفل وسحب الوصول وسجلّ ما فُعل.
 *
 * كان الأدمن ينشئ المعسكر وينشره ثم لا يرى شيئاً بعد البيع حتى موعد الشهادات؛
 * وقائمة المسجّلين الوحيدة مدفونة في صفحة قالب الشهادة بثلاثة أعمدة.
 */

type Overview = {
  course: { id: string; title: string; slug: string; status: string; seats: number | null; enrollmentClosesAt: string | null; startsAt: string | null; endsAt: string | null };
  state: string;
  enrollmentOpen: boolean;
  closedReason: string | null;
  seatsTaken: number;
  mentor: { id: string; fullName: string } | null;
  enrolled: { active: number; revoked: number; occupancyRate: number | null };
  revenue: { paid: number; refunded: number; paidCount: number; refundedCount: number };
  attendance: { average: number; elapsedSessions: number; totalSessions: number };
  certificatesIssued: number;
  mentorDiscipline: { elapsedSessions: number; closedRate: number; recordedRate: number; summarizedRate: number };
};

type AuditRow = {
  id: string;
  action: string;
  reason: string;
  createdAt: string;
  actor: { id: string; fullName: string | null } | null;
  student: { id: string; fullName: string | null } | null;
};

/** طالب أوقفه المرشد أو الأدمن من البث المباشر في جلسة أو أكثر من هذا المعسكر. */
type LiveBlock = {
  userId: string;
  fullName: string | null;
  email: string | null;
  sessions: {
    sessionId: string;
    title: string;
    startAt: string;
    roomState: string;
    blockedAt: string | null;
    blockedBy: string | null;
  }[];
};

const NO_LIVE_BLOCKS: LiveBlock[] = [];
const NO_PARTICIPANTS: BootcampParticipant[] = [];
const NO_CURVE: CurvePoint[] = [];
const NO_AUDIT: AuditRow[] = [];
const NO_READINESS: ReadinessSummary[] = [];

const ACTION_LABELS: Record<string, string> = {
  ENROLLMENT_CLOSED: "أُقفل التسجيل",
  ENROLLMENT_REOPENED: "أُعيد فتح التسجيل",
  ACCESS_REVOKED: "سُحب وصول",
  ACCESS_RESTORED: "أُعيد وصول",
  ANNOUNCEMENT_SENT: "أُرسل إعلان",
};

const STATE_LABELS: Record<string, string> = {
  UNSCHEDULED: "بلا مواعيد",
  AVAILABLE: "متاح",
  UPCOMING: "قادم",
  RUNNING: "جارٍ",
  ENDED: "منتهٍ",
};

/** ما ينتظر سبباً قبل تنفيذه. */
type PendingAction =
  | { kind: "close" }
  | { kind: "reopen" }
  | { kind: "revoke"; row: BootcampParticipant }
  | { kind: "restore"; row: BootcampParticipant };

function actionTitle(action: PendingAction): string {
  if (action.kind === "close") return "إقفال التسجيل";
  if (action.kind === "reopen") return "إعادة فتح التسجيل";
  const name = action.row.student.fullName ?? "الطالب";
  return action.kind === "revoke" ? `سحب وصول ${name}` : `إعادة وصول ${name}`;
}

export function AdminBootcampDetail() {
  const { courseId = "" } = useParams();

  const overview = useBackendResource<Overview | null>({
    path: courseId ? `/courses/bootcamps/${courseId}/admin/overview` : null,
    initial: null,
    isEmpty: (data) => data === null,
    errorMessage: "تعذّر تحميل بيانات المعسكر.",
  });
  const participants = useBackendResource<BootcampParticipant[]>({
    path: courseId ? `/courses/bootcamps/${courseId}/participants` : null,
    initial: NO_PARTICIPANTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المسجّلين.",
  });
  const curve = useBackendResource<CurvePoint[]>({
    path: courseId ? `/courses/bootcamps/${courseId}/admin/attendance-curve` : null,
    initial: NO_CURVE,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل حضور الجلسات.",
  });
  const audit = useBackendResource<AuditRow[]>({
    path: courseId ? `/courses/bootcamps/${courseId}/admin/audit` : null,
    initial: NO_AUDIT,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل سجلّ الأحداث.",
  });

  const liveBlocks = useBackendResource<LiveBlock[]>({
    path: courseId ? `/live-admin/bootcamps/${courseId}/blocks` : null,
    initial: NO_LIVE_BLOCKS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل الموقوفين من البث.",
  });
  const [unblocking, setUnblocking] = useState<LiveBlock | null>(null);
  const readiness = useBackendResource<ReadinessSummary[]>({
    path: courseId ? `/certificates/admin/bootcamps/${courseId}/readiness` : null,
    initial: NO_READINESS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل جاهزية الشهادات.",
  });
  const readinessById = useMemo(
    () => new Map(readiness.data.map((row) => [row.enrollmentId, row])),
    [readiness.data],
  );
  const buckets = useMemo(() => bucketCounts(readiness.data), [readiness.data]);
  const [bucket, setBucket] = useState<ReadinessBucket | null>(null);
  /** ملف الطالب المفتوح — ومعه رسالة رفض الإصدار إن كانت هي ما فتحه. */
  const [profile, setProfile] = useState<{ enrollmentId: string; error: string | null } | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ParticipantFilter>("ALL");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState("");
  const [announcing, setAnnouncing] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const rows = participants.data;
  const visible = useMemo(() => {
    const filtered = filterParticipants(rows, filter, query);
    if (!bucket) return filtered;
    return filtered.filter((row) => {
      const summary = readinessById.get(row.enrollmentId);
      return summary ? inBucket(summary, bucket) : false;
    });
  }, [rows, filter, query, bucket, readinessById]);
  const points = curve.data;
  const worst = useMemo(() => worstSession(points), [points]);

  function reloadAll() {
    overview.retry();
    participants.retry();
    curve.retry();
    audit.retry();
    readiness.retry();
  }

  /** كل فعل يمرّ من هنا: سبب إلزامي، ثم إعادة تحميل، ثم رسالة. */
  async function runPending() {
    if (!pending) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setNotice({ tone: "error", text: "اكتب سبباً لا يقلّ عن ثلاثة أحرف." });
      return;
    }

    const base = `/courses/bootcamps/${courseId}/admin`;
    const path =
      pending.kind === "close"
        ? `${base}/close`
        : pending.kind === "reopen"
          ? `${base}/reopen`
          : `${base}/participants/${pending.row.enrollmentId}/${pending.kind}`;
    const done =
      pending.kind === "close"
        ? "أُقفل التسجيل."
        : pending.kind === "reopen"
          ? "أُعيد فتح التسجيل."
          : pending.kind === "revoke"
            ? "سُحب وصول الطالب."
            : "أُعيد وصول الطالب.";

    setBusy(true);
    setNotice(null);
    try {
      await backendPost(path, { reason: trimmed });
      setPending(null);
      setReason("");
      reloadAll();
      setNotice({ tone: "ok", text: done });
    } catch (error) {
      setNotice({ tone: "error", text: backendErrorMessage(error, "تعذّر تنفيذ الطلب.") });
    } finally {
      setBusy(false);
    }
  }

  async function sendAnnouncement() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await backendPost<{ recipients: number; mailed: number }>(
        `/courses/bootcamps/${courseId}/admin/announce`,
        { subject: subject.trim(), body: body.trim() },
      );
      setAnnouncing(false);
      setSubject("");
      setBody("");
      audit.retry();
      setNotice({
        tone: "ok",
        text: `وصل الإشعار إلى ${formatArNumber(result.recipients)} مسجّلاً، والبريد إلى ${formatArNumber(result.mailed)}.`,
      });
    } catch (error) {
      setNotice({ tone: "error", text: backendErrorMessage(error, "تعذّر إرسال الإعلان.") });
    } finally {
      setBusy(false);
    }
  }

  async function issueCertificate(enrollmentId: string) {
    setBusy(true);
    setNotice(null);
    try {
      const result = await backendPost<{ pendingName?: boolean }>("/certificates/admin/issue", {
        enrollmentId,
      });
      participants.retry();
      overview.retry();
      readiness.retry();
      setProfile(null);
      setNotice({ tone: "ok", text: result.pendingName ? "انتظار تأكيد اسم الطالب" : "صدرت الشهادة." });
    } catch (error) {
      // الرفض وحده لا يكفي: نفتح ملف الطالب ليرى الأدمن أيّ مهمة ناقصة ولماذا.
      setProfile({ enrollmentId, error: backendErrorMessage(error, "تعذّر إصدار الشهادة.") });
    } finally {
      setBusy(false);
    }
  }

  async function liftLiveBlock() {
    if (!unblocking) return;
    const name = unblocking.fullName ?? "الطالب";
    setBusy(true);
    setNotice(null);
    try {
      await backendDelete(`/live-admin/bootcamps/${courseId}/blocks/${unblocking.userId}`);
      setUnblocking(null);
      liveBlocks.retry();
      setNotice({ tone: "ok", text: `رُفع إيقاف البث عن ${name}. يستطيع الدخول الآن.` });
    } catch (error) {
      setNotice({ tone: "error", text: backendErrorMessage(error, "تعذّر رفع الإيقاف.") });
    } finally {
      setBusy(false);
    }
  }

  const blockedIds = new Set(liveBlocks.data.map((b) => b.userId));

  function exportCsv() {
    downloadCsv(
      datedFileName("etra-bootcamp-participants"),
      PARTICIPANT_CSV_HEADERS,
      participantCsvRows(visible),
    );
  }

  return (
    <Container>
      <AdminClassroomSessions courseId={courseId} />
      <DashboardResourceState
        state={overview}
        onRetry={overview.retry}
        emptyTitle="لا بيانات لهذا المعسكر"
        emptyDescription="تأكّد من الرابط، أو ارجع لقائمة المعسكرات."
      >
        {(data) => {
          if (!data) return null;
          const closed = enrollmentClosed(data.course.enrollmentClosesAt);
          return (
            <>
              <PageHeader
                title={data.course.title}
                subtitle={
                  data.course.startsAt
                    ? `${formatBootcampDateTime(data.course.startsAt)} — ${
                        data.course.endsAt
                          ? formatBootcampDateTime(data.course.endsAt)
                          : "بلا نهاية محدّدة"
                      }`
                    : "بلا مواعيد محدّدة"
                }
                meta={
                  <span className="admin-detail__meta">
                    <Badge tone={data.enrollmentOpen ? "success" : "gray"}>
                      {data.enrollmentOpen ? "التسجيل مفتوح" : "التسجيل مقفل"}
                    </Badge>
                    <Badge tone="info">{STATE_LABELS[data.state] ?? data.state}</Badge>
                    {data.mentor ? <Badge tone="brand">{data.mentor.fullName}</Badge> : null}
                  </span>
                }
                actions={
                  <>
                    <Button size="sm" variant="primary" to={`/admin/bootcamps/${courseId}/videos`}>
                      <Clapperboard size={16} /> مقاطع الدروس
                    </Button>
                    <Button size="sm" variant="secondary" to={`/admin/bootcamps/${courseId}/funnel`}>
                      قمع التحويل
                    </Button>
                    <Button
                      size="sm"
                      variant={closed ? "secondary" : "danger"}
                      onClick={() => {
                        setReason("");
                        setPending({ kind: closed ? "reopen" : "close" });
                      }}
                    >
                      {closed ? <LockOpen size={16} /> : <Lock size={16} />}
                      {closed ? " إعادة فتح التسجيل" : " إقفال التسجيل"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAnnouncing(true)}>
                      <Megaphone size={16} /> مراسلة المسجّلين
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      to={`/admin/bootcamps/${courseId}/certificate-template`}
                    >
                      قالب الشهادة
                    </Button>
                    <Button size="sm" variant="ghost" to="/admin/bootcamps">
                      كل المعسكرات
                    </Button>
                  </>
                }
              />

              {notice ? (
                <p
                  className={
                    notice.tone === "error"
                      ? "admin-notice admin-notice--error"
                      : "admin-notice"
                  }
                  role="status"
                >
                  {notice.text}
                </p>
              ) : null}

              <div className="admin-stat-grid">
                <StatCard
                  icon={<Users size={18} />}
                  label="المسجّلون"
                  value={
                    data.course.seats
                      ? `${formatArNumber(data.enrolled.active)} / ${formatArNumber(data.course.seats)}`
                      : formatArNumber(data.enrolled.active)
                  }
                  trend={
                    data.enrolled.occupancyRate === null
                      ? undefined
                      : {
                          direction: data.enrolled.occupancyRate >= 60 ? "up" : "down",
                          text: `إشغال ${formatArNumber(data.enrolled.occupancyRate)}٪`,
                        }
                  }
                />
                <StatCard
                  icon={<Coins size={18} />}
                  label="الإيراد المحصّل"
                  value={<SaudiRiyalAmount amount={data.revenue.paid} />}
                />
                <StatCard
                  icon={<UserCheck size={18} />}
                  label="متوسط الحضور"
                  value={`${formatArNumber(data.attendance.average)}٪`}
                />
                <StatCard
                  icon={<CalendarClock size={18} />}
                  label="الجلسات المنقضية"
                  value={`${formatArNumber(data.attendance.elapsedSessions)} / ${formatArNumber(data.attendance.totalSessions)}`}
                />
                <StatCard
                  icon={<Award size={18} />}
                  label="الشهادات الصادرة"
                  value={formatArNumber(data.certificatesIssued)}
                />
                <StatCard
                  icon={<BadgeCheck size={18} />}
                  label="الاستردادات"
                  value={<SaudiRiyalAmount amount={data.revenue.refunded} />}
                  trend={
                    data.revenue.refundedCount > 0
                      ? {
                          direction: "down",
                          text: `${formatArNumber(data.revenue.refundedCount)} عملية`,
                        }
                      : undefined
                  }
                />
              </div>

              <Card className="admin-card">
                <h2 className="etra-h4">حضور الجلسات</h2>
                {points.length === 0 ? (
                  <p className="admin-empty-line" role="status">
                    لا جلسات مجدولة بعد لهذا المعسكر.
                  </p>
                ) : (
                  <>
                    <div style={{ height: 260, marginBlockStart: 12 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={points}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="title" tick={{ fontSize: 11 }} />
                          <YAxis allowDecimals={false} />
                          <Tooltip
                            formatter={(value, name) => [
                              formatArNumber(Number(value ?? 0)),
                              name === "attended" ? "حضروا" : "مسجّلون",
                            ]}
                          />
                          <Bar dataKey="expected" fill="#C4B5FD" name="expected" />
                          <Bar dataKey="attended" fill="#5234B7" name="attended" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    {worst ? (
                      <p className="admin-empty-line" role="status">
                        أقلّ الجلسات حضوراً: «{worst.title}» —{" "}
                        {attendanceText(
                          worst.attended,
                          worst.expected,
                          Math.round((worst.attended / worst.expected) * 100),
                        )}
                        .
                      </p>
                    ) : null}
                  </>
                )}
              </Card>

              <Card className="admin-card">
                <h2 className="etra-h4">أداء المرشد</h2>
                {data.mentor === null ? (
                  <p className="admin-empty-line" role="status">
                    لا مرشد مسنَد إلى هذا المعسكر.
                  </p>
                ) : data.mentorDiscipline.elapsedSessions === 0 ? (
                  <p className="admin-empty-line" role="status">
                    لم تنقضِ جلسة بعد — لا حكم على الالتزام قبل ذلك.
                  </p>
                ) : (
                  <dl className="admin-facts">
                    <div>
                      <dt>المرشد</dt>
                      <dd>{data.mentor.fullName}</dd>
                    </div>
                    <div>
                      <dt>جلسات أُنهيت</dt>
                      <dd>{formatArNumber(data.mentorDiscipline.closedRate)}٪</dd>
                    </div>
                    <div>
                      <dt>تسجيلات رُفعت</dt>
                      <dd>{formatArNumber(data.mentorDiscipline.recordedRate)}٪</dd>
                    </div>
                    <div>
                      <dt>ملخّصات كُتبت</dt>
                      <dd>{formatArNumber(data.mentorDiscipline.summarizedRate)}٪</dd>
                    </div>
                  </dl>
                )}
              </Card>

              {liveBlocks.data.length > 0 ? (
                <Card className="admin-card">
                  <h2 className="etra-h4">موقوفون من البث المباشر</h2>
                  <p className="admin-empty-line">
                    هؤلاء يرون «تم إيقاف وصولك لهذا الفصل» عند الدخول. رفع الإيقاف يشمل كل جلسات هذا المعسكر.
                  </p>
                  <div className="admin-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th scope="col">الطالب</th>
                          <th scope="col">الجلسة</th>
                          <th scope="col">أوقفه</th>
                          <th scope="col">متى</th>
                          <th scope="col">
                            <span className="visually-hidden">إجراءات</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveBlocks.data.map((block) => (
                          <tr key={block.userId}>
                            <th scope="row">
                              {block.fullName ?? "—"}
                              {block.email ? (
                                <small className="admin-table__sub" dir="ltr">
                                  {block.email}
                                </small>
                              ) : null}
                            </th>
                            <td>{block.sessions.map((s) => s.title).join("، ")}</td>
                            <td>{block.sessions.map((s) => s.blockedBy ?? "—").join("، ")}</td>
                            <td>
                              {block.sessions
                                .map((s) => (s.blockedAt ? formatBootcampDateTime(s.blockedAt) : "—"))
                                .join("، ")}
                            </td>
                            <td className="admin-table__actions">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => setUnblocking(block)}
                              >
                                رفع الإيقاف
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}

              <Card className="admin-card">
                <h2 className="etra-h4">المسجّلون</h2>
                <DashboardResourceState
                  state={participants}
                  onRetry={participants.retry}
                  emptyTitle="لا مسجّلين بعد"
                  emptyDescription="يظهر هنا كل من اشترى المعسكر."
                >
                  {() => (
                    <>
                      <div className="admin-toolbar">
                        <InputField
                          label="بحث"
                          id="participants-search"
                          type="search"
                          value={query}
                          placeholder="بالاسم أو البريد"
                          onChange={(event) => setQuery(event.target.value)}
                        />
                        <div className="admin-filter-row">
                          {PARTICIPANT_FILTERS.map(([value, label]) => (
                            <Button
                              key={value}
                              size="sm"
                              variant={filter === value ? "primary" : "ghost"}
                              onClick={() => setFilter(value)}
                            >
                              {label}
                            </Button>
                          ))}
                        </div>
                        <Button size="sm" variant="ghost" onClick={exportCsv}>
                          تصدير CSV
                        </Button>
                        <p className="admin-toolbar__count" aria-live="polite">
                          {formatArNumber(visible.length)} من {formatArNumber(rows.length)}
                        </p>
                      </div>

                      {readiness.data.length > 0 ? (
                        <div className="readiness-buckets" role="group" aria-label="ترشيح حسب جاهزية الشهادة">
                          {BUCKET_LABELS.map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              className="readiness-bucket"
                              aria-pressed={bucket === value}
                              disabled={buckets[value] === 0 && bucket !== value}
                              onClick={() => setBucket(bucket === value ? null : value)}
                            >
                              <strong>{formatArNumber(buckets[value])}</strong>
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {rows.length >= 100 ? (
                        <p className="admin-notice" role="status">
                          يُعرض أول ١٠٠ مسجّل. إن تجاوز المعسكر ذلك فبعضهم خارج هذه القائمة.
                        </p>
                      ) : null}

                      {visible.length === 0 ? (
                        <p className="admin-empty-line" role="status">
                          {/*
                            «لا أحد بعد» و«لا أحد يطابق بحثك» رسالتان مختلفتان:
                            الأولى حال المعسكر، والثانية حال المرشّح — وخلطهما
                            يوهم الأدمن أن معسكره فارغ وقد كتب اسماً لا يوجد.
                          */}
                          {rows.length === 0
                            ? "لا مسجّلين في هذا المعسكر بعد."
                            : "لا مسجّل يطابق هذا الترشيح."}
                        </p>
                      ) : (
                        <div className="admin-table-scroll">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th scope="col">الطالب</th>
                                <th scope="col">التسجيل</th>
                                <th scope="col">الحضور</th>
                                <th scope="col">التقدّم</th>
                                <th scope="col">الدفع</th>
                                <th scope="col">جاهزية الشهادة</th>
                                <th scope="col">ملاحظات</th>
                                <th scope="col">
                                  <span className="visually-hidden">إجراءات</span>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {visible.map((row) => (
                                <tr key={row.enrollmentId}>
                                  <th scope="row">
                                    {row.student.fullName ?? "—"}
                                    {row.student.email ? (
                                      <small className="admin-table__sub" dir="ltr">
                                        {row.student.email}
                                      </small>
                                    ) : null}
                                  </th>
                                  <td>
                                    {row.enrolledAt
                                      ? formatBootcampDateTime(row.enrolledAt)
                                      : "—"}
                                    {!row.hasAccess ? (
                                      <small className="admin-table__sub">
                                        <Badge tone="error">وصوله مسحوب</Badge>
                                      </small>
                                    ) : null}
                                    {blockedIds.has(row.student.id) ? (
                                      <small className="admin-table__sub">
                                        <Badge tone="error">موقوف من البث</Badge>
                                      </small>
                                    ) : null}
                                  </td>
                                  <td>
                                    <Badge tone={rateTone(row.attendanceRate)}>
                                      {attendanceText(
                                        row.attended,
                                        row.totalSessions,
                                        row.attendanceRate,
                                      )}
                                    </Badge>
                                  </td>
                                  <td>{formatArNumber(row.progressPercent)}٪</td>
                                  <td>
                                    <span
                                      className={
                                        row.hasPaid
                                          ? "admin-pill--ok"
                                          : "admin-pill--danger"
                                      }
                                    >
                                      {row.hasPaid ? "مدفوع" : "بلا دفعة"}
                                    </span>
                                  </td>
                                  <td>
                                    <ReadinessCell
                                      summary={readinessById.get(row.enrollmentId)}
                                      fallback={
                                        row.certificate
                                          ? row.certificate.status === "REVOKED"
                                            ? "مسحوبة"
                                            : "صادرة"
                                          : "—"
                                      }
                                      onOpen={() => setProfile({ enrollmentId: row.enrollmentId, error: null })}
                                    />
                                  </td>
                                  <td>
                                    {row.riskFlags.length === 0 ? (
                                      "—"
                                    ) : (
                                      <span className="admin-flag-row">
                                        {row.riskFlags.map((flag) => (
                                          <Badge key={flag} tone="error">
                                            {riskLabel(flag)}
                                          </Badge>
                                        ))}
                                      </span>
                                    )}
                                  </td>
                                  <td className="admin-table__actions">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => setProfile({ enrollmentId: row.enrollmentId, error: null })}
                                    >
                                      ملف الطالب
                                    </Button>
                                    {!row.certificate && row.hasAccess ? (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={busy}
                                        onClick={() => issueCertificate(row.enrollmentId)}
                                      >
                                        تسليم شهادة
                                      </Button>
                                    ) : null}
                                    <Button
                                      size="sm"
                                      variant={row.hasAccess ? "danger" : "secondary"}
                                      disabled={busy}
                                      onClick={() => {
                                        setReason("");
                                        setPending({
                                          kind: row.hasAccess ? "revoke" : "restore",
                                          row,
                                        });
                                      }}
                                    >
                                      {row.hasAccess ? "سحب الوصول" : "إعادة الوصول"}
                                    </Button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </DashboardResourceState>
              </Card>

              <Card className="admin-card">
                <h2 className="etra-h4">سجلّ الأحداث</h2>
                {audit.data.length === 0 ? (
                  <p className="admin-empty-line" role="status">
                    لم يُتّخذ أي قرار إداري على هذا المعسكر بعد.
                  </p>
                ) : (
                  <div className="admin-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th scope="col">الفعل</th>
                          <th scope="col">الطالب</th>
                          <th scope="col">السبب</th>
                          <th scope="col">مَن</th>
                          <th scope="col">متى</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.data.map((entry) => (
                          <tr key={entry.id}>
                            <th scope="row">
                              {ACTION_LABELS[entry.action] ?? entry.action}
                            </th>
                            <td>{entry.student?.fullName ?? "—"}</td>
                            <td>{entry.reason}</td>
                            <td>{entry.actor?.fullName ?? "—"}</td>
                            <td>{formatBootcampDateTime(entry.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Modal
                open={pending !== null}
                title={pending ? actionTitle(pending) : ""}
                onClose={() => setPending(null)}
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setPending(null)}>
                      إلغاء
                    </Button>
                    <Button
                      variant="primary"
                      disabled={busy || reason.trim().length < 3}
                      onClick={runPending}
                    >
                      تأكيد
                    </Button>
                  </>
                }
              >
                {pending?.kind === "revoke" ? (
                  <p className="admin-notice admin-notice--error">
                    سحب الوصول <strong>لا يستردّ المال</strong>. الاسترداد قرار منفصل
                    يُتَّخذ من <Link to="/admin/transactions">شاشة المعاملات</Link>.
                  </p>
                ) : null}
                {pending?.kind === "close" ? (
                  <p className="admin-notice">
                    يتوقّف البيع فوراً في صفحة المعسكر ومسار الدفع. مَن اشترى قبل الآن
                    يبقى وصوله كما هو.
                  </p>
                ) : null}
                <TextAreaField
                  label="السبب"
                  id="action-reason"
                  rows={3}
                  value={reason}
                  hint="يُحفظ في سجلّ الأحداث، ويصل الطالب في حالتَي السحب والإعادة."
                  onChange={(event) => setReason(event.target.value)}
                />
              </Modal>

              <StudentReadinessModal
                key={profile ? `${profile.enrollmentId}:${profile.error ?? ""}` : "closed"}
                enrollmentId={profile?.enrollmentId ?? null}
                error={profile?.error}
                busy={busy}
                onClose={() => setProfile(null)}
                onIssue={issueCertificate}
              />

              <Modal
                open={unblocking !== null}
                title={`رفع إيقاف البث عن ${unblocking?.fullName ?? "الطالب"}`}
                onClose={() => setUnblocking(null)}
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setUnblocking(null)}>
                      إلغاء
                    </Button>
                    <Button variant="primary" disabled={busy} onClick={liftLiveBlock}>
                      رفع الإيقاف
                    </Button>
                  </>
                }
              >
                <p className="admin-notice">
                  سيستطيع دخول البث المباشر وتسجيلاته في كل جلسات هذا المعسكر فوراً، ويُسجَّل
                  ذلك باسمك في سجل البث.
                </p>
              </Modal>

              <Modal
                open={announcing}
                title="مراسلة المسجّلين"
                onClose={() => setAnnouncing(false)}
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setAnnouncing(false)}>
                      إلغاء
                    </Button>
                    <Button
                      variant="primary"
                      disabled={
                        busy || subject.trim().length < 3 || body.trim().length < 10
                      }
                      onClick={sendAnnouncement}
                    >
                      إرسال
                    </Button>
                  </>
                }
              >
                <p className="admin-notice">
                  يصل إلى {formatArNumber(data.enrolled.active)} مسجّلاً لهم وصول —
                  إشعاراً داخل المنصّة وبريداً.
                </p>
                <InputField
                  label="العنوان"
                  id="announce-subject"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                />
                <TextAreaField
                  label="النص"
                  id="announce-body"
                  rows={6}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
              </Modal>
            </>
          );
        }}
      </DashboardResourceState>
    </Container>
  );
}

/** خلية «جاهزية الشهادة»: الحالة وعلى من الخطوة، وتفتح ملف الطالب بالنقر. */
function ReadinessCell({
  summary,
  fallback,
  onOpen,
}: {
  summary: ReadinessSummary | undefined;
  fallback: string;
  onOpen: () => void;
}) {
  if (!summary) return <>{fallback}</>;
  const line = summaryLine(summary);
  return (
    <button type="button" className="readiness-cell" onClick={onOpen} title={summary.headline}>
      <Badge tone={statusTone(summary.status)}>{STATUS_LABELS[summary.status]}</Badge>
      <small>
        {line ? `${line} · ` : ""}
        المطلوب {formatArNumber(summary.counts.requiredDone)}/{formatArNumber(summary.counts.requiredTotal)}
      </small>
    </button>
  );
}
