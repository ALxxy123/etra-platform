import { ExternalAudienceImporter } from "./ExternalAudienceImporter";
import { AnnouncementDeliveries, AnnouncementDeliveryButton, type DeliveryCounts } from "./AnnouncementDeliveries";
import type { ExternalRecipient } from "./externalAudienceImport";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  CalendarClock,
  CheckCircle2,
  Copy,
  EyeOff,
  FlaskConical,
  Mail,
  Megaphone,
  Monitor,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { ImageUploader } from "../../components/ImageUploader/ImageUploader";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../../components/InputField/InputField";
import { Modal } from "../../components/Modal/Modal";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import {
  API_URL,
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
  useBackendUser,
} from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import {
  contentReady,
  ctaProblem,
  fromRiyadhInput,
  payloadFrom,
  testIsStale,
  toRiyadhInput,
  type AnnouncementDraft,
} from "./announcementStudioModel";
import "./announcement-studio.css";
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog';

/**
 * استوديو الإعلانات والحملات البريدية.
 *
 * مسودّة تُحفظ تلقائياً ← معاينة البريد الفعلي كما سيصل (يرسمها الخادم بالقالب
 * نفسه) ← تجربة إلى بريد الأدمن ← إرسال أو جدولة بعد نافذة تأكيد تعرض العدد
 * الحقيقي لمن سيصله. البريد يُرسَل في الخلفية على دفعات، والقائمة تعرض تقدّمه.
 */

type AnnouncementState = "DRAFT" | "SCHEDULED" | "SENDING" | "SENT" | "EXPIRED";

type AdminAnnouncement = {
  id: string;
  title: string;
  body: string;
  audience: string;
  externalAudience: boolean;
  externalRecipients?: ExternalRecipient[];
  isPublished: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  scheduledAt: string | null;
  lastTestSentAt: string | null;
  updatedAt: string;
  notifyInApp: boolean;
  sendEmail: boolean;
  imageUrls: string[];
  ctaLabel: string | null;
  ctaUrl: string | null;
  emailSubject: string | null;
  preheader: string | null;
  personalize: boolean;
  featuredCourseId: string | null;
  excludeEnrolled: boolean;
  notifiedCount: number;
  emailQueuedCount: number;
  emailedCount: number;
  emailFailedCount: number;
  pendingDeliveries?: number;
  state?: AnnouncementState;
  featuredCourse?: { id: string; title: string; slug: string } | null;
  createdBy?: { fullName: string } | null;
};

type AudiencePreview = {
  recipients: number;
  emailable: number;
  optedOut: number;
  unverified: number;
  registered?: number;
  mailConfigured: boolean;
};

type PublishedBootcamp = {
  course: { id: string; title: string; slug: string };
};

type Draft = AnnouncementDraft;

const MAX_IMAGES = 4;
const MAX_TEST_EMAILS = 5;
/** حصّة الخطة المجانية عند SNDR — نافذة التأكيد تنبّه قبل تجاوزها. */
const MAIL_MONTHLY_QUOTA = 3000;
const AUTOSAVE_MS = 1200;

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: "الجميع",
  STUDENTS: "الطلاب",
  MENTORS: "المرشدون",
  AMBASSADORS: "السفراء",
};

const STATE_BADGES: Record<
  AnnouncementState,
  { label: string; tone: "gray" | "info" | "warning" | "success" | "brand" }
> = {
  DRAFT: { label: "مسودّة", tone: "gray" },
  SCHEDULED: { label: "مجدول", tone: "info" },
  SENDING: { label: "يُرسَل الآن", tone: "warning" },
  SENT: { label: "أُرسل", tone: "success" },
  EXPIRED: { label: "انتهى عرضه", tone: "gray" },
};

const EMPTY: AdminAnnouncement[] = [];
const EMPTY_EXTERNAL: ExternalRecipient[] = [];
const NO_BOOTCAMPS: PublishedBootcamp[] = [];

function stateOf(row: AdminAnnouncement): AnnouncementState {
  if (row.state) return row.state;
  if (!row.isPublished) return row.scheduledAt ? "SCHEDULED" : "DRAFT";
  return "SENT";
}

function draftFrom(
  row: AdminAnnouncement | null,
  defaults: { notifyInApp: boolean; sendEmail: boolean },
): Draft {
  return {
    title: row?.title ?? "",
    body: row?.body ?? "",
    audience: row?.audience ?? "ALL",
    externalAudience: row?.externalAudience ?? false,
    externalRecipients: row?.externalRecipients ?? [],
    notifyInApp: row?.notifyInApp ?? defaults.notifyInApp,
    sendEmail: row?.sendEmail ?? defaults.sendEmail,
    imageUrls: row?.imageUrls ?? [],
    ctaLabel: row?.ctaLabel ?? "",
    ctaUrl: row?.ctaUrl ?? "",
    emailSubject: row?.emailSubject ?? "",
    preheader: row?.preheader ?? "",
    personalize: row?.personalize ?? true,
    featuredCourseId: row?.featuredCourseId ?? "",
    excludeEnrolled: row?.excludeEnrolled ?? true,
  };
}

const riyadhFormat = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Riyadh",
  calendar: "gregory",
});

function formatRiyadh(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? riyadhFormat.format(date) : "—";
}

// ─────────────────────────────── الصفحة ───────────────────────────────

export function AnnouncementStudio({
  title,
  subtitle,
  defaults,
}: {
  title: string;
  subtitle: string;
  defaults: { notifyInApp: boolean; sendEmail: boolean };
}) {
  const [editing, setEditing] = useState<AdminAnnouncement | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (editing) {
    return (
      <AnnouncementEditor
        key={editing === "new" ? "new" : editing.id}
        initial={editing === "new" ? null : editing}
        defaults={defaults}
        onClose={(message) => {
          setEditing(null);
          setNotice(message ?? null);
        }}
        onOpen={(row) => setEditing(row)}
      />
    );
  }

  return (
    <AnnouncementList
      title={title}
      subtitle={subtitle}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      onCreate={() => {
        setNotice(null);
        setEditing("new");
      }}
      onOpen={(row) => {
        setNotice(null);
        setEditing(row);
      }}
    />
  );
}

