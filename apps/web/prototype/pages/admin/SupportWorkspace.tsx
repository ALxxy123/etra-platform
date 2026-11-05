import { useEffect, useRef, useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { Table } from "../../components/Table/Table";
import {
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import { SupportRequesterProfile } from "./SupportRequesterProfile";
import {
  supportDate,
  TICKET_CATEGORY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  type AdminTicket,
  type TicketDetail,
} from "./supportProfileModel";
import "./support-workspace.css";
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog';

const EMPTY_TICKETS = {
  items: [] as AdminTicket[],
  total: 0,
  page: 1,
  pageSize: 20,
};
const EMPTY_STAFF: { id: string; fullName: string }[] = [];
const EMPTY_SUMMARY = { open: 0, pending: 0, resolved: 0, closed: 0 };

export function AdminSupportTickets() {
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<TicketDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingTicket, setLoadingTicket] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);
  useEffect(
    () => () => {
      ++requestId.current;
    },
    [],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);
  const query = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (status) query.set("status", status);
  if (category) query.set("category", category);
  if (priority) query.set("priority", priority);
  if (debounced) query.set("search", debounced);
  const tickets = useBackendResource<typeof EMPTY_TICKETS>({
    path: `/support/admin/tickets?${query}`,
    initial: EMPTY_TICKETS,
    isEmpty: (data) => !data.items.length,
    errorMessage: "تعذّر تحميل تذاكر الدعم.",
  });
  const staff = useBackendResource<typeof EMPTY_STAFF>({
    path: "/support/admin/staff",
    initial: EMPTY_STAFF,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل فريق الدعم.",
  });
  const summary = useBackendResource<typeof EMPTY_SUMMARY>({
    path: "/support/admin/summary",
    initial: EMPTY_SUMMARY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل إحصاءات الدعم.",
  });
  const totalPages = Math.ceil(tickets.data.total / 20);

  async function openTicket(id: string) {
    if (
      id !== open?.id &&
      reply.trim() &&
      !(await confirmDialog("لديك رد غير مرسل. الانتقال إلى تذكرة أخرى؟"))
    )
      return;
    const currentRequest = ++requestId.current;
    setLoadingTicket(true);
    setError("");
    setNotice("");
    try {
      const ticket = await backendGet<TicketDetail>(`/support/tickets/${id}`);
      if (currentRequest !== requestId.current) return;
      if (id !== open?.id) setReply("");
      setOpen(ticket);
    } catch (err) {
      if (currentRequest === requestId.current)
        setError(backendErrorMessage(err, "تعذّر فتح التذكرة."));
    } finally {
      if (currentRequest === requestId.current) setLoadingTicket(false);
    }
  }
  function reload() {
    tickets.retry();
    summary.retry();
  }
  async function update(patch: {
    status?: string;
    priority?: string;
    assignedToId?: string | null;
  }) {
    if (!open) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await backendPatch(`/support/admin/tickets/${open.id}`, patch);
      await openTicket(open.id);
      reload();
      setNotice("تم تحديث التذكرة");
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تحديث التذكرة."));
    } finally {
      setBusy(false);
    }
  }
  async function sendReply() {
    if (!open || open.status === "CLOSED" || reply.trim().length < 2) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await backendPost(`/support/tickets/${open.id}/messages`, {
        body: reply.trim(),
      });
      setReply("");
      await openTicket(open.id);
      reload();
      setNotice("تم إرسال الرد");
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر إرسال الرد."));
    } finally {
      setBusy(false);
    }
  }
  async function closeDetail() {
    if (
      reply.trim() &&
      !(await confirmDialog("لديك رد غير مرسل. إخفاء التفاصيل دون إرساله؟"))
    )
      return;
    ++requestId.current;
    setOpen(null);
    setReply("");
    setLoadingTicket(false);
  }

  return (
    <Container>
      <PageHeader
        title="تذاكر الدعم"
        subtitle="المحادثة وملف صاحب التذكرة وسجل خدمته في مكان واحد."
      />
      <div className="support-queue" aria-label="حالات تذاكر الدعم">
        {[
          ["", "الكل", null],
          ["OPEN", "مفتوحة", summary.data.open],
          ["PENDING", "بانتظار العميل", summary.data.pending],
          ["RESOLVED", "محلولة", summary.data.resolved],
          ["CLOSED", "مغلقة", summary.data.closed],
        ].map(([value, label, count]) => (
          <Button
            key={String(value)}
            size="sm"
            variant={status === value ? "primary" : "ghost"}
            onClick={() => {
              setStatus(String(value));
              setPage(1);
            }}
          >
            {label}
            {summary.status === "success" && count != null
              ? ` (${formatArNumber(Number(count))})`
              : ""}
          </Button>
        ))}
      </div>
      <div className="support-filters">
        <InputField
          label="البحث في التذاكر"
          type="search"
          maxLength={100}
          placeholder="الاسم أو الإيميل أو موضوع التذكرة"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <SelectField
          label="تصنيف التذكرة"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="">كل التصنيفات</option>
          {Object.entries(TICKET_CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="أولوية التذكرة"
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
        >
          <option value="">كل الأولويات</option>
          {Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <Button
          variant="ghost"
          onClick={() => {
            setSearch("");
            setDebounced("");
            setCategory("");
            setPriority("");
            setStatus("");
            setPage(1);
          }}
        >
          مسح الفلاتر
        </Button>
      </div>
      {error && (
        <p role="alert" className="support-notice is-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="support-notice">
          {notice}
        </p>
      )}
      {loadingTicket && <p role="status">جارٍ فتح التذكرة…</p>}
      <div className={`admin-support-workspace ${open ? "has-detail" : ""}`}>
        <div className="support-ticket-list">
          <DashboardResourceState
            state={tickets}
            emptyTitle="لا توجد تذاكر مطابقة"
            onRetry={tickets.retry}
          >
            {(data) => (
              <Table
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: "user",
                    header: "صاحب التذكرة",
                    render: (r) => (
                      <div>
                        {r.user?.fullName || "—"}
                        <small className="support-muted" dir="ltr">
                          {r.user?.email}
                        </small>
                      </div>
                    ),
                  },
                  {
                    key: "subject",
                    header: "الموضوع",
                    render: (r) => (
                      <div>
                        {r.subject}
                        <small className="support-muted">
                          {TICKET_CATEGORY_LABELS[r.category]} ·{" "}
                          {TICKET_PRIORITY_LABELS[r.priority]}
                        </small>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    header: "الحالة",
                    render: (r) => (
                      <Badge
                        tone={
                          r.status === "OPEN"
                            ? "info"
                            : r.status === "PENDING"
                              ? "warning"
                              : r.status === "RESOLVED"
                                ? "success"
                                : "gray"
                        }
                      >
                        {TICKET_STATUS_LABELS[r.status]}
                      </Badge>
                    ),
                  },
                  {
                    key: "staff",
                    header: "المسؤول",
                    render: (r) => r.assignedTo?.fullName || "غير معيّن",
                  },
                  {
                    key: "date",
                    header: "آخر نشاط",
                    render: (r) => supportDate(r.lastReplyAt),
                  },
                  {
                    key: "open",
                    header: "",
                    render: (r) => (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void openTicket(r.id)}
                      >
                        فتح
                      </Button>
                    ),
                  },
                ]}
                rows={data.items}
              />
            )}
          </DashboardResourceState>
          {(totalPages > 1 || page > 1) && (
            <div className="support-pagination">
              <Button
                variant="ghost"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                السابق
              </Button>
              <span>
                صفحة {formatArNumber(page)} من {formatArNumber(totalPages)} ·{" "}
                {formatArNumber(tickets.data.total)} تذكرة
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                التالي
              </Button>
            </div>
          )}
        </div>
        {open && (
          <Card className="admin-support-detail">
            <div className="support-ticket__heading">
              <div>
                <h2>{open.subject}</h2>
                <p>
                  {TICKET_CATEGORY_LABELS[open.category]} ·{" "}
                  {TICKET_STATUS_LABELS[open.status]}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={closeDetail}
              >
                إخفاء التفاصيل
              </Button>
            </div>
            <p className="support-muted">
              صاحب التذكرة: {open.user?.fullName} · أُنشئت{" "}
              {supportDate(open.createdAt)}
            </p>
            <div className="support-ticket__management">
              <SelectField
                label="المسؤول عن التذكرة"
                value={open.assignedToId || open.assignedTo?.id || ""}
                disabled={busy || staff.status !== "success"}
                onChange={(e) =>
                  void update({ assignedToId: e.target.value || null })
                }
              >
                <option value="">غير معيّن</option>
                {open.assignedTo &&
                  !staff.data.some((row) => row.id === open.assignedTo?.id) && (
                    <option value={open.assignedTo.id}>
                      {open.assignedTo.fullName} (غير متاح للإسناد)
                    </option>
                  )}
                {staff.data.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.fullName}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="تغيير الأولوية"
                value={open.priority}
                disabled={busy}
                onChange={(e) => void update({ priority: e.target.value })}
              >
                {Object.entries(TICKET_PRIORITY_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </SelectField>
            </div>
            {staff.status === "error" && (
              <p role="alert">
                {staff.error}{" "}
                <Button size="sm" variant="ghost" onClick={staff.retry}>
                  إعادة المحاولة
                </Button>
              </p>
            )}
            <div className="support-ticket__actions">
              {open.status !== "RESOLVED" && open.status !== "CLOSED" && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void update({ status: "RESOLVED" })}
                >
                  وضع كمحلولة
                </Button>
              )}
              {open.status !== "CLOSED" && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => void update({ status: "CLOSED" })}
                >
                  إغلاق التذكرة
                </Button>
              )}
              {(open.status === "CLOSED" || open.status === "RESOLVED") && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void update({ status: "OPEN" })}
                >
                  إعادة فتح التذكرة
                </Button>
              )}
            </div>
            <SupportRequesterProfile
              key={open.id}
              ticketId={open.id}
              onOpenTicket={(id) => {
                if (!busy) void openTicket(id);
              }}
            />
            <section
              className="support-conversation"
              aria-label="محادثة التذكرة"
            >
              <h3>المحادثة</h3>
              {open.messages.map((message) => (
                <article
                  className={`support-message${message.isStaff ? " is-staff" : ""}`}
                  key={message.id}
                >
                  <div className="support-message__meta">
                    <strong>
                      {message.author?.fullName || "مستخدم"} ·{" "}
                      {message.isStaff ? "فريق الدعم" : "صاحب التذكرة"}
                    </strong>
                    <time dateTime={message.createdAt}>
                      {supportDate(message.createdAt)}
                    </time>
                  </div>
                  <p>{message.body}</p>
                </article>
              ))}
            </section>
            {open.status === "CLOSED" ? (
              <p className="support-notice">
                التذكرة مغلقة. أعد فتحها لإرسال رد جديد.
              </p>
            ) : (
              <div className="support-reply">
                <TextAreaField
                  id="ticket-reply"
                  label="ردّك"
                  rows={4}
                  maxLength={5000}
                  value={reply}
                  disabled={busy}
                  onChange={(e) => setReply(e.target.value)}
                />
                <Button
                  variant="primary"
                  disabled={busy || reply.trim().length < 2}
                  onClick={() => void sendReply()}
                >
                  {busy ? "جارٍ الإرسال…" : "إرسال الرد"}
                </Button>
              </div>
            )}
          </Card>
        )}
      </div>
    </Container>
  );
}
