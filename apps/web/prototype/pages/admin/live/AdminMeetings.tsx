import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarPlus, Plus, Search, Video } from "lucide-react";
import { Container } from "../../../components/Container/Container";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import { Badge } from "../../../components/Badge/Badge";
import { backendErrorMessage, backendPost } from "../../../lib/backendClient";
import type { RoomStatus } from "../../../lib/liveClassroom";
import { END_REASONS, UserPicker, fmt, usePolling, type Candidate } from "./liveAdminShared";
import type { Overview } from "./AdminLiveCenter";
import "./admin-live.css";

type MeetingRow = {
  id: string;
  title: string;
  hostName: string;
  state: "WAITING" | "RUNNING" | "ENDED" | "CANCELLED";
  startAt: string;
  endAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  seats: number;
  allowGuests: boolean;
};

const STATE: Record<MeetingRow["state"], { label: string; tone: "success" | "info" | "gray" | "warning" }> = {
  WAITING: { label: "مجدول", tone: "info" },
  RUNNING: { label: "مباشر", tone: "success" },
  ENDED: { label: "منتهٍ", tone: "gray" },
  CANCELLED: { label: "ملغى", tone: "warning" },
};

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function CreateMeeting({ guestsEnabled, onCreated }: { guestsEnabled: boolean; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [instant, setInstant] = useState(true);
  const [startsAt, setStartsAt] = useState(toLocalInput(new Date(Date.now() + 3_600_000)));
  const [endsAt, setEndsAt] = useState("");
  const [host, setHost] = useState<Candidate[]>([]);
  const [invitees, setInvitees] = useState<Candidate[]>([]);
  const [allowGuests, setAllowGuests] = useState(false);
  const [lobby, setLobby] = useState(true);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!host[0]) return setError("اختر مضيفاً للاجتماع.");
    setBusy(true);
    try {
      const start = instant ? undefined : new Date(startsAt).toISOString();
      const created = await backendPost<RoomStatus>("/live-meetings", {
        title,
        ...(description.trim() ? { description } : {}),
        hostId: host[0].id,
        ...(start ? { startsAt: start } : {}),
        ...(endsAt ? { endsAt: new Date(endsAt).toISOString() } : {}),
        inviteeIds: invitees.map((u) => u.id),
        allowGuests,
        lobbyEnabled: lobby,
        participantsCanShare: share,
      });
      if (created.id) onCreated(created.id);
    } catch (failure) {
      setError(backendErrorMessage(failure, "تعذّر إنشاء الاجتماع"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="live-form"
      aria-label="إنشاء اجتماع"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2><CalendarPlus size={18} aria-hidden /> اجتماع جديد</h2>
      <label className="live-field">
        <span>العنوان</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required placeholder="مثال: مقابلة مرشد — مسار الأمن السيبراني" />
      </label>
      <label className="live-field">
        <span>الوصف (اختياري)</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={2} />
      </label>
      <fieldset className="live-fieldset">
        <legend>الموعد</legend>
        <label className="live-check"><input type="radio" checked={instant} onChange={() => setInstant(true)} /> فوري (الآن)</label>
        <label className="live-check"><input type="radio" checked={!instant} onChange={() => setInstant(false)} /> مجدول</label>
        {!instant ? (
          <label className="live-field">
            <span>يبدأ</span>
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
          </label>
        ) : null}
        <label className="live-field">
          <span>ينتهي (اختياري — الحد الأقصى ١٢ ساعة)</span>
          <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
      </fieldset>
      <UserPicker
        label="المضيف"
        selected={host}
        onChange={(next) => {
          setHost(next);
          setInvitees((list) => list.filter((u) => !next.some((h) => h.id === u.id)));
        }}
        single
      />
      <UserPicker label="المدعوون (يدخلون مباشرة بلا انتظار)" selected={invitees} onChange={setInvitees} exclude={host.map((u) => u.id)} />
      <fieldset className="live-fieldset">
        <legend>سياسة الدخول</legend>
        <label className="live-check"><input type="checkbox" checked={lobby} onChange={(e) => setLobby(e.target.checked)} /> غرفة انتظار لحاملي الرابط غير المدعوين (موصى به)</label>
        <label className={`live-check ${guestsEnabled ? "" : "live-check--disabled"}`}>
          <input type="checkbox" checked={allowGuests} disabled={!guestsEnabled} onChange={(e) => setAllowGuests(e.target.checked)} /> السماح بضيوف بلا حساب إترا عبر روابط مخصّصة
          {!guestsEnabled ? <span className="live-muted"> (معطّل على مستوى المنصة)</span> : null}
        </label>
        <label className="live-check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> السماح للمشاركين بمشاركة الشاشة</label>
      </fieldset>
      {error ? <p className="live-error" role="alert">{error}</p> : null}
      <button type="submit" className="live-btn live-btn--primary" disabled={busy || title.trim().length < 3}>
        <Plus size={16} aria-hidden /> {busy ? "جارٍ الإنشاء…" : "إنشاء الاجتماع"}
      </button>
    </form>
  );
}

export function AdminMeetings() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const path = `/live-meetings?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) })}`;
  const { data, error, loading } = usePolling<MeetingRow[]>(path, 20_000);
  const { data: overview } = usePolling<Overview>("/live-admin/overview", 0);
  const creating = params.get("new") === "1";

  return (
    <Container>
      <div className="live-admin" dir="rtl">
        <PageHeader
          title="الاجتماعات والغرف"
          subtitle="غرف مستقلة عن المعسكرات للاجتماعات الداخلية والمقابلات والشراكات. لا تتطلب جلسة أو تسجيلاً وهمياً."
          actions={
            <button type="button" className="live-btn live-btn--primary" onClick={() => setParams(creating ? {} : { new: "1" })}>
              <Plus size={16} aria-hidden /> {creating ? "إخفاء النموذج" : "اجتماع جديد"}
            </button>
          }
        />
        {creating ? <CreateMeeting guestsEnabled={overview?.limits.guestsEnabled ?? false} onCreated={(id) => navigate(`/admin/meetings/${id}`)} /> : null}

        <div className="live-toolbar">
          <label className="live-search">
            <Search size={16} aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بعنوان الاجتماع" aria-label="بحث" />
          </label>
          <select className="live-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="الحالة">
            <option value="">كل الحالات</option>
            <option value="SCHEDULED">مجدولة</option>
            <option value="RUNNING">مباشرة</option>
            <option value="ENDED">منتهية</option>
            <option value="CANCELLED">ملغاة</option>
          </select>
        </div>
        {error ? <p className="live-error" role="alert">{error}</p> : null}
        {loading && !data ? <p className="live-muted" role="status">جارٍ التحميل…</p> : null}
        {data && data.length ? (
          <div className="live-table-wrap">
            <table className="live-table">
              <thead><tr><th>العنوان</th><th>الحالة</th><th>المضيف</th><th>الموعد</th><th>المقاعد</th><th>الضيوف</th><th></th></tr></thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.id}>
                    <td><Link to={`/admin/meetings/${m.id}`}>{m.title}</Link></td>
                    <td><Badge tone={STATE[m.state].tone}>{STATE[m.state].label}</Badge> {m.endReason && m.state !== "RUNNING" ? <span className="live-muted">{END_REASONS[m.endReason] ?? ""}</span> : null}</td>
                    <td>{m.hostName}</td>
                    <td>{fmt(m.startAt)}</td>
                    <td>{m.seats}</td>
                    <td>{m.allowGuests ? "مسموح" : "لا"}</td>
                    <td className="live-row-actions">
                      {m.state === "RUNNING" || m.state === "WAITING" ? <Link className="live-chip" to={`/meet/${m.id}`}><Video size={14} aria-hidden /> {m.state === "RUNNING" ? "انضمام" : "فتح"}</Link> : null}
                      <Link className="live-chip" to={`/admin/meetings/${m.id}`}>إدارة</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : data ? (
          <div className="live-empty"><Video size={28} aria-hidden /><p>لا اجتماعات {q || status ? "تطابق البحث" : "بعد. أنشئ أول اجتماع من الزر أعلاه."}</p></div>
        ) : null}
      </div>
    </Container>
  );
}
