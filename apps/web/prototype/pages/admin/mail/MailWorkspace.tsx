import { useCallback, useEffect, useState } from "react";
import { useBlocker } from "react-router-dom";
import { Button } from "../../../components/Button/Button";
import { Container } from "../../../components/Container/Container";
import { Modal } from "../../../components/Modal/Modal";
import { PageHeader } from "../../../components/PageHeader/PageHeader";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
} from "../../../lib/backendClient";
import { MailComposer } from "./MailComposer";
import { MailPreview } from "./MailPreview";
import {
  emptyDraft,
  mailDate,
  messageStatus,
  STATUS_LABELS,
  type MailDraft,
  type MailRow,
  type MailSettings,
  type MailSummary,
} from "./mailWorkspaceModel";
import "./mail-workspace.css";

type Folder = "ALL" | "DRAFT" | "SENT" | "FAILED";
const FOLDERS: Array<{ id: Folder; name: string; symbol: string }> = [
  { id: "ALL", name: "كل الرسائل", symbol: "▤" },
  { id: "DRAFT", name: "المسودات", symbol: "▧" },
  { id: "SENT", name: "المرسل", symbol: "↗" },
  { id: "FAILED", name: "تحتاج مراجعة", symbol: "!" },
];
type Selection = { key: string; row: MailRow | null; initial: MailDraft };
export function MailWorkspace() {
  const [folder, setFolder] = useState<Folder>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<{ items: MailSummary[]; total: number }>({
    items: [],
    total: 0,
  });
  const [settings, setSettings] = useState<MailSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dirty, setDirty] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const workspaceLocked = actionBusy || opening || deleting;
  const blocker = useBlocker(dirty || actionBusy);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      backendGet<{ items: MailSummary[]; total: number }>(
        `/mail-workspace?folder=${folder}&page=${page}&search=${encodeURIComponent(search.trim())}`,
      )
        .then((data) => {
          if (active) setList(data);
        })
        .catch((err) => {
          if (active) setError(backendErrorMessage(err, "تعذر تحميل الرسائل"));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [folder, search, page, revision]);
  useEffect(() => {
    let active = true;
    backendGet<MailSettings>("/mail-workspace/settings")
      .then((data) => {
        if (active) {
          setSettings(data);
          setSettingsError("");
        }
      })
      .catch((err) => {
        if (active)
          setSettingsError(
            backendErrorMessage(err, "تعذر قراءة إعدادات البريد"),
          );
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty || actionBusy) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty, actionBusy]);
  const detail = selection?.row?.state === "QUEUED" ? selection.row : null;
  // Poll only a visible submitted message while it still has work in the durable outbox.
  useEffect(() => {
    if (
      !detail ||
      !detail.deliveries.some((item) =>
        ["PENDING", "SENDING"].includes(item.status),
      )
    )
      return;
    let active = true;
    const timer = window.setInterval(() => {
      backendGet<MailRow>(`/mail-workspace/${detail.id}`)
        .then((row) => {
          if (active) {
            setSelection((previous) =>
              previous?.row?.id === row.id ? { ...previous, row } : previous,
            );
            refresh();
          }
        })
        .catch(() => {
          if (active) setError("تعذر تحديث حالة الإرسال؛ استخدم تحديث الحالة.");
        });
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [detail?.id, detail?.deliveries, refresh]);
  function canDiscard() {
    if (workspaceLocked) return false;
    return !dirty || window.confirm("لديك تعديلات غير محفوظة. هل تريد تركها؟");
  }
  function close() {
    if (canDiscard()) {
      setDirty(false);
      setSelection(null);
      refresh();
    }
  }
  function newMessage(initial = emptyDraft()) {
    if (!canDiscard()) return;
    setDirty(false);
    setSelection({ key: crypto.randomUUID(), row: null, initial });
  }
  async function openMessage(id: string) {
    if (opening || !canDiscard()) return;
    setOpening(true);
    setError("");
    try {
      const row = await backendGet<MailRow>(`/mail-workspace/${id}`);
      setDirty(false);
      setSelection({ key: row.id, row, initial: row.content });
    } catch (err) {
      setError(backendErrorMessage(err, "تعذر فتح الرسالة"));
    } finally {
      setOpening(false);
    }
  }
  async function removeDraft() {
    if (!selection?.row || workspaceLocked) return;
    setDeleting(true);
    try {
      await backendDelete(
        `/mail-workspace/${selection.row.id}?revision=${selection.row.revision}`,
      );
      setDeleteOpen(false);
      setSelection(null);
      setDirty(false);
      refresh();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذر حذف المسودة"));
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <Container className="etra-mail" dir="rtl">
      <PageHeader
        title="بريد اترا"
        subtitle="رسائلك الرسمية، من مساحة واحدة."
        actions={
          <Button disabled={workspaceLocked} onClick={() => newMessage()}>
            ＋ رسالة جديدة
          </Button>
        }
      />
      {settingsError && (
        <div className="etra-mail-error" role="alert">
          {settingsError}{" "}
          <Button size="sm" variant="ghost" onClick={refresh}>
            إعادة المحاولة
          </Button>
        </div>
      )}
      {settings && !settings.configured && (
        <div className="etra-mail-warning" role="status">
          مزوّد البريد غير مهيأ حاليًا. يمكنك كتابة المسودات وحفظها، وسيُتاح
          الإرسال بعد ضبط إعدادات البريد في الخادم.
        </div>
      )}
      <div className="etra-mail-shell">
        <aside className="etra-mail-sidebar">
          <div className="etra-mail-brand">
            <span>ETRA</span>
            <small>مساحة المراسلات</small>
          </div>
          <nav aria-label="مجلدات بريد اترا">
            {FOLDERS.map((item) => (
              <button
                type="button"
                disabled={workspaceLocked}
                key={item.id}
                aria-current={
                  folder === item.id && !selection ? "page" : undefined
                }
                onClick={() => {
                  if (!canDiscard()) return;
                  setDirty(false);
                  setSelection(null);
                  setFolder(item.id);
                  setPage(1);
                }}
              >
                <span aria-hidden="true">{item.symbol}</span>
                {item.name}
              </button>
            ))}
          </nav>
          <div className="etra-mail-sidebar__note">
            <strong>هوية واحدة. تواصل أوضح.</strong>
            <p>
              رسائل رسمية بترويسة اترا وتوقيعها، مع خصوصية عناوين المستلمين.
            </p>
            <span
              className={`etra-mail-connection ${settings?.configured ? "is-ready" : ""}`}
            >
              {settings
                ? settings.configured
                  ? "الإرسال مهيأ"
                  : "بانتظار الإعداد"
                : "جارٍ قراءة الإعدادات"}
            </span>
          </div>
        </aside>
        <section
          className="etra-mail-main"
          aria-label="رسائل بريد اترا"
          aria-busy={opening}
        >
          {error && (
            <div role="alert" className="etra-mail-error">
              {error}{" "}
              <Button variant="ghost" size="sm" onClick={refresh}>
                تحديث
              </Button>
            </div>
          )}
          {selection && !detail ? (
            <>
              {selection.row && (
                <div className="etra-mail-draft-tools">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={workspaceLocked}
                    onClick={() => setDeleteOpen(true)}
                  >
                    حذف المسودة
                  </Button>
                </div>
              )}
              <MailComposer
                key={selection.key}
                initial={selection.initial}
                row={selection.row}
                settings={settings}
                onDirty={setDirty}
                onBusy={setActionBusy}
                onSaved={(row) => {
                  setSelection((previous) =>
                    previous ? { ...previous, row } : previous,
                  );
                  refresh();
                }}
                onClose={close}
                onQueued={(row) => {
                  setDirty(false);
                  setSelection({ key: row.id, row, initial: row.content });
                  refresh();
                }}
              />
            </>
          ) : detail ? (
            <div className="etra-mail-detail">
              <div className="etra-mail-detail__header">
                <div>
                  <span className="etra-mail-eyebrow">سجل المرسل</span>
                  <h2>{detail.subject}</h2>
                  <p className="etra-mail-muted">
                    أُضيفت للإرسال {mailDate(detail.queuedAt)} · من{" "}
                    <b dir="ltr">{detail.sender}</b>
                  </p>
                </div>
                <Button variant="ghost" onClick={close}>
                  العودة للرسائل
                </Button>
              </div>
              <div className="etra-mail-actions">
                <Button
                  variant="secondary"
                  onClick={() => newMessage(detail.content)}
                >
                  نسخ إلى مسودة جديدة
                </Button>
                <Button
                  variant="ghost"
                  disabled={opening}
                  onClick={() => void openMessage(detail.id)}
                >
                  تحديث الحالة
                </Button>
              </div>
              <p className="etra-mail-muted">
                «قَبِل المزوّد» يعني قبول طلب الإرسال، ولا يؤكد الوصول لصندوق
                الوارد أو القراءة.
              </p>
              <div className="etra-mail-detail__grid">
                <section aria-label="حالة المستلمين">
                  <h3>
                    المستلمون <span>({detail.recipients.length})</span>
                  </h3>
                  <div className="etra-mail-deliveries">
                    {detail.deliveries.map((delivery) => (
                      <div key={delivery.id}>
                        <strong dir="ltr">{delivery.email}</strong>
                        <span
                          className={`etra-mail-status is-${delivery.status.toLowerCase()}`}
                        >
                          {STATUS_LABELS[delivery.status] || delivery.status}
                        </span>
                        {delivery.sentAt && (
                          <small>{mailDate(delivery.sentAt)}</small>
                        )}
                        {delivery.lastError && <p>{delivery.lastError}</p>}
                      </div>
                    ))}
                  </div>
                </section>
                <MailPreview html={detail.html || ""} />
              </div>
            </div>
          ) : (
            <>
              <div className="etra-mail-list-toolbar">
                <h2>
                  {FOLDERS.find((item) => item.id === folder)?.name}
                  <small>{list.total} رسالة</small>
                </h2>
                <div>
                  <input
                    aria-label="بحث في الرسائل"
                    type="search"
                    placeholder="ابحث بالموضوع أو البريد…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                  <Button size="sm" variant="ghost" onClick={refresh}>
                    تحديث
                  </Button>
                </div>
              </div>
              {loading ? (
                <div className="etra-mail-empty" role="status">
                  جارٍ تحميل الرسائل…
                </div>
              ) : error ? null : list.items.length ? (
                <div className="etra-mail-list">
                  {list.items.map((item) => {
                    const status = messageStatus(item);
                    return (
                      <button
                        className="etra-mail-row"
                        type="button"
                        key={item.id}
                        disabled={opening}
                        onClick={() => void openMessage(item.id)}
                      >
                        <span
                          className="etra-mail-row__icon"
                          aria-hidden="true"
                        >
                          {item.state === "DRAFT" ? "▧" : "↗"}
                        </span>
                        <span className="etra-mail-row__content">
                          <strong>{item.subject || "مسودة بدون موضوع"}</strong>
                          <span dir="ltr">
                            {item.recipients[0] || "لم يُضف مستلم بعد"}
                            {item.recipients.length > 1
                              ? ` +${item.recipients.length - 1}`
                              : ""}
                          </span>
                        </span>
                        <span
                          className={`etra-mail-status is-${status.toLowerCase()}`}
                        >
                          {STATUS_LABELS[status]}
                        </span>
                        <time dateTime={item.createdAt}>
                          {mailDate(item.createdAt)}
                        </time>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="etra-mail-empty">
                  <span className="etra-mail-empty__icon" aria-hidden="true">
                    ↗
                  </span>
                  <h3>
                    {search
                      ? "لا توجد رسائل مطابقة"
                      : folder === "FAILED"
                        ? "لا توجد رسائل تحتاج مراجعة"
                        : "مساحة لتواصل يليق باترا"}
                  </h3>
                  <p>
                    {search
                      ? "جرّب موضوعًا آخر أو عنوان البريد كاملًا."
                      : "اكتب رسالتك، أضف إيميلات المستلمين، ودع القالب الرسمي يكمل التفاصيل."}
                  </p>
                  {!search && (
                    <Button variant="secondary" onClick={() => newMessage()}>
                      كتابة أول رسالة
                    </Button>
                  )}
                </div>
              )}
              <div className="etra-mail-pagination">
                <span>
                  صفحة {page} من {Math.max(1, Math.ceil(list.total / 20))}
                </span>
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={loading || page <= 1}
                    onClick={() => setPage((value) => value - 1)}
                  >
                    السابق
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={loading || page * 20 >= list.total}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    التالي
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
      <Modal
        open={blocker.state === "blocked"}
        title="تعديلات غير محفوظة"
        onClose={() => blocker.state === "blocked" && blocker.reset()}
        footer={
          <>
            <Button
              variant="danger"
              onClick={() => blocker.state === "blocked" && blocker.proceed()}
            >
              مغادرة دون حفظ
            </Button>
            <Button
              variant="secondary"
              onClick={() => blocker.state === "blocked" && blocker.reset()}
            >
              متابعة الكتابة
            </Button>
          </>
        }
      >
        <p>احفظ المسودة قبل المغادرة إذا أردت استكمالها لاحقًا.</p>
      </Modal>
      <Modal
        open={deleteOpen}
        title="حذف المسودة؟"
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        footer={
          <>
            <Button
              disabled={deleting}
              variant="danger"
              onClick={() => void removeDraft()}
            >
              حذف المسودة
            </Button>
            <Button
              disabled={deleting}
              variant="ghost"
              onClick={() => setDeleteOpen(false)}
            >
              إلغاء
            </Button>
          </>
        }
      >
        <p>ستُحذف المسودة المحفوظة ومحتواها.</p>
      </Modal>
    </Container>
  );
}
