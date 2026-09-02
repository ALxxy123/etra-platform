import { useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
  backendPut,
} from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";

// ─────────────────────────────── تذاكر الدعم ───────────────────────────────

type TicketUser = { id: string; fullName: string; email?: string } | null;

type AdminTicket = {
  id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  createdAt: string;
  lastReplyAt: string;
  user: TicketUser;
  _count?: { messages: number };
};

type TicketMessage = {
  id: string;
  body: string;
  isStaff: boolean;
  createdAt: string;
  author?: { fullName?: string | null } | null;
};

type TicketDetail = AdminTicket & { messages: TicketMessage[] };

type TicketPage = { items: AdminTicket[]; total: number };

const EMPTY_TICKETS: TicketPage = { items: [], total: 0 };

const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: "مفتوحة",
  PENDING: "بانتظار العميل",
  RESOLVED: "محلولة",
  CLOSED: "مغلقة",
};
const TICKET_PRIORITY_LABELS: Record<string, string> = {
  LOW: "منخفضة",
  MEDIUM: "متوسطة",
  HIGH: "عالية",
};
export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  TECHNICAL: "تقني",
  BILLING: "فوترة",
  CONTENT: "محتوى",
  OTHER: "أخرى",
};

const STATUS_TABS: Array<{ label: string; value: string | null }> = [
  { label: "الكل", value: null },
  { label: "مفتوحة", value: "OPEN" },
  { label: "بانتظار العميل", value: "PENDING" },
  { label: "محلولة", value: "RESOLVED" },
  { label: "مغلقة", value: "CLOSED" },
];

function ticketCreatedOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

function priorityTone(priority: string): "error" | "warning" | "gray" {
  if (priority === "HIGH") return "error";
  if (priority === "MEDIUM") return "warning";
  return "gray";
}

function statusTone(status: string): "info" | "warning" | "success" | "gray" {
  if (status === "OPEN") return "info";
  if (status === "PENDING") return "warning";
  if (status === "RESOLVED") return "success";
  return "gray";
}

