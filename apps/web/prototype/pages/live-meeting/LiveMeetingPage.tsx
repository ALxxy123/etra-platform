import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CalendarClock, CircleAlert, DoorOpen, LogIn, Radio, UserPlus, Users } from "lucide-react";
import { backendErrorMessage, backendPost } from "../../lib/backendClient";
import { dashboardPathForRole, isEtraSessionAuthed, readEtraRole } from "../../lib/cartStorage";
import { RoomPage } from "../live-room/RoomPage";
import { guestJoin, guestMeetingApi, invitePreview, meetingApi, readGuestKey, storeGuestKey, type InvitePreview } from "../live-room/roomApi";
import "../live-room/live-room.css";

/** `/meet/:id` — the same media experience with a meeting-specific lifecycle. */
export function LiveMeetingPage() {
  const { id = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const guestKey = search.get("guest") === "1" ? readGuestKey(id) : null;
  const api = useMemo(() => (guestKey ? guestMeetingApi(id, guestKey) : meetingApi(id)), [id, guestKey]);
  const role = readEtraRole();
  const home = guestKey ? "/" : role === "admin" ? "/admin/meetings" : dashboardPathForRole(role);
  return (
    <RoomPage
      key={`${id}-${guestKey ? "guest" : "user"}`}
      api={api}
      roomPath={`/live-meetings/${id}`}
      backPath={home}
      backLabel={guestKey ? "الصفحة الرئيسية" : role === "admin" ? "الاجتماعات" : "لوحتي"}
      onNavigate={(path) => navigate(path)}
    />
  );
}

/** A dead link's server reason starts with one of these — shown as "the meeting ended". */
const ENDED = /^(انتهى هذا الاجتماع|أُلغي هذا الاجتماع)/;

function DeadLink({ message }: { message: string }) {
  const ended = ENDED.test(message);
  // The heading already says it ended; keep only the advice that follows.
  const body = ended ? message.replace(/^[^.]*\.\s*/, "") || message : message;
  return (
    <>
      <h2>{ended ? (message.startsWith("أُلغي") ? "أُلغي هذا الاجتماع" : "انتهى هذا الاجتماع") : "تعذّر استخدام الدعوة"}</h2>
      <p className="room-muted">{body}</p>
      <p className="room-hint">الرابط يعمل ما دام الاجتماع قائماً. إذا بدأ المنظّم اجتماعاً جديداً فله رابط جديد.</p>
    </>
  );
}

function when(iso: string) {
  return new Date(iso).toLocaleString("ar-SA", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
}

/**
 * `/meet/join/:token` — Google-Meet-style entry for whoever holds the link.
 *
 * The link is checked first (server-side preview), so the page says what will
 * actually happen: join with your name, sign in, or "this meeting ended" —
 * instead of offering a guest form that the server would then refuse.
 */
export function MeetingJoinPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const authed = isEtraSessionAuthed();
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const validShape = /^[A-Za-z0-9_-]{43}$/.test(token);

  // Signed in: redeem straight away (a seat or a waiting-room request).
  useEffect(() => {
    if (!authed || !validShape) return;
    let active = true;
    backendPost<{ meetingId: string; status: string }>("/live-meetings/join", { invite: token })
      .then((result) => active && navigate(`/meet/${result.meetingId}`, { replace: true }))
      .catch((failure) => active && setError(backendErrorMessage(failure, "تعذّر استخدام رابط الدعوة")));
    return () => {
      active = false;
    };
  }, [authed, navigate, token, validShape]);

  // Not signed in: learn what this link allows before showing any choice.
  useEffect(() => {
    if (authed || !validShape) return;
    let active = true;
    invitePreview(token)
      .then((result) => active && setPreview(result))
      .catch((failure) => active && setPreviewError(backendErrorMessage(failure, "تعذّر قراءة رابط الدعوة")));
    return () => {
      active = false;
    };
  }, [authed, token, validShape]);

  const next = encodeURIComponent(`/meet/join/${token}`);

  function joinAsGuest() {
    if (busy) return;
    setBusy(true);
    setError("");
    guestJoin(token, name.trim())
      .then((result) => {
        storeGuestKey(result.meetingId, result.guestKey);
        navigate(`/meet/${result.meetingId}?guest=1`, { replace: true });
      })
      .catch((failure) => setError(backendErrorMessage(failure, "تعذّر الانضمام كضيف")))
      .finally(() => setBusy(false));
  }

  return (
    <div className="room-root room-root--lobby" dir="rtl">
      <header className="room-top room-top--lobby">
        <div className="room-top__title">
          <div>
            <p className="room-eyebrow">اجتماعات إترا</p>
            <h1>{preview?.title ?? "دعوة إلى اجتماع"}</h1>
          </div>
        </div>
      </header>
      <div className="room-lobby-body">
        <section className="room-state room-join" aria-live="polite">
          <span className="room-state__icon" aria-hidden>
            {previewError || error ? <CircleAlert size={34} /> : <Users size={34} />}
          </span>
          {!validShape ? (
            <>
              <h2>رابط الدعوة غير صالح</h2>
              <p className="room-muted">تأكد من نسخ الرابط كاملاً، أو اطلب رابطاً جديداً من منظّم الاجتماع.</p>
            </>
          ) : authed ? (
            error ? (
              <DeadLink message={error} />
            ) : (
              <>
                <span className="room-spinner" aria-hidden />
                <h2>جارٍ الانضمام إلى الاجتماع…</h2>
              </>
            )
          ) : previewError ? (
            <DeadLink message={previewError} />
          ) : !preview ? (
            <>
              <span className="room-spinner" aria-hidden />
              <h2>جارٍ قراءة الدعوة…</h2>
            </>
          ) : (
            <>
              <p className="room-pill room-join__state">
                {preview.state === "RUNNING" ? (
                  <><Radio size={14} aria-hidden /> الاجتماع جارٍ الآن</>
                ) : (
                  <><CalendarClock size={14} aria-hidden /> يبدأ {when(preview.startAt)}</>
                )}
              </p>

              {preview.guestsAllowed ? (
                <>
                  <h2>ما اسمك؟</h2>
                  <p className="room-muted">
                    {preview.lobby ? "اكتب اسمك واطلب الانضمام، وسيقبلك المضيف." : "اكتب اسمك وانضم."} لا تحتاج حساباً ولا كلمة مرور.
                  </p>
                  <form
                    className="room-guest-form room-join__guest"
                    onSubmit={(event) => {
                      event.preventDefault();
                      joinAsGuest();
                    }}
                  >
                    <label className="room-field">
                      <span>اسمك كما سيظهر للمشاركين</span>
                      <input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={40} required autoComplete="name" placeholder="مثال: أحمد مباركي" autoFocus />
                    </label>
                    <button type="submit" className="room-btn room-btn--primary" disabled={busy || name.trim().length < 2}>
                      <DoorOpen size={16} aria-hidden /> {busy ? "جارٍ الإرسال…" : "طلب الانضمام"}
                    </button>
                    {error ? <p className="room-error" role="alert">{error}</p> : null}
                  </form>
                  <div className="room-join__divider" role="separator"><span>أو</span></div>
                  <Link className="room-btn room-btn--ghost" to={`/login?next=${next}`}><LogIn size={16} aria-hidden /> لديك حساب في إترا؟ سجّل الدخول</Link>
                  <p className="room-hint">لا يرى الضيف أي بيانات للطلاب أو المعسكرات.</p>
                </>
              ) : (
                <>
                  <h2>سجّل الدخول للانضمام</h2>
                  <p className="room-muted">هذا الاجتماع لأصحاب حسابات إترا. سجّل الدخول وستعود إلى الاجتماع مباشرة{preview.lobby ? "، ثم يقبلك المضيف" : ""}.</p>
                  <div className="room-state__actions">
                    <Link className="room-btn room-btn--primary" to={`/login?next=${next}`}><LogIn size={16} aria-hidden /> تسجيل الدخول</Link>
                    <Link className="room-btn room-btn--ghost" to={`/register?next=${next}`}><UserPlus size={16} aria-hidden /> إنشاء حساب مجاني</Link>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
