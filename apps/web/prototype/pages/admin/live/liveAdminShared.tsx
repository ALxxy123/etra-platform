import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Search, UserPlus, X } from "lucide-react";
import { backendErrorMessage, backendGet, backendPost } from "../../../lib/backendClient";
import type { RoomStatus } from "../../../lib/liveClassroom";
import "./admin-live.css";
import "./admin-meetings.css";

export type RoomKind = "CLASSROOM" | "MEETING";

export const END_REASONS: Record<string, string> = {
  HOST: "أنهاه المضيف",
  ADMIN: "أنهته الإدارة",
  SCHEDULE: "انتهى وقته",
  SESSION_CHANGED: "تغيّرت الجلسة (إلغاء/حذف)",
  SYSTEM: "أنهاه النظام",
  CANCELLED: "أُلغي",
  NOT_STARTED: "لم يبدأ",
};

export const AUDIT_LABELS: Record<string, string> = {
  ROOM_STARTED: "بدء الغرفة",
  ROOM_ENDED: "إنهاء الغرفة",
  ROOM_ENDED_BY_SYSTEM: "إنهاء تلقائي",
  ROOM_ROTATED_BY_SYSTEM: "تدوير الغرفة لسحب صلاحية",
  ADMIN_JOINED: "دخول مشرف ظاهر",
  PARTICIPANT_BLOCKED: "إيقاف مشارك",
  PARTICIPANT_UNBLOCKED: "رفع الإيقاف",
  PARTICIPANT_REMOVED: "إخراج مشارك",
  TRACK_MUTED: "كتم مسار",
  CHAT_OPENED: "فتح المحادثة",
  CHAT_CLOSED: "إغلاق المحادثة",
  CHAT_MESSAGE_DELETED: "حذف رسالة",
  MEETING_CREATED: "إنشاء الاجتماع",
  MEETING_CANCELLED: "إلغاء الاجتماع",
  USERS_INVITED: "دعوة مستخدمين",
  INVITE_LINK_CREATED: "إنشاء رابط دعوة",
  INVITE_LINK_REVOKED: "إلغاء رابط دعوة",
  MEETING_ACCESS_CHANGED: "تغيير إعدادات الدخول",
  PARTICIPANT_GRANT: "منح/سحب صلاحية تحدّث أو مشاركة",
  POLL_CREATED: "نشر تصويت",
  POLL_CLOSED: "إنهاء تصويت",
  INVITE_LINK_USED: "استخدام رابط دعوة",
  GUEST_REQUESTED: "طلب ضيف",
  JOIN_REQUEST_ADMITTED: "قبول طلب دخول",
  JOIN_REQUEST_REJECTED: "رفض طلب دخول",
};

/** Browser connection reports (CLIENT_* audit rows), listed apart from moderation. */
export const CONNECTION_LABELS: Record<string, string> = {
  RECONNECTING: "انقطع الاتصال — يحاول المتصفح الاستعادة",
  RECONNECTED: "استعاد الاتصال دون مغادرة",
  DISCONNECTED: "انفصل عن خادم البث",
  REJOINED: "أُعيد إدخاله تلقائياً",
};

const DISCONNECT_REASONS: Record<string, string> = {
  SIGNAL_CLOSE: "انقطع خط الإشارة مع خادم البث",
  CONNECTION_TIMEOUT: "انتهت مهلة الاتصال بخادم البث",
  MEDIA_FAILURE: "تعذّر نقل الصوت/الصورة",
  JOIN_FAILURE: "تعذّر الدخول",
  SERVER_SHUTDOWN: "أُعيد تشغيل خادم البث",
  ROOM_DELETED: "أُغلقت الغرفة على الخادم",
  ROOM_CLOSED: "أُغلقت الغرفة",
  ROOM_CHANGED: "تغيّرت الغرفة (تدوير)",
  PARTICIPANT_REMOVED: "أُخرج من الغرفة",
  DUPLICATE_IDENTITY: "دخل بالحساب نفسه من جهاز آخر",
  STATE_MISMATCH: "اختلاف حالة مع الخادم",
  MIGRATION: "نُقل إلى خادم آخر",
  UNKNOWN_REASON: "سبب غير معروف",
};
export const disconnectReason = (code: string) => DISCONNECT_REASONS[code] ?? code;

