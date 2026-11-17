import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, MicOff, Monitor, ShieldBan, UserMinus, Video, WifiOff } from "lucide-react";
import { Container } from "../../../components/Container/Container";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import { Badge } from "../../../components/Badge/Badge";
import { Modal } from "../../../components/Modal/Modal";
import { backendErrorMessage, backendGet, backendPost } from "../../../lib/backendClient";
import { ROLE_LABELS, type RoomStatus } from "../../../lib/liveClassroom";
import { AUDIT_LABELS, CONNECTION_LABELS, END_REASONS, disconnectReason, duration, fmt, fmtTime, roomHref, seconds, usePolling, type RoomKind } from "./liveAdminShared";
import "./admin-live.css";

type Track = { sid: string; source: string; muted: boolean; width: number; height: number };
type LiveParticipant = {
  identity: string;
  name: string;
  role: string;
  joinedAt: string | null;
  canPublish: boolean;
  tracks: Track[];
  client: { quality: string | null; packetLossPct: number | null; jitterMs: number | null; rttMs: number | null; reconnects: number; sampledAt: string } | null;
};
type Detail = {
  kind: RoomKind;
  id: string;
  title: string;
  hostName: string;
  bootcamp: { id: string; title: string } | null;
  state: string;
  startedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  chatEnabled: boolean;
  rotations: number;
  scheduledStart: string;
  scheduledEnd: string;
  live: { observedAt: string | null; participants: LiveParticipant[] };
  presence: { identity: string; name: string; role: string; joinedAt: string; leftAt: string | null; quality: string | null; reconnects: number }[];
  audit: { id: string; action: string; actorName: string; actorRole: string | null; targetIdentity: string | null; detail: string | null; createdAt: string }[];
  /** Browser-reported connection lifecycle, newest first. */
  connection: { id: string; event: string; identity: string | null; name: string; role: string | null; reason: string | null; downMs: number | null; online: boolean | null; createdAt: string }[];
  /** Several people dropping and reconnecting within a minute, from SFU presence. */
  incidents: { startedAt: string; endedAt: string; recoveredAt: string | null; dropped: number; rejoined: number; names: string[]; hostStayed: boolean; platformActions: string[] }[];
  messages: Record<string, number>;
  diagnostics: { roomFingerprint: string | null; reconciler: { healthy: boolean; sfuApiLatencyMs: number | null; lastSuccessAt: string | null } };
};

const QUALITY: Record<string, string> = { excellent: "ممتاز", good: "جيد", poor: "ضعيف", lost: "منقطع", unknown: "غير معروف" };
const SOURCE: Record<string, string> = { camera: "كاميرا", microphone: "ميكروفون", screen_share: "شاشة", screen_share_audio: "صوت الشاشة" };

