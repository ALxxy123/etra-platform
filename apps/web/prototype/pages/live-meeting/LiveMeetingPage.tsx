import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LogIn, Users } from "lucide-react";
import { backendErrorMessage, backendPost } from "../../lib/backendClient";
import { dashboardPathForRole, isEtraSessionAuthed, readEtraRole } from "../../lib/cartStorage";
import { RoomPage } from "../live-room/RoomPage";
import { guestJoin, guestMeetingApi, meetingApi, readGuestKey, storeGuestKey } from "../live-room/roomApi";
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

/** `/meet/join/:token` — validates the link server-side; never trusts the URL alone. */
export function MeetingJoinPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const authed = isEtraSessionAuthed();
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const validShape = /^[A-Za-z0-9_-]{43}$/.test(token);

  useEffect(() => {
    if (!authed || !validShape) return;
    let active = true;
    backendPost<{ meetingId: string; status: string }>("/live-meetings/join", { invite: token })
      .then((result) => active && navigate(`/meet/${result.meetingId}`, { replace: true }))
      .catch((failure) => active && setError(backendErrorMessage(failure, "رابط الدعوة غير صالح أو منتهي الصلاحية")));
    return () => {
      active = false;
    };
  }, [authed, navigate, token, validShape]);

  const next = encodeURIComponent(`/meet/join/${token}`);
  return (
    <div className="room-root room-root--lobby" dir="rtl">
      <header className="room-top room-top--lobby">
        <div className="room-top__title">
          <div>
            <p className="room-eyebrow">اجتماعات إترا</p>
            <h1>دعوة إلى اجتماع</h1>
          </div>
        </div>
      </header>
      <div className="room-lobby-body">
        <section className="room-state" aria-live="polite">
          <span className="room-state__icon" aria-hidden><Users size={34} /></span>
          {!validShape ? (
            <>
              <h2>رابط الدعوة غير صالح</h2>
              <p className="room-muted">تأكد من نسخ الرابط كاملاً، أو اطلب رابطاً جديداً من منظّم الاجتماع.</p>
            </>
          ) : authed ? (
            error ? (
              <>
                <h2>تعذّر استخدام الدعوة</h2>
                <p className="room-muted">{error}</p>
              </>
            ) : (
              <>
                <span className="room-spinner" aria-hidden />
                <h2>جارٍ التحقق من الدعوة…</h2>
              </>
            )
          ) : (
            <>
              <h2>سجّل الدخول للانضمام</h2>
              <p className="room-muted">الاجتماع لحسابات إترا. إن سمح المنظّم بدخول الضيوف يمكنك الانضمام باسمك، وستنتظر موافقة المضيف.</p>
              <div className="room-state__actions">
                <Link className="room-btn room-btn--primary" to={`/login?next=${next}`}><LogIn size={16} aria-hidden /> تسجيل الدخول</Link>
              </div>
              <form
                className="room-guest-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  setError("");
                  guestJoin(token, name)
                    .then((result) => {
                      storeGuestKey(result.meetingId, result.guestKey);
                      navigate(`/meet/${result.meetingId}?guest=1`, { replace: true });
                    })
                    .catch((failure) => setError(backendErrorMessage(failure, "تعذّر الانضمام كضيف")))
                    .finally(() => setBusy(false));
                }}
              >
                <label className="room-field">
                  <span>أو انضم كضيف باسمك</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={40} required autoComplete="name" placeholder="اسمك كما سيظهر للمشاركين" />
                </label>
                <button type="submit" className="room-btn room-btn--ghost" disabled={busy || name.trim().length < 2}>
                  {busy ? "جارٍ الإرسال…" : "طلب الدخول كضيف"}
                </button>
                {error ? <p className="room-error" role="alert">{error}</p> : null}
                <p className="room-hint">لا نطلب بريداً ولا كلمة مرور من الضيوف. لا يرى الضيف أي بيانات للطلاب أو المعسكرات.</p>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