export function AdminSupportTickets() {
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<TicketDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = status ? `?status=${status}&pageSize=100` : "?pageSize=100";
  const ticketsResource = useBackendResource<TicketPage>({
    path: `/support/admin/tickets${query}`,
    initial: EMPTY_TICKETS,
    isEmpty: (page) => page.items.length === 0,
    errorMessage: "تعذّر تحميل تذاكر الدعم.",
  });
  const tickets = ticketsResource.data;
  const reload = ticketsResource.retry;

  async function openTicket(id: string) {
    setError(null);
    try {
      setOpen(await backendGet<TicketDetail>(`/support/tickets/${id}`));
      setReply("");
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر فتح التذكرة."));
    }
  }

  async function sendReply() {
    if (!open || reply.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await backendPost(`/support/tickets/${open.id}/messages`, {
        body: reply.trim(),
      });
      await openTicket(open.id);
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر إرسال الرد."));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(id: string, next: string) {
    setBusy(true);
    setError(null);
    try {
      await backendPatch(`/support/admin/tickets/${id}`, { status: next });
      if (open?.id === id) await openTicket(id);
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تحديث حالة التذكرة."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader
        title="تذاكر الدعم"
        actions={
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {STATUS_TABS.map((tab) => (
              <Button
                key={tab.label}
                size="sm"
                variant={tab.value === status ? "primary" : "ghost"}
                onClick={() => {
                  setStatus(tab.value);
                  setOpen(null);
                }}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        }
      />

      {error ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {error}
        </p>
      ) : null}

      <DashboardResourceState
        state={ticketsResource}
        emptyTitle="لا توجد تذاكر في هذا التصنيف"
        onRetry={ticketsResource.retry}
      >
        {() => (
          <>
            <Table
              rowKey={(r) => r.id}
              columns={[
                {
                  key: "st",
                  header: "صاحب التذكرة",
                  render: (r) => r.user?.fullName ?? "—",
                },
                { key: "t", header: "الموضوع", render: (r) => r.subject },
                {
                  key: "c",
                  header: "التصنيف",
                  render: (r) =>
                    TICKET_CATEGORY_LABELS[r.category] ?? r.category,
                },
                {
                  key: "p",
                  header: "الأولوية",
                  render: (r) => (
                    <Badge tone={priorityTone(r.priority)}>
                      {TICKET_PRIORITY_LABELS[r.priority] ?? r.priority}
                    </Badge>
                  ),
                },
                {
                  key: "s",
                  header: "الحالة",
                  render: (r) => (
                    <Badge tone={statusTone(r.status)}>
                      {TICKET_STATUS_LABELS[r.status] ?? r.status}
                    </Badge>
                  ),
                },
                {
                  key: "createdAt",
                  header: "التاريخ والوقت",
                  render: (r) => ticketCreatedOn(r.createdAt),
                },
                {
                  key: "m",
                  header: "الرسائل",
                  render: (r) => formatArNumber(r._count?.messages ?? 0),
                },
                {
                  key: "a",
                  header: "",
                  render: (r) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openTicket(r.id)}
                    >
                      فتح
                    </Button>
                  ),
                },
              ]}
              rows={tickets.items}
            />

            {open ? (
              <Card style={{ marginTop: 24 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <h3 className="etra-h4" style={{ margin: 0 }}>
                    {open.subject}
                  </h3>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => changeStatus(open.id, "RESOLVED")}
                    >
                      وضع كمحلولة
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => changeStatus(open.id, "CLOSED")}
                    >
                      إغلاق
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpen(null)}
                    >
                      إخفاء
                    </Button>
                  </div>
                </div>

                <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                  {open.messages.map((message) => (
                    <div
                      key={message.id}
                      style={{
                        border: "1px solid var(--border-default)",
                        borderRadius: "var(--radius-card)",
                        padding: 12,
                        background: message.isStaff
                          ? "var(--bg-section-gray)"
                          : "transparent",
                      }}
                    >
                      <p
                        className="etra-xs"
                        style={{ margin: 0, fontWeight: 700 }}
                      >
                        {message.author?.fullName ?? "مستخدم"} ·{" "}
                        {message.isStaff ? "فريق الدعم" : "العميل"}
                      </p>
                      <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
                        {message.body}
                      </p>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 16 }}>
                  <TextAreaField
                    id="ticket-reply"
                    label="ردّك"
                    rows={4}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <Button
                    variant="primary"
                    style={{ marginTop: 12 }}
                    disabled={busy || reply.trim().length < 2}
                    onClick={sendReply}
                  >
                    {busy ? "جارٍ الإرسال..." : "إرسال الرد"}
                  </Button>
                </div>
              </Card>
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}

// ──────────────────────────────── الإعلانات ────────────────────────────────

type AdminAnnouncement = {
  id: string;
  title: string;
  body: string;
  audience: string;
  isPublished: boolean;
  publishedAt?: string | null;
  notifiedCount: number;
  emailedCount: number;
};

const EMPTY_ANNOUNCEMENTS: AdminAnnouncement[] = [];

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: "الجميع",
  STUDENTS: "الطلاب",
  MENTORS: "المرشدون",
  AMBASSADORS: "السفراء",
};

/**
 * الإعلانات والبثّ البريدي واجهتان لنفس المورد: الإعلان يصل كإشعار داخل
 * المنصة، ومع `sendEmail` يصل بريداً أيضاً.
 */
function AnnouncementComposer({
  title,
  withEmailToggle,
  submitLabel,
}: {
  title: string;
  withEmailToggle: boolean;
  submitLabel: string;
}) {
  const [form, setForm] = useState({ title: "", body: "", audience: "ALL" });
  const [sendEmail, setSendEmail] = useState(withEmailToggle);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const announcementsResource = useBackendResource<AdminAnnouncement[]>({
    path: "/announcements/admin",
    initial: EMPTY_ANNOUNCEMENTS,
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل الإعلانات.",
  });
  const items = announcementsResource.data;
  const reload = announcementsResource.retry;

  async function submit(publish: boolean) {
    setError(null);
    setNotice(null);
    if (form.title.trim().length < 3 || form.body.trim().length < 3) {
      setError("العنوان والمحتوى مطلوبان (٣ أحرف على الأقل).");
      return;
    }
    setBusy("new");
    try {
      const created = await backendPost<AdminAnnouncement>(
        "/announcements/admin",
        {
          title: form.title.trim(),
          body: form.body.trim(),
          audience: form.audience,
          publish,
          sendEmail: publish && sendEmail,
        },
      );
      setForm({ title: "", body: "", audience: "ALL" });
      if (publish) {
        setNotice(
          `وصل الإعلان إلى ${formatArNumber(created.notifiedCount)} مستخدماً` +
            (sendEmail
              ? created.emailedCount > 0
                ? ` و${formatArNumber(created.emailedCount)} رسالة بريد`
                : " — لم تُرسل رسائل بريد (مزوّد البريد غير مضبوط)"
              : ""),
        );
      } else {
        setNotice("حُفظ الإعلان كمسودة.");
      }
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ الإعلان."));
    } finally {
      setBusy(null);
    }
  }

  async function publishExisting(id: string) {
    setBusy(id);
    setError(null);
    try {
      const published = await backendPost<AdminAnnouncement>(
        `/announcements/admin/${id}/publish`,
        {
          sendEmail,
        },
      );
      setNotice(
        `نُشر الإعلان إلى ${formatArNumber(published.notifiedCount)} مستخدماً.`,
      );
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر نشر الإعلان."));
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("حذف هذا الإعلان؟")) return;
    setBusy(id);
    setError(null);
    try {
      await backendDelete(`/announcements/admin/${id}`);
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حذف الإعلان."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Container>
      <PageHeader title={title} />

      {error ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {notice}
        </p>
      ) : null}

      <Card style={{ display: "grid", gap: 12 }}>
        <InputField
          label="العنوان"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <SelectField
          id="ann-audience"
          label="الجمهور"
          value={form.audience}
          onChange={(e) => setForm({ ...form, audience: e.target.value })}
        >
          <option value="ALL">الجميع</option>
          <option value="STUDENTS">الطلاب</option>
          <option value="MENTORS">المرشدون</option>
          <option value="AMBASSADORS">السفراء</option>
        </SelectField>
        <TextAreaField
          id="ann-body"
          label="المحتوى"
          rows={6}
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
        />
        {withEmailToggle ? (
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
            />
            <span>إرسال نسخة بالبريد الإلكتروني أيضاً</span>
          </label>
        ) : null}
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            variant="primary"
            disabled={busy === "new"}
            onClick={() => submit(true)}
          >
            {busy === "new" ? "جارٍ الإرسال..." : submitLabel}
          </Button>
          <Button
            variant="secondary"
            disabled={busy === "new"}
            onClick={() => submit(false)}
          >
            حفظ كمسودة
          </Button>
        </div>
      </Card>

      <div style={{ marginTop: 24 }}>
        <DashboardResourceState
          state={announcementsResource}
          emptyTitle="لا توجد إعلانات بعد"
          onRetry={announcementsResource.retry}
        >
          {() => (
            <Table
              rowKey={(r) => r.id}
              columns={[
                { key: "t", header: "العنوان", render: (r) => r.title },
                {
                  key: "au",
                  header: "الجمهور",
                  render: (r) => AUDIENCE_LABELS[r.audience] ?? r.audience,
                },
                {
                  key: "s",
                  header: "الحالة",
                  render: (r) => (
                    <Badge tone={r.isPublished ? "success" : "gray"}>
                      {r.isPublished ? "منشور" : "مسودة"}
                    </Badge>
                  ),
                },
                {
                  key: "n",
                  header: "الوصول",
                  render: (r) =>
                    r.isPublished
                      ? `${formatArNumber(r.notifiedCount)} إشعار · ${formatArNumber(r.emailedCount)} بريد`
                      : "—",
                },
                {
                  key: "a",
                  header: "",
                  render: (r) => (
                    <div style={{ display: "flex", gap: 6 }}>
                      {!r.isPublished ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy === r.id}
                          onClick={() => publishExisting(r.id)}
                        >
                          نشر
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy === r.id}
                        onClick={() => remove(r.id)}
                      >
                        حذف
                      </Button>
                    </div>
                  ),
                },
              ]}
              rows={items}
            />
          )}
        </DashboardResourceState>
      </div>
    </Container>
  );
}

export function AdminAnnouncements() {
  return (
    <AnnouncementComposer
      title="الإعلانات"
      withEmailToggle={false}
      submitLabel="نشر الإعلان"
    />
  );
}

export function AdminEmailBroadcast() {
  return (
    <AnnouncementComposer
      title="البث البريدي"
      withEmailToggle
      submitLabel="إرسال الآن"
    />
  );
}

// ───────────────────────────── فلاتر الكلمات ─────────────────────────────

export function AdminWordFilters() {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wordsResource = useBackendResource<{ words: string[] }>({
    path: "/moderation/admin/banned-words",
    initial: { words: [] },
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل فلاتر الكلمات.",
  });
  const data = wordsResource.data;

  async function save(words: string[]) {
    setBusy(true);
    setError(null);
    try {
      await backendPut("/moderation/admin/banned-words", { words });
      wordsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ القائمة."));
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const next = word.trim().toLowerCase();
    if (next.length < 2) {
      setError("الكلمة يجب أن تكون حرفين على الأقل.");
      return;
    }
    if (data.words.includes(next)) {
      setError("الكلمة موجودة في القائمة.");
      return;
    }
    setWord("");
    void save([...data.words, next]);
  }

  if (wordsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="فلاتر الكلمات" />
        <DashboardResourceState
          state={wordsResource}
          emptyTitle="لا توجد كلمات محظورة"
          onRetry={wordsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader title="فلاتر الكلمات" />
      <p className="etra-small" style={{ marginTop: 0 }}>
        أي تعليق في المدونة يحتوي إحدى هذه الكلمات يُرفض قبل حفظه. المطابقة
        تتجاهل التشكيل واختلاف الهمزات.
      </p>

      {error ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {error}
        </p>
      ) : null}

      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {data.words.length ? (
            data.words.map((item) => (
              <span
                key={item}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  border: "1px solid var(--border-default)",
                  borderRadius: 999,
                  padding: "4px 10px",
                }}
              >
                <span dir="auto">{item}</span>
                <button
                  type="button"
                  aria-label={`حذف ${item}`}
                  disabled={busy}
                  onClick={() => save(data.words.filter((w) => w !== item))}
                  style={{
                    border: 0,
                    background: "transparent",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  ×
                </button>
              </span>
            ))
          ) : (
            <p className="etra-small" style={{ margin: 0, fontWeight: 700 }}>
              لا توجد كلمات محظورة بعد.
            </p>
          )}
        </div>

        <div
          style={{
            marginTop: 16,
            display: "flex",
            gap: 8,
            alignItems: "flex-end",
          }}
        >
          <InputField
            id="wf"
            label="إضافة كلمة"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <Button variant="primary" disabled={busy} onClick={add}>
            {busy ? "..." : "إضافة"}
          </Button>
        </div>
      </Card>
    </Container>
  );
}