export function AdminLiveRoom() {
  const { kind: rawKind = "", id = "" } = useParams();
  const kind: RoomKind = rawKind === "meeting" ? "MEETING" : "CLASSROOM";
  const base = kind === "CLASSROOM" ? `/live-classroom/${id}` : `/live-meetings/${id}`;
  const { data, error, refresh } = usePolling<Detail>(`/live-admin/rooms/${rawKind === "meeting" ? "meeting" : "classroom"}/${id}`, 8_000);
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<unknown> } | null>(null);
  const [message, setMessage] = useState("");

  const act = (text: string, run: () => Promise<unknown>) => setConfirm({ text, run });
  async function execute() {
    if (!confirm) return;
    try {
      await confirm.run();
      setMessage("تم تنفيذ الإجراء وسُجّل باسمك.");
      setConfirm(null);
      refresh();
    } catch (failure) {
      setMessage(backendErrorMessage(failure, "تعذّر تنفيذ الإجراء"));
      setConfirm(null);
    }
  }
  async function block(identity: string) {
    if (kind === "CLASSROOM") return backendPost(`${base}/blocks/${identity.replace(/^etra-/, "")}`, {});
    const status = await backendGet<RoomStatus>(base);
    const seat = status.seats?.find((s) => s.identity === identity);
    if (!seat) throw new Error("لا يوجد مقعد لهذا المشارك");
    return backendPost(`${base}/seats/${seat.id}/block`, {});
  }

  return (
    <Container>
      <div className="live-admin" dir="rtl">
        <Link className="live-back" to="/admin/live"><ArrowRight size={16} aria-hidden /> مركز البث</Link>
        {error ? <p className="live-error" role="alert">{error}</p> : null}
        {data ? (
          <>
            <PageHeader
              title={data.title}
              subtitle={`${data.kind === "CLASSROOM" ? "فصل معسكر" : "اجتماع"} · ${data.hostName}${data.bootcamp ? ` · ${data.bootcamp.title}` : ""}`}
              meta={
                <span className="live-actions">
                  <Badge tone={data.state === "RUNNING" ? "success" : "gray"}>{data.state === "RUNNING" ? "مباشر" : data.state === "CANCELLED" ? "ملغى" : "منتهٍ"}</Badge>
                  {data.endReason ? <Badge tone="gray">{END_REASONS[data.endReason] ?? data.endReason}</Badge> : null}
                </span>
              }
              actions={
                data.state === "RUNNING" ? (
                  <div className="live-actions">
                    <Link className="live-btn live-btn--ghost" to={roomHref(data.kind, data.id)}>انضمام ظاهر</Link>
                    <button type="button" className="live-btn live-btn--danger" onClick={() => act("إنهاء الغرفة لجميع المشاركين؟ لا يمكن إعادة فتحها.", () => backendPost(`${base}/end`, {}))}>إنهاء للجميع</button>
                  </div>
                ) : kind === "MEETING" ? (
                  <Link className="live-btn live-btn--ghost" to={`/admin/meetings/${data.id}`}>إدارة الاجتماع</Link>
                ) : null
              }
            />
            {message ? <p className="live-note" role="status">{message}</p> : null}

            <dl className="live-facts live-facts--wide">
              <div><dt>الموعد</dt><dd>{fmt(data.scheduledStart)} — {fmt(data.scheduledEnd, false)}</dd></div>
              <div><dt>بدأ</dt><dd>{fmt(data.startedAt)}</dd></div>
              <div><dt>المدة</dt><dd>{duration(data.startedAt, data.endedAt)}</dd></div>
              <div><dt>المحادثة</dt><dd>{data.chatEnabled ? "مفتوحة" : "مغلقة"} · {data.messages.MESSAGE ?? 0} رسالة · {data.messages.QUESTION ?? 0} سؤال</dd></div>
              <div><dt>تدوير الغرفة</dt><dd title="يحدث عند إيقاف مشارك أو سحب صلاحية؛ يمنع إعادة استخدام رموز قديمة">{data.rotations}</dd></div>
              <div><dt>بصمة الغرفة</dt><dd dir="ltr" title="اختصار غير قابل للعكس؛ اسم الغرفة نفسه لا يُعرض">{data.diagnostics.roomFingerprint ?? "—"}</dd></div>
            </dl>

            <section className="live-section">
              <h2>المتصلون الآن <span className="live-muted">(خادم البث · {fmt(data.live.observedAt, false)})</span></h2>
              {data.live.participants.length ? (
                <div className="live-table-wrap">
                  <table className="live-table">
                    <thead><tr><th>الاسم</th><th>الصفة</th><th>منذ</th><th>المسارات</th><th>جودة (المتصفح)</th><th>إجراءات</th></tr></thead>
                    <tbody>
                      {data.live.participants.map((p) => {
                        const mic = p.tracks.find((t) => t.source === "microphone" && !t.muted);
                        const protectedRole = p.role === "host";
                        return (
                          <tr key={p.identity}>
                            <td>{p.name}</td>
                            <td><Badge tone={p.role === "moderator" ? "warning" : p.role === "host" ? "brand" : "gray"}>{ROLE_LABELS[p.role] ?? p.role}</Badge></td>
                            <td>{fmt(p.joinedAt, false)}</td>
                            <td className="live-tracks">
                              {p.tracks.length
                                ? p.tracks.map((t) => (
                                    <span key={t.sid} className={t.muted ? "live-muted" : ""}>
                                      {t.source === "screen_share" ? <Monitor size={14} aria-hidden /> : t.source === "camera" ? <Video size={14} aria-hidden /> : null}
                                      {SOURCE[t.source] ?? t.source}
                                      {t.width ? ` ${t.width}×${t.height}` : ""}
                                      {t.muted ? " (مكتوم)" : ""}
                                    </span>
                                  ))
                                : <span className="live-muted">مشاهدة فقط</span>}
                            </td>
                            <td>
                              {p.client ? (
                                <span title={`آخر عينة ${fmt(p.client.sampledAt, false)}`}>
                                  {QUALITY[p.client.quality ?? "unknown"]}
                                  {p.client.packetLossPct != null ? ` · فقد ${p.client.packetLossPct}٪` : ""}
                                  {p.client.rttMs != null ? ` · ${p.client.rttMs}ms` : ""}
                                  {p.client.reconnects ? ` · ${p.client.reconnects} إعادة اتصال` : ""}
                                </span>
                              ) : (
                                <span className="live-muted">لا عينة</span>
                              )}
                            </td>
                            <td className="live-row-actions">
                              {!protectedRole && mic ? (
                                <button type="button" className="live-chip" onClick={() => act(`كتم ميكروفون ${p.name}؟ يستطيع إعادة تشغيله بنفسه.`, () => backendPost(`${base}/participants/mute`, { identity: p.identity, trackSid: mic.sid }))}>
                                  <MicOff size={14} aria-hidden /> كتم
                                </button>
                              ) : null}
                              {!protectedRole ? (
                                <button type="button" className="live-chip" onClick={() => act(`إخراج ${p.name}؟ يمكنه الدخول مجدداً ما لم يُوقف.`, () => backendPost(`${base}/participants/remove`, { identity: p.identity }))}>
                                  <UserMinus size={14} aria-hidden /> إخراج
                                </button>
                              ) : null}
                              {!protectedRole && p.role !== "moderator" ? (
                                <button type="button" className="live-chip live-chip--danger" onClick={() => act(`إيقاف وصول ${p.name}؟ ستُدوَّر الغرفة ويعاد اتصال الآخرين تلقائياً.`, () => block(p.identity))}>
                                  <ShieldBan size={14} aria-hidden /> إيقاف
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="live-muted">{data.state === "RUNNING" ? "لا أحد متصل في آخر تحقق." : "الغرفة غير مباشرة."}</p>
              )}
            </section>

            {data.incidents.length ? (
              <section className="live-section live-incidents" aria-labelledby="incidents-title">
                <h2 id="incidents-title"><WifiOff size={18} aria-hidden /> انقطاعات جماعية</h2>
                <ul className="live-incident-list">
                  {data.incidents.map((incident) => (
                    <li key={incident.startedAt} className="live-incident">
                      <p className="live-incident__head">
                        <strong>{fmtTime(incident.startedAt)}</strong>
                        {" — "}انقطع {incident.dropped} مشاركين خلال {seconds(incident.startedAt, incident.endedAt)}
                        {incident.recoveredAt ? `، وعاد ${incident.rejoined} منهم بحلول ${fmtTime(incident.recoveredAt)}` : ""}.
                      </p>
                      <p className="live-muted">
                        {incident.platformActions.length
                          ? `تزامن مع إجراء من المنصة: ${incident.platformActions.map((a) => AUDIT_LABELS[a] ?? a).join("، ")}.`
                          : incident.hostStayed
                            ? "لم تُسجَّل أي إجراءات من المنصة (إخراج، إيقاف، تدوير) في هذه الدقيقة، وبقي المضيف متصلاً — فالانقطاع في اتصال المشاركين بخادم البث لا في الغرفة نفسها."
                            : "لم تُسجَّل أي إجراءات من المنصة (إخراج، إيقاف، تدوير) في هذه الدقيقة."}
                      </p>
                      <p className="live-muted live-incident__names">{incident.names.join("، ")}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <div className="live-two">
              <section className="live-section">
                <h2>سجل الحضور</h2>
                <ol className="live-timeline">
                  {data.presence.slice(0, 60).map((row, index) => (
                    <li key={`${row.identity}-${row.joinedAt}-${index}`}>
                      <strong>{row.name}</strong> <span className="live-muted">({ROLE_LABELS[row.role] ?? row.role})</span>
                      <span>{fmt(row.joinedAt, false)} → {row.leftAt ? fmt(row.leftAt, false) : "متصل"}</span>
                      {row.reconnects ? <span className="live-muted"> · {row.reconnects} إعادة اتصال</span> : null}
                    </li>
                  ))}
                  {!data.presence.length ? <li className="live-muted">لا حضور مسجّل.</li> : null}
                </ol>
              </section>
              <section className="live-section">
                <h2>سجل الإجراءات</h2>
                <ol className="live-timeline">
                  {data.audit.map((row) => (
                    <li key={row.id}>
                      <strong>{AUDIT_LABELS[row.action] ?? row.action}</strong>
                      <span className="live-muted"> · {row.actorName} · {fmt(row.createdAt)}</span>
                      {row.targetIdentity ? <span className="live-muted"> · {data.presence.find((p) => p.identity === row.targetIdentity)?.name ?? "مشارك"}</span> : null}
                    </li>
                  ))}
                  {!data.audit.length ? <li className="live-muted">لا إجراءات.</li> : null}
                </ol>
              </section>
            </div>

            <section className="live-section">
              <h2>سجل الاتصال <span className="live-muted">(كما أبلغت متصفحات المشاركين)</span></h2>
              {data.connection.length ? (
                <ol className="live-timeline">
                  {data.connection.slice(0, 80).map((row) => (
                    <li key={row.id}>
                      <strong>{row.name}</strong> <span className="live-muted">({ROLE_LABELS[row.role ?? ""] ?? row.role ?? "مشارك"})</span>
                      <span> · {CONNECTION_LABELS[row.event] ?? row.event}</span>
                      {row.reason ? <span className="live-muted"> · {disconnectReason(row.reason)}</span> : null}
                      {row.downMs != null ? <span className="live-muted"> · بعد انقطاع {Math.round(row.downMs / 1000)} ث</span> : null}
                      {row.online === false ? <span className="live-muted"> · الجهاز بلا إنترنت</span> : null}
                      <span className="live-muted"> · {fmtTime(row.createdAt)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="live-muted">لم يُبلغ أي متصفح عن انقطاع.</p>
              )}
            </section>
          </>
        ) : !error ? (
          <p className="live-muted" role="status">جارٍ التحميل…</p>
        ) : null}

        <Modal
          open={!!confirm}
          title="تأكيد الإجراء"
          onClose={() => setConfirm(null)}
          footer={
            <div className="live-actions">
              <button type="button" className="live-btn live-btn--ghost" onClick={() => setConfirm(null)}>إلغاء</button>
              <button type="button" className="live-btn live-btn--danger" onClick={() => void execute()}>تأكيد</button>
            </div>
          }
        >
          <p>{confirm?.text}</p>
        </Modal>
      </div>
    </Container>
  );
}
