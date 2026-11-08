import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CircleCheck,
  History,
  MonitorPlay,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ServerCrash,
  Users,
  Video,
} from "lucide-react";
import { Container } from "../../../components/Container/Container";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import { Badge } from "../../../components/Badge/Badge";
import { Modal } from "../../../components/Modal/Modal";
import { backendErrorMessage, backendPost } from "../../../lib/backendClient";
import { END_REASONS, duration, fmt, roomHref, useInstantMeeting, usePolling, type RoomKind } from "./liveAdminShared";
import "./admin-live.css";

type Alert = { level: "critical" | "warning" | "info"; code: string; message: string };
type Quality = {
  source: "client";
  samples: number;
  excellent: number;
  good: number;
  poor: number;
  lost: number;
  avgPacketLossPct: number | null;
  avgJitterMs: number | null;
  maxRttMs: number | null;
  clientReconnects: number;
  rejoins15m: number;
};
type LiveRoom = {
  kind: RoomKind;
  id: string;
  title: string;
  hostName: string;
  bootcamp: { id: string; title: string } | null;
  scheduledStart: string;
  scheduledEnd: string;
  startedAt: string | null;
  max: number;
  live: { source: "sfu"; observedAt: string | null; participants: number; publishers: number; screenSharing: boolean; adminPresent: boolean };
  quality: Quality;
  alerts: Alert[];
  rotations: number;
};
type Upcoming = { kind: RoomKind; id: string; title: string; hostName: string; bootcamp: { id: string; title: string } | null; startAt: string; endAt: string | null };
type HistoryRow = { kind: RoomKind; id: string; title: string; hostName: string; bootcamp: { id: string; title: string } | null; state: string; startedAt: string | null; endedAt: string | null; endReason: string | null; people: number; interrupted: boolean };
export type Overview = {
  generatedAt: string;
  health: { healthy: boolean; lastSuccessAt: string | null; lastFailureAt: string | null; consecutiveFailures: number; lastFailure: string | null; sfuApiLatencyMs: number | null; sfuRoomCount: number | null };
  limits: { classroomParticipants: number; meetingParticipants: number; concurrentRooms: number; retentionDays: number; guestsEnabled: boolean };
  totals: { liveRooms: number; liveParticipants: number; alerts: number };
  live: LiveRoom[];
  upcoming: Upcoming[];
  history: HistoryRow[];
  serverMetrics: { available: false; reason: string };
};

const KIND_LABEL: Record<RoomKind, string> = { CLASSROOM: "فصل معسكر", MEETING: "اجتماع" };

function matches(row: { title: string; hostName: string; bootcamp: { title: string } | null; kind: RoomKind }, q: string, kind: string) {
  if (kind !== "ALL" && row.kind !== kind) return false;
  const term = q.trim().toLocaleLowerCase("ar");
  return !term || `${row.title} ${row.hostName} ${row.bootcamp?.title ?? ""}`.toLocaleLowerCase("ar").includes(term);
}

function QualitySummary({ q }: { q: Quality }) {
  if (!q.samples) return <span className="live-muted">لا عينات من المتصفحات بعد</span>;
  return (
    <span className="live-quality" title="مصدرها متصفحات المشاركين (تقدير ذاتي من العميل)، لا خادم البث">
      <span className="live-dot live-dot--ok" aria-hidden /> {q.excellent + q.good}
      <span className="live-dot live-dot--warn" aria-hidden /> {q.poor}
      <span className="live-dot live-dot--bad" aria-hidden /> {q.lost}
      {q.avgPacketLossPct != null ? <span>· فقد {q.avgPacketLossPct}٪</span> : null}
      {q.maxRttMs != null ? <span>· RTT ≤ {q.maxRttMs}ms</span> : null}
    </span>
  );
}

