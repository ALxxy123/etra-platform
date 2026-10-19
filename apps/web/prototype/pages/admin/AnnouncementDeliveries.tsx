import { useCallback, useEffect, useRef, useState } from "react";
import { Mail, RefreshCw } from "lucide-react";
import { Button } from "../../components/Button/Button";
import {
  InputField,
  SelectField,
} from "../../components/InputField/InputField";
import { Modal } from "../../components/Modal/Modal";
import {
  backendErrorMessage,
  backendGet,
  backendPost,
} from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";

type DeliveryStatus = "FAILED" | "PENDING" | "SENDING" | "SENT" | "SKIPPED";
export type DeliveryCounts = Record<DeliveryStatus, number>;
type Delivery = {
  id: string;
  email: string | null;
  name: string | null;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  updatedAt: string;
};
type Report = {
  items: Delivery[];
  total: number;
  page: number;
  pageSize: number;
  counts: DeliveryCounts;
};
const labels: Record<DeliveryStatus, string> = {
  FAILED: "تعذّر الإرسال",
  PENDING: "بانتظار الإرسال",
  SENDING: "جارٍ الإرسال",
  SENT: "قبله مزوّد البريد",
  SKIPPED: "مستبعد من الإرسال",
};
const date = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Riyadh",
  calendar: "gregory",
});

export function AnnouncementDeliveryButton({
  id,
  onCounts,
}: {
  id: string;
  onCounts?: (counts: DeliveryCounts) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Mail size={16} aria-hidden /> المستلمون وإعادة الإرسال
      </Button>
      {open ? (
        <AnnouncementDeliveries
          id={id}
          onClose={() => setOpen(false)}
          onCounts={onCounts}
        />
      ) : null}
    </>
  );
}

