import { Fragment, useEffect, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { Link } from "react-router-dom";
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
  imageUrls?: string[];
  ctaLabel?: string | null;
  ctaUrl?: string | null;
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

/**
 * رابط الزرّ مساراً داخل التطبيق — أو لا شيء. الرابط الكامل على أصل الموقع
 * يُختصر إلى مساره (تنقّلٌ داخلي بلا إعادة تحميل)، وأي أصل آخر لا يُعرض.
 */
export function internalPath(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const parsed = new URL(url);
    return parsed.origin === window.location.origin
      ? `${parsed.pathname}${parsed.search}${parsed.hash}`
      : null;
  } catch {
    return null;
  }
}

/** `**نص**` عريضٌ كما في البريد — عناصر React لا HTML، فلا حقن. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>,
      )}
    </>
  );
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
      {visible.map((row) => {
        const image = row.imageUrls?.[0];
        const ctaPath = row.ctaLabel ? internalPath(row.ctaUrl) : null;
        return (
        <article
          className={`announcement${image ? " announcement--media" : ""}`}
          key={row.id}
        >
          {image ? <img className="announcement__image" src={image} alt="" loading="lazy" /> : null}
          <div className="announcement__body">
            <h2>{row.title}</h2>
            <p>
              <RichText text={row.body} />
            </p>
            {ctaPath ? (
              <Link className="announcement__cta" to={ctaPath}>
                {row.ctaLabel} <ArrowLeft size={16} aria-hidden />
              </Link>
            ) : null}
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
        );
      })}
    </div>
  );
}
