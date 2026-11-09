export type MailDraft = {
  subject: string;
  preheader: string;
  subtitle: string;
  greeting: string;
  body: string;
  actionText: string;
  ctaLabel: string;
  ctaUrl: string;
  recipients: string[];
};
export type Delivery = {
  id: string;
  email: string;
  status: string;
  lastError: string | null;
  sentAt: string | null;
};
export type MailRow = {
  id: string;
  subject: string;
  content: MailDraft;
  recipients: string[];
  state: string;
  revision: number;
  sender: string | null;
  html: string | null;
  createdAt: string;
  updatedAt: string;
  queuedAt: string | null;
  deliveries: Delivery[];
};
export type MailSummary = Omit<MailRow, "content" | "html" | "deliveries"> & {
  deliveries: { status: string }[];
};
export type MailSettings = {
  configured: boolean;
  sender: string;
  maxRecipients: number;
};
export function emptyDraft(): MailDraft {
  return {
    subject: "",
    preheader: "",
    subtitle: "",
    greeting: "",
    body: "",
    actionText: "",
    ctaLabel: "",
    ctaUrl: "",
    recipients: [],
  };
}
export function validEmail(value: string) {
  return (
    value.length <= 254 &&
    /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+\-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/.test(
      value,
    )
  );
}
export function parseRecipientInput(value: string, existing: string[] = []) {
  const tokens = value
    .split(/[\s,;،؛]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  const invalid = tokens.filter((item) => !validEmail(item));
  const emails = [...new Set([...existing, ...tokens.filter(validEmail)])];
  return { emails, invalid, overflow: emails.length > 100 };
}
export function recipientAddition(value: string, existing: string[]) {
  const parsed = parseRecipientInput(value, existing);
  if (parsed.overflow)
    return {
      recipients: existing,
      pending: value,
      error: "الحد الأقصى 100 مستلم. احذف بعض العناوين ثم أعد الإضافة.",
    };
  return {
    recipients: parsed.emails,
    pending: parsed.invalid.join(" "),
    error: parsed.invalid.length
      ? `راجع هذه العناوين: ${parsed.invalid.join("، ")}`
      : "",
  };
}
export function draftProblem(
  draft: MailDraft,
  requireReady = true,
): string | null {
  if (draft.recipients.length > 100) return "الحد الأقصى 100 مستلم لكل رسالة.";
  if (draft.recipients.some((email) => !validEmail(email)))
    return "راجع عناوين البريد غير الصحيحة.";
  if (
    requireReady &&
    (!draft.subject.trim() || !draft.body.trim() || !draft.recipients.length)
  )
    return "أضف مستلمًا وموضوعًا ومحتوى للرسالة.";
  if (Boolean(draft.ctaLabel.trim()) !== Boolean(draft.ctaUrl.trim()))
    return "أكمل نص الزر ورابطه معًا أو اتركهما فارغين.";
  if (draft.ctaUrl.trim()) {
    try {
      const url = new URL(draft.ctaUrl.trim());
      if (url.protocol !== "https:" || url.username || url.password)
        return "استخدم رابط HTTPS دون بيانات دخول.";
    } catch {
      return "رابط الزر غير صحيح.";
    }
  }
  return null;
}
export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "مسودة",
  PENDING: "في الانتظار",
  SENDING: "جارٍ الإرسال",
  SENT: "قَبِل المزوّد",
  FAILED: "تعذر الإرسال",
  UNCERTAIN: "غير مؤكد",
};
export function messageStatus(row: Pick<MailSummary, "state" | "deliveries">) {
  if (row.state === "DRAFT") return "DRAFT";
  if (row.deliveries.some((d) => d.status === "SENDING")) return "SENDING";
  if (row.deliveries.some((d) => d.status === "PENDING")) return "PENDING";
  if (row.deliveries.some((d) => d.status === "UNCERTAIN")) return "UNCERTAIN";
  if (row.deliveries.some((d) => d.status === "FAILED")) return "FAILED";
  return "SENT";
}
export const PRESETS: Array<{
  name: string;
  subject: string;
  subtitle: string;
  body: string;
}> = [
  {
    name: "مراسلة رسمية",
    subject: "",
    subtitle: "تواصل رسمي من فريق إترا",
    body: "",
  },
  {
    name: "دعوة",
    subject: "دعوة من إترا",
    subtitle: "يسعدنا حضوركم",
    body: "يسرّنا في إترا دعوتكم للمشاركة في [اسم الفعالية].\n\nالموعد: [التاريخ والوقت]\nالمكان: [الموقع أو رابط الحضور]\n\nنتطلع إلى لقائكم، ويسعدنا استقبال استفساراتكم.",
  },
  {
    name: "شراكة",
    subject: "فرصة شراكة مع إترا",
    subtitle: "نبني أثرًا تعليميًا معًا",
    body: "يسعدنا التواصل معكم لبحث فرص التعاون مع إترا في مجال التدريب التقني وتطوير المهارات.\n\nنقترح [تفاصيل التعاون المقترح]، ونتطلع إلى تنسيق لقاء لمناقشة الخطوات التالية.",
  },
  {
    name: "متابعة",
    subject: "متابعة تواصلنا السابق",
    subtitle: "نواصل ما بدأناه معكم",
    body: "إشارةً إلى تواصلنا السابق بخصوص [الموضوع]، نود المتابعة معكم بشأن [التفاصيل].\n\nيسعدنا معرفة مرئياتكم والإجابة عن أي استفسارات.",
  },
];
export function mailDate(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("ar-SA", {
        calendar: "gregory",
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Riyadh",
      }).format(new Date(value))
    : "—";
}
