import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronDown,
  Copy,
  Crown,
  DoorOpen,
  Link2,
  MonitorUp,
  Radio,
  Search,
  Settings2,
  UserRoundCog,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { Container } from "../../../components/Container/Container";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import { Badge } from "../../../components/Badge/Badge";
import { backendErrorMessage, backendPost } from "../../../lib/backendClient";
import type { RoomStatus } from "../../../lib/liveClassroom";
import {
  END_REASONS,
  UserPicker,
  copyText,
  fmt,
  useInstantMeeting,
  usePolling,
  type Candidate,
} from "./liveAdminShared";
import type { Overview } from "./AdminLiveCenter";
import { absoluteLink, fetchShareLink } from "../../../lib/meetingShare";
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

/** Minutes; `null` = open-ended (the server still caps a meeting at 12 hours). */
const DURATIONS: Array<{ minutes: number | null; label: string }> = [
  { minutes: 30, label: "٣٠ دقيقة" },
  { minutes: 45, label: "٤٥ دقيقة" },
  { minutes: 60, label: "ساعة" },
  { minutes: 90, label: "ساعة ونصف" },
  { minutes: 120, label: "ساعتان" },
  { minutes: null, label: "بلا حد" },
];

const TABS = [
  { key: "", label: "الكل" },
  { key: "RUNNING", label: "مباشرة الآن" },
  { key: "SCHEDULED", label: "القادمة" },
  { key: "ENDED", label: "المنتهية" },
  { key: "CANCELLED", label: "الملغاة" },
] as const;

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The next quarter hour at least 30 minutes away — a sensible default slot. */
function defaultSlot() {
  const date = new Date(Date.now() + 30 * 60_000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  return date;
}

function Toggle({ checked, onChange, disabled, title, body, icon }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; title: string; body: string; icon: ReactNode }) {
  return (
    <label className={`live-toggle ${checked ? "live-toggle--on" : ""} ${disabled ? "live-toggle--disabled" : ""}`}>
      <span className="live-toggle__icon" aria-hidden>{icon}</span>
      <span className="live-toggle__text">
        <strong>{title}</strong>
        <span>{body}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="live-switch" aria-hidden />
    </label>
  );
}

/** Instant path: one optional field and one button. */
function QuickStart({ onSchedule }: { onSchedule: () => void }) {
  const [title, setTitle] = useState("");
  const { startNow, busy, error } = useInstantMeeting();
  return (
    <section className="live-quick" aria-labelledby="quick-title">
      <div className="live-quick__intro">
        <span className="live-quick__badge"><Zap size={16} aria-hidden /> فوري</span>
        <h2 id="quick-title">ابدأ اجتماعاً الآن</h2>
        <p>أنت المضيف، وغرفة الانتظار مفعّلة. ادعُ من تريد من داخل الغرفة أو من صفحة الاجتماع.</p>
      </div>
      <form
        className="live-quick__form"
        onSubmit={(event) => {
          event.preventDefault();
          void startNow({ title });
        }}
      >
        <label className="live-field">
          <span>العنوان (اختياري)</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="مثال: متابعة أسبوعية مع الفريق" />
        </label>
        <div className="live-quick__actions">
          <button type="submit" className="live-btn live-btn--primary live-btn--lg" disabled={busy}>
            <Video size={18} aria-hidden /> {busy ? "جارٍ فتح الغرفة…" : "ابدأ الآن"}
          </button>
          <button type="button" className="live-btn live-btn--ghost live-btn--lg" onClick={onSchedule}>
            <CalendarPlus size={18} aria-hidden /> جدولة لموعد لاحق
          </button>
        </div>
        {error ? <p className="live-error" role="alert">{error}</p> : null}
      </form>
    </section>
  );
}

