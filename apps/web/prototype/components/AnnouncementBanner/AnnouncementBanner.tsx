import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useBackendResource } from "../../lib/useBackendResource";
import "./AnnouncementBanner.css";

/**
 * شريط إعلانات المنصة.
 *
 * `GET /announcements/active` كان جاهزاً بلا مستهلك: الأدمن ينشر إعلاناً
 * ويحدّد جمهوره ومدّة سريانه، ولا يراه أحد. والخادم يرشّح بالدور وبالتاريخ
 * معاً، فما يصل هنا معنيّ بقارئه وسارٍ الآن.
 */

type Announcement = {
  id: string;
  title: string;
  body: string;
  publishedAt: string | null;
  expiresAt: string | null;
};

const NO_ROWS: Announcement[] = [];
const noRows = (rows: Announcement[]) => rows.length === 0;

/**
 * الإعلانات المصروفة تُحفظ محلياً.
 *
 * بلا ذلك يعود الإعلان المصروف عند كل تنقّل — وزرّ إغلاق لا يُغلق شيئاً
 * أسوأ من غياب الزرّ. والتخزين محليّ لأن هذا تفضيل عرض لا حالة حساب:
 * صرفه على جهاز لا يعني صرفه على غيره، وهو مقبول هنا.
 */
const DISMISSED_KEY = "etra:announcements:dismissed";

function readDismissed(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    // نافذة خاصة أو تخزين محجوب: الشريط يظهر، ولا شيء ينكسر.
    return [];
  }
}

function writeDismissed(ids: string[]): void {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-50)));
  } catch {
    /* التخزين ليس شرطاً للعرض. */
  }
}

export function AnnouncementBanner() {
  const announcements = useBackendResource<Announcement[]>({
    path: "/announcements/active",
    initial: NO_ROWS,
    isEmpty: noRows,
    errorMessage: "",
  });
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  /*
   * الفشل يمرّ صامتاً عمداً: الإعلان إضافة لا وظيفة، وشريط خطأ أحمر أعلى كل
   * لوحة لأن نقطة ثانوية تعثّرت يُقلق المستخدم بلا سبب.
   */
  if (announcements.status !== "success") return null;

  const visible = announcements.data.filter(
    (row) => !dismissed.includes(row.id),
  );
  if (visible.length === 0) return null;

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    writeDismissed(next);
  }

  return (
    <div className="announcements" role="region" aria-label="إعلانات المنصة">
      {visible.map((row) => (
        <article className="announcement" key={row.id}>
          <div className="announcement__body">
            <h2>{row.title}</h2>
            <p>{row.body}</p>
          </div>
          <button
            type="button"
            className="announcement__dismiss"
            onClick={() => dismiss(row.id)}
            aria-label={`إخفاء إعلان: ${row.title}`}
          >
            <X size={16} aria-hidden />
          </button>
        </article>
      ))}
    </div>
  );
}