export function AnnouncementDeliveries({
  id,
  onClose,
  onCounts,
}: {
  id: string;
  onClose: () => void;
  onCounts?: (counts: DeliveryCounts) => void;
}) {
  const [status, setStatus] = useState<DeliveryStatus | "ALL">("FAILED");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<"selected" | "all" | null>(
    null,
  );
  const [acknowledged, setAcknowledged] = useState(false);
  const request = useRef(0);
  const sending = useRef(false);
  const container = useRef<HTMLDivElement>(null);
  const lastConfirmation = useRef<"selected" | "all" | null>(null);
  useEffect(() => {
    if (busy) return;
    const mode = lastConfirmation.current;
    if (!confirmation && !mode) return;
    const frame = window.requestAnimationFrame(() => {
      const target = confirmation
        ? container.current?.querySelector<HTMLInputElement>(
            'input[type="checkbox"]',
          )
        : container.current?.querySelector<HTMLButtonElement>(
            `[data-retry="${mode}"]`,
          );
      if (target && !target.disabled) target.focus();
      else container.current?.querySelector<HTMLInputElement>("input")?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [confirmation, busy]);
  const countsCallback = useRef(onCounts);
  countsCallback.current = onCounts;
  useEffect(() => {
    if (search === query) return;
    const timer = window.setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search, query]);
  const load = useCallback(async () => {
    const token = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status,
        search: query,
        page: String(page),
      });
      const result = await backendGet<Report>(
        `/announcements/admin/${id}/deliveries?${params}`,
      );
      if (token !== request.current) return;
      setReport(result);
      setSelected((current) =>
        current.filter((value) =>
          result.items.some(
            (row) => row.id === value && row.status === "FAILED",
          ),
        ),
      );
      countsCallback.current?.(result.counts);
    } catch (err) {
      if (token === request.current) {
        setReport(null);
        setSelected([]);
        setError(
          backendErrorMessage(err, "تعذّر تحميل المستلمين. حاول التحديث."),
        );
      }
    } finally {
      if (token === request.current) setLoading(false);
    }
  }, [id, status, query, page]);
  useEffect(() => {
    void load();
    return () => {
      request.current++;
    };
  }, [load]);
  const pending = (report?.counts.PENDING ?? 0) + (report?.counts.SENDING ?? 0);
  useEffect(() => {
    if (!pending || busy || confirmation) return;
    const timer = window.setInterval(() => void load(), 6000);
    return () => window.clearInterval(timer);
  }, [pending, busy, confirmation, load]);
  const dirty = search !== query;
  const disabled = busy || loading || dirty;
  function invalidate() {
    request.current++;
    setLoading(true);
    setSelected([]);
    setConfirmation(null);
  }
  function confirm(mode: "selected" | "all") {
    lastConfirmation.current = mode;
    setAcknowledged(false);
    setError(null);
    setConfirmation(mode);
  }
  async function retry() {
    if (sending.current || !acknowledged || !confirmation || disabled) return;
    const ids = selected.filter((value) =>
      report?.items.some((row) => row.id === value && row.status === "FAILED"),
    );
    if (confirmation === "selected" && !ids.length) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    request.current++;
    try {
      const result = await backendPost<{ queued: number }>(
        `/announcements/admin/${id}/retry-deliveries`,
        {
          ...(confirmation === "selected" ? { deliveryIds: ids } : {}),
          acknowledgePossibleDuplicates: true,
        },
      );
      setSelected([]);
      setConfirmation(null);
      setNotice(
        `أُعيدت جدولة ${formatArNumber(result.queued)} رسالة للإرسال. تُراجع أهلية المستلمين تلقائياً قبل الإرسال.`,
      );
      await load();
    } catch (err) {
      setError(
        backendErrorMessage(
          err,
          "تعذّرت إعادة الإرسال. يمكنك المحاولة مجدداً.",
        ),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const failed = report?.items.filter((row) => row.status === "FAILED") ?? [];
  return (
    <Modal
      open
      title="تقرير مستلمي البريد"
      size="lg"
      onClose={() => {
        if (!sending.current) onClose();
      }}
    >
      <div className="ann-deliveries" dir="rtl" ref={container}>
        <p className="ann-dialog__muted">
          يعرض التقرير جمهور قائمة الإرسال. قبول المزوّد للرسالة لا يؤكد وصولها
          إلى صندوق الوارد. الأوقات بتوقيت الرياض.
        </p>
        {notice ? (
          <div className="ann-alert ann-alert--success" role="status">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="ann-alert ann-alert--error" role="alert">
            {error}
          </div>
        ) : null}
        {confirmation ? (
          <section
            className="ann-deliveries__confirmation"
            aria-label="تأكيد إعادة الإرسال"
          >
            <h3>تأكيد إعادة الإرسال</h3>
            <p>
              {confirmation === "all"
                ? `ستُعاد محاولة جميع الرسائل المتعذّرة في الحملة كاملة (${formatArNumber(report?.counts.FAILED ?? 0)})، بما فيها خارج البحث والصفحة الحالية.`
                : `ستُعاد محاولة الرسائل المحددة فقط (${formatArNumber(selected.length)}) من الصفحة الحالية.`}
            </p>
            <p>
              ستُرسل الرسالة المنشورة نفسها. بعض المحاولات السابقة قد تكون وصلت
              إلى المزوّد دون تأكيد؛ إعادة المحاولة قد ترسل نسخة مكررة.
            </p>
            <label className="ann-deliveries__check">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={busy}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />{" "}
              أفهم احتمال وصول رسالة مكررة وأوافق على إعادة المحاولة
            </label>
            <div className="ann-deliveries__actions">
              <Button
                disabled={!acknowledged || disabled}
                onClick={() => void retry()}
              >
                {busy ? "جارٍ إعادة الجدولة…" : "تأكيد وإعادة الإرسال"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                إلغاء
              </Button>
            </div>
          </section>
        ) : (
          <>
            {report ? (
              <div
                className="ann-deliveries__counts"
                aria-label="إجماليات الحملة"
              >
                {(Object.keys(labels) as DeliveryStatus[]).map((key) => (
                  <div key={key} data-status={key}>
                    <strong>{formatArNumber(report.counts[key])}</strong>
                    <span>{labels[key]}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="ann-deliveries__filters">
              <InputField
                label="البحث بالبريد أو الاسم"
                value={search}
                maxLength={200}
                disabled={busy}
                onChange={(event) => {
                  setSelected([]);
                  setSearch(event.target.value);
                }}
              />
              <SelectField
                label="حالة الإرسال"
                value={status}
                disabled={busy}
                onChange={(event) => {
                  invalidate();
                  setStatus(event.target.value as DeliveryStatus | "ALL");
                  setPage(1);
                }}
              >
                <option value="ALL">كل الحالات</option>
                {(Object.keys(labels) as DeliveryStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {labels[key]}
                  </option>
                ))}
              </SelectField>
              <Button
                variant="secondary"
                disabled={disabled}
                onClick={() => void load()}
              >
                <RefreshCw size={16} aria-hidden /> تحديث التقرير
              </Button>
            </div>
            <p className="ann-dialog__muted">
              المستبعدون ألغوا الاشتراك أو لم يعودوا مؤهلين للإرسال؛ لا يمكن
              إعادة محاولتهم. تُحدّث الحالات تلقائياً أثناء الإرسال.
            </p>
            <div className="ann-deliveries__actions">
              <Button
                data-retry="selected"
                disabled={disabled || !selected.length}
                onClick={() => confirm("selected")}
              >
                إعادة إرسال المحدد ({formatArNumber(selected.length)})
              </Button>
              <Button
                data-retry="all"
                variant="secondary"
                disabled={disabled || !report?.counts.FAILED}
                onClick={() => confirm("all")}
              >
                إعادة إرسال كل المتعذّر في الحملة
              </Button>
            </div>
            {loading || dirty ? (
              <p role="status">جارٍ تحميل المستلمين…</p>
            ) : report ? (
              <>
                {!report.items.length ? (
                  <p className="ann-deliveries__empty" role="status">
                    لا يوجد مستلمون بهذه الحالة أو بعبارة البحث الحالية.
                  </p>
                ) : (
                  <>
                    {failed.length ? (
                      <label className="ann-deliveries__check">
                        <input
                          type="checkbox"
                          checked={failed.every((row) =>
                            selected.includes(row.id),
                          )}
                          onChange={(event) =>
                            setSelected(
                              event.target.checked
                                ? failed.map((row) => row.id)
                                : [],
                            )
                          }
                        />{" "}
                        تحديد المتعذّر في هذه الصفحة فقط
                      </label>
                    ) : null}
                    <ul className="ann-deliveries__list" aria-label="المستلمون">
                      {report.items.map((row) => (
                        <li key={row.id} className="ann-deliveries__recipient">
                          <div className="ann-deliveries__identity">
                            {row.status === "FAILED" ? (
                              <input
                                type="checkbox"
                                aria-label={`تحديد ${row.email ?? row.name ?? "المستلم"}`}
                                checked={selected.includes(row.id)}
                                onChange={(event) =>
                                  setSelected((current) =>
                                    event.target.checked
                                      ? [...current, row.id]
                                      : current.filter(
                                          (value) => value !== row.id,
                                        ),
                                  )
                                }
                              />
                            ) : null}
                            <div>
                              <strong>{row.name || "مستلم بدون اسم"}</strong>
                              <span className="ann-deliveries__email" dir="ltr">
                                {row.email || "البريد غير متاح"}
                              </span>
                            </div>
                            <span
                              className="ann-deliveries__status"
                              data-status={row.status}
                            >
                              {labels[row.status]}
                            </span>
                          </div>
                          <div className="ann-deliveries__meta">
                            <span>
                              المحاولات: {formatArNumber(row.attempts)}
                            </span>
                            <span>
                              {row.sentAt ? "قبله المزوّد" : "آخر تحديث"}:{" "}
                              {date.format(
                                new Date(row.sentAt || row.updatedAt),
                              )}
                            </span>
                          </div>
                          {row.lastError ? (
                            <p className="ann-deliveries__reason">
                              {row.lastError}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <nav
                  className="ann-deliveries__pagination"
                  aria-label="صفحات المستلمين"
                >
                  <Button
                    variant="secondary"
                    disabled={disabled || page <= 1}
                    onClick={() => {
                      invalidate();
                      setPage(page - 1);
                    }}
                  >
                    السابق
                  </Button>
                  <span>
                    صفحة {formatArNumber(page)} من{" "}
                    {formatArNumber(
                      Math.max(1, Math.ceil(report.total / report.pageSize)),
                    )}{" "}
                    · {formatArNumber(report.total)} مستلم
                  </span>
                  <Button
                    variant="secondary"
                    disabled={
                      disabled || page * report.pageSize >= report.total
                    }
                    onClick={() => {
                      invalidate();
                      setPage(page + 1);
                    }}
                  >
                    التالي
                  </Button>
                </nav>
              </>
            ) : (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void load()}
              >
                إعادة تحميل المستلمين
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
