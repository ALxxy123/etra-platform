import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, Copy, Link2, Play, ShieldBan, ShieldCheck, Trash2, UserPlus, Video, X } from "lucide-react";
import { Container } from "../../../components/Container/Container";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import { Badge } from "../../../components/Badge/Badge";
import { Modal } from "../../../components/Modal/Modal";
import { backendDelete, backendErrorMessage, backendPost } from "../../../lib/backendClient";
import type { RoomStatus } from "../../../lib/liveClassroom";
import { END_REASONS, UserPicker, copyText, duration, fmt, meetingRoomUrl, usePolling, type Candidate } from "./liveAdminShared";
import "./admin-live.css";

const SEAT_STATUS: Record<string, { label: string; tone: "success" | "info" | "gray" | "warning" | "error" }> = {
  INVITED: { label: "مدعو", tone: "info" },
  PENDING: { label: "بالانتظار", tone: "warning" },
  ADMITTED: { label: "مقبول", tone: "success" },
  REJECTED: { label: "مرفوض", tone: "gray" },
  BLOCKED: { label: "موقوف", tone: "error" },
};
const SEAT_ROLE: Record<string, string> = { HOST: "مضيف", COHOST: "مضيف مشارك", PARTICIPANT: "مشارك", GUEST: "ضيف", MODERATOR: "إدارة" };