// ─────────────────────────────── القائمة ───────────────────────────────

function AnnouncementList({
  title,
  subtitle,
  notice,
  onDismissNotice,
  onCreate,
  onOpen,
}: {
  title: string;
  subtitle: string;
  notice: string | null;
  onDismissNotice: () => void;
  onCreate: () => void;
  onOpen: (row: AdminAnnouncement) => void;
}) {
  const resource = useBackendResource<AdminAnnouncement[]>({
    path: "/announcements/admin",
    initial: EMPTY,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل الإعلانات.",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = resource.retry;
  const sending = resource.data.some((row) => stateOf(row) === "SENDING");

  // تقدّم الإرسال يُحدَّث دورياً ما دامت حملةٌ تُرسَل.
  useEffect(() => {
    if (!sending) return;
    const timer = window.setInterval(reload, 6000);
    return () => window.clearInterval(timer);
  }, [sending, reload]);

  async function act(id: string, work: () => Promise<unknown>, failure: string) {
    setBusy(id);
    setError(null);
    try {
      await work();
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, failure));
    } finally {
      setBusy(null);
    }
  }

  async function duplicate(row: AdminAnnouncement) {
    setBusy(row.id);
    setError(null);
    try {
      const copy = await backendPost<AdminAnnouncement>(
        `/announcements/admin/${row.id}/duplicate`,
        {},
      );
      onOpen(copy);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر نسخ الإعلان."));
      setBusy(null);
    }
  }

  async function open(row: AdminAnnouncement) {
    if (!row.externalAudience) return onOpen(row);
    setBusy(row.id);
    setError(null);
    try {
      onOpen(await backendGet<AdminAnnouncement>(`/announcements/admin/${row.id}`));
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تحميل قائمة المستلمين."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <Button variant="primary" onClick={onCreate} data-announcement-create>
            <Plus size={18} aria-hidden /> إعلان جديد
          </Button>
        }
      />

      {notice ? (
        <div className="ann-alert ann-alert--success" role="status">
          <CheckCircle2 size={18} aria-hidden />
          <span>{notice}</span>
          <button type="button" onClick={onDismissNotice} aria-label="إغلاق التنبيه">
            <X size={16} aria-hidden />
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="ann-alert ann-alert--error" role="alert">
          <AlertTriangle size={18} aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      <DashboardResourceState
        state={resource}
        emptyTitle="لا توجد إعلانات بعد"
        emptyDescription="أنشئ أول إعلان: صورة جذّابة، رسالة واضحة، وزرّ يأخذ الناس إلى المعسكر."
        onRetry={reload}
      >
        {(rows) => (
          <div className="ann-list">
            {rows.map((row) => (
              <AnnouncementCard
                key={row.id}
                row={row}
                busy={busy === row.id}
                onOpen={() => void open(row)}
                onDuplicate={() => void duplicate(row)}
                onDeliveryReport={() => setReportId(row.id)}
                onEnd={() =>
                  void act(
                    row.id,
                    () => backendPost(`/announcements/admin/${row.id}/end`, {}),
                    "تعذّر إنهاء العرض.",
                  )
                }
                onUnschedule={() =>
                  void act(
                    row.id,
                    () => backendDelete(`/announcements/admin/${row.id}/schedule`),
                    "تعذّر إلغاء الجدولة.",
                  )
                }
                onRemove={async () => {
                  const warning =
                    stateOf(row) === "SENDING"
                      ? "الحملة تُرسَل الآن — الحذف يوقف ما لم يُرسل بعد. متابعة؟"
                      : "حذف هذا الإعلان نهائياً؟";
                  if (!(await confirmDialog(warning))) return;
                  void act(
                    row.id,
                    () => backendDelete(`/announcements/admin/${row.id}`),
                    "تعذّر حذف الإعلان.",
                  );
                }}
              />
            ))}
          </div>
        )}
      </DashboardResourceState>
      {reportId ? <AnnouncementDeliveries id={reportId} onClose={() => {
        const openerId = reportId;
        setReportId(null);
        window.requestAnimationFrame(() => {
          const opener = document.querySelector<HTMLButtonElement>(`[data-delivery-report="${CSS.escape(openerId)}"]`);
          (opener ?? document.querySelector<HTMLButtonElement>("[data-announcement-create]"))?.focus();
        });
      }} onCounts={reload} /> : null}
    </Container>
  );
}

function AnnouncementCard({
  row,
  busy,
  onOpen,
  onDuplicate,
  onDeliveryReport,
  onEnd,
  onUnschedule,
  onRemove,
}: {
  row: AdminAnnouncement;
  busy: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onDeliveryReport: () => void;
  onEnd: () => void;
  onUnschedule: () => void;
  onRemove: () => void;
}) {
  const state = stateOf(row);
  const badge = STATE_BADGES[state];
  const progress =
    row.emailQueuedCount > 0
      ? Math.min(
          100,
          Math.round(
            ((row.emailQueuedCount - (row.pendingDeliveries ?? 0)) / row.emailQueuedCount) * 100,
          ),
        )
      : 0;
  const editable = !row.isPublished;
  const showing =
    row.isPublished && row.notifyInApp && state !== "EXPIRED";

  return (
    <article className="ann-card">
      <button type="button" className="ann-card__thumb" onClick={onOpen} aria-label={`فتح: ${row.title}`}>
        {row.imageUrls[0] ? (
          <img src={row.imageUrls[0]} alt="" loading="lazy" />
        ) : (
          <span className="ann-card__placeholder" aria-hidden>
            <Megaphone size={30} />
          </span>
        )}
      </button>
      <div className="ann-card__body">
        <div className="ann-card__head">
          <Badge tone={badge.tone}>{badge.label}</Badge>
          <span className="ann-card__channels">
            {row.notifyInApp ? (
              <span title="داخل المنصة">
                <Bell size={15} aria-hidden /> المنصة
              </span>
            ) : null}
            {row.sendEmail ? (
              <span title="البريد">
                <Mail size={15} aria-hidden /> البريد
              </span>
            ) : null}
          </span>
        </div>
        <h3 className="ann-card__title">
          <button type="button" onClick={onOpen}>
            {row.title}
          </button>
        </h3>
        <p className="ann-card__meta">
          <Users size={14} aria-hidden /> {row.externalAudience ? "قائمة Excel" : AUDIENCE_LABELS[row.audience] ?? row.audience}
          {row.featuredCourse ? <> · يروّج لـ«{row.featuredCourse.title}»</> : null}
        </p>

        {state === "SCHEDULED" ? (
          <p className="ann-card__stat">
            <CalendarClock size={15} aria-hidden /> يُرسل {formatRiyadh(row.scheduledAt)}
          </p>
        ) : null}
        {row.isPublished ? (
          <p className="ann-card__stat">
            {row.notifyInApp ? <>{formatArNumber(row.notifiedCount)} إشعار</> : null}
            {row.notifyInApp && row.sendEmail ? " · " : null}
            {row.sendEmail ? (
              <>
                {formatArNumber(row.emailedCount)} من {formatArNumber(row.emailQueuedCount)} بريد
                {row.emailFailedCount > 0 ? (
                  <span className="ann-card__failed"> · {formatArNumber(row.emailFailedCount)} تعذّر</span>
                ) : null}
              </>
            ) : null}
            <span className="ann-card__when"> · {formatRiyadh(row.publishedAt)}</span>
          </p>
        ) : null}
        {state === "SENDING" ? (
          <div className="ann-card__progress">
            <progress max={100} value={progress} aria-label="تقدّم إرسال البريد" />
            <span>{formatArNumber(progress)}٪</span>
          </div>
        ) : null}

        <div className="ann-card__actions">
          <Button size="sm" variant={editable ? "primary" : "secondary"} onClick={onOpen} disabled={busy}>
            {editable ? "تعديل" : "عرض"}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDuplicate} disabled={busy}>
            <Copy size={15} aria-hidden /> نسخ
          </Button>
          {row.isPublished && row.sendEmail ? <Button variant="secondary" size="sm" onClick={onDeliveryReport} data-delivery-report={row.id}><Mail size={16} aria-hidden /> المستلمون وإعادة الإرسال</Button> : null}
          {state === "SCHEDULED" ? (
            <Button size="sm" variant="ghost" onClick={onUnschedule} disabled={busy}>
              إلغاء الجدولة
            </Button>
          ) : null}
          {showing ? (
            <Button size="sm" variant="ghost" onClick={onEnd} disabled={busy}>
              <EyeOff size={15} aria-hidden /> إنهاء العرض
            </Button>
          ) : null}
          <Button size="sm" variant="danger" onClick={onRemove} disabled={busy}>
            <Trash2 size={15} aria-hidden /> حذف
          </Button>
        </div>
      </div>
    </article>
  );
}

// ─────────────────────────────── المحرّر ───────────────────────────────

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function AnnouncementEditor({
  initial,
  defaults,
  onClose,
  onOpen,
}: {
  initial: AdminAnnouncement | null;
  defaults: { notifyInApp: boolean; sendEmail: boolean };
  onClose: (notice?: string) => void;
  onOpen: (row: AdminAnnouncement) => void;
}) {
  const user = useBackendUser();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(initial, defaults));
  const [record, setRecord] = useState<AdminAnnouncement | null>(initial);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadKey, setUploadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [dialog, setDialog] = useState<"test" | "send" | "schedule" | null>(null);

  const draftRef = useRef(draft);
  const recordRef = useRef(record);
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<AdminAnnouncement | null> | null>(null);
  const timerRef = useRef<number | null>(null);
  const [previewVersion, setPreviewVersion] = useState(0);

  const readOnly = Boolean(record?.isPublished);

  const bootcamps = useBackendResource<PublishedBootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "",
  });

  const save = useCallback(async (): Promise<AdminAnnouncement | null> => {
    if (savingRef.current) await savingRef.current;
    if (!dirtyRef.current) return recordRef.current;
    const current = draftRef.current;
    if (!contentReady(current)) {
      setSaveState("dirty");
      return recordRef.current;
    }
    dirtyRef.current = false;
    setSaveState("saving");
    const work = (async () => {
      try {
        const payload = payloadFrom(current);
        const existing = recordRef.current;
        const saved = existing
          ? await backendPatch<AdminAnnouncement>(`/announcements/admin/${existing.id}`, payload)
          : await backendPost<AdminAnnouncement>("/announcements/admin", {
              ...payload,
              publish: false,
            });
        const merged = { ...existing, ...saved } as AdminAnnouncement;
        recordRef.current = merged;
        setRecord(merged);
        setSaveState(dirtyRef.current ? "dirty" : "saved");
        setError(null);
        setPreviewVersion((value) => value + 1);
        return merged;
      } catch (err) {
        dirtyRef.current = true;
        setSaveState("error");
        setError(backendErrorMessage(err, "تعذّر حفظ المسودّة."));
        return null;
      } finally {
        savingRef.current = null;
      }
    })();
    savingRef.current = work;
    const result = await work;
    if (dirtyRef.current && timerRef.current === null) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void save();
      }, AUTOSAVE_MS);
    }
    return result;
  }, []);

  const flush = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    return save();
  }, [save]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function update(patch: Partial<Draft>) {
    if (readOnly) return;
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    dirtyRef.current = true;
    setSaveState("dirty");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void save();
    }, AUTOSAVE_MS);
  }

  async function back() {
    if (!readOnly && (dirtyRef.current || savingRef.current)) {
      if (!contentReady(draftRef.current)) {
        if (!(await confirmDialog("التعديلات غير محفوظة (العنوان والمحتوى مطلوبان). الخروج دون حفظها؟"))) return;
      } else {
        const saved = await flush();
        // لا نفقد المسودة عند خطأ شبكة، أو تعديلات وصلت أثناء انتظار الحفظ.
        if (!saved || dirtyRef.current) return;
      }
    }
    onClose();
  }

  async function reloadRecord() {
    const id = recordRef.current?.id;
    if (!id) return;
    try {
      const fresh = await backendGet<AdminAnnouncement>(`/announcements/admin/${id}`);
      recordRef.current = fresh;
      setRecord(fresh);
    } catch {
      /* الحالة المحلية تكفي حتى التحديث التالي */
    }
  }

  const problems = useMemo(() => {
    const list: string[] = [];
    if (draft.title.trim().length < 3) list.push("العنوان (٣ أحرف على الأقل)");
    if (draft.body.trim().length < 3) list.push("المحتوى (٣ أحرف على الأقل)");
    if (!draft.notifyInApp && !draft.sendEmail) list.push("قناة واحدة على الأقل");
    if (draft.externalAudience && !draft.externalRecipients?.length) list.push("قائمة مستلمين من Excel");
    const cta = ctaProblem(draft);
    if (cta) list.push("زرّ الدعوة");
    return list;
  }, [draft]);

  const featured = bootcamps.data.find((row) => row.course.id === draft.featuredCourseId);
  const state = record ? stateOf(record) : "DRAFT";

  function moveImage(index: number, delta: number) {
    const list = [...draftRef.current.imageUrls];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target]!, list[index]!];
    update({ imageUrls: list });
  }

  return (
    <Container>
      <div className="ann-editor__topbar">
        <Button variant="ghost" onClick={() => void back()}>
          <ArrowRight size={18} aria-hidden /> كل الإعلانات
        </Button>
        <div className="ann-editor__status">
          <Badge tone={STATE_BADGES[state].tone}>{STATE_BADGES[state].label}</Badge>
          {!readOnly ? <SaveIndicator state={saveState} /> : null}
        </div>
      </div>

      <h1 className="etra-h2 ann-editor__heading">
        {readOnly ? record?.title : record ? "تحرير الإعلان" : "إعلان جديد"}
      </h1>

      {error ? (
        <div className="ann-alert ann-alert--error" role="alert">
          <AlertTriangle size={18} aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="ann-alert ann-alert--success" role="status">
          <CheckCircle2 size={18} aria-hidden />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق التنبيه">
            <X size={16} aria-hidden />
          </button>
        </div>
      ) : null}

      {readOnly && record ? (
        <PublishedSummary record={record} onDuplicate={async () => {
          try {
            const copy = await backendPost<AdminAnnouncement>(`/announcements/admin/${record.id}/duplicate`, {});
            onOpen(copy);
          } catch (err) {
            setError(backendErrorMessage(err, "تعذّر نسخ الإعلان."));
          }
        }} />
      ) : null}

      {record?.scheduledAt && !record.isPublished ? (
        <div className="ann-alert ann-alert--info" role="status">
          <CalendarClock size={18} aria-hidden />
          <span>
            مجدول للإرسال {formatRiyadh(record.scheduledAt)} (بتوقيت الرياض). تعديلاتك تُحفظ وتُرسل بالموعد نفسه.
          </span>
        </div>
      ) : null}

      <div className="ann-editor">
        <div className="ann-editor__form">
          {!readOnly ? (
            <>
              <Card className="ann-section">
                <SectionTitle step="١" title="الرسالة" hint="ما يقرؤه الناس — واضح وقصير ويدعو لفعل واحد." />
                <InputField
                  label="العنوان"
                  value={draft.title}
                  maxLength={200}
                  placeholder="مثال: التسجيل مفتوح في معسكر الأمن السيبراني"
                  onChange={(e) => update({ title: e.target.value })}
                />
                <TextAreaField
                  label="المحتوى"
                  rows={8}
                  value={draft.body}
                  maxLength={5000}
                  placeholder={"اكتب رسالتك هنا…\n\n- نقطة تميّز المعسكر\n- نقطة ثانية"}
                  hint="سطر فارغ يبدأ فقرة جديدة · الأسطر التي تبدأ بـ «- » تصير نقاطاً · **نص** يصير عريضاً"
                  onChange={(e) => update({ body: e.target.value })}
                />
              </Card>

              <Card className="ann-section">
                <SectionTitle
                  step="٢"
                  title="الصور"
                  hint={`حتى ${formatArNumber(MAX_IMAGES)} صور. الأولى تظهر كبيرة أعلى الرسالة، والبقية بعد النص.`}
                />
                {draft.imageUrls.length ? (
                  <ul className="ann-images">
                    {draft.imageUrls.map((url, index) => (
                      <li key={url} className="ann-images__item">
                        <img src={url} alt={`صورة ${index + 1}`} />
                        {index === 0 ? <span className="ann-images__hero">الرئيسية</span> : null}
                        <div className="ann-images__tools">
                          <button
                            type="button"
                            onClick={() => moveImage(index, -1)}
                            disabled={index === 0}
                            aria-label="تقديم الصورة"
                          >
                            <ArrowUp size={16} aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveImage(index, 1)}
                            disabled={index === draft.imageUrls.length - 1}
                            aria-label="تأخير الصورة"
                          >
                            <ArrowDown size={16} aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              update({
                                imageUrls: draftRef.current.imageUrls.filter((_, i) => i !== index),
                              })
                            }
                            aria-label="إزالة الصورة"
                          >
                            <Trash2 size={16} aria-hidden />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {draft.imageUrls.length < MAX_IMAGES ? (
                  <ImageUploader
                    key={uploadKey}
                    spec="announcement"
                    label={draft.imageUrls.length ? "إضافة صورة أخرى" : "الصورة الرئيسية"}
                    value={null}
                    onBusyChange={setUploading}
                    onChange={(url) => {
                      if (!url) return;
                      update({ imageUrls: [...draftRef.current.imageUrls, url] });
                      setUploadKey((value) => value + 1);
                    }}
                  />
                ) : null}
              </Card>

              <Card className="ann-section">
                <SectionTitle
                  step="٣"
                  title="الترويج والزرّ"
                  hint="اختر معسكراً فتظهر بطاقته في البريد بموعده وسعره ومقاعده الحقيقية لحظة الإرسال."
                />
                <SelectField
                  label="المعسكر المروَّج (اختياري)"
                  value={draft.featuredCourseId}
                  onChange={(e) => update({ featuredCourseId: e.target.value })}
                >
                  <option value="">بلا معسكر</option>
                  {bootcamps.data.map((row) => (
                    <option key={row.course.id} value={row.course.id}>
                      {row.course.title}
                    </option>
                  ))}
                </SelectField>
                {draft.featuredCourseId ? (
                  <label className="ann-check">
                    <input
                      type="checkbox"
                      checked={draft.excludeEnrolled}
                      onChange={(e) => update({ excludeEnrolled: e.target.checked })}
                    />
                    <span>
                      <strong>لا ترسله لمن اشترك فعلاً في المعسكر</strong>
                      <small>من اشترى لا يحتاج دعوة للشراء.</small>
                    </span>
                  </label>
                ) : null}
                <div className="ann-grid-2">
                  <InputField
                    label="نص الزرّ"
                    value={draft.ctaLabel}
                    maxLength={40}
                    placeholder="سجّل الآن"
                    onChange={(e) => update({ ctaLabel: e.target.value })}
                  />
                  <InputField
                    label="رابط الزرّ"
                    value={draft.ctaUrl}
                    maxLength={500}
                    dir="ltr"
                    placeholder="/bootcamps"
                    error={ctaProblem(draft) ?? undefined}
                    onChange={(e) => update({ ctaUrl: e.target.value })}
                  />
                </div>
                {featured ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      update({
                        ctaLabel: draftRef.current.ctaLabel || "سجّل الآن",
                        ctaUrl: `/bootcamps/${featured.course.slug}`,
                      })
                    }
                  >
                    استخدم رابط «{featured.course.title}»
                  </Button>
                ) : null}
              </Card>

              <Card className="ann-section">
                <SectionTitle step="٤" title="الجمهور والقنوات" />
                <SelectField label="مصدر الجمهور" value={draft.externalAudience ? "external" : "platform"}
                  onChange={(e) => update(e.target.value === "external"
                    ? { externalAudience: true, notifyInApp: false, sendEmail: true }
                    : { externalAudience: false })}>
                  <option value="platform">المسجلون في المنصة</option>
                  <option value="external">جمهور من ملف Excel</option>
                </SelectField>
                {draft.externalAudience ? <ExternalAudienceImporter recipients={draft.externalRecipients ?? []}
                  onChange={(externalRecipients) => update({ externalRecipients })} /> : <SelectField
                  label="الجمهور"
                  value={draft.audience}
                  onChange={(e) => update({ audience: e.target.value })}
                >
                  <option value="ALL">الجميع</option>
                  <option value="STUDENTS">الطلاب</option>
                  <option value="MENTORS">المرشدون</option>
                  <option value="AMBASSADORS">السفراء</option>
                </SelectField>}
                <div className="ann-channels">
                  <label className={`ann-channel${draft.notifyInApp ? " is-on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={draft.externalAudience}
                      checked={draft.notifyInApp}
                      onChange={(e) => update({ notifyInApp: e.target.checked })}
                    />
                    <Bell size={20} aria-hidden />
                    <span>
                      <strong>داخل المنصة</strong>
                      <small>إشعار وشريط أعلى لوحة كل مستخدم</small>
                    </span>
                  </label>
                  <label className={`ann-channel${draft.sendEmail ? " is-on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={draft.externalAudience}
                      checked={draft.sendEmail}
                      onChange={(e) => update({ sendEmail: e.target.checked })}
                    />
                    <Mail size={20} aria-hidden />
                    <span>
                      <strong>البريد الإلكتروني</strong>
                      <small>رسالة بالتصميم الذي تراه في المعاينة</small>
                    </span>
                  </label>
                </div>
                <AudienceCounter
                  externalAudience={draft.externalAudience ?? false}
                  externalRecipients={draft.externalRecipients ?? EMPTY_EXTERNAL}
                  audience={draft.audience}
                  featuredCourseId={draft.featuredCourseId}
                  excludeEnrolled={draft.excludeEnrolled}
                  sendEmail={draft.sendEmail}
                />
              </Card>

              {draft.sendEmail ? (
                <Card className="ann-section">
                  <SectionTitle step="٥" title="إعدادات البريد" hint="ما يراه الشخص في صندوق الوارد قبل أن يفتح الرسالة." />
                  <InputField
                    label="موضوع الرسالة"
                    value={draft.emailSubject}
                    maxLength={200}
                    placeholder={draft.title || "يُستعمل العنوان إن تُرك فارغاً"}
                    onChange={(e) => update({ emailSubject: e.target.value })}
                  />
                  <InputField
                    label="سطر المعاينة"
                    value={draft.preheader}
                    maxLength={160}
                    placeholder="يظهر بجانب الموضوع — أول سطر من المحتوى إن تُرك فارغاً"
                    onChange={(e) => update({ preheader: e.target.value })}
                  />
                  <label className="ann-check">
                    <input
                      type="checkbox"
                      checked={draft.personalize}
                      onChange={(e) => update({ personalize: e.target.checked })}
                    />
                    <span>
                      <strong>ابدأ بالتحية باسم المستلم</strong>
                      <small>«مرحباً سارة،» — الرسالة الشخصية تُقرأ أكثر.</small>
                    </span>
                  </label>
                </Card>
              ) : null}
            </>
          ) : null}
        </div>

        <aside className="ann-editor__preview" aria-label="معاينة البريد">
          <EmailPreview
            record={record}
            version={previewVersion}
            subject={(draft.emailSubject.trim() || draft.title.trim()) || "موضوع الرسالة"}
            preheader={
              draft.preheader.trim() ||
              draft.body.split("\n").find((line) => line.trim())?.replace(/\*\*/g, "").trim() ||
              ""
            }
          />
        </aside>
      </div>

      {!readOnly ? (
        <div className="ann-actionbar">
          <div className="ann-actionbar__hint">
            {problems.length ? (
              <span>
                <AlertTriangle size={16} aria-hidden /> أكمل: {problems.join("، ")}
              </span>
            ) : uploading ? (
              <span>أنهِ رفع الصورة أولاً</span>
            ) : record && !testIsStale(record) ? (
              <span className="is-ok">
                <CheckCircle2 size={16} aria-hidden /> أُرسلت تجربة بعد آخر تعديل
              </span>
            ) : draft.sendEmail ? (
              <span>أرسل تجربة إلى بريدك قبل الإرسال للجميع</span>
            ) : null}
          </div>
          <div className="ann-actionbar__buttons">
            {draft.sendEmail ? (
              <Button
                variant="secondary"
                disabled={problems.length > 0 || uploading}
                onClick={() => setDialog("test")}
              >
                <FlaskConical size={17} aria-hidden /> إرسال تجربة
              </Button>
            ) : null}
            <Button
              variant="secondary"
              disabled={problems.length > 0 || uploading}
              onClick={() => setDialog("schedule")}
            >
              <CalendarClock size={17} aria-hidden /> {record?.scheduledAt ? "تغيير الموعد" : "جدولة"}
            </Button>
            <Button
              variant="primary"
              disabled={problems.length > 0 || uploading}
              onClick={() => setDialog("send")}
            >
              <Send size={17} aria-hidden /> {draft.sendEmail ? "إرسال الآن" : "نشر الآن"}
            </Button>
          </div>
        </div>
      ) : null}

      <TestDialog
        open={dialog === "test"}
        defaultEmail={user?.email ?? ""}
        onClose={() => setDialog(null)}
        onSend={async (emails) => {
          const saved = await flush();
          if (!saved) throw new Error("احفظ الإعلان أولاً — العنوان والمحتوى مطلوبان.");
          const result = await backendPost<{ sent: number; failed: string[] }>(
            `/announcements/admin/${saved.id}/test`,
            { emails },
          );
          await reloadRecord();
          if (result.failed.length) {
            throw new Error(`لم يقبل مزوّد البريد الرسالة إلى: ${result.failed.join("، ")}`);
          }
          setNotice(
            `أُرسلت التجربة إلى ${emails.join("، ")} — افتحها على الجوال والحاسوب وتأكّد من كل شيء.`,
          );
        }}
      />

      <SendDialog
        open={dialog === "send" || dialog === "schedule"}
        mode={dialog === "schedule" ? "schedule" : "now"}
        draft={draft}
        record={record}
        onClose={() => setDialog(null)}
        onConfirm={async (scheduledAt) => {
          const saved = await flush();
          if (!saved) throw new Error("تعذّر حفظ الإعلان قبل الإرسال.");
          if (scheduledAt) {
            await backendPost(`/announcements/admin/${saved.id}/schedule`, {
              scheduledAt: scheduledAt.toISOString(),
            });
            onClose(`جُدول «${saved.title}» للإرسال ${formatRiyadh(scheduledAt.toISOString())}.`);
            return;
          }
          const published = await backendPost<AdminAnnouncement>(
            `/announcements/admin/${saved.id}/publish`,
            {},
          );
          const parts: string[] = [];
          if (published.notifyInApp) parts.push(`${formatArNumber(published.notifiedCount)} إشعار داخل المنصة`);
          if (published.sendEmail) {
            parts.push(`${formatArNumber(published.emailQueuedCount)} رسالة بريد بدأ إرسالها`);
          }
          onClose(`نُشر «${published.title}»: ${parts.join(" و")}.`);
        }}
      />
    </Container>
  );
}

function SectionTitle({ step, title, hint }: { step: string; title: string; hint?: string }) {
  return (
    <div className="ann-section__title">
      <span className="ann-section__step" aria-hidden>
        {step}
      </span>
      <div>
        <h2>{title}</h2>
        {hint ? <p>{hint}</p> : null}
      </div>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const label =
    state === "saving"
      ? "جارٍ الحفظ…"
      : state === "saved"
        ? "حُفظت المسودّة"
        : state === "dirty"
          ? "تغييرات لم تُحفظ بعد"
          : state === "error"
            ? "تعذّر الحفظ"
            : "";
  if (!label) return null;
  return (
    <span className={`ann-save ann-save--${state}`} role="status" aria-live="polite">
      {label}
    </span>
  );
}

function PublishedSummary({
  record,
  onDuplicate,
}: {
  record: AdminAnnouncement;
  onDuplicate: () => void;
}) {
  const [counts, setCounts] = useState<DeliveryCounts | null>(null);
  return (
    <Card className="ann-summary">
      <div className="ann-summary__stats">
        {record.notifyInApp ? (
          <div>
            <strong>{formatArNumber(record.notifiedCount)}</strong>
            <span>إشعار داخل المنصة</span>
          </div>
        ) : null}
        {record.sendEmail ? (
          <>
            <div>
              <strong>{formatArNumber(counts?.SENT ?? record.emailedCount)}</strong>
              <span>بريد قبله المزوّد</span>
            </div>
            <div>
              <strong>{formatArNumber(record.emailQueuedCount)}</strong>
              <span>في قائمة الإرسال</span>
            </div>
            {(counts?.FAILED ?? record.emailFailedCount) > 0 ? (
              <div className="is-failed">
                <strong>{formatArNumber(counts?.FAILED ?? record.emailFailedCount)}</strong>
                <span>تعذّر إرساله</span>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <p className="ann-summary__note">
        نُشر {formatRiyadh(record.publishedAt)} · {record.externalAudience ? "جمهور ملف Excel" : AUDIENCE_LABELS[record.audience] ?? record.audience}. الإعلان
        المنشور لا يُعدَّل — انسخه لإعادة إرساله بتعديلات.
      </p>
      <div className="ann-deliveries__actions">
        {record.sendEmail ? <AnnouncementDeliveryButton id={record.id} onCounts={setCounts} /> : null}
        <Button variant="secondary" onClick={onDuplicate}>
          <Copy size={16} aria-hidden /> نسخ إلى مسودّة جديدة
        </Button>
      </div>
    </Card>
  );
}

function AudienceCounter({
  externalAudience,
  externalRecipients,
  audience,
  featuredCourseId,
  excludeEnrolled,
  sendEmail,
}: {
  externalAudience: boolean;
  externalRecipients: ExternalRecipient[];
  audience: string;
  featuredCourseId: string;
  excludeEnrolled: boolean;
  sendEmail: boolean;
}) {
  const [preview, setPreview] = useState<AudiencePreview | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreview(null);
      backendPost<AudiencePreview>("/announcements/admin/audience-preview", {
        externalAudience,
        externalRecipients,
        audience,
        featuredCourseId: featuredCourseId || null,
        excludeEnrolled,
      })
        .then((value) => {
          if (!cancelled) setPreview(value);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [audience, featuredCourseId, excludeEnrolled, externalAudience, externalRecipients]);

  if (!preview) return null;
  return (
    <div className="ann-audience" role="status" aria-live="polite">
      <Users size={18} aria-hidden />
      <span>
        يصل إلى <strong>{formatArNumber(preview.recipients)}</strong> {externalAudience ? "مستلم في القائمة" : "مستخدم"}
        {sendEmail ? (
          <>
            {" "}· <strong>{formatArNumber(preview.emailable)}</strong> رسالة بريد
            {preview.optedOut + preview.unverified > 0 ? (
              <small>
                {" "}
                (مستبعد من البريد: {formatArNumber(preview.optedOut)} أوقفوا بريد الإعلانات،{" "}
                {formatArNumber(preview.unverified)} بريدهم غير مؤكَّد)
              </small>
            ) : null}
          </>
        ) : null}
      </span>
      {externalAudience && Boolean(preview.registered) ? <p>استُبعد {formatArNumber(preview.registered!)} عنوان مسجل في المنصة.</p> : null}
      {sendEmail && !preview.mailConfigured ? (
        <p className="ann-audience__warn">
          <AlertTriangle size={15} aria-hidden /> مزوّد البريد غير مضبوط على الخادم — لن يُرسل بريد.
        </p>
      ) : null}
    </div>
  );
}

function EmailPreview({
  record,
  version,
  subject,
  preheader,
}: {
  record: AdminAnnouncement | null;
  version: number;
  subject: string;
  preheader: string;
}) {
  const [device, setDevice] = useState<"mobile" | "desktop">("desktop");
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const id = record?.id ?? null;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    backendPost<{ token: string }>(`/announcements/admin/${id}/preview-link`, {})
      .then(({ token }) => {
        if (cancelled) return;
        setFailed(false);
        setSrc(`${API_URL}/announcements/preview/${encodeURIComponent(token)}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, version, refreshKey]);

  return (
    <div className="ann-preview">
      <div className="ann-preview__bar">
        <strong>معاينة البريد</strong>
        <div className="ann-preview__devices" role="group" aria-label="حجم المعاينة">
          <button
            type="button"
            className={device === "desktop" ? "is-active" : ""}
            aria-pressed={device === "desktop"}
            onClick={() => setDevice("desktop")}
          >
            <Monitor size={16} aria-hidden /> حاسوب
          </button>
          <button
            type="button"
            className={device === "mobile" ? "is-active" : ""}
            aria-pressed={device === "mobile"}
            onClick={() => setDevice("mobile")}
          >
            <Smartphone size={16} aria-hidden /> جوال
          </button>
          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            aria-label="تحديث المعاينة"
            disabled={!id}
          >
            <RefreshCw size={16} aria-hidden />
          </button>
        </div>
      </div>

      <div className="ann-preview__inbox" aria-label="كما يظهر في صندوق الوارد">
        <span className="ann-preview__avatar" aria-hidden>
          إ
        </span>
        <div>
          <strong>إترا</strong>
          <p>
            <b>{subject}</b>
            {preheader ? <span> — {preheader}</span> : null}
          </p>
        </div>
      </div>

      <div className={`ann-preview__frame ann-preview__frame--${device}`}>
        {id && src && !failed ? (
          <iframe
            key={src}
            title="معاينة رسالة البريد"
            src={src}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="ann-preview__empty">
            <Mail size={30} aria-hidden />
            <p>
              {failed
                ? "تعذّر تحميل المعاينة — اضغط تحديث."
                : "اكتب العنوان والمحتوى، وتظهر هنا الرسالة كما ستصل تماماً."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function TestDialog({
  open,
  defaultEmail,
  onClose,
  onSend,
}: {
  open: boolean;
  defaultEmail: string;
  onClose: () => void;
  onSend: (emails: string[]) => Promise<void>;
}) {
  const [value, setValue] = useState(defaultEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue((current) => current || defaultEmail);
      setError(null);
    }
  }, [open, defaultEmail]);

  const emails = value
    .split(/[\s,،;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  const invalid = emails.filter((item) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));

  async function send() {
    if (!emails.length) return setError("اكتب بريداً واحداً على الأقل.");
    if (invalid.length) return setError(`عنوان غير صالح: ${invalid.join("، ")}`);
    if (emails.length > MAX_TEST_EMAILS) {
      return setError(`التجربة تصل إلى ${formatArNumber(MAX_TEST_EMAILS)} عناوين على الأكثر.`);
    }
    setBusy(true);
    setError(null);
    try {
      await onSend([...new Set(emails)]);
      onClose();
    } catch (err) {
      setError(backendErrorMessage(err, err instanceof Error ? err.message : "تعذّر إرسال التجربة."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title="إرسال تجربة"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            إلغاء
          </Button>
          <Button variant="primary" onClick={() => void send()} disabled={busy}>
            <FlaskConical size={17} aria-hidden /> {busy ? "جارٍ الإرسال…" : "أرسل التجربة"}
          </Button>
        </>
      }
    >
      <p className="ann-dialog__lead">
        تصل الرسالة نفسها التي سيستلمها الناس، وموضوعها يبدأ بـ«[تجربة]». افتحها على الجوال وعلى الحاسوب
        وتأكّد من الصور والروابط قبل الإرسال للجميع.
      </p>
      <TextAreaField
        label={`إلى (حتى ${formatArNumber(MAX_TEST_EMAILS)} عناوين، كل عنوان في سطر)`}
        rows={3}
        dir="ltr"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={error ?? undefined}
      />
    </Modal>
  );
}

function SendDialog({
  open,
  mode,
  draft,
  record,
  onClose,
  onConfirm,
}: {
  open: boolean;
  mode: "now" | "schedule";
  draft: Draft;
  record: AdminAnnouncement | null;
  onClose: () => void;
  onConfirm: (scheduledAt: Date | null) => Promise<void>;
}) {
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPreview(null);
    const initial = record?.scheduledAt
      ? new Date(record.scheduledAt)
      : new Date(Date.now() + 60 * 60_000);
    setWhen(toRiyadhInput(initial));
    backendPost<AudiencePreview>("/announcements/admin/audience-preview", {
      externalAudience: draft.externalAudience ?? false,
      externalRecipients: draft.externalRecipients ?? [],
      audience: draft.audience,
      featuredCourseId: draft.featuredCourseId || null,
      excludeEnrolled: draft.excludeEnrolled,
    })
      .then(setPreview)
      .catch(() => setPreview(null));
    // يُعاد الحساب عند كل فتح فقط — الأرقام لحظة التأكيد لا لحظة الكتابة.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const staleTest = draft.sendEmail && testIsStale(record);
  const overQuota = draft.sendEmail && (preview?.emailable ?? 0) > MAIL_MONTHLY_QUOTA;
  const mailMissing = draft.sendEmail && preview && !preview.mailConfigured;

  async function confirm() {
    let at: Date | null = null;
    if (mode === "schedule") {
      at = fromRiyadhInput(when);
      if (!at) return setError("اختر تاريخاً ووقتاً صالحين.");
      if (at.getTime() < Date.now() + 2 * 60_000) {
        return setError("اختر موعداً بعد دقيقتين على الأقل — أو أرسل الآن.");
      }
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(at);
    } catch (err) {
      setError(backendErrorMessage(err, err instanceof Error ? err.message : "تعذّر الإرسال."));
      setBusy(false);
    }
  }

  const reach = preview
    ? [
        draft.notifyInApp ? `${formatArNumber(preview.recipients)} إشعار داخل المنصة` : null,
        draft.sendEmail ? `${formatArNumber(preview.emailable)} رسالة بريد` : null,
      ]
        .filter(Boolean)
        .join(" و")
    : "…";

  return (
    <Modal
      open={open}
      title={mode === "schedule" ? "جدولة الإرسال" : "تأكيد الإرسال"}
      onClose={() => (busy ? undefined : onClose())}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            رجوع
          </Button>
          <Button
            variant="primary"
            onClick={() => void confirm()}
            disabled={busy || !preview || Boolean(mailMissing) || Boolean(draft.externalAudience && !preview.emailable)}
          >
            {mode === "schedule" ? <CalendarClock size={17} aria-hidden /> : <Send size={17} aria-hidden />}{" "}
            {busy ? "جارٍ التنفيذ…" : mode === "schedule" ? "تأكيد الجدولة" : `أرسل الآن إلى ${reach}`}
          </Button>
        </>
      }
    >
      <div className="ann-dialog">
        <p className="ann-dialog__lead">
          «{draft.title.trim()}» إلى <strong>{draft.externalAudience ? "جمهور ملف Excel" : AUDIENCE_LABELS[draft.audience]}</strong>: {reach}.
        </p>
        {preview && draft.sendEmail && preview.optedOut + preview.unverified > 0 ? (
          <p className="ann-dialog__muted">
            لا يُراسَل بالبريد {formatArNumber(preview.optedOut)} أوقفوا بريد الإعلانات و
            {formatArNumber(preview.unverified)} بريدهم غير مؤكَّد — ويصلهم الإشعار داخل المنصة إن كان مفعّلاً.
          </p>
        ) : null}

        {draft.externalAudience && preview && Boolean(preview.registered) ? <p>استُبعد {formatArNumber(preview.registered!)} عنوان مسجل في المنصة.</p> : null}
        {staleTest ? (
          <div className="ann-alert ann-alert--warn">
            <AlertTriangle size={18} aria-hidden />
            <span>
              {record?.lastTestSentAt
                ? "عدّلت الإعلان بعد آخر تجربة — أرسل تجربة جديدة وراجعها قبل الإرسال للجميع."
                : "لم ترسل تجربة بعد. الرسالة لا تُسترجع بعد إرسالها — ننصح بإرسال تجربة إلى بريدك أولاً."}
            </span>
          </div>
        ) : null}
        {overQuota ? (
          <div className="ann-alert ann-alert--warn">
            <AlertTriangle size={18} aria-hidden />
            <span>
              العدد يتجاوز {formatArNumber(MAIL_MONTHLY_QUOTA)} رسالة — حصّة الخطة المجانية الشهرية عند مزوّد البريد
              (SNDR). تأكّد من خطّتك وإلا توقّف الإرسال في منتصفه.
            </span>
          </div>
        ) : null}
        {mailMissing ? (
          <div className="ann-alert ann-alert--error">
            <AlertTriangle size={18} aria-hidden />
            <span>مزوّد البريد غير مضبوط على الخادم. أطفئ قناة البريد أو اضبط المزوّد.</span>
          </div>
        ) : null}

        {mode === "schedule" ? (
          <InputField
            type="datetime-local"
            label="الموعد (بتوقيت الرياض)"
            value={when}
            min={toRiyadhInput(new Date(Date.now() + 2 * 60_000))}
            onChange={(e) => setWhen(e.target.value)}
          />
        ) : (
          <p className="ann-dialog__muted">
            البريد يُرسَل في الخلفية على دفعات، وتتابع تقدّمه في قائمة الإعلانات.
          </p>
        )}
        {error ? (
          <p className="ann-dialog__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
