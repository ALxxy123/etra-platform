import { useCallback, useEffect, useRef, useState } from "react";
import { Search, UserPlus, X } from "lucide-react";
import { backendErrorMessage, backendGet } from "../../../lib/backendClient";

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
  INVITE_LINK_USED: "استخدام رابط دعوة",
  GUEST_REQUESTED: "طلب ضيف",
  JOIN_REQUEST_ADMITTED: "قبول طلب دخول",
  JOIN_REQUEST_REJECTED: "رفض طلب دخول",
};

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

export function UserPicker({
  label,
  selected,
  onChange,
  single = false,
  exclude = [],
}: {
  label: string;
  selected: Candidate[];
  onChange: (users: Candidate[]) => void;
  single?: boolean;
  /** Ids chosen elsewhere in the same form (e.g. the host is never also an invitee). */
  exclude?: string[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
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
  }, [query]);
  const chosen = new Set([...selected.map((u) => u.id), ...exclude]);
  return (
    <div className="live-picker">
      <span className="live-picker__label">{label}</span>
      {selected.length ? (
        <ul className="live-picker__chosen">
          {selected.map((user) => (
            <li key={user.id}>
              {user.fullName}
              <button type="button" aria-label={`إزالة ${user.fullName}`} onClick={() => onChange(selected.filter((u) => u.id !== user.id))}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label className="live-picker__search">
        <Search size={16} aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث بالاسم أو البريد" aria-label={`${label}: بحث`} />
      </label>
      {error ? <p className="live-error" role="alert">{error}</p> : null}
      <ul className="live-picker__results">
        {results.filter((u) => !chosen.has(u.id)).slice(0, 8).map((user) => (
          <li key={user.id}>
            <span>
              <strong>{user.fullName}</strong> <span className="live-muted" dir="ltr">{user.email}</span>
            </span>
            <button type="button" className="live-chip" onClick={() => onChange(single ? [user] : [...selected, user])}>
              <UserPlus size={14} aria-hidden /> {single ? "اختيار" : "إضافة"}
            </button>
          </li>
        ))}
        {!results.length && !error ? <li className="live-muted">لا نتائج. في التجربة الخاصة تظهر الحسابات المدرجة في قائمة التجربة فقط.</li> : null}
      </ul>
    </div>
  );
}