export function AdminMeetingDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const base = `/live-meetings/${id}`;
  const { data, error, refresh, setData } = usePolling<RoomStatus>(base, 8_000);
  const [message, setMessage] = useState(
    search.get("startFailed") === "1" ? "أُنشئ الاجتماع لكن تعذّر فتح الغرفة الآن (قد يكون حدّ الغرف المتزامنة ممتلئاً). جرّب «بدء والدخول» بعد قليل." : "",
  );
  const [roomCopied, setRoomCopied] = useState(false);
  const [starting, setStarting] = useState(false);

  async function startAndEnter() {
    setMessage("");
    setStarting(true);
    try {
      await backendPost(`${base}/start`, {});
      navigate(`/meet/${id}`);
    } catch (failure) {
      setMessage(backendErrorMessage(failure, "تعذّر بدء الاجتماع"));
    } finally {
      setStarting(false);
    }
  }
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const [linkForm, setLinkForm] = useState({ label: "", hours: 24, maxUses: "", guests: false });
  const [invitees, setInvitees] = useState<Candidate[]>([]);
  const [cohost, setCohost] = useState(false);
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<unknown> } | null>(null);

  async function run(work: () => Promise<unknown>, done: string) {
    setMessage("");
    try {
      const result = await work();
      if (result && typeof result === "object" && "state" in result) setData(result as RoomStatus);
      else refresh();
      setMessage(done);
    } catch (failure) {
      setMessage(backendErrorMessage(failure, "تعذّر تنفيذ الإجراء"));
    }
  }

  async function createLink() {
    setMessage("");
    try {
      const result = await backendPost<{ token: string; path: string }>(`${base}/links`, {
        ...(linkForm.label.trim() ? { label: linkForm.label.trim() } : {}),
        expiresInHours: linkForm.hours,
        ...(linkForm.maxUses ? { maxUses: Number(linkForm.maxUses) } : {}),
        allowGuests: linkForm.guests,
      });
      setLink({ url: `${window.location.origin}${result.path}`, copied: false });
      refresh();
    } catch (failure) {
      setMessage(backendErrorMessage(failure, "تعذّر إنشاء الرابط"));
    }
  }

  const ended = data?.state === "ENDED" || data?.state === "CANCELLED";
  return (
    <Container>
      <div className="live-admin" dir="rtl">
        <Link className="live-back" to="/admin/meetings"><ArrowRight size={16} aria-hidden /> الاجتماعات</Link>
        {error ? <p className="live-error" role="alert">{error}</p> : null}
        {data ? (
          <>
            <PageHeader
              title={data.title}
              subtitle={`المضيف: ${data.hostName ?? "—"} · ${fmt(data.startAt)}${data.endAt ? ` — ${fmt(data.endAt, false)}` : ""}`}
              meta={
                <span className="live-actions">
                  <Badge tone={data.state === "RUNNING" ? "success" : data.state === "WAITING" ? "info" : "gray"}>
                    {data.state === "RUNNING" ? "مباشر" : data.state === "WAITING" ? "مجدول" : data.state === "CANCELLED" ? "ملغى" : "منتهٍ"}
                  </Badge>
                  {data.endReason ? <Badge tone="gray">{END_REASONS[data.endReason] ?? data.endReason}</Badge> : null}
                  {data.allowGuests ? <Badge tone="warning">يقبل ضيوفاً</Badge> : null}
                  {data.lobbyEnabled ? <Badge tone="info">غرفة انتظار</Badge> : null}
                </span>
              }
              actions={
                <div className="live-actions">
                  {data.state === "WAITING" ? (
                    <button type="button" className="live-btn live-btn--primary" disabled={starting} onClick={() => void startAndEnter()}>
                      <Play size={16} aria-hidden /> {starting ? "جارٍ الفتح…" : "بدء والدخول"}
                    </button>
                  ) : null}
                  {data.state === "RUNNING" ? <Link className="live-btn live-btn--primary" to={`/meet/${id}`}><Video size={16} aria-hidden /> انضمام</Link> : null}
                  {data.state === "WAITING" ? <Link className="live-btn live-btn--ghost" to={`/meet/${id}`}><Video size={16} aria-hidden /> فتح الغرفة</Link> : null}
                  {!ended ? (
                    <button
                      type="button"
                      className="live-btn live-btn--ghost"
                      title="لحسابات إترا المدعوّة. لغيرهم أنشئ رابط دعوة أدناه."
                      onClick={() =>
                        void copyText(meetingRoomUrl(id)).then((ok) => {
                          if (!ok) return setMessage("تعذّر النسخ تلقائياً؛ انسخ الرابط من شريط العنوان في الغرفة.");
                          setRoomCopied(true);
                          setTimeout(() => setRoomCopied(false), 1800);
                        })
                      }
                    >
                      {roomCopied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {roomCopied ? "نُسخ" : "نسخ رابط الغرفة"}
                    </button>
                  ) : null}
                  {!ended ? (
                    <button
                      type="button"
                      className="live-btn live-btn--danger"
                      onClick={() =>
                        setConfirm({
                          text: data.state === "RUNNING" ? "إنهاء الاجتماع لجميع المشاركين؟ تُلغى كل روابط الدعوة." : "إلغاء الاجتماع المجدول؟ تُلغى كل روابط الدعوة.",
                          run: () => backendPost(`${base}/end`, {}),
                        })
                      }
                    >
                      {data.state === "RUNNING" ? "إنهاء للجميع" : "إلغاء الاجتماع"}
                    </button>
                  ) : null}
                  <Link className="live-btn live-btn--ghost" to={`/admin/live/meeting/${id}`}>السجل والمراقبة</Link>
                </div>
              }
            />
            {data.description ? <p className="live-muted">{data.description}</p> : null}
            {message ? <p className="live-note" role="status">{message}</p> : null}

            <dl className="live-facts live-facts--wide live-facts--meeting" aria-label="ملخص الاجتماع">
              <div><dt>المضيف</dt><dd>{data.hostName ?? "—"}</dd></div>
              <div><dt>الموعد</dt><dd>{fmt(data.startAt)}</dd></div>
              <div><dt>المدة المحددة</dt><dd>{data.endAt ? duration(data.startAt, data.endAt) : "مفتوحة"}</dd></div>
              <div><dt>المقاعد</dt><dd>{(data.seats?.length ?? 0).toLocaleString("ar-SA")}{data.maxParticipants ? ` من ${data.maxParticipants.toLocaleString("ar-SA")}` : ""}</dd></div>
              <div><dt>بالانتظار</dt><dd>{(data.seats ?? []).filter((s) => s.status === "PENDING").length.toLocaleString("ar-SA")}</dd></div>
              <div><dt>روابط فعّالة</dt><dd>{(data.invites ?? []).filter((i) => i.active).length.toLocaleString("ar-SA")}</dd></div>
            </dl>

            <div className="live-two">
              <section className="live-section" aria-labelledby="links-title">
                <h2 id="links-title"><Link2 size={18} aria-hidden /> روابط الدعوة</h2>
                <p className="live-muted">الرابط يمنح مقعد مشارك أو طلب انتظار فقط — لا يمنح صلاحية مضيف أو إدارة مهما أُعيد إرساله. يُخزَّن بصمةً مشفّرة ويظهر نصه مرة واحدة.</p>
                {!ended ? (
                  <form className="live-inline-form" onSubmit={(e) => { e.preventDefault(); void createLink(); }}>
                    <label className="live-field"><span>وصف (اختياري)</span><input value={linkForm.label} maxLength={80} onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })} placeholder="مثال: فريق الشريك" /></label>
                    <label className="live-field"><span>الصلاحية</span>
                      <select value={linkForm.hours} onChange={(e) => setLinkForm({ ...linkForm, hours: Number(e.target.value) })}>
                        <option value={1}>ساعة</option><option value={6}>٦ ساعات</option><option value={24}>يوم</option><option value={72}>٣ أيام</option><option value={168}>أسبوع</option>
                      </select>
                    </label>
                    <label className="live-field"><span>أقصى استخدام</span><input type="number" min={1} max={200} value={linkForm.maxUses} onChange={(e) => setLinkForm({ ...linkForm, maxUses: e.target.value })} placeholder="بلا حد" /></label>
                    {data.allowGuests ? (
                      <label className="live-check"><input type="checkbox" checked={linkForm.guests} onChange={(e) => setLinkForm({ ...linkForm, guests: e.target.checked })} /> يقبل ضيوفاً بلا حساب (ينتظرون موافقتك دائماً)</label>
                    ) : null}
                    <button type="submit" className="live-btn live-btn--primary">إنشاء رابط</button>
                  </form>
                ) : null}
                {link ? (
                  <div className="live-secret" role="status">
                    <p><strong>انسخ الرابط الآن — لن يظهر مرة أخرى.</strong></p>
                    <code dir="ltr">{link.url}</code>
                    <button
                      type="button"
                      className="live-btn live-btn--ghost"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(link.url)
                          .then(() => setLink({ ...link, copied: true }))
                          .catch(() => setMessage("تعذّر النسخ تلقائياً؛ انسخ الرابط يدوياً."))
                      }
                    >
                      {link.copied ? <><Check size={16} aria-hidden /> نُسخ</> : <><Copy size={16} aria-hidden /> نسخ الرابط</>}
                    </button>
                    <button type="button" className="live-chip" onClick={() => setLink(null)} aria-label="إخفاء"><X size={14} aria-hidden /></button>
                  </div>
                ) : null}
                <ul className="live-list">
                  {(data.invites ?? []).map((invite) => (
                    <li key={invite.id} className={invite.active ? "" : "live-list--inactive"}>
                      <span>
                        <strong>{invite.label || "رابط دعوة"}</strong>
                        <span className="live-muted"> · ينتهي {fmt(invite.expiresAt)} · استُخدم {invite.useCount}{invite.maxUses ? `/${invite.maxUses}` : ""}{invite.allowGuests ? " · ضيوف" : ""}</span>
                        {invite.revokedAt ? <Badge tone="gray">ملغى</Badge> : !invite.active ? <Badge tone="gray">منتهٍ</Badge> : null}
                      </span>
                      {invite.active ? (
                        <button type="button" className="live-chip live-chip--danger" onClick={() => setConfirm({ text: "إلغاء هذا الرابط؟ لن يقبل أي دخول جديد. من دخل به فعلاً يبقى حتى توقفه.", run: () => backendDelete(`${base}/links/${invite.id}`) })}>
                          <Trash2 size={14} aria-hidden /> إلغاء
                        </button>
                      ) : null}
                    </li>
                  ))}
                  {!data.invites?.length ? <li className="live-muted">لا روابط بعد.</li> : null}
                </ul>
              </section>

              <section className="live-section" aria-labelledby="invite-title">
                <h2 id="invite-title"><UserPlus size={18} aria-hidden /> دعوة حسابات إترا</h2>
                {!ended ? (
                  <>
                    <UserPicker label="أضف مدعوين" selected={invitees} onChange={setInvitees} />
                    <label className="live-check"><input type="checkbox" checked={cohost} onChange={(e) => setCohost(e.target.checked)} /> بصفة مضيف مشارك (يدير المشاركين)</label>
                    <button
                      type="button"
                      className="live-btn live-btn--primary"
                      disabled={!invitees.length}
                      onClick={() =>
                        void run(async () => {
                          const result = await backendPost<RoomStatus>(`${base}/invitees`, { userIds: invitees.map((u) => u.id), role: cohost ? "COHOST" : "PARTICIPANT" });
                          setInvitees([]);
                          return result;
                        }, "أُضيف المدعوون")
                      }
                    >
                      دعوة
                    </button>
                  </>
                ) : null}
              </section>
            </div>

            <section className="live-section" aria-labelledby="seats-title">
              <h2 id="seats-title">المقاعد ({data.seats?.length ?? 0})</h2>
              <div className="live-table-wrap">
                <table className="live-table">
                  <thead><tr><th>الاسم</th><th>الصفة</th><th>الحالة</th><th>أُضيف</th><th>إجراءات</th></tr></thead>
                  <tbody>
                    {(data.seats ?? []).map((seat) => (
                      <tr key={seat.id}>
                        <td>{seat.name} {seat.email ? <span className="live-muted" dir="ltr">{seat.email}</span> : null}</td>
                        <td>{SEAT_ROLE[seat.role] ?? seat.role}</td>
                        <td><Badge tone={SEAT_STATUS[seat.status]?.tone ?? "gray"}>{SEAT_STATUS[seat.status]?.label ?? seat.status}</Badge></td>
                        <td>{fmt(seat.createdAt)}</td>
                        <td className="live-row-actions">
                          {seat.status === "PENDING" ? (
                            <>
                              <button type="button" className="live-chip live-chip--ok" onClick={() => void run(() => backendPost(`${base}/seats/${seat.id}/decision`, { decision: "ADMIT" }), "تم القبول")}><Check size={14} aria-hidden /> قبول</button>
                              <button type="button" className="live-chip" onClick={() => void run(() => backendPost(`${base}/seats/${seat.id}/decision`, { decision: "REJECT" }), "تم الرفض")}><X size={14} aria-hidden /> رفض</button>
                            </>
                          ) : null}
                          {seat.role !== "HOST" && seat.status !== "BLOCKED" ? (
                            <button type="button" className="live-chip live-chip--danger" onClick={() => setConfirm({ text: `إيقاف ${seat.name}؟ إن كان قد دخل فستُدوَّر الغرفة ويعاد اتصال الآخرين تلقائياً.`, run: () => backendPost(`${base}/seats/${seat.id}/block`, {}) })}>
                              <ShieldBan size={14} aria-hidden /> إيقاف
                            </button>
                          ) : null}
                          {seat.status === "BLOCKED" ? (
                            <button type="button" className="live-chip live-chip--ok" onClick={() => void run(() => backendDelete(`${base}/seats/${seat.id}/block`), "رُفع الإيقاف")}><ShieldCheck size={14} aria-hidden /> رفع الإيقاف</button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                    {!data.seats?.length ? <tr><td colSpan={5} className="live-muted">لا مقاعد بعد.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : !error ? (
          <p className="live-muted" role="status">جارٍ التحميل…</p>
        ) : null}

        <Modal
          open={!!confirm}
          title="تأكيد"
          onClose={() => setConfirm(null)}
          footer={
            <div className="live-actions">
              <button type="button" className="live-btn live-btn--ghost" onClick={() => setConfirm(null)}>إلغاء</button>
              <button type="button" className="live-btn live-btn--danger" onClick={() => { const c = confirm; setConfirm(null); if (c) void run(c.run, "تم"); }}>تأكيد</button>
            </div>
          }
        >
          <p>{confirm?.text}</p>
        </Modal>
      </div>
    </Container>
  );
}