export function fmtTime(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("ar-SA", { hour: "numeric", minute: "2-digit", second: "2-digit" });
}

/** "30 ثانية" between two instants (never negative). */
export function seconds(fromIso: string, toIso: string) {
  const s = Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 1000));
  return s < 1 ? "أقل من ثانية" : `${s} ثانية`;
}

export function fmt(iso?: string | null, withDate = true) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("ar-SA", withDate ? { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" } : { hour: "numeric", minute: "2-digit" });
}

export function duration(fromIso?: string | null, toIso?: string | null) {
  if (!fromIso) return "—";
  const ms = (toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime();
  if (ms < 0) return "—";
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} س ${m} د` : `${m} د`;
}

export function roomHref(kind: RoomKind, id: string) {
  return kind === "CLASSROOM" ? `/admin/classroom/${id}` : `/meet/${id}`;
}

/** Bounded polling: a fixed interval while the tab is visible, paused when hidden. */
export function usePolling<T>(path: string | null, intervalMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await backendGet<T>(path);
        if (!active) return;
        setData(next);
        setError("");
      } catch (failure) {
        if (active) setError(backendErrorMessage(failure, "تعذّر تحميل البيانات"));
      } finally {
        if (active) {
          setLoading(false);
          if (intervalMs > 0) timer = setTimeout(() => void (document.visibilityState === "visible" ? load() : schedule()), intervalMs);
        }
      }
    };
    const schedule = () => {
      timer = setTimeout(() => void (document.visibilityState === "visible" ? load() : schedule()), intervalMs);
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, intervalMs, tick]);
  return { data, error, loading, refresh, setData };
}

export type Candidate = { id: string; fullName: string; email: string; role: string };

const ROLE_LABEL: Record<string, string> = { ADMIN: "إدارة", MENTOR: "مرشد", STUDENT: "طالب", AMBASSADOR: "سفير", FINANCE: "المالية" };

/** One letter from the first real word — skips titles like «أ.» or «د.». */
export function initials(name: string) {
  const word = name.trim().split(/\s+/).find((part) => part.replace(/[.ـ]/g, "").length > 1);
  return (word ?? name.trim())[0]?.toLocaleUpperCase("ar") ?? "؟";
}

/** Copies text and reports success; the caller shows feedback. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function meetingRoomUrl(id: string) {
  return `${window.location.origin}/meet/${id}`;
}

export function instantTitle(now = new Date()) {
  return `اجتماع فوري · ${now.toLocaleTimeString("ar-SA", { hour: "numeric", minute: "2-digit" })}`;
}

/**
 * One click from anywhere in the admin: create a meeting hosted by the current
 * admin, start it, and open the room. No host to pick, no form to fill.
 */
export function useInstantMeeting() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const startNow = useCallback(
    async (options: { title?: string; inviteeIds?: string[]; endsAt?: string; lobbyEnabled?: boolean; participantsCanShare?: boolean; allowGuests?: boolean; description?: string } = {}) => {
      setBusy(true);
      setError("");
      let createdId: string | null = null;
      try {
        const created = await backendPost<RoomStatus>("/live-meetings", {
          title: options.title?.trim() || instantTitle(),
          ...(options.description?.trim() ? { description: options.description.trim() } : {}),
          ...(options.endsAt ? { endsAt: options.endsAt } : {}),
          inviteeIds: options.inviteeIds ?? [],
          // Omitted: the server allows guests when the platform does (they still wait in the lobby).
          ...(options.allowGuests !== undefined ? { allowGuests: options.allowGuests } : {}),
          lobbyEnabled: options.lobbyEnabled ?? true,
          participantsCanShare: options.participantsCanShare ?? false,
        });
        createdId = created.id ?? null;
        if (!createdId) throw new Error("missing id");
        await backendPost(`/live-meetings/${createdId}/start`, {});
        navigate(`/meet/${createdId}`);
      } catch (failure) {
        // Created but could not start (e.g. room capacity): land on its page
        // so the admin can retry instead of creating a duplicate.
        if (createdId) navigate(`/admin/meetings/${createdId}?startFailed=1`);
        else setError(backendErrorMessage(failure, "تعذّر بدء الاجتماع"));
      } finally {
        setBusy(false);
      }
    },
    [navigate],
  );
  return { startNow, busy, error };
}

export function UserPicker({
  label,
  hint,
  selected,
  onChange,
  single = false,
  exclude = [],
}: {
  label: string;
  hint?: string;
  selected: Candidate[];
  onChange: (users: Candidate[]) => void;
  single?: boolean;
  /** Ids chosen elsewhere in the same form (e.g. the host is never also an invitee). */
  exclude?: string[];
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Candidate[]>([]);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      backendGet<Candidate[]>(`/live-meetings/candidates?q=${encodeURIComponent(query.trim())}`)
        .then((list) => {
          setResults(list);
          setError("");
        })
        .catch((failure) => setError(backendErrorMessage(failure, "تعذّر البحث")));
    }, 250);
    return () => clearTimeout(timer.current);
  }, [query, open]);
  // Results are a dropdown, not a wall of every account on the platform.
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const chosen = new Set([...selected.map((u) => u.id), ...exclude]);
  const visible = results.filter((u) => !chosen.has(u.id)).slice(0, 8);
  function pick(user: Candidate) {
    onChange(single ? [user] : [...selected, user]);
    setQuery("");
    setOpen(false);
  }
  return (
    <div className="live-picker" ref={box}>
      <span className="live-picker__label">{label}</span>
      {hint ? <span className="live-muted">{hint}</span> : null}
      {selected.length ? (
        <ul className="live-picker__chosen">
          {selected.map((user) => (
            <li key={user.id}>
              <span className="live-avatar live-avatar--sm" aria-hidden>{initials(user.fullName)}</span>
              {user.fullName}
              <button type="button" aria-label={`إزالة ${user.fullName}`} onClick={() => onChange(selected.filter((u) => u.id !== user.id))}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {single && selected.length ? null : (
        <div className="live-picker__combo">
          <label className="live-picker__search">
            <Search size={16} aria-hidden />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter" && visible[0]) {
                  e.preventDefault();
                  pick(visible[0]);
                }
              }}
              placeholder="ابحث بالاسم أو البريد"
              aria-label={`${label}: بحث`}
              aria-expanded={open}
              autoComplete="off"
            />
          </label>
          {open ? (
            <ul className="live-picker__results" role="listbox" aria-label={`نتائج ${label}`}>
              {error ? <li className="live-error" role="alert">{error}</li> : null}
              {visible.map((user) => (
                <li key={user.id}>
                  <button type="button" role="option" aria-selected={false} className="live-picker__option" onClick={() => pick(user)}>
                    <span className="live-avatar" aria-hidden>{initials(user.fullName)}</span>
                    <span className="live-picker__who">
                      <strong>{user.fullName}</strong>
                      <span className="live-muted" dir="ltr">{user.email}</span>
                    </span>
                    <span className="live-picker__role">{ROLE_LABEL[user.role] ?? user.role}</span>
                    {single ? <Check size={16} aria-hidden /> : <UserPlus size={16} aria-hidden />}
                  </button>
                </li>
              ))}
              {!visible.length && !error ? (
                <li className="live-muted live-picker__empty">
                  {query.trim() ? "لا نتائج مطابقة." : "اكتب للبحث."} في التجربة الخاصة تظهر الحسابات المدرجة في قائمة التجربة فقط.
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