export function AdminLiveCenter() {
  const { data, error, loading, refresh } = usePolling<Overview>("/live-admin/overview", 10_000);
  const [tab, setTab] = useState<"live" | "upcoming" | "history">("live");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("ALL");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [ending, setEnding] = useState<LiveRoom | null>(null);
  const [actionError, setActionError] = useState("");
  const instant = useInstantMeeting();

  const live = useMemo(() => (data?.live ?? []).filter((r) => matches(r, q, kind) && (!onlyIssues || r.alerts.length > 0)), [data, q, kind, onlyIssues]);
  const upcoming = useMemo(() => (data?.upcoming ?? []).filter((r) => matches(r, q, kind)), [data, q, kind]);
  const history = useMemo(() => (data?.history ?? []).filter((r) => matches(r, q, kind) && (!onlyIssues || r.interrupted)), [data, q, kind, onlyIssues]);

  async function endRoom(room: LiveRoom) {
    setActionError("");
    try {
      await backendPost(room.kind === "CLASSROOM" ? `/live-classroom/${room.id}/end` : `/live-meetings/${room.id}/end`, {});
      setEnding(null);
      refresh();
    } catch (failure) {
      setActionError(backendErrorMessage(failure, "تعذّر إنهاء الغرفة"));
    }
  }

  const health = data?.health;
  return (
    <Container>
      <div className="live-admin" dir="rtl">
        <PageHeader
          title="إدارة البث والاجتماعات"
          subtitle="مراقبة الفصول والاجتماعات المباشرة من بياناتها الوصفية، والتدخل الظاهر عند الحاجة. لا يُعرض صوت أو صورة أي غرفة هنا."
          actions={
            <div className="live-actions">
              <button type="button" className="live-btn live-btn--ghost" onClick={refresh}><RefreshCw size={16} aria-hidden /> تحديث</button>
              <Link className="live-btn live-btn--ghost" to="/admin/meetings?new=1"><Plus size={16} aria-hidden /> جدولة اجتماع</Link>
              <button type="button" className="live-btn live-btn--primary" disabled={instant.busy} onClick={() => void instant.startNow()}>
                <Video size={16} aria-hidden /> {instant.busy ? "جارٍ فتح الغرفة…" : "ابدأ اجتماعاً الآن"}
              </button>
            </div>
          }
        />
        {instant.error ? <p className="live-error" role="alert">{instant.error}</p> : null}

        {error ? <p className="live-error" role="alert">{error}</p> : null}
        {loading && !data ? <p className="live-muted" role="status">جارٍ تحميل حالة البث…</p> : null}

        {data ? (
          <>
            <section className="live-kpis" aria-label="ملخص">
              <article className="live-kpi">
                <Radio size={20} aria-hidden />
                <div><strong>{data.totals.liveRooms}<small> / {data.limits.concurrentRooms}</small></strong><span>غرف مباشرة الآن</span></div>
              </article>
              <article className="live-kpi">
                <Users size={20} aria-hidden />
                <div><strong>{data.totals.liveParticipants}</strong><span>مشارك متصل (حسب خادم البث)</span></div>
              </article>
              <article className={`live-kpi ${data.totals.alerts ? "live-kpi--warn" : ""}`}>
                <AlertTriangle size={20} aria-hidden />
                <div><strong>{data.totals.alerts}</strong><span>تنبيهات</span></div>
              </article>
              <article className={`live-kpi ${health?.healthy ? "live-kpi--ok" : "live-kpi--bad"}`}>
                {health?.healthy ? <CircleCheck size={20} aria-hidden /> : <ServerCrash size={20} aria-hidden />}
                <div>
                  <strong>{health?.healthy ? "سليم" : "متعطّل"}</strong>
                  <span>
                    خادم البث{health?.sfuApiLatencyMs != null ? ` · استجابة ${health.sfuApiLatencyMs}ms` : ""} · آخر تحقق {fmt(health?.lastSuccessAt, false)}
                  </span>
                </div>
              </article>
            </section>

            <details className="live-sources">
              <summary>مصادر الأرقام وحدودها</summary>
              <ul>
                <li><strong>خادم البث (SFU):</strong> المشاركون والمسارات كما أبلغت عنها واجهة LiveKit في آخر تحقق (كل ٥ ثوانٍ).</li>
                <li><strong>متصفحات المشاركين:</strong> جودة الاتصال وفقد الحزم والتأخير — تقدير يرسله كل متصفح كل ٣٠ ثانية، وليس قياساً من الخادم.</li>
                <li><strong>الخادم نفسه:</strong> {data.serverMetrics.reason}</li>
                <li>الحدود الحالية: {data.limits.classroomParticipants} مشاركاً للفصل، {data.limits.meetingParticipants} للاجتماع، {data.limits.concurrentRooms} غرف متزامنة. دخول الضيوف {data.limits.guestsEnabled ? "مفعّل" : "معطّل"} على مستوى المنصة. تُحذف المحادثات بعد {data.limits.retentionDays} يوماً.</li>
              </ul>
            </details>

            {!health?.healthy ? (
              <p className="live-alert live-alert--critical" role="alert">
                <ServerCrash size={16} aria-hidden /> تعذّر التحقق من خادم البث منذ {fmt(health?.lastSuccessAt, false)} ({health?.consecutiveFailures} محاولة). الدخول الجديد متوقف احترازياً حتى يعود.
              </p>
            ) : null}

            <div className="live-toolbar">
              <div className="live-tabs" role="tablist" aria-label="عرض الغرف">
                <button type="button" role="tab" aria-selected={tab === "live"} onClick={() => setTab("live")}><Activity size={16} aria-hidden /> الآن ({data.live.length})</button>
                <button type="button" role="tab" aria-selected={tab === "upcoming"} onClick={() => setTab("upcoming")}><CalendarClock size={16} aria-hidden /> القادمة ({data.upcoming.length})</button>
                <button type="button" role="tab" aria-selected={tab === "history"} onClick={() => setTab("history")}><History size={16} aria-hidden /> السجل ({data.history.length})</button>
              </div>
              <label className="live-search">
                <Search size={16} aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالعنوان أو المضيف أو المعسكر" aria-label="بحث" />
              </label>
              <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="النوع" className="live-select">
                <option value="ALL">كل الأنواع</option>
                <option value="CLASSROOM">فصول المعسكرات</option>
                <option value="MEETING">الاجتماعات</option>
              </select>
              {tab !== "upcoming" ? (
                <label className="live-check">
                  <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> {tab === "live" ? "بها تنبيهات فقط" : "المتعثرة فقط"}
                </label>
              ) : null}
            </div>

            {tab === "live" ? (
              live.length ? (
                <div className="live-cards">
                  {live.map((room) => (
                    <article key={`${room.kind}-${room.id}`} className={`live-card ${room.alerts.length ? "live-card--alert" : ""}`}>
                      <header>
                        <div>
                          <Badge tone={room.kind === "CLASSROOM" ? "brand" : "info"}>{KIND_LABEL[room.kind]}</Badge>
                          <h3>{room.title}</h3>
                          <p className="live-muted">
                            {room.hostName}
                            {room.bootcamp ? ` · ${room.bootcamp.title}` : ""}
                          </p>
                        </div>
                        <span className="live-onair"><span aria-hidden /> مباشر · {duration(room.startedAt)}</span>
                      </header>
                      <dl className="live-facts">
                        <div><dt>المتصلون</dt><dd>{room.live.participants} / {room.max}</dd></div>
                        <div><dt>ينشرون صوتاً/صورة</dt><dd>{room.live.publishers}</dd></div>
                        <div><dt>مشاركة شاشة</dt><dd>{room.live.screenSharing ? <Badge tone="info"><MonitorPlay size={12} aria-hidden /> جارية</Badge> : "لا"}</dd></div>
                        <div><dt>إعادات الدخول (١٥ د)</dt><dd>{room.quality.rejoins15m}</dd></div>
                      </dl>
                      <p className="live-quality-row">جودة الاتصال (من المتصفحات): <QualitySummary q={room.quality} /></p>
                      {room.live.adminPresent ? <p className="live-muted">مشرف من الإدارة داخل الغرفة (ظاهر للمشاركين).</p> : null}
                      {room.alerts.length ? (
                        <ul className="live-alerts">
                          {room.alerts.map((alert) => (
                            <li key={alert.code} className={`live-alert live-alert--${alert.level}`}><AlertTriangle size={14} aria-hidden /> {alert.message}</li>
                          ))}
                        </ul>
                      ) : null}
                      <footer>
                        <Link className="live-btn live-btn--ghost" to={`/admin/live/${room.kind.toLowerCase()}/${room.id}`}>التفاصيل والمشاركون</Link>
                        <Link className="live-btn live-btn--ghost" to={roomHref(room.kind, room.id)} title="ستظهر للمشاركين باسمك وصفة «إدارة إترا»">انضمام ظاهر</Link>
                        <button type="button" className="live-btn live-btn--danger" onClick={() => setEnding(room)}>إنهاء للجميع</button>
                      </footer>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="live-empty"><Radio size={28} aria-hidden /><p>لا توجد غرف مباشرة {q || onlyIssues || kind !== "ALL" ? "تطابق التصفية" : "الآن"}.</p></div>
              )
            ) : null}

            {tab === "upcoming" ? (
              upcoming.length ? (
                <div className="live-table-wrap">
                  <table className="live-table">
                    <thead><tr><th>العنوان</th><th>النوع</th><th>المضيف</th><th>المعسكر</th><th>الموعد</th><th></th></tr></thead>
                    <tbody>
                      {upcoming.map((row) => (
                        <tr key={`${row.kind}-${row.id}`}>
                          <td>{row.title}</td>
                          <td>{KIND_LABEL[row.kind]}</td>
                          <td>{row.hostName}</td>
                          <td>{row.bootcamp?.title ?? "—"}</td>
                          <td>{fmt(row.startAt)}</td>
                          <td>{row.kind === "MEETING" ? <Link to={`/admin/meetings/${row.id}`}>إدارة</Link> : <Link to={roomHref(row.kind, row.id)}>فتح الغرفة</Link>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="live-empty"><CalendarClock size={28} aria-hidden /><p>لا مواعيد قادمة خلال الأسبوع.</p></div>
              )
            ) : null}

            {tab === "history" ? (
              history.length ? (
                <div className="live-table-wrap">
                  <table className="live-table">
                    <thead><tr><th>العنوان</th><th>النوع</th><th>المضيف</th><th>بدأ</th><th>المدة</th><th>الحضور</th><th>النهاية</th><th></th></tr></thead>
                    <tbody>
                      {history.map((row) => (
                        <tr key={`${row.kind}-${row.id}`} className={row.interrupted ? "live-row--warn" : ""}>
                          <td>{row.title}</td>
                          <td>{KIND_LABEL[row.kind]}</td>
                          <td>{row.hostName}</td>
                          <td>{fmt(row.startedAt)}</td>
                          <td>{duration(row.startedAt, row.endedAt)}</td>
                          <td>{row.people}</td>
                          <td>{row.interrupted ? <Badge tone="warning">متعثر</Badge> : null} {END_REASONS[row.endReason ?? ""] ?? (row.state === "CANCELLED" ? "أُلغي" : "—")}</td>
                          <td><Link to={`/admin/live/${row.kind.toLowerCase()}/${row.id}`}>السجل</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="live-empty"><History size={28} aria-hidden /><p>لا سجل خلال آخر ٣٠ يوماً.</p></div>
              )
            ) : null}
          </>
        ) : null}

        <Modal
          open={!!ending}
          title="إنهاء الغرفة للجميع؟"
          onClose={() => setEnding(null)}
          footer={
            <div className="live-actions">
              <button type="button" className="live-btn live-btn--ghost" onClick={() => setEnding(null)}>إلغاء</button>
              <button type="button" className="live-btn live-btn--danger" onClick={() => ending && void endRoom(ending)}>نعم، إنهاء</button>
            </div>
          }
        >
          <p>سيُفصل كل المشاركين في «{ending?.title}» فوراً، ولا يمكن إعادة فتح الغرفة. يُسجَّل الإجراء باسمك.</p>
          {actionError ? <p className="live-error" role="alert">{actionError}</p> : null}
        </Modal>
      </div>
    </Container>
  );
}