function CreateMeeting({ guestsEnabled, onClose }: { guestsEnabled: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const instant = useInstantMeeting();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [when, setWhen] = useState<"now" | "later">("later");
  const [startsAt, setStartsAt] = useState(toLocalInput(defaultSlot()));
  const [minutes, setMinutes] = useState<number | null>(60);
  const [hostMode, setHostMode] = useState<"me" | "other">("me");
  const [host, setHost] = useState<Candidate[]>([]);
  const [invitees, setInvitees] = useState<Candidate[]>([]);
  // "Anyone with the link" by default when the platform allows guests; they still wait in the lobby.
  const [allowGuests, setAllowGuests] = useState(guestsEnabled);
  const guestsTouched = useRef(false);
  useEffect(() => {
    if (!guestsTouched.current) setAllowGuests(guestsEnabled);
  }, [guestsEnabled]);
  const [lobby, setLobby] = useState(true);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = when === "now" ? new Date() : new Date(startsAt);
  const end = minutes ? new Date(start.getTime() + minutes * 60_000) : null;
  const otherHost = hostMode === "other" ? host[0] : undefined;
  const ready = title.trim().length >= 3 && (hostMode === "me" || !!otherHost) && (when === "now" || !Number.isNaN(start.getTime()));

  async function submit() {
    setError("");
    if (hostMode === "other" && !otherHost) return setError("اختر المضيف، أو اجعل نفسك المضيف.");
    // Instant + I host = create, start and enter in one go.
    if (when === "now" && hostMode === "me") {
      return instant.startNow({
        title,
        description,
        inviteeIds: invitees.map((u) => u.id),
        ...(end ? { endsAt: end.toISOString() } : {}),
        allowGuests,
        lobbyEnabled: lobby,
        participantsCanShare: share,
      });
    }
    setBusy(true);
    try {
      const created = await backendPost<RoomStatus>("/live-meetings", {
        title,
        ...(description.trim() ? { description } : {}),
        ...(otherHost ? { hostId: otherHost.id } : {}),
        ...(when === "later" ? { startsAt: start.toISOString() } : {}),
        ...(end ? { endsAt: end.toISOString() } : {}),
        inviteeIds: invitees.map((u) => u.id),
        allowGuests,
        lobbyEnabled: lobby,
        participantsCanShare: share,
      });
      if (created.id) navigate(`/admin/meetings/${created.id}`);
    } catch (failure) {
      setError(backendErrorMessage(failure, "تعذّر إنشاء الاجتماع"));
    } finally {
      setBusy(false);
    }
  }

  const working = busy || instant.busy;
  const enterNow = when === "now" && hostMode === "me";
  return (
    <form
      className="live-compose"
      aria-label="إنشاء اجتماع"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header className="live-compose__head">
        <h2><CalendarPlus size={20} aria-hidden /> اجتماع جديد</h2>
        <button type="button" className="live-btn live-btn--ghost" onClick={onClose}>إغلاق</button>
      </header>

      <div className="live-compose__grid">
        <div className="live-compose__main">
          <section className="live-step">
            <h3><span className="live-step__n">١</span> التفاصيل</h3>
            <label className="live-field">
              <span>العنوان</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required placeholder="مثال: مقابلة مرشد — مسار الأمن السيبراني" />
            </label>
            <label className="live-field">
              <span>الوصف (اختياري)</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={2} placeholder="جدول الأعمال أو ما يحتاج المشاركون معرفته" />
            </label>
          </section>

          <section className="live-step">
            <h3><span className="live-step__n">٢</span> الموعد والمدة</h3>
            <div className="live-segment" role="radiogroup" aria-label="الموعد">
              <button type="button" role="radio" aria-checked={when === "now"} onClick={() => setWhen("now")}><Zap size={16} aria-hidden /> الآن</button>
              <button type="button" role="radio" aria-checked={when === "later"} onClick={() => setWhen("later")}><CalendarClock size={16} aria-hidden /> موعد لاحق</button>
            </div>
            {when === "later" ? (
              <label className="live-field">
                <span>يبدأ (بتوقيت جهازك)</span>
                <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
              </label>
            ) : null}
            <div className="live-field">
              <span>المدة</span>
              <div className="live-pills" role="radiogroup" aria-label="المدة">
                {DURATIONS.map((option) => (
                  <button key={option.label} type="button" role="radio" aria-checked={minutes === option.minutes} className="live-pill" onClick={() => setMinutes(option.minutes)}>
                    {option.label}
                  </button>
                ))}
              </div>
              <span className="live-muted">
                {end ? `ينتهي تلقائياً ${fmt(end.toISOString(), when === "later")}` : "يبقى مفتوحاً حتى تنهيه (بحد أقصى ١٢ ساعة)."}
              </span>
            </div>
          </section>

          <section className="live-step">
            <h3><span className="live-step__n">٣</span> المضيف والمدعوون</h3>
            <div className="live-segment" role="radiogroup" aria-label="المضيف">
              <button type="button" role="radio" aria-checked={hostMode === "me"} onClick={() => setHostMode("me")}><Crown size={16} aria-hidden /> أنا المضيف</button>
              <button type="button" role="radio" aria-checked={hostMode === "other"} onClick={() => setHostMode("other")}><UserRoundCog size={16} aria-hidden /> مضيف آخر</button>
            </div>
            {hostMode === "other" ? (
              <UserPicker
                label="المضيف"
                hint="يدير الاجتماع ويقبل الطلبات. تبقى أنت قادراً على الإدارة بصفتك من الإدارة."
                selected={host}
                onChange={(next) => {
                  setHost(next);
                  setInvitees((list) => list.filter((u) => !next.some((h) => h.id === u.id)));
                }}
                single
              />
            ) : null}
            <UserPicker
              label="المدعوون (اختياري)"
              hint="حسابات إترا المدعوّة تدخل مباشرة بلا انتظار. يمكنك الإضافة لاحقاً أو إنشاء رابط دعوة."
              selected={invitees}
              onChange={setInvitees}
              exclude={host.map((u) => u.id)}
            />
          </section>

          <details className="live-step live-step--advanced">
            <summary><Settings2 size={16} aria-hidden /> خيارات الدخول والمشاركة <ChevronDown size={16} aria-hidden className="live-step__chev" /></summary>
            <div className="live-toggles">
              <Toggle checked={lobby} onChange={setLobby} icon={<DoorOpen size={18} />} title="غرفة انتظار" body="من يدخل برابط وهو غير مدعو ينتظر موافقتك. موصى به." />
              <Toggle checked={share} onChange={setShare} icon={<MonitorUp size={18} />} title="مشاركة الشاشة للمشاركين" body="بدونه تبقى المشاركة للمضيف ومن يديرون الاجتماع." />
              <Toggle
                checked={allowGuests}
                onChange={(next) => {
                  guestsTouched.current = true;
                  setAllowGuests(next);
                }}
                disabled={!guestsEnabled}
                icon={<Link2 size={18} />}
                title="ضيوف بلا حساب إترا"
                body={guestsEnabled ? "عبر روابط مخصّصة تنشئها من صفحة الاجتماع، وينتظرون موافقتك دائماً." : "معطّل على مستوى المنصة."}
              />
            </div>
          </details>
        </div>

        <aside className="live-compose__side" aria-label="ملخص الاجتماع">
          <div className="live-summary">
            <h3>الملخص</h3>
            <dl>
              <div><dt>العنوان</dt><dd>{title.trim() || <span className="live-muted">لم يُكتب بعد</span>}</dd></div>
              <div><dt>الموعد</dt><dd>{when === "now" ? "الآن" : Number.isNaN(start.getTime()) ? "—" : fmt(start.toISOString())}</dd></div>
              <div><dt>المدة</dt><dd>{DURATIONS.find((d) => d.minutes === minutes)?.label}</dd></div>
              <div><dt>المضيف</dt><dd>{hostMode === "me" ? "أنت" : otherHost?.fullName ?? <span className="live-muted">لم يُختر</span>}</dd></div>
              <div><dt>المدعوون</dt><dd>{invitees.length ? `${invitees.length.toLocaleString("ar-SA")} حساب` : "لا أحد بعد"}</dd></div>
              <div><dt>الدخول</dt><dd>{[lobby ? "غرفة انتظار" : "دخول مباشر للمدعوين", share ? "الكل يشارك الشاشة" : null, allowGuests ? "ضيوف" : null].filter(Boolean).join(" · ")}</dd></div>
            </dl>
            {error || instant.error ? <p className="live-error" role="alert">{error || instant.error}</p> : null}
            <button type="submit" className="live-btn live-btn--primary live-btn--lg live-btn--block" disabled={working || !ready}>
              {enterNow ? <Video size={18} aria-hidden /> : <Check size={18} aria-hidden />}
              {working ? "جارٍ التنفيذ…" : enterNow ? "إنشاء والدخول الآن" : when === "now" ? "إنشاء الاجتماع" : "جدولة الاجتماع"}
            </button>
            <p className="live-muted live-summary__foot">
              {enterNow ? "تُفتح الغرفة فوراً وتدخلها مضيفاً." : "ستنتقل لصفحة الاجتماع لنسخ الرابط وإدارة الدعوات."}
            </p>
          </div>
        </aside>
      </div>
    </form>
  );
}

/** Copies the meeting's permanent link (created on first use) — send it to anyone. */
function CopyRoomLink({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "busy" | "copied" | "failed">("idle");
  return (
    <button
      type="button"
      className="live-chip"
      title="رابط الاجتماع: أرسله لأي شخص. يبقى صالحاً حتى ينتهي الاجتماع."
      disabled={state === "busy"}
      onClick={() => {
        setState("busy");
        void fetchShareLink(id)
          .then((link) => copyText(absoluteLink(link.path)))
          .then((ok) => {
            setState(ok ? "copied" : "failed");
            setTimeout(() => setState("idle"), 2000);
          })
          .catch(() => {
            setState("failed");
            setTimeout(() => setState("idle"), 2500);
          });
      }}
    >
      {state === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{" "}
      {state === "copied" ? "نُسخ" : state === "failed" ? "تعذّر النسخ" : "نسخ رابط الاجتماع"}
    </button>
  );
}

export function AdminMeetings() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const path = `/live-meetings?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) })}`;
  const { data, error, loading } = usePolling<MeetingRow[]>(path, 20_000);
  const { data: overview } = usePolling<Overview>("/live-admin/overview", 0);
  const creating = params.get("new") === "1";
  const live = useMemo(() => (data ?? []).filter((m) => m.state === "RUNNING"), [data]);

  return (
    <Container>
      <div className="live-admin" dir="rtl">
        <PageHeader
          title="الاجتماعات والغرف"
          subtitle="غرف مستقلة عن المعسكرات للاجتماعات الداخلية والمقابلات والشراكات."
          actions={
            !creating ? (
              <button type="button" className="live-btn live-btn--ghost" onClick={() => setParams({ new: "1" })}>
                <CalendarPlus size={16} aria-hidden /> جدولة اجتماع
              </button>
            ) : null
          }
        />

        {creating ? (
          <CreateMeeting guestsEnabled={overview?.limits.guestsEnabled ?? false} onClose={() => setParams({})} />
        ) : (
          <QuickStart onSchedule={() => setParams({ new: "1" })} />
        )}

        {live.length && !status ? (
          <section className="live-now" aria-label="اجتماعات مباشرة الآن">
            {live.map((m) => (
              <article key={m.id} className="live-now__card">
                <span className="live-onair"><span aria-hidden /> مباشر</span>
                <div className="live-now__body">
                  <strong>{m.title}</strong>
                  <span className="live-muted">{m.hostName} · بدأ {fmt(m.startedAt ?? m.startAt, false)} · <Users size={12} aria-hidden /> {m.seats}</span>
                </div>
                <div className="live-row-actions">
                  <CopyRoomLink id={m.id} />
                  <Link className="live-btn live-btn--primary" to={`/meet/${m.id}`}><Video size={16} aria-hidden /> انضمام</Link>
                </div>
              </article>
            ))}
          </section>
        ) : null}

        <div className="live-toolbar">
          <div className="live-tabs" role="tablist" aria-label="حالة الاجتماعات">
            {TABS.map((tab) => (
              <button key={tab.key} type="button" role="tab" aria-selected={status === tab.key} onClick={() => setStatus(tab.key)}>
                {tab.key === "RUNNING" ? <Radio size={14} aria-hidden /> : null}
                {tab.label}
              </button>
            ))}
          </div>
          <label className="live-search">
            <Search size={16} aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بعنوان الاجتماع" aria-label="بحث" />
          </label>
        </div>
        {error ? <p className="live-error" role="alert">{error}</p> : null}
        {loading && !data ? <p className="live-muted" role="status">جارٍ التحميل…</p> : null}
        {data && data.length ? (
          <ul className="live-meetings" aria-label="الاجتماعات">
            {data.map((m) => (
              <li key={m.id} className={`live-meeting live-meeting--${m.state.toLowerCase()}`}>
                <div className="live-meeting__when">
                  <strong>{new Date(m.startAt).toLocaleDateString("ar-SA", { day: "numeric" })}</strong>
                  <span>{new Date(m.startAt).toLocaleDateString("ar-SA", { month: "short" })}</span>
                </div>
                <div className="live-meeting__body">
                  <Link to={`/admin/meetings/${m.id}`} className="live-meeting__title">{m.title}</Link>
                  <span className="live-muted">
                    {fmt(m.startAt, false)}{m.endAt ? ` — ${fmt(m.endAt, false)}` : ""} · المضيف {m.hostName} · {m.seats.toLocaleString("ar-SA")} مقعد{m.allowGuests ? " · يقبل ضيوفاً" : ""}
                  </span>
                </div>
                <div className="live-meeting__state">
                  <Badge tone={STATE[m.state].tone}>{STATE[m.state].label}</Badge>
                  {m.endReason && m.state !== "RUNNING" ? <span className="live-muted">{END_REASONS[m.endReason] ?? ""}</span> : null}
                </div>
                <div className="live-row-actions live-meeting__actions">
                  {m.state === "RUNNING" || m.state === "WAITING" ? <CopyRoomLink id={m.id} /> : null}
                  {m.state === "RUNNING" || m.state === "WAITING" ? (
                    <Link className="live-chip live-chip--brand" to={`/meet/${m.id}`}><Video size={14} aria-hidden /> {m.state === "RUNNING" ? "انضمام" : "فتح الغرفة"}</Link>
                  ) : null}
                  <Link className="live-chip" to={`/admin/meetings/${m.id}`}>إدارة</Link>
                </div>
              </li>
            ))}
          </ul>
        ) : data ? (
          <div className="live-empty">
            <Video size={28} aria-hidden />
            <p>{q || status ? "لا اجتماعات تطابق البحث." : "لا اجتماعات بعد. ابدأ اجتماعاً فورياً من الأعلى أو جدوِل موعداً."}</p>
          </div>
        ) : null}
      </div>
    </Container>
  );
}
