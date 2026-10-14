import type { ExternalRecipient } from "./externalAudienceImport";
/**
 * منطق استوديو الإعلانات النقيّ — بلا React، فيُختبر وحده.
 */

export type AnnouncementDraft = {
  title: string;
  body: string;
  audience: string;
  externalAudience?: boolean;
  externalRecipients?: ExternalRecipient[];
  notifyInApp: boolean;
  sendEmail: boolean;
  imageUrls: string[];
  ctaLabel: string;
  ctaUrl: string;
  emailSubject: string;
  preheader: string;
  personalize: boolean;
  featuredCourseId: string;
  excludeEnrolled: boolean;
};

/** رابط الزرّ: مسار داخل المنصة، أو رابط كامل (الخادم يُسقط النطاقات الأخرى). */
export function ctaUrlProblem(value: string): string | null {
  const url = value.trim();
  if (!url) return null;
  if ((url.startsWith("/") && !url.startsWith("//")) || url.startsWith("https://")) return null;
  return "اكتب مساراً في المنصة يبدأ بـ / مثل /bootcamps";
}

export function ctaProblem(draft: Pick<AnnouncementDraft, "ctaLabel" | "ctaUrl">): string | null {
  const label = draft.ctaLabel.trim();
  const url = draft.ctaUrl.trim();
  if (Boolean(label) !== Boolean(url)) return "أكمل نصّ الزرّ ورابطه معاً — أو اتركهما فارغين.";
  return ctaUrlProblem(url);
}

export function contentReady(draft: Pick<AnnouncementDraft, "title" | "body">): boolean {
  return draft.title.trim().length >= 3 && draft.body.trim().length >= 3;
}

/** ما يُحفظ — الزرّ الناقص لا يُرسل للخادم (يرفضه) ويبقى محلياً حتى يكتمل. */
export function payloadFrom(draft: AnnouncementDraft) {
  const ctaOk = ctaProblem(draft) === null;
  return {
    title: draft.title.trim(),
    body: draft.body.trim(),
    audience: draft.audience,
    externalAudience: draft.externalAudience ?? false,
    externalRecipients: draft.externalRecipients ?? [],
    notifyInApp: draft.notifyInApp,
    sendEmail: draft.sendEmail,
    imageUrls: draft.imageUrls,
    ctaLabel: ctaOk && draft.ctaLabel.trim() ? draft.ctaLabel.trim() : null,
    ctaUrl: ctaOk && draft.ctaUrl.trim() ? draft.ctaUrl.trim() : null,
    emailSubject: draft.emailSubject.trim(),
    preheader: draft.preheader.trim(),
    personalize: draft.personalize,
    featuredCourseId: draft.featuredCourseId || null,
    excludeEnrolled: draft.excludeEnrolled,
  };
}

/** قيمة `datetime-local` بتوقيت الرياض (UTC+3 بلا توقيت صيفي). */
export function toRiyadhInput(date: Date): string {
  return new Date(date.getTime() + 3 * 3600_000).toISOString().slice(0, 16);
}

export function fromRiyadhInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+03:00`);
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * عُدّل الإعلان بعد آخر تجربة؟ الخادم يختم الوقتين بالقيمة نفسها عند التجربة،
 * فأي تعديل لاحق يجعل `updatedAt` أحدث.
 */
export function testIsStale(
  row: { lastTestSentAt: string | null; updatedAt: string } | null,
): boolean {
  if (!row?.lastTestSentAt) return true;
  return new Date(row.updatedAt).getTime() > new Date(row.lastTestSentAt).getTime() + 500;
}
